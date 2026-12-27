import { parseISO } from 'date-fns';
import { formatEventTime, localDatetimeToIso, zonedDayTime, type CalendarCalendar, type CalendarEvent, type CalendarSubtask } from '@/lib/calendar-api';
import { t, tc } from '@/i18n';
import { formatPattern } from '@/i18n/format';

/** Whether an instant falls on today in the person's zone (by calendar day, so a midnight skipped by DST cannot shift it). */
const isToday = (iso: string, timezone: string | null, now: Date) => zonedDayTime(iso, timezone).day === zonedDayTime(now, timezone).day;

/** "28 Sep, 18:00", "Today 11:00 to 11:30", "1 Oct" for all-day tasks. */
export function taskWhen(task: Pick<CalendarEvent, 'is_todo_only' | 'all_day' | 'start_time' | 'end_time'>, timezone: string | null, now = new Date()) {
  if (task.is_todo_only) return t('No date');
  const dayLabel = isToday(task.start_time, timezone, now) ? t('Today') : formatEventTime(task.start_time, 'd MMM', timezone);
  if (task.all_day) return dayLabel;
  const start = zonedDayTime(task.start_time, timezone).time;
  const end = zonedDayTime(task.end_time, timezone).time;
  return end && end !== start ? t('{day} {start} to {end}', { day: dayLabel, start, end }) : `${dayLabel} ${start}`;
}

export const isOverdue = (task: CalendarEvent, now = Date.now()) => !task.is_todo_only && new Date(task.end_time).getTime() < now;

export type TaskSection = 'overdue' | 'today' | 'later' | 'undated';

/** The ToDo section an open task is shown in: by its date against today, or No date. */
export function taskSection(task: Pick<CalendarEvent, 'is_todo_only' | 'start_time' | 'end_time'>, timezone: string | null, now = new Date()): TaskSection {
  if (task.is_todo_only) return 'undated';
  if (new Date(task.end_time).getTime() < now.getTime()) return 'overdue';
  return isToday(task.start_time, timezone, now) ? 'today' : 'later';
}

/** The fields of a task's day: a date write sends them, and its Undo sends back what they were. */
export const DATE_FIELDS = ['is_todo_only', 'start_time', 'end_time', 'all_day', 'reminders'] as const;
export type TaskDate = Partial<Pick<CalendarEvent, typeof DATE_FIELDS[number]>>;

/**
 * A task done today: its time of day while that is still ahead, else all day
 * today, so a task from Overdue does not land there again at once. A task
 * without a date becomes all day today.
 */
export function todayFor(task: Pick<CalendarEvent, 'is_todo_only' | 'all_day' | 'start_time' | 'end_time'>, timezone: string | null, now = new Date()): TaskDate {
  const today = formatEventTime(now.toISOString(), 'yyyy-MM-dd', timezone);
  const start = new Date(localDatetimeToIso(`${today}T${formatEventTime(task.start_time, 'HH:mm', timezone)}`, timezone));
  if (!task.is_todo_only && !task.all_day && start > now) {
    const length = Math.max(0, new Date(task.end_time).getTime() - new Date(task.start_time).getTime());
    return { is_todo_only: false, all_day: false, start_time: start.toISOString(), end_time: new Date(start.getTime() + length).toISOString() };
  }
  return { is_todo_only: false, all_day: true, start_time: localDatetimeToIso(`${today}T00:00`, timezone), end_time: localDatetimeToIso(`${today}T23:59`, timezone) };
}

/** What a task or subtask is in: the three columns of a board. */
export type TaskState = 'open' | 'in_progress' | 'done';
export const STATE_LABELS: Record<TaskState, string> = { open: t('To do'), in_progress: t('In progress'), done: tc('state', 'Done') };
/** The server's words for a list that takes no assignees or due dates (400 TASK_NOT_ASSIGNABLE). */
export const TEAM_LISTS_ONLY = t('Assignees and due dates are for UniHub\'s own task lists.');

/** A changed or moved task is to do; a cancelled one is on no board. */
export const taskState = (task: Pick<CalendarEvent, 'todo_status'>): TaskState =>
  task.todo_status === 'done' ? 'done' : task.todo_status === 'in_progress' ? 'in_progress' : 'open';
