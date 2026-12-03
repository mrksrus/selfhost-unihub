// What the move journal and the bin ask of a two-way server calendar, for
// CalDAV, Microsoft Graph (calendar-graph.ts) and Exchange (calendar-ews.ts):
// a CalDAV object has its address before it exists, a Graph or Exchange event
// gets its id when it is created and is found again by UniHub's UID.
import type { SyncAccount, SyncCalendar } from './calendar-sync';
import * as caldav from './caldav';
import * as graph from './calendar-graph';
import * as ews from './calendar-ews';

interface Target {
  account: SyncAccount;
  calendar: SyncCalendar;
  login: caldav.CalDavLogin & graph.GraphLogin & ews.EwsCalendarLogin;
  timeZone: string;
}
interface StoredObject { href: string; etag: string | null; ics: string }

const sync = () => require('./calendar-sync') as typeof import('./calendar-sync');
const isGraph = (target: Pick<Target, 'account'>) => sync().holdsDates(target.account.provider);
const adapter = (target: Pick<Target, 'account'>) => target.account.provider === 'ews' ? ews : graph;
const window = (target: Target) => sync().syncWindow(target.timeZone);

/** Where a new object with this UID goes: its CalDAV address, or the UID until Microsoft names the event. */
function newObjectHref(target: Pick<Target, 'account' | 'calendar'>, uid: string) {
  if (isGraph(target)) return uid;
  const collection = sync().calendarUrl(target.account, target.calendar);
  return caldav.canonicalHref(new URL(`${encodeURIComponent(uid)}.ics`, collection.endsWith('/') ? collection : `${collection}/`).toString());
}

/** The object at this address (CalDAV) or with this UID (Graph), or null. */
async function getObject(target: Target, { href, uid }: { href: string; uid: string }): Promise<StoredObject | null> {
  if (isGraph(target)) {
    const id = await adapter(target).findByUid(target.login, target.calendar.external_id!, uid);
    return id ? adapter(target).fetchObject(target.login, target.calendar.external_id!, id, window(target)) : null;
  }
  const found = await caldav.getCalendarObject({ url: sync().objectUrl(target.account, { href }), ...target.login });
  return found && { href, etag: found.etag, ics: found.ics };
}

/** Creates the object (Graph: one transactionId per journal); the answer is as stored: Graph's id and its own copy of the text. */
async function createObject(target: Target, { href, uid, ics, transactionId }: { href: string; uid: string; ics: string; transactionId: string }): Promise<StoredObject> {
  if (isGraph(target)) {
    return adapter(target).createEvent(target.login, target.calendar.external_id!, uid, graph.fieldsOfIcs(ics, target.timeZone), target.timeZone, window(target), transactionId);
  }
  const { etag } = await caldav.putCalendarObject({ url: sync().objectUrl(target.account, { href }), ics, etag: null, ...target.login });
  return { href, etag, ics };
}

/** Deletes the object if it is still this version (CALDAV_CONFLICT otherwise); gone counts as deleted. */
async function deleteObject(target: Target, { href, etag }: { href: string; etag: string | null }) {
  if (isGraph(target)) await adapter(target).deleteEvent(target.login, target.calendar.external_id!, { href, etag });
  else await caldav.deleteCalendarObject({ url: sync().objectUrl(target.account, { href }), etag, ...target.login });
}

export { newObjectHref, getObject, createObject, deleteObject };
