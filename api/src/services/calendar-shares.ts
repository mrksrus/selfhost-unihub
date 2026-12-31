import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { activityOn, recordActivity, recordShare } from './activity';
import type { SqlExecutor } from '../types';
import type { CalendarAccessFields, CalendarPermission, CalendarShare, CalendarView, CalendarShareCandidatesResponse, PersonRef, SharedCalendarSummary } from '../contracts/calendar-shares';
import type { CalendarEvent } from '../types/calendar';
import type { Principal } from '../contracts/organisation';
import type { DeviceCalendarLayout } from '../contracts/devices';

import crypto from 'node:crypto';
import { db } from '../state';
import { recordAuditAfter } from './audit';
import { badRequest, conflict, forbidden, notFound } from '../http/errors';
import { can as roleCan } from '../security/permissions';
import { withTransaction } from './transactions';
import { accessLevel, assertCan, assertReach, grantsOn, lockGrant, namedGrants, principalsOf, reachCandidates, setGrant, shareCounts, visible } from './access';
import { meetingSql, presentEvents, seriesKeySql } from './calendar';
import { otherCalendarLayouts } from './devices';
import { sourceEmailPresentSql } from './email-tasks';
import { groupExists, groupMemberIds, groupNames, membershipOf } from './groups';
import { log } from '../log';
import { publishCalendarChanged } from './realtime';
import { resolvePolicy } from './settings';
import { currentLanguage } from '../i18n/language';
import { calendarName } from './built-in-names';

// Shared, group and organisation calendars (F4): shares at five levels, a
// person's own view of a calendar they reach, and the calendars no person
// owns. Who may do what is the access service's answer, asked before a
// change and again inside its transaction after the calendar's row is
// locked. A calendar synced from a provider is never shared. The events stay
// in the calendar tables; a calendar no person owns has rows without user_id.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;
const LEVELS: readonly CalendarPermission[] = ['freebusy', 'titles', 'read', 'contribute', 'edit', 'manage'];

