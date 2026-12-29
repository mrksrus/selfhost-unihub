import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { SettingValuesByScope } from '../contracts/settings';
import type { AppLockRequiredDetails } from '../contracts/devices';
import type { DeviceLockState } from './devices';

import crypto from 'crypto';
import { db } from '../state';
import { log, requestOrigin } from '../log';
import { CHAT_MANIFEST } from '../modules/chat';
import { appLockShortfall, currentDevice, deviceLockFor, ringsForCalls } from './devices';
import { ApiError, badRequest } from '../http/errors';
import { isModuleBackgroundEnabled } from './module-settings';
import { blockedBackgroundModulesByUser } from './access-policy';
import { appLockRequirementFor, defaultSettingValues, settingValues } from './settings';
import { Msg, msg, s, tr, trMaybe, type Lang } from '../i18n';
import { currentLanguage, userLanguage } from '../i18n/language';
import { mailFolderRoles } from './mail-folders';
import { isValidTimeZone, resolveUserTimeZone, utcToZonedFields } from './calendar-ical';
import { ROLE_PERMISSIONS } from '../security/permissions';
import { twoFactorRequirement } from './sign-in-policies';
import { NOTIFICATION_TRANSPORTS, getVapidKeys } from './notification-transports';
import { calendarName } from './built-in-names';
import type { DeliveryTarget, NotificationTransport } from './notification-transports';
import {
  REMINDER_GRACE_MS,
  REMINDER_LATE_MS,
  asUtcDate,
  reminderMinutes,
  reminderKey,
  reminderIsCurrent,
  reminderText,
  hash,
  normalizeSubscription,
} from './notification-rules';

interface NotificationPayload extends Record<string, unknown> {
  dedupeKey?: string;
  reminderMinutes?: unknown;
  bytesReceived?: unknown;
}
interface EventInput {
  userId: string;
  dedupeKey: string;
  kind: string;
  sourceId?: string | null;
  title?: unknown;
  body?: unknown;
  url: string;
  expiresAt: Date;
  data?: Record<string, unknown>;
  endpointHash?: string | null;
  /** The device the person did it on: not told. */
  exceptDevice?: string | null;
  held?: boolean;
}
interface EventRow { kind: string; source_id: string | null; user_id: string }
interface DueDelivery extends EventRow {
  event_id: string;
  subscription_id: string;
  device_id: string;
  attempts: number | string;
  payload: unknown;
  expires_at: unknown;
  endpoint: string;
  p256dh: string;
  auth: string;
  transport: string;
}
type BlockedModules = ReadonlyMap<string, ReadonlySet<string>>;

const SESSION_WARNING_MS = 2 * 24 * 60 * 60 * 1000;
const RECORDING_STALL_MS = 10 * 60 * 1000;
let running = false;
const jsonValue = (value: unknown): NotificationPayload => (typeof value === 'string' ? JSON.parse(value) : value) as NotificationPayload;

// A browser's channel belongs to the session subscribing and to its device
// (F5): one Web Push channel per device, so a new endpoint of the same
// browser (the push service rotated it) replaces the old one, and a channel
// subscribed again from another session or device moves to it.
async function subscribe(userId: string, sessionToken: string | null, input: unknown) {
  const subscription = normalizeSubscription(input as Parameters<typeof normalizeSubscription>[0]);
  const { sessionId, deviceId } = await currentDevice(userId, sessionToken);
  const endpointHash = hash(subscription.endpoint);
  const [existing] = await db.execute<RowDataPacket[]>('SELECT id, user_id FROM push_subscriptions WHERE endpoint_hash = ?', [endpointHash]);
  // Never transfer another account's endpoint without explicit unsubscribe by its authenticated owner.
  if (existing.length && existing[0].user_id !== userId) throw badRequest('NOTIFICATION_DEVICE_FOREIGN', 'This device subscription belongs to another account. Disable and enable notifications again.');
  await db.execute("DELETE FROM push_subscriptions WHERE user_id = ? AND device_id = ? AND transport = 'webpush' AND endpoint_hash <> ?", [userId, deviceId, endpointHash]);
  const [count] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM push_subscriptions WHERE user_id = ?', [userId]);
  if (!existing.length && Number(count[0]?.total) >= 20) throw badRequest('NOTIFICATION_DEVICE_LIMIT', 'Maximum notification devices reached');
  await db.execute(`INSERT IGNORE INTO push_subscriptions (id, user_id, session_id, device_id, endpoint, endpoint_hash, p256dh, auth)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  [existing[0]?.id || crypto.randomUUID(), userId, sessionId, deviceId, subscription.endpoint, endpointHash, subscription.keys.p256dh, subscription.keys.auth]);
  await db.execute('UPDATE push_subscriptions SET session_id = ?, device_id = ?, p256dh = ?, auth = ?, updated_at = UTC_TIMESTAMP() WHERE user_id = ? AND endpoint_hash = ?',
    [sessionId, deviceId, subscription.keys.p256dh, subscription.keys.auth, userId, endpointHash]);
  const [owners] = await db.execute<RowDataPacket[]>('SELECT user_id FROM push_subscriptions WHERE endpoint_hash = ?', [endpointHash]);
  if (owners[0]?.user_id !== userId) throw badRequest('NOTIFICATION_DEVICE_FOREIGN', 'This device subscription belongs to another account. Disable and enable notifications again.');
  return { subscribed: true };
}
async function unsubscribe(userId: string, endpoint: unknown) {
  if (typeof endpoint !== 'string' || endpoint.length > 4096) throw badRequest('NOTIFICATION_ENDPOINT_INVALID', 'Invalid subscription endpoint');
  await db.execute('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint_hash = ?', [userId, hash(endpoint)]);
  return { subscribed: false };
}
async function subscriptionStatus(userId: string, endpoint: unknown) {
  if (!endpoint || typeof endpoint !== 'string' || endpoint.length > 4096) return false;
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT p.id FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id
    WHERE p.user_id = ? AND p.endpoint_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, [userId, hash(endpoint)]);
  return rows.length > 0;
}

// What Settings shows for this device: whether the server still has its
// subscription, when its session ends, and the latest delivery outcome.
async function deviceStatus(userId: string, endpoint: unknown) {
  if (!endpoint || typeof endpoint !== 'string' || endpoint.length > 4096) return { subscribed: false };
  const [devices] = await db.execute<RowDataPacket[]>(`SELECT p.id, s.expires_at FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id
    WHERE p.user_id = ? AND p.endpoint_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, [userId, hash(endpoint)]);
  if (!devices.length) return { subscribed: false };
  // An app that was offline holds pending deliveries until they expire; those no longer wait.
  const [[summary]] = await db.execute<RowDataPacket[]>(`SELECT MAX(CASE WHEN d.status = 'sent' THEN d.delivered_at END) AS last_sent_at,
    SUM(d.status = 'pending' AND e.expires_at > UTC_TIMESTAMP()) AS pending FROM notification_deliveries d JOIN notification_events e ON e.id = d.event_id
    WHERE d.subscription_id = ?`, [devices[0].id]);
  const [failures] = await db.execute<RowDataPacket[]>(`SELECT d.last_error, e.created_at FROM notification_deliveries d JOIN notification_events e ON e.id = d.event_id
    WHERE d.subscription_id = ? AND d.last_error IS NOT NULL ORDER BY e.created_at DESC LIMIT 1`, [devices[0].id]);
  const iso = (value: unknown) => value ? asUtcDate(value).toISOString() : null;
  const lastSentAt = iso(summary?.last_sent_at);
  // A problem with a notification older than the latest delivery is resolved.
  const failure = failures[0] && (!lastSentAt || asUtcDate(failures[0].created_at).toISOString() > lastSentAt) ? failures[0] : null;
  return {
    subscribed: true,
    sessionExpiresAt: iso(devices[0].expires_at),
    lastSentAt,
    pending: Number(summary?.pending || 0),
    lastError: failure ? { message: trMaybe(await currentLanguage(), failure.last_error), at: iso(failure.created_at) } : null,
  };
}

