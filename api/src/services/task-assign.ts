import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { AssigneeCandidatesResponse, TaskAssignee } from '../contracts/tasks';

import { membershipOf } from './groups';
import { db } from '../state';
import { badRequest, conflict, forbidden, notFound } from '../http/errors';
import { log, requestOrigin } from '../log';
import { withTransaction } from './transactions';
import { accessLevel, reachCandidates } from './access';
import { isModuleEnabled } from './module-settings';
import {
  assertCalendar, atLeast, afterEventWrite, calendarRow, eventTarget, giveShare, levelOn, lockAssigneeWrite, lockEventWrite, peopleReaching, reachedEvent, reachesAnyone,
} from './calendar-shares';
import { getCalendarEventWithSubtasks } from './calendar';
import { withSeriesDetail } from './calendar-series';

// Team tasks: a task or a checklist point given to one person who reads its
// list. Giving needs what changing the item needs (edit, or contribute on a
// point one added); the person it is given to may change its state and hand
// it back, nothing else. Nothing is rewritten when someone loses access:
// every read and every notice asks the access service again.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STATES = ['open', 'in_progress', 'done'] as const;
type PointState = typeof STATES[number];
type Notice = 'assigned' | 'done' | 'handed_back';

const notAssignable = () => badRequest('TASK_NOT_ASSIGNABLE', "Assignees and due dates are for UniHub's own task lists.");

/** One of UniHub's own lists with tasks on: the only lists that take assignees and due dates. */
async function takesAssignees(calendarId: string | null, executor: SqlExecutor = db) {
  if (!calendarId) return false;
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT auto_todo_enabled FROM calendar_calendars WHERE id = ?', [calendarId]);
  return !!row && !!Number(row.auto_todo_enabled) && (await calendarRow(calendarId, executor)).shareable;
}
async function assertTeamList(calendarId: string | null, executor: SqlExecutor) {
  if (!await takesAssignees(calendarId, executor)) throw notAssignable();
}

/** Whether the person reads the list now: active, Calendar on, read or more. */
async function seesList(personId: string, calendarId: string, executor: SqlExecutor = db) {
  const level = await accessLevel(personId, { kind: 'calendar', id: calendarId }, executor);
  return !!level && atLeast(level, 'read') && await isModuleEnabled(personId, 'calendar', executor);
}

type Assigned = { assignee_id?: unknown; assigned_by?: unknown };
/** Each item's and point's assignee with whether they still read its list, and who gave it. */
async function attachAssignees<T extends { calendar_id: string | null; subtasks: object[] }>(events: T[], executor: SqlExecutor = db): Promise<T[]> {
  const items = events.flatMap(event => [event, ...event.subtasks].map(item => [item as Assigned, event.calendar_id] as const));
  const ids = [...new Set(items.flatMap(([item]) => [item.assignee_id, item.assigned_by]).filter((id): id is string => typeof id === 'string'))];
  const [rows] = ids.length ? await executor.execute<RowDataPacket[]>(`SELECT id, COALESCE(full_name, email) AS name FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`, ids) : [[]];
  const names = new Map(rows.map(row => [String(row.id), String(row.name)]));
  const sees = new Map<string, boolean>();
  for (const [item, calendarId] of items) {
    const id = typeof item.assignee_id === 'string' ? item.assignee_id : null;
    const key = `${calendarId}:${id}`;
    if (id && calendarId && !sees.has(key)) sees.set(key, await seesList(id, calendarId, executor));
    const assignee: TaskAssignee | null = id ? { id, name: names.get(id) ?? '', sees: sees.get(key) ?? false } : null;
    Object.assign(item, { assignee, assigned_by_name: typeof item.assigned_by === 'string' ? names.get(item.assigned_by) ?? null : null });
  }
  return events;
}

/**
 * Inside the write's transaction: the person may be given an item of this
 * list. With `share`, someone who cannot read it yet gets a contribute share
 * first (the share dialog's own checks: manage, a UniHub list, reach).
 */
