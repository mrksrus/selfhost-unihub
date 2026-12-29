import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import crypto from 'node:crypto';
import { db } from '../state';
import { badRequest, conflict, notFound } from '../http/errors';
import { withTransaction } from './transactions';
import { publishCalendarChanged } from './realtime';
import { decrypt } from '../security/encryption';

// The one owner of the hand order of tasks (0.27, D31, D32).
//
// Every task has an effective rank: its hand rank when the person placed it,
// otherwise a date rank (its start time, or its creation time for a task
// without a date, plus a fixed offset from its id so tasks of the same second
// rarely tie). ToDo keeps its date sections and orders each by rank; a task
// never placed by hand stays at its date's place. Only placing writes, and
// usually only the placed task: ranks are sparse.
//
// The order is (sort_rank, sort_key), and neither may depend on anything a
// sync or a restore renews. A task's key is the hash of its provider identity
// (UID and recurrence id) when synced, as a sync may rebuild its event row;
// for a local task it is calendar_events.order_key, or the event id while
// that is empty. A restore gives events new ids and sets order_key to the
// archived task's key, so date-rank offsets and ties come back unchanged.
//
// A key is `<base>` or `<base>~<suffix>`, and the date-rank offset comes
// from the base alone. A restored copy kept beside its original gets the
// base with a copy counter, written as its digit count and its digits
// (`~11`, `~12`, ... `~210`), so plain string order is counter order: it
// ranks exactly like the original and follows it, and copies restored
// together keep the archive's order. A local base is at most 36 characters
// (an id). A synced task's suffix names its calendar (the canonical CalDAV
// address, or a hash of the subscription's feed address), so the same UID in
// two calendars is ordered the same way on every device and after every
// restore.
//
// Hand ranks are UniHub's own overlay (F2 `local`), kept in task_order and
// never written to a calendar server (D32). A row is keyed by the item's
// identity, not by the derived event row: a local task by its event id, a
// synced one by (calendar, UID, recurrence id), so the order survives a
// re-sync or a restore that rebuilds the rows.

// One second of start time spans RANK_SCALE ranks: room for about 15
// halvings between tasks a second apart, and every DATETIME (years 1000 to
// 9999) stays a safe integer.
const RANK_SCALE = 32768;
const ID_OFFSET_SPAN = 16384;
// The least spacing a spread leaves between neighbours.
const SPREAD_GAP = 1024;
const ID_PATTERN = /^[0-9a-f-]{36}$/i;
const CHUNK = 500;

interface RankedRow { id: string; start_time: unknown; created_at: unknown; is_todo_only: unknown; order_key?: unknown }

interface TaskIdentity {
  eventId: string;
  key: string;
  // Set for a synced item only: the calendar its server copy is in.
  calendarId: string | null;
  uid: string | null;
  recurrenceId: string;
  // A synced item's calendar as the server knows it (account server and
  // calendar href), stable over restores; '' for a local one.
  source?: string;
}

const hash = (text: string) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

function identityFor(eventId: string, remote: { calendarId: string; uid: string; recurrenceId: string; source?: string } | null): TaskIdentity {
  if (!remote) return { eventId, key: hash(`event\n${eventId}`), calendarId: null, uid: null, recurrenceId: '' };
  return { eventId, key: hash(`remote\n${remote.calendarId}\n${remote.uid}\n${remote.recurrenceId}`), ...remote };
}

/** The key of a task_order row from its stored identity columns (restore rebuilds it). */
function itemKey(row: { event_id?: unknown; calendar_id?: unknown; remote_uid?: unknown; recurrence_id?: unknown }) {
  if (row.remote_uid) return identityFor('', { calendarId: String(row.calendar_id), uid: String(row.remote_uid), recurrenceId: String(row.recurrence_id ?? '') }).key;
  return identityFor(String(row.event_id), null).key;
}

