import { useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Columns3, Plus } from 'lucide-react';
import { AuthContext } from '@/contexts/auth-context';
import type { AssignTo, TaskActions } from '@/hooks/use-task-actions';
import type { CalendarCalendar, CalendarEvent, TaskAssignee } from '@/lib/calendar-api';
import { STATE_LABELS, isOverdue, startTakes, subtaskState, taskState, taskWhen, type TaskState } from '@/lib/tasks';
import { readOnlyReason } from '@/components/calendar/calendar-access';
import { ROW_LINK } from '@/components/admin/person-words';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page-states';
import { SortableBoard, type BoardCardDrag, type BoardColumn, type BoardMove } from '@/components/ui/sortable-board';
import { BoardCard, CardAction, CardHead, GAP, ListTag, MAX_CARD, MIN_CARD, OlderDone, Pack, PersonBadge, Pieces, Raised, StateHead, type Packed } from '@/components/todo/BoardCards';
import { BoardLine } from '@/components/todo/BoardLine';
import { assignItem, startsOnly, type Item, type Refocus } from '@/components/todo/board-item';
import { FreeItems } from '@/components/todo/FreeItems';
import { AddSubtask } from '@/components/todo/TaskRow';
import { t, tc, tn } from '@/i18n';

/** Done never grows on the board: the newest few, then the link to the Done view. */
const DONE_SHOWN = 3;
const SINGLE = 'single', STATE = 'state', FREE = 'free';
const itemId = (item: Item) => item.id;
const itemName = (item: Item) => item.title;
const doneAt = (item: Item) => new Date(item.subtask ? item.subtask.updated_at : item.task.done_at ?? item.task.updated_at).getTime();
const newestFirst = (a: Item, b: Item) => doneAt(b) - doneAt(a);
const progressWords = (task: CalendarEvent) => t('{done} of {total} done', { done: task.subtasks.filter(subtask => subtask.is_done).length, total: task.subtasks.length });
// A group of lines is "<where>|<state>": a project's, the single tasks', a state's panel or a person's.
const groupOf = (zone: string) => zone.slice(0, zone.lastIndexOf('|'));
const stateOf = (zone: string) => zone.slice(zone.lastIndexOf('|') + 1) as TaskState;
/** The card an item's own To do and In progress stand in. */
const homeOf = (item: Item) => item.subtask || item.task.subtasks.length ? `p:${item.task.id}` : SINGLE;
// An empty group still takes a drop where its frame gives it room; it shows nothing itself.
const TARGET = <li aria-hidden="true" />;
const nothing = (text: string) => <li className="px-2.5 py-2 text-sm text-muted-foreground">{text}</li>;

/** A task with the lines of its subtasks; `adds`: the person may add a subtask to it. */
interface Entry { head: Item; points: Item[]; adds: boolean }
type Draw = (column: (id: string) => ReactNode) => ReactNode;
interface Card extends Omit<Packed, 'node'> { draw: Draw }

interface Props {
  /** The tasks of the lists on the board in the person's order, done ones included. */
  tasks: readonly CalendarEvent[];
  /** The board narrowed to this one task with subtasks: its page. */
  project?: CalendarEvent;
  /** The list a task is in; none for a task without a list. */
  listOf: (task: CalendarEvent) => CalendarCalendar | undefined;
  /** The board holds several lists: each project and single task names its own. */
  showLists?: boolean;
  by: 'project' | 'state' | 'person';
  actions: TaskActions;
  timezone: string | null;
  /** Why nothing can be moved right now (offline); the board is read then. */
  paused?: string | null;
  /** Opens a task in the dialog of whoever edits it. */
  onOpen: (task: CalendarEvent) => void;
  onNew: () => void;
  /** Where a project's page goes back to, and where the Done view is. */
  listBoard: string;
  doneView: string;
}

/**
 * The tasks of one list or of all lists as cards, in three views. By project:
 * a card per task with subtasks, holding them all, and "Single tasks" for the
 * rest. By state: what is in progress and the newest done in the first
 * column, what waits as project cards beside it. By person: what nobody has,
 * then a card per person. A drop on another state does what the circle does,
 * a drop within a state changes the order, a drop on a person gives the item.
 * Each item takes its rights and its picker from its own list; the server
 * decides who may do what.
 */