export const subtaskState = (subtask: Pick<CalendarSubtask, 'state' | 'is_done'>): TaskState => subtask.state ?? (subtask.is_done ? 'done' : 'open');
/** What a click on the mark makes of a state: to do, in progress, done, and a done one opens again. */
export const NEXT_STATE: Record<TaskState, TaskState> = { open: 'in_progress', in_progress: 'done', done: 'open' };
/** A done or cancelled task: nobody takes it or a subtask of it. */
export const isClosed = (task: Pick<CalendarEvent, 'todo_status'>) => task.todo_status === 'done' || task.todo_status === 'cancelled';
const groupWork = (list: CalendarCalendar | undefined) => !!list?.group?.member && !!list.takes_assignees && !list.archived;
/** Starting it gives it to the person: an open item nobody holds on the task list of a group the person is in. */
export const startTakes = (list: CalendarCalendar | undefined, { task, subtask }: AssignedItem, me: string | undefined) =>
  !!me && !(subtask ?? task).assignee && !isClosed(task) && (subtask ? subtaskState(subtask) : taskState(task)) === 'open' && groupWork(list);
/** Why the person cannot take a task to its next state, as its greyed mark says it; undefined when they edit its list, hold it or may take it. */
export const tickRefusal = (task: CalendarEvent, list: CalendarCalendar | undefined, me: string | undefined) => {
  const level = list?.permission;
  return !level || level === 'edit' || level === 'manage' || (!!me && task.assignee?.id === me && !list.archived) || startTakes(list, { task }, me)
    ? undefined : t('Only people who can edit this list, or the person a task is given to, tick it');
};
/** Moving it from In progress back to To do frees it: the person holds it on such a list. A done item opened again stays theirs. */
export const backFrees = (list: CalendarCalendar | undefined, item: { assignee?: { id: string } | null }, from: TaskState, to: TaskState, me: string | undefined) =>
  !!me && item.assignee?.id === me && from === 'in_progress' && to === 'open' && groupWork(list);
/** The todo_status that puts a task into a state. */
export const statusFor = (state: TaskState) => state === 'open' ? null : state;

/** A project's progress, counted from the subtasks it carries; null for a task without any. */
export const progressOf = (task: Pick<CalendarEvent, 'subtasks'>) =>
  task.subtasks.length ? { done: task.subtasks.filter(subtask => subtask.is_done).length, total: task.subtasks.length } : null;

export const initialsOf = (name: string) => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase() || '?';

/** A subtask's due day ("12 Dec") and where it falls against today in the person's zone. */
export function dueDay(day: string, timezone: string | null, now = new Date()): { label: string; section: Exclude<TaskSection, 'undated'> } {
  const today = formatEventTime(now.toISOString(), 'yyyy-MM-dd', timezone);
  return { label: day === today ? t('Today') : formatPattern(parseISO(day), 'd MMM'), section: day < today ? 'overdue' : day === today ? 'today' : 'later' };
}

/** A row of "Assigned to me": a task given to the person, or a subtask given to them in its project. */
export interface AssignedItem { task: CalendarEvent; subtask?: CalendarSubtask }

/**
 * "Assigned to me": the open tasks and open subtasks given to the person, in
 * the date sections. A subtask stands by its due day; the view has no hand
 * order, so each section reads in date order.
 */
export function assignedTo(tasks: readonly CalendarEvent[], me: string | undefined, timezone: string | null, now = new Date()): Record<TaskSection, AssignedItem[]> {
  const sections: Record<TaskSection, AssignedItem[]> = { overdue: [], today: [], later: [], undated: [] };
  if (!me) return sections;
  for (const task of orderTasks(tasks.filter(task => task.todo_status !== 'done' && task.todo_status !== 'cancelled'))) {
    if (task.assignee?.id === me) sections[taskSection(task, timezone, now)].push({ task });
    for (const subtask of task.subtasks) {
      if (subtask.assignee?.id === me && !subtask.is_done) sections[subtask.due_date ? dueDay(subtask.due_date, timezone, now).section : 'undated'].push({ task, subtask });
    }
  }
  const when = ({ task, subtask }: AssignedItem) => subtask ? subtask.due_date ?? '' : task.is_todo_only ? '' : task.start_time;
  for (const items of Object.values(sections)) items.sort((a, b) => when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0);
  return sections;
}

