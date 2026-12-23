// The calendars of a mailbox on a company's own Exchange server, over
// Exchange Web Services at the address the person entered (login.ews, the
// calendar row's base_url), with the mail account's name and password
// (security/ews-transport.ts). Requests are fixed SOAP texts; answers are read
// by tag. Exchange's own error texts can carry names: only its codes are kept.
// Events are stored as the Microsoft 365 adapter stores them (calendar-graph.ts):
// Exchange's item becomes Graph's event shape, and its mapping writes the text.
// Every write tells nobody (SendToNone), whatever it is sent for.
import type { EwsLogin } from '../security/ews-transport';
import { setTimeout as wait } from 'node:timers/promises';
import { ewsError, ewsRequest } from '../security/ews-transport';
import { decodeXml, getFirstTag, getTagContent, openingTag, tagBlocks, tagPattern } from './caldav';
import * as graph from './calendar-graph';
import { allDayRange, utcToZonedFields } from './calendar-ical';
import { windowsZone } from './windows-zones';
import { msg } from '../i18n';

interface Login extends EwsLogin { ews?: string | null }
/** A colleague's calendar the person added by address, and the folder id Exchange gave it. */
interface Colleague { address: string; id: string }
// The sync window, and the zone all-day dates are read and written in.
interface Window { startMs: number; endMs: number; timeZone: string }
type Fields = Parameters<typeof graph.graphFields>[0];

const RETRIES = 3;
const GONE = ['ErrorFolderNotFound', 'ErrorItemNotFound'];
const PASSWORD_EXPIRED = ['ErrorPasswordExpired', 'ErrorPasswordChangeRequired'];
const FOLDER_SHAPE = '<m:FolderShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="folder:DisplayName"/>'
  + '<t:FieldURI FieldURI="folder:EffectiveRights"/></t:AdditionalProperties></m:FolderShape>';

const PAGE = 500;
const BATCH = 50;
const DAY_MS = 86400000;
// Exchange refuses a calendar view over more than two years.
const SLICE_MS = 92 * DAY_MS;
// A batch Exchange stopped, or an item it was too busy for: the read fails, and nothing is taken as gone.
const STOPPED = ['ErrorBatchProcessingStopped', 'ErrorServerBusy'];
const CONFLICTS = ['ErrorIrresolvableConflict', 'ErrorStaleObject', 'ErrorItemNotFound'];
const TYPES: Record<string, string> = { RecurringMaster: 'seriesMaster', Exception: 'exception', Occurrence: 'occurrence' };
// UniHub's UID of an event it created: the property calendar-graph.ts uses at Microsoft.
const UID_FIELD = '<t:ExtendedFieldURI PropertySetId="9f3a1c52-6d2e-4b8a-a7c1-3e5d0b4f8a21" PropertyName="UniHubUid" PropertyType="String"/>';
const shape = (fields: string[], more = '') => `<m:ItemShape><t:BaseShape>IdOnly</t:BaseShape>${more ? '<t:BodyType>Text</t:BodyType>' : ''}`
  + `<t:AdditionalProperties>${fields.map(field => `<t:FieldURI FieldURI="${field}"/>`).join('')}${more}</t:AdditionalProperties></m:ItemShape>`;
const EVENT_SHAPE = shape(['item:Subject', 'item:Body', 'item:ReminderIsSet', 'item:ReminderMinutesBeforeStart', 'calendar:Start', 'calendar:End',
  'calendar:OriginalStart', 'calendar:IsAllDayEvent', 'calendar:Location', 'calendar:IsMeeting', 'calendar:IsCancelled', 'calendar:CalendarItemType',
  'calendar:UID', 'calendar:Organizer', 'calendar:JoinOnlineMeetingUrl'], UID_FIELD);
// What places a date in its series; changed dates are read in full.
const DATE_SHAPE = shape(['calendar:Start', 'calendar:OriginalStart', 'calendar:IsCancelled', 'calendar:CalendarItemType', 'calendar:UID']);