// One pipeline for every notification (F6), in fixed stages:
//   source event -> filters -> rendering at the privacy level -> per-device delivery
// - Filters: the kind's module is on (enqueueEvent, deliverBatch); the
//   person's filters for the source (mail account and folder, calendar); and
//   the privacy level their settings and the administrator's policies resolve
//   to (settings.ts applies a policy floor: strictest wins).
// - Rendering happens here, on the server, before anything is stored or sent:
//   a hidden sender, subject or title is in no field of the payload.
// - Filters and rendering run again before each delivery (currentPayload), so
//   a message filed to Junk or read, a calendar switched off, or a stricter
//   level chosen after the notification was queued is honoured.
// - The device's own app lock hides nothing: the level decides. Only a
//   device short of the lock the person's policies require gets the kind's
//   'none' text (contentHidden), decided at every send from the device's
//   state then; only the person's text is stored, never one device's.
// A kind declares its module, its source, its filters and level, its
// renderings per level and its expiry; a new kind is one entry. Kinds without
// private content (test, session, recording) keep their fixed text and only
// say whether they still apply.
interface Rendering { title: string; body: string }
type Render<S> = (source: S, payload: NotificationPayload, lang: Lang) => Rendering;
interface SourceKind<S> {
  module: 'mail' | 'calendar' | 'chat';
  /** The source as it is now; null when it is gone or no longer news (read, a draft, done, hidden). */
  load(userId: string, sourceId: string, connection: SqlExecutor, payload: NotificationPayload): Promise<S | null>;
  /** Whether the queued payload still describes the source (a reminder's occurrence and offset). */
  matches?(source: S, payload: NotificationPayload, now: number): boolean;
  /** The person's filters for this source and the level they resolve to; null when filtered out. */
  level(userId: string, source: S, connection: SqlExecutor): Promise<string | null>;
  /** What each level shows; 'none' is also used for a level the kind does not know. */
  render: { none: Render<S> } & Record<string, Render<S>>;
  expiresAt(source: S, payload: NotificationPayload, now: number): Date;
  /** Sent only to devices that joined Chat. */
  joinedChatDevices?: true;
  /** Sent only to Android apps that ring for a call (their device reported the capability calls). */
  ringingDevices?: true;
}
interface FixedKind {
  module: 'recordings' | 'mail' | 'chat' | null;
  joinedChatDevices?: true;
  /** Whether it still applies; 'none' when it does, but the person's level now allows only the 'none' text. */
  current?(row: EventRow, payload: NotificationPayload, connection: SqlExecutor): Promise<boolean | 'none'>;
  /** The text while the device hides content; without one the fixed text carries nothing private and stays. */
  none?: Rendering;
}
type KindSpec = SourceKind<unknown> | FixedKind;
const defineSourceKind = <S>(kind: SourceKind<S>) => kind as unknown as SourceKind<unknown>;
const isSourceKind = (kind: KindSpec): kind is SourceKind<unknown> => 'load' in kind;
const DAY_MS = 86400000;

interface MailSource extends RowDataPacket {
  id: string; subject: string | null; from_name: string | null; from_address: string | null; folder: string;
  mail_account_id: string | null; folder_id: string | null; special_use: string | null;
}
type CalendarSource = RowDataPacket & { id: string; user_id: string; calendar_id: string | null; title: string | null; start_time: unknown; all_day?: boolean | number | null; all_day_zone?: unknown;
  reminders?: unknown; reminder_minutes?: unknown; todo_status: string; is_visible: boolean | number | null; is_todo_only: boolean | number };

// The values of the record a source names; where it names none (or one that
// is gone), the defaults under the person's policies (the least detail among them).
async function scopedValues<S extends 'mail_account' | 'calendar'>(scope: S, userId: string, id: string | null, connection: SqlExecutor): Promise<SettingValuesByScope[S]> {
  if (!id) return defaultSettingValues(scope, userId, connection);
  try {
    return await settingValues(scope, userId, id, connection);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return defaultSettingValues(scope, userId, connection);
    throw error;
  }
}
async function loadMail(userId: string, emailId: string, connection: SqlExecutor) {
  const [rows] = await connection.execute<MailSource[]>(`SELECT e.id, e.subject, e.from_name, e.from_address, e.folder, e.mail_account_id, e.is_draft, e.is_read,
    f.id AS folder_id, f.special_use FROM emails e LEFT JOIN mail_folders f ON f.user_id = e.user_id AND f.slug = e.folder
    WHERE e.id = ? AND e.user_id = ?`, [emailId, userId]);
  const email = rows[0];
  return !email || email.is_draft || email.is_read ? null : email;
}
// The account's switch and folder filter: folders by role (the default leaves
// out Junk, Sent, Drafts, Trash and Archive of every account) or by id.
async function mailLevel(userId: string, email: MailSource, connection: SqlExecutor) {
  const settings = await scopedValues('mail_account', userId, email.mail_account_id, connection);
  if (!settings.notify_enabled) return null;
  const roles = mailFolderRoles({ slug: email.folder, special_use: email.special_use });
  const selected = settings.notify_folders.some(ref => ref.startsWith('role:') ? roles.includes(ref.slice(5)) : !!email.folder_id && ref === `folder:${email.folder_id}`);
  if (settings.notify_folder_mode === 'only' ? !selected : selected) return null;
  if (settings.quiet_hours_enabled && await inQuietHours(userId, settings.quiet_hours_start, settings.quiet_hours_end, connection)) return null;
  return settings.notify_detail;
}
// The zone the person saved; null when their devices' own applies, which the server does not know.
async function zoneOf(userId: string, connection: SqlExecutor) {
  const [[user]] = await connection.execute<RowDataPacket[]>('SELECT timezone FROM users WHERE id = ?', [userId]);
  return isValidTimeZone(user?.timezone) ? user.timezone : null;
}
// Minutes after midnight in the person's time zone; an end before the start
// runs over midnight. Checked again at delivery, so a held one is dropped.
async function inQuietHours(userId: string, start: number, end: number, connection: SqlExecutor) {
  const { hour, minute } = utcToZonedFields(Date.now(), resolveUserTimeZone(await zoneOf(userId, connection)));
  const now = hour * 60 + minute;
  return start <= end ? now >= start && now < end : now >= start || now < end;
}
/**
 * An event as one person sees it now: their own, or one of a calendar they
 * still read (access is asked again at every enqueue and delivery, so
 * nothing needs deleting when it ends), with their own on/off and reminders.
 */