/**
 * ToDo's tasks: an open repeating item shows once in "Later", at its next
 * date; ticking that date brings the one after it. Overdue and today's dates
 * all stay, and the calendar still shows every date.
 */
export function onceInLater<T extends Pick<CalendarEvent, 'calendar_id' | 'series_key' | 'todo_status' | 'is_todo_only' | 'start_time' | 'end_time'>>(tasks: readonly T[], timezone: string | null, now = new Date()): T[] {
  const later = (task: T) => !!task.series_key && task.todo_status !== 'done' && task.todo_status !== 'cancelled' && taskSection(task, timezone, now) === 'later';
  // One series per calendar: a synced invitation can sit in two of a person's calendars under one UID.
  const key = (task: T) => `${task.calendar_id}:${task.series_key}`;
  const next = new Map<string, T>();
  for (const task of tasks) {
    if (!later(task)) continue;
    const first = next.get(key(task));
    if (!first || Date.parse(task.start_time) < Date.parse(first.start_time)) next.set(key(task), task);
  }
  return tasks.filter(task => !later(task) || next.get(key(task)) === task);
}

/** The name of the list a task is being moved to, for the "Moving to…" marker; null when no move waits on the person. */
export function movingTo(task: Pick<CalendarEvent, 'move_pending'>, calendars: readonly Pick<CalendarCalendar, 'id' | 'name'>[]): string | null {
  const pending = task.move_pending;
  if (pending?.state !== 'creating') return null;
  return calendars.find(calendar => calendar.id === pending.target_calendar_id)?.name ?? t('another list');
}

// The server's rank scale (api/src/services/task-order.ts RANK_SCALE): one
// second of start time spans this many ranks. A task from an older answer or
// snapshot without a rank gets one from its date on the same scale, so a
// mixed list still reads in date order.
const RANK_SCALE = 32768;

type Ranked = Pick<CalendarEvent, 'id' | 'start_time' | 'created_at' | 'is_todo_only'> & Partial<Pick<CalendarEvent, 'sort_rank' | 'sort_key'>>;

/** Where a task stands: its rank from the server, else a rank from its date (its creation for a task without a date). */
export function effectiveRank(task: Ranked) {
  if (typeof task.sort_rank === 'number' && Number.isFinite(task.sort_rank)) return task.sort_rank;
  const ms = new Date(task.is_todo_only ? task.created_at : task.start_time).getTime();
  return Math.floor((Number.isNaN(ms) ? 0 : ms) / 1000) * RANK_SCALE;
}

// The tiebreak for equal ranks is the server's sort_key (contracts/tasks.ts),
// compared as plain strings; it is never derived here. An old snapshot or an
// answer from an older server has none, and the id stands in.
const tiebreak = (task: Ranked) => task.sort_key ?? task.id;
const byKey = (a: Ranked, b: Ranked) => {
  const x = tiebreak(a), y = tiebreak(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * The person's order of tasks: by rank, equal ranks by sort_key, as the
 * server orders them. ToDo applies it within each date section and Today to
 * its list; a task never placed by hand stays at its date's place.
 */
export function orderTasks<T extends Ranked>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => effectiveRank(a) - effectiveRank(b) || byKey(a, b));
}

/**
 * A rank that sorts strictly between two neighbours until the server answers
 * with the rank it stored: the midpoint, or one step past the end. Ranks are
 * only compared, so a fraction is fine in the browser.
 */
export function rankBetween(after: Ranked | null, before: Ranked | null) {
  if (after && before) return (effectiveRank(after) + effectiveRank(before)) / 2;
  if (after) return effectiveRank(after) + 1;
  if (before) return effectiveRank(before) - 1;
  return 0;
}

// The least step between two cache ranks that still differs at the size of a
// rank (seconds × 32768 ≈ 6e13, where a double resolves 1/128).
const TIE_STEP = 1 / 32;

/**
 * The ranks the cache shows while a placement is in flight: the moved task
 * gets a rank between its neighbours, and a tied run around it is nudged by
 * a fraction so the section reads in the requested order, whatever the
 * tiebreak (sort_key) would say.
 * Only the browser sees these; the server answers with the ranks it stored,
 * and the lists are fetched again once no placement is pending.
 */
