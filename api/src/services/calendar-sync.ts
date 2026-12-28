// Two-way calendar sync for CalDAV accounts and Microsoft 365 calendars
// (calendar-graph.ts), and read-only iCalendar subscriptions.
//
// The server copy of every calendar object (one UID with its exceptions) is
// kept in calendar_remote_objects. Local calendar_events rows are derived from
// it: one row per occurrence inside the sync window, keyed by
// "<remote object id>|<recurrence id>", each with the object's iCal UID as
// its identity (calendar_events.uid). Local-only fields (ToDo status,
// subtasks) survive re-expansion because rows are updated in place; a row
// made for an item a restore or the bin brought back takes them from its
// waiting overlay (calendar-overlays.ts).
//
// Edits made in UniHub are written to the server first (with If-Match); the
// local rows are then rebuilt from the new server copy, so the server stays
// the authority and a conflicting edit elsewhere is never overwritten.
import { log } from '../log';
import { recordActivity } from './activity';
import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { SqlExecutor, ApiError } from '../types';
import type { CalendarAccount, CalendarCalendar, CalendarEvent } from '../types/calendar';
import crypto from 'crypto';
import { db } from '../state';
import { decrypt } from '../security/encryption';
import { canRunModule } from './access-policy';
import { assertFinalStep, underFinalStep, isRefusal } from './final-step';
import { accountSnapshot, assertUnchanged, lockUnchanged } from './account-identity';
import type { AccountSnapshot } from './account-identity';
import { changeInProgress, conflict, forbidden, isLockWaitTimeout, refusalError, type Message } from '../http/errors';
import type { PolicyActor } from './settings';
import { publishCalendarChanged } from './realtime';
import { sweepRemoteRanks } from './task-order';
import { isDeadlock, DEADLOCK_RETRIES, withTransaction } from './transactions';
import { withNamedLock } from './named-locks';
import { withPersonLock, outsidePersonLock } from './person-lock';
import { tryEventLock, fenceTaskLocks } from './calendar-move-state';
import { takeOverlayForNewRow, applyOverlaysToLiveRows, hasPendingOverlays, sweepExpiredOverlays } from './calendar-overlays';
import * as caldav from './caldav';
import * as graph from './calendar-graph';
import * as ews from './calendar-ews';
import * as google from './google-oauth';
import * as ical from './calendar-ical';
import {
  toMysqlDatetime,
  parseDatetimeToMillis,
  MAIL_DISCONNECTED_MESSAGE,
  MAIL_CONNECTED_SQL,
  wasMailCalendar,
} from './calendar';
import { Msg, msg, s } from '../i18n';

interface Account extends CalendarAccount {
  provider: string;
  encrypted_password?: string | null;
  base_url?: string | null;
}
interface Calendar extends CalendarCalendar { remote_ctag?: string | null; remote_expanded_on?: Date | string | null }
interface ObjectRecord extends RowDataPacket {
  id: string;
  href: string;
  etag: string | null;
  ics: string;
  href_hash: string;
}
interface BaseContext { account: Account; calendar: Calendar }
type Login = Awaited<ReturnType<typeof accountLogin>>;
// leftOut: the provider's calendars the person took out of UniHub, by their identity at the provider (canonical href or id).
interface AccountConfig { mailLinked?: unknown; server?: unknown; timeZone?: unknown; shared?: ews.Colleague[]; leftOut?: unknown }
type StopReason = keyof typeof STOP_REASONS;
interface WriteContext extends BaseContext { login: Login; timeZone: string; signal?: AbortSignal }
interface Context {
  account: Account;
  login?: Login | null;
  timeZone: string;
  windowStartMs: number;
  windowEndMs: number;
  notify: boolean;
  newEvents: string[];
  stats: { calendars: number; changedObjects: number; removedObjects: number; events: number; removedEvents: number; unreadable: number; listChanges?: number };
  /** Aborted when the run must write nothing more; checked before each write. */
  signal?: AbortSignal;
}
interface ObjectListing { href: string; etag: string | null; url?: string; ics?: string }
interface FetchedObject { href: string; etag: string | null; ics: string }
// pass: the scheduled pass that asked; a stop of the background work ends it.
interface SyncOptions { userId?: string | null; reason?: string; full?: boolean; pass?: AbortSignal }
interface EventInput { userId: string; event: CalendarEvent }
type WriteDescription = { remote: false; ctx?: never; link?: never; recurring?: never } | { remote: true; ctx: BaseContext; link: Awaited<ReturnType<typeof loadEventLink>>; recurring: boolean; readOnly: boolean; meeting: boolean };

const SYNC_INTERVAL_MS = 15 * 60 * 1000;
const ERROR_RETRY_MS = 30 * 60 * 1000;
const AUTH_ERROR_RETRY_MS = 6 * 60 * 60 * 1000;
const WINDOW_PAST_MS = 365 * 86400000;
const WINDOW_FUTURE_MS = 730 * 86400000;
const MAX_NEW_EVENT_NOTIFICATIONS = 3;
const ACCOUNTS_PER_PASS = 20;
const REMOTE_PROVIDERS = new Set(['caldav', 'graph', 'ews', 'ics']);
// Microsoft 365 and Exchange: a series is held as its dates, not its rule, and events are found again by UniHub's UID.
const holdsDates = (provider: string) => provider === 'graph' || provider === 'ews';
const adapterOf = (provider: string) => provider === 'ews' ? ews : graph;
const CALENDAR_COLORS = ['#22c55e', '#3b82f6', '#f97316', '#a855f7', '#ef4444', '#14b8a6', '#eab308', '#ec4899'];

// The move journal (calendar-move.ts), which uses this module's writes.
const moves = () => require('./calendar-move') as typeof import('./calendar-move');
const DEFERRED = Symbol('deferred');

const inFlight = new Map<string, Promise<Awaited<ReturnType<typeof runAccountSync>>>>();
const followUps = new Set<string>();
let passRunning = false;

const PAUSED_MESSAGE = s('Sync is paused for this calendar account, so changes cannot be saved to it.');

function syncError(message: Message, status = 400, code?: string) {
  return refusalError(message, { status, ...(code ? { code } : {}) });
}

function jsonValue(value: unknown, fallback: unknown): unknown {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value as string); } catch { return fallback; }
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function dateValue(value: unknown) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function hrefHash(href: unknown) {
  return crypto.createHash('sha256').update(String(href)).digest('hex');
}

const NO_PASSWORD_MESSAGE = s('No password is saved for this calendar account. Enter it again to resume sync.');
const MAIL_CALENDAR_UNLINKED_MESSAGE = s('This calendar belongs to a mail account it is not linked to. Add that mail account in Mail to resume sync, or remove this calendar.');
const MAIL_HAS_OTHER_CALENDAR_MESSAGE = s('The mail account with this address uses another calendar. Remove this calendar, or turn that mail account\'s calendar off to use this one.');

// Unlinked because its mail account was deleted: it stays a mail calendar
// (marked), keeps no password of its own (a copy a restore wrote over it
// goes), and finds a mail account with its address again.
async function unlinkFromDeletedMail(executor: SqlExecutor, calendar: Pick<Account, 'id' | 'provider_config'>, mailAccountId: string) {
  const config = JSON.stringify({ ...((jsonValue(calendar.provider_config, {}) || {}) as AccountConfig), mailLinked: true });
  await executor.execute(`UPDATE calendar_accounts SET mail_account_id = NULL, provider_config = ?,
      encrypted_password = IF(provider = 'caldav', NULL, encrypted_password)
    WHERE id = ? AND mail_account_id = ?`, [config, calendar.id, mailAccountId]);
  return config;
}

// The sync's login drops a link to a deleted mail account in a transaction
// of its own: under the account's row, still linked to that mail account,
// which is still gone, after Calendar's final check (final-step.ts), so a
// restore admitted or Calendar turned off meanwhile refuses it and nothing
// changes. Returns the configuration written, or null when the row changed
// meanwhile (its link, or a password saved since the sync read it). Under the
// person's lock (person-lock.ts), so no change of the person's accounts runs
// between the reads below and the write; a pause committed while the sync
// waited for it stops the sync there (CALENDAR_SYNC_PAUSED), as does the
// sync's own stop (`signal`).
async function unlinkDanglingMail(account: Account, mailAccountId: string, signal?: AbortSignal) {
  return withPersonLock(account.user_id, () => withTransaction(async cx => {
    signal?.throwIfAborted();
    const [[row]] = await cx.execute<(RowDataPacket & Pick<Account, 'id' | 'provider_config' | 'mail_account_id' | 'encrypted_password' | 'is_active'>)[]>(
      'SELECT id, provider_config, mail_account_id, encrypted_password, is_active FROM calendar_accounts WHERE id = ? AND user_id = ? FOR UPDATE', [account.id, account.user_id]);
    if (row && !Number(row.is_active)) throw STOP_REASONS.paused();
    if (!row || row.mail_account_id !== mailAccountId || (row.encrypted_password ?? null) !== (account.encrypted_password ?? null)) return null;
    const [[mail]] = await cx.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? LOCK IN SHARE MODE', [mailAccountId, account.user_id]);
    if (mail) return null;
    await assertFinalStep(cx, { userId: account.user_id, modules: ['calendar'] });
    return unlinkFromDeletedMail(cx, row, mailAccountId);
  }));
}

async function mailAccountWithAddress(account: Pick<Account, 'user_id' | 'account_email'>) {
  if (!account.account_email) return false;
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE user_id = ? AND LOWER(email_address) = LOWER(?) LIMIT 1', [account.user_id, account.account_email]);
  return rows.length > 0;
}

// A calendar connected from a mail account has no password of its own: every
// sync and change reads the mail login as stored at that moment, through the
// calendar's current link, and finds none while the mail account is
// disconnected. One that is not linked (a restored one: backups keep only its
// mark; one connected before 0.17; one whose mail account was deleted) finds
// its mail account by address first. A mail calendar never uses a copy of the
// mail password while a mail account with its address exists, and a marked
// one never: it waits. Only an unmarked one from before 0.17 whose mail
// account is gone keeps using its password, as its own.
interface LoginLink extends RowDataPacket {
  provider: string;
  provider_config: unknown;
  account_email: string | null;
  username: string | null;
  encrypted_password: string | null;
  mail_account_id: string | null;
  mail_id: string | null;
  mail_username: string | null;
  mail_password: string | null;
  mail_connected: number | string | null;
  mail_provider: string | null;
}
// The login name of a calendar account's requests (resolveLogin), from its
// row joined with its mail account (LOGIN_MAIL_JOIN): a linked mail
// account's login, or its own username or, without one, its address.
const LOGIN_MAIL_JOIN = 'LEFT JOIN mail_accounts m ON m.id = ca.mail_account_id AND m.user_id = ca.user_id';
const LOGIN_MAIL_USERNAME = "COALESCE(NULLIF(m.username, ''), m.email_address)";
function loginName(link: { mail_account_id?: string | null; mail_id?: string | null; mail_username?: string | null; username?: string | null; account_email?: string | null }) {
  if (link.mail_account_id && link.mail_id) return link.mail_username;
  return link.username || link.account_email;
}