async function reachedCalendarEvent(userId: string, eventId: string, connection: SqlExecutor) {
  const [events] = await connection.execute<CalendarSource[]>('SELECT e.*, c.is_visible FROM calendar_events e LEFT JOIN calendar_calendars c ON c.id = e.calendar_id WHERE e.id = ?', [eventId]);
  let event = events[0];
  if (!event) return null;
  const shares = require('./calendar-shares') as typeof import('./calendar-shares');
  if (event.user_id !== userId) {
    if (!event.calendar_id || !(await shares.levelOn(userId, event.calendar_id, connection).then(level => level && shares.atLeast(level, 'read')))) return null;
    event = { ...event, is_visible: (await shares.viewsOfCalendars(userId, [event.calendar_id], connection)).get(event.calendar_id)!.is_visible } as CalendarSource;
  }
  return (await (require('./calendar') as typeof import('./calendar')).ownReminders(userId, [event], connection))[0];
}
async function loadCalendarEvent(userId: string, eventId: string, connection: SqlExecutor) {
  const event = await reachedCalendarEvent(userId, eventId, connection);
  return !event || event.is_visible === 0 || event.is_visible === false || ['done', 'cancelled'].includes(event.todo_status) ? null : event;
}
type ChangeSource = { title: string; calendar_id: string; actor: string; action: string };
// One whole sentence per change, so another language can order its words.
const CHANGE_SENTENCES: Readonly<Record<string, (actor: string, title: string) => Msg>> = {
  created: (actor, title) => msg`${actor} added ${title}`, changed: (actor, title) => msg`${actor} changed ${title}`,
  ticked: (actor, title) => msg`${actor} ticked ${title}`, point: (actor, title) => msg`${actor} added a point to ${title}`, deleted: (actor, title) => msg`${actor} deleted ${title}`,
};
const AI_CHANGE_SENTENCES: typeof CHANGE_SENTENCES = {
  created: (actor, title) => msg`${actor} added ${title} through an AI assistant`, changed: (actor, title) => msg`${actor} changed ${title} through an AI assistant`,
  ticked: (actor, title) => msg`${actor} ticked ${title} through an AI assistant`, point: (actor, title) => msg`${actor} added a point to ${title} through an AI assistant`,
  deleted: (actor, title) => msg`${actor} deleted ${title} through an AI assistant`,
};
/** Another person's change to an event of a calendar the person still reads and asked to hear about; a deleted one is read from the bin. */
async function loadCalendarChange(userId: string, eventId: string, connection: SqlExecutor, payload: NotificationPayload): Promise<ChangeSource | null> {
  const [[row]] = await connection.execute<RowDataPacket[]>(payload.action === 'deleted'
    ? 'SELECT title, calendar_id FROM bin_items WHERE item_id = ? AND calendar_id IS NOT NULL AND restored_at IS NULL ORDER BY deleted_at DESC LIMIT 1'
    : 'SELECT title, calendar_id FROM calendar_events WHERE id = ?', [eventId]);
  if (!row?.calendar_id) return null;
  const shares = require('./calendar-shares') as typeof import('./calendar-shares');
  const level = await shares.levelOn(userId, String(row.calendar_id), connection);
  if (!level || !shares.atLeast(level, 'read')) return null;
  const [[wants]] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM calendar_views WHERE calendar_id = ? AND user_id = ? AND notify_changes = TRUE', [row.calendar_id, userId]);
  const [[actor]] = await connection.execute<RowDataPacket[]>('SELECT COALESCE(full_name, email) AS name FROM users WHERE id = ?', [String(payload.actorId ?? '')]);
  if (!wants || !actor) return null;
  return { title: String(row.title || ''), calendar_id: String(row.calendar_id), actor: String(actor.name), action: Object.hasOwn(CHANGE_SENTENCES, String(payload.action)) ? String(payload.action) : 'changed' };
}
type SnoozeSource = MailSource & { returned_at: string };
// The message as it came back: still back (not snoozed again), and not a draft.
async function loadReturnedSnooze(userId: string, emailId: string, connection: SqlExecutor) {
  const [rows] = await connection.execute<SnoozeSource[]>(`SELECT id, subject, from_name, from_address, folder, mail_account_id,
      DATE_FORMAT(snooze_returned_at, '%Y-%m-%dT%H:%i:%sZ') AS returned_at
    FROM emails WHERE id = ? AND user_id = ? AND is_draft = FALSE AND snooze_returned_at IS NOT NULL AND snoozed_until IS NULL`, [emailId, userId]);
  return rows[0] ?? null;
}
async function snoozeLevel(userId: string, email: SnoozeSource, connection: SqlExecutor) {
  return (await scopedValues('mail_account', userId, email.mail_account_id, connection)).notify_detail;
}
/** Says that a scheduled send did not go out, or may not have. */
// One per schedule key and outcome: a rescheduled send has a new key.
async function enqueueScheduledSendProblem({ userId, emailId, scheduleId, sendKey, status }: { userId: string; emailId: string; scheduleId: string; sendKey: string; status: 'failed' | 'unknown' }) {
  return inTransaction(db, connection => enqueueEvent({ userId, dedupeKey: `scheduled-send:${sendKey}:${status}`, kind: 'scheduled-send', sourceId: scheduleId,
    title: status === 'failed' ? s('Scheduled email not sent') : s('Scheduled email may not have been sent'),
    body: status === 'failed' ? s('Open Drafts to see why and send it again.') : s('Check Sent before sending it again.'),
    url: `/mail?folder=drafts&email=${encodeURIComponent(emailId)}`, expiresAt: new Date(Date.now() + DAY_MS) }, connection));
}
/** Asks the person's devices in Chat to approve a waiting one; at most one in ten minutes per device. */
async function enqueueChatDeviceApproval(userId: string, chatDeviceId: string) {
  return inTransaction(db, connection => enqueueEvent({ userId, dedupeKey: `chat_device:${chatDeviceId}:${Math.floor(Date.now() / 600000)}`, kind: 'chat_device',
    sourceId: chatDeviceId, title: s('Approve a new device?'), body: s('A device signed in to your account asks to join your chats.'),
    url: `/chat?approve=${encodeURIComponent(chatDeviceId)}`, expiresAt: new Date(Date.now() + 600000) }, connection));
}
/** "Sign in again" for a mailbox that signs in at `provider`, once per failure; kept for seven days while it applies. */
async function enqueueMailSignIn(userId: string, accountId: string, provider: string) {
  const [[account]] = await db.execute<RowDataPacket[]>('SELECT email_address FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, userId]);
  if (!account) return null;
  // At the account's lowest detail level no address, as its other mail notifications.
  const named = (await scopedValues('mail_account', userId, accountId, db)).notify_detail !== 'none';
  return inTransaction(db, connection => enqueueEvent({ userId, dedupeKey: `mail-sign-in:${accountId}:${Date.now()}`, kind: 'mail-sign-in', sourceId: accountId,
    title: named ? msg`Sign in to ${account.email_address} again` : s('A mail account needs attention'), body: msg`${provider} ended UniHub's access to this mailbox. Your mail is kept.`,
    url: `/mail?account=${encodeURIComponent(accountId)}`, expiresAt: new Date(Date.now() + 7 * DAY_MS) }, connection));
}
/** Tells everyone who manages the server's settings about a provider's registration; `key` makes it once. */
async function enqueueRegistrationNotice(key: string, body: string | Msg, { title, url }: { title: string; url: string }) {
  const roles = Object.entries(ROLE_PERMISSIONS).filter(([, granted]) => granted.includes('server.settings')).map(([role]) => role);
  const [people] = await db.execute<RowDataPacket[]>(`SELECT id FROM users WHERE is_active = TRUE AND role IN (${roles.map(() => '?').join(', ')})`, roles);
  for (const { id } of people) {
    await inTransaction(db, connection => enqueueEvent({ userId: String(id), dedupeKey: `provider-registration:${key}`, kind: 'provider-registration',
      title, body, url, expiresAt: new Date(Date.now() + 7 * DAY_MS) }, connection));
  }
}
/** Tells everyone who reads the security log about a finding (security-rules.ts); keyed on the finding's id, once. Never an address. */
async function enqueueSecurityFinding(findingId: string, { title, body }: Rendering) {
  const roles = Object.entries(ROLE_PERMISSIONS).filter(([, granted]) => granted.includes('audit.read')).map(([role]) => role);
  const [people] = await db.execute<RowDataPacket[]>(`SELECT id FROM users WHERE is_active = TRUE AND role IN (${roles.map(() => '?').join(', ')})`, roles);
  for (const { id } of people) {
    await inTransaction(db, connection => enqueueEvent({ userId: String(id), dedupeKey: `security:${findingId}`, kind: 'security-finding', sourceId: findingId,
      title, body, url: '/admin/security', expiresAt: new Date(Date.now() + 7 * DAY_MS) }, connection));
  }
}
/** "New sign-in to your account" for a sign-in on a new device; nobody can switch it off. */
async function enqueueNewSignIn(userId: string, dedupeKey: string, body: string | Msg) {
  return inTransaction(db, connection => enqueueEvent({ userId, dedupeKey: `new-sign-in:${dedupeKey}`, kind: 'new-sign-in',
    title: s('New sign-in to your account'), body, url: '/settings?section=security', expiresAt: new Date(Date.now() + 7 * DAY_MS) }, connection));
}
/** "An AI app was connected to your account", once per connection, on every device but the one that approved it. */
async function enqueueAiConnection({ userId, connectionId, client, admin, approvedOn }: { userId: string; connectionId: string; client: string; admin: boolean; approvedOn: string | null }) {
  return inTransaction(db, connection => enqueueEvent({ userId, dedupeKey: `ai-connection:${connectionId}`, kind: 'ai-connection', sourceId: connectionId,
    title: s('An AI app was connected to your account'),
    body: admin ? msg`An application that calls itself "${client}" can now use the administration tools. Not you? Revoke it in Settings › AI access.`
      : msg`An application that calls itself "${client}" can now use your UniHub data. Not you? Revoke it in Settings › AI access.`,
    url: '/settings?section=ai-access', expiresAt: new Date(Date.now() + 7 * DAY_MS), exceptDevice: approvedOn }, connection));
}
/** Announces a snoozed message that came back, in the transaction that returned it. */
async function enqueueSnoozeReturn({ userId, emailId, returnedAt }: { userId: string; emailId: string; returnedAt: string }, connection: SqlExecutor) {
  return enqueueFromSource({ kind: 'snooze', userId, sourceId: emailId, dedupeKey: `snooze:${emailId}:${returnedAt}`,
    url: `/mail?email=${encodeURIComponent(emailId)}`, data: { emailId, returnedAt } }, connection);
}

// Each calendar on or off; how much shows is the person's reminder level.
async function calendarLevel(userId: string, event: Pick<CalendarSource, 'calendar_id'>, connection: SqlExecutor) {
  if (!(await scopedValues('calendar', userId, event.calendar_id, connection)).notify_enabled) return null;
  return (await settingValues('user', userId, userId, connection)).reminder_notification_detail;
}
const senderOf = (email: MailSource, lang: Lang) => String(email.from_name || email.from_address || tr(lang, 'Unknown sender'));
const subjectOf = (email: MailSource, lang: Lang) => email.subject || tr(lang, '(No subject)');
const newCalendarItem = (title: string) => defineSourceKind<CalendarSource>({
  module: 'calendar', load: loadCalendarEvent, level: calendarLevel,
  render: { full: (event, _payload, lang) => ({ title: tr(lang, title), body: String(event.title || '') }), none: (_event, _payload, lang) => ({ title: tr(lang, title), body: '' }) },
  expiresAt: (_event, _payload, now) => new Date(now + DAY_MS),
});

const chat = () => require('./chat') as typeof import('./chat');
const calls = () => require('./chat-calls') as typeof import('./chat-calls');
const callLevel = async (userId: string, _call: unknown, connection: SqlExecutor) => (await settingValues('user', userId, userId, connection)).chat_notification_detail;
const person = (name: string | null, lang: Lang) => name ?? tr(lang, 'Deleted person');
const callTitle = ({ caller, chat: name }: import('./chat-calls').CallNotice, lang: Lang) => name === null ? person(caller, lang) : tr(lang, msg`${person(caller, lang)} in ${name}`);
// A group chat names itself; a direct one is its sender.
const chatTitle = ({ sender, chat: name, mentioned }: import('./chat').ChatNotificationSource, lang: Lang) =>
  name === null ? person(sender, lang) : tr(lang, mentioned ? msg`${person(sender, lang)} mentioned you in ${name}` : msg`${person(sender, lang)} in ${name}`);

const KINDS: Readonly<Record<string, KindSpec>> = Object.freeze({
  mail: defineSourceKind<MailSource>({
    module: 'mail', load: loadMail, level: mailLevel,
    render: {
      full: (email, _payload, lang) => ({ title: tr(lang, 'New Email'), body: `${senderOf(email, lang)}: ${subjectOf(email, lang)}` }),
      sender: (email, _payload, lang) => ({ title: tr(lang, 'New Email'), body: senderOf(email, lang) }),
      none: (_email, _payload, lang) => ({ title: tr(lang, 'New Email'), body: '' }),
    },
    expiresAt: (_email, _payload, now) => new Date(now + DAY_MS),
  }),
  // A snoozed message that came back (mail-snooze.ts). The person asked for it,
  // so the account's folder filter and switch do not apply; its detail level does.
  snooze: defineSourceKind<SnoozeSource>({
    module: 'mail', load: loadReturnedSnooze, level: snoozeLevel,
    matches: (email, payload) => payload.returnedAt === email.returned_at,
    render: {
      full: (email, _payload, lang) => ({ title: tr(lang, 'Snoozed email is back'), body: `${senderOf(email, lang)}: ${subjectOf(email, lang)}` }),
      sender: (email, _payload, lang) => ({ title: tr(lang, 'Snoozed email is back'), body: senderOf(email, lang) }),
      none: (_email, _payload, lang) => ({ title: tr(lang, 'Snoozed email is back'), body: '' }),
    },
    expiresAt: (_email, _payload, now) => new Date(now + DAY_MS),
  }),
  calendar: newCalendarItem(s('New Calendar Event')),
  todo: newCalendarItem(s('New ToDo')),
  reminder: defineSourceKind<CalendarSource & { zone: string | null }>({
    module: 'calendar', level: calendarLevel,
    load: async (userId, eventId, connection) => {
      const event = await loadCalendarEvent(userId, eventId, connection);
      return event && { ...event, zone: await zoneOf(userId, connection) };
    },
    matches: (event, payload, now) => reminderIsCurrent(event, payload, now),
    render: {
      full: (event, payload, lang) => ({ title: String(event.title || ''), body: reminderText(event, Number(payload.reminderMinutes), event.zone, lang) }),
      none: (event, _payload, lang) => ({ title: tr(lang, event.is_todo_only ? 'ToDo reminder' : 'Event reminder'), body: '' }),
    },
    expiresAt: (event, payload) => new Date(asUtcDate(event.start_time).getTime() - Number(payload.reminderMinutes) * 60000 + REMINDER_GRACE_MS),
  }),
  // Another person changed an event of a calendar the person switched change notifications on for.
  'calendar-change': defineSourceKind<ChangeSource>({
    module: 'calendar', load: loadCalendarChange, level: calendarLevel,
    render: {
      full: (change, payload, lang) => ({ title: tr(lang, 'Shared calendar'), body: tr(lang, (payload.ai ? AI_CHANGE_SENTENCES : CHANGE_SENTENCES)[change.action](change.actor, change.title)) }),
      none: (_change, _payload, lang) => ({ title: tr(lang, 'A shared calendar changed'), body: '' }),
    },
    expiresAt: (_change, _payload, now) => new Date(now + DAY_MS),
  }),
  // A calendar offered to the person, handed over from them, or archived (calendar-ownership.ts).
  'calendar-ownership': defineSourceKind<NonNullable<Awaited<ReturnType<typeof import('./calendar-ownership').ownershipNotice>>>>({
    module: 'calendar', load: (userId, calendarId, connection, payload) => (require('./calendar-ownership') as typeof import('./calendar-ownership')).ownershipNotice(userId, calendarId, connection, payload),
    // Not a calendar's events: its switch does not apply, the person's detail does.
    level: async (userId, _notice, connection) => (await settingValues('user', userId, userId, connection)).reminder_notification_detail,
    render: {
      full: ({ notice, other, ...calendar }, _payload, lang) => {
        const name = calendarName(lang, calendar);
        return notice === 'offered' ? { title: tr(lang, 'Calendar offered to you'), body: tr(lang, msg`${other} offers you ${name}`) }
          : notice === 'archived' ? { title: tr(lang, 'Calendar archived'), body: tr(lang, msg`${name} is read-only now`) }
            : { title: tr(lang, 'Calendar handed over'), body: tr(lang, msg`${name} now belongs to ${other}`) };
      },
      none: (_notice, _payload, lang) => ({ title: tr(lang, "A calendar's owner changed"), body: '' }),
    },
    expiresAt: (_notice, _payload, now) => new Date(now + 7 * DAY_MS),
  }),
  // A task or point given to the person, or one they gave someone done or handed back (task-assign.ts).
  // Addressed to one person, so not a change notice: "notify me of others' changes" does not apply.
  'task-assigned': defineSourceKind<NonNullable<Awaited<ReturnType<typeof import('./task-assign').taskNotice>>>>({
    module: 'calendar', load: (userId, eventId, connection, payload) => (require('./task-assign') as typeof import('./task-assign')).taskNotice(userId, eventId, connection, payload),
    level: calendarLevel,
    render: {
      full: ({ notice, actor, title }, payload, lang) => (payload.ai
        ? notice === 'assigned' ? { title: tr(lang, 'Task for you'), body: tr(lang, msg`${actor} gave you this task through an AI assistant: ${title}`) }
          : notice === 'done' ? { title: tr(lang, 'Task done'), body: tr(lang, msg`${actor} finished ${title} through an AI assistant`) } : { title: tr(lang, 'Task handed back'), body: tr(lang, msg`${actor} handed back ${title} through an AI assistant`) }
        : notice === 'assigned' ? { title: tr(lang, 'Task for you'), body: `${actor}: ${title}` }
          : notice === 'done' ? { title: tr(lang, 'Task done'), body: tr(lang, msg`${actor} finished ${title}`) } : { title: tr(lang, 'Task handed back'), body: tr(lang, msg`${actor} handed back ${title}`) }),
      none: ({ notice }, _payload, lang) => ({ title: tr(lang, notice === 'assigned' ? 'A task was given to you' : notice === 'done' ? 'A task you gave someone is done' : 'A task you gave someone was handed back'), body: '' }),
    },
    expiresAt: (_notice, _payload, now) => new Date(now + 7 * DAY_MS),
  }),
  // A chat message (services/chat.ts): the server cannot read it, and a
  // notification never carries its text.
  chat: defineSourceKind<import('./chat').ChatNotificationSource>({
    module: 'chat', load: (userId, messageId, connection, payload) => chat().notificationSource(userId, messageId, connection, payload),
    level: async (userId, _message, connection) => (await settingValues('user', userId, userId, connection)).chat_notification_detail,
    render: {
      full: (message, _payload, lang) => ({ title: chatTitle(message, lang), body: tr(lang, 'New message') }),
      sender: (message, _payload, lang) => ({ title: chatTitle(message, lang), body: tr(lang, 'New message') }),
      none: (_message, _payload, lang) => ({ title: tr(lang, 'New message'), body: '' }),
    },
    expiresAt: (_message, _payload, now) => new Date(now + DAY_MS),
    joinedChatDevices: true,
  }),
  // A call rings on the callee's phones, or stops ringing there (chat-calls.ts).
  // The app hands it to Android's call handling, which shows the title as the caller.
  call: defineSourceKind<import('./chat-calls').CallNotice>({
    module: 'chat', load: (userId, callId, connection, payload) => calls().callNotice(userId, callId, connection, payload), level: callLevel,
    render: { full: (call, _payload, lang) => ({ title: callTitle(call, lang), body: tr(lang, 'Incoming call') }), sender: (call, _payload, lang) => ({ title: callTitle(call, lang), body: tr(lang, 'Incoming call') }),
      none: (_call, _payload, lang) => ({ title: tr(lang, 'Incoming call'), body: '' }) },
    expiresAt: (call, payload, now) => new Date((payload.call as { event?: unknown } | undefined)?.event === 'ring' ? call.ringsUntil : now + 15000),
    joinedChatDevices: true,
    ringingDevices: true,
  }),
  // A call the person missed, until its entry in the chat is read.
  call_missed: defineSourceKind<import('./chat-calls').CallNotice>({
    module: 'chat', load: (userId, callId, connection, payload) => calls().callNotice(userId, callId, connection, payload, 'call_missed'), level: callLevel,
    render: { full: (call, _payload, lang) => ({ title: tr(lang, msg`Missed call from ${callTitle(call, lang)}`), body: '' }), sender: (call, _payload, lang) => ({ title: tr(lang, msg`Missed call from ${callTitle(call, lang)}`), body: '' }),
      none: (_call, _payload, lang) => ({ title: tr(lang, 'Missed call'), body: '' }) },
    expiresAt: (_call, _payload, now) => new Date(now + DAY_MS),
    joinedChatDevices: true,
  }),
  // A group chat's call started that did not ring the person, while it goes on and they are not in it.
  call_started: defineSourceKind<import('./chat-calls').CallNotice>({
    module: 'chat', load: (userId, callId, connection, payload) => calls().callNotice(userId, callId, connection, payload, 'call_started'), level: callLevel,
    render: { full: (call, _payload, lang) => ({ title: tr(lang, msg`${person(call.caller, lang)} started a call in ${call.chat}`), body: '' }), sender: (call, _payload, lang) => ({ title: tr(lang, msg`${person(call.caller, lang)} started a call in ${call.chat}`), body: '' }),
      none: (_call, _payload, lang) => ({ title: tr(lang, 'Call started'), body: '' }) },
    expiresAt: (_call, _payload, now) => new Date(now + DAY_MS),
    joinedChatDevices: true,
  }),
  // A waiting chat device of the person asks to be approved (chat-devices.ts),
  // while its request is open. Nothing private: the same text on a locked device.
  chat_device: {
    module: 'chat',
    joinedChatDevices: true,
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT id FROM chat_devices WHERE id = ? AND user_id = ? AND approved_at IS NULL AND device_id IS NOT NULL
        AND pair_public IS NOT NULL AND pair_requested_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE`, [row.source_id, row.user_id]);
      return rows.length > 0;
    },
  },
  recording: {
    module: 'recordings',
    // An upload that moved on, finished or was cancelled needs no warning.
    async current(row: EventRow, payload: NotificationPayload, connection: SqlExecutor) {
      const [uploads] = await connection.execute<RowDataPacket[]>('SELECT bytes_received FROM recording_uploads WHERE id = ? AND user_id = ?', [row.source_id, row.user_id]);
      return !!uploads[0] && Number(uploads[0].bytes_received) === Number(payload.bytesReceived);
    },
    none: { title: s('Recording not uploaded yet'), body: s('Open UniHub on the device that recorded it to finish.') },
  },
  // A scheduled send that did not go out (mail-scheduled-send.ts). No message
  // content: the person opens Drafts to see which one.
  'scheduled-send': {
    module: 'mail',
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [rows] = await connection.execute<RowDataPacket[]>("SELECT id FROM mail_scheduled_sends WHERE id = ? AND user_id = ? AND status IN ('failed', 'unknown')", [row.source_id, row.user_id]);
      return rows.length > 0;
    },
  },
  // A signed-in mailbox waits to be signed in again (oauth-providers.ts), until it is or the person disconnects it.
  'mail-sign-in': {
    module: 'mail',
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? AND provider IN ('microsoft', 'google')
        AND is_active = FALSE AND encrypted_password IS NULL AND disconnected_at IS NULL`, [row.source_id, row.user_id]);
      if (!rows.length) return false;
      // The address was named at the level when queued; a stricter level chosen since hides it.
      return (await scopedValues('mail_account', row.user_id, row.source_id, connection)).notify_detail === 'none' ? 'none' : true;
    },
    none: { title: s('A mail account needs attention'), body: '' },
  },
  // A provider's registration: its secret refused or (Microsoft's) about to expire. Administrators only.
  'provider-registration': {
    module: null,
    none: { title: s('Server settings need attention'), body: '' },
  },
  // A security finding, to administrators while it is open (security-rules.ts). Never an address.
  'security-finding': {
    module: null,
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [rows] = await connection.execute<RowDataPacket[]>("SELECT id FROM security_findings WHERE id = ? AND state = 'open'", [row.source_id]);
      return rows.length > 0;
    },
    none: { title: s('Security: review a sign-in'), body: '' },
  },
  // A sign-in to the person's account on a new device; the device in words only.
  'new-sign-in': {
    module: null,
    none: { title: s('New sign-in to your account'), body: '' },
  },
  // An AI app was connected (ai-access.ts), until the connection is over. Names the app as it calls itself.
  'ai-connection': {
    module: null,
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [rows] = await connection.execute<RowDataPacket[]>('SELECT id FROM ai_connections WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()', [row.source_id, row.user_id]);
      return rows.length > 0;
    },
    none: { title: s('An AI app was connected to your account'), body: '' },
  },
  session: {
    module: null,
    // Skip the warning once the session was renewed by opening the app.
    async current(row: EventRow, _payload: NotificationPayload, connection: SqlExecutor) {
      const [sessions] = await connection.execute<RowDataPacket[]>('SELECT id FROM sessions WHERE id = ? AND user_id = ? AND expires_at <= UTC_TIMESTAMP() + INTERVAL ? SECOND',
        [row.source_id, row.user_id, Math.ceil(SESSION_WARNING_MS / 1000)]);
      return sessions.length > 0;
    },
  },
  test: { module: null },
});
for (const id of CHAT_MANIFEST.notificationKinds) if (KINDS[id]?.module !== CHAT_MANIFEST.module.id) throw new Error(`Notification kind ${id} is not registered`);
const kindOf = (kind: string): KindSpec | null => Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : null;
const clip = ({ title, body }: Rendering): Rendering => ({ title: String(title || 'UniHub').slice(0, 120), body: String(body || '').slice(0, 400) });
// A fixed kind's text (a sentence or a Msg) in the recipient's language.
const sentence = (text: unknown) => text instanceof Msg ? text : String(text || '');
const textIn = (lang: Lang, { title, body }: { title?: unknown; body?: unknown }): Rendering => ({ title: tr(lang, sentence(title)), body: tr(lang, sentence(body)) });

