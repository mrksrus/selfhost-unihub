import type { RowDataPacket } from 'mysql2/promise';
import { recordActivity } from './activity';
import type { ApiError, SqlExecutor } from '../types';
import type { CalendarEvent } from '../types/calendar';
import type { TaskMoveCancelResponse, TaskMoveResponse } from '../contracts/tasks';
import type { SyncAccount, SyncCalendar, SyncTarget } from './calendar-sync';
import crypto from 'node:crypto';
import { db } from '../state';
import { log } from '../log';
import { badRequest, conflict, forbidden, notFound, ApiError as HttpError } from '../http/errors';
import { withTransaction } from './transactions';
import { canRunModule } from './access-policy';
import { publishCalendarChanged } from './realtime';
import { identityOf, rekey } from './task-order';
import { getCalendarEventWithSubtasks } from './calendar';
import { movePending, withEventLock, tryEventLock, fenceTaskLocks, calendarAdmission } from './calendar-move-state';
import * as ical from './calendar-ical';
import * as calendarSource from './calendar-source';
import * as calendarSync from './calendar-sync';
import { UID_EXACT } from './calendar-overlays';

// The bin finishes a restore it journalled here (bin-calendar.ts requires this file).
const bin = () => require('./bin-calendar') as typeof import('./bin-calendar');

// Moving an event or task to another calendar or list (0.27). The event row
// stays the same row, so its ToDo state, done time, subtasks, attendees,
// source email and hand order (rekeyed) stay with it.
//
// A move that writes to a calendar server is journalled in
// calendar_event_moves before the first server write, with the UID and
// address of the new copy fixed up front:
//
//   creating  the new copy is to be stored at the target server (PUT with
//             If-None-Match: *). A lost answer is not a failure: the retry
//             sends the same object to the same address, and a 412 there is
//             adopted when the server holds our UID. Never a second UID.
//   (commit)  one transaction: link the row to the new copy (or the UniHub
//             list), drop the old link, move the hand rank, and go on to
//             removing (or finish, when the old copy was UniHub's own).
//   removing  the old copy is to be deleted at the source server, If-Match
//             the version the move started from. Until then the sync never
//             applies it again, so it cannot come back as a second event.
//             404/410 count as removed. A 412 means it was changed elsewhere
//             since: it is kept there and shows as an event of its own with
//             the next sync; nothing is lost.
//
// A step that cannot finish now waits in the journal and is retried by the
// sync pass (1, 5, 30 minutes, then hourly), or at once when the person
// moves the item to the same calendar again. A sync that finds the new copy
// before the move recorded it (a crash between the PUT and the commit) links
// it to the moved row instead of making another (calendar-sync.ts).
// Removing a calendar or account ends the moves that need it; a move still
// removing an old copy outlives its task and its new calendar.
//
// The item keeps its identity (calendar_events.uid): a move to a server
// calendar sends its UID, unless that calendar already holds an item with
// it, and a move from one keeps the server's UID on the row.
//
// The bin (bin.ts) uses the same journal to create a synced item at its
// server again: a 'creating' row with no event row yet, linked to its bin
// item (bin_item_id), whose commit makes the rows from the new copy.

type MoveState = 'creating' | 'removing';
interface MoveRow extends RowDataPacket {
  id: string;
  user_id: string;
  event_id: string | null;
  source_calendar_id: string | null;
  source_object_id: string | null;
  source_etag: string | null;
  target_calendar_id: string | null;
  target_uid: string;
  target_href: string | null;
  target_ics: string | null;
  state: MoveState;
  attempts: number;
  bin_item_id: string | null;
  /** 0 for a journal from before 0.28, whose count may miss a stored attempt. */
  counted_before_send: number;
}
/** ended: its journal ended before anything was sent (a calendar restore overtook it). */
interface MoveOutcome { pending?: MoveState; sourceKept?: boolean; ended?: true }
/** The new server copy of a moved event, stored or about to be. */
interface NewCopy { account: SyncAccount; calendar: SyncCalendar; timeZone: string; object: { id?: string; href: string; etag: string | null; ics: string } }
type Attempt = { copy: NewCopy } | { refused: unknown } | { wait: unknown } | { ended: true };
const ENDED = Symbol('ended');

const RETRY_SECONDS = [60, 300, 1800];
const LATER_SECONDS = 3600;
// After about three days of failures a new copy's fate is settled by looking
// at the target server (createCopy).
const GIVE_UP_ATTEMPTS = 72;
const MOVES_PER_PASS = 20;
const ID_PATTERN = /^[0-9a-f-]{36}$/i;

const recurringMove = () => badRequest('CALENDAR_RECURRING_MOVE', 'Recurring events cannot be moved to another calendar.');

// --- The journal, as the sync sees it ----------------------------------------

/** Ids of a calendar's server copies that an open move still has to remove. */
async function movedAwayObjects(executor: SqlExecutor, calendarId: string) {
  const [rows] = await executor.execute<RowDataPacket[]>(
    "SELECT source_object_id FROM calendar_event_moves WHERE source_calendar_id = ? AND state = 'removing' AND source_object_id IS NOT NULL",
    [calendarId]
  );
  return new Set(rows.map(row => String(row.source_object_id)));
}

/**
 * In a sync's transaction, before it reads the object's rows: whether a move
 * took its event away from this server copy. Locks the journal row, so a move
 * committing at this moment is waited for and then seen.
 */
async function lockMovedAway(connection: SqlExecutor, objectId: string) {
  const [rows] = await connection.execute<RowDataPacket[]>('SELECT state FROM calendar_event_moves WHERE source_object_id = ? FOR UPDATE', [objectId]);
  return rows.some(row => row.state === 'removing');
}

/** Before a sync's transaction: the item whose open move creates this object (its calendar and UID), if any. */
async function creatingMoveItem(executor: SqlExecutor, calendarId: string, uid: string) {
  const [rows] = await executor.execute<RowDataPacket[]>(
    `SELECT user_id, event_id FROM calendar_event_moves WHERE target_calendar_id = ? AND target_uid = ? ${UID_EXACT} AND state = 'creating' AND event_id IS NOT NULL LIMIT 1`, [calendarId, uid]);
  return rows[0] ? { userId: String(rows[0].user_id), eventId: String(rows[0].event_id) } : null;
}