function millis(value: unknown) {
  if (value instanceof Date) return value.getTime();
  if (value == null || value === '') return null;
  const text = String(value).trim().replace(' ', 'T');
  const ms = new Date(/[zZ]$|[+-]\d{2}:\d{2}$/.test(text) ? text : `${text}Z`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

const KEY_SUFFIX = '~';
const MAX_COPY = 999_999_999;
/** A stored local order key: a base of up to 36 id characters, optionally with a copy counter. */
const ORDER_KEY_PATTERN = /^[0-9A-Za-z-]{1,36}(~([1-9])([1-9][0-9]*))?$/;
function isOrderKey(value: string) {
  const match = ORDER_KEY_PATTERN.exec(value);
  return !!match && (!match[1] || Number(match[2]) === match[3].length);
}
/** The part of an order key before its suffix: what the date-rank offset comes from. */
const keyBase = (key: string) => key.split(KEY_SUFFIX, 1)[0];
/** The key of the n-th copy of a task with this base: `~` + digit count + digits, so string order is numeric order. */
function copyKey(base: string, n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_COPY) throw new Error('Too many copies of one task');
  return `${base}${KEY_SUFFIX}${String(n).length}${n}`;
}
/** The copy counter of a key with this base, or 0 for the base itself (and for anything else). */
function copyNumber(key: string, base: string) {
  if (!key.startsWith(base + KEY_SUFFIX) || !isOrderKey(key)) return 0;
  return Number(key.slice(base.length + 2));
}

/**
 * Where a synced calendar lives, stable over syncs and restores and without
 * secrets: a CalDAV calendar's address resolved against its account and
 * normalised (origin and path, one trailing slash), a subscription's feed
 * address only as a hash (it may hold an access token).
 */
function calendarSource({ provider, href, server, feedUrl }: { provider: string; href: string; server: string; feedUrl?: string | null }) {
  if (provider === 'ics') return `ics\n${hash(`feed\n${feedUrl ?? server}`)}`;
  try {
    const url = new URL(href, server || undefined);
    return `caldav\n${url.origin}${url.pathname.replace(/\/+$/, '')}/`;
  } catch {
    return `caldav\n${server}\n${href}`;
  }
}

/** A task's stable key (see the header): its provider identity when synced, else its order key (empty: its event id). */
function sortKey(row: Pick<RankedRow, 'id' | 'order_key'>, identity?: Pick<TaskIdentity, 'uid' | 'recurrenceId' | 'source'> | null) {
  if (identity?.uid) return `${hash(`key\n${identity.uid}\n${identity.recurrenceId}`)}${KEY_SUFFIX}${hash(`source\n${identity.source ?? ''}`).slice(0, 16)}`;
  return String(row.order_key || row.id);
}

function dateRank(row: RankedRow, identity?: Pick<TaskIdentity, 'uid' | 'recurrenceId' | 'source'> | null) {
  const ms = millis(Number(row.is_todo_only) ? row.created_at : row.start_time) ?? millis(row.created_at) ?? 0;
  const offset = parseInt(hash(`rank\n${keyBase(sortKey(row, identity))}`).slice(0, 8), 16) % ID_OFFSET_SPAN;
  return Math.floor(ms / 1000) * RANK_SCALE + offset;
}

/**
 * The order identity of each event: synced when its row is linked to a
 * server copy with a UID, else local by its id. A link without a server copy
 * (after a restore, before the first sync) counts as local until the sync
 * links it again. The ids are events the person may read (theirs or of a
 * calendar they reach); each person's order of them is their own.
 */
async function identities(userId: string, eventIds: readonly string[], executor: SqlExecutor = db): Promise<Map<string, TaskIdentity>> {
  const result = new Map<string, TaskIdentity>();
  // One decryption per subscription and call.
  const sources = new Map<string, string>();
  const sourceOf = (row: RowDataPacket) => {
    const cacheKey = `${row.account_id}\n${row.calendar_href ?? ''}`;
    if (!sources.has(cacheKey)) {
      let feedUrl: string | null = null;
      if (row.feed_secret) { try { feedUrl = decrypt(String(row.feed_secret)); } catch { feedUrl = null; } }
      sources.set(cacheKey, calendarSource({ provider: String(row.provider ?? ''), href: String(row.calendar_href ?? ''), server: String(row.account_server ?? ''), feedUrl }));
    }
    return sources.get(cacheKey)!;
  };
  for (let index = 0; index < eventIds.length; index += CHUNK) {
    const chunk = eventIds.slice(index, index + CHUNK);
    // Before the database has counted a newly synced calendar it may take the person's index instead, and reads all their links for each event: minutes.
    const [rows] = await executor.execute<RowDataPacket[]>(
      `SELECT e.id, o.calendar_id AS object_calendar_id, o.uid, r.recurrence_id, a.id AS account_id, a.provider,
              c.external_id AS calendar_href, COALESCE(a.base_url, a.discovery_url, '') AS account_server,
              CASE WHEN a.provider = 'ics' THEN a.encrypted_password END AS feed_secret
       FROM calendar_events e
       LEFT JOIN calendar_event_external_refs r FORCE INDEX (idx_event_refs_event) ON r.event_id = e.id AND r.user_id = e.user_id
       LEFT JOIN calendar_remote_objects o ON o.id = r.remote_object_id AND o.user_id = e.user_id
       LEFT JOIN calendar_calendars c ON c.id = o.calendar_id
       LEFT JOIN calendar_accounts a ON a.id = c.account_id
       WHERE e.id IN (${chunk.map(() => '?').join(', ')})`,
      chunk
    );
    for (const row of rows) {
      const remote = row.uid && row.object_calendar_id ? { calendarId: String(row.object_calendar_id), uid: String(row.uid), recurrenceId: String(row.recurrence_id ?? ''),
        source: sourceOf(row) } : null;
      result.set(String(row.id), identityFor(String(row.id), remote));
    }
  }
  return result;
}

/** The identity of one owned event, or null. Read it before a change that relinks the event (a move) and pass it to rekey(). */
async function identityOf(executor: SqlExecutor, userId: string, eventId: string) {
  return (await identities(userId, [eventId], executor)).get(eventId) ?? null;
}

async function handRanks(userId: string, executor: SqlExecutor) {
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT item_key, sort_rank FROM task_order WHERE user_id = ?', [userId]);
  return new Map(rows.map(row => [String(row.item_key), Number(row.sort_rank)]));
}

/** The order of ranked tasks: rank, then the stable key (contracts/tasks.ts). */
function compareRanked(a: { sort_rank: number; sort_key: string }, b: { sort_rank: number; sort_key: string }) {
  return a.sort_rank - b.sort_rank || (a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0);
}

/**
 * Adds sort_rank, sort_key and hand_ordered to each event of the user
 * (contracts/tasks.ts TaskRankFields); the stored order_key stays internal.
 */
async function attachRanks<T extends RankedRow>(userId: string, events: readonly T[], executor: SqlExecutor = db): Promise<(Omit<T, 'order_key'> & { sort_rank: number; sort_key: string; hand_ordered: boolean })[]> {
  if (!events.length) return [];
  const [ranks, ids] = await Promise.all([handRanks(userId, executor), identities(userId, events.map(event => event.id), executor)]);
  return events.map(event => {
    const identity = ids.get(event.id);
    const hand = identity ? ranks.get(identity.key) : undefined;
    const { order_key: _orderKey, ...rest } = event;
    void _orderKey;
    return { ...rest, sort_rank: hand ?? dateRank(event, identity), sort_key: sortKey(event, identity), hand_ordered: hand !== undefined };
  });
}

async function writeRank(executor: SqlExecutor, userId: string, identity: TaskIdentity, rank: number) {
  await executor.execute(
    `INSERT INTO task_order (user_id, item_key, calendar_id, event_id, remote_uid, recurrence_id, sort_rank)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE calendar_id = VALUES(calendar_id), event_id = VALUES(event_id), remote_uid = VALUES(remote_uid),
       recurrence_id = VALUES(recurrence_id), sort_rank = VALUES(sort_rank)`,
    [userId, identity.key, identity.calendarId, identity.uid ? null : identity.eventId, identity.uid, identity.recurrenceId, rank]
  );
}

const stale = () => conflict('ORDER_STALE', 'The list changed in the meantime. It has been reloaded; try again.');

function parsePosition(taskId: string, input: unknown) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null;
  const neighbour = (value: unknown) => value === null || value === undefined ? null : typeof value === 'string' && ID_PATTERN.test(value) ? value : undefined;
  const before = neighbour(body?.before);
  const after = neighbour(body?.after);
  if (!body || before === undefined || after === undefined || (!before && !after) || before === after || before === taskId || after === taskId) {
    throw badRequest('ORDER_INVALID', 'Expected { before, after }: the ids of the tasks next to the new place');
  }
  return { before, after };
}

