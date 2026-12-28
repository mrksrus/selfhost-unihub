import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CalendarClock, CalendarDays, CheckCircle2, Columns3, FolderKanban, Inbox, ListTodo, Plus, Sun, UserCheck, Users } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useTaskActions } from '@/hooks/use-task-actions';
import { useNotificationEventLink } from '@/hooks/use-notification-event-link';
import { calendarApi, calendarQueryKeys, type CalendarEvent } from '@/lib/calendar-api';
import { useOfflineReadOnly } from '@/hooks/use-offline-read-only';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState, RefreshFailed } from '@/components/ui/page-states';
import { FloatingAction, PageBody, PageHeader, PageShell, PanelGroup, PanelItem } from '@/components/layout/PageShell';
import { SidebarContext } from '@/components/layout/page-panel';
import { NARROW_QUERY, PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { DropTarget, SortableBoard, type BoardCardDrag, type BoardMove } from '@/components/ui/sortable-board';
import { TaskRow } from '@/components/todo/TaskRow';
import { SectionCard } from '@/components/ui/section-card';
import { MoveSheet } from '@/components/ui/move-sheet';
import { AssignedToMe } from '@/components/todo/AssignedToMe';
import { TaskBoard } from '@/components/todo/TaskBoard';
import { assignedTo, isPlanned, listRefusal, movingTo, onceInLater, orderTasks, taskSection, undatedRefusal, type TaskSection } from '@/lib/tasks';
import { EditTaskDialog, MoveListDialog, MoveTaskDialog, NewTaskDialog } from '@/components/todo/TaskDialogs';
import { isReached, ownerName, sameOwner } from '@/components/calendar/calendar-access';
import { t, tc, tn } from '@/i18n';
import { HelpLink } from '@/help/HelpLink';

const VIEWS = {
  open: { label: tc('state', 'Open'), icon: ListTodo },
  assigned: { label: t('Assigned to me'), icon: UserCheck },
  today: { label: t('Today'), icon: Sun },
  overdue: { label: t('Overdue'), icon: AlertCircle },
  later: { label: t('Later'), icon: CalendarClock },
  undated: { label: t('No date'), icon: Inbox },
  done: { label: tc('state', 'Done'), icon: CheckCircle2 },
  board: { label: t('Board'), icon: Columns3 },
} as const;
type View = keyof typeof VIEWS;
const isView = (value: string | null): value is View => !!value && value in VIEWS;

const active = (task: CalendarEvent) => task.todo_status !== 'done' && task.todo_status !== 'cancelled';

/**
 * Sorts and groups tasks once; views only pick from the groups. The date
 * sections stay (D31); within each, the order is the person's own: a task
 * never placed by hand stands at its date's place (orderTasks). Done keeps
 * completion order.
 */
function groupTasks(tasks: CalendarEvent[], timezone: string | null) {
  const now = new Date();
  const open = orderTasks(tasks.filter(active));
  const sections: Record<TaskSection, CalendarEvent[]> = { overdue: [], today: [], later: [], undated: [] };
  for (const task of open) sections[taskSection(task, timezone, now)].push(task);
  const done = tasks.filter(task => task.todo_status === 'done')
    .sort((a, b) => new Date(b.done_at ?? b.updated_at).getTime() - new Date(a.done_at ?? a.updated_at).getTime());
  return { open, ...sections, done };
}

const taskId = (task: CalendarEvent) => task.id;
const taskName = (task: CalendarEvent) => task.title;
const always = () => true;
// An empty section a task can be dropped on stays drawn in the Open view, as a low card saying what a drop there does:
// one that appeared only once a drag began would push the rows down under the pointer, onto itself.
const DROP_HERE: Record<string, string> = { today: t('Drop here to do it today'), later: t('Drop here to choose a time'), undated: t('Drop here to take the date away') };
const due = (section: { id: string }) => section.id === 'overdue' || section.id === 'today';
// Rows drawn in the first frame of a visit; the rest follow right after it, so a long list does not hold up its top.
const FIRST_ROWS = 40;

/** The views that list tasks of one group; "Assigned to me" and the board lay their own out. */
type ListView = Exclude<View, 'assigned' | 'board'>;

const TodoPage = () => {
  const { user } = useAuth();
  const timezone = user?.timezone ?? null;
  const { pages } = useModules();
  const title = pages.find(page => page.id === 'todo')?.label ?? t('ToDo');
  const [params, setParams] = useSearchParams();
  const view: View = isView(params.get('view')) ? params.get('view') as View : 'open';
  // Where the sidebar shows a page's lists, ToDo's stand there; elsewhere they are chips in the header.
  const sidebar = useContext(SidebarContext);
  const listsInSidebar = !useMediaQuery(NARROW_QUERY) && !!sidebar && !sidebar.folded;
  const phone = useMediaQuery(PHONE_QUERY);
  // The board's three views; By project is the one without a word in the address.
  const by = params.get('by') === 'state' ? 'state' : params.get('by') === 'person' ? 'person' : 'project';
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [moving, setMoving] = useState<CalendarEvent | null>(null);
  const [movingList, setMovingList] = useState<CalendarEvent | null>(null);
  // A linked task that ToDo does not list: its list is hidden from ToDo.
  const [hiddenTask, setHiddenTask] = useState<string | null>(null);
  // A linked task, scrolled to once its row is on the page.
  const [linkedTask, setLinkedTask] = useState<string | null>(null);
  const actions = useTaskActions();

  const tasksQuery = useQuery({
    queryKey: calendarQueryKeys.list({ includeTodos: true, respectAutoTodo: true }),
    queryFn: ({ signal }) => calendarApi.fetchEvents({ includeTodos: true, respectAutoTodo: true }, signal),
  });
  const allCalendars = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal) }).data;
  // Lists others share are lists here too, with whose they are; one the person only sees busy times of holds no tasks.
  const calendars = useMemo(() => (allCalendars ?? []).filter(calendar => calendar.permission !== 'freebusy' && calendar.permission !== 'titles' && !(calendar.owner_kind === 'group' && !calendar.auto_todo_enabled)), [allCalendars]);
  // ToDo lists only the calendars shown in it; the new task's chooser still names the others with their reason.
  const shownLists = useMemo(() => calendars.filter(calendar => calendar.auto_todo_enabled), [calendars]);
  // The chosen list is in the address, so a board can be linked and Back leaves it; a list the person no longer has is no choice.
  const calendarId = !allCalendars || shownLists.some(calendar => calendar.id === params.get('list')) ? params.get('list') : null;
  const listById = useMemo(() => new Map<string | null, typeof calendars[number]>(calendars.map(calendar => [calendar.id, calendar])), [calendars]);
  const listOf = useCallback((task: CalendarEvent) => listById.get(task.calendar_id), [listById]);
  // A new task goes to one of the person's own lists or one they may edit; a task moves only between lists of one owner.
  const writable = useMemo(() => calendars.filter(calendar => !isReached(calendar) || !calendar.write_block), [calendars]);
  const movingFrom = movingList ? listOf(movingList) : undefined;
  const moveLists = movingFrom ? calendars.filter(calendar => sameOwner(calendar, movingFrom)) : calendars.filter(calendar => !isReached(calendar));
  // Somebody else's task may not be the person's to edit: its row, with what they may do, is shown instead.
  useNotificationEventLink(event => event.user_id === user?.id ? setEditing(event) : setLinkedTask(event.id));
  // Today and the command palette link here to start a new task.
  useEffect(() => {
    if (params.get('action') !== 'new') return;
    setCreating(true);
    const next = new URLSearchParams(params);
    next.delete('action');
    setParams(next, { replace: true });
  }, [params, setParams]);
  // The search and an email's task list link here; the task opens in the view it belongs to.
  const { data: taskList, error: tasksError, isFetching: tasksFetching, isFetchedAfterMount: tasksFresh, refetch: refetchTasks } = tasksQuery;
  useEffect(() => {
    const taskId = params.get('task');
    if (!taskId || !taskList) return;
    const linked = taskList.find(task => task.id === taskId);
    // A cached list can predate the task; only a fresh answer proves it is not listed.
    if (!linked && (!tasksFresh || tasksFetching || tasksError)) {
      if (!tasksFresh && !tasksFetching) void refetchTasks();
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('task');
    if (linked) {
      // A notice of a task given to the person opens it in "Assigned to me".
      if (linked.todo_status === 'done') next.set('view', 'done'); else if (view !== 'assigned') next.delete('view');
      next.delete('list');
      // A later date of a repeating task has no row of its own: its next date stands for it.
      const rows = onceInLater(taskList, timezone);
      setLinkedTask((rows.includes(linked) ? linked : rows.find(task => task.calendar_id === linked.calendar_id && task.series_key === linked.series_key && active(task) && taskSection(task, timezone) === 'later'))?.id ?? null);
    }
    setHiddenTask(linked ? null : taskId);
    setParams(next, { replace: true });
  }, [params, setParams, view, taskList, tasksError, tasksFetching, tasksFresh, refetchTasks, timezone]);
  // The chips scroll sideways on a phone: the chosen list's is brought into view, also when a link chose it.
  const listChips = useRef<HTMLDivElement>(null);
  const chipsShown = shownLists.length > 1 && !listsInSidebar;
  const hasTasks = !!taskList;
  // Again with the tasks: their counts make the chips wider.
  useEffect(() => {
    if (chipsShown && calendarId) listChips.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [chipsShown, calendarId, hasTasks]);
  const [allRows, setAllRows] = useState(false);
  useEffect(() => {
    if (!hasTasks || allRows) return;
    let timer = 0;
    // Not a transition: a refresh answering meanwhile would start it over.
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(() => setAllRows(true)); });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [hasTasks, allRows]);
  useEffect(() => {
    if (!linkedTask || !allRows) return;
    setLinkedTask(null);
    document.getElementById(`task-${linkedTask}`)?.scrollIntoView?.({ block: 'center' });
  }, [linkedTask, allRows]);

  const listed = useMemo(() => onceInLater(tasksQuery.data ?? [], timezone), [tasksQuery.data, timezone]);
  const tasks = useMemo(() => listed.filter(task => !calendarId || task.calendar_id === calendarId), [listed, calendarId]);
  const groups = useMemo(() => groupTasks(tasks, timezone), [tasks, timezone]);
  const assigned = useMemo(() => assignedTo(tasks, user?.id, timezone), [tasks, user?.id, timezone]);
  const assignedCount = Object.values(assigned).reduce((sum, items) => sum + items.length, 0);
  // A board shows the chosen list or all of them, or narrowed to one project: a task with subtasks.
  const project = view === 'board' ? listed.find(task => task.id === params.get('project')) : undefined;
  const boardTasks = useMemo(() => [...groups.open, ...groups.done], [groups]);
  const calendarColor = (task: CalendarEvent) => shownLists.length > 1 ? listOf(task)?.color : undefined;
  const openCount = (id: string) => listed.filter(task => active(task) && task.calendar_id === id).length;
  // Reordering needs a server to keep it: not offline, and not while the list is still loading.
  const readOnly = useOfflineReadOnly();
  const reorderable = !readOnly && !tasksQuery.isPending;
  const cancelMove = (task: CalendarEvent) => actions.cancelMove.mutate({ id: task.id, from: calendars.find(calendar => calendar.id === task.calendar_id)?.name, to: movingTo(task, calendars) ?? undefined });

  // Opening a board is a step Back returns from; the other choices replace each other.
  const show = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) { if (value) next.set(key, value); else next.delete(key); }
    setParams(next, { replace: next.get('view') !== 'board' || (view === 'board' && next.get('project') === params.get('project')) });
    setHiddenTask(null);
  };
  const selectView = (next: View) => show({ view: next === 'open' ? null : next, project: null });
  const selectList = (id: string | null) => show({ list: id, project: null });
  const listView: ListView = view === 'assigned' || view === 'board' ? 'open' : view;

  const sections: { id: string; label?: string; tone?: 'warning'; tasks: CalendarEvent[] }[] = listView === 'open'
    ? [
      { id: 'overdue', label: t('Overdue'), tone: 'warning' as const, tasks: groups.overdue },
      { id: 'today', label: t('Today'), tasks: groups.today },
      { id: 'later', label: t('Later'), tasks: groups.later },
      { id: 'undated', label: t('No date'), tasks: groups.undated },
    ]
    : [{ id: listView, tasks: groups[listView] }];
  const filled = sections.filter(section => section.tasks.length);
  // The rows drawn now, in reading order, and where each task stands in its section.
  let room = allRows ? Infinity : FIRST_ROWS;
  const drawn = new Map(sections.map(section => { const rows = section.tasks.slice(0, room); room -= rows.length; return [section.id, rows]; }));
  const placeOf = new Map(sections.flatMap(section => section.tasks.map((task, index) => [task.id, { section, index }] as const)));
  // On a wide window what is due stands beside what is not; the reading order stays Overdue, Today, Later, No date.
  const columns = filled.some(due) && filled.some(section => !due(section)) ? [sections.filter(due), sections.filter(section => !due(section))] : [sections];
  const total = filled.reduce((sum, section) => sum + section.tasks.length, 0);
  const identity = (key: string) => ({ key, of: (task: CalendarEvent) => taskSection(task, timezone) });

  // A task goes to another section or list only where the person edits it and no list move waits; Overdue takes none.
  const edits = (task: CalendarEvent) => { const level = listOf(task)?.permission; return !level || level === 'edit' || level === 'manage'; };
  const movable = (task: CalendarEvent) => edits(task) && !movingTo(task, calendars);
  const canMoveTo = (task: CalendarEvent, to: string) => listView === 'open' && movable(task) && (to === 'today'
    || (to === 'later' && !task.is_todo_only) || (to === 'undated' && !undatedRefusal(task, listOf(task))));
  const takes = (list: typeof calendars[number], task: CalendarEvent) => {
    const from = listOf(task);
    return !!from && !isReached(from) && from.id !== list.id && sameOwner(list, from) && movable(task) && !listRefusal(list, { undated: task.is_todo_only, planned: isPlanned(task) });
  };
  const dropTask = ({ item, to, index }: BoardMove<CalendarEvent>) => {
    if (index !== null) actions.placeTask(sections.find(section => section.id === to)?.tasks ?? [], item.id, index, identity(to));
    else if (to === 'today') actions.doToday(item, timezone);
    else if (to === 'later') setMoving(item);
    else if (to === 'undated') actions.noDate(item);
  };
  const dropOnList = (task: CalendarEvent, id: string) => {
    const list = calendars.find(calendar => calendar.id === id);
    if (list) actions.moveToList.mutate({ id: task.id, calendarId: list.id, list });
  };

  const listName = (calendar: typeof calendars[number]) => <>{calendar.name}{calendar.owner_kind === 'user' && isReached(calendar) && ` · ${ownerName(calendar)}`}</>;
  // Views and lists stay in sight on every window size; nothing folds away.
  const filters = (
    <div className="space-y-2 px-4 pb-3 md:px-6">
      <ChipGroup label={t('View')}>
        {(Object.keys(VIEWS) as View[]).filter(id => id !== 'assigned' || !listsInSidebar).map(id => (
          <Chip key={id} icon={VIEWS[id].icon} selected={view === id} onSelect={() => selectView(id)}
            count={id === 'done' || id === 'board' ? null : id === 'assigned' ? assignedCount : groups[id].length}
            countTone={id === 'overdue' ? 'warning' : 'default'} countLabel={count => id === 'assigned' ? t('{count} given to you', { count }) : tn('{count} task', '{count} tasks', count)}>
            {VIEWS[id].label}
          </Chip>
        ))}
      </ChipGroup>
      {chipsShown && (
        <div ref={listChips}><ChipGroup label={t('List')}>
          <Chip icon={CalendarDays} selected={!calendarId} onSelect={() => selectList(null)}>{t('All lists')}</Chip>
          {shownLists.map(calendar => (
            <Chip key={calendar.id} color={calendar.color} selected={calendarId === calendar.id} onSelect={() => selectList(calendar.id)}
              count={openCount(calendar.id)} countLabel={count => tn('{count} open task', '{count} open tasks', count)}>
              {listName(calendar)}
            </Chip>
          ))}
        </ChipGroup></div>
      )}
      {view === 'board' && (
        <ChipGroup label={t('Group by')}>
          <Chip icon={FolderKanban} selected={by === 'project'} onSelect={() => show({ by: null })}>{t('By project')}</Chip>
          <Chip icon={Columns3} selected={by === 'state'} onSelect={() => show({ by: 'state' })}>{t('By state')}</Chip>
          <Chip icon={Users} selected={by === 'person'} onSelect={() => show({ by: 'person' })}>{t('By person')}</Chip>
        </ChipGroup>
      )}
    </div>
  );
  // From a board its list stays, so Back returns there; elsewhere the board of the task's list.
  const openBoard = (task: CalendarEvent) => show({ view: 'board', project: task.id, list: view === 'board' ? calendarId : task.calendar_id });

  const shared = (task: CalendarEvent) => ({
    task, actions, timezone, calendarColor: calendarColor(task), onEdit: setEditing, onMove: setMoving,
    list: listOf(task), level: listOf(task)?.permission, listOwner: listOf(task) && ownerName(listOf(task)!), onBoard: openBoard,
    onMoveList: reorderable && !(listOf(task) && isReached(listOf(task)!)) ? setMovingList : undefined, canReorder: reorderable,
    // A move not confirmed yet is marked on the row; it can be cancelled with a server at hand.
    movingTo: movingTo(task, calendars), onCancelMove: reorderable ? cancelMove : undefined,
  });
  // The sections are the columns of one drag area with the lists in the sidebar; within a section the order is the person's own.
  const sortable = view !== 'done' && reorderable;
  const row = (task: CalendarEvent, drag: BoardCardDrag) => {
    if (drag.overlay) return <TaskRow key={task.id} {...shared(task)} drag={drag} />;
    // A placement belongs to its section: a task that lands elsewhere meanwhile (a date change, a tick) is no longer placed by it.
    const { section, index } = placeOf.get(task.id)!;
    return <TaskRow key={task.id} {...shared(task)} drag={drag}
      order={{ index, count: section.tasks.length, up: () => actions.moveTask(section.tasks, task.id, -1, identity(section.id)), down: () => actions.moveTask(section.tasks, task.id, 1, identity(section.id)) }} />;
  };

  const lists = (moved: CalendarEvent | null) => listsInSidebar && (
    <PanelGroup>
      {shownLists.length > 1 && <>
        <PanelItem icon={CalendarDays} active={!calendarId} onSelect={() => selectList(null)}>{t('All lists')}</PanelItem>
        {shownLists.map(calendar => (
          <DropTarget key={calendar.id} id={calendar.id} label={calendar.name} disabled={!moved || !takes(calendar, moved)}>
            <PanelItem color={calendar.color} active={calendarId === calendar.id} onSelect={() => selectList(calendar.id)}
              count={openCount(calendar.id)} countLabel={count => tn('{count} open task', '{count} open tasks', count)}>{listName(calendar)}</PanelItem>
          </DropTarget>
        ))}
      </>}
      <PanelItem icon={VIEWS.assigned.icon} active={view === 'assigned'} onSelect={() => selectView(view === 'assigned' ? 'open' : 'assigned')}
        count={assignedCount} countLabel={count => t('{count} given to you', { count })}>{VIEWS.assigned.label}</PanelItem>
    </PanelGroup>
  );

  return (
    <SortableBoard columns={sections.map(section => ({ id: section.id, label: section.label ?? VIEWS[view].label, items: drawn.get(section.id)!,
      empty: <li className="px-3 py-2 text-sm text-muted-foreground">{DROP_HERE[section.id]}</li> }))}
      getId={taskId} getName={taskName} canDrag={always} rows onMove={dropTask} canMoveTo={canMoveTo} onDrop={dropOnList}
      layout={(column, moved) => (
    <PageShell panel={lists(moved) || undefined} panelLabel={t('Task lists')}>
      {/* On a phone the rows' handle and menu stand where a floating action would: New task stays in the top bar there. */}
      <PageHeader title={title} actions={<>
        {view === 'board' && <HelpLink article="todo-board" label={t('Help with the board')} />}
        {phone && <Button size="icon" onClick={() => setCreating(true)} aria-label={t('New task')}><Plus aria-hidden="true" /></Button>}
      </>}>{filters}</PageHeader>
      {!phone && <FloatingAction><Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t('New task')}</Button></FloatingAction>}

      <PageBody width={view === 'board' ? 'full' : columns.length > 1 ? 'wide' : 'reading'}>
        {hiddenTask && (
          <p className="mb-4 text-sm text-muted-foreground">
            {t('This task is in a list hidden from ToDo.')}{' '}
            <Link to={`/calendar?event=${encodeURIComponent(hiddenTask)}`} className="rounded-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('Open in Calendar')}</Link>
          </p>
        )}
        <RefreshFailed query={tasksQuery} />
        {tasksQuery.isLoading ? <LoadingState label={t('Loading tasks…')} />
          : tasksQuery.error && !taskList ? <ErrorState title={t('Could not load tasks')} error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} retrying={tasksQuery.isFetching} />
          : view === 'board' ? (
            params.get('project') && !project ? <EmptyState icon={Columns3} title={t('This project is not in your lists any more')} action={<Button variant="outline" onClick={() => show({ project: null })}>{t('Back to the board')}</Button>} />
              : (
                <TaskBoard tasks={boardTasks} project={project} listOf={listOf} showLists={!calendarId && shownLists.length > 1} by={by} actions={actions} timezone={timezone}
                  paused={reorderable ? null : t('Moving needs a connection.')} onNew={() => setCreating(true)} onOpen={setEditing}
                  listBoard={`/todo?view=board${calendarId ? `&list=${encodeURIComponent(calendarId)}` : ''}`} doneView={`/todo?view=done${calendarId ? `&list=${encodeURIComponent(calendarId)}` : ''}`} />
              )
          ) : view === 'assigned' ? <AssignedToMe sections={assigned} taskRow={task => <TaskRow key={task.id} {...shared(task)} />} listOf={listOf} actions={actions} timezone={timezone} />
          : total === 0 ? (
            <EmptyState icon={CheckCircle2}
              title={view === 'done' ? t('Nothing done yet') : view === 'open' ? t('No open tasks') : t('Nothing in {label}', { label: VIEWS[view].label })}
              description={view === 'open' ? t('Create a task here, or turn on tasks for a calendar in Calendar.') : undefined}
              action={view === 'done' ? undefined : <Button variant="outline" onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t('New task')}</Button>} />
          ) : (
            <div className={cn('space-y-4', columns.length > 1 && 'xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 xl:space-y-0')}>
              {columns.map((group, index) => (
                <div key={index} className="space-y-4">
                  {group.filter(section => section.tasks.length ? drawn.get(section.id)!.length : sortable && section.id in DROP_HERE).map(section => (
                    <SectionCard key={section.id} label={section.label ?? VIEWS[view].label} title={section.label} count={section.label ? section.tasks.length : undefined} tone={section.tone}>
                      {sortable ? column(section.id) : <ul>{drawn.get(section.id)!.map(task => <TaskRow key={task.id} {...shared(task)} />)}</ul>}
                    </SectionCard>
                  ))}
                </div>
              ))}
            </div>
          )}
      </PageBody>
      <NewTaskDialog open={creating} onOpenChange={setCreating} actions={actions} timezone={timezone} calendars={writable} listId={calendarId} />
      <EditTaskDialog task={editing} onClose={() => setEditing(null)} actions={actions} timezone={timezone} list={editing ? listOf(editing) : undefined} />
      <MoveTaskDialog task={moving} onClose={() => setMoving(null)} actions={actions} timezone={timezone} />
      {/* On a phone a tap on a list moves the task at once; a move the calendar server has not confirmed shows on its row. */}
      {phone ? (
        <MoveSheet open={!!movingList} onClose={() => setMovingList(null)} moving={movingList?.title ?? ''} find={t('Find a list')} onPick={id => movingList && dropOnList(movingList, id)}
          targets={moveLists.map(list => ({ id: list.id, label: list.name, color: list.color, here: list.id === movingList?.calendar_id,
            reason: movingList && listRefusal(list, { undated: movingList.is_todo_only, planned: isPlanned(movingList) }) }))} />
      ) : <MoveListDialog task={movingList} onClose={() => setMovingList(null)} actions={actions} calendars={moveLists} />}
    </PageShell>
      )}>
      {row}
    </SortableBoard>
  );
};

export default TodoPage;
