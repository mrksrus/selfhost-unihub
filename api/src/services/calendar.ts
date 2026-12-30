import type { IncomingMessage } from 'node:http';
import type { ExecuteValues, Pool, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor, StoredFlag } from '../types';
import type { CalendarAccount, CalendarCalendar, CalendarSubtask, CalendarAttendee, CalendarEvent } from '../types/calendar';

import crypto from 'crypto';
import { db } from '../state';
import { getCalendarEventIdFromPath, getCalendarSubtaskIdFromPath } from '../../calendar-route-utils';
import { sourceEmailPresentSql, presentSourceEmail } from './email-tasks';
import { allDayDates } from './calendar-ical';
import { attachRanks } from './task-order';
import { attachMoveState, refuseWhileMoving, refuseIfMoved, fenceTaskLocks } from './calendar-move-state';
import type { WritebackIdentity } from './calendar-move-state';
import { msg, s, trMaybe, type Lang } from '../i18n';
import { calendarAccountName, calendarName } from './built-in-names';
import { withTransaction } from './transactions';
import { badRequest } from '../http/errors';

const CALENDAR_PROVIDER_DEFAULT_CAPABILITIES = {
  local: {
    sync: false,
    invites: false,
    rsvp: false,
    deletePropagation: false,
  },
  caldav: {
    sync: true,
    write: true,
    invites: false,
    rsvp: false,
    deletePropagation: true,
    push: false,
  },
  // A Microsoft 365 mailbox's calendars (calendar-graph.ts): one reminder per event.
  graph: {
    sync: true,
    write: true,
    invites: false,
    rsvp: false,
    deletePropagation: true,
    push: false,
    reminders: 1,
  },
  // A mailbox's calendars on a company's own Exchange (calendar-ews.ts): one reminder per event.
  ews: {
    sync: true,
    write: true,
    invites: false,
    rsvp: false,
    deletePropagation: true,
    push: false,
    reminders: 1,
  },
  // Read-only iCalendar subscriptions (webcal/https feeds).
  ics: {
    sync: true,
    write: false,
    invites: false,
    rsvp: false,
    deletePropagation: false,
    push: false,
  },
};

function parseDatetimeToMillis(value: unknown) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.getTime();

  const raw = String(value).trim();
  if (!raw) return null;

  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const hasTimezone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(normalized);
  const isoValue = hasTimezone ? normalized : `${normalized}Z`;
  const timestamp = new Date(isoValue).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

function toMysqlDatetime(value: unknown) {
  const timestamp = parseDatetimeToMillis(value);
  if (timestamp === null) return null;
  return new Date(timestamp).toISOString().slice(0, 19).replace('T', ' ');
}