async function assertAssignable(cx: SqlExecutor, userId: string, calendarId: string, personId: string, share: boolean) {
  const [[person]] = await cx.execute<RowDataPacket[]>('SELECT id FROM users WHERE id = ? AND is_active = TRUE', [personId]);
  if (!person) throw notFound('USER_NOT_FOUND', 'User not found');
  if (!await isModuleEnabled(personId, 'calendar', cx)) throw conflict('ASSIGNEE_UNAVAILABLE', 'Calendar and ToDo are off for this person.');
  if (await seesList(personId, calendarId, cx)) return;
  if (share) {
    await giveShare(cx, userId, calendarId, { kind: 'user', id: personId }, 'contribute');
    if (await seesList(personId, calendarId, cx)) return;
  }
  const canShare = (await levelOn(userId, calendarId, cx)) === 'manage';
  throw conflict('ASSIGNEE_CANNOT_SEE', canShare ? 'This person cannot see the list yet. Share it with them to give them the task.'
    : "This person cannot see the list. Ask its owner to share it with them.", { can_share: canShare });
}

function assigneeInput(body: Record<string, unknown>) {
  const id = body.assignee_id;
  if (id !== null && (typeof id !== 'string' || !UUID.test(id))) throw badRequest('INVALID_INPUT', 'assignee_id is a person\'s id or null.');
  if (body.share !== undefined && body.share !== 'contribute') throw badRequest('INVALID_INPUT', "share is 'contribute' or left out.");
  if (body.if_free !== undefined && (body.if_free !== true || id === null || body.claim !== undefined)) throw badRequest('INVALID_INPUT', 'if_free is true with a person to give the item to only.');
  return { assigneeId: id === null ? null : id.toLowerCase(), share: body.share === 'contribute', ifFree: body.if_free === true };
}

/**
 * A gift sent with `if_free: true` (a board's free item given or taken), in its transaction after the item's row is
 * locked: it goes through only while nobody else holds the item and it is not closed; anything else refuses the whole write.
 */
function assertStillFree(holder: unknown, next: string | null, closed: boolean) {
  if (holder ? holder !== next : closed) throw conflict('TASK_UNAVAILABLE', 'This task has been taken or closed. Refresh the board.');
}

/** After the change committed. Failures only lose the notice. */
async function tell(notice: Notice, recipient: string | null, actorId: string, eventId: string, subtaskId: string | null = null) {
  if (!recipient || recipient === actorId) return;
  const item = subtaskId ?? eventId;
  const bucket = Math.floor(Date.now() / 600000);
  try {
    const { enqueueFromSource } = require('./notifications') as typeof import('./notifications');
    await withTransaction(cx => enqueueFromSource({ kind: 'task-assigned', userId: recipient, sourceId: eventId,
      dedupeKey: notice === 'assigned' ? `task-assigned:${item}:${recipient}:${bucket}` : `task-${notice === 'done' ? 'done' : 'handed-back'}:${item}:${bucket}`,
      url: `/todo?${notice === 'assigned' ? 'view=assigned&' : ''}task=${encodeURIComponent(eventId)}`, data: { notice, actorId, subtaskId, ...(requestOrigin()?.source === 'ai' ? { ai: true } : {}) } }, cx));
  } catch (error) {
    log.error('calendar', 'Task notice failed', error);
  }
}

/** What a notice says, while its recipient still reads the list (and, given, is still its assignee); null otherwise. */
async function taskNotice(userId: string, eventId: string, cx: SqlExecutor, payload: Record<string, unknown>) {
  const subtaskId = typeof payload.subtaskId === 'string' ? payload.subtaskId : null;
  const [[row]] = await cx.execute<RowDataPacket[]>(`SELECT e.title, e.calendar_id, e.assignee_id, s.title AS point, s.assignee_id AS point_assignee, COALESCE(u.full_name, u.email) AS actor
    FROM calendar_events e LEFT JOIN calendar_event_subtasks s ON s.id = ? AND s.event_id = e.id LEFT JOIN users u ON u.id = ? WHERE e.id = ?`,
  [subtaskId, typeof payload.actorId === 'string' ? payload.actorId : null, eventId]);
  if (!row?.calendar_id || (subtaskId && row.point == null) || !await seesList(userId, String(row.calendar_id), cx)) return null;
  if (payload.notice === 'assigned' && (subtaskId ? row.point_assignee : row.assignee_id) !== userId) return null;
  return { calendar_id: String(row.calendar_id), notice: String(payload.notice) as Notice, actor: String(row.actor ?? 'Someone'),
    title: subtaskId ? `${row.point} in ${row.title}` : String(row.title ?? '') };
}