const xmlText = (value: string) => value.replace(/[<>&"']/g, char => `&#${char.charCodeAt(0)};`);
const iso = (ms: number) => new Date(ms).toISOString();
// timeZone: the zone Exchange reads times without one in (a write's all-day dates).
const envelope = (body: string, timeZone?: string) => '<?xml version="1.0" encoding="utf-8"?>'
  + '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"'
  + ' xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">'
  + '<soap:Header><t:RequestServerVersion Version="Exchange2013"/>'
  + `${timeZone ? `<t:TimeZoneContext><t:TimeZoneDefinition Id="${xmlText(windowsZone(timeZone))}"/></t:TimeZoneContext>` : ''}</soap:Header>`
  + `<soap:Body>${body}</soap:Body></soap:Envelope>`;
const conflict = () => ewsError('The event was changed in Outlook in the meantime. It has been refreshed; please review it and try again.', 409, 'CALDAV_CONFLICT');

function refusal(code: string | null | undefined) {
  if (PASSWORD_EXPIRED.includes(code!)) {
    return ewsError('Your Exchange password has expired. Change it in Outlook on the web, then enter it in the mail account.', 401, 'EWS_PASSWORD_EXPIRED');
  }
  if (code === 'ErrorServerBusy') return ewsError('Exchange is busy. UniHub tries again later.', 503, 'EWS_BUSY');
  return ewsError(code && /^\w+$/.test(code) ? msg`Exchange answered ${code}.` : 'Exchange answered with an error.', 502, 'EWS_ERROR');
}

function writeRefusal(code: string | null | undefined) {
  if (CONFLICTS.includes(code!)) return conflict();
  // A share that lets the person change only their own entries.
  if (code === 'ErrorAccessDenied') return ewsError('Exchange does not let you change this entry.', 403, 'EWS_ACCESS_DENIED');
  return refusal(code);
}

/** One request's answer, waiting out Exchange's back-off at most a minute, three times. */
async function call(login: Login, body: string, timeZone?: string) {
  if (!login.ews) throw ewsError('This calendar has no Exchange address.', 409, 'EWS_NO_ADDRESS');
  for (let attempt = 0; ; attempt += 1) {
    login.signal?.throwIfAborted();
    let answer;
    try { answer = await ewsRequest(login.ews, login, envelope(body, timeZone)); } catch (error) {
      login.signal?.throwIfAborted();
      // No answer: whether it was carried out is unknown, so a create looks for its UID first.
      if (!(error as { status?: number }).status) Object.assign(error as object, { lost: true });
      throw error;
    }
    const { status, text } = answer;
    const code = getFirstTag(text, 'ResponseCode');
    if (status === 503 || code === 'ErrorServerBusy') {
      if (attempt >= RETRIES) throw ewsError('Exchange is busy. UniHub tries again later.', 503, 'EWS_BUSY');
      const backOff = Number([...tagBlocks(text, 'Value')].find(value => /\bName="BackOffMilliseconds"/.test(value.attributes))?.content) || 2 ** attempt * 1000;
      await wait(Math.min(60000, backOff), undefined, { signal: login.signal });
      continue;
    }
    if (PASSWORD_EXPIRED.includes(code!)) throw refusal(code);
    if (!new RegExp(`<${tagPattern('Envelope')}[\\s>]`).test(text)) throw ewsError('This address did not answer as Exchange.', 502, 'EWS_NOT_EXCHANGE');
    if (status !== 200) throw refusal(code);
    return messages(text);
  }
}

// Each operation's answer per item: success or warning, with Exchange's code.
function messages(text: string) {
  return [...tagBlocks(text, '\\w+ResponseMessage')]
    .map(block => ({ ok: /ResponseClass="(Success|Warning)"/.test(block.attributes), code: getFirstTag(block.content, 'ResponseCode'), xml: block.content }));
}

function folders(xml: string) {
  return [...tagBlocks(xml, 'CalendarFolder')].map(({ content: folder }) => {
    const id = decodeXml(/\bId="([^"]*)"/.exec(openingTag(folder, 'FolderId') ?? '')?.[1]);
    // Stored in a column of 500 characters: refused, never cut.
    if (!id || id.length > 500) throw ewsError('Exchange sent a calendar UniHub cannot store.', 502, 'EWS_ERROR');
    const right = (name: string) => getFirstTag(getTagContent(folder, 'EffectiveRights') || '', name) === 'true';
    return { id, name: getFirstTag(folder, 'DisplayName') || 'Calendar', read: right('Read'), write: right('CreateContents') };
  });
}

// The calendar folders below each distinguished folder, one answer per folder.
const findCalendars = (login: Login, parents: string[]) => call(login, `<m:FindFolder Traversal="Deep">${FOLDER_SHAPE}<m:Restriction><t:IsEqualTo>`
  + '<t:FieldURI FieldURI="folder:FolderClass"/><t:FieldURIOrConstant><t:Constant Value="IPF.Appointment"/></t:FieldURIOrConstant></t:IsEqualTo></m:Restriction>'
  + `<m:ParentFolderIds>${parents.map(id => `<t:DistinguishedFolderId Id="${id}"/>`).join('')}</m:ParentFolderIds></m:FindFolder>`);
const folderById = (ids: string[]) => `<m:GetFolder>${FOLDER_SHAPE}<m:FolderIds>${ids.map(id => `<t:FolderId Id="${xmlText(id)}"/>`).join('')}</m:FolderIds></m:GetFolder>`;

/**
 * The person's own calendars (those in Deleted Items left out) and the
 * colleagues' calendars added by address, as the sync's calendar list takes
 * them. A colleague's calendar that does not answer is left out here;
 * calendarGone decides whether it goes.
 */
async function listCalendars(login: Login, shared: readonly Colleague[] = []) {
  const [own, deleted, ...rest] = await findCalendars(login, ['msgfolderroot', 'deleteditems']);
  if (!own?.ok || !deleted?.ok || rest.length) throw refusal((!own?.ok ? own : deleted)?.code);
  const binned = new Set(folders(deleted.xml).map(folder => folder.id));
  const mine = folders(own.xml).filter(folder => !binned.has(folder.id));
  const theirs = shared.length ? await call(login, folderById(shared.map(colleague => colleague.id))) : [];
  return [
    ...mine,
    ...theirs.flatMap((message, index) => message.ok && shared[index]
      ? folders(message.xml).filter(folder => !mine.some(item => item.id === folder.id)).map(folder => ({ ...folder, name: `${folder.name} (${shared[index].address})`, colleague: true })) : []),
  ].map(folder => ({ href: folder.id, url: folder.id, ctag: null, color: null, readOnly: !folder.write, displayName: folder.name.slice(0, 255), colleague: 'colleague' in folder }));
}

/** A colleague's main calendar by their address, as their own server answers it; refused with the reason. */
async function findColleagueCalendar(login: Login, address: string): Promise<Colleague> {
  const [message] = await call(login, `<m:GetFolder>${FOLDER_SHAPE}<m:FolderIds><t:DistinguishedFolderId Id="calendar"><t:Mailbox>`
    + `<t:EmailAddress>${xmlText(address)}</t:EmailAddress></t:Mailbox></t:DistinguishedFolderId></m:FolderIds></m:GetFolder>`);
  const [folder] = message?.ok ? folders(message.xml) : [];
  if (folder?.read) return { address, id: folder.id };
  // One whole sentence per reason, so another language can order its words.
  const reason = folder ? msg`${address} shares only free and busy times.`
    : message?.code === 'ErrorNonExistentMailbox' ? msg`${address} has no mailbox on this Exchange server.`
      : message?.code === 'ErrorAccessDenied' || message?.code === 'ErrorItemNotFound' || message?.code === 'ErrorFolderNotFound' ? msg`${address} has not shared a calendar with you.` : null;
  if (!reason) throw refusal(message?.code);
  throw ewsError(reason, 409, 'EWS_SHARED_REFUSED');
}

/** A new calendar below the mailbox's Calendar folder; answers its id. */
async function createCalendar(login: Login, name: string) {
  const [message] = await call(login, '<m:CreateFolder><m:ParentFolderId><t:DistinguishedFolderId Id="calendar"/></m:ParentFolderId>'
    + `<m:Folders><t:CalendarFolder><t:DisplayName>${xmlText(name)}</t:DisplayName></t:CalendarFolder></m:Folders></m:CreateFolder>`);
  const id = message?.ok ? decodeXml(/\bId="([^"]*)"/.exec(openingTag(message.xml, 'FolderId') ?? '')?.[1]) : '';
  if (id && id.length <= 500) return id;
  if (message?.code === 'ErrorFolderExists') throw ewsError('Outlook has a calendar with this name already.', 409, 'CALENDAR_CREATE_REFUSED');
  if (message?.code === 'ErrorAccessDenied') throw ewsError('Exchange does not let UniHub create a calendar in this mailbox.', 403, 'CALENDAR_CREATE_REFUSED');
  throw message?.ok ? ewsError('Exchange sent a calendar UniHub cannot store.', 502, 'EWS_ERROR') : refusal(message?.code);
}