const calendar = (id: string) => ({ kind: 'calendar' as const, id });
const iso = (value: unknown) => value == null ? null : (value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`)).toISOString();

/** 404 for an id that is no calendar the person can see, 403 for less than `permission`; answers their level. */
async function assertCalendar(userId: string, calendarId: string, permission: CalendarPermission, executor: SqlExecutor = db): Promise<CalendarPermission> {
  if (!UUID.test(calendarId)) throw notFound('CALENDAR_NOT_FOUND', 'Calendar not found');
  return assertCan(userId, calendar(calendarId), permission, executor);
}

async function calendarRow(calendarId: string, executor: SqlExecutor) {
  const [[row]] = await executor.execute<RowDataPacket[]>(`SELECT c.user_id, c.group_id, (c.user_id IS NULL OR a.provider = 'local') AS shareable
    FROM calendar_calendars c LEFT JOIN calendar_accounts a ON a.id = c.account_id WHERE c.id = ?`, [calendarId]);
  return { userId: row.user_id == null ? null : String(row.user_id), groupId: row.group_id == null ? null : String(row.group_id), shareable: !!Number(row.shareable) };
}

// The manager's check for the share routes: a synced calendar is shared at its provider.
async function assertShareable(userId: string, calendarId: string, executor: SqlExecutor = db) {
  await assertCalendar(userId, calendarId, 'manage', executor);
  const row = await calendarRow(calendarId, executor);
  if (!row.shareable) throw badRequest('CALENDAR_NOT_SHAREABLE', 'A calendar synced from a provider is shared at that provider.');
  return row;
}

// --- Writes ----------------------------------------------------------------------

/**
 * The check every write to a calendar's events runs first in its
 * transaction: the calendar's row locked shared, the caller's level asked
 * again (an archived calendar is read-only for everyone) and, on another
 * person's calendar, that person's calendar restore, which their own writes
 * wait for at the request boundary. Answers the level and the user_id the
 * calendar's rows carry (null when no person owns it).
 */
async function calendarWrite(cx: SqlExecutor, userId: string, calendarId: string, permission: CalendarPermission) {
  await cx.execute('SELECT id FROM calendar_calendars WHERE id = ? LOCK IN SHARE MODE', [calendarId]);
  const level = await assertCalendar(userId, calendarId, permission, cx);
  const { userId: ownerId } = await calendarRow(calendarId, cx);
  return { level, ownerId };
}

const atLeast = (level: CalendarPermission, permission: CalendarPermission) => LEVELS.indexOf(level) >= LEVELS.indexOf(permission);

/** The caller's level on a calendar, or null when they cannot see it. */
const levelOn = (userId: string, calendarId: string, executor: SqlExecutor = db) => UUID.test(calendarId) ? accessLevel(userId, calendar(calendarId), executor) : Promise.resolve(null);

/**
 * The event a request names: the caller's own row, or one of a calendar
 * they reach (its rows carry the calendar owner's user_id, or none); null
 * when they reach none, so its existence is not told.
 */
async function eventTarget(userId: string, eventId: string, executor: SqlExecutor = db) {
  const [[row]] = await executor.execute<(RowDataPacket & CalendarEvent)[]>('SELECT * FROM calendar_events WHERE id = ?', [eventId]);
  if (!row) return null;
  if (row.user_id === userId) return { event: row as CalendarEvent, ownerId: userId as string | null, own: true };
  if (!row.calendar_id || !await accessLevel(userId, calendar(String(row.calendar_id)), executor)) return null;
  return { event: row as CalendarEvent, ownerId: row.user_id == null ? null : String(row.user_id), own: false };
}

/**
 * First in an event write's transaction: the guard on the calendar the
 * caller read the event in (no read before it, so the access check sees
 * what committed before the calendar's lock), then the event's row locked.
 * Null when the row is gone; refused when it moved to another calendar or
 * its calendar was handed over meanwhile, so no caller takes it for deleted.
 */
async function lockEventWrite(cx: SqlExecutor, userId: string, eventId: string, ownerId: string | null, permission: CalendarPermission, calendarId: string | null) {
  const level = calendarId ? (await calendarWrite(cx, userId, calendarId, permission)).level : 'manage';
  const [[row]] = await cx.execute<(RowDataPacket & CalendarEvent)[]>('SELECT * FROM calendar_events WHERE id = ? FOR UPDATE', [eventId]);
  const sameCalendar = (row?.calendar_id ?? null) === calendarId, sameOwner = (row?.user_id ?? null) === ownerId;
  // Both changed: it may be out of the caller's reach, so it is gone to them.
  if (!row || (!sameOwner && !sameCalendar)) return null;
  if (!sameOwner || !sameCalendar) throw conflict('CALENDAR_EVENT_CHANGED', 'This item moved to another calendar or changed in the meantime. It has been refreshed; please try again.');
  return { event: row as CalendarEvent, level };
}

/**
 * The write of the person an item is given to, below edit: the guard at
 * read, refused while the calendar is archived (its level reads read). The
 * caller then compares assignee_id on the row it locked.
 */
async function lockAssigneeWrite(cx: SqlExecutor, userId: string, eventId: string, ownerId: string | null, calendarId: string | null) {
  if (!calendarId) return null;
  const locked = await lockEventWrite(cx, userId, eventId, ownerId, 'read', calendarId);
  const [[row]] = await cx.execute<RowDataPacket[]>('SELECT archived_at FROM calendar_calendars WHERE id = ?', [calendarId]);
  if (row?.archived_at) throw forbidden('CALENDAR_FORBIDDEN', 'You cannot change this calendar.');
  return locked;
}

/** A person's own reminders on an event or on every date of a series (null: none of their own, the event's apply to its owner). */
async function setOwnReminders(cx: SqlExecutor, userId: string, target: string | { seriesId: string }, reminders: unknown) {
  const [eventId, seriesId] = typeof target === 'string' ? [target, null] : [null, target.seriesId];
  await cx.execute(`INSERT INTO calendar_reminders (id, user_id, event_id, series_id, reminders) VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE reminders = VALUES(reminders)`, [crypto.randomUUID(), userId, eventId, seriesId, JSON.stringify(Array.isArray(reminders) ? reminders : [])]);
  // Marks the event (or the series' dates) written, so the reminder scan reads them again.
  await cx.execute(`UPDATE calendar_events SET updated_at = CURRENT_TIMESTAMP WHERE ${eventId ? 'id' : 'series_id'} = ?`, [eventId ?? seriesId]);
}

/** Whether a reminder change of this person goes to their own row: they do not own the event, or already have one. */
async function remindersAreOwn(executor: SqlExecutor, userId: string, event: Pick<CalendarEvent, 'id' | 'user_id'>) {
  if (event.user_id !== userId) return true;
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT 1 FROM calendar_reminders WHERE user_id = ? AND event_id = ?', [userId, event.id]);
  return rows.length > 0;
}

/** Everyone who reaches a calendar: its owner, its grantees and its group's managers. */
async function peopleReaching(calendarId: string, executor: SqlExecutor = db): Promise<string[]> {
  const { peopleOf } = require('./address-books') as typeof import('./address-books');
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT user_id, group_id FROM calendar_calendars WHERE id = ?', [calendarId]);
  if (!row) return [];
  const people = await peopleOf((await grantsOn(calendar(calendarId), executor)).map(grant => grant.principal), executor);
  if (row.user_id) people.push(String(row.user_id));
  if (row.group_id) people.push(...await groupMemberIds(String(row.group_id), executor, 'manager'));
  return [...new Set(people)];
}

/**
 * After a write to a calendar's events committed: everyone who reaches it
 * refetches (whoever wrote too: their other devices), and those who asked to hear of others' changes are told, but
 * `notified`, who got a notice of their own about it.
 * Failures only lose the hint or the notice.
 */
async function afterEventWrite(userId: string, calendarId: string | null, change: { eventId: string; seriesKey?: string | null; action: CalendarChange; notified?: string | null }) {
  if (!calendarId) return;
  try {
    // Deleting is recorded by the bin; a shared calendar's entry is seen by its managers. A task is told from an event as the bin tells them.
    if (change.action !== 'deleted' && await activityOn()) {
      const [[target]] = await db.execute<RowDataPacket[]>('SELECT user_id, (SELECT is_todo_only OR todo_status IS NOT NULL FROM calendar_events WHERE id = ?) AS task FROM calendar_calendars WHERE id = ?', [change.eventId, calendarId]);
      await recordActivity({ module: 'calendar', action: change.action === 'created' ? 'created' : 'changed', itemType: Number(target?.task) ? 'task' : 'event', ownerId: target?.user_id ?? null,
        itemId: change.eventId, resource: { kind: 'calendar', id: calendarId },
        ...(change.action === 'ticked' || change.action === 'point' ? { details: { what: change.action === 'ticked' ? 'state' : 'point' } } : {}) });
    }
    for (const person of await peopleReaching(calendarId)) publishCalendarChanged(person, null, 'local');
    const { enqueueCalendarChange } = require('./notifications') as typeof import('./notifications');
    await enqueueCalendarChange({ actorId: userId, calendarId, ...change });
  } catch (error) {
    log.error('calendar', 'Calendar change hint failed', error);
  }
}
type CalendarChange = 'created' | 'changed' | 'ticked' | 'point' | 'deleted';

/** The calendars these people reach may have changed (a share, a membership, a calendar deleted or restored): they refetch. */
async function hintCalendarReach(calendarId: string, extra: readonly string[] = []) {
  const { publishCalendarShares } = require('./realtime') as typeof import('./realtime');
  publishCalendarShares([...await peopleReaching(calendarId).catch(() => []), ...extra]);
}

// --- Shares ----------------------------------------------------------------------

/** GET /api/calendar/calendars/:id/shares (manage). */
async function calendarShares(userId: string, calendarId: string, executor: SqlExecutor = db): Promise<CalendarShare[]> {
  await assertShareable(userId, calendarId, executor);
  return (await namedGrants(calendar(calendarId), executor)).map(share => ({ ...share,
    ...(share.principal.kind === 'user' && !share.permission.startsWith('only:') ? { additive: true } : {}),
    permission: share.permission.replace(/^only:/, '') as CalendarPermission }));
}

function shareInput(input: unknown): { principal: Principal; permission: CalendarPermission | null } {
  const body = (input && typeof input === 'object' ? input : {}) as { principal?: { kind?: unknown; id?: unknown }; permission?: unknown };
  const { kind, id } = body.principal && typeof body.principal === 'object' ? body.principal : { kind: undefined, id: undefined };
  const permission = body.permission === null ? null : LEVELS.includes(body.permission as CalendarPermission) ? body.permission as CalendarPermission : undefined;
  if (permission === undefined) throw badRequest('SHARE_INVALID', 'A share is freebusy, titles, read, contribute, edit, manage or null to remove it.');
  if (kind === 'everyone') return { principal: { kind }, permission };
  if ((kind === 'user' || kind === 'group') && typeof id === 'string' && UUID.test(id)) return { principal: { kind, id: id.toLowerCase() }, permission };
  throw badRequest('SHARE_INVALID', 'Expected { principal: { kind: user | group | everyone, id }, permission }.');
}

// Under calendar.reach 'organisation' a member shares with any active person; groups and Everyone are unchanged.
const reachesAnyone = async (userId: string, executor: SqlExecutor = db) => (await resolvePolicy(userId, 'calendar.reach', executor)).value === 'organisation';

/** One share given, changed or removed, first in the caller's transaction; giving or raising one is checked against the caller's reach. */
async function giveShare(cx: SqlExecutor, userId: string, calendarId: string, principal: Principal, permission: CalendarPermission | null) {
  await cx.execute('SELECT id FROM calendar_calendars WHERE id = ? FOR UPDATE', [calendarId]);
  const row = await assertShareable(userId, calendarId, cx);
  if (principal.kind === 'user' && principal.id === row.userId) throw badRequest('SHARE_IS_OWNER', 'The owner manages their calendar; that stays as it is.');
  const current = await lockGrant(cx, calendar(calendarId), principal);
  const previous = current?.replace(/^only:/, '') as CalendarPermission | undefined;
  // A new person grant replaces what their groups and Everyone give; one stored before that rule keeps adding to it.
  const personal = principal.kind === 'user' && (!current || current.startsWith('only:'));
  const next = permission && personal ? `only:${permission}` : permission;
  const raised = permission !== null && (!previous || LEVELS.indexOf(permission) > LEVELS.indexOf(previous));
  if (raised) await assertReach(cx, userId, principal, 'calendars.manage', await reachesAnyone(userId, cx));
  if (current !== next) {
    await setGrant(cx, calendar(calendarId), principal, next, userId);
    await recordShare(cx, calendar(calendarId), row.userId, principal, previous ?? null, permission);
  }
}

/** PUT /api/calendar/calendars/:id/shares (manage): gives, changes or removes one share. */
async function setCalendarShare(userId: string, calendarId: string, input: unknown): Promise<CalendarShare[]> {
  const { principal, permission } = shareInput(input);
  await assertShareable(userId, calendarId);
  const { peopleOf } = require('./address-books') as typeof import('./address-books');
  const before = await peopleReaching(calendarId);
  const shares = await withTransaction(async cx => {
    await giveShare(cx, userId, calendarId, principal, permission);
    return calendarShares(userId, calendarId, cx);
  });
  await hintCalendarReach(calendarId, [...before, ...await peopleOf([principal]).catch(() => [])]);
  return shares;
}

/** GET /api/calendar/calendars/:id/share-candidates?q= (manage): people and groups within the caller's reach, without the calendar's owner. */
async function calendarShareCandidates(userId: string, calendarId: string, query: string): Promise<CalendarShareCandidatesResponse> {
  const { userId: owner } = await assertShareable(userId, calendarId);
  return reachCandidates(userId, query, 'calendars.manage', { wide: await reachesAnyone(userId), except: owner ?? undefined });
}

// --- A person's view -------------------------------------------------------------

/**
 * The person's own view of each calendar: an owner's on/off is the calendar
 * row's, anyone else's their stored view or the default. The colour is the
 * person's own where they have one (an owner's of a server calendar whose
 * server keeps none or refused it), otherwise the calendar's.
 */
async function viewsOf(userId: string, calendars: readonly { id: string; user_id: string | null; is_visible: unknown; color: string | null }[], executor: SqlExecutor = db) {
  const ids = calendars.map(row => row.id);
  const [rows] = ids.length ? await executor.execute<RowDataPacket[]>(`SELECT calendar_id, is_visible, color, notify_changes FROM calendar_views
    WHERE user_id = ? AND calendar_id IN (${ids.map(() => '?').join(', ')})`, [userId, ...ids]) : [[]];
  const stored = new Map(rows.map(row => [String(row.calendar_id), row]));
  return new Map(calendars.map(row => {
    const view = stored.get(row.id);
    const own = row.user_id === userId;
    return [row.id, {
      is_visible: own ? !!Number(row.is_visible) : view ? !!Number(view.is_visible) : true,
      color: view?.color || row.color || '#2563eb',
      notify_changes: !!Number(view?.notify_changes ?? 0),
    } satisfies CalendarView];
  }));
}

/** The person's view of each of these calendars. */
async function viewsOfCalendars(userId: string, ids: readonly string[], executor: SqlExecutor = db) {
  const [rows] = ids.length ? await executor.execute<RowDataPacket[]>(`SELECT id, user_id, is_visible, color FROM calendar_calendars
    WHERE id IN (${ids.map(() => '?').join(', ')})`, [...ids]) : [[]];
  return viewsOf(userId, rows.map(row => ({ id: String(row.id), user_id: row.user_id ?? null, is_visible: row.is_visible, color: row.color })), executor);
}

/** PUT /api/calendar/calendars/:id/view (any level): the caller's on/off, colour and change notifications; an owner's on/off and colour stay the calendar's. */
async function setCalendarView(userId: string, calendarId: string, input: unknown): Promise<CalendarView> {
  const body = (input && typeof input === 'object' ? input : {}) as { is_visible?: unknown; color?: unknown; notify_changes?: unknown };
  const flag = (value: unknown) => value === undefined ? undefined : typeof value === 'boolean' ? value : null;
  const [visible, notify] = [flag(body.is_visible), flag(body.notify_changes)];
  if (visible === null || notify === null || (body.color !== undefined && body.color !== null && (typeof body.color !== 'string' || !COLOR.test(body.color)))) {
    throw badRequest('INVALID_INPUT', 'Expected { is_visible?: boolean, color?: "#rrggbb" | null, notify_changes?: boolean }.');
  }
  await assertCalendar(userId, calendarId, 'freebusy');
  const row = await calendarRow(calendarId, db);
  const own = row.userId === userId;
  if (own && (visible !== undefined || body.color !== undefined)) {
    throw badRequest('INVALID_INPUT', "Change your own calendar's colour and visibility in its settings.");
  }
  const color = body.color === undefined ? undefined : (body.color as string | null);
  await db.execute(`INSERT INTO calendar_views (calendar_id, user_id, is_visible, color, notify_changes) VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE is_visible = IF(?, VALUES(is_visible), is_visible), color = IF(?, VALUES(color), color), notify_changes = IF(?, VALUES(notify_changes), notify_changes)`,
  [calendarId, userId, visible ?? true, color ?? null, notify ?? false, visible !== undefined, color !== undefined, notify !== undefined]);
  return (await viewsOfCalendars(userId, [calendarId])).get(calendarId)!;
}

// --- Reading ----------------------------------------------------------------------

/** The calendars beyond the person's own that they reach, with their level. */
async function reachedCalendars(userId: string, executor: SqlExecutor = db): Promise<Map<string, CalendarPermission>> {
  const levels = new Map<string, CalendarPermission>();
  for (const id of await visible(userId, 'calendar', executor)) {
    const level = await accessLevel(userId, calendar(id), executor);
    if (level) levels.set(id, level);
  }
  return levels;
}

/**
 * GET /api/calendar/layouts: the calendar layouts of the person's other
 * devices, for copying to this one. A calendar the person does not own or
 * reach (any more) is left out, and so is a device with no strip left.
 */
async function calendarLayouts(userId: string, token: string | null): Promise<DeviceCalendarLayout[]> {
  const devices = await otherCalendarLayouts(userId, token);
  if (!devices.length) return [];
  const [own] = await db.execute<RowDataPacket[]>('SELECT id FROM calendar_calendars WHERE user_id = ?', [userId]);
  const known = new Set([...own.map(row => String(row.id)), ...(await reachedCalendars(userId)).keys()]);
  return devices.map(device => ({ ...device, layout: device.layout.flatMap(text => {
    const prefix = text.startsWith('off:') ? 'off:' : '';
    const ids = text.slice(prefix.length).split(',').filter(id => known.has(id));
    return ids.length ? [prefix + ids.join(',')] : [];
  }) })).filter(device => device.layout.some(text => !text.startsWith('off:')));
}

async function people(ids: readonly (string | null)[], executor: SqlExecutor = db): Promise<Map<string, PersonRef>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const [rows] = wanted.length ? await executor.execute<RowDataPacket[]>(`SELECT id, full_name, email FROM users WHERE id IN (${wanted.map(() => '?').join(', ')})`, wanted) : [[]];
  return new Map(rows.map(row => [String(row.id), { id: String(row.id), full_name: row.full_name ?? null, email: String(row.email) }]));
}

/**
 * GET /api/calendar/calendars: the caller's own calendar rows and those
 * others share with them (c.* with the account's provider), each with what
 * the caller may do and their view of it; with `offers`, one offered to
 * them that no share reaches as well, at free/busy.
 */
async function calendarsWithAccess(userId: string, own: readonly RowDataPacket[], executor: SqlExecutor = db, { offers = false } = {}) {
  const levels = await reachedCalendars(userId, executor);
  const ids = [...levels.keys()];
  // offers: also a calendar offered to the person that no share reaches, for its offer alone; nothing reads its events until they accept.
  const [reached] = ids.length || offers ? await executor.execute<RowDataPacket[]>(`SELECT c.*, a.provider FROM calendar_calendars c LEFT JOIN calendar_accounts a ON a.id = c.account_id
    WHERE c.id IN (${ids.map(() => '?').join(', ') || 'NULL'})${offers ? ' OR c.offer_to = ?' : ''} ORDER BY c.name, c.id`, offers ? [...ids, userId] : ids) : [[]];
  const rows = [...own, ...reached];
  const persons = await people(rows.flatMap(row => [row.user_id, row.offer_to, row.offer_by]), executor);
  const groups = await groupNames(rows.flatMap(row => row.group_id == null ? [] : [String(row.group_id)]), executor);
  const views = await viewsOf(userId, rows.map(row => ({ id: String(row.id), user_id: row.user_id ?? null, is_visible: row.is_visible, color: row.color })), executor);
  const memberOf = new Set(groups.size ? (await principalsOf(userId, executor)).groups : []);
  return rows.map(row => {
    const mine = row.user_id === userId;
    const offer = row.offer_to != null && [row.user_id, row.offer_to, row.offer_by].includes(userId)
      ? { to: persons.get(String(row.offer_to))!, by: row.offer_by == null ? null : persons.get(String(row.offer_by)) ?? null } : null;
    const access: CalendarAccessFields = {
      permission: mine ? (row.archived_at ? 'read' : 'manage') : levels.get(String(row.id)) ?? 'freebusy',
      owner_kind: row.user_id != null ? 'user' : row.group_id != null ? 'group' : 'organisation',
      owner: mine || row.user_id == null ? null : persons.get(String(row.user_id)) ?? null,
      group: row.group_id == null ? null : { id: String(row.group_id), name: groups.get(String(row.group_id)) ?? '', member: memberOf.has(String(row.group_id)) },
      archived: row.archived_at != null, view: views.get(String(row.id))!, offer,
    };
    return { row, mine, access };
  });
}

const BUSY_KEEP = new Set(['id', 'calendar_id', 'start_time', 'end_time', 'all_day', 'start_date', 'end_date', 'color']);
/** What a free/busy holder sees of an event: its times as "Busy", every other field empty. */
function busy<T extends object>(event: T, titles = false): T {
  return Object.fromEntries(Object.entries(event).map(([key, value]) => [key,
    key === 'title' ? (titles ? value : 'Busy') : BUSY_KEEP.has(key) ? value : Array.isArray(value) ? [] : typeof value === 'boolean' ? false : null])) as T;
}

/** Events of calendars others share with the person, at their level: free/busy ones redacted and without tasks that have no date. */
async function presentReached(userId: string, rows: readonly CalendarEvent[], levels: ReadonlyMap<string, CalendarPermission>, executor: SqlExecutor = db) {
  const shown = rows.filter(row => !(!atLeast(levels.get(String(row.calendar_id)) ?? 'freebusy', 'read') && row.is_todo_only));
  // The email a task came from is its owner's alone.
  return (await presentEvents(userId, shown, executor)).map(event => {
    const level = levels.get(String(event.calendar_id));
    if (level === 'titles') return busy(event, true);
    return level && atLeast(level, 'read') ? { ...event, source_email_id: null, source_email: null } : busy(event);
  });
}

/** GET /api/calendar/events/:id of an event in a calendar another person or nobody owns; null when the person cannot read it. */
async function reachedEvent(userId: string, eventId: string) {
  const [[row]] = await db.execute<(RowDataPacket & CalendarEvent)[]>(`SELECT e.*, ${sourceEmailPresentSql('e')} AS source_email_present, ${seriesKeySql('e')} AS series_key, ${meetingSql('e')} AS meeting
    FROM calendar_events e WHERE e.id = ? AND e.calendar_id IS NOT NULL AND NOT (e.user_id <=> ?)`, [eventId, userId]);
  const level = row ? await accessLevel(userId, calendar(String(row.calendar_id))) : null;
  if (!row || !level) return null;
  return (await presentReached(userId, [row], new Map([[String(row.calendar_id), level]])))[0] ?? null;
}

// --- Group and organisation calendars ---------------------------------------------

function calendarInput(input: unknown, { partial = false } = {}) {
  const body = (input && typeof input === 'object' ? input : {}) as { name?: unknown; color?: unknown; group_id?: unknown };
  const name = typeof body.name === 'string' ? body.name.trim() : undefined;
  if ((!partial || body.name !== undefined) && (!name || name.length > 255)) throw badRequest('CALENDAR_NAME_INVALID', 'A calendar needs a name of at most 255 characters.');
  if (body.color !== undefined && (typeof body.color !== 'string' || !COLOR.test(body.color))) throw badRequest('CALENDAR_COLOR_INVALID', 'A colour is written #rrggbb.');
  if (body.group_id != null && (typeof body.group_id !== 'string' || !UUID.test(body.group_id))) throw notFound('GROUP_NOT_FOUND', 'Group not found');
  return { name, color: body.color as string | undefined, groupId: (body.group_id as string | null | undefined) ?? null };
}

/** The calendars by name and counts, never their content; with `ids`, only those. */
async function summaries(where: string, params: string[], executor: SqlExecutor = db): Promise<SharedCalendarSummary[]> {
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT c.id, c.name, c.external_id, c.color, c.user_id, c.group_id, c.archived_at, c.deleted_at, c.created_at, u.full_name, u.email,
      (SELECT COUNT(*) FROM calendar_events e WHERE e.calendar_id = c.id) AS event_count
    FROM calendar_calendars c LEFT JOIN users u ON u.id = c.user_id WHERE ${where} ORDER BY c.name, c.id`, params);
  const counts = await shareCounts('calendar', rows.map(row => String(row.id)), executor);
  const groups = await groupNames(rows.flatMap(row => row.group_id == null ? [] : [String(row.group_id)]), executor);
  const lang = await currentLanguage();
  return rows.map(row => ({
    id: String(row.id), name: calendarName(lang, row), color: String(row.color || '#2563eb'),
    owner_kind: row.user_id != null ? 'user' : row.group_id != null ? 'group' : 'organisation',
    owner: row.user_id == null ? null : { id: String(row.user_id), full_name: row.full_name ?? null, email: String(row.email) },
    group: row.group_id == null ? null : { id: String(row.group_id), name: groups.get(String(row.group_id)) ?? '' },
    share_count: counts.get(String(row.id)) ?? 0, event_count: Number(row.event_count),
    archived_at: iso(row.archived_at), deleted_at: iso(row.deleted_at), created_at: iso(row.created_at)!,
  }));
}
const summary = async (calendarId: string, executor: SqlExecutor = db) => (await summaries('c.id = ?', [calendarId], executor))[0];