/** In a sync's transaction: the open move whose new copy is this object (its calendar and UID), locked. */
async function lockCreatingMove(connection: SqlExecutor, calendarId: string, uid: string) {
  const [rows] = await connection.execute<MoveRow[]>(`SELECT * FROM calendar_event_moves WHERE target_calendar_id = ? AND target_uid = ? ${UID_EXACT} FOR UPDATE`, [calendarId, uid]);
  return rows.find(row => row.state === 'creating') ?? null;
}

async function loadMove(executor: SqlExecutor, moveId: string, lock = false) {
  const [rows] = await executor.execute<MoveRow[]>(`SELECT * FROM calendar_event_moves WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [moveId]);
  return rows[0] ?? null;
}

// The move creating this item's new copy. One whose new calendar was
// removed has ended; the sync pass closes it.
async function openMove(userId: string, eventId: string) {
  const [rows] = await db.execute<MoveRow[]>(
    "SELECT * FROM calendar_event_moves WHERE event_id = ? AND user_id = ? AND state = 'creating' AND target_calendar_id IS NOT NULL", [eventId, userId]);
  return rows[0] ?? null;
}

const closeMove = (moveId: string) => db.execute('DELETE FROM calendar_event_moves WHERE id = ?', [moveId]);

/**
 * Step 4, inside the caller's transaction, with the journal row locked: the
 * row moves to its new calendar (linked to its new copy when there is one).
 * Answers false when the move no longer waits for this (another run did it,
 * or the task is gone), so nothing is done twice.
 */
async function commitMove(connection: SqlExecutor, move: MoveRow, copy: NewCopy | null) {
  if (move.state !== 'creating') return false;
  // Every write of a move holds the item's lock, fenced by it (calendar-move-state.ts).
  await fenceTaskLocks(connection);
  if (move.bin_item_id) {
    // A restore from the bin: its rows are made from the new copy.
    const done = !!copy && await bin().finishServerRestore(connection, move.user_id, move.bin_item_id, copy);
    await connection.execute('DELETE FROM calendar_event_moves WHERE id = ?', [move.id]);
    return done;
  }
  const userId = move.user_id;
  const [events] = move.event_id && move.target_calendar_id
    ? await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_events WHERE id = ? AND user_id = ? FOR UPDATE', [move.event_id, userId])
    : [[]];
  if (!events.length) {
    // The task or its new calendar was removed meanwhile. A copy the server
    // stored shows with the next sync as an event of its own.
    await connection.execute('DELETE FROM calendar_event_moves WHERE id = ?', [move.id]);
    return false;
  }
  const eventId = move.event_id!;
  const before = await identityOf(connection, userId, eventId);
  await connection.execute('DELETE FROM calendar_event_external_refs WHERE event_id = ? AND user_id = ?', [eventId, userId]);
  if (copy) {
    const object = await calendarSync.storeObject(connection, copy.account, copy.calendar, copy.object);
    await calendarSync.linkMovedObject(connection, copy.account, copy.calendar, object, eventId, copy.timeZone);
  }
  // A new server copy gives the row its UID; a UniHub list keeps the one it has.
  await connection.execute(
    `UPDATE calendar_events e JOIN calendar_calendars c ON c.id = ? AND c.user_id = e.user_id
     SET e.calendar_id = c.id, e.color = COALESCE(c.color, e.color), e.uid = COALESCE(?, e.uid) WHERE e.id = ? AND e.user_id = ?`,
    [move.target_calendar_id, copy ? move.target_uid : null, eventId, userId]
  );
  if (before) await rekey(connection, userId, eventId, before);
  if (move.source_object_id) {
    await connection.execute(
      "UPDATE calendar_event_moves SET state = 'removing', target_etag = ?, attempts = 0, last_error = NULL, next_attempt_at = UTC_TIMESTAMP() WHERE id = ?",
      [copy?.object.etag ?? null, move.id]
    );
  } else {
    await connection.execute('DELETE FROM calendar_event_moves WHERE id = ?', [move.id]);
  }
  return true;
}

// --- Running a move -----------------------------------------------------------

// A refusal the server answered (not a lost answer, a server failure or a
// stop): retrying the same request will not change it.
function refusedByServer(error: unknown) {
  const { status, code } = (error || {}) as ApiError;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429 && (!code || code === 'OUTBOUND_HOST_BLOCKED');
}

function describe(error: unknown) {
  const { status, message } = (error || {}) as ApiError;
  return String(status ? `${status}: ${message || 'failed'}` : message || 'failed').slice(0, 255);
}

// Exchange refused the sign-in itself. Each one counts against a company's
// lock-out rule, so the step signs in again no sooner than the sync does, or
// once a sync worked (retryAfterSync).
const SIGN_IN_REFUSED = new Set(['EWS_LOGIN_REJECTED', 'EWS_PASSWORD_EXPIRED', 'EWS_BLOCKED']);
const signInRefused = (error: unknown) => SIGN_IN_REFUSED.has(String((error as ApiError | undefined)?.code));

// Waits in the journal for the next attempt. A move never ends here: one
// that cannot reach its new server keeps its UID until the server shows the
// copy is absent (createCopy) or present.
async function postpone(move: MoveRow, error: unknown) {
  const attempts = Number(move.attempts) + 1;
  const seconds = signInRefused(error) ? calendarSync.AUTH_ERROR_RETRY_MS / 1000 : RETRY_SECONDS[attempts - 1] ?? LATER_SECONDS;
  if (attempts >= GIVE_UP_ATTEMPTS && attempts % 24 === 0) {
    log.warn('calendar', 'A move is still waiting for a calendar server', { move: move.id, attempts, reason: describe(error) });
  }
  await db.execute('UPDATE calendar_event_moves SET attempts = ?, last_error = ?, next_attempt_at = UTC_TIMESTAMP() + INTERVAL ? SECOND WHERE id = ?',
    [attempts, describe(error), seconds, move.id]);
}

/** After a sync of an Exchange account worked: the moves waiting for that server are due with the next pass. */
const retryAfterSync = (accountId: string) => db.execute(
  `UPDATE calendar_event_moves m JOIN calendar_calendars c ON c.id = IF(m.state = 'creating', m.target_calendar_id, m.source_calendar_id)
   SET m.next_attempt_at = UTC_TIMESTAMP() WHERE c.account_id = ?`, [accountId]);

/**
 * Whether a move's attempt may go on now: the Calendar module, a calendar
 * restore of the person, and its target account (still there, not paused),
 * read again after every wait (a login, a lock, the server) before its
 * server is contacted, and inside the commit's transaction before anything
 * local changes. The error says why not; a move not admitted waits, and an
 * unknown outcome stays in its journal.
 */
async function moveAdmission(move: MoveRow, executor: SqlExecutor = db) {
  const refusal = await calendarAdmission(move.user_id, executor);
  if (refusal) return refusal;
  const [[target]] = move.target_calendar_id ? await executor.execute<RowDataPacket[]>(
    `SELECT a.is_active FROM calendar_calendars c JOIN calendar_accounts a ON a.id = c.account_id AND a.user_id = c.user_id
     WHERE c.id = ? AND c.user_id = ?`, [move.target_calendar_id, move.user_id]) : [[]];
  if (!target) return notFound('CALENDAR_NOT_FOUND', 'The calendar this item was being moved to is gone.');
  if (!Number(target.is_active)) return conflict('CALENDAR_SYNC_PAUSED', 'Sync is paused for this calendar account, so changes cannot be saved to it.');
  return null;
}

/** Step 3: the new copy at the target server, null while it waits, or ENDED once its journal ended. */
async function createCopy(move: MoveRow): Promise<NewCopy | null | typeof ENDED> {
  const target = move.target_calendar_id ? await calendarSync.loadCalendarContext(move.user_id, move.target_calendar_id) : null;
  if (!target) {
    // Its new calendar was removed from UniHub: the item stays where it is.
    await closeMove(move.id);
    throw notFound('CALENDAR_NOT_FOUND', 'The calendar this item was being moved to is gone.');
  }
  // Where and as whom it writes, as the context was read: compared again before the PUT.
  const destination = (await moveDestinations(db, move.user_id)).get(move.id);
  // After about three days of failures, the outcome of the earlier attempts
  // is settled by looking: absent, the move ends and the item stays; present,
  // it is adopted. Unknown, it keeps waiting with the same UID.
  const settle = Number(move.attempts) + 1 >= GIVE_UP_ATTEMPTS;
  await fenceTaskLocks();
  let attempt: Attempt;
  try {
    attempt = await calendarSync.withWriteContext(target, async (ctx): Promise<Attempt> => {
      // The login was a wait: the gates are read again before the server is contacted.
      const refusal = await moveAdmission(move);
      if (refusal) throw refusal;
      const copy = (object: NewCopy['object']) => ({ copy: { account: ctx.account, calendar: ctx.calendar, timeZone: ctx.timeZone, object } });
      const look = async (otherwise: Attempt): Promise<Attempt> => {
        const blocked = await moveAdmission(move);
        if (blocked) return { wait: blocked };
        const found = await calendarSource.getObject(ctx, { href: move.target_href!, uid: move.target_uid });
        if (found && ical.objectUid(found.ics) === move.target_uid) return copy(found);
        if (found) return { refused: conflict('CALDAV_CONFLICT', 'Another item already uses this address on the calendar server. Nothing was moved.') };
        return otherwise;
      };
      // A calendar that became read-only cannot take the copy, but an
      // earlier attempt may have stored it: looking needs no write
      // permission, so the outcome is settled now (adopted when there, ended
      // when absent) instead of waiting for a permission that may never come
      // back. (A paused account was refused above, before any contact.)
      let blocked: unknown = null;
      try { calendarSync.assertWritable(target); } catch (error) { blocked = error; }
      if (blocked) {
        if ((blocked as ApiError)?.code !== 'CALENDAR_READ_ONLY') throw blocked;
        return look({ refused: blocked });
      }
      // The attempt is on record before it is sent, in its own commit: a
      // stop after the server stored the copy can never leave a journal
      // that claims nothing was sent.
      await db.execute('UPDATE calendar_event_moves SET attempts = GREATEST(attempts, ?) WHERE id = ?', [Number(move.attempts) + 1, move.id]);
      // That statement waits for whoever holds the journal row (a sync, a
      // restore): the journal and the gates are read again before sending.
      // A journal ended meanwhile (a restore overtook it) sends nothing.
      const current = await loadMove(db, move.id);
      if (current?.state !== 'creating') return { ended: true };
      const fields = ['target_calendar_id', 'target_uid', 'target_href', 'target_ics', 'bin_item_id'] as const;
      if (fields.some(field => current[field] !== move[field]) || (await moveDestinations(db, move.user_id)).get(move.id) !== destination) {
        return { wait: conflict('CALENDAR_MOVE_CHANGED', 'The move changed while it waited; it is tried again.') };
      }
      const late = await moveAdmission(current);
      if (late) return { wait: late };
      try {
        return copy(await calendarSource.createObject(ctx, { href: move.target_href!, uid: move.target_uid, ics: move.target_ics!, transactionId: move.id }));
      } catch (error) {
        // Nothing was looked at: looking would be a second sign-in.
        if (signInRefused(error)) return { wait: error };
        const taken = (error as ApiError)?.code === 'CALDAV_CONFLICT';
        const refused = refusedByServer(error);
        // Refused on the first attempt of a journal that counts each one
        // before it is sent: nothing was stored. Otherwise an earlier attempt
        // may have stored it (a journal from before 0.28 counted only after
        // a failure, so its count proves nothing): look at what is there.
        const first = Number(move.attempts) === 0 && !!Number(move.counted_before_send);
        if (!taken && !(refused && !first)) {
          if (refused) return { refused: error };
          return settle ? look({ refused: new HttpError(409, 'CALENDAR_MOVE_FAILED', 'The calendar server did not take the item, so it stays in its calendar.') }) : { wait: error };
        }
        return look(taken ? { wait: error } : { refused: error });
      }
    });
  } catch (error) {
    // No login now, the account paused or stopped, or the look failed: later.
    attempt = { wait: error };
  }
  if ('copy' in attempt) return attempt.copy;
  if ('ended' in attempt) return ENDED;
  if ('refused' in attempt) {
    await closeMove(move.id);
    throw attempt.refused;
  }
  await postpone(move, attempt.wait);
  return null;
}

// How long the removal of an old copy waits for a sync of its account.
const REMOVE_LOCK_WAIT_SECONDS = 5;

/**
 * Step 5: the old copy at the source server. Runs under the source
 * account's sync lock, so no sync that read the old copy before can store it
 * again after it and its journal row are gone.
 */
async function removeOldCopy(move: MoveRow): Promise<MoveOutcome> {
  const source = move.source_calendar_id ? await calendarSync.loadCalendarContext(move.user_id, move.source_calendar_id) : null;
  if (!source) {
    await closeMove(move.id);
    return {};
  }
  const outcome = await calendarSync.withAccountLock(source.account.id, async (): Promise<MoveOutcome> => {
    const current = await loadMove(db, move.id);
    const [[object]] = await db.execute<RowDataPacket[]>('SELECT id, href, etag, ics FROM calendar_remote_objects WHERE id = ? AND user_id = ?', [move.source_object_id, move.user_id]);
    if (current?.state !== 'removing') return {};
    if (!object) {
      await closeMove(move.id);
      return {};
    }
    // Kept at the server: changed elsewhere since the move started (412), or
    // a move without the version it started from (never deleted blindly).
    // The next sync downloads it again and shows it as an event of its own.
    const keep = async () => {
      log.warn('calendar', 'The old copy of a moved event changed in its old calendar and was kept there', { move: move.id, event: move.event_id });
      await closeMove(move.id);
      await db.execute('UPDATE calendar_remote_objects SET etag = NULL WHERE id = ?', [object.id]);
      await db.execute('UPDATE calendar_calendars SET remote_ctag = NULL WHERE id = ?', [source.calendar.id]);
      return { sourceKept: true };
    };
    // A meeting is never deleted from UniHub (calendar-sync.ts isMeeting).
    if (!current.source_etag || calendarSync.isMeeting(object.ics)) return keep();
    await fenceTaskLocks();
    try {
      await calendarSync.withWriteContext(source, async ctx => {
        calendarSync.assertWritable(source);
        await calendarSource.deleteObject(ctx, { href: object.href, etag: current.source_etag });
      });
    } catch (error) {
      if ((error as ApiError)?.code === 'CALDAV_CONFLICT') return keep();
      await postpone(current, error);
      return { pending: 'removing' };
    }
    // Removed (or already gone): the journal row goes with the stored copy.
    await db.execute('DELETE FROM calendar_remote_objects WHERE id = ? AND user_id = ?', [object.id, move.user_id]);
    return {};
  }, REMOVE_LOCK_WAIT_SECONDS);
  if ('skipped' in outcome) {
    // A sync of the old calendar is running: the pass removes it afterwards.
    await postpone(move, new Error('A sync of the old calendar was running'));
    return { pending: 'removing' };
  }
  if (outcome.sourceKept) calendarSync.syncCalendarAccountInBackground(source.account.id, { userId: move.user_id, reason: 'conflict' });
  publishCalendarChanged(move.user_id, source.account.id, 'local');
  return outcome;
}

async function advance(moveId: string): Promise<MoveOutcome> {
  let move = await loadMove(db, moveId);
  if (move?.state === 'creating') {
    const copy = move.target_href ? await createCopy(move) : null;
    if (copy === ENDED) return { ended: true };
    if (move.target_href && !copy) return { pending: 'creating' };
    const committed = await withTransaction(async connection => {
      // A restore from the bin: the person first, then the journal and the bin row (bin.ts lockBinOwner).
      if (move!.bin_item_id) await (require('./bin') as typeof import('./bin')).lockBinOwner(connection, move!.user_id);
      const locked = await loadMove(connection, moveId, true);
      // The server was a wait: nothing local changes while the gates say no; the journal stays.
      if (!locked || await moveAdmission(locked, connection)) return false;
      return commitMove(connection, locked, copy);
    });
    if (committed) publishCalendarChanged(move.user_id, null, 'local');
    move = await loadMove(db, moveId);
  }
  return move?.state === 'removing' ? removeOldCopy(move) : {};
}

// One run per move in this process: a retry joins the run going on.
const inProgress = new Map<string, Promise<MoveOutcome>>();
function runMove(moveId: string): Promise<MoveOutcome> {
  const running = inProgress.get(moveId);
  if (running) return running;
  const run = advance(moveId).finally(() => inProgress.delete(moveId));
  inProgress.set(moveId, run);
  return run;
}

/** For the sync pass: moves whose next attempt is due. Paused with the Calendar module and during a calendar restore. */
async function resumeDueMoves(signal?: AbortSignal) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, user_id, event_id FROM calendar_event_moves WHERE next_attempt_at IS NULL OR next_attempt_at <= UTC_TIMESTAMP()
     ORDER BY next_attempt_at ASC LIMIT ${MOVES_PER_PASS}`
  );
  let resumed = 0;
  for (const row of rows) {
    if (signal?.aborted) break;
    if (!await canRunModule(row.user_id, 'calendar')) {
      await db.execute('UPDATE calendar_event_moves SET next_attempt_at = UTC_TIMESTAMP() + INTERVAL ? SECOND WHERE id = ?', [RETRY_SECONDS[1], row.id]);
      continue;
    }
    try {
      // A request changing the item now finishes first; this move waits for the next pass.
      const ran = row.event_id ? await tryEventLock(row.user_id, row.event_id, () => runMove(row.id)) : { value: await runMove(row.id) };
      if (ran) resumed += 1;
    } catch (error) {
      log.warn('calendar', 'A move could not finish', { move: row.id, reason: describe(error) });
    }
  }
  return { resumed };
}