const answer = async (userId: string, eventId: string) => withSeriesDetail(await getCalendarEventWithSubtasks(userId, eventId) ?? await reachedEvent(userId, eventId));

/**
 * PUT /api/calendar/events/:id/assignee: gives, changes or clears the task's
 * assignee (edit); its assignee may clear it below edit (hand it back).
 */
async function assignTask(userId: string, eventId: string, body: Record<string, unknown>) {
  const { assigneeId, share, ifFree } = assigneeInput(body);
  const target = await eventTarget(userId, eventId);
  if (!target) throw notFound('TASK_NOT_FOUND', 'Task not found');
  const calendarId = target.event.calendar_id ?? null;
  const level = target.own ? 'manage' : await levelOn(userId, String(calendarId));
  const before = await withTransaction(async cx => {
    if (assigneeId && share && calendarId && !await seesList(assigneeId, calendarId, cx)) await giveShare(cx, userId, calendarId, { kind: 'user', id: assigneeId }, 'contribute');
    const editor = !!level && atLeast(level, 'edit');
    const locked = editor ? await lockEventWrite(cx, userId, eventId, target.ownerId, 'edit', calendarId) : await lockAssigneeWrite(cx, userId, eventId, target.ownerId, calendarId);
    if (!locked) throw notFound('TASK_NOT_FOUND', 'Task not found');
    const row = locked.event as typeof locked.event & { assignee_id: string | null; assigned_by: string | null };
    if (body.claim === true) {
      const groupId = calendarId && (await calendarRow(calendarId, cx)).groupId;
      if (!groupId || share || assigneeId !== userId || !await membershipOf(groupId, userId, cx)) {
        throw forbidden('CALENDAR_FORBIDDEN', 'Only group members can claim their own work.');
      }
      if (row.assignee_id === userId) return null;
      if (row.assignee_id || row.todo_status === 'done' || row.todo_status === 'cancelled') {
        throw conflict('TASK_UNAVAILABLE', 'This task has been taken or closed. Refresh the board.');
      }
    } else if (!editor && (assigneeId !== null || row.assignee_id !== userId)) throw forbidden('CALENDAR_FORBIDDEN', 'You cannot change this calendar.');
    if (ifFree) assertStillFree(row.assignee_id, assigneeId, row.todo_status === 'done' || row.todo_status === 'cancelled');
    if (row.assignee_id === assigneeId) return null;
    if (assigneeId) {
      await assertTeamList(calendarId, cx);
      await assertAssignable(cx, userId, calendarId!, assigneeId, share);
    }
    await cx.execute('UPDATE calendar_events SET assignee_id = ?, assigned_by = ? WHERE id = ? AND user_id <=> ?', [assigneeId, assigneeId && userId, eventId, target.ownerId]);
    return row;
  });
  if (before) {
    const [notice, recipient]: [Notice, string | null] = assigneeId ? ['assigned', assigneeId] : ['handed_back', before.assignee_id === userId ? before.assigned_by : null];
    await afterEventWrite(userId, calendarId, { eventId, seriesKey: (target.event.series_id as string | null) ?? null, action: 'changed', notified: recipient });
    await tell(notice, recipient, userId, eventId);
  }
  return { event: await answer(userId, eventId) };
}

/**
 * A start sent with `claim: true` (a circle starting a free item), in its transaction after
 * the item's row is locked: a member of the list's group takes an open item
 * of the group's task list that nobody else holds; anything else refuses the
 * whole write. Answers whether the assignee changes.
 */