/**
 * POST /api/calendar/shared-calendars: an organisation calendar
 * (calendars.manage), or a group calendar (calendars.manage or a manager of
 * the group), which every member of the group reaches at contribute; its
 * task list (`group_tasks`) at edit.
 */
async function createSharedCalendar(userId: string, input: unknown): Promise<SharedCalendarSummary> {
  const { name, color, groupId } = calendarInput(input);
  const { group_tasks: groupTasks, notify_members: notifyMembers } = input as { group_tasks?: unknown; notify_members?: unknown };
  if (notifyMembers !== undefined && (typeof notifyMembers !== 'boolean' || !groupId)) {
    throw badRequest('INVALID_INPUT', 'Choose a group to set member notifications.');
  }
  if (groupTasks !== undefined && (typeof groupTasks !== 'boolean' || !groupId)) {
    throw badRequest('INVALID_INPUT', 'Choose a group to create a group task list.');
  }
  const id = crypto.randomUUID();
  await withTransaction(async cx => {
    const [[caller]] = await cx.execute<RowDataPacket[]>('SELECT role FROM users WHERE id = ? AND is_active = TRUE', [userId]);
    const admin = roleCan(caller?.role, 'calendars.manage');
    if (groupId && !await groupExists(groupId, cx)) throw notFound('GROUP_NOT_FOUND', 'Group not found');
    if (!admin && !(groupId && await membershipOf(groupId, userId, cx) === 'manager')) {
      throw forbidden('CALENDAR_FORBIDDEN', groupId ? "Only the group's managers and administrators create its calendars." : 'Only administrators create organisation calendars.');
    }
    await cx.execute(`INSERT INTO calendar_calendars (id, user_id, account_id, group_id, name, color, is_visible, auto_todo_enabled, read_only, is_primary)
      VALUES (?, NULL, NULL, ?, ?, ?, TRUE, ?, FALSE, FALSE)`, [id, groupId, name!, color ?? '#2563eb', !groupId || groupTasks === true]);
    if (groupId) {
      await setGrant(cx, calendar(id), { kind: 'group', id: groupId }, groupTasks === true ? 'edit' : 'contribute', userId);
      if (notifyMembers) {
        const members = await groupMemberIds(groupId, cx);
        if (members.length) await cx.query('INSERT INTO calendar_views (calendar_id, user_id, is_visible, notify_changes) VALUES ?',
          [members.map(member => [id, member, true, true])]);
      }
    }
    await recordActivity({ module: 'calendar', action: 'created', itemType: 'calendar', ownerId: null, itemId: id, resource: calendar(id), details: { group: groupId } }, cx);
  });
  await hintCalendarReach(id);
  return summary(id);
}

