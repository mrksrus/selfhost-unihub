// The calendars of a Microsoft 365 mailbox over Microsoft Graph, the second
// two-way source beside CalDAV. Events are listed by id and change key; a
// fetched event is stored as iCalendar text the CalDAV pipeline reads as it
// is: a series is its master with every date Microsoft lists in the sync
// window (RDATE) and each changed date as an entry of its own
// (RECURRENCE-ID: the date's original start). A meeting carries ORGANIZER and
// ATTENDEE lines, which keep every write away from it (calendar-sync.ts). Writes go
// field by field and are read back.
import type { MicrosoftFailure } from './microsoft-oauth';
import * as oauth from './microsoft-oauth';
import { allDayRange, expandCalendarObject, utcToZonedFields } from './calendar-ical';
import { refusalError, type Message } from '../http/errors';
import { msg } from '../i18n';

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;
interface GraphLogin { graph?: Parameters<typeof oauth.accessToken>[0]; signal?: AbortSignal }
interface GraphTime { dateTime?: string; timeZone?: string }
interface GraphEvent {
  id: string; changeKey?: string; type?: string; subject?: string | null; body?: { content?: string | null } | null;
  location?: { displayName?: string | null } | null; start?: GraphTime; end?: GraphTime; isAllDay?: boolean;
  isReminderOn?: boolean; reminderMinutesBeforeStart?: number; attendees?: unknown[] | null; isOrganizer?: boolean;
  organizer?: { emailAddress?: { address?: string | null } } | null; onlineMeeting?: { joinUrl?: string | null } | null;
  isCancelled?: boolean; iCalUId?: string; originalStart?: string; singleValueExtendedProperties?: { id: string; value: string }[];
}
interface Fields { title?: unknown; description?: unknown; location?: unknown; startMs?: number; endMs?: number; allDay?: boolean; reminders?: unknown }
// The sync window, and the account's time zone that all-day dates are read in.
interface Window { startMs: number; endMs: number; timeZone: string }
const ICAL: typeof import('ical.js').default = require('ical.js');

// UniHub's UID of an event it created, kept by Microsoft beside its own iCalUId.
const UID_PROPERTY = 'String {9f3a1c52-6d2e-4b8a-a7c1-3e5d0b4f8a21} Name UniHubUid';
const PREFER = 'IdType="ImmutableId", outlook.timezone="UTC", outlook.body-content-type="text"';
const EVENT_FIELDS = 'id,changeKey,type,subject,body,location,start,end,isAllDay,isReminderOn,reminderMinutesBeforeStart,'
  + 'attendees,isOrganizer,organizer,onlineMeeting,isCancelled,iCalUId,originalStart';
const WITH_UID = `$expand=singleValueExtendedProperties($filter=id eq '${UID_PROPERTY}')`;
const RETRIES = 3;
// Microsoft allows four requests at a time per mailbox.
const PARALLEL = 2;
const DAY_MS = 86400000;

const graphError = (message: Message, status: number, code?: string) => refusalError(message, { status, ...(code ? { code } : {}) });
const conflict = () => graphError('The event was changed in Outlook in the meantime. It has been refreshed; please review it and try again.', 409, 'CALDAV_CONFLICT');
const enc = encodeURIComponent;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

async function bearer(login: GraphLogin) {
  try { return await oauth.accessToken(login.graph!, 'graph'); } catch (error) {
    const kind = (error as MicrosoftFailure).kind || 'refused';
    // A gone grant has paused the mail account (microsoft-oauth.ts): the calendar waits for it like for a disconnect.
    throw graphError((error as Error).message, kind === 'unreachable' ? 502 : 409, kind === 'grant' ? 'MAIL_ACCOUNT_DISCONNECTED' : `MICROSOFT_${kind.toUpperCase()}`);
  }
}