/** Gone when Exchange answers "not found" or the calendar lies in Deleted Items; any other answer keeps it. */
async function calendarGone(login: Login, calendarId: string) {
  const [message] = await call(login, folderById([calendarId]));
  if (!message?.ok) return !!message && GONE.includes(message.code!);
  // Deleted in Outlook: moved to Deleted Items, with its id.
  const [binned] = await findCalendars(login, ['deleteditems']);
  return !!binned?.ok && folders(binned.xml).some(folder => folder.id === calendarId);
}

// ── Events ────────────────────────────────────────────────────────

const itemsOf = (xml: string) => [...tagBlocks(xml, 'CalendarItem')].map(block => block.content);
const listedToEnd = (xml: string) => /\bIncludesLastItemInRange="true"/.test(openingTag(xml, 'RootFolder') ?? '');
const inFolder = (calendarId: string) => `<m:ParentFolderIds><t:FolderId Id="${xmlText(calendarId)}"/></m:ParentFolderIds>`;
const calendarView = (calendarId: string, from: number, to: number) => `<m:FindItem Traversal="Shallow">${DATE_SHAPE}`
  + `<m:CalendarView MaxEntriesReturned="${PAGE}" StartDate="${iso(from)}" EndDate="${iso(to)}"/>${inFolder(calendarId)}</m:FindItem>`;