/** PUT /api/calendar/shared-calendars/:id (manage): the name and default colour of a UniHub calendar. */
async function updateSharedCalendar(userId: string, calendarId: string, input: unknown): Promise<SharedCalendarSummary> {
  const { name, color } = calendarInput(input, { partial: true });
  await assertShareable(userId, calendarId);
  await withTransaction(async cx => {
    await calendarWrite(cx, userId, calendarId, 'manage');
    await cx.execute('UPDATE calendar_calendars SET name = COALESCE(?, name), color = COALESCE(?, color) WHERE id = ?', [name ?? null, color ?? null, calendarId]);
  });
  await hintCalendarReach(calendarId);
  return summary(calendarId);
}

// Deleting a calendar no person owns: a manager of its group, or an administrator.
async function assertMayDelete(cx: SqlExecutor, userId: string, calendarId: string) {
  await assertCalendar(userId, calendarId, 'manage', cx);
  const row = await calendarRow(calendarId, cx);
  if (row.userId !== null) throw badRequest('CALENDAR_HAS_OWNER', "A person's calendar is deleted by its owner, into their bin.");
  const [[caller]] = await cx.execute<RowDataPacket[]>('SELECT role FROM users WHERE id = ?', [userId]);
  if (roleCan(caller?.role, 'calendars.manage') || (row.groupId && await membershipOf(row.groupId, userId, cx) === 'manager')) return;
  throw forbidden('CALENDAR_FORBIDDEN', "Only the group's managers and administrators delete this calendar.");
}