// `count` ranks in order strictly between the bounds (null: open-ended), evenly spaced.
function spreadRanks(count: number, low: number | null, high: number | null) {
  if (low !== null && high !== null) {
    const step = Math.floor((high - low) / (count + 1));
    return Array.from({ length: count }, (_, index) => low + step * (index + 1));
  }
  if (high !== null) return Array.from({ length: count }, (_, index) => high - RANK_SCALE * (count - index));
  return Array.from({ length: count }, (_, index) => (low ?? 0) + RANK_SCALE * (index + 1));
}

/**
 * Places an open task between two open tasks the person sees next to each
 * other (`after` above it, `before` below it; either may be null at a
 * section's end). Other tasks may lie between the two in the full order
 * (other lists, other sections): the new rank only needs to be between
 * theirs. When there is no room, the tightest run around the place is spread
 * out, as few tasks as possible. Answers the changed ranks by task id.
 */
async function place(userId: string, taskId: string, input: unknown): Promise<{ ranks: Record<string, number> }> {
  if (!ID_PATTERN.test(taskId)) throw notFound('TASK_NOT_FOUND', 'Task not found');
  const { before, after } = parsePosition(taskId, input);
  const ranks = await withTransaction(async connection => {
    // One placement at a time per person: ranks are read and written together.
    await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    // The person's own tasks and those of the lists others share with them (free/busy shows no tasks).
    const { reachedCalendars } = require('./calendar-shares') as typeof import('./calendar-shares');
    const lists = [...await reachedCalendars(userId, connection)].filter(([, level]) => level !== 'freebusy' && level !== 'titles').map(([id]) => id);
    const shared = lists.length ? ` OR e.calendar_id IN (${lists.map(() => '?').join(', ')})` : '';
    const [own] = await connection.execute<RowDataPacket[]>(`SELECT e.id FROM calendar_events e WHERE e.id = ? AND (e.user_id = ?${shared})`, [taskId, userId, ...lists]);
    if (!own.length) throw notFound('TASK_NOT_FOUND', 'Task not found');
    // The open tasks: what ToDo lists (lists with ToDo on) and not done.
    const [rows] = await connection.execute<(RowDataPacket & RankedRow)[]>(
      `SELECT e.id, e.start_time, e.created_at, e.is_todo_only, e.order_key
       FROM calendar_events e LEFT JOIN calendar_calendars c ON c.id = e.calendar_id
       WHERE (e.user_id = ?${shared}) AND (e.todo_status IS NULL OR e.todo_status NOT IN ('done', 'cancelled'))
         AND (c.auto_todo_enabled = TRUE OR c.auto_todo_enabled IS NULL)`,
      [userId, ...lists]
    );
    const tasks = await attachRanks(userId, rows, connection);
    const byId = new Map(tasks.map(task => [String(task.id), task]));
    // A neighbour that is gone, done or not this person's reads the same:
    // the list the person saw is out of date.
    if (!byId.has(taskId) || (after && !byId.has(after)) || (before && !byId.has(before))) throw stale();
    const order = tasks.filter(task => task.id !== taskId).sort(compareRanked);
    const position = (id: string) => order.findIndex(task => task.id === id);
    const afterIndex = after ? position(after) : -1;
    const beforeIndex = before ? position(before) : -1;
    if (after && before && afterIndex >= beforeIndex) throw stale();

    let window: { start: number; end: number; insertAt: number };
    let assigned: number[];
    if (after && before && order[beforeIndex].sort_rank - order[afterIndex].sort_rank >= 2) {
      window = { start: afterIndex + 1, end: afterIndex + 1, insertAt: afterIndex + 1 };
      assigned = [order[afterIndex].sort_rank + Math.floor((order[beforeIndex].sort_rank - order[afterIndex].sort_rank) / 2)];
    } else if (!before) {
      window = { start: afterIndex + 1, end: afterIndex + 1, insertAt: afterIndex + 1 };
      assigned = [order[afterIndex].sort_rank + RANK_SCALE];
    } else if (!after) {
      window = { start: beforeIndex, end: beforeIndex, insertAt: beforeIndex };
      assigned = [order[beforeIndex].sort_rank - RANK_SCALE];
    } else {
      // No room: widen the run from the two neighbours until its bounds leave
      // SPREAD_GAP per task, then spread it (the moved task right after `after`).
      let start = afterIndex, end = beforeIndex + 1;
      const bounds = () => [start > 0 ? order[start - 1].sort_rank : null, end < order.length ? order[end].sort_rank : null] as const;
      for (;;) {
        const [low, high] = bounds();
        if (low === null || high === null || high - low >= (end - start + 2) * SPREAD_GAP) break;
        if (start > 0) start -= 1;
        if (end < order.length) end += 1;
      }
      window = { start, end, insertAt: afterIndex + 1 };
      const [low, high] = bounds();
      assigned = spreadRanks(end - start + 1, low, high);
    }
    if (assigned.some(rank => !Number.isSafeInteger(rank))) throw stale();

    const placed = [...order.slice(window.start, window.insertAt), byId.get(taskId)!, ...order.slice(window.insertAt, window.end)];
    const changed = placed.map((task, index) => ({ task, rank: assigned[index] })).filter(({ task, rank }) => task.id === taskId || task.sort_rank !== rank);
    const ids = await identities(userId, changed.map(({ task }) => String(task.id)), connection);
    for (const { task, rank } of changed) await writeRank(connection, userId, ids.get(String(task.id))!, rank);
    return Object.fromEntries(changed.map(({ task, rank }) => [String(task.id), rank]));
  });
  publishCalendarChanged(userId, null, 'local');
  return { ranks };
}