function idOf(item: string) {
  const attributes = openingTag(item, 'ItemId') ?? '';
  const id = decodeXml(/\bId="([^"]*)"/.exec(attributes)?.[1]);
  return id ? { id, changeKey: decodeXml(/\bChangeKey="([^"]*)"/.exec(attributes)?.[1]) || null } : null;
}

const graphTime = (value: string | null) => {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? { dateTime: iso(ms), timeZone: 'UTC' } : undefined;
};

/** Exchange's item in the event shape of calendar-graph.ts, whose mapping makes it stored text. */
function eventOf(item: string, id: string): graph.GraphEvent {
  const text = (name: string) => getFirstTag(item, name);
  return {
    id, type: TYPES[text('CalendarItemType') ?? ''] ?? 'singleInstance', subject: text('Subject'), body: { content: text('Body') },
    location: { displayName: text('Location') }, start: graphTime(text('Start')), end: graphTime(text('End')),
    originalStart: graphTime(text('OriginalStart'))?.dateTime, isAllDay: text('IsAllDayEvent') === 'true',
    isReminderOn: text('ReminderIsSet') === 'true', reminderMinutesBeforeStart: Number(text('ReminderMinutesBeforeStart')),
    // A meeting's text gets an attendee: the mark that keeps every write away from it.
    attendees: text('IsMeeting') === 'true' ? [{}] : [], isCancelled: text('IsCancelled') === 'true',
    organizer: { emailAddress: { address: getFirstTag(getTagContent(item, 'Organizer') ?? '', 'EmailAddress') } },
    onlineMeeting: { joinUrl: text('JoinOnlineMeetingUrl') },
    iCalUId: getFirstTag(getTagContent(item, 'ExtendedProperty') ?? '', 'Value') || text('UID') || undefined,
  };
}