async function takesOnStart(cx: SqlExecutor, userId: string, calendarId: string | null, holder: unknown, closed: boolean) {
  const groupId = calendarId && (await calendarRow(calendarId, cx)).groupId;
  const member = !!groupId && await takesAssignees(calendarId, cx) && !!await membershipOf(groupId, userId, cx);
  if (!member || closed || (holder && holder !== userId)) throw conflict('TASK_UNAVAILABLE', 'This task has been taken or closed. Refresh the board.');
  return holder !== userId;
}

/** A release (moving an item back to To do) frees only the caller's own item in progress; anything else refuses the whole write. */
function releases(userId: string, holder: unknown, inProgress: boolean) {
  if (holder !== userId || !inProgress) throw conflict('TASK_UNAVAILABLE', 'This task has been taken or closed. Refresh the board.');
  return true;
}

/** The team fields of a point write, checked; undefined where the body leaves a field out. */
function pointInput(body: Record<string, unknown>) {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  if (has('state') && !STATES.includes(body.state as PointState)) throw badRequest('INVALID_INPUT', "state is 'open', 'in_progress' or 'done'.");
  if (has('due_date') && body.due_date !== null && (typeof body.due_date !== 'string' || !DAY.test(body.due_date) || Number.isNaN(Date.parse(body.due_date)))) {
    throw badRequest('INVALID_INPUT', 'due_date is a day written YYYY-MM-DD, or null.');
  }
  if (has('claim') && (body.claim !== true || body.state !== 'in_progress' || has('assignee_id'))) throw badRequest('INVALID_INPUT', "claim is true with state 'in_progress' only.");
  if (has('release') && (body.release !== true || body.state !== 'open' || has('assignee_id'))) throw badRequest('INVALID_INPUT', "release is true with state 'open' only.");
  if (has('if_free') && !has('assignee_id')) throw badRequest('INVALID_INPUT', 'if_free is true with a person to give the item to only.');
  return {
    claim: body.claim === true,
    release: body.release === true,
    assignee: has('assignee_id') ? assigneeInput(body) : undefined,
    due: has('due_date') ? body.due_date as string | null : undefined,
    // is_done alone keeps working for older pages: done, or not done without touching In progress.
    state: has('state') ? body.state as PointState : has('is_done') ? (body.is_done ? 'done' : 'undone') : undefined,
  };
}
type PointInput = ReturnType<typeof pointInput>;

/**
 * In a point write's transaction, after its row is locked: the SET parts for
 * its state, due day and assignee. `author`: the caller may change the point
 * (edit, or contribute on a point they added); otherwise only its assignee
 * changes its state or hands it back. A point that starts starts its task
 * (`point` carries its event_id and user_id). A point of a done or cancelled
 * `task` is closed with it: nobody takes it. Answers who is to be told what.
 */