/** One request to Graph, waiting out throttling; 404 answers null when allowed, 412 is a conflict. */
async function request<T>(login: GraphLogin, method: string, path: string, { body, ifMatch, allow404 = false }: { body?: unknown; ifMatch?: string | null; allow404?: boolean } = {}): Promise<T | null> {
  const url = path.startsWith('/') ? `${oauth.ENDPOINTS.graph}/v1.0${path}` : path;
  // A next-page address comes from the answer: the token goes to Graph only.
  if (!url.startsWith(`${oauth.ENDPOINTS.graph}/`)) throw graphError('Microsoft sent an unexpected address.', 502);
  for (let attempt = 0; ; attempt += 1) {
    login.signal?.throwIfAborted();
    const headers: Record<string, string> = { authorization: `Bearer ${await bearer(login)}`, prefer: PREFER, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (ifMatch) headers['if-match'] = `W/"${ifMatch}"`;
    let response: Response;
    try {
      response = await oauth.microsoftFetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: login.signal });
    } catch {
      login.signal?.throwIfAborted();
      // Sent or not, nobody knows: a create looks for its UID before it is tried again.
      throw Object.assign(new Error('Microsoft could not be reached.'), { lost: true });
    }
    if ((response.status === 429 || (response.status === 503 && (method !== 'POST' || !!(body as { transactionId?: string })?.transactionId))) && attempt < RETRIES) {
      const seconds = Math.min(60, Number(response.headers.get('retry-after')) || 2 ** attempt);
      await new Promise(resolve => setTimeout(resolve, seconds * 1000));
      continue;
    }
    if (response.status === 404 && allow404) return null;
    if (response.status === 412) throw conflict();
    if (!response.ok) throw graphError(msg`Microsoft answered ${response.status}.`, response.status);
    return response.status === 204 || response.status === 202 ? {} as T : await response.json() as T;
  }
}

/** Every item of a paged list; a page that cannot be read fails the whole list. */
async function pages<T>(login: GraphLogin, path: string) {
  const items: T[] = [];
  for (let next: string | undefined = path; next;) {
    const page: { value?: T[]; '@odata.nextLink'?: string } | null = await request(login, 'GET', next);
    if (!Array.isArray(page?.value)) throw graphError('Microsoft sent a list UniHub cannot read.', 502);
    items.push(...page.value);
    next = page['@odata.nextLink'];
  }
  return items;
}

// ── Reading ───────────────────────────────────────────────────────