/** GetItem in batches of 50: each id with Exchange's answer for it, in the order asked. */
async function getItems(login: Login, ids: string[], itemShape: string) {
  const answers = [];
  for (let index = 0; index < ids.length; index += BATCH) {
    const batch = ids.slice(index, index + BATCH);
    const messages = await call(login, `<m:GetItem>${itemShape}<m:ItemIds>${batch.map(id => `<t:ItemId Id="${xmlText(id)}"/>`).join('')}</m:ItemIds></m:GetItem>`);
    if (messages.length !== batch.length) throw refusal(null);
    const stopped = messages.find(message => !message.ok && STOPPED.includes(message.code!));
    if (stopped) throw refusal(stopped.code);
    answers.push(...batch.map((id, position) => ({ id, ...messages[position], item: itemsOf(messages[position].xml)[0] as string | undefined })));
  }
  return answers;
}

/** Ids and change keys of a calendar's single events and series masters (no view lists no dates). */
async function listEvents(login: Login, calendarId: string) {
  const events: { id: string; changeKey: string | null; type: string }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const [message] = await call(login, `<m:FindItem Traversal="Shallow">${shape(['calendar:CalendarItemType'])}`
      + `<m:IndexedPageItemView MaxEntriesReturned="${PAGE}" Offset="${offset}" BasePoint="Beginning"/>${inFolder(calendarId)}</m:FindItem>`);
    if (!message?.ok) throw refusal(message?.code);
    const items = itemsOf(message.xml);
    for (const item of items) {
      const id = idOf(item);
      if (!id) throw refusal(null);
      events.push({ ...id, type: TYPES[getFirstTag(item, 'CalendarItemType') ?? ''] ?? 'singleInstance' });
    }
    if (listedToEnd(message.xml)) return events;
    // A page without its end mark is an incomplete listing: it fails, and removes nothing.
    if (!items.length) throw refusal(null);
  }
}

/**
 * The dates in the window of the series with these UIDs (Exchange's, which a
 * series shares with its dates), from its calendar view in slices; a slice
 * that fills is halved and asked again. Changed dates are read in full.
 */