// --- Starting a move ----------------------------------------------------------

async function loadCalendar(userId: string, calendarId: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT c.id, c.read_only, c.archived_at, a.provider FROM calendar_calendars c
     JOIN calendar_accounts a ON a.id = c.account_id AND a.user_id = c.user_id
     WHERE c.id = ? AND c.user_id = ? LIMIT 1`,
    [calendarId, userId]
  );
  if (!rows[0]) return null;
  const remote: SyncTarget | null = calendarSync.REMOTE_PROVIDERS.has(rows[0].provider) ? await calendarSync.loadCalendarContext(userId, calendarId) : null;
  return { id: String(rows[0].id), readOnly: !!Number(rows[0].read_only), archived: rows[0].archived_at != null, remote };
}

// The only shape a move can carry whole: one event that is not part of a
// series. Removing the old copy removes the whole server object, so an
// object that also holds other components (or a series' dates) stays.
function unmovableShape(ics: unknown) {
  const text = String(ics || '').replace(/\r?\n[ \t]/g, '');
  if (/^(RRULE|RDATE|RECURRENCE-ID)[:;]/im.test(text)) return recurringMove();
  const components = text.match(/^BEGIN:(VEVENT|VTODO|VJOURNAL)\b/gim) || [];
  if (components.length !== 1 || !/^BEGIN:VEVENT/i.test(components[0])) {
    return badRequest('CALENDAR_MOVE_UNSUPPORTED', 'This item shares its calendar entry with other items, so it cannot be moved on its own.');
  }
  return null;
}

type ProviderFields = ReturnType<typeof normalFields>;
// The fields a server copy carries, compared after the same normalising.
function normalFields(fields: ReturnType<typeof calendarSync.eventFields>) {
  return {
    title: String(fields.title ?? '').trim(), description: fields.description || null, location: fields.location || null,
    allDay: !!fields.allDay, startMs: fields.startMs, endMs: fields.endMs,
    reminders: [...(fields.reminders || [])].map(Number).sort((a, b) => a - b),
  };
}
// Which copy fields a request's changes set.
const FIELDS_OF: Record<string, (keyof ProviderFields)[]> = {
  title: ['title'], description: ['description'], location: ['location'], start_time: ['startMs'], end_time: ['endMs'], all_day: ['allDay'],
  reminders: ['reminders'], reminder_minutes: ['reminders'],
};

// The fields of the copy a move is creating, from the object every attempt sends.
function frozenFields(ics: string, timeZone: string): ProviderFields | null {
  try {
    const [occurrence] = ical.expandCalendarObject(ics, { windowStartMs: Date.UTC(1000, 0, 1), windowEndMs: Date.UTC(9999, 0, 1), userTimeZone: timeZone }).occurrences;
    return occurrence ? normalFields({ ...occurrence, reminders: occurrence.reminders }) : null;
  } catch { return null; }
}

/**
 * Whether a same-target retry asks for values the copy being created will
 * not have. Only the fields the request sets count, compared with the frozen
 * copy, not with the row (a sync of the old copy may have changed it).
 */
async function retryChanges(event: CalendarEvent, changes: Partial<CalendarEvent>, move: MoveRow, target: { remote: SyncTarget | null }) {
  const keys = Object.keys(changes);
  if (!keys.length) return false;
  if (('is_todo_only' in changes && Number(changes.is_todo_only)) || ('recurrence' in changes && changes.recurrence)) return true;
  if (!move.target_ics || !target.remote) return keys.some(key => FIELDS_OF[key]);
  const frozen = frozenFields(move.target_ics, await calendarSync.resolveTimeZone(target.remote.account));
  if (!frozen) return true;
  const asked = normalFields(calendarSync.eventFields({ ...event, ...changes }));
  return keys.flatMap(key => FIELDS_OF[key] ?? []).some(field => JSON.stringify(asked[field]) !== JSON.stringify(frozen[field]));
}

// The UID of a new server copy: the item's own, so it keeps its identity
// across calendars and restores (backup-restore-mapping.ts matches by it),
// unless the target calendar already holds that UID (an older copy kept
// there) or another move is creating it, or it does not fit the journal.
// Then a new one, which the commit records on the row.
async function copyUid(userId: string, event: CalendarEvent & { uid?: string | null }, targetCalendarId: string) {
  const own = typeof event.uid === 'string' ? event.uid : '';
  if (!own || own.length > 255 || /[\r\n]/.test(own)) return crypto.randomUUID();
  const [held] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM calendar_remote_objects WHERE calendar_id = ? AND user_id = ? AND uid = ? ${UID_EXACT} LIMIT 1`, [targetCalendarId, userId, own]);
  const [moving] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM calendar_event_moves WHERE target_calendar_id = ? AND target_uid = ? ${UID_EXACT} LIMIT 1`, [targetCalendarId, own]);
  return held.length || moving.length ? crypto.randomUUID() : own;
}

// What a move freezes of a row: the copy's fields, its kind and its calendar.
const frozenView = (row: CalendarEvent) => JSON.stringify({
  fields: normalFields(calendarSync.eventFields(row)), todo: !!Number(row.is_todo_only), recurrence: row.recurrence || null, calendar: row.calendar_id || null,
});
// The event, its calendar or its server link changed after this request read them.
const STALE = Symbol('stale');
// The row was applied from another version of its server copy than the one the move would delete.
const DRIFTED = Symbol('drifted');

/**
 * Moves an owned event or task to another owned calendar or list. `changes`
 * are field changes saved with the move (the event dialog): the new copy
 * carries them. Every check runs before any write. Answers `pending` when a
 * calendar server has not confirmed a step yet; the move then finishes in
 * the background.
 */
async function moveEvent(userId: string, eventId: string, targetCalendarId: string, { changes = {} }: { changes?: Partial<CalendarEvent> } = {}): Promise<MoveOutcome> {
  // From the first read to the commit, no edit or other move of the item
  // runs meanwhile (the item's lock); a sync changing it in between makes
  // the admission start over from what is there now.
  return withEventLock(userId, eventId, async () => {
    const [[from]] = await db.execute<RowDataPacket[]>('SELECT calendar_id, is_todo_only FROM calendar_events WHERE id = ? AND user_id = ?', [eventId, userId]);
    for (let round = 1; ; round += 1) {
      const outcome = await admitMove(userId, eventId, targetCalendarId, changes);
      if (outcome !== STALE) {
        if (from && from.calendar_id !== targetCalendarId && !outcome.ended) {
          await recordActivity({ module: 'calendar', action: 'moved', itemType: Number(from.is_todo_only) ? 'task' : 'event', ownerId: userId, itemId: eventId,
            from: from.calendar_id ? String(from.calendar_id) : null, to: targetCalendarId, resource: { kind: 'calendar', id: targetCalendarId } });
        }
        return outcome;
      }
      if (round === 3) throw movePending();
    }
  });
}

async function admitMove(userId: string, eventId: string, targetCalendarId: string, changes: Partial<CalendarEvent>): Promise<MoveOutcome | typeof STALE> {
  const [[event]] = await db.execute<(RowDataPacket & CalendarEvent)[]>('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?', [eventId, userId]);
  if (!event) throw notFound('TASK_NOT_FOUND', 'Task not found');
  if (event.series_id) throw conflict('SERIES_MOVE_REFUSED', 'A repeating event moves only as a whole.');
  const target = await loadCalendar(userId, targetCalendarId);
  if (!target) throw notFound('CALENDAR_NOT_FOUND', 'Calendar not found');
  // Moving again to where it is going resumes the move now; edits sent
  // with it would be lost with the copy being created, so they wait.
  const open = await openMove(userId, eventId);
  if (open) {
    if (open.target_calendar_id !== targetCalendarId || await retryChanges(event, changes, open, target)) throw movePending();
    return runMove(open.id);
  }
  if (event.calendar_id === targetCalendarId) return {};

  const merged = { ...event, ...changes };
  if (target.remote) calendarSync.assertWritable(target.remote);
  else if (target.readOnly) throw forbidden('CALENDAR_READ_ONLY', 'This list is read-only.');
  if (target.remote && Number(merged.is_todo_only)) {
    throw badRequest('CALENDAR_TODO_REMOTE', 'Tasks without a date stay in UniHub: a server calendar holds dated events only.');
  }
  // A sync rebuilds a server's items; who a task is given to would not survive it.
  if (target.remote && (event.assignee_id || (await db.execute<RowDataPacket[]>(`SELECT 1 FROM calendar_event_subtasks
    WHERE event_id = ? AND (assignee_id IS NOT NULL OR due_date IS NOT NULL) LIMIT 1`, [eventId]))[0].length)) {
    throw conflict('TASK_PLANNED', "A task that is assigned or has planned subtasks stays in UniHub's lists.");
  }
  const source = event.calendar_id ? await loadCalendar(userId, event.calendar_id) : null;
  // An archived calendar is read-only for its owner too: nothing moves in or out.
  if (target.archived || source?.archived) throw forbidden('CALENDAR_FORBIDDEN', 'You cannot change this calendar.');
  const link = source?.remote ? await calendarSync.loadEventLink(userId, eventId) : null;
  if (source?.remote) {
    if (link) {
      const shape = unmovableShape(link.object.ics);
      if (shape) throw shape;
      calendarSync.assertNotMeeting(source!.remote!.account, link.object.ics);
    }
    calendarSync.assertWritable(source.remote);
    // Linked before 0.17 and not synced since: the next sync replaces it.
    if (!link && await calendarSync.hasEventLink(userId, eventId)) throw conflict('CALENDAR_SYNC_PENDING', 'This event is still being synced. Try again in a moment.');
  }
  // A repeating UniHub event would reach the server as one date only.
  if (target.remote && !link && (merged.recurrence as string | null | undefined)) throw recurringMove();

  const sourceObjectId: string | null = link?.object.id ?? null;
  // Both logins before anything is written, and without writing (no relink
  // of a restored calendar), so a refusal changes nothing; the move's own
  // requests link it.
  if (sourceObjectId) await calendarSync.resolveLogin(source!.remote!.account, false, { write: false });
  if (target.remote) await calendarSync.resolveLogin(target.remote.account, false, { write: false });
  // The version of the old copy the move may delete. A stored copy without
  // an ETag is read again: the same content gives its version; anything else
  // means the server has news, and the sync reads it first.
  let sourceEtag: string | null = link?.object.etag ?? null;
  if (link && !sourceEtag) {
    // Not admitted yet: read with the login that links nothing.
    const found = await calendarSync.withWriteContext(source!.remote!, ctx =>
      calendarSource.getObject(ctx, { href: link.object.href, uid: ical.objectUid(link.object.ics) ?? '' }), { linking: false });
    if (!found?.etag || found.ics !== link.object.ics) {
      await db.execute('UPDATE calendar_calendars SET remote_ctag = NULL WHERE id = ?', [source!.id]);
      calendarSync.syncCalendarAccountInBackground(source!.remote!.account.id, { userId, reason: 'conflict' });
      throw conflict('CALDAV_CONFLICT', found?.etag || !found
        ? 'The event was changed on the calendar server in the meantime. It is being refreshed; please review it and try again.'
        : 'This calendar server does not report versions of its events, so UniHub cannot move this one safely.');
    }
    sourceEtag = found.etag;
  }

  // The journal, with the new copy's UID, address and content fixed before
  // the first server write: every attempt sends exactly this.
  const uid = target.remote ? await copyUid(userId, event, targetCalendarId) : crypto.randomUUID();
  let href: string | null = null;
  let ics: string | null = null;
  if (target.remote) {
    const timeZone = await calendarSync.resolveTimeZone(target.remote.account);
    ics = ical.createEventIcs(calendarSync.eventFields(merged), { uid, userTimeZone: timeZone }).ics;
    href = calendarSource.newObjectHref(target.remote, uid);
  }
  const sourceTimeZone = sourceObjectId ? await calendarSync.resolveTimeZone(source!.remote!.account) : null;
  const moveId = crypto.randomUUID();
  let admitted: 'local' | 'journal' | typeof STALE | typeof DRIFTED;
  try {
    admitted = await withTransaction(async connection => {
      await fenceTaskLocks(connection);
      // What this request read must still hold, under lock: the old copy's
      // version, the values the move freezes, the server link, and no move of
      // it begun meanwhile. Locked in the sync's order: server copy, then row.
      if (sourceObjectId) {
        const [objects] = await connection.execute<RowDataPacket[]>('SELECT etag FROM calendar_remote_objects WHERE id = ? FOR UPDATE', [sourceObjectId]);
        if (!objects.length || (objects[0].etag ?? null) !== (link!.object.etag ?? null)) return STALE;
      }
      const [[current]] = await connection.execute<(RowDataPacket & CalendarEvent)[]>('SELECT * FROM calendar_events WHERE id = ? AND user_id = ? FOR UPDATE', [eventId, userId]);
      if (!current) throw notFound('TASK_NOT_FOUND', 'Task not found');
      const [links] = await connection.execute<RowDataPacket[]>('SELECT remote_object_id, external_etag FROM calendar_event_external_refs WHERE event_id = ? AND user_id = ? FOR UPDATE', [eventId, userId]);
      const [begun] = await connection.execute<RowDataPacket[]>("SELECT id FROM calendar_event_moves WHERE event_id = ? AND state = 'creating' FOR UPDATE", [eventId]);
      if (frozenView(current) !== frozenView(event) || begun.length > 0 || (links[0]?.remote_object_id ?? null) !== sourceObjectId || links.length > 1) return STALE;
      // The row must hold the version the move deletes: a row applied from an
      // older one (every apply notes its version on the link) would reach the
      // new calendar with older fields while the newer ones are deleted.
      // Links from before versions were noted compare the fields instead.
      if (sourceObjectId) {
        const derivedFrom = links[0]?.external_etag ?? null;
        if (derivedFrom !== null ? derivedFrom !== sourceEtag
          : JSON.stringify(frozenFields(link!.object.ics, sourceTimeZone!)) !== JSON.stringify(normalFields(calendarSync.eventFields(current)))) return DRIFTED;
      }
      if (!target.remote && !sourceObjectId) {
        // Between UniHub lists: only the list changes.
        await connection.execute(
          `UPDATE calendar_events e JOIN calendar_calendars c ON c.id = ? AND c.user_id = e.user_id
           SET e.calendar_id = c.id, e.color = COALESCE(c.color, e.color) WHERE e.id = ? AND e.user_id = ?`,
          [targetCalendarId, eventId, userId]
        );
        return 'local';
      }
      // A move still removing an older copy of this item goes on without it.
      await connection.execute("UPDATE calendar_event_moves SET event_id = NULL WHERE event_id = ? AND user_id = ? AND state = 'removing'", [eventId, userId]);
      await connection.execute(
        `INSERT INTO calendar_event_moves (id, user_id, event_id, source_calendar_id, source_object_id, source_etag, target_calendar_id, target_uid, target_href, target_ics, state, next_attempt_at, counted_before_send)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'creating', UTC_TIMESTAMP() + INTERVAL 1 MINUTE, TRUE)`,
        [moveId, userId, eventId, event.calendar_id || null, sourceObjectId, sourceEtag, targetCalendarId, uid, href, ics]
      );
      return 'journal';
    });
  } catch (error) {
    // Another request started a move of this item at the same moment.
    if ((error as NodeJS.ErrnoException)?.code === 'ER_DUP_ENTRY') return STALE;
    throw error;
  }
  if (admitted === STALE) return STALE;
  if (admitted === DRIFTED) {
    // The next sync downloads the old copy again and applies it to the row.
    await db.execute('UPDATE calendar_remote_objects SET etag = NULL WHERE id = ?', [sourceObjectId]);
    await db.execute('UPDATE calendar_calendars SET remote_ctag = NULL WHERE id = ?', [source!.id]);
    calendarSync.syncCalendarAccountInBackground(source!.remote!.account.id, { userId, reason: 'conflict' });
    throw conflict('CALDAV_CONFLICT', 'The event was changed on the calendar server in the meantime. It is being refreshed; please review it and try again.');
  }
  if (admitted === 'local') {
    publishCalendarChanged(userId, null, 'local');
    return {};
  }
  return runMove(moveId);
}

/** POST /api/calendar/events/:id/move (contracts/tasks.ts). */
async function moveTask(userId: string, eventId: string, input: unknown): Promise<TaskMoveResponse & { source_kept?: true }> {
  if (!ID_PATTERN.test(eventId)) throw notFound('TASK_NOT_FOUND', 'Task not found');
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null;
  const calendarId = body?.calendar_id;
  if (typeof calendarId !== 'string' || !ID_PATTERN.test(calendarId)) throw badRequest('MOVE_INVALID', 'Expected { calendar_id }: the calendar or list to move to');
  const outcome = await moveEvent(userId, eventId, calendarId);
  const event = await getCalendarEventWithSubtasks(userId, eventId);
  return { event: event as TaskMoveResponse['event'], ...(outcome.pending ? { pending: outcome.pending } : {}), ...(outcome.sourceKept ? { source_kept: true as const } : {}) };
}

/**
 * DELETE /api/calendar/events/:id/move (contracts/tasks.ts): ends a move
 * whose new copy is not confirmed. The item stays where it is and is free at
 * once, and the journal row goes. Nothing is deleted at any server: if the
 * new calendar received the copy after all (an answer lost, a late write), it
 * shows there with the next sync as that calendar's own item, a visible
 * duplicate the person can delete. A move only removing an old copy is not
 * cancelled: the item is in its new list. Not a destructive action (F13):
 * nothing is removed.
 */
async function cancelMove(userId: string, eventId: string): Promise<TaskMoveCancelResponse> {
  if (!ID_PATTERN.test(eventId)) throw notFound('TASK_NOT_FOUND', 'Task not found');
  const [[owned]] = await db.execute<RowDataPacket[]>('SELECT id FROM calendar_events WHERE id = ? AND user_id = ?', [eventId, userId]);
  if (!owned) throw notFound('TASK_NOT_FOUND', 'Task not found');
  const cancelled = await withEventLock(userId, eventId, async () => {
    const open = await openMove(userId, eventId);
    if (!open) return false;
    // An attempt going on finishes first (bounded by the request timeout), so its outcome is known.
    await inProgress.get(open.id)?.catch(() => undefined);
    return withTransaction(async connection => {
      await fenceTaskLocks(connection);
      const locked = await loadMove(connection, open.id, true);
      if (locked?.state !== 'creating') return false;
      await connection.execute('DELETE FROM calendar_event_moves WHERE id = ?', [open.id]);
      return true;
    });
  });
  if (cancelled) publishCalendarChanged(userId, null, 'local');
  const event = await getCalendarEventWithSubtasks(userId, eventId);
  return { event: event as TaskMoveCancelResponse['event'], cancelled };
}

// --- Restoring a synced item from the bin -----------------------------------

/**
 * In the bin's transaction, with the bin item locked: the journal row that
 * creates the item at its server again, with its UID, address and content
 * fixed before the first write, as a move's. Returns its id for runBinRestore.
 */
async function journalBinRestore(connection: SqlExecutor, userId: string, binItemId: string, target: { calendarId: string; uid: string; href: string; ics: string }) {
  const moveId = crypto.randomUUID();
  await connection.execute(
    `INSERT INTO calendar_event_moves (id, user_id, event_id, target_calendar_id, target_uid, target_href, target_ics, state, next_attempt_at, bin_item_id, counted_before_send)
     VALUES (?, ?, NULL, ?, ?, ?, ?, 'creating', UTC_TIMESTAMP() + INTERVAL 1 MINUTE, ?, TRUE)`,
    [moveId, userId, target.calendarId, target.uid, target.href, target.ics, binItemId]);
  return moveId;
}

/**
 * Runs a journalled restore now: 'pending' while the server has not
 * confirmed the copy (the sync pass retries; a lost answer is adopted, never
 * sent as a second item), else 'settled' (the bin item is gone when it was
 * restored), or 'ended' when a calendar restore ended its journal before
 * anything was sent. A refusal throws, and the item stays in the bin.
 */
async function runBinRestore(moveId: string): Promise<'pending' | 'settled' | 'ended'> {
  const outcome = await runMove(moveId);
  if (outcome.ended) return 'ended';
  return outcome.pending || await loadMove(db, moveId) ? 'pending' : 'settled';
}

/** The bin items whose re-creation at a server is under way. */
async function restoringBinItems(executor: SqlExecutor, userId: string) {
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT bin_item_id FROM calendar_event_moves WHERE user_id = ? AND bin_item_id IS NOT NULL', [userId]);
  return new Set(rows.map(row => String(row.bin_item_id)));
}

/** Refuses an edit or deletion while the item's new copy is being created: it would be lost or come back. */
async function assertNotMoving(userId: string, eventId: string) {
  if (await openMove(userId, eventId)) throw movePending();
}

// --- A restore ------------------------------------------------------------------

/**
 * Where and as whom each of the person's moves writes, derived as its
 * requests derive it: its new copy's fixed address and its old copy's stored
 * one, each resolved against its account's server (calendarSync.objectUrl,
 * so an absolute collection address cannot hide a changed server), with the
 * kind of account, the login name (calendarSync.requestIdentities, the
 * rule resolveLogin uses) and what would make resolveLogin choose another
 * login or send the password elsewhere. A UniHub list is written nowhere.
 */
async function moveDestinations(executor: SqlExecutor, userId: string) {
  const [rows] = await executor.execute<RowDataPacket[]>(
    `SELECT m.id, m.target_href, tc.account_id AS target_account_id, tc.external_id AS target_collection, sc.account_id AS source_account_id, o.href AS source_href
     FROM calendar_event_moves m
     LEFT JOIN calendar_calendars tc ON tc.id = m.target_calendar_id AND tc.user_id = m.user_id
     LEFT JOIN calendar_calendars sc ON sc.id = m.source_calendar_id AND sc.user_id = m.user_id
     LEFT JOIN calendar_remote_objects o ON o.id = m.source_object_id AND o.user_id = m.user_id
     WHERE m.user_id = ?`, [userId]);
  const accounts = await calendarSync.requestIdentities(executor, userId,
    [...new Set(rows.flatMap(row => [row.target_account_id, row.source_account_id]).filter(Boolean).map(String))]);
  const resolved = (base: string | null, href: string | null) => {
    if (!href) return null;
    try { return calendarSync.objectUrl({ base_url: base } as SyncAccount, { href }); } catch { return `unresolved ${base} ${href}`; }
  };
  // The address written (or removed), and for the new copy the collection
  // it is to be in: a calendar pointed at another collection is elsewhere too.
  const side = (accountId: string | null, href: string | null, collection?: string | null) => {
    const account = accountId ? accounts.get(String(accountId)) : null;
    if (!account) return accountId ? 'gone' : null;
    if (!calendarSync.REMOTE_PROVIDERS.has(account.provider)) return [account.provider];
    return [account.provider, resolved(account.base_url, href) ?? `no address at ${account.base_url}`,
      collection === undefined ? null : resolved(account.base_url, collection), account.login, account.decidedBy];
  };
  return new Map(rows.map(row => [String(row.id), JSON.stringify({
    target: side(row.target_account_id, row.target_href, row.target_collection), source: side(row.source_account_id, row.source_href),
  })]));
}

/**
 * At the start of a calendar restore's transaction, before it writes any
 * account or calendar: the person's moves are locked until it commits (a move
 * committing meanwhile is waited for, and its result is what the restore
 * finds; none starts), and where and as whom each move writes is noted
 * (moveDestinations), for settleMovesForRestore to compare with what the
 * restore leaves.
 */
async function lockMovesForRestore(connection: SqlExecutor, userId: string) {
  await connection.execute('SELECT id FROM calendar_event_moves WHERE user_id = ? FOR UPDATE', [userId]);
  return { destinations: await moveDestinations(connection, userId) };
}

/**
 * In a restore's transaction, once its accounts, calendars and events are
 * written: the moves the restore overtook end.
 * - An item the restore wrote over is as the archive has it, so a move still
 *   creating its new copy must not go on with what it froze before (the copy
 *   would bring the overwritten fields back).
 * - A move whose writes the restore pointed elsewhere (its new copy's or old
 *   copy's address resolving to another server, the new calendar at another
 *   collection, another kind of account or another login) would write its
 *   copy, or remove the old one, at the wrong place or as someone else. It
 *   ends, whatever its state.
 * Ending is the cancel's (cancelMove): nothing is deleted at any server, and
 * a copy a server took after all shows with its next sync, once, as its
 * calendar's own item; an old copy a move was removing is kept and shows the
 * same way.
 *
 * A move only removing an old copy had already moved the item in UniHub. A
 * restore matches an item in the calendar it is in, so one it wrote over is
 * where the move took it, as the archive has it, and (its calendars where
 * they were) the old copy is still removed; an archive from before the move
 * restores a separate row in the old calendar, linked to the old copy, which
 * is gone with that removal. Returns how many moves ended.
 */
async function settleMovesForRestore(connection: SqlExecutor, userId: string, { overwrittenEventIds, before }: { overwrittenEventIds: ReadonlySet<string>; before: Awaited<ReturnType<typeof lockMovesForRestore>> }) {
  const destinations = await moveDestinations(connection, userId);
  const [rows] = await connection.execute<MoveRow[]>('SELECT * FROM calendar_event_moves WHERE user_id = ? FOR UPDATE', [userId]);
  let ended = 0;
  for (const move of rows) {
    const relocated = before.destinations.get(move.id) !== destinations.get(move.id);
    const overwritten = !!move.event_id && overwrittenEventIds.has(move.event_id);
    if (!relocated && !(overwritten && move.state === 'creating')) continue;
    await connection.execute('DELETE FROM calendar_event_moves WHERE id = ?', [move.id]);
    if (move.state === 'removing' && move.source_object_id) {
      await connection.execute('UPDATE calendar_remote_objects SET etag = NULL WHERE id = ? AND user_id = ?', [move.source_object_id, userId]);
      await connection.execute('UPDATE calendar_calendars SET remote_ctag = NULL WHERE id = ? AND user_id = ?', [move.source_calendar_id, userId]);
    }
    ended += 1;
  }
  return ended;
}

export {
  lockMovesForRestore,
  settleMovesForRestore,
  moveEvent,
  moveTask,
  cancelMove,
  assertNotMoving,
  resumeDueMoves,
  retryAfterSync,
  movedAwayObjects,
  lockMovedAway,
  lockCreatingMove,
  creatingMoveItem,
  commitMove,
  moveAdmission,
  journalBinRestore,
  runBinRestore,
  restoringBinItems,
};
export type { MoveOutcome };