// The filter and rendering stages of a source kind: null when the source is
// gone, no longer matches or is filtered out, else the text at its level.
async function prepare(kind: SourceKind<unknown>, userId: string, sourceId: string | null, payload: NotificationPayload, connection: SqlExecutor,
  { source: given, now = Date.now() }: { source?: unknown; now?: number } = {}) {
  const source = given ?? (sourceId ? await kind.load(userId, sourceId, connection, payload) : null);
  if (!source || (kind.matches && !kind.matches(source, payload, now))) return null;
  const level = await kind.level(userId, source, connection);
  if (!level) return null;
  // In the recipient's language; a notification already stored keeps its own.
  const lang = await userLanguage(userId, connection);
  const render = Object.prototype.hasOwnProperty.call(kind.render, level) ? kind.render[level] : kind.render.none;
  return { source, level, lang, rendering: clip(render(source, payload, lang)) };
}
/** The device a delivery goes to, as the privacy stage reads it: its lock state (undefined without a record), what the person's policies require, and whether their 2FA grace has ended. */
interface DeliveryDevice {
  id?: string;
  lock: DeviceLockState | undefined;
  requirement: Pick<AppLockRequiredDetails, 'required' | 'max_background'>;
  twoFactorRefused?: boolean;
}
// Whether the device is sent a kind's 'none' text: the policies require a
// lock for the kind's module and the device falls short, as the request
// boundary then refuses the module's routes. A kind without a module is
// covered by a whole-app requirement only. A delivery whose device has no
// record fails closed.
function contentHidden(module: KindSpec['module'] | undefined, device: DeliveryDevice) {
  // Refused every route until they set up 2FA, the person is sent no content either.
  if (!device.lock || device.twoFactorRefused) return true;
  const area = module ?? 'app';
  const required = device.requirement.required.includes('app') || device.requirement.required.includes(area);
  return required && appLockShortfall(device.lock.lock_applied, device.requirement);
}
// The payload a queued notification is delivered with now, or null when it
// no longer applies. A source kind is filtered and rendered again. `stored`
// is the person's text; `sent` is what the device shows, the kind's 'none'
// text when it is hidden there (without a device, the person's text).
async function currentPayload(row: EventRow, payload: NotificationPayload, connection: SqlExecutor, device: DeliveryDevice | null = null):
  Promise<{ stored: NotificationPayload; sent: NotificationPayload } | null> {
  const kind = kindOf(row.kind);
  const hidden = !!device && contentHidden(kind?.module, device);
  if (!kind) return { stored: payload, sent: hidden ? { ...payload, title: 'UniHub', body: '' } : payload };
  if (!isSourceKind(kind)) {
    const applies = kind.current ? await kind.current(row, payload, connection) : true;
    if (!applies) return null;
    const none = kind.none && (applies === 'none' || hidden) ? textIn(await userLanguage(row.user_id, connection), kind.none) : undefined;
    const stored = applies === 'none' ? { ...payload, ...none } : payload;
    return { stored, sent: hidden && none ? { ...payload, ...none } : stored };
  }
  const prepared = await prepare(kind, row.user_id, row.source_id, payload, connection);
  if (!prepared) return null;
  const stored = { ...payload, ...prepared.rendering };
  // Previews an earlier version stored with a chat message are never sent.
  const { previews: _sealed, ...shared }: NotificationPayload = stored;
  if (hidden) return { stored, sent: { ...shared, ...clip(kind.render.none(prepared.source, payload, prepared.lang)) } };
  return { stored, sent: shared };
}
// A subscription of a device that joined Chat, for the kinds sent only to those.
const JOINED_CHAT_DEVICE = 'EXISTS (SELECT 1 FROM chat_devices cd WHERE cd.device_id = p.device_id AND cd.user_id = p.user_id AND cd.approved_at IS NOT NULL)';
// The app of an Android device that can ring for a call.
const RINGING_DEVICE = `p.transport = 'android' AND ${ringsForCalls('p.device_id')}`;
// The user's devices that can still be reached: subscriptions of live sessions.
async function subscribedDevices(userId: string, connection: SqlExecutor, endpointHash: string | null = null, kind: string | null = null, exceptDevice: string | null = null) {
  const [devices] = await connection.execute<RowDataPacket[]>(`SELECT p.id FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id
    JOIN users u ON u.id = p.user_id WHERE p.user_id = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE
    ${endpointHash ? 'AND p.endpoint_hash = ?' : ''} ${exceptDevice ? 'AND NOT (p.device_id <=> ?)' : ''} ${kind && kindOf(kind)?.joinedChatDevices ? `AND ${JOINED_CHAT_DEVICE}` : ''}
    ${kind && (kindOf(kind) as SourceKind<unknown> | null)?.ringingDevices ? `AND ${RINGING_DEVICE}` : ''}`, [userId, ...(endpointHash ? [endpointHash] : []), ...(exceptDevice ? [exceptDevice] : [])]);
  return devices as { id: string }[];
}
async function queueDeliveries(eventId: string, devices: { id: string }[], connection: SqlExecutor) {
  for (const device of devices) await connection.execute(`INSERT IGNORE INTO notification_deliveries (event_id, subscription_id, available_at) VALUES (?, ?, UTC_TIMESTAMP())`, [eventId, device.id]);
}
// A held event is recorded without deliveries; releasing it later (mail) fills
// in its payload and queues the deliveries then. `render` (a source kind's
// filters and rendering) runs once the module and a reachable device are
// known, so a person without devices costs no settings lookups.
async function enqueueEvent({ userId, dedupeKey, kind, sourceId = null, title, body, url, expiresAt, data = {}, endpointHash = null, exceptDevice = null, held = false }: EventInput,
  connection: SqlExecutor = db, render?: () => Promise<(Rendering & { expiresAt: Date }) | null>) {
  const moduleId = kindOf(kind)?.module;
  if (moduleId && !await isModuleBackgroundEnabled(userId, moduleId, connection)) return null;
  const devices = await subscribedDevices(userId, connection, endpointHash, kind, exceptDevice);
  if (!devices.length) return null;
  const text = render ? await render() : { ...clip(textIn(await userLanguage(userId, connection), { title, body })), expiresAt };
  if (!text) return null;
  const eventId = crypto.randomUUID();
  const payload = { version: 1, userId, dedupeKey, kind, title: text.title, body: text.body, url, ...data, ...(held ? { held: true } : {}) };
  const [insert] = await connection.execute<ResultSetHeader>(`INSERT IGNORE INTO notification_events (id, user_id, event_key, kind, source_id, payload, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, [eventId, userId, hash(dedupeKey), kind, sourceId, JSON.stringify(payload), text.expiresAt]);
  if (!insert.affectedRows) return null;
  if (!held) await queueDeliveries(eventId, devices, connection);
  return eventId;
}
// The source stage of a source kind: the event is queued only when its
// filters let it through, with the text of its level.
async function enqueueFromSource({ kind: kindId, userId, sourceId, dedupeKey, url, data = {}, held = false, source, now = Date.now(), endpointHash = null }:
  { kind: string; userId: string; sourceId: string; dedupeKey: string; url: string; data?: Record<string, unknown>; held?: boolean; source?: unknown; now?: number; endpointHash?: string | null },
  connection: SqlExecutor) {
  const kind = kindOf(kindId);
  if (!kind || !isSourceKind(kind)) throw new Error(`Not a notification source kind: ${kindId}`);
  return enqueueEvent({ userId, dedupeKey, kind: kindId, sourceId, url, data, held, endpointHash, expiresAt: new Date(now) }, connection, async () => {
    const payload: NotificationPayload = { dedupeKey, ...data };
    const prepared = await prepare(kind, userId, sourceId, payload, connection, { source, now });
    return prepared && { ...prepared.rendering, expiresAt: kind.expiresAt(prepared.source, payload, now) };
  });
}
async function inTransaction<T>(connection: SqlExecutor, work: (transaction: SqlExecutor) => Promise<T>): Promise<T> {
  if (connection !== db) return work(connection);
  const transaction = await db.getConnection();
  try {
    await transaction.beginTransaction();
    const result = await work(transaction);
    await transaction.commit();
    return result;
  } catch (error) { await transaction.rollback(); throw error; }
  finally { transaction.release(); }
}
// The mail engine records an arrival before it downloads the message, so the
// sender and subject are not known yet. With `held`, the event is created in
// the same transaction as the arrival (fixing which messages count as new) and
// nothing is sent until the import releases it (releaseMailNotification). A
// message whose content never arrives expires unsent.
async function enqueueMailNotification({ userId, emailId, held = false }: { userId: string; emailId: string; held?: boolean }, connection: SqlExecutor = db): Promise<string | null> {
  return inTransaction(connection, transaction => enqueueFromSource({ kind: 'mail', userId, sourceId: emailId, dedupeKey: `mail:${emailId}`,
    url: `/mail?email=${encodeURIComponent(emailId)}`, data: { emailId }, held }, transaction));
}
// Called by the import that brings the message content, in its transaction:
// the held event gets the text of its level and its deliveries. A message
// read or filed away before its content arrived, or one the settings now
// filter out, stays unsent; an event that was already released is left alone.
async function releaseMailNotification({ userId, emailId }: { userId: string; emailId: string }, connection: SqlExecutor): Promise<string | null> {
  const [events] = await connection.execute<RowDataPacket[]>("SELECT id, payload FROM notification_events WHERE user_id = ? AND kind = 'mail' AND source_id = ? FOR UPDATE", [userId, emailId]);
  const event = events[0];
  if (!event || jsonValue(event.payload).held !== true) return null;
  const { held: _held, ...stored } = jsonValue(event.payload);
  const prepared = await prepare(KINDS.mail as SourceKind<unknown>, userId, emailId, stored, connection);
  if (!prepared) return null;
  const payload = { ...stored, ...prepared.rendering, url: `/mail?email=${encodeURIComponent(emailId)}` };
  await connection.execute('UPDATE notification_events SET payload = ? WHERE id = ? AND user_id = ?', [JSON.stringify(payload), event.id, userId]);
  await queueDeliveries(event.id, await subscribedDevices(userId, connection), connection);
  return event.id;
}
async function enqueueCalendarNotification({ userId, eventId }: { userId: string; eventId: string }, connection: SqlExecutor = db): Promise<string | null> {
  return inTransaction(connection, async transaction => {
    const event = await loadCalendarEvent(userId, eventId, transaction);
    if (!event) return null;
    const kind = event.is_todo_only ? 'todo' : 'calendar';
    return enqueueFromSource({ kind, userId, sourceId: event.id, dedupeKey: `${kind}:${event.id}`, source: event,
      url: `${event.is_todo_only ? '/todo' : '/calendar'}?event=${encodeURIComponent(event.id)}`, data: { eventId: event.id } }, transaction);
  });
}
/**
 * After a write to a calendar's events: everyone who switched change
 * notifications on for that calendar, never the person who changed it; at
 * most one per event (or series) and person in ten minutes.
 */
async function enqueueCalendarChange({ actorId, calendarId, eventId, seriesKey = null, action, notified = null }: { actorId: string; calendarId: string; eventId: string; seriesKey?: string | null; action: string; notified?: string | null }) {
  const [people] = await db.execute<RowDataPacket[]>('SELECT user_id FROM calendar_views WHERE calendar_id = ? AND notify_changes = TRUE AND user_id <> ? AND NOT (user_id <=> ?)', [calendarId, actorId, notified]);
  const bucket = Math.floor(Date.now() / 600000);
  for (const { user_id: userId } of people) {
    await inTransaction(db, cx => enqueueFromSource({ kind: 'calendar-change', userId: String(userId), sourceId: eventId, dedupeKey: `calendar-change:${seriesKey ?? eventId}:${bucket}`,
      url: action === 'deleted' ? '/calendar' : `/calendar?event=${encodeURIComponent(eventId)}`, data: { eventId, actorId, action, ...(requestOrigin()?.source === 'ai' ? { ai: true } : {}) } }, cx));
  }
}
async function enqueueTestNotification(userId: string, endpoint: unknown) {
  if (!await subscriptionStatus(userId, endpoint)) throw badRequest('NOTIFICATION_DEVICE_UNSUBSCRIBED', 'Enable notifications on this device first');
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const eventId = await enqueueEvent({ userId, dedupeKey: `test:${hash(endpoint)}:${Math.floor(Date.now() / 30000)}`, kind: 'test', title: s('UniHub notifications are working'),
      body: s('This notification was sent through the server to this device.'), url: '/settings', expiresAt: new Date(Date.now() + 3600000), endpointHash: hash(endpoint) }, connection);
    await connection.commit();
    return { queued: !!eventId };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

// Reads a little back: a write's transaction may commit after the pass that covered its time.
const REMINDER_SCAN_OVERLAP_MS = 10 * 1000;
// Schedules the reminders of the events written since the last scan, for
// everyone. Whether the person has Calendar on, a device, the calendar shown
// and still in reach is asked when a reminder is due, so none of those needs a
// new scan. A raised reminder_revision asks for one of all coming events.
async function reconcileReminders(connection: PoolConnection, now: Date) {
  const [settings] = await connection.execute<RowDataPacket[]>('SELECT last_reminder_scan_at, reminder_revision, scanned_revision FROM notification_config WHERE id = 1');
  const revision = settings[0]?.reminder_revision || 0;
  const scanAt = revision === (settings[0]?.scanned_revision || 0) ? settings[0]?.last_reminder_scan_at : null;
  const [events] = await connection.execute<(RowDataPacket & { id: string; user_id: string | null; start_time: unknown; reminders?: unknown; reminder_minutes?: unknown; todo_status: string })[]>(`SELECT id, user_id, series_id, start_time, reminders, reminder_minutes, todo_status
    FROM calendar_events WHERE ${scanAt ? 'updated_at >= ?' : 'start_time >= ?'}`, [new Date(scanAt ? asUtcDate(scanAt).getTime() - REMINDER_SCAN_OVERLAP_MS : now.getTime() - REMINDER_GRACE_MS)]);
  await connection.beginTransaction();
  try {
    for (const event of events) {
      const start = asUtcDate(event.start_time).getTime();
      const wanted: [string, number, Date][] = [];
      if (!['done', 'cancelled'].includes(event.todo_status) && Number.isFinite(start)) {
        // Each person's own reminders (an event's row before its series'); the owner without any has the event's.
        const [own] = await connection.execute<RowDataPacket[]>('SELECT user_id, reminders FROM calendar_reminders WHERE event_id = ? OR series_id = ? ORDER BY event_id IS NULL',
          [event.id, event.series_id ?? null]);
        const people = new Map<string, typeof event>();
        for (const row of own) if (!people.has(String(row.user_id))) people.set(String(row.user_id), { ...event, reminders: row.reminders, reminder_minutes: null });
        if (event.user_id && !people.has(event.user_id)) people.set(event.user_id, event);
        for (const [person, reminders] of people) {
          for (const minutes of reminderMinutes(reminders)) {
            const dueAt = start - minutes * 60000;
            // Late already (the event comes from the bin, or its time was changed): only while it has not begun.
            if (dueAt >= now.getTime() - (start > now.getTime() ? REMINDER_GRACE_MS : REMINDER_LATE_MS)) wanted.push([person, minutes, new Date(dueAt)]);
          }
        }
      }
      await connection.execute(`DELETE FROM notification_reminders WHERE event_id = ? ${wanted.length ? `AND (user_id, minutes) NOT IN (${wanted.map(() => '(?, ?)').join(', ')})` : ''}`,
        [event.id, ...wanted.flatMap(([person, minutes]) => [person, minutes])]);
      // One already queued for this time stays queued: a device registered since is not sent it late.
      for (const reminder of wanted) {
        await connection.execute(`INSERT INTO notification_reminders (event_id, user_id, minutes, due_at) VALUES (?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE queued_at = IF(due_at = VALUES(due_at), queued_at, NULL), due_at = VALUES(due_at)`, [event.id, ...reminder]);
      }
    }
    await connection.execute('UPDATE notification_config SET last_reminder_scan_at = ?, scanned_revision = ? WHERE id = 1', [now, revision]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
}
async function enqueueDueReminders(connection: PoolConnection, now: Date, blocked: BlockedModules = new Map()) {
  const blockedUsers = [...blocked].filter(([, modules]) => modules.has('calendar')).map(([userId]) => userId);
  const [rows] = await connection.execute<(CalendarSource & { minutes: number; recipient: string })[]>(`SELECT e.*, c.is_visible, r.user_id AS recipient, r.minutes, r.due_at FROM notification_reminders r
    JOIN calendar_events e ON e.id = r.event_id LEFT JOIN calendar_calendars c ON c.id = e.calendar_id
    WHERE r.queued_at IS NULL AND r.due_at <= ?
    ${blockedUsers.length ? `AND r.user_id NOT IN (${blockedUsers.map(() => '?').join(', ')})` : ''}
    ORDER BY r.due_at LIMIT 200`, [now, ...blockedUsers]);
  for (const event of rows) {
    const userId = event.recipient;
    if (!await isModuleBackgroundEnabled(userId, 'calendar', connection)) continue;
    await connection.beginTransaction();
    try {
      // A reminder its calendar's switch, the person's access or the
      // occurrence no longer allows is marked queued all the same, so it does
      // not hold up later ones. The event is read again as that person sees it.
      const data = { eventId: event.id, reminderMinutes: event.minutes, dedupeKey: reminderKey(event, event.minutes) };
      await enqueueFromSource({ kind: 'reminder', userId, sourceId: event.id, dedupeKey: data.dedupeKey, now: now.getTime(),
        url: `${event.is_todo_only ? '/todo' : '/calendar'}?event=${encodeURIComponent(event.id)}`, data }, connection);
      if (!await isModuleBackgroundEnabled(userId, 'calendar', connection)) { await connection.rollback(); continue; }
      await connection.execute('UPDATE notification_reminders SET queued_at = ? WHERE event_id = ? AND user_id = ? AND minutes = ?', [now, event.id, userId, event.minutes]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
  }
}
// Due deliveries whose device still belongs to a live session of an active
// user, skipping users whose module or its background work is off.
async function selectDueDeliveries(connection: SqlExecutor, now: Date, blocked: BlockedModules) {
  const exclusions = [];
  const excludedParams: string[] = [];
  for (const module of new Set(Object.values(KINDS).map(kind => kind.module).filter(Boolean))) {
    const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].module === module);
    const users = [...blocked].filter(([, modules]) => modules.has(module!)).map(([userId]) => userId);
    if (users.length) {
      exclusions.push(`NOT (e.kind IN (${kinds.map(() => '?').join(', ')}) AND e.user_id IN (${users.map(() => '?').join(', ')}))`);
      excludedParams.push(...kinds, ...users);
    }
  }
  // An Android device is reached only while its stream is open here; an
  // offline phone's deliveries wait unselected (connecting makes them due), so
  // they never fill the batch ahead of other devices.
  const live = (require('./android-push') as typeof import('./android-push')).connectedDevices();
  const [rows] = await connection.execute<(RowDataPacket & DueDelivery)[]>(`SELECT d.*, e.user_id, e.kind, e.source_id, e.payload, e.expires_at, p.endpoint, p.p256dh, p.auth, p.transport, p.device_id
    FROM notification_deliveries d JOIN notification_events e ON e.id = d.event_id
    JOIN push_subscriptions p ON p.id = d.subscription_id JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id JOIN users u ON u.id = p.user_id
    WHERE d.status = 'pending' AND d.available_at <= ? AND e.expires_at > ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE
    ${exclusions.length ? `AND ${exclusions.join(' AND ')}` : ''}
    AND (p.transport <> 'android'${live.length ? ` OR p.id IN (${live.map(() => '?').join(', ')})` : ''})
    ORDER BY d.available_at LIMIT ${BATCH}`, [now, now, ...excludedParams, ...live]);
  return rows;
}
// The subscription's transport selects how the delivery is sent.
function deliveryTarget(row: DueDelivery): DeliveryTarget {
  if (row.transport === 'android') return { kind: 'android', id: row.subscription_id, userId: row.user_id, p256dh: row.p256dh, auth: row.auth };
  return { kind: 'webpush', id: row.subscription_id, endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth };
}
// TypeScript cannot relate a target's kind to its transport by itself.
function transportFor<T extends DeliveryTarget>(target: T) {
  return NOTIFICATION_TRANSPORTS[target.kind] as unknown as NotificationTransport<T>;
}
// Further batches while the last was full, for up to MAX_BATCHES batches and
// BATCH_TIME_MS: a phone that comes back with a backlog gets it within a pass
// or two instead of 25 per 30 seconds, and a slow push service still cannot
// hold one pass for long.
const BATCH = 25;
const MAX_BATCHES = 8;
const BATCH_TIME_MS = 20 * 1000;
async function deliverPending(connection: SqlExecutor, now: Date, blocked: BlockedModules = new Map()) {
  let delivered = 0;
  const started = Date.now();
  for (let batch = 0; batch < MAX_BATCHES && Date.now() - started < BATCH_TIME_MS; batch++) {
    const rows = await selectDueDeliveries(connection, now, blocked);
    if (!rows.length) break;
    delivered += await deliverBatch(connection, now, rows);
    if (rows.length < BATCH) break;
  }
  return delivered;
}
async function deliverBatch(connection: SqlExecutor, now: Date, rows: DueDelivery[]) {
  for (const kind of new Set(rows.map(row => deliveryTarget(row).kind))) await NOTIFICATION_TRANSPORTS[kind].ready();
  let delivered = 0;
  for (const row of rows) {
    const moduleId = kindOf(row.kind)?.module;
    if (moduleId && !await isModuleBackgroundEnabled(row.user_id, moduleId, connection)) continue;
    const queued = jsonValue(row.payload);
    // Filtered and rendered again: settings, the device's lock report and the
    // policies may have changed since it was queued, also while an earlier
    // send of this batch waited on its transport, so all are read per send.
    const device = { id: row.device_id, lock: (await deviceLockFor([row.device_id], connection)).get(row.device_id), requirement: await appLockRequirementFor(row.user_id, connection),
      twoFactorRefused: !!(await twoFactorRequirement(row.user_id, null, new Date(), connection)).refused };
    const current = await currentPayload(row, queued, connection, device);
    // Recheck after source reads, before changing queued work or starting network IO.
    if (moduleId && !await isModuleBackgroundEnabled(row.user_id, moduleId, connection)) continue;
    if (!current) {
      await connection.execute("UPDATE notification_deliveries SET status = 'cancelled' WHERE event_id = ? AND subscription_id = ? AND status = 'pending'", [row.event_id, row.subscription_id]);
      continue;
    }
    // The stored copy never keeps more than the person's level shows, and never
    // one device's text: a locked device's generic text would otherwise reach
    // the person's other devices, and an unlocked one could be sent stale text.
    const { stored, sent } = current;
    if (stored.title !== queued.title || stored.body !== queued.body) {
      await connection.execute('UPDATE notification_events SET payload = ? WHERE id = ? AND user_id = ?', [JSON.stringify(stored), row.event_id, row.user_id]);
    }
    const attempts = Number(row.attempts) + 1;
    await connection.execute('UPDATE notification_deliveries SET attempts = ?, available_at = ? WHERE event_id = ? AND subscription_id = ?', [attempts, new Date(Date.now() + 60000), row.event_id, row.subscription_id]);
    const target = deliveryTarget(row);
    const outcome = await transportFor(target).send(target, { eventId: row.event_id, kind: row.kind, module: moduleId ?? null, payload: sent, expiresAt: row.expires_at }, attempts);
    if (outcome.sent) {
      await connection.execute("UPDATE notification_deliveries SET status = 'sent', delivered_at = UTC_TIMESTAMP(), last_error = NULL WHERE event_id = ? AND subscription_id = ?", [row.event_id, row.subscription_id]);
      delivered++;
    } else if ('awaiting' in outcome) {
      // The acknowledgement may already have arrived; it is never undone here.
      await connection.execute("UPDATE notification_deliveries SET available_at = ?, last_error = NULL WHERE event_id = ? AND subscription_id = ? AND status = 'pending'",
        [outcome.nextAttempt, row.event_id, row.subscription_id]);
    } else if (outcome.targetGone) {
      await transportFor(target).discardTarget(connection, target);
    } else {
      log.warn('NOTIFICATIONS', 'A notification could not be delivered', { user_id: row.user_id, provider: 'push', transport: target.kind, error: outcome.error, retry: !!outcome.retry });
      await connection.execute('UPDATE notification_deliveries SET status = ?, available_at = ?, last_error = ? WHERE event_id = ? AND subscription_id = ?',
        [outcome.retry ? 'pending' : 'failed', outcome.nextAttempt || now, outcome.error, row.event_id, row.subscription_id]);
    }
  }
  return delivered;
}
// A push subscription belongs to a signed-in session (a lost device stops
// receiving content when its session ends). Sessions slide with use; warn each
// device before an unused one ends so notifications do not stop silently.
async function enqueueSessionExpiryWarnings(connection: SqlExecutor) {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT p.user_id, p.session_id, p.endpoint_hash, s.expires_at FROM push_subscriptions p
    JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id JOIN users u ON u.id = p.user_id
    WHERE u.is_active = TRUE AND s.expires_at > UTC_TIMESTAMP() AND s.expires_at <= UTC_TIMESTAMP() + INTERVAL ? SECOND
    ORDER BY s.expires_at LIMIT 100`, [Math.ceil(SESSION_WARNING_MS / 1000)]);
  let queued = 0;
  for (const row of rows) {
    const expiresAt = asUtcDate(row.expires_at);
    const hoursLeft = Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 3600000));
    const eventId = await enqueueEvent({ userId: row.user_id, dedupeKey: `session-expiry:${row.endpoint_hash}:${expiresAt.toISOString()}`, kind: 'session', sourceId: row.session_id,
      title: s('Notifications will stop soon'), body: hoursLeft >= 36 ? msg`Open UniHub on this device within ${Math.round(hoursLeft / 24)} days to keep notifications on.`
        : msg`Open UniHub on this device within ${hoursLeft} hours to keep notifications on.`,
      url: '/settings', expiresAt, endpointHash: row.endpoint_hash }, connection);
    if (eventId) queued++;
  }
  return queued;
}
// A recording upload stops when the app is closed and the browser gives the
// service worker no time to finish it. The recording stays on the device that
// made it; tell the user to open UniHub there. Works without Background Sync.
async function enqueueStalledRecordingUploads(connection: SqlExecutor, blocked: BlockedModules = new Map()) {
  // No warning while Recordings or its background work is off.
  const skipped = [...blocked].filter(([, modules]) => modules.has('recordings')).map(([userId]) => userId);
  // Only uploads that can still get a new warning (a signed-in device, no warning
  // yet for this stopping point), so handled uploads never fill the batch.
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT r.id, r.user_id, r.title, r.bytes_received, r.total_bytes, r.expires_at FROM recording_uploads r
    JOIN users u ON u.id = r.user_id
    WHERE u.is_active = TRUE AND r.expires_at > UTC_TIMESTAMP() AND r.updated_at <= UTC_TIMESTAMP() - INTERVAL ? SECOND
    ${skipped.length ? `AND r.user_id NOT IN (${skipped.map(() => '?').join(', ')})` : ''}
    AND EXISTS (SELECT 1 FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id AND s.user_id = p.user_id
      WHERE p.user_id = r.user_id AND s.expires_at > UTC_TIMESTAMP())
    AND NOT EXISTS (SELECT 1 FROM notification_events e WHERE e.user_id = r.user_id
      AND e.event_key = SHA2(CONCAT('recording-upload:', r.id, ':', r.bytes_received), 256))
    ORDER BY r.updated_at LIMIT 100`, [Math.ceil(RECORDING_STALL_MS / 1000), ...skipped]);
  let queued = 0;
  for (const row of rows) {
    const bytesReceived = Number(row.bytes_received);
    const percent = Math.min(99, Math.floor((bytesReceived / Math.max(1, Number(row.total_bytes))) * 100));
    const eventId = await enqueueEvent({ userId: row.user_id, dedupeKey: `recording-upload:${row.id}:${bytesReceived}`, kind: 'recording', sourceId: row.id,
      title: s('Recording not uploaded yet'), body: msg`"${String(row.title || 'Recording').slice(0, 80)}" stopped at ${percent}%. It is saved on the device that recorded it. Open UniHub there to finish.`,
      url: '/recordings', expiresAt: asUtcDate(row.expires_at), data: { bytesReceived, tag: `recording-upload:${row.id}` } }, connection);
    if (eventId) queued++;
  }
  return queued;
}
async function processNotificationJobs() {
  if (running) return { skipped: true };
  running = true;
  let connection: PoolConnection | undefined;
  let locked = false;
  try {
    connection = await db.getConnection();
    const [lock] = await connection.execute<RowDataPacket[]>("SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), ':notification-jobs'), 256), 0) AS acquired");
    locked = Number(lock[0]?.acquired) === 1;
    if (!locked) return { skipped: true };
    const now = new Date();
    await reconcileReminders(connection, now);
    const paused = await blockedBackgroundModulesByUser(connection);
    await connection.execute('DELETE FROM notification_reminders WHERE due_at < ?', [new Date(now.getTime() - REMINDER_GRACE_MS)]);
    await enqueueDueReminders(connection, now, await blockedBackgroundModulesByUser(connection));
    await enqueueSessionExpiryWarnings(connection);
    await enqueueStalledRecordingUploads(connection, await blockedBackgroundModulesByUser(connection));
    // The time now, not the pass's start: what this pass queued is stamped with the database's clock since then.
    const delivered = await deliverPending(connection, new Date(), await blockedBackgroundModulesByUser(connection));
    const pausedUsers = [...paused].filter(([, modules]) => modules.has('calendar') || modules.has('mail')).map(([userId]) => userId);
    await connection.execute(`DELETE FROM notification_events WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 30 DAY ${pausedUsers.length ? `AND user_id NOT IN (${pausedUsers.map(() => '?').join(', ')})` : ''}`, pausedUsers);
    await connection.execute("DELETE FROM push_subscriptions WHERE session_id IN (SELECT id FROM sessions WHERE expires_at <= UTC_TIMESTAMP())");
    return { delivered };
  } finally {
    if (connection) {
      if (locked) await connection.execute("SELECT RELEASE_LOCK(SHA2(CONCAT(DATABASE(), ':notification-jobs'), 256))").catch(() => {});
      connection.release();
    }
    running = false;
  }
}
export {
  getVapidKeys,
  subscribe,
  unsubscribe,
  subscriptionStatus,
  deviceStatus,
  enqueueMailNotification,
  releaseMailNotification,
  enqueueCalendarNotification,
  enqueueCalendarChange,
  enqueueSnoozeReturn,
  enqueueChatDeviceApproval,
  enqueueMailSignIn,
  enqueueRegistrationNotice,
  enqueueSecurityFinding,
  enqueueNewSignIn,
  enqueueAiConnection,
  enqueueScheduledSendProblem,
  enqueueTestNotification,
  enqueueEvent,
  enqueueFromSource,
  enqueueStalledRecordingUploads,
  processNotificationJobs,
};