async function seriesDates(login: Login, calendarId: string, uids: Set<string>, window: Window) {
  const dates = new Map<string, { uid: string; item: string }>();
  const slices: [number, number][] = [];
  for (let from = window.startMs; from < window.endMs; from += SLICE_MS) slices.push([from, Math.min(from + SLICE_MS, window.endMs)]);
  for (let slice = slices.shift(); slice; slice = slices.shift()) {
    const [from, to] = slice;
    const [message] = await call(login, calendarView(calendarId, from, to));
    const full = message?.code === 'ErrorExceededFindCountLimit' || (!!message?.ok && !listedToEnd(message.xml));
    if (full && to - from > 3600000) {
      const middle = Math.floor((from + to) / 2);
      slices.unshift([from, middle], [middle, to]);
      continue;
    }
    if (!message?.ok || full) throw refusal(full ? 'ErrorExceededFindCountLimit' : message?.code);
    for (const item of itemsOf(message.xml)) {
      const uid = getFirstTag(item, 'UID');
      if (!uid || !uids.has(uid) || !['Occurrence', 'Exception'].includes(getFirstTag(item, 'CalendarItemType')!)) continue;
      // A date across two slices counts once.
      dates.set(`${uid}\n${getFirstTag(item, 'OriginalStart') || getFirstTag(item, 'Start')}`, { uid, item });
    }
  }
  const changed = [...dates.values()].filter(({ item }) => getFirstTag(item, 'CalendarItemType') === 'Exception');
  const read = await getItems(login, changed.map(({ item }) => idOf(item)?.id ?? ''), EVENT_SHAPE);
  const unread = read.find(answer => !answer.ok || !answer.item);
  if (unread) throw refusal(unread.code);
  const full = new Map(changed.map(({ item }, index) => [item, read[index].item!]));
  const byUid = new Map<string, graph.GraphEvent[]>();
  for (const { uid, item } of dates.values()) byUid.set(uid, [...byUid.get(uid) ?? [], eventOf(full.get(item) ?? item, '')]);
  return byUid;
}

/**
 * Events as stored text, a series with its dates in the window. Those
 * Exchange answers "not found" for are named in `notFound`: the only answer
 * that removes an event. One it refuses otherwise is left out and kept.
 */
async function fetchObjects(login: Login, calendarId: string, ids: string[], window: Window) {
  const found = (await getItems(login, ids, EVENT_SHAPE)).filter(answer => answer.ok && answer.item || answer.code === 'ErrorItemNotFound');
  const isSeries = (item?: string) => getFirstTag(item ?? '', 'CalendarItemType') === 'RecurringMaster';
  const uids = new Set(found.filter(answer => isSeries(answer.item)).map(answer => getFirstTag(answer.item!, 'UID') ?? ''));
  const dates = uids.size ? await seriesDates(login, calendarId, uids, window) : null;
  const objects = found.filter(answer => answer.ok).map(({ id, item }) => {
    let ics = '';
    try {
      ics = graph.eventIcs(eventOf(item!, id), isSeries(item) ? dates!.get(getFirstTag(item!, 'UID') ?? '') ?? [] : null, window.timeZone);
    } catch { /* unreadable: the sync keeps its last copy */ }
    // Stored under the id it was asked by, never the one in the answer.
    return { href: id, etag: idOf(item!)?.changeKey ?? null, ics };
  });
  return Object.assign(objects, { notFound: found.filter(answer => !answer.ok).map(answer => answer.id) });
}

async function fetchObject(login: Login, calendarId: string, id: string, window: Window) {
  return (await fetchObjects(login, calendarId, [id], window))[0] ?? null;
}

async function findByUid(login: Login, calendarId: string, uid: string) {
  const [message] = await call(login, `<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape></m:ItemShape><m:Restriction><t:IsEqualTo>${UID_FIELD}`
    + `<t:FieldURIOrConstant><t:Constant Value="${xmlText(uid)}"/></t:FieldURIOrConstant></t:IsEqualTo></m:Restriction>${inFolder(calendarId)}</m:FindItem>`);
  if (!message?.ok) throw refusal(message?.code);
  return idOf(itemsOf(message.xml)[0] ?? '')?.id ?? null;
}

// ── Writing ───────────────────────────────────────────────────────