/** The calendars the person reaches, shared ones included, as the sync's calendar list takes them. */
async function listCalendars(login: GraphLogin, mailbox: string | null) {
  const calendars = await pages<{ id: string; name?: string; canEdit?: boolean; hexColor?: string; owner?: { name?: string; address?: string } }>(
    login, '/me/calendars?$select=id,name,canEdit,hexColor,owner');
  return calendars.map(calendar => {
    const name = String(calendar.name || 'Calendar');
    const owner = calendar.owner?.address && calendar.owner.address.toLowerCase() !== String(mailbox || '').toLowerCase() ? calendar.owner.name || calendar.owner.address : null;
    return { href: calendar.id, url: calendar.id, ctag: null, readOnly: calendar.canEdit === false,
      color: /^#[0-9a-f]{6}$/i.test(calendar.hexColor || '') ? calendar.hexColor! : null, displayName: (owner ? `${name} (${owner})` : name).slice(0, 255) };
  });
}

// Outlook's nine calendar colours: what UniHub offers, by the name Microsoft
// takes. The colour shown is the one Microsoft answers.
const OUTLOOK_COLORS: Readonly<Record<string, string>> = {
  '#5194f0': 'lightBlue', '#5ec75a': 'lightGreen', '#ffb055': 'lightOrange', '#b4b4b4': 'lightGray', '#ffe16e': 'lightYellow',
  '#5ed3c4': 'lightTeal', '#ff8dc7': 'lightPink', '#c29a7b': 'lightBrown', '#ff5a5c': 'lightRed',
};
const refused = (error: unknown) => (error as { status?: number }).status === 403;
const hexOf = (answer: { hexColor?: string } | null, fallback: string) => /^#[0-9a-f]{6}$/i.test(answer?.hexColor || '') ? answer!.hexColor!.toLowerCase() : fallback;

/** A new calendar of the mailbox, in one of the nine colours when one is given; answers its id. */
async function createCalendar(login: GraphLogin, name: string, color?: string | null) {
  try {
    const created = await request<{ id?: string }>(login, 'POST', '/me/calendars', { body: { name, ...(color && OUTLOOK_COLORS[color] ? { color: OUTLOOK_COLORS[color] } : {}) } });
    if (!created?.id) throw graphError('Microsoft did not answer the new calendar.', 502);
    return created.id;
  } catch (error) {
    if (refused(error)) throw graphError('Microsoft does not let UniHub create a calendar in this mailbox.', 403, 'CALENDAR_CREATE_REFUSED');
    throw error;
  }
}

/** Sets one of the nine colours; answers the colour Microsoft shows, null when it refuses (a calendar shared with the person). */
async function setCalendarColor(login: GraphLogin, calendarId: string, color: string) {
  try {
    return hexOf(await request<{ hexColor?: string }>(login, 'PATCH', `/me/calendars/${enc(calendarId)}`, { body: { color: OUTLOOK_COLORS[color] } }), color);
  } catch (error) {
    if (refused(error)) return null;
    throw error;
  }
}

async function calendarGone(login: GraphLogin, calendarId: string) {
  return await request(login, 'GET', `/me/calendars/${enc(calendarId)}?$select=id`, { allow404: true }) === null;
}

/** Ids and change keys of a calendar's single events and series masters. */
async function listEvents(login: GraphLogin, calendarId: string) {
  return pages<{ id: string; changeKey?: string; type?: string }>(login, `/me/calendars/${enc(calendarId)}/events?$select=id,changeKey,type&$top=1000`);
}

/**
 * One event as stored text, a series with its dates in the window; null when
 * Microsoft answers 404. An event UniHub cannot read gets text the sync
 * counts as unreadable, so its last copy stays.
 */
async function fetchObject(login: GraphLogin, calendarId: string, id: string, window: Window) {
  const path = `/me/calendars/${enc(calendarId)}/events/${enc(id)}`;
  const event = await request<GraphEvent>(login, 'GET', `${path}?$select=${EVENT_FIELDS}&${WITH_UID}`, { allow404: true });
  if (!event) return null;
  const instances = event.type === 'seriesMaster'
    ? await pages<GraphEvent>(login, `${path}/instances?startDateTime=${iso(window.startMs)}&endDateTime=${iso(window.endMs)}&$select=${EVENT_FIELDS}&$top=1000`)
    : null;
  let ics = '';
  try { ics = eventIcs(event, instances, window.timeZone); } catch { /* unreadable */ }
  return { href: id, etag: event.changeKey ?? null, ics };
}

/** Several events, two at a time; those Microsoft answers 404 for are left out. */
async function fetchObjects(login: GraphLogin, calendarId: string, ids: string[], window: Window) {
  const found = [];
  for (let index = 0; index < ids.length; index += PARALLEL) {
    found.push(...await Promise.all(ids.slice(index, index + PARALLEL).map(id => fetchObject(login, calendarId, id, window))));
  }
  return found.filter(object => object !== null);
}

async function findByUid(login: GraphLogin, calendarId: string, uid: string) {
  const filter = `singleValueExtendedProperties/Any(ep: ep/id eq '${UID_PROPERTY}' and ep/value eq '${uid.replace(/'/g, "''")}')`;
  const [found] = await pages<{ id: string }>(login, `/me/calendars/${enc(calendarId)}/events?$filter=${enc(filter)}&$select=id`);
  return found?.id ?? null;
}

// ── Event to iCalendar text ───────────────────────────────────────

function msOf(time: GraphTime | undefined) {
  if (!time?.dateTime || !/^(UTC|Etc\/UTC)?$/i.test(time.timeZone ?? '')) throw new Error('Not a UTC time');
  const ms = Date.parse(`${time.dateTime.replace(/Z$/i, '').replace(/\.\d+$/, '')}Z`);
  if (!Number.isFinite(ms)) throw new Error('Not a time');
  return ms;
}

// An all-day date is UTC midnight as UniHub writes it, or else the nearest
// midnight in the account's zone: Microsoft gives the day's start in its zone as UTC.
function icalTime(ms: number, allDay: boolean, timeZone: string): Time {
  if (!allDay) return ICAL.Time.fromJSDate(new Date(ms), true);
  const day = ms % DAY_MS === 0 ? utcToZonedFields(ms, 'UTC') : utcToZonedFields(ms + DAY_MS / 2, timeZone);
  return ICAL.Time.fromData({ year: day.year, month: day.month, day: day.day, isDate: true });
}

/** A date of a series by its original start: its recurrence key in UniHub. */
function occurrenceTime(instance: GraphEvent, allDay: boolean, timeZone: string) {
  const original = instance.type === 'exception' && instance.originalStart ? Date.parse(instance.originalStart.replace(/\.\d+/, '')) : NaN;
  return icalTime(Number.isFinite(original) ? original : msOf(instance.start), allDay, timeZone);
}

const isMeeting = (event: GraphEvent) => !!event.attendees?.length || event.isOrganizer === false;

function vevent(event: GraphEvent, uid: string, meeting: boolean, timeZone: string): Component {
  const allDay = !!event.isAllDay;
  const component = new ICAL.Component('vevent');
  component.addPropertyWithValue('uid', uid);
  component.addPropertyWithValue('dtstart', icalTime(msOf(event.start), allDay, timeZone));
  component.addPropertyWithValue('dtend', icalTime(msOf(event.end), allDay, timeZone));
  if (event.subject) component.addPropertyWithValue('summary', event.subject);
  let notes = String(event.body?.content ?? '').trim();
  const join = event.onlineMeeting?.joinUrl;
  // A meeting is never written back, so its join address can be added to the notes it shows.
  if (meeting && typeof join === 'string' && /^https?:\/\//i.test(join) && !notes.includes(join)) notes = notes ? `${notes}\n${join}` : join;
  if (notes) component.addPropertyWithValue('description', notes);
  if (event.location?.displayName) component.addPropertyWithValue('location', event.location.displayName);
  if (event.isCancelled) component.addPropertyWithValue('status', 'CANCELLED');
  if (meeting) {
    const organizer = `mailto:${String(event.organizer?.emailAddress?.address || '').replace(/[^\w.@+-]/g, '') || 'organizer@invalid'}`;
    component.addPropertyWithValue('organizer', organizer);
    component.addPropertyWithValue('attendee', organizer);
  }
  const minutes = Number(event.reminderMinutesBeforeStart);
  if (event.isReminderOn && Number.isSafeInteger(minutes) && minutes >= 0) {
    const alarm = new ICAL.Component('valarm');
    alarm.addPropertyWithValue('action', 'DISPLAY');
    alarm.addPropertyWithValue('description', 'Reminder');
    alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-minutes * 60));
    component.addSubcomponent(alarm);
  }
  return component;
}