/** DELETE /api/calendar/shared-calendars/:id: hidden at once; its events, shares and bin stay until an administrator restores it or the purge. */
async function deleteSharedCalendar(userId: string, calendarId: string): Promise<{ deleted: true }> {
  await assertMayDelete(db, userId, calendarId);
  await withTransaction(async cx => {
    await cx.execute('SELECT id FROM calendar_calendars WHERE id = ? FOR UPDATE', [calendarId]);
    await assertMayDelete(cx, userId, calendarId);
    await cx.execute('UPDATE calendar_calendars SET deleted_at = UTC_TIMESTAMP() WHERE id = ?', [calendarId]);
    await recordActivity({ module: 'calendar', action: 'deleted', itemType: 'calendar', ownerId: null, itemId: calendarId, resource: calendar(calendarId) }, cx);
  });
  await hintCalendarReach(calendarId);
  return { deleted: true };
}

/** GET /api/admin/calendars (calendars.manage, checked by the route): calendars no person owns, deleted ones too, and every person's calendar shared with someone. */
async function adminCalendars(): Promise<SharedCalendarSummary[]> {
  const shared = [...(await shareCounts('calendar', null)).keys()];
  return summaries(`c.user_id IS NULL${shared.length ? ` OR c.id IN (${shared.map(() => '?').join(', ')})` : ''}`, shared);
}