/** UniHub's fields as Exchange's, in its schema's order; all-day from midnight to midnight in the person's zone. */
function itemFields(fields: Fields, timeZone: string) {
  const out: [string, string][] = [];
  const set = (uri: string, value: unknown, attributes = '') => {
    const name = uri.split(':')[1];
    out.push([uri, `<t:${name}${attributes}>${xmlText(String(value ?? ''))}</t:${name}>`]);
  };
  if (fields.title !== undefined) set('item:Subject', fields.title);
  if (fields.description !== undefined) set('item:Body', fields.description, ' BodyType="Text"');
  if (fields.reminders !== undefined) {
    const first = (Array.isArray(fields.reminders) ? fields.reminders : []).map(Number).find(value => Number.isSafeInteger(value) && value >= 0);
    set('item:ReminderIsSet', first !== undefined);
    if (first !== undefined) set('item:ReminderMinutesBeforeStart', first);
  }
  if (fields.startMs !== undefined && fields.endMs !== undefined) {
    // Without a zone, Exchange reads a time in the request's: the person's (envelope).
    const range = fields.allDay ? allDayRange(fields.startMs, fields.endMs, timeZone) : null;
    set('calendar:Start', range ? `${range.start.toString()}T00:00:00` : iso(fields.startMs));
    set('calendar:End', range ? `${range.end.toString()}T00:00:00` : iso(fields.endMs));
    set('calendar:IsAllDayEvent', !!range);
  }
  if (fields.location !== undefined) set('calendar:Location', fields.location);
  return out;
}

/** The change key and UID of an event as Exchange has it now; null when it is gone. */
async function current(login: Login, id: string) {
  const [answer] = await getItems(login, [id], shape(['calendar:UID']));
  if (answer.code === 'ErrorItemNotFound') return null;
  if (!answer.ok || !answer.item) throw refusal(answer.code);
  return { changeKey: idOf(answer.item)?.changeKey ?? null, uid: getFirstTag(answer.item, 'UID') };
}

// A date's recurrence key in UniHub: the rule calendar-graph.ts reads dates by (icalTime).
function dateKey(value: string | null, allDay: boolean, timeZone: string) {
  const ms = Date.parse(value ?? '');
  if (!Number.isFinite(ms)) return null;
  if (!allDay) return iso(ms).replace(/\.\d{3}/, '').replace(/[-:]/g, '');
  const day = ms % DAY_MS === 0 ? utcToZonedFields(ms, 'UTC') : utcToZonedFields(ms + DAY_MS / 2, timeZone);
  return `${day.year}${String(day.month).padStart(2, '0')}${String(day.day).padStart(2, '0')}`;
}

/** A date of a series (its UID), found by its recurrence key among the dates around where it is now. */
async function dateOf(login: Login, calendarId: string, uid: string | null, { recurrenceId, startMs }: { recurrenceId: string; startMs: number }, timeZone: string) {
  const [message] = await call(login, calendarView(calendarId, startMs - 2 * DAY_MS, startMs + 2 * DAY_MS));
  if (!message?.ok) throw refusal(message?.code);
  const allDay = /^\d{8}$/.test(recurrenceId);
  const found = itemsOf(message.xml).find(item => getFirstTag(item, 'UID') === uid
    && dateKey(getFirstTag(item, 'OriginalStart') || getFirstTag(item, 'Start'), allDay, timeZone) === recurrenceId);
  const id = found ? idOf(found) : null;
  if (!id) throw conflict();
  return id;
}

/** The event read back after a write; gone meanwhile is a conflict. */
async function readBack(login: Login, calendarId: string, id: string, window: Window) {
  const read = await fetchObject(login, calendarId, id, window);
  if (!read) throw conflict();
  return read;
}

/**
 * Creates an event with UniHub's UID. EWS has no repeat-safe create: the UID is
 * looked for in this calendar first (a retry after a lost answer or a crash
 * finds the earlier copy), and again after a lost answer.
 */