function eventIcs(event: GraphEvent, instances: GraphEvent[] | null, timeZone = 'UTC') {
  const root = new ICAL.Component('vcalendar');
  root.addPropertyWithValue('version', '2.0');
  root.addPropertyWithValue('prodid', '-//UniHub//Microsoft 365//EN');
  const uid = event.singleValueExtendedProperties?.find(property => property.id.toLowerCase() === UID_PROPERTY.toLowerCase())?.value || event.iCalUId || event.id;
  const meeting = isMeeting(event);
  const master = vevent(event, uid, meeting, timeZone);
  root.addSubcomponent(master);
  if (instances) {
    const allDay = !!event.isAllDay;
    const dates = instances.filter(instance => !instance.isCancelled).map(instance => ({ instance, time: occurrenceTime(instance, allDay, timeZone) }));
    for (const { time } of dates) master.addPropertyWithValue('rdate', time);
    // The series' first date counts as one unless it is listed: a cancelled or past one is not.
    const first = icalTime(msOf(event.start), allDay, timeZone);
    if (!dates.some(({ time }) => time.compare(first) === 0)) master.addPropertyWithValue('exdate', first);
    for (const { instance, time } of dates) {
      if (instance.type !== 'exception') continue;
      const exception = vevent(instance, uid, meeting || isMeeting(instance), timeZone);
      exception.addPropertyWithValue('recurrence-id', time);
      root.addSubcomponent(exception);
    }
  }
  return root.toString();
}