/** POST /api/admin/calendars/:id/restore (calendars.manage, checked by the route): a deleted group or organisation calendar back as it was. */
async function restoreSharedCalendar(adminId: string, calendarId: string): Promise<SharedCalendarSummary> {
  if (!UUID.test(calendarId)) throw notFound('CALENDAR_NOT_FOUND', 'Calendar not found');
  const [result] = await db.execute<ResultSetHeader>('UPDATE calendar_calendars SET deleted_at = NULL WHERE id = ? AND user_id IS NULL', [calendarId]);
  if (!result.affectedRows) throw notFound('CALENDAR_NOT_FOUND', 'Calendar not found');
  await recordAuditAfter({ action: 'admin.calendar_restored', actorId: adminId, details: { calendar: calendarId } });
  await hintCalendarReach(calendarId);
  return summary(calendarId);
}

export {
  calendarWrite, atLeast, levelOn, eventTarget, lockEventWrite, lockAssigneeWrite, giveShare, reachesAnyone, calendarRow, setOwnReminders, remindersAreOwn, peopleReaching, afterEventWrite, hintCalendarReach,
  reachedCalendars, calendarsWithAccess, presentReached, reachedEvent, busy, viewsOfCalendars,
  assertCalendar, calendarShares, setCalendarShare, calendarShareCandidates, setCalendarView, calendarLayouts,
  createSharedCalendar, updateSharedCalendar, deleteSharedCalendar, adminCalendars, restoreSharedCalendar, summary,
};
export type { CalendarChange };
