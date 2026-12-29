
import crypto from 'crypto';
import { badRequest } from '../http/errors';
import { msg, tr, type Lang } from '../i18n';
import { allDayZone, utcToZonedFields } from './calendar-ical';

interface ReminderEvent {
  id: string;
  start_time: unknown;
  reminders?: unknown;
  reminder_minutes?: unknown;
  todo_status?: string | null;
  is_visible?: boolean | number | null;
}
interface SubscriptionInput { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }

const REMINDER_GRACE_MS = 2 * 60 * 60 * 1000;
// The worker looks every 30 seconds: a reminder due longer ago than this is late, and its set minutes no longer hold.
const REMINDER_LATE_MS = 2 * 60 * 1000;

function asUtcDate(value: unknown) {
  if (value instanceof Date) return value;
  const text = String(value || '');
  return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text);
}
function reminderMinutes(event: ReminderEvent) {
  let values: unknown = event.reminders;
  if (typeof values === 'string') {
    try { values = JSON.parse(values); } catch { values = []; }
  }
  if (!Array.isArray(values) || values.length === 0) values = event.reminder_minutes == null ? [] : [event.reminder_minutes];
  return [...new Set((values as unknown[]).map(Number).filter(value => Number.isSafeInteger(value) && value >= 0 && value <= 525600))].sort((a, b) => a - b);
}
function reminderKey(event: ReminderEvent, minutes: number) {
  return `reminder:${event.id}:${asUtcDate(event.start_time).toISOString()}:${minutes}`;
}
function reminderIsCurrent(event: ReminderEvent | null | undefined, payload: { reminderMinutes?: unknown; dedupeKey?: unknown }, now = Date.now()) {
  if (!event || ['done', 'cancelled'].includes(event.todo_status || '') || event.is_visible === 0 || event.is_visible === false) return false;
  const start = asUtcDate(event.start_time).getTime();
  const minutes = Number(payload.reminderMinutes);
  if (!Number.isFinite(start) || !reminderMinutes(event).includes(minutes)) return false;
  const due = start - minutes * 60000;
  return reminderKey(event, minutes) === payload.dedupeKey && due <= now && now - due <= REMINDER_GRACE_MS;
}
/**
 * What a reminder says: minutes below an hour, whole hours below a day, else
 * the day and the time on the person's clock. An all-day event has only its day.
 * zone null, none saved: the server does not know that clock, so the hours or
 * minutes stay, and the day is told only where the all-day event has a zone.
 * A late one says the time that is left.
 */
function reminderText(event: { start_time: unknown; all_day?: boolean | number | null; all_day_zone?: unknown }, minutes: number, zone: string | null, lang: Lang, now = Date.now()) {
  const start = asUtcDate(event.start_time).getTime();
  if (!event.all_day) {
    if (now - (start - minutes * 60000) > REMINDER_LATE_MS) {
      if (start <= now) return tr(lang, 'Event has started');
      minutes = Math.round((start - now) / 60000);
    }
    if (minutes === 0) return tr(lang, 'Event is starting now');
    if (minutes < 60 || (!zone && minutes % 60)) return tr(lang, minutes === 1 ? 'Event starts in 1 minute' : msg`Event starts in ${minutes} minutes`);
    if ((minutes < 1440 || !zone) && minutes % 60 === 0) return tr(lang, minutes === 60 ? 'Event starts in 1 hour' : msg`Event starts in ${minutes / 60} hours`);
  }
  const startZone = allDayZone(event, start) ?? zone;
  if (!startZone) return tr(lang, 'All day');
  const dayOf = (ms: number, timeZone: string) => { const { year, month, day } = utcToZonedFields(ms, timeZone); return Date.UTC(year, month - 1, day); };
  const ahead = Math.round((dayOf(start, startZone) - dayOf(now, zone ?? startZone)) / 86400000);
  const locale = lang === 'de' ? 'de-DE' : 'en-GB';
  const date = new Intl.DateTimeFormat(locale, { timeZone: startZone, weekday: 'long', day: 'numeric', month: 'long' }).format(start);
  if (event.all_day) return tr(lang, ahead === 0 ? 'All day today' : ahead === 1 ? 'All day tomorrow' : msg`All day on ${date}`);
  const time = new Intl.DateTimeFormat(locale, { timeZone: startZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start);
  return tr(lang, ahead === 0 ? msg`Event starts today at ${time}` : ahead === 1 ? msg`Event starts tomorrow at ${time}` : msg`Event starts on ${date} at ${time}`);
}
function hash(value: unknown) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function normalizeSubscription(input: SubscriptionInput | null | undefined) {
  if (!input || typeof input.endpoint !== 'string' || input.endpoint.length > 4096) throw badRequest('PUSH_SUBSCRIPTION_INVALID', 'Invalid push subscription');
  const url = new URL(input.endpoint);
  // A browser supplies these URLs, but the API must still reject arbitrary SSRF targets.
  const providers = ['fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hash ||
      !providers.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) throw badRequest('PUSH_ENDPOINT_UNSUPPORTED', 'Unsupported push service endpoint');
  return { endpoint: url.toString(), keys: normalizeKeys(input.keys) };
}
// The device's encryption keys (RFC 8291): an uncompressed P-256 public key
// and a 16-byte authentication secret, both base64url.
function normalizeKeys(input: SubscriptionInput['keys']) {
  const keys = input || {};
  for (const [key, length] of [['p256dh', 65], ['auth', 16]] as const) {
    if (typeof keys[key] !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(keys[key]) || Buffer.from(keys[key], 'base64url').length !== length) throw badRequest('PUSH_SUBSCRIPTION_KEYS_INVALID', 'Invalid push subscription keys');
  }
  if (Buffer.from(keys.p256dh as string, 'base64url')[0] !== 4) throw badRequest('PUSH_SUBSCRIPTION_KEYS_INVALID', 'Invalid push subscription key');
  return { p256dh: keys.p256dh as string, auth: keys.auth as string };
}
function retryDisposition(error: { statusCode?: unknown } | null | undefined, attempts: number, now = Date.now()) {
  const status = Number(error?.statusCode);
  if ([404, 410].includes(status)) return { expired: true, retry: false };
  if ((status >= 400 && status < 500 && ![408, 429].includes(status)) || attempts >= 8) return { retry: false };
  return { retry: true, nextAttempt: new Date(now + Math.min(3600000, 30000 * 2 ** Math.max(0, attempts - 1))) };
}
export {
  REMINDER_GRACE_MS,
  REMINDER_LATE_MS,
  asUtcDate,
  reminderMinutes,
  reminderKey,
  reminderIsCurrent,
  reminderText,
  hash,
  normalizeSubscription,
  normalizeKeys,
  retryDisposition,
};