// ── Writing ───────────────────────────────────────────────────────

/** UniHub's fields as Graph takes them; times in UTC, an all-day event from midnight to midnight, one reminder. */
function graphFields(fields: Fields, timeZone: string) {
  const body: Record<string, unknown> = {};
  if (fields.title !== undefined) body.subject = String(fields.title ?? '');
  if (fields.description !== undefined) body.body = { contentType: 'text', content: String(fields.description ?? '') };
  if (fields.location !== undefined) body.location = { displayName: String(fields.location ?? '') };
  if (fields.startMs !== undefined && fields.endMs !== undefined) {
    if (fields.allDay) {
      const range = allDayRange(fields.startMs, fields.endMs, timeZone);
      Object.assign(body, { isAllDay: true, start: { dateTime: `${range.start.toString()}T00:00:00`, timeZone: 'UTC' }, end: { dateTime: `${range.end.toString()}T00:00:00`, timeZone: 'UTC' } });
    } else {
      Object.assign(body, { isAllDay: false, start: { dateTime: iso(fields.startMs).slice(0, -1), timeZone: 'UTC' }, end: { dateTime: iso(fields.endMs).slice(0, -1), timeZone: 'UTC' } });
    }
  }
  if (fields.reminders !== undefined) {
    const first = (Array.isArray(fields.reminders) ? fields.reminders : []).map(Number).find(value => Number.isSafeInteger(value) && value >= 0);
    Object.assign(body, first === undefined ? { isReminderOn: false } : { isReminderOn: true, reminderMinutesBeforeStart: first });
  }
  return body;
}

/** The fields of a single event's text (a moved or restored copy). */
function fieldsOfIcs(ics: string, timeZone: string): Fields {
  const [occurrence] = expandCalendarObject(ics, { windowStartMs: 0, windowEndMs: Number.MAX_SAFE_INTEGER, userTimeZone: timeZone }).occurrences;
  if (!occurrence) throw graphError('This entry has no date to create in Outlook.', 400);
  const { title, description, location, startMs, endMs, allDay, reminders } = occurrence;
  return { title, description, location, startMs, endMs, allDay, reminders };
}

/**
 * Creates an event with UniHub's UID; a retry with the same transactionId is
 * taken as the first one by Microsoft, and a lost answer is found by the UID.
 * A create again under the same UID (a restore, a move back) brings its own
 * transactionId, so Microsoft never answers with the deleted first copy.
 */
async function createEvent(login: GraphLogin, calendarId: string, uid: string, fields: Fields, timeZone: string, window: Window, transactionId: string) {
  let id: string | null;
  try {
    id = (await request<{ id: string }>(login, 'POST', `/me/calendars/${enc(calendarId)}/events`, {
      body: { ...graphFields(fields, timeZone), transactionId, singleValueExtendedProperties: [{ id: UID_PROPERTY, value: uid }] } }))!.id;
  } catch (error) {
    if (!(error as { lost?: boolean }).lost || !(id = await findByUid(login, calendarId, uid))) throw error;
  }
  const created = await fetchObject(login, calendarId, id, window);
  if (!created) throw Object.assign(new Error('Microsoft did not keep the new event.'), { lost: true });
  return created;
}