// A Microsoft mail account stores its refresh token where others store a
// password: only its Microsoft calendar uses it, and that calendar nothing else.
const MICROSOFT_LOGIN_MESSAGE = s('This calendar cannot use the Microsoft sign-in of its mail account. Turn the mail account\'s calendar off and on again.');
// A Google mail account's token goes only to a CalDAV calendar at Google's own CalDAV.
const GOOGLE_LOGIN_MESSAGE = s('This calendar cannot use the Google sign-in of its mail account. Turn the mail account\'s calendar off and on again.');
function mailLoginOf(link: Pick<LoginLink, 'mail_account_id' | 'mail_id' | 'mail_username' | 'mail_password' | 'mail_provider'>, { provider, base_url }: Pick<Account, 'provider' | 'base_url'>) {
  if ((link.mail_provider === 'microsoft') !== (provider === 'graph')) throw syncError(MICROSOFT_LOGIN_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED');
  const signedIn = link.mail_provider === 'google';
  if (signedIn && !(provider === 'caldav' && google.atGoogleCalDav(base_url))) throw syncError(GOOGLE_LOGIN_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED');
  // MAIL_CONNECTED_SQL requires a stored mail password.
  return { username: loginName(link), encryptedPassword: link.mail_password!, ...(provider === 'graph' || signedIn ? { mailAccountId: link.mail_id } : {}),
    ...(signedIn ? { google: true } : {}) };
}

// write: false answers the same, refusals included, without writing: it
// neither drops the link to a deleted mail account nor links a restored
// calendar to its mail account (for checking a change before it is made).
// `signal`: the work's; linking a restored calendar first waits for the
// person's lock, and a pause meanwhile stops it there (relinkRestoredCalendar).
async function resolveLogin(account: Account, relinked = false, { write = true, again = false, signal }: { write?: boolean; again?: boolean; signal?: AbortSignal } = {}): Promise<{ username: string | null | undefined; encryptedPassword: string; mailAccountId?: string | null; google?: boolean }> {
  const [[link]] = await db.execute<LoginLink[]>(`SELECT ca.provider, ca.provider_config, ca.account_email, ca.username, ca.encrypted_password, ca.mail_account_id,
      m.id AS mail_id, ${LOGIN_MAIL_USERNAME} AS mail_username, m.encrypted_password AS mail_password, m.provider AS mail_provider,
      (${MAIL_CONNECTED_SQL}) AS mail_connected
    FROM calendar_accounts ca ${LOGIN_MAIL_JOIN}
    WHERE ca.id = ? AND ca.user_id = ?`, [account.id, account.user_id]);
  if (!link) throw syncError('Calendar account not found', 404, 'CALENDAR_ACCOUNT_NOT_FOUND');
  const current: Account = { ...account, provider: link.provider, provider_config: link.provider_config, account_email: link.account_email,
    username: link.username, encrypted_password: link.encrypted_password, mail_account_id: link.mail_account_id };
  if (current.mail_account_id && !link.mail_id) {
    // Its mail account was deleted: the link goes, and it looks for a mail
    // account with its address again.
    const written = write ? await unlinkDanglingMail(current, current.mail_account_id, signal) : null;
    // Changed meanwhile: read once more, and then without writing.
    if (write && written === null) return resolveLogin(account, relinked, { write: !again, again: true, signal });
    current.provider_config = written ?? JSON.stringify({ ...((jsonValue(current.provider_config, {}) || {}) as AccountConfig), mailLinked: true });
    current.mail_account_id = null;
    if (current.provider === 'caldav') current.encrypted_password = null;
  }
  if (!current.mail_account_id) {
    const mailCalendar = wasMailCalendar(current);
    if (mailCalendar && !relinked) {
      const calendarAccounts = require('./calendar-accounts') as typeof import('./calendar-accounts');
      if (write && await calendarAccounts.relinkRestoredCalendar(current, signal)) return resolveLogin(account, true, { signal });
      const mailAccountId = write ? null : await calendarAccounts.restoredCalendarMail(current);
      if (mailAccountId) return mailLogin(current.user_id, mailAccountId, current);
    }
    const marked = ((jsonValue(current.provider_config, {}) || {}) as AccountConfig).mailLinked === true;
    const mailExists = mailCalendar && await mailAccountWithAddress(current);
    if (mailExists) throw syncError(MAIL_HAS_OTHER_CALENDAR_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED');
    if (marked) throw syncError(MAIL_CALENDAR_UNLINKED_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED');
    if (!current.encrypted_password) throw syncError(NO_PASSWORD_MESSAGE, 409, 'CALDAV_NO_PASSWORD');
    return { username: loginName({ username: current.username, account_email: current.account_email }), encryptedPassword: current.encrypted_password };
  }
  if (!Number(link.mail_connected)) throw syncError(MAIL_DISCONNECTED_MESSAGE, 409, 'MAIL_ACCOUNT_DISCONNECTED');
  return mailLoginOf(link, current);
}

// The login a calendar would get from the mail account it is about to be
// linked to (resolveLogin without writing).
async function mailLogin(userId: string, mailAccountId: string, account: Pick<Account, 'provider' | 'base_url'>) {
  const [[link]] = await db.execute<LoginLink[]>(`SELECT m.id AS mail_id, ${LOGIN_MAIL_USERNAME} AS mail_username, m.encrypted_password AS mail_password,
      m.provider AS mail_provider, (${MAIL_CONNECTED_SQL}) AS mail_connected
    FROM mail_accounts m WHERE m.id = ? AND m.user_id = ?`, [mailAccountId, userId]);
  if (!link || !Number(link.mail_connected)) throw syncError(MAIL_DISCONNECTED_MESSAGE, 409, 'MAIL_ACCOUNT_DISCONNECTED');
  return mailLoginOf({ ...link, mail_account_id: mailAccountId }, account);
}

/**
 * Where and as whom requests of these accounts go, read on executor (a
 * restore's own transaction sees what it wrote): the kind of account, its
 * server (base_url, which every stored address is resolved against), its
 * login name as resolveLogin derives it, and what makes resolveLogin choose
 * another one: the link to a mail account, the marks that make it look for a
 * mail account by address (wasMailCalendar, mailLinked) and that address; and
 * where its password may go (accountCredentialScope). Never a password.
 */
async function requestIdentities(executor: SqlExecutor, userId: string, accountIds: readonly string[]) {
  const identities = new Map<string, { provider: string; base_url: string | null; login: string | null; decidedBy: string }>();
  if (!accountIds.length) return identities;
  const [rows] = await executor.execute<(RowDataPacket & Parameters<typeof loginName>[0] & { id: string; provider: string; base_url: string | null; discovery_url: string | null; provider_config: unknown })[]>(
    `SELECT ca.id, ca.provider, ca.base_url, ca.discovery_url, ca.provider_config, ca.mail_account_id, ca.username, ca.account_email, m.id AS mail_id, ${LOGIN_MAIL_USERNAME} AS mail_username
     FROM calendar_accounts ca ${LOGIN_MAIL_JOIN} WHERE ca.user_id = ? AND ca.id IN (${accountIds.map(() => '?').join(', ')})`, [userId, ...accountIds]);
  for (const row of rows) {
    const marked = ((jsonValue(row.provider_config, {}) || {}) as AccountConfig).mailLinked === true;
    let scope: string | null = null;
    try { scope = row.base_url ? JSON.stringify(caldav.accountCredentialScope(row)) : null; } catch { scope = `unresolved ${row.discovery_url} ${row.base_url}`; }
    identities.set(String(row.id), { provider: row.provider, base_url: row.base_url ?? null, login: loginName(row) ?? null,
      decidedBy: JSON.stringify([row.mail_account_id ?? null, wasMailCalendar(row), marked, row.account_email?.toLowerCase() ?? null, scope]) });
  }
  return identities;
}

// `write: false`: before a change is admitted, the login without linking a
// restored calendar or unlinking one from deleted mail (resolveLogin).
async function accountLogin(account: Account, signal?: AbortSignal, { write = true }: { write?: boolean } = {}) {
  const { username, encryptedPassword, mailAccountId, google: signedIn } = await resolveLogin(account, false, { write, signal });
  // A Microsoft calendar sends its mail account's access tokens (calendar-graph.ts), never the stored secret.
  const microsoft = account.provider === 'graph';
  // An Exchange calendar sends the mail account's login to its own address only (ews-transport.ts), never to a credential scope.
  const exchange = account.provider === 'ews';
  // A Google mailbox's calendar sends its access token, only to Google's CalDAV whatever the row's address says.
  const token = signedIn ? { id: mailAccountId!, user_id: account.user_id, encrypted_password: encryptedPassword } : null;
  // Missing values are passed on as null, as before; davRequest treats them as absent.
  return {
    username: username as string | undefined,
    password: (microsoft || token ? undefined : decrypt(encryptedPassword)) as string | undefined,
    bearer: token ? () => google.accessToken(token, 'mail') : undefined,
    credentialScope: (token ? google.ENDPOINTS.caldav : account.base_url && !microsoft && !exchange ? caldav.accountCredentialScope(account) : null) as Parameters<typeof caldav.scopeOrigin>[0],
    signal,
    graph: microsoft ? { id: mailAccountId!, user_id: account.user_id, encrypted_password: encryptedPassword } : undefined,
    ews: exchange ? account.base_url : undefined,
  };
}

// One stop switch per calendar account. Sync runs and writebacks take the
// current signal before they read the login and pass it to every CalDAV
// request. A mail disconnect commits first and then stops the switch: work
// that started earlier sends no further request and its reads are aborted
// mid-request (a write already sent is let finish, so its result is
// recorded), work that starts later finds no login.
// Each entry is counted by the work using it and removed when the last one
// ends, so the map holds only accounts with work running.
const accountWork = new Map<string, { controller: AbortController; users: number }>();
// An account's id as the database compares it (UUIDs, matched without case):
// the key of every in-process map of an account here, so a stop, a pause or a
// sync finds the same entry however a caller spelled the id.
const keyOf = (accountId: unknown) => String(accountId || '').trim().toLowerCase();
function beginAccountWork(id: string) {
  const accountId = keyOf(id);
  let entry = accountWork.get(accountId);
  if (!entry) accountWork.set(accountId, entry = { controller: new AbortController(), users: 0 });
  const work = entry;
  work.users += 1;
  let released = false;
  return {
    signal: work.controller.signal,
    release() {
      if (released) return;
      released = true;
      work.users -= 1;
      if (!work.users && accountWork.get(accountId) === work) accountWork.delete(accountId);
    },
  };
}
// The reason is noted on the account by a stopped sync, and returned by a
// stopped change: its mail account was disconnected, it was unlinked (its
// mail account deleted), or its mail account took another calendar.
const STOP_REASONS = {
  disconnected: () => syncError(MAIL_DISCONNECTED_MESSAGE, 409, 'MAIL_ACCOUNT_DISCONNECTED'),
  unlinked: () => syncError(MAIL_CALENDAR_UNLINKED_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED'),
  replaced: () => syncError(MAIL_HAS_OTHER_CALENDAR_MESSAGE, 409, 'MAIL_CALENDAR_UNLINKED'),
  // This process stopped its background work (it lost the background-work
  // lock, or shuts down): the run writes nothing more and the owner syncs again.
  stopping: () => syncError('Calendar sync was interrupted; it continues with the next sync.', 503, 'CALENDAR_SYNC_INTERRUPTED'),
  // The person paused the account: work under way stops and writes nothing more.
  paused: () => syncError(PAUSED_MESSAGE, 409, 'CALENDAR_SYNC_PAUSED'),
};
function stopCalendarAccountWork(id: string, reason: StopReason = 'disconnected') {
  const accountId = keyOf(id);
  const entry = accountWork.get(accountId);
  accountWork.delete(accountId);
  entry?.controller.abort((STOP_REASONS[reason] || STOP_REASONS.disconnected)());
}
// Every running sync and write of this process, when it stops its background
// work. A scheduled pass going on starts no further account either.
let passes = new AbortController();
function stopAllCalendarWork() {
  passes.abort();
  passes = new AbortController();
  for (const accountId of [...accountWork.keys()]) stopCalendarAccountWork(accountId, 'stopping');
}
// For tests: accounts with work running.
const runningCalendarWorkCount = () => accountWork.size;
// After a mail disconnect committed: its calendars are read again, so one a
// sync linked meanwhile is stopped too, and open views show the new status.
async function stopLinkedCalendarWork(userId: string, mailAccountId: string, executor: SqlExecutor = db) {
  // Only CalDAV, Microsoft and Exchange accounts use the mail login; a subscription is not stopped.
  const [rows] = await executor.execute<(RowDataPacket & { id: string })[]>("SELECT id FROM calendar_accounts WHERE user_id = ? AND mail_account_id = ? AND (provider = 'caldav' OR provider = 'graph' OR provider = 'ews')", [userId, mailAccountId]);
  for (const row of rows) {
    stopCalendarAccountWork(row.id);
    publishCalendarChanged(userId, row.id, 'status');
  }
}

async function resolveTimeZone(account: Account) {
  const [rows] = await db.execute<(RowDataPacket & { timezone: string | null })[]>('SELECT timezone FROM users WHERE id = ?', [account.user_id]);
  const config = (jsonValue(account.provider_config, {}) || {}) as AccountConfig;
  return ical.resolveUserTimeZone(ical.isValidTimeZone(rows[0]?.timezone) ? rows[0].timezone : config.timeZone);
}

// Stored hrefs are decoded paths (see canonicalHref); encode them again.
function hrefUrl(href: string, base?: string | null) {
  return new URL(encodeURI(href).replace(/[?#]/g, encodeURIComponent), base!).toString();
}

function calendarUrl(account: Account, calendar: Calendar) {
  return hrefUrl(calendar.external_id!, account.base_url);
}

function objectUrl(account: Account, object: Pick<ObjectRecord, 'href'>) {
  return hrefUrl(object.href, account.base_url);
}

async function loadAccount(accountId: string, userId?: string | null) {
  const [rows] = await db.execute<(RowDataPacket & Account)[]>(
    `SELECT * FROM calendar_accounts WHERE id = ? ${userId ? 'AND user_id = ?' : ''} LIMIT 1`,
    userId ? [accountId, userId] : [accountId]
  );
  return rows[0] || null;
}

// Removes calendars and every event in them. Events reference calendars with
// ON DELETE SET NULL, so they are deleted first.
async function deleteCalendarsWithEvents(connection: SqlExecutor, userId: string, calendarIds: string[]) {
  if (!calendarIds.length) return;
  const placeholders = calendarIds.map(() => '?').join(', ');
  await connection.execute(`DELETE FROM calendar_events WHERE user_id = ? AND calendar_id IN (${placeholders})`, [userId, ...calendarIds]);
  await connection.execute(`DELETE FROM calendar_calendars WHERE user_id = ? AND id IN (${placeholders})`, [userId, ...calendarIds]);
}

// Calendars of an account leave UniHub with their events, what UniHub added
// to them and their shares; one an administrator archived is refused.
async function removeCalendars(connection: SqlExecutor, userId: string, calendarIds: string[]) {
  const { removeGrantsOn, assertNoneArchived } = require('./access') as typeof import('./access');
  if (calendarIds.length) await assertNoneArchived(connection, userId, calendarIds);
  for (const id of calendarIds) await removeGrantsOn(connection, { kind: 'calendar', id });
  await deleteCalendarsWithEvents(connection, userId, calendarIds);
}

// Under the account's row, the final check (final-step.ts): accounts.remove
// (an administrator's actor passes it), Calendar on and not being restored.
// record: written with the deletion (an administrator's activity-log entry).
// expectMail: the mail links the caller saw (a mail account's calendar
// turned off): one another connect took over for another mail account
// meanwhile is refused with 409 MAIL_CALENDAR_CHANGED. snapshot: the account
// as the caller chose it (account-identity.ts); one gone, or whose login,
// password or server changed meanwhile, is refused with 409 ACCOUNT_CHANGED.
// `mail`: the mail account a linked account's login came from, as seen; locked shared first and compared.
async function deleteCalendarAccount(userId: string, accountId: string, { actor = {}, record, expectMail, snapshot, mail }: {
  actor?: PolicyActor; record?: (connection: SqlExecutor) => Promise<unknown>; expectMail?: readonly (string | null)[]; snapshot?: AccountSnapshot; mail?: AccountSnapshot | null;
} = {}) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    if (mail) await lockUnchanged(connection, userId, mail, { lock: 'share' });
    const [[row]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ? AND user_id = ? FOR UPDATE', [accountId, userId]);
    if (row && expectMail && !expectMail.includes(row.mail_account_id ?? null)) {
      throw conflict('MAIL_CALENDAR_CHANGED', 'The calendar of this mail account changed meanwhile. Try again.');
    }
    if (snapshot) assertUnchanged(row, snapshot, expectMail ?? [snapshot.link]);
    await assertFinalStep(connection, { userId, policies: ['accounts.remove'], actor, modules: ['calendar'] });
    const [calendars] = await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_calendars WHERE account_id = ? AND user_id = ?', [accountId, userId]);
    await removeCalendars(connection, userId, calendars.map(row => String(row.id)));
    await connection.execute('DELETE FROM calendar_accounts WHERE id = ? AND user_id = ?', [accountId, userId]);
    if (record) await record(connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  publishCalendarChanged(userId, accountId, 'sync');
}

// --- Calendar list ----------------------------------------------------------

/** The calendars the account's person took out of UniHub (AccountConfig.leftOut). */
function leftOutOf(account: Pick<Account, 'provider_config'>) {
  const leftOut = ((jsonValue(account.provider_config, {}) || {}) as AccountConfig).leftOut;
  return new Set(Array.isArray(leftOut) ? leftOut.filter((item): item is string => typeof item === 'string') : []);
}

/** The calendars the account's server lists now, as reconcileCalendarList takes them. */
async function listRemoteCalendars(account: Account, login: Login) {
  if (account.provider === 'caldav') return caldav.listCalendars({ homeUrl: account.base_url!, ...login });
  const shared = ((jsonValue(account.provider_config, {}) || {}) as AccountConfig).shared;
  return account.provider === 'ews' ? ews.listCalendars(login, Array.isArray(shared) ? shared : []) : graph.listCalendars(login, account.account_email ?? null);
}

// signal: the sync's; a stopped sync changes no calendar (connecting an account passes none).
// A calendar the person took out is neither added nor synced; its row, if one is left, stays as it is.
// stats.listChanges counts the calendars added, changed or removed.
async function reconcileCalendarList(account: Account, remoteCalendars: Awaited<ReturnType<typeof caldav.listCalendars>>, login: caldav.CalDavLogin & graph.GraphLogin & ews.EwsCalendarLogin, signal?: AbortSignal, stats?: Context['stats']) {
  const changed = (count = 1) => { if (stats) stats.listChanges = (stats.listChanges ?? 0) + count; };
  const [rows] = await db.execute<(RowDataPacket & Calendar)[]>('SELECT * FROM calendar_calendars WHERE account_id = ? AND user_id = ? ORDER BY created_at ASC', [account.id, account.user_id]);
  // A Microsoft or Exchange calendar's id is no address.
  const byId = account.provider === 'graph' || account.provider === 'ews';
  const byHref = new Map<string, Calendar>();
  const leftOut = leftOutOf(account);
  const matched = new Set();
  for (const row of rows) {
    if (!row.external_id) continue;
    let key: string;
    try { key = byId ? row.external_id : caldav.canonicalHref(row.external_id, account.base_url!); } catch { continue; /* unusable legacy id */ }
    byHref.set(key, row);
    if (leftOut.has(key)) matched.add(row.id);
  }
  const result: { calendar: Calendar; remote: Awaited<ReturnType<typeof caldav.listCalendars>>[number]; isNew: boolean }[] = [];
  for (const [index, remote] of remoteCalendars.entries()) {
    if (leftOut.has(remote.href)) continue;
    const existing = byHref.get(remote.href);
    if (existing) {
      matched.add(existing.id);
      // The server's colour, where it keeps one (a person's own colour is their view, calendar-shares.ts).
      const color = remote.color?.toLowerCase() || existing.color || null;
      // Written only when the server changed something, not on every sync.
      if (existing.name !== remote.displayName || Number(existing.read_only) !== (remote.readOnly ? 1 : 0) || existing.external_id !== remote.href || existing.color !== color) {
        signal?.throwIfAborted();
        await db.execute('UPDATE calendar_calendars SET name = ?, read_only = ?, external_id = ?, color = ? WHERE id = ?',
          [remote.displayName, remote.readOnly ? 1 : 0, remote.href, color, existing.id]);
        if (existing.color !== color) await db.execute('UPDATE calendar_events SET color = ? WHERE calendar_id = ? AND user_id = ?', [color, existing.id, account.user_id]);
        changed();
      }
      result.push({ calendar: { ...existing, name: remote.displayName, read_only: remote.readOnly ? 1 : 0, external_id: remote.href, color }, remote, isNew: false });
      continue;
    }
    const id = crypto.randomUUID();
    const isPrimary = rows.length === 0 && index === 0;
    const color = remote.color?.toLowerCase() || CALENDAR_COLORS[(rows.length + index) % CALENDAR_COLORS.length];
    // New server calendars do not create ToDos until the user opts in.
    signal?.throwIfAborted();
    const insert = (executor: SqlExecutor) => executor.execute(
      `INSERT INTO calendar_calendars
        (id, user_id, account_id, name, external_id, color, is_visible, auto_todo_enabled, read_only, is_primary)
       VALUES (?, ?, ?, ?, ?, ?, TRUE, FALSE, ?, ?)`,
      [id, account.user_id, account.id, remote.displayName, remote.href, color, remote.readOnly ? 1 : 0, isPrimary ? 1 : 0]
    );
    if ((remote as { colleague?: boolean }).colleague) {
      // A colleague removed while this sync ran (calendar-accounts.ts, under the account's row) is not added back.
      const added = await inTransaction({ signal }, async connection => {
        const [[row]] = await connection.execute<RowDataPacket[]>('SELECT provider_config FROM calendar_accounts WHERE id = ? LOCK IN SHARE MODE', [account.id]);
        if (!((jsonValue(row?.provider_config, {}) || {}) as AccountConfig).shared?.some(colleague => colleague.id === remote.href)) return false;
        await insert(connection);
        return true;
      });
      if (!added) continue;
    } else await insert(db);
    changed();
    result.push({ calendar: { id, user_id: account.user_id, account_id: account.id, name: remote.displayName, external_id: remote.href, color,
      read_only: remote.readOnly ? 1 : 0, remote_ctag: null, remote_expanded_on: null }, remote, isNew: true });
  }
  // A calendar missing from the listing is removed only once the server
  // confirms it is gone; one that still answers is kept and synced next time.
  const vanished: string[] = [];
  for (const row of rows.filter(row => !matched.has(row.id))) {
    if (byId) {
      if (!row.external_id || await adapterOf(account.provider).calendarGone(login, row.external_id)) vanished.push(row.id);
      continue;
    }
    let url: string | null = null;
    try { url = row.external_id ? new URL(row.external_id, account.base_url!).toString() : null; } catch { /* unusable legacy id */ }
    if (!url || await caldav.resourceGone({ url, kind: 'calendar', ...login })) vanished.push(row.id);
  }
  if (vanished.length) await inTransaction({ signal }, connection => deleteCalendarsWithEvents(connection, account.user_id, vanished));
  changed(vanished.length);
  return result;
}

// --- Objects to events ------------------------------------------------------

function externalEventId(objectId: string, recurrenceId: string | null) {
  return `${objectId}|${recurrenceId || ''}`;
}

// Occurrences of one server object inside the sync window, or null when the
// object cannot be read.
function expandObject(ctx: Pick<Context, 'timeZone' | 'windowStartMs' | 'windowEndMs'>, ics: unknown) {
  try {
    return ical.expandCalendarObject(ics, {
      windowStartMs: ctx.windowStartMs, windowEndMs: ctx.windowEndMs, userTimeZone: ctx.timeZone,
    });
  } catch {
    return null;
  }
}

// Rebuild the event rows of one server object. Returns the ids and start
// times of rows that did not exist before. An object that cannot be read
// keeps its last rows (and their ToDo state); the sync reports it instead.
async function applyObject(ctx: Context, calendar: Calendar, object: ObjectRecord, expanded = expandObject(ctx, object.ics)) {
  if (!expanded) {
    ctx.stats.unreadable += 1;
    return [];
  }
  // The old copy of a moved event is never applied again (calendar-move.ts).
  return inTransaction(ctx, async connection => {
    await fenceTaskLocks(connection);
    // Read before this transaction (the daily expansion): applied only while
    // it is still stored, so an object removed meanwhile (a deletion, a moved
    // event's old copy) does not come back as new rows, and as it is stored
    // now: one an edit wrote meanwhile is applied in its new version, never
    // the old one over it.
    const [live] = await connection.execute<ObjectRecord[]>('SELECT id, href, etag, ics FROM calendar_remote_objects WHERE id = ? FOR UPDATE', [object.id]);
    if (!live.length || await moves().lockMovedAway(connection, object.id)) return [];
    if (live[0].ics === object.ics && (live[0].etag ?? null) === (object.etag ?? null)) return applyObjectRows(connection, ctx, calendar, object, expanded);
    const current = expandObject(ctx, live[0].ics);
    if (!current) {
      ctx.stats.unreadable += 1;
      return [];
    }
    return applyObjectRows(connection, ctx, calendar, live[0], current);
  });
}

// A stopped sync commits nothing more: the stop is checked again before the
// commit, after the transaction's own queries.
// Its work only touches the database, so a deadlock victim runs it again.
async function inTransaction<T>(ctx: Pick<Context, 'signal'>, work: (connection: PoolConnection) => Promise<T>) {
  for (let attempt = 1; ; attempt += 1) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      ctx.signal?.throwIfAborted();
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      if (!isDeadlock(error) || attempt > DEADLOCK_RETRIES) throw error;
    } finally {
      connection.release();
    }
    await new Promise(resolve => setTimeout(resolve, 20 * attempt));
  }
}

// The identity of an object's rows: its iCal UID, exactly, else (an object
// without one, or with one too long to store) each row's own id, as upgrade
// step 25 gave the rows it found.
function objectIdentity(object: Pick<ObjectRecord, 'ics'>) {
  return ical.storableObjectUid(object.ics);
}

async function applyObjectRows(connection: PoolConnection, ctx: Context, calendar: Calendar, object: ObjectRecord, expanded: NonNullable<ReturnType<typeof expandObject>>) {
  const created = [];
  const uid = objectIdentity(object);
  const [refs] = await connection.execute<RowDataPacket[]>(
    'SELECT event_id, external_event_id FROM calendar_event_external_refs WHERE account_id = ? AND remote_object_id = ?',
    [ctx.account.id, object.id]
  );
  const existing = new Map(refs.map(ref => [ref.external_event_id, ref.event_id]));
  const keep = new Set();
  for (const occurrence of expanded.occurrences) {
    const key = externalEventId(object.id, occurrence.recurrenceId);
    if (keep.has(key)) continue;
    keep.add(key);
    const values = [
      calendar.id,
      occurrence.title,
      occurrence.description,
      toMysqlDatetime(new Date(occurrence.startMs).toISOString()),
      toMysqlDatetime(new Date(occurrence.endMs).toISOString()),
      occurrence.allDay ? 1 : 0,
      occurrence.allDay ? ctx.timeZone : null,
      occurrence.location,
      calendar.color || '#2563eb',
      occurrence.reminders.length ? JSON.stringify(occurrence.reminders) : null,
      expanded.rrule ? expanded.rrule.slice(0, 100) : null,
    ];
    const eventId = existing.get(key);
    if (eventId) {
      // A row takes its object's UID; one the sync cannot key it by (none,
      // or too long to keep) leaves it keyed by its own id, never by a UID it
      // had before, which could be another item's.
      await connection.execute(
        `UPDATE calendar_events SET calendar_id = ?, title = ?, description = ?, start_time = ?, end_time = ?, all_day = ?, all_day_zone = ?,
           location = ?, color = ?, reminders = ?, recurrence = ?, uid = COALESCE(?, id) WHERE id = ? AND user_id = ?`,
        [...values, uid, eventId, ctx.account.user_id]
      );
      await connection.execute(
        `UPDATE calendar_event_external_refs SET calendar_id = ?, external_etag = ?, recurrence_id = ?, last_synced_at = UTC_TIMESTAMP()
         WHERE account_id = ? AND external_event_id = ?`,
        [calendar.id, object.etag || null, occurrence.recurrenceId || null, ctx.account.id, key]
      );
      continue;
    }
    const id = crypto.randomUUID();
    await connection.execute(
      `INSERT INTO calendar_events (id, user_id, calendar_id, title, description, start_time, end_time, all_day, all_day_zone, location, color, reminders, recurrence, uid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, ctx.account.user_id, ...values, uid || id]
    );
    await connection.execute(
      `INSERT INTO calendar_event_external_refs
        (id, user_id, event_id, calendar_id, account_id, provider, external_event_id, external_etag, remote_object_id, recurrence_id, last_synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [crypto.randomUUID(), ctx.account.user_id, id, calendar.id, ctx.account.id, ctx.account.provider, key, object.etag || null, object.id, occurrence.recurrenceId || null]
    );
    // The item's own state when a restore or the bin brought it back.
    await takeOverlayForNewRow(connection, { userId: ctx.account.user_id, calendarId: calendar.id, uid: uid || '', recurrenceId: occurrence.recurrenceId || '', eventId: id });
    created.push({ id, startMs: occurrence.startMs });
  }
  const stale = refs.filter(ref => !keep.has(ref.external_event_id)).map(ref => ref.event_id);
  if (stale.length) {
    await connection.execute(`DELETE FROM calendar_events WHERE user_id = ? AND id IN (${stale.map(() => '?').join(', ')})`, [ctx.account.user_id, ...stale]);
  }
  ctx.stats.events += expanded.occurrences.length;
  ctx.stats.removedEvents += stale.length;
  return created;
}

// outsideWindow: objects the server still has, removed only because none of
// their occurrences is inside the sync window; their order is kept.
// The events removed are those linked to the objects when they are removed,
// not when they were found gone: the objects, any move of their events and
// the links are locked first (in the order a move takes them), so a move
// committing meanwhile is waited for and its event, now linked elsewhere or
// to nothing, stays. beforeRemove runs in the same transaction with those
// locks held, before anything is removed (the bin takes its copy there).
type BeforeRemove = (connection: PoolConnection, objectIds: string[]) => Promise<void>;
async function removeObjects(ctx: Context, objectIds: string[], outsideWindow: ReadonlySet<string> = new Set(), beforeRemove?: BeforeRemove) {
  if (!objectIds.length) return;
  await inTransaction(ctx, async connection => {
    await fenceTaskLocks(connection);
    for (let index = 0; index < objectIds.length; index += 200) {
      const chunk = objectIds.slice(index, index + 200);
      const placeholders = chunk.map(() => '?').join(', ');
      await connection.execute(`SELECT id FROM calendar_remote_objects WHERE account_id = ? AND id IN (${placeholders}) FOR UPDATE`, [ctx.account.id, ...chunk]);
      await connection.execute(`SELECT id FROM calendar_event_moves WHERE source_object_id IN (${placeholders}) FOR UPDATE`, chunk);
      const [refs] = await connection.execute<RowDataPacket[]>(
        `SELECT event_id FROM calendar_event_external_refs WHERE account_id = ? AND remote_object_id IN (${placeholders}) FOR UPDATE`,
        [ctx.account.id, ...chunk]
      );
      const eventIds = refs.map(ref => ref.event_id);
      await beforeRemove?.(connection, chunk);
      if (eventIds.length) {
        await connection.execute(`DELETE FROM calendar_events WHERE user_id = ? AND id IN (${eventIds.map(() => '?').join(', ')})`, [ctx.account.user_id, ...eventIds]);
      }
      const [removed] = await connection.execute<RowDataPacket[]>(`SELECT id, calendar_id, uid FROM calendar_remote_objects WHERE account_id = ? AND id IN (${placeholders})`, [ctx.account.id, ...chunk]);
      await connection.execute(`DELETE FROM calendar_remote_objects WHERE account_id = ? AND id IN (${placeholders})`, [ctx.account.id, ...chunk]);
      // A verified deletion also ends the hand order of its items (task-order.ts).
      const uidsByCalendar = new Map<string, string[]>();
      for (const row of removed) if (row.uid && !outsideWindow.has(String(row.id))) uidsByCalendar.set(row.calendar_id, [...(uidsByCalendar.get(row.calendar_id) || []), row.uid]);
      for (const [calendarId, uids] of uidsByCalendar) await sweepRemoteRanks(connection, ctx.account.user_id, calendarId, uids);
      ctx.stats.removedEvents += eventIds.length;
    }
  });
}

// A sync stores an object with its events in one transaction: one that fails
// or stops in between keeps the previous copy and its ETag, so the next sync
// downloads the object again.
async function storeObject(connection: SqlExecutor, account: Account, calendar: Calendar, { id, href, etag, ics }: { id?: string; href: string; etag?: string | null; ics: string }): Promise<ObjectRecord> {
  const objectId = id || crypto.randomUUID();
  const uid = ical.storableObjectUid(ics);
  if (!uid && ical.objectUid(ics)) console.warn(`[CALENDAR] An entry of calendar ${calendar.id} has a UID longer than UniHub stores; it syncs without being matched by its UID.`);
  await connection.execute(
    `INSERT INTO calendar_remote_objects (id, user_id, account_id, calendar_id, href, href_hash, etag, uid, ics)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE etag = VALUES(etag), uid = VALUES(uid), ics = VALUES(ics), href = VALUES(href)`,
    [objectId, account.user_id, account.id, calendar.id, href, hrefHash(href), etag || null, uid, ics]
  );
  const [rows] = await connection.execute<ObjectRecord[]>('SELECT id, href, etag, ics FROM calendar_remote_objects WHERE calendar_id = ? AND href_hash = ?', [calendar.id, hrefHash(href)]);
  return rows[0];
}

// Links an existing event row to a moved event's new server copy and brings
// its fields to the copy's: the row keeps its id, and with it its ToDo
// state, subtasks and source email. The copy is a single event; outside the
// sync window the row is left as it is.
async function linkMovedObject(connection: SqlExecutor, account: Account, calendar: Calendar, object: ObjectRecord, eventId: string, timeZone: string) {
  await connection.execute(
    `INSERT INTO calendar_event_external_refs
      (id, user_id, event_id, calendar_id, account_id, provider, external_event_id, external_etag, remote_object_id, recurrence_id, last_synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, UTC_TIMESTAMP())`,
    [crypto.randomUUID(), account.user_id, eventId, calendar.id, account.id, account.provider, externalEventId(object.id, ''), object.etag || null, object.id]
  );
  const ctx = rebuildContext({ account, timeZone });
  const expanded = expandObject(ctx, object.ics);
  if (expanded?.occurrences.length === 1 && !expanded.occurrences[0].recurrenceId) {
    await applyObjectRows(connection as PoolConnection, ctx, calendar, object, expanded);
  }
}

// The rows of a server copy the bin created again (bin.ts, through the move
// journal), made as a sync makes them, so each takes its waiting overlay.
async function applyRestoredObject(connection: PoolConnection, account: Account, calendar: Calendar, object: ObjectRecord, timeZone: string) {
  const ctx = rebuildContext({ account, timeZone });
  const expanded = expandObject(ctx, object.ics);
  return expanded ? applyObjectRows(connection, ctx, calendar, object, expanded) : [];
}

// Bring one calendar up to date from a listing of { href, url, etag }.
// fetchObjects downloads the listed objects whose ETag changed. Returns the
// number of objects that could not be read; their last readable copy and its
// ETag are kept, so the next sync downloads them again.
// verifyVanished (CalDAV) checks the stored objects the listing left out: a
// listing can be incomplete, so only those the server confirms gone are
// removed. It returns those ids and the left-out objects it could still read.
type VerifyVanished = (rows: { id: string; href: string }[]) => Promise<{ gone: string[]; present: FetchedObject[] }>;

async function syncCalendarObjects(ctx: Context, calendar: Calendar, listing: ObjectListing[], fetchObjects: (changed: ObjectListing[]) => Promise<FetchedObject[]>, { expandAll, verifyVanished }: { expandAll: boolean; verifyVanished?: VerifyVanished }) {
  const unreadableBefore = ctx.stats.unreadable;
  const [stored] = await db.execute<RowDataPacket[]>('SELECT id, href, href_hash, etag FROM calendar_remote_objects WHERE calendar_id = ?', [calendar.id]);
  const storedByHash = new Map(stored.map(row => [row.href_hash, row]));
  // Old copies of moved events that are still to be removed: never applied
  // (or downloaded) again, so a failed removal shows no second event. The
  // move retries the removal (calendar-move.ts).
  const movedAway = await moves().movedAwayObjects(db, calendar.id);
  const listed = new Set();
  const changed = [];
  for (const item of listing) {
    const hash = hrefHash(item.href);
    if (listed.has(hash)) continue;
    listed.add(hash);
    const known = storedByHash.get(hash);
    if (known && movedAway.has(String(known.id))) continue;
    if (!known || !item.etag || known.etag !== item.etag) changed.push(item);
  }
  const vanished = stored.filter(row => !listed.has(row.href_hash));
  let removed = vanished.map(row => String(row.id));
  const kept: FetchedObject[] = [];
  const outsideWindow = new Set<string>();
  // Expanded once per object and sync, however it was found.
  const expansions = new Map<string, ReturnType<typeof expandObject>>();
  if (vanished.length && verifyVanished) {
    const { gone, present } = await verifyVanished(vanished.map(row => ({ id: String(row.id), href: String(row.href) })));
    const confirmed = new Set(gone);
    for (const object of present) {
      const row = vanished.find(item => item.href_hash === hrefHash(object.href));
      if (!row) continue;
      if (movedAway.has(String(row.id))) { listed.add(row.href_hash); continue; }
      // Still on the server: outside the window its local copy goes as
      // before; inside it (or unreadable) the listing missed it, so it stays.
      const expanded = expandObject(ctx, object.ics);
      if (expanded && !expanded.occurrences.length) { confirmed.add(String(row.id)); outsideWindow.add(String(row.id)); continue; }
      listed.add(row.href_hash);
      // A server whose listing keeps leaving it out would otherwise have it
      // stored and applied again on every sync; unchanged, it is already
      // applied (the daily expansion below still refreshes it).
      if (object.etag && row.etag === object.etag) continue;
      kept.push(object);
      expansions.set(row.href_hash, expanded);
    }
    // Neither confirmed gone nor readable: kept, and the calendar is listed again next time.
    ctx.stats.unreadable += vanished.filter(row => !confirmed.has(String(row.id)) && !listed.has(row.href_hash)).length;
    removed = removed.filter(id => confirmed.has(id));
  }
  ctx.signal?.throwIfAborted();
  await removeObjects(ctx, removed, outsideWindow);
  ctx.stats.removedObjects += removed.length;
  // Deleted at the calendar server (not merely outside the window): one Activity entry per calendar and sync.
  const deleted = removed.filter(id => !outsideWindow.has(id));
  if (deleted.length) await recordActivity({ module: 'calendar', action: 'deleted', itemType: 'remote_object', ownerId: ctx.account.user_id, itemIds: deleted,
    resource: { kind: 'calendar', id: calendar.id }, source: 'sync', details: { what: 'deleted_on_server' } });

  const fetched = [...(changed.length ? await fetchObjects(changed) : []), ...kept];
  const applied = new Set();
  // Objects left for the next sync, which lists the calendar again.
  let deferred = 0;
  for (const item of fetched) {
    const known = storedByHash.get(hrefHash(item.href));
    const expanded = expansions.has(hrefHash(item.href)) ? expansions.get(hrefHash(item.href))! : expandObject(ctx, item.ics);
    if (!expanded) {
      ctx.stats.unreadable += 1;
      continue;
    }
    ctx.signal?.throwIfAborted();
    // A new object may be the copy an interrupted move created: it is linked
    // to the moved event instead of becoming a second one. That commit holds
    // the item's lock (calendar-move-state.ts), only tried as this sync holds
    // its account's lock: while a request changes the item, the object waits
    // for the next sync. The journal is locked as well, so a move committing
    // at the same time is waited for.
    const uid = known ? null : ical.objectUid(item.ics);
    const adopting = uid ? await moves().creatingMoveItem(db, calendar.id, uid) : null;
    const apply = (heldEventId: string | null) => inTransaction(ctx, async connection => {
      // The person first: the open move this object may commit can be a
      // restore from the bin, whose order is users row, journal, bin rows (bin.ts lockBinOwner).
      await (require('./bin') as typeof import('./bin')).lockBinOwner(connection, ctx.account.user_id);
      if (known && await moves().lockMovedAway(connection, String(known.id))) return null;
      const move = uid ? await moves().lockCreatingMove(connection, calendar.id, uid) : null;
      if (move?.event_id && move.event_id !== heldEventId) return DEFERRED;
      // The move's gates (the Calendar module, a calendar restore, its
      // account) again, under its locks: a move they hold back is not
      // adopted, nor its copy made an item of its own; it waits with its
      // journal (and bin item) for the next sync.
      if (move && await moves().moveAdmission(move, connection)) return DEFERRED;
      // The stored copy changed after this sync read it (an edit's new
      // version, or removed by a deletion): what was downloaded may be older,
      // so it is left for the next sync, which lists the calendar again.
      const [current] = await connection.execute<RowDataPacket[]>('SELECT etag FROM calendar_remote_objects WHERE calendar_id = ? AND href_hash = ? FOR UPDATE', [calendar.id, hrefHash(item.href)]);
      if (current.length !== (known ? 1 : 0) || (current[0]?.etag ?? null) !== (known?.etag ?? null)) return DEFERRED;
      const object = await storeObject(connection, ctx.account, calendar, { id: known?.id, href: item.href, etag: item.etag, ics: item.ics });
      if (move && await moves().commitMove(connection, move, { account: ctx.account, calendar, object, timeZone: ctx.timeZone })) return { object, created: [] };
      return { object, created: await applyObjectRows(connection, ctx, calendar, object, expanded) };
    });
    // A lock lost before the commit (its session ended) defers it as well.
    const adopt = () => tryEventLock(adopting!.userId, adopting!.eventId, () => apply(adopting!.eventId))
      .catch(error => { if ((error as ApiError)?.code === 'CALENDAR_EVENT_CHANGED') return null; throw error; });
    const result = adopting ? (await adopt())?.value ?? DEFERRED : await apply(null);
    if (result === DEFERRED) {
      deferred += 1;
      continue;
    }
    if (!result) continue;
    const { object, created } = result;
    applied.add(object.id);
    ctx.stats.changedObjects += 1;
    if (ctx.notify && !known) {
      const upcoming = created.filter(event => event.startMs > Date.now()).sort((a, b) => a.startMs - b.startMs)[0];
      if (upcoming) ctx.newEvents.push(upcoming.id);
    }
  }
  if (expandAll) {
    // Recurring series move forward with the window once a day; legacy rows
    // without a server object link are replaced at the same time.
    const remaining = stored.filter(row => listed.has(row.href_hash) && !applied.has(row.id) && !movedAway.has(String(row.id))).map(row => row.id);
    for (let index = 0; index < remaining.length; index += 100) {
      const chunk = remaining.slice(index, index + 100);
      const [objects] = await db.execute<ObjectRecord[]>(`SELECT id, href, etag, ics FROM calendar_remote_objects WHERE id IN (${chunk.map(() => '?').join(', ')})`, chunk);
      for (const object of objects) {
        ctx.signal?.throwIfAborted();
        const expanded = expandObject(ctx, object.ics);
        // 0.17.0 stored copies before reading them. Without its ETag an
        // unreadable one is downloaded again on the next sync.
        if (!expanded) await db.execute('UPDATE calendar_remote_objects SET etag = NULL WHERE id = ?', [object.id]);
        await applyObject(ctx, calendar, object, expanded);
      }
    }
  }
  const unreadable = ctx.stats.unreadable - unreadableBefore + deferred;
  if (expandAll && !unreadable) {
    // Rows from before 0.17 are only dropped once every object was read, as
    // an unreadable one may be what replaces them.
    // Found and removed in one transaction, the links locked: an event
    // linked elsewhere meanwhile stays.
    ctx.signal?.throwIfAborted();
    ctx.stats.removedEvents += await inTransaction(ctx, async connection => {
      const [orphans] = await connection.execute<RowDataPacket[]>(
        `SELECT r.event_id FROM calendar_event_external_refs r
         LEFT JOIN calendar_remote_objects o ON o.id = r.remote_object_id
         WHERE r.account_id = ? AND r.calendar_id = ? AND o.id IS NULL FOR UPDATE`,
        [ctx.account.id, calendar.id]
      );
      const ids = orphans.map(row => row.event_id);
      for (let index = 0; index < ids.length; index += 200) {
        const chunk = ids.slice(index, index + 200);
        await connection.execute(`DELETE FROM calendar_events WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(', ')})`, [ctx.account.user_id, ...chunk]);
      }
      return ids.length;
    });
  }
  // Overlays a restore left whose rows exist now. With every object read,
  // the match of a shape overlay (an archive without UIDs) can be told to be
  // the only one; otherwise it waits for a complete sync.
  if (!unreadable && await hasPendingOverlays(db, calendar.id)) {
    ctx.signal?.throwIfAborted();
    await inTransaction(ctx, connection => applyOverlaysToLiveRows(connection, ctx.account.user_id, { calendarIds: [calendar.id] }));
  }
  return unreadable;
}

async function syncCalDavAccount(ctx: Context, { full }: { full?: boolean }) {
  const { account } = ctx; const login = ctx.login!;
  if (!login.password && !login.bearer) throw syncError('The calendar has no saved password. Reconnect the account.', 422, 'CALDAV_NO_PASSWORD');
  const remoteCalendars = await listRemoteCalendars(account, login) as Awaited<ReturnType<typeof caldav.listCalendars>>;
  ctx.signal?.throwIfAborted();
  const calendars = await reconcileCalendarList(account, remoteCalendars, login, ctx.signal, ctx.stats);
  const today = todayUtc();
  for (const { calendar, remote, isNew } of calendars) {
    const expandAll = full || dateValue(calendar.remote_expanded_on) !== today;
    if (!expandAll && remote.ctag && calendar.remote_ctag === remote.ctag) continue;
    const calendarCtx = { ...ctx, notify: ctx.notify && !isNew && !!calendar.remote_ctag };
    const listing = await caldav.listCalendarObjects({
      calendarUrl: remote.url, ...login, windowStartMs: ctx.windowStartMs, windowEndMs: ctx.windowEndMs,
    });
    const fetchObjects = (objects: ObjectListing[]) => caldav.fetchCalendarObjects({ calendarUrl: remote.url, objects: objects as Parameters<typeof caldav.fetchCalendarObjects>[0]['objects'], ...login });
    const verifyVanished: VerifyVanished = async rows => {
      const objects = rows.map(row => ({ ...row, url: new URL(row.href, remote.url).toString(), etag: null }));
      const present = await fetchObjects(objects);
      const read = new Set(present.map(object => hrefHash(object.href)));
      const gone = [];
      for (const object of objects) {
        if (!read.has(hrefHash(object.href)) && await caldav.resourceGone({ url: object.url, kind: 'object', ...login })) gone.push(object.id);
      }
      return { gone, present };
    };
    const unreadable = await syncCalendarObjects(calendarCtx, calendar, listing, fetchObjects, { expandAll, verifyVanished });
    ctx.newEvents = calendarCtx.newEvents;
    ctx.signal?.throwIfAborted();
    // Without the ctag the next sync lists the calendar again and retries
    // the objects it could not read.
    await db.execute('UPDATE calendar_calendars SET remote_ctag = ?, remote_expanded_on = ? WHERE id = ?',
      [unreadable ? null : remote.ctag || null, today, calendar.id]);
    ctx.stats.calendars += 1;
  }
}

// Microsoft 365 and Exchange: each calendar listed by id and change key on
// every sync. A series is fetched again once a day, as its dates move with
// the window; an event the listing leaves out goes only when Microsoft
// answers 404 for it, or Exchange "not found".
async function syncGraphAccount(ctx: Context, { full }: { full?: boolean }) {
  const { account } = ctx; const login = ctx.login!;
  const adapter = adapterOf(account.provider);
  const remoteCalendars = await listRemoteCalendars(account, login);
  ctx.signal?.throwIfAborted();
  const calendars = await reconcileCalendarList(account, remoteCalendars, login, ctx.signal, ctx.stats);
  const today = todayUtc();
  const window = { startMs: ctx.windowStartMs, endMs: ctx.windowEndMs, timeZone: ctx.timeZone };
  for (const { calendar, isNew } of calendars) {
    const expandAll = full || dateValue(calendar.remote_expanded_on) !== today;
    const calendarCtx = { ...ctx, notify: ctx.notify && !isNew && !!calendar.remote_expanded_on };
    const listing = (await adapter.listEvents(login, calendar.external_id!))
      .map(item => ({ href: item.id, etag: expandAll && item.type === 'seriesMaster' ? null : item.changeKey ?? null }));
    const fetchObjects = (objects: ObjectListing[]) => adapter.fetchObjects(login, calendar.external_id!, objects.map(object => object.href), window);
    const verifyVanished: VerifyVanished = async rows => {
      const present = await fetchObjects(rows.map(row => ({ href: row.href, etag: null })));
      // Exchange names what it does not have; an event it refuses otherwise stays.
      const notFound = (present as { notFound?: string[] }).notFound;
      const gone = notFound ? new Set(notFound) : null;
      const read = new Set(present.map(object => object.href));
      return { gone: rows.filter(row => gone ? gone.has(row.href) : !read.has(row.href)).map(row => row.id), present };
    };
    await syncCalendarObjects(calendarCtx, calendar, listing, fetchObjects, { expandAll, verifyVanished });
    ctx.newEvents = calendarCtx.newEvents;
    ctx.signal?.throwIfAborted();
    await db.execute('UPDATE calendar_calendars SET remote_expanded_on = ? WHERE id = ?', [today, calendar.id]);
    ctx.stats.calendars += 1;
  }
}

async function ensureIcsCalendar(account: Account) {
  const [rows] = await db.execute<(RowDataPacket & Calendar)[]>('SELECT * FROM calendar_calendars WHERE account_id = ? AND user_id = ? ORDER BY created_at ASC', [account.id, account.user_id]);
  if (rows.length) return { calendar: rows[0], isNew: false };
  const calendar = {
    id: crypto.randomUUID(), user_id: account.user_id, account_id: account.id, name: account.display_name || 'Subscription',
    external_id: 'ics', color: CALENDAR_COLORS[3], read_only: 1, remote_ctag: null, remote_expanded_on: null,
  };
  await db.execute(
    `INSERT INTO calendar_calendars (id, user_id, account_id, name, external_id, color, is_visible, auto_todo_enabled, read_only, is_primary)
     VALUES (?, ?, ?, ?, 'ics', ?, TRUE, FALSE, TRUE, TRUE)`,
    [calendar.id, account.user_id, account.id, calendar.name, calendar.color]
  );
  return { calendar, isNew: true };
}

async function syncIcsAccount(ctx: Context, { full }: { full?: boolean }) {
  const { account } = ctx;
  const feedUrl = account.encrypted_password ? decrypt(account.encrypted_password) : null;
  if (!feedUrl) throw syncError('The subscription address is missing. Add the subscription again.', 422, 'ICS_URL_MISSING');
  ctx.signal?.throwIfAborted();
  const { calendar, isNew } = await ensureIcsCalendar(account);
  if (isNew) ctx.stats.listChanges = 1;
  const today = todayUtc();
  const expandAll = full || dateValue(calendar.remote_expanded_on) !== today;
  const feed = await caldav.fetchIcsFeed({ url: feedUrl, etag: expandAll ? null : calendar.remote_ctag, signal: ctx.signal });
  ctx.signal?.throwIfAborted();
  if (feed.notModified) return;
  const { objects } = ical.splitIcsFeed(feed.text, { tooLarge: caldav.icsTooLarge });
  // A feed that suddenly has no events is more likely an error page or an
  // outage than a calendar emptied on purpose: the saved events stay.
  if (!objects.length) {
    const [[saved]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS count FROM calendar_remote_objects WHERE calendar_id = ?', [calendar.id]);
    if (Number(saved.count) > 0) throw syncError('The subscription returned no events, so the saved ones are kept. Remove the subscription if its calendar was emptied on purpose.', 502, 'ICS_FEED_EMPTY');
  }
  const listing = objects.map(object => ({ href: `#${object.uid}`, etag: object.etag, ics: object.ics }));
  const calendarCtx = { ...ctx, notify: ctx.notify && !isNew && !!calendar.remote_expanded_on };
  const unreadable = await syncCalendarObjects(calendarCtx, calendar, listing, async changed => changed as FetchedObject[], { expandAll });
  ctx.newEvents = calendarCtx.newEvents;
  ctx.signal?.throwIfAborted();
  await db.execute('UPDATE calendar_calendars SET remote_ctag = ?, remote_expanded_on = ? WHERE id = ?', [unreadable ? null : feed.etag, today, calendar.id]);
  ctx.stats.calendars += 1;
}

function unreadableMessage(count: number) {
  return count === 1
    ? s('1 calendar entry could not be read. Its last readable version is kept.')
    : String(msg`${count} calendar entries could not be read. Their last readable versions are kept.`);
}

// An Exchange calendar's messages name Exchange and the mail account already (ews-transport.ts).
function userFacingError(error: ApiError, provider?: string) {
  if (provider !== 'ews' && ((error as ApiError)?.status === 401 || (error as ApiError)?.status === 403)) return s('The calendar server rejected the login. Update the password of this account.');
  const message = String((error as ApiError)?.message || s('Calendar sync failed')).slice(0, 500);
  return message;
}

// One sync of an account at a time, across processes (named-locks.ts).
// waitSeconds: how long to wait for a running one (the move's removal of an
// old copy waits briefly). Busy, or no lock connection free: skipped.
async function withAccountLock<T>(accountId: string, fn: () => Promise<T>, waitSeconds = 0): Promise<T | { skipped: true; reason: string; ok?: never }> {
  const done = await withNamedLock('calendar-sync', keyOf(accountId), fn, { waitSeconds });
  return done ? done.value : { skipped: true, reason: 'busy' };
}

// After a mail reconnect or login change the linked calendars sync now
// instead of at their next turn.
// A run already going may have read the old login (or none): the calendar
// syncs again once it has ended.
async function syncLinkedCalendars(userId: string, mailAccountId: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(`SELECT id FROM calendar_accounts
    WHERE user_id = ? AND mail_account_id = ? AND provider IN ('caldav', 'graph', 'ews') AND is_active = TRUE`, [userId, mailAccountId]);
  for (const row of rows) {
    if (inFlight.has(keyOf(row.id))) followUps.add(keyOf(row.id));
    else syncCalendarAccountInBackground(row.id, { userId, reason: 'credentials' });
  }
}

async function runAccountSync(accountId: string, { userId, reason, full, pass }: SyncOptions) {
  const account = await loadAccount(accountId, userId);
  if (!account || !REMOTE_PROVIDERS.has(account.provider)) throw syncError('Calendar account not found', 404, 'CALENDAR_ACCOUNT_NOT_FOUND');
  // A first sync never attempted (connected or restored, or interrupted by a
  // restart) is owed like the connect itself: it needs only the module, not
  // background sync, so it also runs after Calendar is turned on or a restart.
  const firstSyncOwed = !account.last_synced_at && account.sync_status === 'pending';
  const background = reason === 'scheduled' && !firstSyncOwed;
  if (!await canRunModule(account.user_id, 'calendar', { background })) return { skipped: true, reason: 'paused' };
  if (!account.is_active) return { skipped: true, reason: 'inactive' };

  return withAccountLock(accountId, async () => {
    const work = beginAccountWork(accountId);
    try {
      // Registered and checked in one step: a stop before this has ended the pass.
      if (pass?.aborted) throw STOP_REASONS.stopping();
      return await syncLocked(accountId, { userId, full, background }, work.signal);
    } finally { work.release(); }
  });
}

// No login (mail disconnected, or no password saved): the account waits, and
// is tried again at its next turn. Conditional: a user's pause keeps its
// status, and a mail account connected again meanwhile is not noted as
// disconnected. Its reconnect may have joined this run instead of starting
// one, so the calendar syncs again right after it.
// `seen`: the account as the sync read it before it found no login; a
// password saved or a link changed since (while the sync waited for the
// person's lock) makes that finding old, so the calendar syncs again instead.
// `signal`: the sync's; stopped meanwhile (a pause), it notes nothing.
async function noteMissingLogin(account: Account, message: string, { seen, signal }: { seen?: Pick<Account, 'encrypted_password' | 'mail_account_id'>; signal?: AbortSignal } = {}) {
  // Under the person's lock (person-lock.ts), the account's row and
  // Calendar's final check (final-step.ts): a restore admitted or Calendar
  // turned off meanwhile leaves the row as it is (false; the sync is paused).
  const noted = await withPersonLock(account.user_id, () => withTransaction(async cx => {
    if (signal?.aborted) return 'refused' as const;
    const [[row]] = await cx.execute<RowDataPacket[]>('SELECT is_active, encrypted_password, mail_account_id FROM calendar_accounts WHERE id = ? FOR UPDATE', [account.id]);
    // Before any write, whichever it is.
    try { await assertFinalStep(cx, { userId: account.user_id, modules: ['calendar'] }); } catch (error) {
      if (isRefusal(error)) return 'refused' as const;
      throw error;
    }
    if (seen && row && ((row.encrypted_password ?? null) !== (seen.encrypted_password ?? null) || (row.mail_account_id ?? null) !== (seen.mail_account_id ?? null))) {
      if (!Number(row.is_active)) return 'unchanged' as const;
      await cx.execute("UPDATE calendar_accounts SET sync_status = 'pending', next_sync_at = NULL WHERE id = ? AND is_active = TRUE", [account.id]);
      return 'again' as const;
    }
    const [paused] = await cx.execute<ResultSetHeader>(`UPDATE calendar_accounts ca
      LEFT JOIN mail_accounts m ON m.id = ca.mail_account_id AND m.user_id = ca.user_id
      SET ca.sync_status = 'paused', ca.sync_error = ?, ca.next_sync_at = UTC_TIMESTAMP() + INTERVAL ? SECOND
      WHERE ca.id = ? AND ca.is_active = TRUE AND (ca.mail_account_id IS NULL OR m.id IS NULL OR NOT (${MAIL_CONNECTED_SQL})
        OR (m.provider = 'microsoft') <> (ca.provider = 'graph')
        OR (m.provider = 'google' AND NOT (ca.provider = 'caldav' AND ca.base_url LIKE ?)))`,
    [message, Math.round(SYNC_INTERVAL_MS / 1000), account.id, `${google.ENDPOINTS.caldav}/%`]);
    if (paused.affectedRows) return 'paused' as const;
    const [[current]] = await cx.execute<RowDataPacket[]>('SELECT is_active, mail_account_id FROM calendar_accounts WHERE id = ?', [account.id]);
    if (!Number(current?.is_active) || !current?.mail_account_id) return 'unchanged' as const;
    await cx.execute("UPDATE calendar_accounts SET sync_status = 'pending', next_sync_at = NULL WHERE id = ? AND is_active = TRUE", [account.id]);
    return 'again' as const;
  }));
  if (noted === 'refused') return false;
  if (noted === 'again') followUps.add(keyOf(account.id));
  publishCalendarChanged(account.user_id, account.id, 'status');
  return true;
}

const MISSING_LOGIN = new Map([['MAIL_ACCOUNT_DISCONNECTED', 'mail-disconnected'], ['CALDAV_NO_PASSWORD', 'no-password'], ['MAIL_CALENDAR_UNLINKED', 'mail-unlinked']]);

async function syncLocked(accountId: string, { userId, full, background = false }: SyncOptions & { background?: boolean }, signal: AbortSignal) {
  // Reloaded under the lock: a change while the lock was awaited counts,
  // and so do Calendar switched off and a restore admitted meanwhile.
  const account = await loadAccount(accountId, userId);
  if (!account || !account.is_active) return { skipped: true, reason: 'inactive' };
  if (!await canRunModule(account.user_id, 'calendar', { background })) return { skipped: true, reason: 'paused' };
  let login: Login | null = null;
  if (account.provider !== 'ics') {
    // Linking a restored calendar on the way is guarded (linkExpectedCalendar):
    // a restore admitted after the check above refuses it, and the sync stops.
    try { login = await accountLogin(account, signal); } catch (error) {
      const code = (error as ApiError).code;
      // Paused meanwhile (the account, Calendar): the sync stops and writes nothing.
      if (code === 'MODULE_DISABLED' || code === 'CALENDAR_SYNC_PAUSED') return { skipped: true, reason: 'paused' };
      if (!code || !MISSING_LOGIN.has(code)) throw error;
      if (!await noteMissingLogin(account, (error as ApiError).message, { seen: account, signal })) return { skipped: true, reason: 'paused' };
      return { skipped: true, reason: MISSING_LOGIN.get(code) };
    }
  }
  // Only while still active: the login may have waited (for the person's
  // lock), and a pause committed meanwhile keeps its status; the sync stops.
  const [started] = await db.execute<ResultSetHeader>("UPDATE calendar_accounts SET sync_status = 'syncing' WHERE id = ? AND is_active = TRUE", [account.id]);
  if (!started.affectedRows) return { skipped: true, reason: 'paused' };
  publishCalendarChanged(account.user_id, account.id, 'status');
  const now = Date.now();
  const ctx: Context = {
    account,
    login,
    timeZone: await resolveTimeZone(account),
    windowStartMs: now - WINDOW_PAST_MS,
    windowEndMs: now + WINDOW_FUTURE_MS,
    // The first sync imports history; only later additions are announced.
    notify: !!account.last_synced_at && !full,
    newEvents: [],
    stats: { calendars: 0, changedObjects: 0, removedObjects: 0, events: 0, removedEvents: 0, unreadable: 0 },
    signal,
  };
  try {
    if (account.provider === 'ics') await syncIcsAccount(ctx, { full });
    else if (holdsDates(account.provider)) await syncGraphAccount(ctx, { full });
    else await syncCalDavAccount(ctx, { full });
    // Everything readable is up to date; unreadable entries are reported
    // and downloaded again by the next sync.
    const unreadable = ctx.stats.unreadable;
    log.debug('CALENDAR', 'Sync pass', { account_id: account.id, provider: logProvider(account.provider), ...ctx.stats });
    if (signal.aborted) throw signal.reason;
    // Conditional: a pause after the last server response keeps its status.
    await db.execute(
      `UPDATE calendar_accounts SET sync_status = ?, sync_error = ?, last_synced_at = UTC_TIMESTAMP(),
         next_sync_at = UTC_TIMESTAMP() + INTERVAL ? SECOND WHERE id = ? AND is_active = TRUE`,
      [unreadable ? 'error' : 'ok', unreadable ? unreadableMessage(unreadable) : null, Math.round(SYNC_INTERVAL_MS / 1000), account.id]
    );
  } catch (error) {
    if (signal.aborted) {
      // Stopped with this process's background work: the next owner's sync writes the status.
      if ((signal.reason as ApiError | undefined)?.code === 'CALENDAR_SYNC_INTERRUPTED') throw signal.reason;
      // Paused by the person: its own status stays.
      if ((signal.reason as ApiError | undefined)?.code === 'CALENDAR_SYNC_PAUSED') return { skipped: true, reason: 'paused' };
      // Stopped by a mail disconnect or an unlink (accounts with a mail login only).
      if (account.provider !== 'ics') await noteMissingLogin(account, (signal.reason as Error | undefined)?.message || MAIL_DISCONNECTED_MESSAGE).catch(() => {});
      throw signal.reason;
    }
    log.warn('CALENDAR', 'Sync failed', { user_id: account.user_id, account_id: account.id, provider: logProvider(account.provider) }, error);
    const status = (error as ApiError | undefined)?.status;
    const retryMs = status === 401 || status === 403 ? AUTH_ERROR_RETRY_MS : ERROR_RETRY_MS;
    await db.execute(
      `UPDATE calendar_accounts SET sync_status = 'error', sync_error = ?, next_sync_at = UTC_TIMESTAMP() + INTERVAL ? SECOND
       WHERE id = ? AND is_active = TRUE`,
      [userFacingError(error as ApiError, account.provider), Math.round(retryMs / 1000), account.id]
    ).catch(() => {});
    publishCalendarChanged(account.user_id, account.id, 'sync');
    throw error;
  }
  // Exchange took the login: a move it refused before need not wait for its own turn.
  if (account.provider === 'ews') await moves().retryAfterSync(account.id).catch((error: Error) => console.warn('[CALENDAR] Resuming moves failed:', error.message));
  const { enqueueCalendarNotification } = require('./notifications') as typeof import('./notifications');
  for (const eventId of ctx.newEvents.slice(0, MAX_NEW_EVENT_NOTIFICATIONS)) {
    await enqueueCalendarNotification({ userId: account.user_id, eventId }).catch((error: Error) =>
      console.warn('[CALENDAR] New event notification failed:', error.message));
  }
  // A run that changed nothing refreshes only the account's status in the browser.
  const { changedObjects, removedObjects, events, removedEvents, listChanges = 0 } = ctx.stats;
  publishCalendarChanged(account.user_id, account.id, changedObjects + removedObjects + events + removedEvents + listChanges ? 'sync' : 'status');
  return { ok: true, ...ctx.stats };
}

// Concurrent requests for the same account share one run. A run that found
// the mail account connected again only after it gave up asks for a new one
// (followUps), started once it has ended.
function syncCalendarAccount(accountId: string, { userId = null, reason = 'manual', full = false, pass }: SyncOptions = {}) {
  const key = keyOf(accountId);
  const running = inFlight.get(key);
  if (running) return running;
  const run = runAccountSync(accountId, { userId, reason, full, pass }).finally(() => {
    inFlight.delete(key);
    if (followUps.delete(key)) syncCalendarAccountInBackground(accountId, { userId, reason: 'credentials' });
  });
  inFlight.set(key, run);
  return run;
}

// The app log names Microsoft's calendars by the company, as their mail.
const logProvider = (provider: string) => provider === 'graph' ? 'microsoft' : provider;

// Not under the lock of a change that starts it: the sync takes the person's
// lock itself around its own account writes (person-lock.ts).
function syncCalendarAccountInBackground(accountId: string, options?: SyncOptions) {
  outsidePersonLock(() => syncCalendarAccount(accountId, options)).catch((error: Error) => {
    console.warn(`[CALENDAR] Sync of account ${accountId} failed:`, error.message);
  });
}

async function runCalendarSyncPass() {
  if (passRunning) return { skipped: true };
  passRunning = true;
  const pass = passes.signal;
  let synced = 0;
  try {
    // Moves waiting for a calendar server first: an old copy removed now is
    // not listed by the syncs below.
    await moves().resumeDueMoves(pass)
      .catch((error: Error) => console.warn('[CALENDAR] Resuming moves failed:', error.message));
    await sweepExpiredOverlays().catch((error: Error) => console.warn('[CALENDAR] Removing expired overlays failed:', error.message));
    // UniHub's own repeating events get the dates that came into the window, once a day per calendar.
    await (require('./calendar-series') as typeof import('./calendar-series')).extendSeries()
      .catch((error: Error) => console.warn('[CALENDAR] Extending repeating events failed:', error.message));
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT id, user_id FROM calendar_accounts
       WHERE provider IN ('caldav', 'graph', 'ews', 'ics') AND is_active = TRUE AND (next_sync_at IS NULL OR next_sync_at <= UTC_TIMESTAMP())
       ORDER BY next_sync_at IS NOT NULL, next_sync_at ASC LIMIT ${ACCOUNTS_PER_PASS}`
    );
    for (const row of rows) {
      if (pass.aborted) break;
      try {
        const result = await syncCalendarAccount(row.id, { userId: row.user_id, reason: 'scheduled', pass });
        if (result && 'ok' in result && result.ok) synced += 1;
      } catch (error) {
        console.warn(`[CALENDAR] Scheduled sync of account ${row.id} failed:`, (error as ApiError).message);
      }
    }
    return { synced };
  } finally {
    passRunning = false;
  }
}

// --- Writeback --------------------------------------------------------------

async function loadCalendarContext(userId: string, calendarId?: string | null): Promise<BaseContext | null> {
  if (!calendarId) return null;
  const [rows] = await db.execute<(RowDataPacket & Calendar & { calendar_row_id: string })[]>(
    `SELECT c.id AS calendar_row_id, c.*, a.id AS account_row_id
     FROM calendar_calendars c JOIN calendar_accounts a ON a.id = c.account_id
     WHERE c.id = ? AND c.user_id = ? LIMIT 1`,
    [calendarId, userId]
  );
  if (!rows[0]) return null;
  const account = await loadAccount(rows[0].account_id, userId);
  if (!account || !REMOTE_PROVIDERS.has(account.provider)) return null;
  const calendar = { ...rows[0], id: rows[0].calendar_row_id };
  return { account, calendar };
}

function assertWritable({ account, calendar }: BaseContext) {
  if (account.provider === 'ics') throw syncError('Calendar subscriptions are read-only. Change this event in the original calendar.', 403, 'CALENDAR_READ_ONLY');
  if (calendar.read_only) throw syncError('This calendar is read-only on the calendar server.', 403, 'CALENDAR_READ_ONLY');
  if (!account.is_active) throw syncError(PAUSED_MESSAGE, 409, 'CALENDAR_SYNC_PAUSED');
}

// Every writeback reads its login here, for a linked calendar from its mail
// account, so a disconnected mail account's login is never used.
// `linking: false` for a read before the change is admitted: its login
// links nothing (accountLogin).
async function withWriteContext<T>(base: BaseContext, write: (ctx: WriteContext) => Promise<T>, { linking = true }: { linking?: boolean } = {}): Promise<T> {
  const work = beginAccountWork(base.account.id);
  try {
    return await write({ ...base, login: await accountLogin(base.account, work.signal, { write: linking }), timeZone: await resolveTimeZone(base.account) });
  } finally { work.release(); }
}

/** The sync window as of now: the dates of a Microsoft series a write reads back. */
function syncWindow(timeZone: string) {
  const now = Date.now();
  return { startMs: now - WINDOW_PAST_MS, endMs: now + WINDOW_FUTURE_MS, timeZone };
}

function rebuildContext(ctx: Pick<WriteContext, 'account' | 'timeZone'>): Context {
  const now = Date.now();
  return {
    account: ctx.account, timeZone: ctx.timeZone, notify: false, newEvents: [],
    windowStartMs: now - WINDOW_PAST_MS, windowEndMs: now + WINDOW_FUTURE_MS,
    stats: { calendars: 0, changedObjects: 0, removedObjects: 0, events: 0, removedEvents: 0, unreadable: 0 },
  };
}

async function loadEventLink(userId: string, eventId: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.external_event_id, r.recurrence_id, o.id AS object_id, o.href, o.etag, o.ics, o.calendar_id AS object_calendar_id
     FROM calendar_event_external_refs r JOIN calendar_remote_objects o ON o.id = r.remote_object_id
     WHERE r.event_id = ? AND r.user_id = ? LIMIT 1`,
    [eventId, userId]
  );
  if (!rows[0]) return null;
  const row = rows[0];
  return { calendarId: String(row.object_calendar_id), recurrenceId: row.recurrence_id || '', object: { id: row.object_id, href: row.href, etag: row.etag, ics: row.ics } };
}

// Whether the event is tied to a server copy, with or without the stored
// object (an import from before 0.17 has only the reference).
async function hasEventLink(userId: string, eventId: string) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM calendar_event_external_refs WHERE event_id = ? AND user_id = ? LIMIT 1', [eventId, userId]);
  return rows.length > 0;
}

// An event imported before 0.17 has a server reference but no server copy
// yet; the next sync replaces it. A change made now would be undone by that
// sync, so it is refused until then.
async function assertNotPendingLink(ctx: BaseContext, userId: string, eventId: string) {
  if (!(await hasEventLink(userId, eventId))) return;
  assertWritable(ctx);
  throw syncError('This event is still being synced. Try again in a moment.', 409, 'CALENDAR_SYNC_PENDING');
}

function isRecurringIcs(ics: unknown) {
  return /^(RRULE|RDATE)[:;]/im.test(String(ics || ''));
}

// A meeting (an attendee in its stored object, not one of an email reminder)
// is shown and never changed from UniHub: a provider tells every attendee of
// a change. The same test as meetingSql (calendar.ts). A reminder starts and
// ends at the start of a line; the words inside a description are text. A
// reminder without an end stops at the next one, or reading many takes minutes.
function isMeeting(ics: unknown) {
  return /\nATTENDEE/i.test(String(ics || '').replace(/\nBEGIN:VALARM[^\n]*(?:\n(?!BEGIN:VALARM|END:VALARM)[^\n]*)*\nEND:VALARM/gi, ''));
}

function assertNotMeeting(account: Pick<Account, 'provider' | 'base_url'>, ics: unknown) {
  if (!isMeeting(ics)) return;
  throw forbidden('CALENDAR_READ_ONLY', holdsDates(account.provider) ? 'Meetings are changed in Outlook.'
    : google.atGoogleCalDav(account.base_url) ? 'Meetings are changed in Google Calendar.' : 'Meetings are changed in your calendar app.');
}

// timeZone: the zone the fields are written in, to which an all-day event's dates are taken.
function eventFields(event: CalendarEvent, timeZone?: string) {
  const reminders = jsonValue(event.reminders, null);
  const times = { startMs: parseDatetimeToMillis(event.start_time)!, endMs: parseDatetimeToMillis(event.end_time)! };
  const zone = ical.allDayZone(event, times.startMs);
  return {
    title: event.title,
    description: event.description || null,
    location: event.location || null,
    allDay: !!event.all_day,
    ...(timeZone && zone ? ical.allDayIn(times.startMs, times.endMs, zone, timeZone) : times),
    reminders: Array.isArray(reminders) ? reminders : (event.reminder_minutes != null ? [event.reminder_minutes] : []),
  };
}

function handleConflict(ctx: Pick<BaseContext, 'account'>, error: unknown): never {
  if ((error as ApiError)?.code === 'CALDAV_CONFLICT') syncCalendarAccountInBackground(ctx.account.id, { userId: ctx.account.user_id, reason: 'conflict' });
  throw error;
}

// Describes what writing an event to its calendar will involve, for routes
// that must reject a change before touching local data.
async function describeEventWrite(userId: string, event: CalendarEvent): Promise<WriteDescription> {
  const ctx = await loadCalendarContext(userId, event.calendar_id);
  if (!ctx) return { remote: false };
  const link = await loadEventLink(userId, event.id);
  return { remote: true, ctx, link, recurring: !!link && isRecurringIcs(link.object.ics), readOnly: ctx.account.provider === 'ics' || !!ctx.calendar.read_only, meeting: !!link && isMeeting(link.object.ics) };
}

// Create a new server object for an existing local event row and link it.
async function pushCreatedEvent({ userId, event, calendarId = event.calendar_id }: EventInput & { calendarId?: string | null }) {
  const base = await loadCalendarContext(userId, calendarId);
  if (!base) return null;
  if (event.is_todo_only) throw syncError('ToDos without a date cannot be saved to a server calendar.', 400, 'CALENDAR_TODO_REMOTE');
  assertWritable(base);
  return withWriteContext(base, async ctx => {
    const { uid, ics } = ical.createEventIcs(eventFields(event, ctx.timeZone), { userTimeZone: ctx.timeZone });
    const put = async () => {
      if (holdsDates(ctx.account.provider)) return adapterOf(ctx.account.provider).createEvent(ctx.login, ctx.calendar.external_id!, uid, eventFields(event, ctx.timeZone), ctx.timeZone, syncWindow(ctx.timeZone), uid);
      const collection = calendarUrl(ctx.account, ctx.calendar);
      const url = new URL(`${encodeURIComponent(uid)}.ics`, collection.endsWith('/') ? collection : `${collection}/`).toString();
      const { etag } = await caldav.putCalendarObject({ url, ics, etag: null, ...ctx.login });
      return { href: caldav.canonicalHref(url), etag, ics };
    };
    // Every write of a change holding the item's lock is fenced by it (calendar-move-state.ts).
    await fenceTaskLocks();
    const created = await put().catch(error => handleConflict(ctx, error));
    const object = await inTransaction({}, async connection => {
      await fenceTaskLocks(connection);
      const stored = await storeObject(connection, ctx.account, ctx.calendar, created);
      await connection.execute(
        `INSERT INTO calendar_event_external_refs
          (id, user_id, event_id, calendar_id, account_id, provider, external_event_id, external_etag, remote_object_id, recurrence_id, last_synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, UTC_TIMESTAMP())`,
        [crypto.randomUUID(), userId, event.id, ctx.calendar.id, ctx.account.id, ctx.account.provider, externalEventId(stored.id, ''), created.etag || null, stored.id]
      );
      return stored;
    });
    publishCalendarChanged(userId, ctx.account.id, 'local');
    return { objectId: object.id };
  });
}

// Write changed fields of an event to the server. scope applies to recurring
// events: 'occurrence' changes only this date, 'series' all of them.
async function pushEventUpdate({ userId, event, changes, scope }: EventInput & { changes: Partial<CalendarEvent>; scope?: string }) {
  const base = await loadCalendarContext(userId, event.calendar_id);
  if (!base) return null;
  assertWritable(base);
  const link = await loadEventLink(userId, event.id);
  if (!link) {
    await assertNotPendingLink(base, userId, event.id);
    return pushCreatedEvent({ userId, event: { ...event, ...changes } });
  }
  assertNotMeeting(base.account, link.object.ics);
  return withWriteContext(base, async ctx => {
    const [before, merged] = [eventFields(event, ctx.timeZone), eventFields({ ...event, ...changes }, ctx.timeZone)];
    const fields: Parameters<typeof ical.updateEventIcs>[1] = {};
    if ('title' in changes) fields.title = merged.title;
    if ('description' in changes) fields.description = merged.description;
    if ('location' in changes) fields.location = merged.location;
    if ('reminders' in changes || 'reminder_minutes' in changes) fields.reminders = merged.reminders;
    if ('start_time' in changes || 'end_time' in changes || 'all_day' in changes) {
      Object.assign(fields, { startMs: merged.startMs, endMs: merged.endMs, allDay: merged.allDay });
    }
    const recurring = isRecurringIcs(link.object.ics);
    const effectiveScope = recurring ? (scope === 'series' || !link.recurrenceId ? 'series' : 'occurrence') : 'series';
    if (holdsDates(ctx.account.provider) && recurring && effectiveScope === 'series' && fields.startMs !== undefined) {
      // UniHub has the series' dates, not its rule or time zone: its time is changed in Outlook.
      if (fields.startMs !== before.startMs || fields.endMs !== before.endMs || fields.allDay !== before.allDay) {
        throw syncError('Change the time of all dates of a repeating event in Outlook.', 400, 'CALENDAR_SERIES_TIME');
      }
      delete fields.startMs; delete fields.endMs; delete fields.allDay;
    }
    if (!Object.keys(fields).length) return { unchanged: true };
    if (holdsDates(ctx.account.provider)) {
      await fenceTaskLocks();
      const read = await adapterOf(ctx.account.provider).updateEvent(ctx.login, ctx.calendar.external_id!, link.object, fields, { timeZone: ctx.timeZone, window: syncWindow(ctx.timeZone),
        occurrence: effectiveScope === 'occurrence' ? { recurrenceId: link.recurrenceId, startMs: parseDatetimeToMillis(event.start_time)! } : undefined })
        .catch(error => handleConflict(ctx, error));
      await fenceTaskLocks();
      await applyObject(rebuildContext(ctx), ctx.calendar, await storeObject(db, ctx.account, ctx.calendar, { id: link.object.id, ...read }));
      publishCalendarChanged(userId, ctx.account.id, 'local');
      return { scope: effectiveScope };
    }
    const ics = ical.updateEventIcs(link.object.ics, fields, {
      recurrenceId: link.recurrenceId, scope: effectiveScope, previousStartMs: before.startMs, userTimeZone: ctx.timeZone,
    });
    await fenceTaskLocks();
    const { etag } = await caldav.putCalendarObject({ url: objectUrl(ctx.account, link.object), ics, etag: link.object.etag, ...ctx.login })
      .catch(error => handleConflict(ctx, error));
    await fenceTaskLocks();
    const object = await storeObject(db, ctx.account, ctx.calendar, { id: link.object.id, href: link.object.href, etag, ics });
    await applyObject(rebuildContext(ctx), ctx.calendar, object);
    publishCalendarChanged(userId, ctx.account.id, 'local');
    return { scope: effectiveScope };
  });
}

// Remove an event from the server. For a recurring event, scope 'occurrence'
// removes only this date. Local rows are rebuilt or removed accordingly; when
// the whole object goes, beforeRemove runs in the transaction that removes
// its rows, after the server confirmed the deletion.
async function pushEventDelete(input: EventInput & { scope?: string; beforeRemove?: BeforeRemove }) {
  // One date of a repeating event goes for good at the provider: like an
  // account change, under the person's lock (person-lock.ts), from the reads
  // below to the server's answer.
  if (await deletesForGood(input.userId, input.event, input.scope)) return withPersonLock(input.userId, () => pushEventDeleteNow(input));
  return pushEventDeleteNow(input);
}

// One date of a repeating event, and a whole repeating Microsoft or Exchange event (its
// bin item cannot put it back there, as UniHub has its dates, not its rule).
async function deletesForGood(userId: string, event: CalendarEvent, scope?: string) {
  const link = await loadEventLink(userId, event.id);
  if (!link || !isRecurringIcs(link.object.ics)) return false;
  return (!!link.recurrenceId && scope !== 'series') || holdsDates((await loadCalendarContext(userId, event.calendar_id))?.account.provider ?? '');
}

async function pushEventDeleteNow({ userId, event, scope, beforeRemove }: EventInput & { scope?: string; beforeRemove?: BeforeRemove }) {
  const base = await loadCalendarContext(userId, event.calendar_id);
  if (!base) return null;
  const link = await loadEventLink(userId, event.id);
  if (!link) {
    await assertNotPendingLink(base, userId, event.id);
    return { localOnly: true };
  }
  assertWritable(base);
  assertNotMeeting(base.account, link.object.ics);
  // One date goes for good, under its final check (below): until then the
  // login links nothing, so a refusal leaves a restored calendar unlinked
  // with its password (the sync links it).
  const recurring = isRecurringIcs(link.object.ics);
  const occurrence = recurring && !!link.recurrenceId && scope !== 'series';
  const forGood = occurrence || (recurring && holdsDates(base.account.provider));
  // Renewing the token may write the mail account's row (a newer sign-in, or "sign in again"), which
  // the final step below holds locked while the provider is asked: renewed first, before that row is read.
  if (forGood && base.account.provider === 'graph') await graph.bearer(await accountLogin(base.account, undefined, { write: false }));
  else if (forGood && google.atGoogleCalDav(base.account.base_url)) await (await accountLogin(base.account, undefined, { write: false })).bearer?.();
  // The account, and the mail account its login comes from, as read before
  // the login: still so when the date goes (account-identity.ts).
  const seen = forGood ? await accountsSeen(userId, base.account) : [];
  return withWriteContext(base, async ctx => {
    if (holdsDates(ctx.account.provider)) {
      const send = () => adapterOf(ctx.account.provider).deleteEvent(ctx.login, ctx.calendar.external_id!, link.object, { window: syncWindow(ctx.timeZone),
        occurrence: occurrence ? { recurrenceId: link.recurrenceId, startMs: parseDatetimeToMillis(event.start_time)! } : undefined });
      await fenceTaskLocks();
      const read = await (forGood ? underFinalStep({ userId, policies: ['bin.delete'], modules: ['calendar'], unchanged: seen }, send) : send())
        .catch(error => handleConflict(ctx, error));
      await fenceTaskLocks();
      if (read) await applyObject(rebuildContext(ctx), ctx.calendar, await storeObject(db, ctx.account, ctx.calendar, { id: link.object.id, ...read }));
      else await removeObjects(rebuildContext(ctx), [link.object.id], new Set(), beforeRemove);
      publishCalendarChanged(userId, ctx.account.id, 'local');
      return { scope: read ? 'occurrence' : 'series' };
    }
    const url = objectUrl(ctx.account, link.object);
    if (occurrence) {
      const ics = ical.removeOccurrenceIcs(link.object.ics, link.recurrenceId, { userTimeZone: ctx.timeZone });
      if (ics) {
        await fenceTaskLocks();
        // The date is gone for good (no bin copy): sent under the final check
        // (final-step.ts), bin.delete and Calendar on and not being restored
        // as committed now, held until the server answered.
        const { etag } = await underFinalStep({ userId, policies: ['bin.delete'], modules: ['calendar'], unchanged: seen },
          () => caldav.putCalendarObject({ url, ics, etag: link.object.etag, ...ctx.login })).catch(error => handleConflict(ctx, error));
        await fenceTaskLocks();
        const object = await storeObject(db, ctx.account, ctx.calendar, { id: link.object.id, href: link.object.href, etag, ics });
        await applyObject(rebuildContext(ctx), ctx.calendar, object);
        publishCalendarChanged(userId, ctx.account.id, 'local');
        return { scope: 'occurrence' };
      }
    }
    await fenceTaskLocks();
    await caldav.deleteCalendarObject({ url, etag: link.object.etag, ...ctx.login }).catch(error => handleConflict(ctx, error));
    await removeObjects(rebuildContext(ctx), [link.object.id], new Set(), beforeRemove);
    publishCalendarChanged(userId, ctx.account.id, 'local');
    return { scope: 'series' };
  }, { linking: !forGood });
}

async function accountsSeen(userId: string, account: Pick<Account, 'id'>) {
  const [[row]] = await db.execute<(RowDataPacket & { id: string })[]>('SELECT * FROM calendar_accounts WHERE id = ? AND user_id = ?', [account.id, userId]);
  if (!row) throw syncError('Calendar account not found', 404, 'CALENDAR_ACCOUNT_NOT_FOUND');
  const seen = [accountSnapshot('calendar', row)];
  if (row.mail_account_id) {
    const [[mail]] = await db.execute<(RowDataPacket & { id: string })[]>('SELECT * FROM mail_accounts WHERE id = ? AND user_id = ?', [row.mail_account_id, userId]);
    if (mail) seen.push(accountSnapshot('mail', mail));
  }
  return seen;
}

// Route response for a failed sync or writeback. Raw server statuses must not
// reach the browser as-is: a 401 there would look like an expired session.
function calendarErrorResponse(error: unknown, fallback: string) {
  if (isLockWaitTimeout(error)) return changeInProgress();
  if ((error as ApiError)?.code && (error as ApiError).status) {
    const { message, status, code, details } = error as ApiError & { details?: unknown };
    // A refused Exchange login is not a lost UniHub session.
    return { error: message, status: status === 401 ? 409 : status, code, ...(details === undefined ? {} : { details }) };
  }
  if ((error as ApiError)?.status === 401) return { error: 'The calendar server rejected the login. Update the password of this account.', status: 422, code: 'CALDAV_AUTH_FAILED' };
  if ((error as ApiError)?.status === 403) return { error: 'The calendar server refused this change.', status: 422, code: 'CALDAV_FORBIDDEN' };
  if ((error as ApiError)?.status) return { error: msg`The calendar server could not complete the request (${(error as ApiError).status}).`, status: 502, code: 'CALDAV_SERVER_ERROR' };
  console.error('[CALENDAR]', fallback, error);
  // The fallback is a sentence of the catalogue; what follows it is the other server's own text.
  return { error: (error as ApiError)?.message ? msg`${new Msg(fallback, [])}: ${(error as ApiError).message}` : fallback, status: 502, code: 'CALDAV_UNREACHABLE' };
}

export {
  requestIdentities,
  MAIL_DISCONNECTED_MESSAGE,
  runningCalendarWorkCount,
  syncLinkedCalendars,
  resolveLogin,
  stopCalendarAccountWork,
  stopAllCalendarWork,
  stopLinkedCalendarWork,
  unlinkFromDeletedMail,
  SYNC_INTERVAL_MS,
  calendarErrorResponse,
  REMOTE_PROVIDERS,
  syncCalendarAccount,
  syncCalendarAccountInBackground,
  runCalendarSyncPass,
  deleteCalendarAccount,
  deleteCalendarsWithEvents,
  removeCalendars,
  reconcileCalendarList,
  listRemoteCalendars,
  leftOutOf,
  loadAccount,
  jsonValue,
  describeEventWrite,
  hasEventLink,
  pushCreatedEvent,
  pushEventUpdate,
  pushEventDelete,
  // For the move service (calendar-move.ts).
  withAccountLock,
  loadCalendarContext,
  loadEventLink,
  assertWritable,
  withWriteContext,
  resolveTimeZone,
  storeObject,
  linkMovedObject,
  applyRestoredObject,
  calendarUrl,
  objectUrl,
  eventFields,
  isRecurringIcs,
  isMeeting,
  assertNotMeeting,
  holdsDates,
  syncWindow,
  AUTH_ERROR_RETRY_MS,
};
export type { Account as SyncAccount, Calendar as SyncCalendar, ObjectRecord as SyncObject, BaseContext as SyncTarget };