function safeJsonParse(value: unknown, fallback: unknown = null): unknown {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeCalendarAccountProvider(provider: unknown) {
  const normalized = String(provider || '').trim().toLowerCase();
  if (normalized === 'local' || normalized === 'caldav' || normalized === 'graph' || normalized === 'ews' || normalized === 'ics') return normalized;
  return null;
}

const MAIL_DISCONNECTED_MESSAGE = s('The mail account is disconnected. Reconnect it to resume calendar sync.');
// SQL condition on a mail_accounts row m: it is connected and has a login.
const MAIL_CONNECTED_SQL = 'm.is_active = TRUE AND m.disconnected_at IS NULL AND m.encrypted_password IS NOT NULL';

// The link to a mail account is not in backups, so it is recovered by
// address, but only for accounts that belonged to a mail account: those
// marked mailLinked, and CalDAV accounts from before 0.17 (their config has no
// server entry), which could only be created when adding a mail account. A
// calendar account added on its own is never taken over.
function wasMailCalendar(account: Pick<CalendarAccount, 'provider' | 'provider_config'>) {
  const config = (safeJsonParse(account.provider_config, {}) || {}) as { mailLinked?: unknown; server?: unknown };
  if (config.mailLinked === true) return true;
  return account.provider === 'caldav' && !config.server;
}

// mail_connected (when the row was read with its mail account): a linked
// calendar shows as paused while its mail account is disconnected, and a
// pause noted by an earlier sync ends with the reconnect.
// `lang`: the reader's, for the worker's English sync_error (the row keeps it).
function serializeCalendarAccount(row: CalendarAccount & { mail_connected?: unknown }, lang: Lang = 'en') {
  const provider = normalizeCalendarAccountProvider(row.provider) || 'local';
  const linkedLogin = (provider === 'caldav' || provider === 'graph' || provider === 'ews') && row.mail_account_id && row.mail_connected !== undefined && row.is_active;
  const mailDisconnected = linkedLogin && !Number(row.mail_connected);
  const reconnected = linkedLogin && !mailDisconnected && row.sync_status === 'paused' && row.sync_error === MAIL_DISCONNECTED_MESSAGE;
  // Capabilities stored by older versions predate writeback; the provider
  // defaults are authoritative.
  const capabilities = { ...((safeJsonParse(row.capabilities, null) || {}) as Record<string, unknown>), ...CALENDAR_PROVIDER_DEFAULT_CAPABILITIES[provider] };
  const timestamp = (value: Date | string | null | undefined) => (value instanceof Date ? value.toISOString() : (value || null));
  return {
    id: row.id,
    user_id: row.user_id,
    provider,
    account_email: row.account_email || null,
    display_name: calendarAccountName(lang, row),
    username: row.username || null,
    discovery_url: row.discovery_url || null,
    base_url: row.base_url || null,
    token_expires_at: null,
    provider_config: safeJsonParse(row.provider_config, {}) || {},
    capabilities,
    is_active: !!row.is_active,
    sync_status: mailDisconnected ? 'paused' : reconnected ? 'pending' : row.sync_status || null,
    sync_error: trMaybe(lang, mailDisconnected ? MAIL_DISCONNECTED_MESSAGE : reconnected ? null : row.sync_error || null),
    last_synced_at: timestamp(row.last_synced_at),
    next_sync_at: timestamp(row.next_sync_at),
    mail_account_id: row.mail_account_id || null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function serializeCalendarCalendar(row: CalendarCalendar, lang: Lang = 'en') {
  return {
    id: row.id,
    user_id: row.user_id,
    account_id: row.account_id,
    name: calendarName(lang, row),
    external_id: row.external_id || null,
    color: row.color || '#2563eb',
    is_visible: !!row.is_visible,
    auto_todo_enabled: !!row.auto_todo_enabled,
    read_only: !!row.read_only,
    is_primary: !!row.is_primary,
    sync_token: row.sync_token || null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

async function firstLocalCalendar(userId: string, connection: SqlExecutor, lock = '') {
  const [[found]] = await connection.execute<(RowDataPacket & { calendar_id: string; account_id: string })[]>(
    `SELECT c.id AS calendar_id, a.id AS account_id
     FROM calendar_calendars c
     INNER JOIN calendar_accounts a ON a.id = c.account_id
     WHERE c.user_id = ? AND a.user_id = ? AND a.provider = 'local'
     ORDER BY c.created_at ASC
     LIMIT 1 ${lock}`,
    [userId, userId]
  );
  return found ? { accountId: found.account_id, calendarId: found.calendar_id } : null;
}

async function ensureDefaultLocalCalendarForUser(userId: string, connection: SqlExecutor = db): Promise<{ accountId: string; calendarId: string }> {
  const existing = await firstLocalCalendar(userId, connection);
  if (existing) return existing;
  const pool = connection as Partial<Pool>;
  if (typeof pool.getConnection === 'function') return withTransaction(cx => makeDefaultLocalCalendar(userId, cx), pool as Pool);
  return makeDefaultLocalCalendar(userId, connection);
}

async function makeDefaultLocalCalendar(userId: string, connection: SqlExecutor) {
  // A page asks for accounts, calendars and events at once: the first request makes the calendar, the others find it.
  await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
  const made = await firstLocalCalendar(userId, connection, 'FOR UPDATE');
  if (made) return made;

  // The account stays when its last calendar is handed over.
  const [[kept]] = await connection.execute<RowDataPacket[]>(
    "SELECT id FROM calendar_accounts WHERE user_id = ? AND provider = 'local' ORDER BY created_at, id LIMIT 1 FOR UPDATE", [userId]);
  const accountId = kept ? String(kept.id) : crypto.randomUUID();
  if (!kept) {
    await connection.execute(
      `INSERT INTO calendar_accounts
        (id, user_id, provider, account_email, display_name, capabilities, is_active)
       VALUES (?, ?, 'local', NULL, 'Local Calendar', ?, TRUE)`,
      [accountId, userId, JSON.stringify(CALENDAR_PROVIDER_DEFAULT_CAPABILITIES.local)]
    );
  }

  const calendarId = crypto.randomUUID();
  await connection.execute(
    `INSERT INTO calendar_calendars
      (id, user_id, account_id, name, external_id, color, is_visible, auto_todo_enabled, read_only, is_primary)
     VALUES (?, ?, ?, ?, ?, ?, TRUE, TRUE, FALSE, TRUE)`,
    [calendarId, userId, accountId, 'Default', 'local-default', '#2563eb']
  );

  return { accountId, calendarId };
}

function getCalendarEventIdFromReq(req: IncomingMessage) {
  return getCalendarEventIdFromPath(req.url!, req.headers.host);
}

function getCalendarSubtaskIdFromReq(req: IncomingMessage) {
  return getCalendarSubtaskIdFromPath(req.url!, req.headers.host);
}

function getCalendarAccountIdFromReq(req: IncomingMessage) {
  const parts = new URL(req.url!, `http://${req.headers.host}`).pathname.split('/').filter(Boolean);
  const accountIdx = parts.indexOf('accounts');
  if (accountIdx === -1) return null;
  return parts[accountIdx + 1] || null;
}

function getCalendarCalendarIdFromReq(req: IncomingMessage) {
  const parts = new URL(req.url!, `http://${req.headers.host}`).pathname.split('/').filter(Boolean);
  const calendarIdx = parts.indexOf('calendars');
  if (calendarIdx === -1) return null;
  return parts[calendarIdx + 1] || null;
}

function serializeCalendarSubtask(row: CalendarSubtask) {
  const day = row.due_date instanceof Date ? row.due_date.toISOString() : row.due_date;
  return {
    ...row,
    is_done: !!row.is_done,
    in_progress: !row.is_done && !!row.in_progress,
    state: row.is_done ? 'done' : row.in_progress ? 'in_progress' : 'open',
    due_date: typeof day === 'string' ? day.slice(0, 10) : null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function serializeCalendarAttendee(row: CalendarAttendee) {
  return {
    id: row.id,
    user_id: row.user_id,
    event_id: row.event_id,
    email: row.email,
    display_name: row.display_name || null,
    response_status: row.response_status || 'needsAction',
    is_organizer: !!row.is_organizer,
    optional_attendee: !!row.optional_attendee,
    comment: row.comment || null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function serializeCalendarEvent(row: CalendarEvent, subtasks: ReturnType<typeof serializeCalendarSubtask>[] = [], attendees: ReturnType<typeof serializeCalendarAttendee>[] = []) {
  const { source_email_json, source_email_present, all_day_zone, ...stored } = row;
  void source_email_json;
  void all_day_zone;
  return {
    ...stored,
    source_email: presentSourceEmail({ source_email_id: row.source_email_id, source_email_json, source_email_present }),
    all_day: !!row.all_day,
    is_todo_only: !!row.is_todo_only,
    calendar_id: row.calendar_id || null,
    start_time: row.start_time instanceof Date ? row.start_time.toISOString() : row.start_time,
    end_time: row.end_time instanceof Date ? row.end_time.toISOString() : row.end_time,
    ...allDayDates(row, parseDatetimeToMillis(row.start_time), parseDatetimeToMillis(row.end_time)),
    done_at: row.done_at instanceof Date ? row.done_at.toISOString() : (row.done_at || null),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    reminders: row.reminders ? (typeof row.reminders === 'string' ? JSON.parse(row.reminders) : row.reminders) : null,
    ...(row.meeting == null ? {} : { meeting: !!Number(row.meeting) }),
    subtasks,
    attendees,
  };
}

// Each event's points and attendees carry its owner's user_id: the person,
// the owner of a calendar shared with the caller, or none for a calendar no
// person owns. The caller has already been allowed to read the events.
async function getCalendarSubtasksForEvents(ownerId: string | null, eventIds: readonly string[] | null | undefined, executor: SqlExecutor = db) {
  if (!eventIds || eventIds.length === 0) return new Map();

  const placeholders = eventIds.map(() => '?').join(', ');
  const [rows] = await executor.execute<(RowDataPacket & CalendarSubtask)[]>(
    `SELECT s.*, COALESCE(u.full_name, u.email) AS created_by_name FROM calendar_event_subtasks s LEFT JOIN users u ON u.id = s.created_by
     WHERE s.user_id <=> ? AND s.event_id IN (${placeholders}) ORDER BY s.position ASC, s.created_at ASC`,
    [ownerId, ...eventIds]
  );

  const grouped = new Map<string, ReturnType<typeof serializeCalendarSubtask>[]>();
  rows.forEach((row) => {
    const eventSubtasks = grouped.get(row.event_id) || [];
    eventSubtasks.push(serializeCalendarSubtask(row));
    grouped.set(row.event_id, eventSubtasks);
  });
  return grouped;
}

async function getCalendarAttendeesForEvents(ownerId: string | null, eventIds: readonly string[] | null | undefined, executor: SqlExecutor = db) {
  if (!eventIds || eventIds.length === 0) return new Map();

  const placeholders = eventIds.map(() => '?').join(', ');
  const [rows] = await executor.execute<(RowDataPacket & CalendarAttendee)[]>(
    `SELECT * FROM calendar_event_attendees WHERE user_id <=> ? AND event_id IN (${placeholders}) ORDER BY created_at ASC`,
    [ownerId, ...eventIds]
  );

  const grouped = new Map<string, ReturnType<typeof serializeCalendarAttendee>[]>();
  rows.forEach((row) => {
    const eventAttendees = grouped.get(row.event_id) || [];
    eventAttendees.push(serializeCalendarAttendee(row));
    grouped.set(row.event_id, eventAttendees);
  });
  return grouped;
}

// Whether an event's server copy is a meeting, which UniHub shows and does not change (calendar-sync.ts isMeeting);
// the plain LOCATE first spares most rows the regular expression. It reads each line once, a whole reminder in one step
// (REGEXP_REPLACE takes the square of the time for many reminders).
const meetingSql = (alias: string) => `EXISTS (SELECT 1 FROM calendar_event_external_refs mr JOIN calendar_remote_objects mo ON mo.id = mr.remote_object_id
  WHERE mr.event_id = ${alias}.id AND LOCATE(CONCAT(CHAR(10), 'ATTENDEE'), mo.ics) > 0
  AND mo.ics REGEXP '(?i)\\\\A[^\\n]*+(?:\\nBEGIN:VALARM[^\\n]*+(?:\\n(?!BEGIN:VALARM|END:VALARM)[^\\n]*+)*+\\nEND:VALARM[^\\n]*+|\\n(?!ATTENDEE)[^\\n]*+)*+\\nATTENDEE')`;

// The series a date belongs to: a local series' id, or a synced repeating object's UID.
const seriesKeySql = (alias: string) => `CASE WHEN ${alias}.series_id IS NOT NULL THEN ${alias}.series_id
  WHEN EXISTS (SELECT 1 FROM calendar_event_external_refs sr WHERE sr.event_id = ${alias}.id AND sr.recurrence_id IS NOT NULL) THEN ${alias}.uid END`;

/**
 * Reminders are each person's: their own row (one event's before its
 * series') wins; without one, the owner has the event's and nobody else any.
 */
async function ownReminders<T extends { id: string; user_id?: string | null; reminders?: unknown; reminder_minutes?: unknown; series_id?: unknown }>(viewerId: string, rows: readonly T[], executor: SqlExecutor = db): Promise<T[]> {
  const [own] = await executor.execute<RowDataPacket[]>('SELECT event_id, series_id, reminders FROM calendar_reminders WHERE user_id = ?', [viewerId]);
  if (!own.length && rows.every(row => row.user_id === viewerId)) return [...rows];
  const byEvent = new Map(own.filter(row => row.event_id).map(row => [String(row.event_id), row.reminders]));
  const bySeries = new Map(own.filter(row => row.series_id).map(row => [String(row.series_id), row.reminders]));
  return rows.map(row => {
    const mine = byEvent.get(row.id) ?? (row.series_id ? bySeries.get(String(row.series_id)) : undefined);
    if (mine !== undefined) return { ...row, reminders: mine, reminder_minutes: null };
    return row.user_id === viewerId ? row : { ...row, reminders: null, reminder_minutes: null };
  });
}

/** An event is shown in its calendar's colour, for a shared calendar the viewer's own for it; the stored colour only counts without a calendar. */
async function inCalendarColours<T extends CalendarEvent>(viewerId: string, rows: readonly T[], executor: SqlExecutor = db) {
  const { viewsOfCalendars } = require('./calendar-shares') as typeof import('./calendar-shares');
  const views = await viewsOfCalendars(viewerId, [...new Set(rows.flatMap(row => row.calendar_id ? [String(row.calendar_id)] : []))], executor);
  return rows.map(row => ({ ...row, color: (row.calendar_id && views.get(String(row.calendar_id))?.color) || row.color }));
}

/** Event rows the viewer may read, serialized with their points, attendees, the viewer's own reminders and order, and pending moves. */
async function presentEvents(viewerId: string, given: readonly CalendarEvent[], executor: SqlExecutor = db) {
  const rows = await inCalendarColours(viewerId, await ownReminders(viewerId, given, executor), executor);
  const byOwner = new Map<string | null, string[]>();
  for (const row of rows) {
    const owner = row.user_id ?? null;
    const ids = byOwner.get(owner);
    if (ids) ids.push(row.id);
    else byOwner.set(owner, [row.id]);
  }
  const subtasks = new Map<string, ReturnType<typeof serializeCalendarSubtask>[]>();
  const attendees = new Map<string, ReturnType<typeof serializeCalendarAttendee>[]>();
  for (const [ownerId, ids] of byOwner) {
    for (const [id, list] of await getCalendarSubtasksForEvents(ownerId, ids, executor)) subtasks.set(id, list);
    for (const [id, list] of await getCalendarAttendeesForEvents(ownerId, ids, executor)) attendees.set(id, list);
  }
  const { attachAssignees } = require('./task-assign') as typeof import('./task-assign');
  return attachAssignees(await attachMoveState(viewerId, await attachRanks(viewerId, rows.map(row => serializeCalendarEvent(row, subtasks.get(row.id) || [], attendees.get(row.id) || [])), executor), executor), executor);
}

async function getCalendarEventWithSubtasks(userId: string, eventId: string) {
  const [events] = await db.execute<(RowDataPacket & CalendarEvent)[]>(`SELECT calendar_events.*, ${sourceEmailPresentSql()} AS source_email_present,
      ${seriesKeySql('calendar_events')} AS series_key, ${meetingSql('calendar_events')} AS meeting
    FROM calendar_events WHERE id = ? AND user_id = ?`, [eventId, userId]);
  if (events.length === 0) return null;
  return (await presentEvents(userId, events))[0];
}

function normalizeResponseStatus(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  if (['accepted', 'tentative', 'declined', 'needsaction'].includes(normalized)) {
    return normalized === 'needsaction' ? 'needsAction' : normalized;
  }
  return 'needsAction';
}

function normalizeAttendeesPayload(attendees: unknown) {
  if (!Array.isArray(attendees)) return [];
  const seen = new Set();
  const normalized = [];
  for (const attendee of attendees) {
    const email = String(attendee?.email || '').trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    normalized.push({
      email,
      display_name: attendee?.display_name ? String(attendee.display_name).trim() : null,
      response_status: normalizeResponseStatus(attendee?.response_status),
      is_organizer: !!attendee?.is_organizer,
      optional_attendee: !!attendee?.optional_attendee,
      comment: attendee?.comment ? String(attendee.comment) : null,
    });
  }
  return normalized;
}

/** Refuses a list with an entry that is no address, by name. Called before anything is written, here or on a calendar server. */
function assertAttendeeAddresses(attendees: unknown) {
  for (const { email } of normalizeAttendeesPayload(attendees)) {
    if (email.length > 255 || !/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(email)) {
      throw badRequest('ATTENDEE_INVALID', msg`"${email.slice(0, 100)}" is not an email address. Correct it under Attendees, or remove it.`);
    }
  }
}

// ownerId: the user_id the event's rows carry (null in a calendar no person owns).
async function replaceEventAttendees(ownerId: string | null, eventId: string, attendees: unknown, connection: SqlExecutor = db) {
  const userId = ownerId;
  if (userId === null) {
    // A group's calendar invites nobody: an older app's list adds nothing and leaves the stored one.
    const [[group]] = await connection.execute<RowDataPacket[]>(
      'SELECT c.group_id FROM calendar_events e JOIN calendar_calendars c ON c.id = e.calendar_id WHERE e.id = ?', [eventId]);
    if (group?.group_id) return;
  }
  const normalized = normalizeAttendeesPayload(attendees);
  // Older event forms send needsAction on every save. A list edit must not erase a stored response.
  if (normalized.length) {
    const [existing] = await connection.execute<RowDataPacket[]>(
      'SELECT email, response_status FROM calendar_event_attendees WHERE user_id <=> ? AND event_id = ?', [userId, eventId]);
    const answers = new Map(existing.map(row => [String(row.email).toLowerCase(), String(row.response_status)]));
    for (const person of normalized) person.response_status = answers.get(person.email) ?? person.response_status;
  }
  await connection.execute('DELETE FROM calendar_event_attendees WHERE user_id <=> ? AND event_id = ?', [userId, eventId]);
  for (const attendee of normalized) {
    await connection.execute(
      `INSERT INTO calendar_event_attendees
        (id, user_id, event_id, email, display_name, response_status, is_organizer, optional_attendee, comment)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        userId,
        eventId,
        attendee.email,
        attendee.display_name,
        attendee.response_status,
        attendee.is_organizer,
        attendee.optional_attendee,
        attendee.comment,
      ]
    );
  }
}

// The local half of an event edit, once the calendar server (if any) has
// accepted it. A series time change rebuilds the occurrence rows from the
// server's answer, so the edited id may be gone by now; then nothing is
// written for it (an attendee row would hit the foreign key) and null says
// the row was replaced. The row lock keeps a concurrent rebuild from removing
// it between the check and the attendee rows.
// fieldsOfMove: the update changes fields a move's new copy carries, so it
// is refused while such a copy is being created. identity: the calendar and
// server copy the caller's writeback decision was made for; another one
// (a move finished meanwhile) refuses the write. Both under the row lock.
// sourceEmail: the email the task is linked to again. It is locked before the
// task, the order the Gmail merge and a task's creation lock them in
// (mail-sync-policy.ts), and read again: a copy the merge removed meanwhile
// leaves the task without a link, keeping its summary.
async function applyLocalEventUpdate(userId: string, eventId: string, { sets, params }: { sets: string[]; params: ExecuteValues[] }, attendees: unknown,
  { fieldsOfMove = false, identity = null, sourceEmail = null }: { fieldsOfMove?: boolean; identity?: WritebackIdentity | null; sourceEmail?: { id: string; summary: string } | null } = {}) {
  // The calendar the guard locks first: the event's now, read before the transaction.
  const [[current]] = await db.execute<RowDataPacket[]>('SELECT calendar_id FROM calendar_events WHERE id = ? AND user_id = ?', [eventId, userId]);
  if (!current) return null;
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    if (sourceEmail) {
      const [linked] = await connection.execute<RowDataPacket[]>('SELECT id FROM emails WHERE id = ? AND user_id = ? LOCK IN SHARE MODE', [sourceEmail.id, userId]);
      sets = [...sets, 'source_email_id = ?', 'source_email_json = ?'];
      params = [...params, linked.length ? sourceEmail.id : null, sourceEmail.summary];
    }
    // The calendar's guard (an archived calendar refuses), then the row.
    const { lockEventWrite } = require('./calendar-shares') as typeof import('./calendar-shares');
    if (!await lockEventWrite(connection, userId, eventId, userId, 'edit', current.calendar_id ?? null)) {
      await connection.rollback();
      return null;
    }
    await fenceTaskLocks(connection);
    if (fieldsOfMove) await refuseWhileMoving(connection, eventId);
    if (identity) await refuseIfMoved(connection, userId, eventId, identity);
    if (sets.length > 0) {
      await connection.execute(`UPDATE calendar_events SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...params, eventId, userId]);
    }
    if (Array.isArray(attendees)) {
      await replaceEventAttendees(userId, eventId, attendees, connection);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getCalendarEventWithSubtasks(userId, eventId);
}

// What a calendar can take, from the server's rules, shared by the default
// settings (checked when written and when read) and the calendar list's
// marks (contracts/tasks.ts CalendarChoiceFields). Ordered as the calendar
// list shows them: by account, then by calendar, oldest first.
interface CalendarChoice {
  id: string;
  provider: string;
  read_only: boolean;
  auto_todo_enabled: boolean;
  account_active: boolean;
  mail_connected: boolean;
}

async function loadCalendarChoices(userId: string, executor: SqlExecutor = db): Promise<CalendarChoice[]> {
  const [rows] = await executor.execute<RowDataPacket[]>(
    `SELECT c.id, c.read_only, c.auto_todo_enabled, a.provider, a.is_active,
            (a.mail_account_id IS NULL OR EXISTS (SELECT 1 FROM mail_accounts m WHERE m.id = a.mail_account_id AND ${MAIL_CONNECTED_SQL})) AS mail_connected
     FROM calendar_calendars c
     INNER JOIN calendar_accounts a ON a.id = c.account_id
     WHERE c.user_id = ? AND a.user_id = ?
     ORDER BY a.created_at ASC, c.created_at ASC, c.id ASC`,
    [userId, userId]
  );
  return rows.map(row => ({
    id: String(row.id),
    provider: normalizeCalendarAccountProvider(row.provider) || 'local',
    read_only: !!Number(row.read_only),
    auto_todo_enabled: !!Number(row.auto_todo_enabled),
    account_active: !!Number(row.is_active),
    mail_connected: !!Number(row.mail_connected),
  }));
}

function calendarWriteBlock(choice: CalendarChoice): 'read_only' | 'sync_paused' | null {
  if (choice.provider === 'ics' || choice.read_only) return 'read_only';
  if ((choice.provider === 'caldav' || choice.provider === 'graph' || choice.provider === 'ews') && (!choice.account_active || !choice.mail_connected)) return 'sync_paused';
  return null;
}

// Only UniHub's own lists hold tasks without a date: a server calendar
// stores dated events only.
const takesUndatedTasks = (choice: CalendarChoice) => choice.provider === 'local' && !calendarWriteBlock(choice);
const qualifiesAsTaskList = (choice: CalendarChoice) => takesUndatedTasks(choice) && choice.auto_todo_enabled;

/** Why the calendar cannot be the default of the target, or null when it can. */
function calendarChoiceRefusal(target: 'task_list' | 'calendar', choice: CalendarChoice | undefined): string | null {
  if (!choice) return target === 'task_list' ? s('Choose one of your own lists') : s('Choose one of your own calendars');
  const block = calendarWriteBlock(choice);
  if (block === 'read_only') return target === 'task_list' ? s('This list is read-only') : s('This calendar is read-only');
  if (block === 'sync_paused') return s('Sync is paused for this calendar');
  if (target === 'task_list' && choice.provider !== 'local') return s('Tasks without a date stay in UniHub: choose one of your UniHub lists');
  if (target === 'task_list' && !choice.auto_todo_enabled) return s('This list does not show in ToDo');
  return null;
}

/**
 * Where new tasks and new events go: the person's default settings when
 * their calendars still qualify, else UniHub's choice. Tasks: the oldest
 * UniHub list with ToDo on, else the default local calendar. Events: the
 * first writable calendar in list order, else the task list. A stored choice
 * that no longer qualifies (deleted, read-only, paused) falls back the same
 * way; `stale` says so.
 */
async function resolveCalendarDefaults(userId: string, executor: SqlExecutor = db, { create = true } = {}) {
  const { settingValues } = require('./settings') as typeof import('./settings');
  const values = await settingValues('user', userId, userId, executor);
  let choices = await loadCalendarChoices(userId, executor);
  if (create && !choices.some(takesUndatedTasks)) {
    await ensureDefaultLocalCalendarForUser(userId, executor);
    choices = await loadCalendarChoices(userId, executor);
  }
  const byId = new Map(choices.map(choice => [choice.id, choice]));
  const storedList = byId.get(values.default_task_list_id);
  const storedCalendar = byId.get(values.default_calendar_id);
  const taskListId = storedList && qualifiesAsTaskList(storedList) ? storedList.id
    : choices.find(qualifiesAsTaskList)?.id ?? (create ? (await ensureDefaultLocalCalendarForUser(userId, executor)).calendarId : '');
  const calendarId = storedCalendar && !calendarWriteBlock(storedCalendar) ? storedCalendar.id
    : choices.find(choice => !calendarWriteBlock(choice))?.id ?? taskListId;
  return {
    taskListId,
    calendarId,
    stale: {
      taskList: values.default_task_list_id !== '' && taskListId !== values.default_task_list_id,
      calendar: values.default_calendar_id !== '' && calendarId !== values.default_calendar_id,
    },
    choices,
  };
}

/**
 * The person's calendars and the ones shared with them, at their level and in
 * their view, with what each can take (GET /api/calendar/calendars and the AI
 * tool calendar_list_calendars, which reads without `create`: the person's own UniHub calendar is made on their first use of the app).
 */
async function listCalendars(userId: string, { create = true, lang = 'en' as Lang } = {}) {
  const shares = require('./calendar-shares') as typeof import('./calendar-shares');
  const providers = require('./calendar-providers') as typeof import('./calendar-providers');
  if (create) await ensureDefaultLocalCalendarForUser(userId);
  const [rows] = await db.execute<(RowDataPacket & CalendarCalendar)[]>(
    `SELECT c.*, a.provider, a.display_name AS account_display_name, a.account_email
     FROM calendar_calendars c
     INNER JOIN calendar_accounts a ON a.id = c.account_id
     WHERE c.user_id = ? AND a.user_id = ?
     ORDER BY a.created_at ASC, c.created_at ASC`,
    [userId, userId]
  );
  // Where new items go and what each calendar can take, from the
  // server's rules (contracts/tasks.ts CalendarChoiceFields).
  const defaults = await resolveCalendarDefaults(userId, db, { create });
  const choices = new Map(defaults.choices.map(choice => [choice.id, choice]));
  // Own calendars whose colour is the person's own (calendar-providers.ts).
  const [ownColors] = await db.execute<RowDataPacket[]>('SELECT calendar_id FROM calendar_views WHERE user_id = ? AND color IS NOT NULL', [userId]);
  const ownColor = new Set(ownColors.map(row => String(row.calendar_id)));
  const { shareCounts } = require('./access') as typeof import('./access');
  const shareCount = await shareCounts('calendar', rows.map(row => String(row.id)));
  // Then the calendars others share with the person, at their level and in their view (contracts/calendar-shares.ts).
  const calendars = (await shares.calendarsWithAccess(userId, rows, db, { offers: true })).map(({ row, mine, access }) => {
    const writes = access.permission === 'edit' || access.permission === 'manage';
    if (!mine) {
      return {
        ...serializeCalendarCalendar(row as CalendarCalendar, lang),
        is_visible: access.view.is_visible,
        color: access.view.color,
        account_provider: row.provider ?? 'local',
        account_display_name: null,
        account_email: null,
        default_for_tasks: false,
        default_for_events: false,
        write_block: writes ? null : 'read_only',
        takes_undated_tasks: writes && (!row.group_id || !!Number(row.auto_todo_enabled)),
        takes_assignees: shares.atLeast(access.permission, 'read') && !!Number(row.auto_todo_enabled),
        // Free/busy shows no tasks: not a list in ToDo.
        ...(access.permission === 'freebusy' || access.permission === 'titles' ? { auto_todo_enabled: false } : {}),
        ...access,
      };
    }
    const choice = choices.get(row.id);
    return {
      ...serializeCalendarCalendar(row as CalendarCalendar, lang),
      color: access.view.color,
      ...providers.colorFields(row.provider, ownColor.has(String(row.id))),
      account_provider: row.provider,
      account_display_name: calendarAccountName(lang, { provider: row.provider, display_name: row.account_display_name }),
      account_email: row.account_email || null,
      default_for_tasks: row.id === defaults.taskListId,
      default_for_events: row.id === defaults.calendarId,
      write_block: !writes ? 'read_only' : choice ? calendarWriteBlock(choice) : 'read_only',
      takes_undated_tasks: writes && choice ? takesUndatedTasks(choice) : false,
      takes_assignees: row.provider === 'local' && !!Number(row.auto_todo_enabled),
      own_shares: shareCount.get(String(row.id)) ?? 0,
      ...access,
    };
  });
  return calendars;
}

function formatProviderDateRange(value: unknown) {
  const parsed = parseDatetimeToMillis(value);
  if (parsed === null) return null;
  return new Date(parsed).toISOString();
}

export {
  listCalendars,
  CALENDAR_PROVIDER_DEFAULT_CAPABILITIES,
  MAIL_DISCONNECTED_MESSAGE,
  MAIL_CONNECTED_SQL,
  wasMailCalendar,
  parseDatetimeToMillis,
  toMysqlDatetime,
  safeJsonParse,
  normalizeCalendarAccountProvider,
  serializeCalendarAccount,
  serializeCalendarCalendar,
  ensureDefaultLocalCalendarForUser,
  getCalendarEventIdFromReq,
  getCalendarSubtaskIdFromReq,
  getCalendarAccountIdFromReq,
  getCalendarCalendarIdFromReq,
  serializeCalendarSubtask,
  serializeCalendarAttendee,
  serializeCalendarEvent,
  getCalendarSubtasksForEvents,
  getCalendarAttendeesForEvents,
  getCalendarEventWithSubtasks,
  presentEvents,
  inCalendarColours,
  ownReminders,
  seriesKeySql,
  meetingSql,
  normalizeResponseStatus,
  normalizeAttendeesPayload,
  assertAttendeeAddresses,
  replaceEventAttendees,
  applyLocalEventUpdate,
  formatProviderDateRange,
  loadCalendarChoices,
  calendarWriteBlock,
  takesUndatedTasks,
  calendarChoiceRefusal,
  resolveCalendarDefaults,
};
export type { CalendarChoice };