/** Before a write: Microsoft's change key must still be the stored one. */
async function assertUnchanged(login: GraphLogin, path: string, changeKey: string | null) {
  const current = await request<{ changeKey?: string }>(login, 'GET', `${path}?$select=changeKey`, { allow404: true });
  if (!current || !changeKey || current.changeKey !== changeKey) throw conflict();
}

/** The id of a series' date, found by its recurrence key among the dates around where it is now. */
async function instanceId(login: GraphLogin, path: string, recurrenceId: string, aroundMs: number, timeZone: string) {
  const instances = await pages<GraphEvent>(login, `${path}/instances?startDateTime=${iso(aroundMs - 2 * DAY_MS)}&endDateTime=${iso(aroundMs + 2 * DAY_MS)}&$select=id,type,start,originalStart`);
  const allDay = /^\d{8}$/.test(recurrenceId);
  const found = instances.find(instance => { try { return occurrenceTime(instance, allDay, timeZone).toICALString() === recurrenceId; } catch { return false; } });
  if (!found) throw conflict();
  return found.id;
}

/**
 * Changes an event, or one date of a series (`occurrence`: its recurrence key
 * and where it is now), and reads the event back. Fields as they changed.
 */
async function updateEvent(login: GraphLogin, calendarId: string, object: { href: string; etag: string | null }, fields: Fields, { timeZone, window, occurrence }: { timeZone: string; window: Window; occurrence?: { recurrenceId: string; startMs: number } }) {
  const path = `/me/calendars/${enc(calendarId)}/events/${enc(object.href)}`;
  await assertUnchanged(login, path, object.etag);
  if (occurrence) await request(login, 'PATCH', `/me/calendars/${enc(calendarId)}/events/${enc(await instanceId(login, path, occurrence.recurrenceId, occurrence.startMs, timeZone))}`, { body: graphFields(fields, timeZone) });
  else await request(login, 'PATCH', path, { body: graphFields(fields, timeZone), ifMatch: object.etag });
  const read = await fetchObject(login, calendarId, object.href, window);
  if (!read) throw conflict();
  return read;
}

/** Deletes an event (404 counts as deleted), or one date of a series, read back. */
async function deleteEvent(login: GraphLogin, calendarId: string, object: { href: string; etag: string | null }, { window, occurrence }: { window?: Window; occurrence?: { recurrenceId: string; startMs: number } } = {}) {
  const path = `/me/calendars/${enc(calendarId)}/events/${enc(object.href)}`;
  if (!occurrence) {
    const current = await request<{ changeKey?: string }>(login, 'GET', `${path}?$select=changeKey`, { allow404: true });
    if (!current) return null;
    if (!object.etag || current.changeKey !== object.etag) throw conflict();
    await request(login, 'DELETE', path, { ifMatch: object.etag, allow404: true });
    return null;
  }
  await assertUnchanged(login, path, object.etag);
  await request(login, 'DELETE', `/me/calendars/${enc(calendarId)}/events/${enc(await instanceId(login, path, occurrence.recurrenceId, occurrence.startMs, window!.timeZone))}`, { allow404: true });
  const read = await fetchObject(login, calendarId, object.href, window!);
  if (!read) throw conflict();
  return read;
}

export { request as graphRequest, OUTLOOK_COLORS, bearer, listCalendars, calendarGone, createCalendar, setCalendarColor, listEvents, fetchObject, fetchObjects, findByUid, eventIcs, graphFields, fieldsOfIcs, createEvent, updateEvent, deleteEvent };
export type { GraphLogin, GraphEvent };
