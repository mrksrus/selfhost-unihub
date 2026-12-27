import { useContext } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { undoNotice } from '@/components/ui/undo-notice';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { calendarApi, calendarQueryKeys, writeRefusal, type CalendarCalendar, type CalendarEvent, type CalendarSubtask, type NewCalendarEvent, type SubtaskUpdate, type TaskAssignee, type TaskMove, type TaskMoveCancelled } from '@/lib/calendar-api';
import { useSessionScope } from '@/lib/session-scope';
import { DATE_FIELDS, STATE_LABELS, backFrees, neighboursAt, startTakes, statusFor, subtaskState, taskState, todayFor, type AssignedItem, type TaskDate, type TaskState } from '@/lib/tasks';
import { MOVE_DEADLINE_MS, cancelledMoveNotice, confirmedFields, isCurrentWrite, issueWrite, markDeleted, queueTaskWrite, refreshTasks, subtaskKey, taskKey, writeTaskFields, writeTaskRanks, writeTaskSubtasks } from '@/lib/task-order-queue';
import { lower, t } from '@/i18n';

export type NewTask = NewCalendarEvent;

// Every reply writes only the fields its request changed, and only while no
// newer write for the task or subtask was issued (task-order-queue.ts).
// A status reply confirms the status; the times and the place only when the
// request set a time (a new date returns the task to its date's place, D31).
const STATUS_FIELDS = ['todo_status', 'done_at', 'updated_at'] as const;
const TIME_FIELDS = ['start_time', 'end_time', 'sort_rank', 'sort_key', 'hand_ordered'] as const;
const MOVE_FIELDS = ['calendar_id', 'move_pending', 'updated_at'] as const;
const ASSIGN_FIELDS = ['assignee', 'assigned_by_name', 'updated_at'] as const;

/** The person an item is given to, as a picker or a board column names them. */
export type AssignTo = Pick<TaskAssignee, 'id' | 'name'> | null;
const shownAssignee = (person: AssignTo) => person && { ...person, sees: true };
const replaceSubtask = (subtasks: readonly CalendarSubtask[], subtask: CalendarSubtask) =>
  subtasks.map(known => known.id === subtask.id ? { ...known, ...subtask } : known);

/**
 * Where a task goes: between the two tasks shown next to it, either null at a
 * section's end, and the section in its new order (for the optimistic view).
 */
export interface TaskPlacement { id: string; after: CalendarEvent | null; before: CalendarEvent | null; order: readonly CalendarEvent[]; section: SectionIdentity }

/**
 * The section a placement was made in: its key and how a task's section is
 * told from its fields, so a task that lands in another section meanwhile
 * (a date change, a tick) is no longer placed by it.
 */
export interface SectionIdentity { key: string; of: (task: CalendarEvent) => string }

/**
 * Every change to a task, with its feedback. Tasks are calendar events, so the
 * same writes and invalidation apply wherever tasks are shown (ToDo, Today).
 *
 * Ordering writes (placements, subtask orders, moves) go through one queue
 * per session (task-order-queue.ts): the change shows at once, one request is
 * in flight at a time, nothing is rolled back, and the lists are fetched
 * again once the queue is empty. Other writes show their confirmed answer in
 * the cache at once; only their list refresh waits for that moment.
 */