async function pointChanges(cx: SqlExecutor, userId: string, calendarId: string | null, task: Record<string, unknown>, point: Record<string, unknown>, input: PointInput, author: boolean) {
  const closed = !!Number(point.is_done) || task.todo_status === 'done' || task.todo_status === 'cancelled';
  // A claim takes the point (its task stays unassigned); a release frees the caller's own point in progress. Either refuses all of the write otherwise.
  const takes = input.claim && await takesOnStart(cx, userId, calendarId, point.assignee_id, closed);
  const frees = input.release && releases(userId, point.assignee_id, !!Number(point.in_progress));
  const assignee = (point.assignee_id === userId || takes) && !author;
  if (!author && (!assignee || input.due !== undefined || (input.assignee && input.assignee.assigneeId !== null))) return null;
  if (input.assignee?.ifFree) assertStillFree(point.assignee_id, input.assignee.assigneeId, closed);
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  const notices: [Notice, string | null][] = [];
  if ((input.due ?? null) !== null || input.assignee?.assigneeId) await assertTeamList(calendarId, cx);
  // A done or cancelled task stays as it is.
  if (input.state === 'in_progress' && !Number(point.in_progress)) {
    await cx.execute(`UPDATE calendar_events SET todo_status = 'in_progress', done_at = NULL
      WHERE id = ? AND user_id <=> ? AND (todo_status IS NULL OR todo_status NOT IN ('done', 'in_progress', 'cancelled'))`, [point.event_id as string, point.user_id as string | null]);
  }
  if (input.state === 'undone') sets.push('is_done = 0');
  else if (input.state) {
    sets.push('is_done = ?', 'in_progress = ?');
    params.push(Number(input.state === 'done'), Number(input.state === 'in_progress'));
    if (input.state === 'done' && !Number(point.is_done)) notices.push(['done', point.assigned_by as string | null]);
  }
  if (input.due !== undefined) { sets.push('due_date = ?'); params.push(input.due); }
  if (takes) { sets.push('assignee_id = ?', 'assigned_by = ?'); params.push(userId, userId); }
  if (frees) { sets.push('assignee_id = NULL', 'assigned_by = NULL'); notices.push(['handed_back', point.assigned_by as string | null]); }
  const next = input.assignee?.assigneeId;
  if (input.assignee && next !== point.assignee_id) {
    if (next) await assertAssignable(cx, userId, calendarId!, next, input.assignee.share);
    sets.push('assignee_id = ?', 'assigned_by = ?');
    params.push(next ?? null, next ? userId : null);
    if (next) notices.push(['assigned', next]);
    else if (point.assignee_id === userId) notices.push(['handed_back', point.assigned_by as string | null]);
  }
  return { sets, params, notices: notices.filter(([, recipient]) => recipient) as [Notice, string][] };
}

/** Before a point write's transaction: someone not yet reading the list is shared it first, so the share's lock comes before the calendar's guard. */
async function sharePointFirst(cx: SqlExecutor, userId: string, calendarId: string | null, input: PointInput) {
  const next = input.assignee?.assigneeId;
  if (next && input.assignee!.share && calendarId && !await seesList(next, calendarId, cx)) await giveShare(cx, userId, calendarId, { kind: 'user', id: next }, 'contribute');
}

/** GET /api/calendar/calendars/:id/assignees?q= (contribute): who can be given its items now; with a search text, people in reach who cannot see it yet. */
async function assigneeCandidates(userId: string, calendarId: string, query: string): Promise<AssigneeCandidatesResponse> {
  const level = await assertCalendar(userId, calendarId, 'contribute');
  await assertTeamList(calendarId, db);
  const needle = query.trim().toLowerCase();
  const reaching = await peopleReaching(calendarId);
  const [rows] = reaching.length ? await db.execute<RowDataPacket[]>(`SELECT id, full_name, email FROM users WHERE id IN (${reaching.map(() => '?').join(', ')}) ORDER BY full_name, email`, reaching) : [[]];
  const people: AssigneeCandidatesResponse['people'] = [];
  for (const row of rows) {
    const person = { id: String(row.id), full_name: row.full_name ?? null, email: String(row.email) };
    if (`${person.full_name ?? ''} ${person.email}`.toLowerCase().includes(needle) && await seesList(person.id, calendarId)) people.push({ ...person, sees: true, offer: null });
  }
  if (!needle) return { people };
  const seen = new Set(people.map(person => person.id));
  const offer = level === 'manage' ? 'share' : 'ask_owner';
  for (const person of (await reachCandidates(userId, query, 'calendars.manage', { wide: await reachesAnyone(userId) })).people) {
    if (!seen.has(person.id) && person.id !== userId && await isModuleEnabled(person.id, 'calendar') && !await seesList(person.id, calendarId)) people.push({ ...person, sees: false, offer });
  }
  return { people };
}

export { takesAssignees, assertTeamList, seesList, attachAssignees, assignTask, takesOnStart, releases, pointInput, pointChanges, sharePointFirst, assigneeCandidates, tell, taskNotice };
export type { Notice, PointInput };