export function optimisticRanks<T extends Ranked>(order: readonly T[], movedId: string): Record<string, number> {
  const at = order.findIndex(task => task.id === movedId);
  const ranks: Record<string, number> = {};
  const rankOf = (task: T) => ranks[task.id] ?? effectiveRank(task);
  if (at !== -1) ranks[movedId] = rankBetween(order[at - 1] ?? null, order[at + 1] ?? null);
  let last = -Infinity;
  for (const task of order) {
    let rank = rankOf(task);
    if (rank <= last) { rank = last + TIE_STEP; ranks[task.id] = rank; }
    last = rank;
  }
  return ranks;
}

/**
 * The neighbours a task gets when it moves to `index` within its section
 * (`after` just above it, `before` just below), as PUT …/position expects.
 */
export function neighboursAt<T extends { id: string }>(section: readonly T[], taskId: string, index: number): { after: T | null; before: T | null } {
  const others = section.filter(task => task.id !== taskId);
  const at = Math.max(0, Math.min(index, others.length));
  return { after: others[at - 1] ?? null, before: others[at] ?? null };
}

/** The reason a list cannot take a new item, in the words the chooser shows; null when it can. */
export function listRefusal(calendar: CalendarCalendar, { undated, planned = false }: { undated: boolean; planned?: boolean }): string | null {
  if (calendar.write_block === 'read_only') return t('Read-only');
  if (calendar.write_block === 'sync_paused') return t('Sync is paused');
  if (undated && !calendar.takes_undated_tasks) return t('Tasks without a date stay in UniHub');
  if (planned && (calendar.account_provider ?? 'local') !== 'local') return t('Assigned and planned tasks stay in UniHub\'s lists');
  return null;
}

/** Why a task cannot lose its date, in the words its menu shows; null when it can. A date of a repeating task is one the server keeps. */
export const undatedRefusal = (task: Pick<CalendarEvent, 'series_key'>, list?: CalendarCalendar) =>
  task.series_key ? t('A repeating task keeps its date') : list ? listRefusal(list, { undated: true }) : null;

/** A task the server keeps in UniHub's lists (409 TASK_PLANNED): given to someone, or with a subtask given to someone or with a due day. */
export const isPlanned = (task: Pick<CalendarEvent, 'assignee' | 'subtasks'>) => !!task.assignee || task.subtasks.some(subtask => subtask.assignee || subtask.due_date);

/**
 * The list new tasks go to: the one the server marks (the default setting or
 * UniHub's fallback). An answer from an older server marks nothing; then the
 * first of the person's own lists shown in ToDo stands in.
 */
export function defaultTaskList(calendars: readonly CalendarCalendar[]) {
  return calendars.find(calendar => calendar.default_for_tasks)
    ?? calendars.find(calendar => calendar.takes_undated_tasks && calendar.auto_todo_enabled)
    ?? calendars.find(calendar => calendar.takes_undated_tasks)
    ?? null;
}

/** The calendar new events go to: the server's mark, else the first writable calendar. */
export function defaultEventCalendar(calendars: readonly CalendarCalendar[]) {
  return calendars.find(calendar => calendar.default_for_events)
    ?? calendars.find(calendar => !calendar.write_block)
    ?? null;
}

/** The name of a calendar's account as the chooser groups it: the person's own UniHub, the server account, or whose calendar it is. */
export function accountLabel(calendar: Pick<CalendarCalendar, 'account_provider' | 'account_display_name' | 'account_email' | 'owner_kind' | 'owner' | 'group'>) {
  if (calendar.owner_kind === 'group') return calendar.group?.name || 'A group';
  if (calendar.owner_kind === 'organisation') return t('Organisation');
  if (calendar.owner) return calendar.owner.full_name || calendar.owner.email;
  if ((calendar.account_provider ?? 'local') === 'local') return t('On this UniHub');
  return calendar.account_display_name || calendar.account_email || t('Calendar server');
}

/** Calendars grouped by account, in the order the server lists them (oldest account first). */
export function groupByAccount<T extends CalendarCalendar>(calendars: readonly T[]) {
  const groups = new Map<string, { label: string; calendars: T[] }>();
  for (const calendar of calendars) {
    // A group's or the organisation's calendar has no account: its label stands in.
    const key = calendar.account_id ?? accountLabel(calendar);
    const group = groups.get(key) ?? { label: accountLabel(calendar), calendars: [] };
    group.calendars.push(calendar);
    groups.set(key, group);
  }
  return [...groups.values()];
}