export function useTaskActions() {
  const client = useQueryClient();
  const scope = useSessionScope();
  const { toast } = useToast();
  const user = useContext(AuthContext)?.user;
  // A claim shows the person at once; the answer brings their name as the server has it.
  const meShown = (): TaskAssignee | null => user ? { id: user.id, name: user.full_name || user.email, sees: true } : null;
  const refresh = () => refreshTasks(client);
  const issueTask = ({ id }: { id: string }) => ({ sequence: issueWrite(client, taskKey(id)) });
  // A write the server refused with a reason (still being moved, changed on
  // the server, a stale list) is a plain notice, not a failure; a reason that
  // needs the current lists reloads them first.
  const failed = (title: string) => (error: Error) => {
    const refusal = writeRefusal(error);
    if (refusal?.reload) refresh();
    toast(refusal ? { title: refusal.title, description: refusal.description } : { title, description: error.message, variant: 'destructive' });
  };
  /** A drop whose item changed hands while it was held: nothing is sent, and the board is fetched again. */
  const changed = () => { refresh(); toast({ title: t('Changed in the meantime'), description: t('Who has this item changed while you were moving it. Nothing was changed.') }); };
  // A state or an assignee shows at once (a card lands where it was dropped);
  // a refusal puts back what was there, unless a newer write touched the task.
  const showTask = (id: string, shown: Partial<CalendarEvent>) => {
    const sequence = issueWrite(client, taskKey(id));
    const known = cachedTask(id);
    writeTaskFields(client, id, shown);
    // An answer from an older server lacks a field: nothing (null) was there.
    return { sequence, before: known && Object.fromEntries(Object.keys(shown).map(key => [key, known[key as keyof CalendarEvent] ?? null])) as Partial<CalendarEvent> };
  };
  const cachedTask = (id: string) => client.getQueriesData<CalendarEvent[]>({ queryKey: calendarQueryKeys.all }).flatMap(([, events]) => events ?? []).find(task => task.id === id);
  const dateOf = (task: Partial<CalendarEvent>): TaskDate => Object.fromEntries(DATE_FIELDS.filter(key => key in task).map(key => [key, task[key]]));
  const refused = (title: string) => (error: Error, { id }: { id: string }, context?: { sequence: number; before?: Partial<CalendarEvent> }) => {
    if (context?.before && isCurrentWrite(client, taskKey(id), context.sequence)) writeTaskFields(client, id, context.before);
    // What was there may itself be a click not answered yet: the lists say where the task is.
    refresh();
    failed(title)(error);
  };

  const create = useMutation({
    mutationFn: (task: NewTask) => calendarApi.createEvent(task),
    onSuccess: () => { refresh(); toast({ title: t('Task created') }); },
    onError: failed(t('Could not create the task')),
  });

  // Editing an open task marks it as changed, so its history shows it moved on from the original plan; the server leaves any other state as it is.
  const update = useSessionMutation({
    mutationFn: async ({ id, update }: { id: string; update: Partial<CalendarEvent> }) => {
      await calendarApi.updateEvent(id, update);
      return calendarApi.updateTodoStatus(id, { todo_status: 'changed' });
    },
    onMutate: issueTask,
    onSuccess: (event, { id, update }, { sequence }) => {
      const changed = Object.keys(update) as (keyof CalendarEvent)[];
      if (isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(event, [...changed, ...STATUS_FIELDS, ...(changed.includes('start_time') ? TIME_FIELDS : [])]));
      refresh();
      toast({ title: t('Task updated') });
    },
    onError: failed(t('Could not update the task')),
  });

  // One state change after the other: sent in parallel, a slower earlier click could arrive last and be kept.
  const setStatus = useSessionMutation({
    scope: { id: 'task-state' },
    // claim and release (moveItem): the server takes the person's change of assignee whole or refuses it (409 TASK_UNAVAILABLE) without a change.
    mutationFn: ({ id, todo_status, start_time, end_time, claim, release }: { id: string; todo_status: CalendarEvent['todo_status']; start_time?: string; end_time?: string; undoing?: boolean; claim?: true; release?: true }) =>
      calendarApi.updateTodoStatus(id, { todo_status, start_time, end_time, claim, release }),
    // To do, In progress and Done show at once, with the person a claim or a release gives it to; a cancellation or a new time waits for the answer.
    onMutate: ({ id, todo_status, start_time, claim, release }): { sequence: number; before?: Partial<CalendarEvent>; earlier?: CalendarEvent } => ({ earlier: cachedTask(id), ...(start_time || (todo_status && todo_status !== 'done' && todo_status !== 'in_progress')
      ? issueTask({ id }) : showTask(id, { todo_status, done_at: todo_status === 'done' ? new Date().toISOString() : null, ...(claim || release ? { assignee: claim ? meShown() : null } : {}) })) }),
    onSuccess: (event, { id, todo_status, start_time, end_time, undoing, claim, release }, { sequence, earlier }) => {
      if (isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(event, [...STATUS_FIELDS, ...(start_time || end_time ? TIME_FIELDS : []), ...(claim || release ? ASSIGN_FIELDS : [])]));
      refresh();
      // Undo sets the earlier state back, or for a new time writes the earlier day back; after a claim or a release, the earlier person too.
      const title = undoing ? t('Undone') : claim ? t('In progress and yours') : release ? t('Back in To do and free again') : todo_status === 'done' ? t('Task done') : todo_status === 'cancelled' ? t('Task cancelled') : start_time ? t('Task moved') : t('Moved to {stateLabel}', { stateLabel: STATE_LABELS[taskState({ todo_status })] });
      toast({ title, ...(undoing || !earlier ? {} : undoNotice(t('Undo: {action}', { action: lower(title) }), () => claim ? setStatus.mutate({ id, todo_status: null, release: true, undoing: true })
        : release ? setStatus.mutate({ id, todo_status: 'in_progress', claim: true, undoing: true })
        : start_time
        // The new time marked the task as moved: its earlier state goes back once the date has, except a tick
        // (done elsewhere while the move was open), which would tell the person who gave the task again.
        ? setDate.mutate({ id, date: dateOf(earlier), undoing: true }, earlier.todo_status === 'time_moved' || earlier.todo_status === 'done' ? undefined
          : { onSuccess: () => setStatus.mutate({ id, todo_status: earlier.todo_status ?? null, undoing: true }) })
        // The state it showed: an edit mark (changed, time moved) is the giver's to set, and the tick replaced it anyway.
        : setStatus.mutate({ id, todo_status: earlier.todo_status === 'changed' || earlier.todo_status === 'time_moved' ? null : earlier.todo_status ?? null, undoing: true }))) });
    },
    onError: refused(t('Could not update the task')),
  });

  /**
   * Changes a task's day (a drop on a date section, Do today, No date, an
   * Undo). It shows at once, waits its turn behind a placement of the task,
   * and a refusal puts the task back; a new day stands at its date's place.
   */
  const setDate = useSessionMutation({
    mutationFn: ({ id, date }: { id: string; date: TaskDate; title?: string; undoing?: boolean }) =>
      queueTaskWrite(client, scope, { kind: 'move', id }, () => calendarApi.updateEvent(id, date)),
    onMutate: ({ id, date }) => showTask(id, { ...date, sort_rank: undefined, hand_ordered: false }),
    onSuccess: ({ event }, { id, date, title = t('The task'), undoing }, { sequence, before }) => {
      if (event && isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(event, [...DATE_FIELDS, ...TIME_FIELDS]));
      toast(undoing ? { title: t('Moved back') } : { title: date.is_todo_only ? t('{title} has no date now', { title }) : t('{title} is due today', { title }),
        ...(before ? undoNotice(t('Undo: give {title} its earlier date', { title }), () => setDate.mutate({ id, date: dateOf(before), undoing: true })) : {}) });
    },
    onError: refused(t('Could not move the task')),
  });
  /** Today for the task (lib/tasks todayFor); No date takes its reminders too, which would still fire. */
  const doToday = (task: CalendarEvent, timezone: string | null) => setDate.mutate({ id: task.id, title: task.title, date: todayFor(task, timezone) });
  const noDate = (task: CalendarEvent) => setDate.mutate({ id: task.id, title: task.title, date: { is_todo_only: true, reminders: null } });

  /** Gives a task to a person or to nobody; with `share`, the list is shared with them first. `free`: it was shown as nobody's, and the server gives it only while it still is. */
  const assign = useSessionMutation({
    mutationFn: ({ id, person, share, claim, free }: { id: string; person: AssignTo; share?: boolean; claim?: boolean; free?: boolean }) =>
      calendarApi.assignTask(id, { claim, assignee_id: person?.id ?? null, ...(share ? { share: 'contribute' as const } : {}), ...(free && person ? { if_free: true as const } : {}) }),
    onMutate: ({ id, person }) => showTask(id, { assignee: shownAssignee(person) }),
    onSuccess: (event, { id, person, share }, { sequence }) => {
      if (isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(event, ASSIGN_FIELDS));
      refresh();
      toast({ title: person ? t('Given to {name}', { name: person.name }) : t('Given to nobody'), ...(share && person ? { description: t('The list is now shared with {name}.', { name: person.name }) } : {}) });
    },
    onError: refused(t('Could not assign the task')),
  });

  /**
   * Places a task between its new neighbours: shown at once in the requested
   * order, then the server's ranks replace it. A failure says so, and the
   * refresh after the queue puts the task back where the server has it; a
   * list that changed meanwhile (ORDER_STALE) is reloaded instead of guessed.
   * An answer that arrives after an account switch changes nothing
   * (useSessionMutation).
   */
  const place = useSessionMutation({
    mutationFn: ({ id, after, before, order, section }: TaskPlacement) =>
      queueTaskWrite(client, scope, { kind: 'place', id, order: order.map(task => task.id), section: section.key, sectionOf: section.of },
        signal => calendarApi.setTaskPosition(id, { after: after?.id ?? null, before: before?.id ?? null }, signal)),
    onSuccess: ({ ranks }) => writeTaskRanks(client, ranks),
    onError: failed(t('Could not move the task')),
  });

  /** Moves a task to `index` within the section it is shown in. */
  const placeTask = (section: readonly CalendarEvent[], taskId: string, index: number, identity: SectionIdentity) => {
    const { after, before } = neighboursAt(section, taskId, index);
    const task = section.find(entry => entry.id === taskId);
    if (!task || (!after && !before)) return;
    const others = section.filter(entry => entry.id !== taskId);
    const at = Math.max(0, Math.min(index, others.length));
    place.mutate({ id: taskId, after, before, order: [...others.slice(0, at), task, ...others.slice(at)], section: identity });
  };
  /** Moves one task up (-1) or down (1) within its section; nothing happens at the ends. */
  const moveTask = (section: readonly CalendarEvent[], taskId: string, direction: -1 | 1, identity: SectionIdentity) => {
    const from = section.findIndex(task => task.id === taskId);
    const to = from + direction;
    if (from === -1 || to < 0 || to >= section.length) return;
    placeTask(section, taskId, to, identity);
  };

  /** Moves a task to another list or calendar; the lists are fetched again once the queue is empty. */
  const moveToList = useSessionMutation({
    mutationFn: ({ id, calendarId }: { id: string; calendarId: string; list?: CalendarCalendar; undoing?: boolean }) =>
      queueTaskWrite(client, scope, { kind: 'move', id }, signal => calendarApi.moveTask(id, calendarId, signal), MOVE_DEADLINE_MS),
    onMutate: ({ id }) => ({ ...issueTask({ id }), from: client.getQueryData<CalendarCalendar[]>(calendarQueryKeys.calendars)?.find(list => list.id === cachedTask(id)?.calendar_id) }),
    onSuccess: (result: TaskMove, { id, list, undoing }, { sequence, from }) => {
      // The answer carries the task as it is now: in its new list, or still in the old one with its move marked (move_pending).
      if (result.event && isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(result.event, MOVE_FIELDS));
      // A move the calendar server has not confirmed is taken back by cancelling it; a finished one by moving the task back.
      if (result.pending === 'creating') toast({ title: t('Moving…'), description: t('The calendar server has not confirmed yet. UniHub finishes this in the background.'),
        ...undoNotice(t('Cancel the move'), () => cancelMove.mutate({ id, from: from?.name, to: list?.name }), t('Cancel move')) });
      else toast({ title: undoing ? t('Moved back') : list ? t('Task moved to {name}', { name: list.name }) : t('Task moved'),
        ...(result.sourceKept ? { description: t('Its old copy was changed in another app meanwhile, so it stays in the old calendar too.') } : {}),
        ...(undoing || !from ? {} : undoNotice(t('Undo: move the task back to {name}', { name: from.name }), () => moveToList.mutate({ id, calendarId: from.id, list: from, undoing: true }))) });
    },
    onError: failed(t('Could not move the task')),
  });

  /**
   * Cancels a move whose new copy is not confirmed yet: the task stays in its
   * old list. Nothing is deleted at the calendar server: a copy it stored
   * after all shows up in the new list as a task of its own. Waits its turn
   * like a move, as it changes where the task is. `from` and `to` name the
   * lists for the notice.
   */
  const cancelMove = useSessionMutation({
    mutationFn: ({ id }: { id: string; from?: string; to?: string }) => queueTaskWrite(client, scope, { kind: 'move', id }, signal => calendarApi.cancelMove(id, signal), MOVE_DEADLINE_MS),
    onMutate: issueTask,
    onSuccess: (result: TaskMoveCancelled, { id, from, to }, { sequence }) => {
      if (result.event && isCurrentWrite(client, taskKey(id), sequence)) writeTaskFields(client, id, confirmedFields(result.event, MOVE_FIELDS));
      if (result.cancelled) toast({ title: t('Move cancelled'), description: cancelledMoveNotice('task', from, to) });
      // Where the task is now comes from the lists, not from this answer.
      else { refresh(); toast({ title: t('Nothing to cancel'), description: t('No move was waiting on the calendar server.') }); }
    },
    onError: failed(t('Could not cancel the move')),
  });

  const addSubtask = useSessionMutation({
    mutationFn: ({ eventId, title }: { eventId: string; title: string }) => calendarApi.createSubtask(eventId, { title }),
    // The reply to a creation is the oldest write for the new id: it applies
    // only while nothing newer touched the subtask here (a deletion), and
    // never over a copy a list fetched meanwhile, which may carry a tick from
    // another device already.
    onSuccess: (subtask, { eventId }) => {
      if (isCurrentWrite(client, subtaskKey(subtask.id), 0)) {
        writeTaskSubtasks(client, eventId, subtasks => subtasks.some(known => known.id === subtask.id) ? [...subtasks] : [...subtasks, subtask]);
      }
      refresh();
    },
    onError: failed(t('Could not add the subtask')),
  });

  const updateSubtask = useSessionMutation({
    scope: { id: 'subtask-update' },
    // `shown`: what the subtask shows until the answer (its state or assignee); a refusal puts back what was there.
    mutationFn: ({ eventId, subtaskId, update }: { eventId: string; subtaskId: string; update: SubtaskUpdate; shown?: Partial<CalendarSubtask> }) =>
      calendarApi.updateSubtask(eventId, subtaskId, update),
    onMutate: ({ eventId, subtaskId, shown }) => {
      const sequence = issueWrite(client, subtaskKey(subtaskId));
      let before: CalendarSubtask | undefined;
      if (shown) writeTaskSubtasks(client, eventId, subtasks => subtasks.map(known => known.id === subtaskId ? (before = known, { ...known, ...shown }) : known));
      return { sequence, before };
    },
    // Absent from the cache means deleted or not fetched, never "create it".
    onSuccess: (subtask, { eventId, subtaskId }, { sequence }) => {
      if (isCurrentWrite(client, subtaskKey(subtaskId), sequence)) writeTaskSubtasks(client, eventId, subtasks => replaceSubtask(subtasks, subtask));
      refresh();
    },
    onError: (error, { eventId, subtaskId }, context) => {
      if (context?.before && isCurrentWrite(client, subtaskKey(subtaskId), context.sequence)) writeTaskSubtasks(client, eventId, subtasks => replaceSubtask(subtasks, context.before!));
      failed(t('Could not update the subtask'))(error);
    },
  });
  /** `from`: the state it had, which its notice's Undo sets back; without it there is no notice. `claim`, `release`: as moveItem picks them. */
  const setSubtaskState = (eventId: string, subtaskId: string, state: TaskState, { from, claim, release }: { from?: TaskState; claim?: true; release?: true } = {}): void =>
    updateSubtask.mutate({ eventId, subtaskId, update: { state, claim, release },
      shown: { state, is_done: state === 'done', ...(claim || release ? { assignee: claim ? meShown() : null } : {}) } }, { onSuccess: () => {
      if (!from || from === state) return;
      if (claim) toast({ title: t('In progress and yours'), ...undoNotice(t('Undo: in progress and yours'), () => setSubtaskState(eventId, subtaskId, from, { release: true })) });
      else if (release) toast({ title: t('Back in To do and free again'), ...undoNotice(t('Undo: back in To do and free again'), () => setSubtaskState(eventId, subtaskId, from, { claim: true })) });
      else toast({ title: t('Moved to {stateLabel}', { stateLabel: STATE_LABELS[state] }), ...undoNotice(t('Undo: back to {stateLabel}', { stateLabel: STATE_LABELS[from] }), () => setSubtaskState(eventId, subtaskId, from)) });
    } });

  /**
   * Every circle and state entry of ToDo: moves a task or a subtask to a
   * state. On a group's task list, starting an item nobody holds takes it
   * (claim), and moving one's own item from In progress back to To do frees
   * it (release); the person shows at once and a refusal puts both back.
   * `keepFree`: start it without taking it (an editor's choice). `quiet`: no
   * notice for a subtask nobody holds, where the box that was clicked stays
   * in view and the next click takes it on.
   */
  const moveItem = ({ task, subtask }: AssignedItem, to: TaskState, list: CalendarCalendar | undefined, { keepFree = false, quiet = false }: { keepFree?: boolean; quiet?: boolean } = {}) => {
    const item = subtask ?? task;
    const from = subtask ? subtaskState(subtask) : taskState(task);
    const claim = !keepFree && to === 'in_progress' && startTakes(list, { task, subtask }, user?.id) ? true as const : undefined;
    const release = backFrees(list, item, from, to, user?.id) ? true as const : undefined;
    if (subtask) setSubtaskState(task.id, subtask.id, to, { from: quiet && !claim && !subtask.assignee ? undefined : from, claim, release });
    else setStatus.mutate({ id: task.id, todo_status: statusFor(to), claim, release });
  };
  /** `free`: as for a task (assign). */
  const assignSubtask = (eventId: string, subtaskId: string, person: AssignTo, share?: boolean, free?: boolean) =>
    updateSubtask.mutate({ eventId, subtaskId, update: { assignee_id: person?.id ?? null, ...(share ? { share: 'contribute' as const } : {}), ...(free && person ? { if_free: true as const } : {}) }, shown: { assignee: shownAssignee(person) } },
      { onSuccess: () => { if (share && person) toast({ title: t('The list is now shared with {name}', { name: person.name }) }); } });

  const deleteSubtask = useSessionMutation({
    mutationFn: ({ eventId, subtaskId }: { eventId: string; subtaskId: string }) => calendarApi.deleteSubtask(eventId, subtaskId),
    onSuccess: (_, { subtaskId }) => { markDeleted(client, subtaskKey(subtaskId)); refresh(); },
    onError: failed(t('Could not delete the subtask')),
  });

  /** The new order of a task's subtasks shows at once; the refresh after the queue holds the server's. */
  const reorderSubtasks = useSessionMutation({
    mutationFn: ({ eventId, subtaskIds }: { eventId: string; subtaskIds: string[] }) =>
      queueTaskWrite(client, scope, { kind: 'subtasks', eventId, ids: subtaskIds }, signal => calendarApi.reorderSubtasks(eventId, subtaskIds, signal)),
    onError: failed(t('Could not reorder the subtasks')),
  });

  /** Moves one subtask up (-1) or down (1). */
  const moveSubtask = (task: CalendarEvent, subtaskId: string, direction: -1 | 1) => {
    const ids = task.subtasks.map(subtask => subtask.id);
    const from = ids.indexOf(subtaskId);
    const to = from + direction;
    if (from === -1 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    reorderSubtasks.mutate({ eventId: task.id, subtaskIds: ids });
  };

  return { create, update, setStatus, setDate, doToday, noDate, assign, place, placeTask, moveTask, moveToList, cancelMove, addSubtask, updateSubtask, setSubtaskState, moveItem, assignSubtask, deleteSubtask, reorderSubtasks, moveSubtask, changed };
}

export type TaskActions = ReturnType<typeof useTaskActions>;