async function createEvent(login: Login, calendarId: string, uid: string, fields: Fields, timeZone: string, window: Window, _transactionId?: string) {
  let id: string | null | undefined = await findByUid(login, calendarId, uid);
  if (!id) try {
    const parts = itemFields(fields, timeZone);
    const item = [...parts.filter(([uri]) => uri.startsWith('item:')), ['', `<t:ExtendedProperty>${UID_FIELD}<t:Value>${xmlText(uid)}</t:Value></t:ExtendedProperty>`],
      ...parts.filter(([uri]) => uri.startsWith('calendar:'))].map(([, element]) => element).join('');
    const [message] = await call(login, `<m:CreateItem SendMeetingInvitations="SendToNone"><m:SavedItemFolderId><t:FolderId Id="${xmlText(calendarId)}"/></m:SavedItemFolderId>`
      + `<m:Items><t:CalendarItem>${item}</t:CalendarItem></m:Items></m:CreateItem>`, timeZone);
    id = message?.ok ? idOf(message.xml)?.id : null;
    if (!id) throw writeRefusal(message?.code);
  } catch (error) {
    if (!(error as { lost?: boolean }).lost || !(id = await findByUid(login, calendarId, uid))) throw error;
  }
  const created = await fetchObject(login, calendarId, id, window);
  if (!created) throw Object.assign(new Error('Exchange did not keep the new event.'), { lost: true });
  return created;
}

/**
 * Changes an event, or one date of a series (`occurrence`: its recurrence key
 * and where it is now), and reads the event back. The update carries the
 * stored change key and never overwrites: changed in Outlook meanwhile, it is refused.
 */
async function updateEvent(login: Login, calendarId: string, object: { href: string; etag: string | null }, fields: Fields,
  { timeZone, window, occurrence }: { timeZone: string; window: Window; occurrence?: { recurrenceId: string; startMs: number } }) {
  let target = { id: object.href, changeKey: object.etag };
  if (occurrence) {
    const master = await current(login, object.href);
    if (!master || !object.etag || master.changeKey !== object.etag) throw conflict();
    target = await dateOf(login, calendarId, master.uid, occurrence, timeZone);
  }
  if (!target.changeKey) throw conflict();
  const updates = itemFields(fields, timeZone).map(([uri, element]) => `<t:SetItemField><t:FieldURI FieldURI="${uri}"/><t:CalendarItem>${element}</t:CalendarItem></t:SetItemField>`);
  const [message] = await call(login, '<m:UpdateItem ConflictResolution="NeverOverwrite" SendMeetingInvitationsOrCancellations="SendToNone"><m:ItemChanges><t:ItemChange>'
    + `<t:ItemId Id="${xmlText(target.id)}" ChangeKey="${xmlText(target.changeKey)}"/><t:Updates>${updates.join('')}</t:Updates></t:ItemChange></m:ItemChanges></m:UpdateItem>`, timeZone);
  if (!message?.ok) throw writeRefusal(message?.code);
  return readBack(login, calendarId, object.href, window);
}

/**
 * Deletes an event into Exchange's Deleted Items (not found counts as
 * deleted), or one date of a series, read back. DeleteItem checks no change
 * key: the current one is compared first.
 */
async function deleteEvent(login: Login, calendarId: string, object: { href: string; etag: string | null }, { window, occurrence }: { window?: Window; occurrence?: { recurrenceId: string; startMs: number } } = {}) {
  const master = await current(login, object.href);
  if (!master && !occurrence) return null;
  if (!master || !object.etag || master.changeKey !== object.etag) throw conflict();
  const id = occurrence ? (await dateOf(login, calendarId, master.uid, occurrence, window!.timeZone)).id : object.href;
  const [message] = await call(login, '<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToNone">'
    + `<m:ItemIds><t:ItemId Id="${xmlText(id)}"/></m:ItemIds></m:DeleteItem>`);
  if (!message?.ok && message?.code !== 'ErrorItemNotFound') throw writeRefusal(message?.code);
  return occurrence ? readBack(login, calendarId, object.href, window!) : null;
}

const { fieldsOfIcs } = graph;

export { listCalendars, findColleagueCalendar, calendarGone, createCalendar, listEvents, fetchObject, fetchObjects, findByUid, eventOf, itemFields, fieldsOfIcs, createEvent, updateEvent, deleteEvent };
export type { Login as EwsCalendarLogin, Colleague };