export function TaskBoard({ tasks, project, listOf, showLists = false, by, actions, timezone, paused = null, onOpen, onNew, listBoard, doneView }: Props) {
  const user = useContext(AuthContext)?.user;
  const me = user?.id;
  // A move from a line's menu or circle is told to a screen reader here; a drag announces itself.
  const [said, setSaid] = useState('');
  // The line a menu or its circle just moved: a new element in its new place, whose control takes the focus back.
  const refocus = useRef<Refocus | null>(null);
  // A line whose circle was clicked moves, so another can slide under the pointer: circles rest for half a second after such a click.
  const moved = useRef(0);
  // The line being moved as it stood when it was picked up: a refresh may show it with someone else before it is let go.
  const picked = useRef<Item | null>(null);
  const [giving, setGiving] = useState<{ person: TaskAssignee; anchor: HTMLElement } | null>(null);
  const projectList = project && listOf(project);

  // As many cards beside each other as fit at 312 px, none wider than 376 px; one column takes the width it has.
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const board = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!node) return;
    setWidth(node.clientWidth);
    observer.current = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.current.observe(node);
  }, []);
  const count = Math.max(1, Math.floor((width + GAP) / (MIN_CARD + GAP)));
  const cardWidth = count === 1 ? undefined : Math.min(MAX_CARD, Math.floor((width - (count - 1) * GAP) / count));

  const entries = useMemo<Entry[]>(() => {
    // `own`: a subtask the person added where they contribute.
    const rights = (task: CalendarEvent, item: { assignee?: TaskAssignee | null }, state: TaskState, own = false) => {
      const list = listOf(task);
      const refusal = paused ?? (list ? readOnlyReason(list) : null);
      const edits = !refusal || (own && !paused);
      const mine = !!me && item.assignee?.id === me;
      const takes = !paused && startTakes(list, item, state, me);
      const held = item.assignee && !mine ? t('{name} has this. Only {name} or someone who can edit the list can move it.', { name: item.assignee.name }) : null;
      return { list, edits, mayAssign: edits && !!list?.takes_assignees, takes, locked: paused ?? (list?.archived ? refusal : edits || mine || takes ? null : held ?? refusal) };
    };
    return (project ? [project] : tasks.filter(task => task.todo_status !== 'cancelled')).map(task => {
      const state = taskState(task), list = listOf(task);
      const head: Item = { id: task.id, title: task.title, state, assignee: task.assignee ?? null, task, ...rights(task, task, state) };
      // A done task keeps its subtasks as they are until it is opened again.
      const closed = state === 'done' ? { locked: paused ?? t('This task is done. Open it again to change its subtasks.'), takes: false, edits: false, mayAssign: false } : null;
      return {
        head, adds: !paused && state !== 'done' && (head.edits || list?.permission === 'contribute'),
        points: task.subtasks.map(subtask => ({
          id: subtask.id, title: subtask.title, state: subtaskState(subtask), assignee: subtask.assignee ?? null, task, subtask,
          ...rights(task, subtask, subtaskState(subtask), list?.permission === 'contribute' && subtask.created_by === me), ...closed,
        })),
      };
    });
  }, [tasks, project, listOf, me, paused]);

  const setState = (item: Item, state: TaskState, part?: Refocus['part'], keepFree?: boolean) => {
    if (part === 'circle') {
      const now = Date.now();
      if (now - moved.current < 500) return;
      moved.current = now;
    }
    if (part) refocus.current = { id: item.id, part };
    actions.moveItem(item, state, item.list, { keepFree });
    if (part) setSaid(t('{title} moved to {stateLabel}.', { title: item.title, stateLabel: STATE_LABELS[state] }));
  };
  /** Puts an item at `index` among the lines of its group: a subtask in its project's one shared order, a task in the person's own. */
  const place = (item: Item, among: readonly Item[], index: number) => {
    if (!item.subtask) {
      actions.placeTask(among.map(entry => entry.task), item.id, index, { key: `${SINGLE}|${item.state}`, of: task => `${SINGLE}|${taskState(task)}` });
      return;
    }
    const ids = item.task.subtasks.map(subtask => subtask.id);
    const from = ids.indexOf(item.id), at = ids.indexOf(among[index]?.id);
    if (from === -1 || at === -1 || from === at) return;
    ids.splice(at, 0, ...ids.splice(from, 1));
    actions.reorderSubtasks.mutate({ eventId: item.task.id, subtaskIds: ids });
  };

  // The groups of lines the view holds, filled while its cards are put together, and what each line says under its title.
  const columns: BoardColumn<Item>[] = [];
  const lines = new Map<string, { under?: ReactNode; order?: { up?: () => void; down?: () => void } }>();
  const holders = new Map<string, AssignTo>();
  const under = (item: Item, home: boolean) => {
    const parts = [
      // Outside its project's card an item names its project; a project standing as a line says how far it is.
      !home && item.subtask && <span key="project" className="min-w-0 break-words">{item.task.title}</span>,
      !item.subtask && item.task.subtasks.length > 0 && <span key="progress">{progressWords(item.task)}</span>,
      showLists && !project && !item.subtask && item.list && <ListTag key="list" list={item.list} />,
    ].filter(Boolean);
    return parts.length ? parts : undefined;
  };
  const zone = (group: string, state: TaskState, items: Item[], { label = STATE_LABELS[state], ordered = false, home = true, empty = TARGET }: { label?: string; ordered?: boolean; home?: boolean; empty?: ReactNode } = {}) => {
    const id = `${group}|${state}`;
    columns.push({ id, label, items, unordered: !ordered, empty });
    items.forEach((item, index) => lines.set(item.id, { under: under(item, home), order: ordered ? {
      up: index > 0 ? () => place(item, items, index - 1) : undefined, down: index < items.length - 1 ? () => place(item, items, index + 1) : undefined,
    } : undefined }));
    return id;
  };
  // An empty group lies over the heading of its card, which then takes the drop; the heading's controls stay in reach.
  const over = (group: ReactNode) => <div className="pointer-events-none absolute inset-0 flex">{group}</div>;

  const line = (item: Item, drag?: BoardCardDrag) => {
    const opens = !(paused ?? (item.list && readOnlyReason(item.list)));
    // A project's heading says when it is due before how far it is.
    const dated = !drag && !item.task.is_todo_only && item.state !== 'done';
    return (
      <BoardLine key={item.id} item={item} drag={drag} heading={!drag} actions={actions} timezone={timezone} me={me} refocus={refocus}
        under={dated ? [<span key="when" className={isOverdue(item.task) ? 'text-warning' : undefined}>{isOverdue(item.task) ? t('Overdue {when}', { when: taskWhen(item.task, timezone) }) : taskWhen(item.task, timezone)}</span>, ...(under(item, true) ?? [])]
          : drag ? lines.get(item.id)?.under : under(item, true)}
        order={drag ? lines.get(item.id)?.order : undefined} onState={(state, part, keepFree) => setState(item, state, part, keepFree)}
        onOpen={opens ? () => { refocus.current = { id: item.id, part: 'menu' }; onOpen(item.task); } : undefined} />
    );
  };

  const at = (items: readonly Item[], state: TaskState) => items.filter(item => item.state === state);
  /** A project's card: its heading, its bar, then its subtasks. `waiting`: only what is to do (By state). */
  const projectCard = ({ head, points, adds }: Entry, waiting = false): Card => {
    const group = `p:${head.id}`;
    const now = waiting ? [] : at(points, 'in_progress'), todo = at(points, 'open');
    const done = waiting ? [] : project ? at(points, 'done') : at(points, 'done').sort(newestFirst).slice(0, DONE_SHOWN);
    const nowId = waiting ? null : zone(group, 'in_progress', now, { ordered: head.edits });
    const todoId = zone(group, 'open', todo, { ordered: head.edits });
    const doneId = done.length ? zone(group, 'done', done) : null;
    return { key: head.id, weight: points.length + 3, draw: column => (
      <BoardCard label={head.title}>
        <div className="relative">
          {line(head)}
          <div className="px-2 pb-2.5 pt-1.5"><Pieces task={head.task} color={head.list?.color} /></div>
          {nowId && !now.length && over(column(nowId))}
        </div>
        {nowId && now.length > 0 && <Raised>{column(nowId)}</Raised>}
        <div className="px-1 touch:px-0">{todo.length > 0 && column(todoId)}{doneId && column(doneId)}</div>
        <div className="relative">
          {adds && <AddSubtask task={head.task} actions={actions} className="h-9 pl-[11px] touch:h-11" />}
          {!todo.length && over(column(todoId))}
        </div>
      </BoardCard>
    ) };
  };
  /** The tasks without subtasks in one card. */
  const singleCard = (singles: readonly Item[], waiting = false): Card | null => {
    const now = waiting ? [] : at(singles, 'in_progress'), todo = at(singles, 'open');
    if (!now.length && !todo.length) return null;
    const nowId = waiting ? null : zone(SINGLE, 'in_progress', now, { ordered: !paused });
    const todoId = zone(SINGLE, 'open', todo, { ordered: !paused });
    return { key: SINGLE, weight: now.length + todo.length + 2, draw: column => (
      <BoardCard label={t('Single tasks')}>
        <div className="relative">
          <CardHead title={t('Single tasks')} meta={waiting ? t('{count} to do', { count: todo.length }) : now.length ? t('{open} open, {count} in progress', { open: now.length + todo.length, count: now.length }) : t('{open} open', { open: todo.length })} />
          {nowId && !now.length && over(column(nowId))}
        </div>
        {nowId && now.length > 0 && <Raised>{column(nowId)}</Raised>}
        <div className="px-1 touch:px-0">{todo.length > 0 && column(todoId)}</div>
        <div className="relative">
          <CardAction onClick={onNew}>{t('Add a task')}</CardAction>
          {!todo.length && over(column(todoId))}
        </div>
      </BoardCard>
    ) };
  };
  const pack = (cards: readonly (Card | null)[], columnCount: number, column: (id: string) => ReactNode) =>
    <Pack columns={columnCount} width={cardWidth} cards={cards.flatMap(card => card ? [{ ...card, node: card.draw(column) }] : [])} />;

  const live = entries.filter(entry => project || entry.head.state !== 'done');
  const projects = live.filter(entry => entry.points.length > 0), singles = live.filter(entry => !entry.points.length).map(entry => entry.head);
  const doneTasks = project ? [] : entries.filter(entry => entry.head.state === 'done').map(entry => entry.head);

  const byProject = (): Draw => {
    const cards = [...projects.map(entry => projectCard(entry)), singleCard(singles),
      doneTasks.length ? { key: 'done', weight: 1, draw: () => <BoardCard label={tc('state', 'Done')} className="!py-1"><OlderDone count={doneTasks.length} to={doneView} /></BoardCard> } : null];
    return column => cards.some(Boolean) ? pack(cards, count, column)
      : <EmptyState icon={Columns3} title={t('No open tasks')} action={<Button variant="outline" onClick={onNew}><Plus aria-hidden="true" />{t('New task')}</Button>} />;
  };

  const byState = (): Draw => {
    const waits = (entry: Entry) => entry.points.some(point => point.state === 'open');
    // A project with nothing left to do stands as a line of its own, so it can be finished.
    const now = live.flatMap(entry => entry.points.length ? [...(entry.head.state === 'in_progress' && !waits(entry) ? [entry.head] : []), ...at(entry.points, 'in_progress')] : at([entry.head], 'in_progress'));
    const allDone = [...projects.filter(entry => entry.head.state !== 'done').flatMap(entry => at(entry.points, 'done')), ...at(live.map(entry => entry.head), 'done'), ...doneTasks].sort(newestFirst);
    const done = project ? allDone : allDone.slice(0, DONE_SHOWN);
    const older = doneTasks.length - done.filter(item => !item.subtask).length;
    const nowId = zone(STATE, 'in_progress', now, { home: false, empty: nothing(t('Nothing in progress')) });
    const doneId = zone(STATE, 'done', done, { home: false, empty: nothing(t('Nothing done yet')) });
    const cards = [...projects.filter(entry => entry.head.state !== 'done' && (waits(entry) || entry.head.state === 'open')).map(entry => projectCard(entry, true)), singleCard(singles, true)];
    const waiting = projects.reduce((sum, entry) => sum + (entry.head.state === 'done' ? 0 : at(entry.points, 'open').length), 0) + at(singles, 'open').length;
    return column => {
      const running = <BoardCard label={t('In progress')}><StateHead title={t('In progress')} count={now.length} /><Raised>{column(nowId)}</Raised></BoardCard>;
      const finished = <BoardCard label={tc('state', 'Done')}><StateHead title={tc('state', 'Done')} count={allDone.length} /><div className="px-1 touch:px-0">{column(doneId)}</div><OlderDone count={older} to={doneView} /></BoardCard>;
      // Beside the panels its heading stands level with theirs, which have a card's edge above them.
      const todo = (columnCount: number) => <section aria-label={t('To do')} className={count === 1 ? 'min-w-0' : 'min-w-0 pt-2.5'}><StateHead title={t('To do')} count={waiting} />{pack(cards, columnCount, column)}</section>;
      // On a phone they follow each other: In progress, To do, Done.
      return count === 1 ? <div className="grid max-w-[30rem]" style={{ gap: GAP }}>{running}{todo(1)}{finished}</div>
        : <div className="flex items-start" style={{ gap: GAP }}><div className="grid shrink-0" style={{ gap: GAP, width: cardWidth }}>{running}{finished}</div>{todo(count - 1)}</div>;
    };
  };

  const byPerson = (): Draw => {
    // Subtasks, tasks without subtasks, and a project only when it is itself given to someone; done is left out.
    const open = live.filter(entry => entry.head.state !== 'done').flatMap(entry => entry.points.length ? [...(entry.head.assignee ? [entry.head] : []), ...entry.points.filter(point => point.state !== 'done')] : [entry.head]);
    const people = new Map(open.flatMap(item => item.assignee ? [[item.assignee.id, item.assignee] as const] : []));
    const gives = open.some(item => item.mayAssign);
    const self = user && (people.has(user.id) || gives) ? people.get(user.id) ?? { id: user.id, name: user.full_name || user.email, sees: true } : null;
    const free = open.filter(item => !item.assignee);
    const card = (person: TaskAssignee | null): Card => {
      const group = person ? `person:${person.id}` : FREE, you = !!person && person.id === me;
      const label = !person ? t('Free to take') : you ? t('You') : person.name;
      const items = person ? open.filter(item => item.assignee?.id === person.id) : free;
      const now = at(items, 'in_progress'), todo = at(items, 'open');
      holders.set(group, person);
      const nowId = now.length ? zone(group, 'in_progress', now, { label, home: false }) : null;
      const todoId = zone(group, 'open', todo, { label, home: false });
      const load = [now.length && t('{count} in progress', { count: now.length }), todo.length && t('{count} to do', { count: todo.length })].filter(Boolean).join(', ') || t('Nothing right now');
      return { key: group, weight: items.length + 2, draw: column => (
        <BoardCard label={label}>
          <div className="relative">
            <CardHead title={label} badge={<PersonBadge person={person ?? undefined} you={you} />} meta={person ? load : items.length ? tn('{count} item nobody has', '{count} items nobody has', items.length) : t('Nothing is free')} />
            {!items.length && over(column(todoId))}
          </div>
          {nowId && <Raised>{column(nowId)}</Raised>}
          <div className="px-1 touch:px-0">{items.length > 0 && column(todoId)}</div>
          {person && gives && <CardAction onClick={anchor => setGiving({ person, anchor })}>{you ? t('Take a free item') : t('Give a free item')}</CardAction>}
        </BoardCard>
      ) };
    };
    const cards = [card(null), ...(self ? [card(self)] : []), ...[...people.values()].filter(person => person.id !== me).sort((a, b) => a.name.localeCompare(b.name)).map(card)];
    return column => <>
      {pack(cards, count, column)}
      <FreeItems anchor={giving?.anchor ?? null} to={giving && giving.person.id === me ? null : giving?.person.name ?? null} items={free.filter(item => item.mayAssign)} onClose={() => setGiving(null)}
        onGive={item => giving && assignItem(actions, item, giving.person, undefined, true)} />
    </>;
  };

  const draw = by === 'person' ? byPerson() : by === 'state' ? byState() : byProject();

  const move = ({ item, to, index }: BoardMove<Item>) => {
    if (by === 'person') {
      // A drop on a person gives the item; it never changes its state. One picked up from "Free to take" goes only while it is still free,
      // and one that changed hands while it was held goes nowhere.
      const person = holders.get(groupOf(to)) ?? null, was = picked.current?.id === item.id ? picked.current : item;
      if ((was.assignee?.id ?? null) !== (item.assignee?.id ?? null)) actions.changed();
      else if ((item.assignee?.id ?? null) !== (person?.id ?? null)) assignItem(actions, item, person, undefined, !was.assignee);
    } else if (stateOf(to) !== item.state) setState(item, stateOf(to));
    else if (index !== null) place(item, columns.find(column => column.id === to)?.items ?? [], index);
  };
  // A line goes to another state of its own card or to a state's panel, never to another project.
  const canMoveTo = (item: Item, to: string) => by === 'person' ? item.mayAssign
    : !item.locked && !(startsOnly(item) && stateOf(to) !== 'in_progress') && (groupOf(to) === STATE || groupOf(to) === homeOf(item));

  return (
    <>
      {project && <p className="mb-4"><Link to={listBoard} className={`${ROW_LINK} text-sm text-muted-foreground`}><ChevronLeft aria-hidden="true" className="-ml-1 mr-0.5 inline h-4 w-4 align-[-3px]" />{showLists ? t('Back to all lists') : projectList?.name ? t('Back to {name}', { name: projectList.name }) : t('Back to the board')}</Link></p>}
      <p role="status" className="sr-only">{said}</p>
      {/* The lines of a group stand close, and the ring of a group under the pointer hugs them. */}
      <div ref={board} className="[&_ul]:!space-y-0 [&_ul]:!ring-offset-0">
        <SortableBoard columns={columns} getId={itemId} getName={itemName} onMove={move} onPick={item => { picked.current = item; }} canMoveTo={canMoveTo} holdCard
          canDrag={item => by === 'person' ? item.mayAssign : !item.locked} layout={column => draw(column)}>
          {line}
        </SortableBoard>
      </div>
    </>
  );
}