/**
 * Forgets a task's hand rank, so it goes back to its date's place: after a
 * date or time changed in UniHub. Pass the identity read before the change
 * when the change may relink or replace the row.
 */
async function clearRank(executor: SqlExecutor, userId: string, eventId: string, before?: TaskIdentity | null) {
  const keys = new Set([identityFor(eventId, null).key]);
  if (before) keys.add(before.key);
  const current = await identityOf(executor, userId, eventId);
  if (current) keys.add(current.key);
  await executor.execute(`DELETE FROM task_order WHERE user_id = ? AND item_key IN (${[...keys].map(() => '?').join(', ')})`, [userId, ...keys]);
}

/**
 * Carries a task's hand rank over a change of its identity (a move between
 * a UniHub list and a server calendar, or between server calendars). Call
 * inside the move's local commit, after the new link is stored, with the
 * identity read before the change.
 */
async function rekey(executor: SqlExecutor, userId: string, eventId: string, before: TaskIdentity) {
  const after = await identityOf(executor, userId, eventId);
  if (!after || after.key === before.key) return;
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT sort_rank FROM task_order WHERE user_id = ? AND item_key = ? FOR UPDATE', [userId, before.key]);
  if (!rows.length) return;
  await executor.execute('DELETE FROM task_order WHERE user_id = ? AND item_key = ?', [userId, before.key]);
  await writeRank(executor, userId, after, Number(rows[0].sort_rank));
}

