import { useContext, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { AuthContext } from '@/contexts/auth-context';
import type { AssignTo, TaskActions } from '@/hooks/use-task-actions';
import type { CalendarCalendar, CalendarEvent } from '@/lib/calendar-api';
import { STATE_LABELS, statusFor, subtaskState, taskState, type TaskState } from '@/lib/tasks';
import { readOnlyReason } from '@/components/calendar/calendar-access';
import { ROW_LINK } from '@/components/admin/person-words';
import { SortableBoard, type BoardColumn, type BoardMove } from '@/components/ui/sortable-board';
import { BoardCard, type Card, type Refocus } from '@/components/todo/BoardCard';
import { Initials } from '@/components/todo/TaskMarks';
import { TaskProgress } from '@/components/todo/TaskRow';

const NOBODY = 'nobody';
/** The Done column shows the most recent; the Done view has them all. */
const DONE_SHOWN = 20;
const cardId = (card: Card) => card.id;
const cardName = (card: Card) => card.title;
const doneAt = (card: Card) => new Date(card.task.done_at ?? card.task.updated_at).getTime();

interface Props {
  /** The list's tasks in the person's order, done ones included. */
  tasks: readonly CalendarEvent[];
  /** A task whose subtasks are the cards, in place of the list's tasks. */
  project?: CalendarEvent;
  list: CalendarCalendar;
  by: 'state' | 'person';
  actions: TaskActions;
  timezone: string | null;
  /** Why nothing can be moved right now (offline); the board is read then. */
  paused?: string | null;
  onEdit: (task: CalendarEvent) => void;
  /** The task that is open beside the board; its card is ringed. */
  openId?: string | null;
  onBoard: (task: CalendarEvent) => void;
  /** Where the list's own board and its Done view are. */
  listBoard: string;
  doneView: string;
}

/**
 * A list's tasks, or a project's subtasks, as cards in columns: by state
 * (To do, In progress, Done) or by the person each is given to. A drop in
 * another column changes the state or the person; a drop within a column the
 * person's own order (a project's subtasks share one). The server decides
 * who may do what; a card the person cannot move has no handle and says why
 * in its menu.
 */
export function TaskBoard({ tasks, project, list, by, actions, timezone, paused = null, onEdit, openId = null, onBoard, listBoard, doneView }: Props) {
  const me = useContext(AuthContext)?.user?.id;
  // A move from a card's menu is told to a screen reader here; a drag announces itself.
  const [said, setSaid] = useState('');
  // The card a menu or its circle just moved to another column: a new element there, whose control takes the focus back.
  const refocus = useRef<Refocus | null>(null);
  const refusal = paused ?? readOnlyReason(list);
  const edits = !refusal;

  const cards = useMemo<Card[]>(() => {
    const locked = (mine: boolean, changes: boolean) => paused ?? (list.archived ? refusal : changes || mine ? null : refusal ?? 'Only the person this is given to moves it.');
    if (project) return project.subtasks.map(subtask => {
      const mine = !!me && subtask.assignee?.id === me;
      const changes = edits || (list.permission === 'contribute' && !paused && subtask.created_by === me);
      return { id: subtask.id, title: subtask.title, state: subtaskState(subtask), assignee: subtask.assignee ?? null, task: project, subtask, mine, mayAssign: changes, locked: locked(mine, changes) };
    });
    return tasks.filter(task => task.todo_status !== 'cancelled').map(task => {
      const mine = !!me && task.assignee?.id === me;
      return { id: task.id, title: task.title, state: taskState(task), assignee: task.assignee ?? null, task, mine, mayAssign: edits, locked: locked(mine, edits) };
    });
  }, [tasks, project, list, me, edits, refusal, paused]);

  const columns = useMemo<BoardColumn<Card>[]>(() => {
    if (by === 'state') return (Object.keys(STATE_LABELS) as TaskState[]).map(state => {
      const all = cards.filter(card => card.state === state);
      // Tasks done most recently first; a project's subtasks keep their shared order.
      const items = state === 'done' && !project ? [...all].sort((a, b) => doneAt(b) - doneAt(a)).slice(0, DONE_SHOWN) : all;
      return { id: state, label: STATE_LABELS[state], items,
        heading: <>{STATE_LABELS[state]}<span className="text-xs font-normal tabular-nums text-muted-foreground">{all.length}</span></>,
        footer: all.length > items.length && <Link to={doneView} className={`${ROW_LINK} mt-2 px-2 text-sm text-accent`}>All done ({all.length})</Link> };
    });
    const open = cards.filter(card => card.state !== 'done');
    const people = new Map(open.flatMap(card => card.assignee ? [[card.assignee.id, card.assignee] as const] : []));
    const column = (id: string, label: string, person?: { name: string; sees: boolean }) => {
      const items = open.filter(card => (card.assignee?.id ?? NOBODY) === id);
      const done = cards.filter(card => card.state === 'done' && (card.assignee?.id ?? NOBODY) === id).length;
      return { id, label, items, heading: <>
        {person && <Initials person={person} />}
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 text-xs font-normal text-muted-foreground">{items.length} open{done > 0 && `, ${done} done`}</span>
      </> };
    };
    return [column(NOBODY, 'Nobody'), ...[...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map(person => column(person.id, person.name, person))];
  }, [cards, by, project, doneView]);

  const setState = (card: Card, state: TaskState) => {
    if (card.subtask) actions.setSubtaskState(card.task.id, card.subtask.id, state, card.state);
    else actions.setStatus.mutate({ id: card.id, todo_status: statusFor(state) });
  };
  const assign = (card: Card, person: AssignTo, share?: boolean) => {
    if (card.subtask) actions.assignSubtask(card.task.id, card.subtask.id, person, share);
    else actions.assign.mutate({ id: card.id, person, share, handBack: !person && card.mine });
  };
  const move = ({ item, to, index }: BoardMove<Card>) => {
    if (index === null) {
      if (by === 'state') setState(item, to as TaskState);
      else assign(item, cards.find(card => card.assignee?.id === to)?.assignee ?? null);
      return;
    }
    const column = columns.find(entry => entry.id === to)?.items ?? [];
    if (project) {
      // A place among the column's cards is a place in the project's one shared order.
      const ids = project.subtasks.map(subtask => subtask.id);
      const from = ids.indexOf(item.id), at = ids.indexOf(column[index]?.id);
      if (from === -1 || at === -1) return;
      ids.splice(at, 0, ...ids.splice(from, 1));
      actions.reorderSubtasks.mutate({ eventId: project.id, subtaskIds: ids });
    } else if (to !== 'done') {
      actions.placeTask(column.map(card => card.task), item.id, index, { key: to, of: task => by === 'state' ? taskState(task) : task.assignee?.id ?? NOBODY });
    }
  };

  return (
    <>
      {project && (
        <header className="mb-5 space-y-1.5">
          <Link to={listBoard} className={`${ROW_LINK} text-sm text-muted-foreground`}><ChevronLeft aria-hidden="true" className="-ml-1 mr-0.5 inline h-4 w-4 align-[-3px]" />Back to {list.name}</Link>
          <h2 className="break-words text-lg font-semibold">{project.title}</h2>
          <div className="text-xs text-muted-foreground"><TaskProgress task={project} color={list.color} /></div>
        </header>
      )}
      <p role="status" className="sr-only">{said}</p>
      <SortableBoard columns={columns} getId={cardId} getName={cardName} onMove={move} canSort={!project || edits}
        canDrag={card => by === 'state' ? !card.locked : card.mayAssign}>
        {(card, drag) => (
          <BoardCard key={card.id} card={card} drag={drag} list={list} timezone={timezone} refocus={refocus} open={!card.subtask && card.id === openId}
            onState={state => { setState(card, state); setSaid(`${card.title} moved to ${STATE_LABELS[state]}.`); }}
            onAssign={(person, share) => assign(card, person, share)}
            onEdit={!card.subtask && edits ? () => onEdit(card.task) : undefined}
            onBoard={!card.subtask && card.task.subtasks.length > 0 ? () => onBoard(card.task) : undefined} />
        )}
      </SortableBoard>
    </>
  );
}