/**
 * Removes the ranks of synced items whose server copy a sync verified as
 * deleted: the given UIDs of the calendar, and only when no stored server
 * copy with that UID remains. This is the only removal of a synced task's
 * rank besides removing its calendar or account. Never call it for an
 * object that is merely outside the sync window or missing from an
 * incomplete listing: its rank applies again when the item comes back. A
 * rank of an occurrence that has passed or that its series no longer has
 * stays until its object is deleted; only hand-placed occurrences have one.
 */
async function sweepRemoteRanks(executor: SqlExecutor, userId: string, calendarId: string, uids: readonly string[]) {
  const present = [...new Set(uids.filter(Boolean))];
  for (let index = 0; index < present.length; index += CHUNK) {
    const chunk = present.slice(index, index + CHUNK);
    await executor.execute(
      `DELETE t FROM task_order t
       WHERE t.user_id = ? AND t.calendar_id = ? AND t.remote_uid COLLATE utf8mb4_nopad_bin IN (${chunk.map(() => '?').join(', ')})
         AND NOT EXISTS (SELECT 1 FROM calendar_remote_objects o WHERE o.calendar_id = t.calendar_id AND o.uid = t.remote_uid COLLATE utf8mb4_nopad_bin)`,
      [userId, calendarId, ...chunk]
    );
  }
}

export { place, attachRanks, identities, identityOf, clearRank, rekey, sweepRemoteRanks, itemKey, dateRank, sortKey, compareRanked, keyBase, copyKey, copyNumber, isOrderKey, calendarSource, RANK_SCALE };
export type { TaskIdentity };
