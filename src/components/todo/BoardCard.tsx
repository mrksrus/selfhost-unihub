import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useAfterMenu } from '@/hooks/use-after-menu';
import type { AssignTo } from '@/hooks/use-task-actions';
import { formatEventTime, type CalendarCalendar, type CalendarEvent, type CalendarSubtask, type TaskAssignee } from '@/lib/calendar-api';
import { STATE_LABELS, TEAM_LISTS_ONLY, dueDay, isOverdue, subtaskState, taskWhen, type TaskState } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { BoardCardDrag } from '@/components/ui/sortable-board';
import { DragHandle } from '@/components/ui/sortable-list';
import { AssigneePicker } from '@/components/todo/AssigneePicker';
import { AssigneeMark, StateCircle } from '@/components/todo/TaskMarks';
import { TaskProgress } from '@/components/todo/TaskRow';

/** The control of a card that takes the focus once the card is drawn in its new column. */
export interface Refocus { id: string; part: 'menu' | 'circle' }

/** What a board shows as a card: a task of a list, or a subtask of a project (`subtask` set, `task` its project). */
export interface Card {
  id: string;
  title: string;
  state: TaskState;
  assignee: TaskAssignee | null;
  task: CalendarEvent;
  subtask?: CalendarSubtask;
  /** The list it is in, which decides its colour, its rights and whom its picker offers; none for a task without a list. */
  list?: CalendarCalendar;
  /** The person may change it: edit a task, or for a subtask also one they added where they contribute. */
  edits: boolean;
  /** The person may give it to someone: they may change it and its list takes assignees. */
  mayAssign: boolean;
  /** Why the person cannot move it between states; null when they can. */
  locked: string | null;
  /** Starting it gives it to the person, also where it is locked otherwise. */
  takes: boolean;
}

const STATES = Object.keys(STATE_LABELS) as TaskState[];

/**
 * A task or subtask on a board: its row in a box. The circle takes it to its
 * next state, the title opens the task, the initials open the picker, the ≡
 * handle moves it, and the menu holds every move for those who do not drag.
 */
export function BoardCard({ card, drag, timezone, refocus, open = false, showList = false, onState, onAssign, onEdit, onBoard }: {
  card: Card; drag: BoardCardDrag; timezone: string | null;
  /** Its task is open beside the board. */
  open?: boolean;
  /** The board holds several lists: the card names its own. */
  showList?: boolean;
  refocus?: MutableRefObject<Refocus | null>;
  /** claim: Start & assign. */
  onState: (state: TaskState, claim?: true) => void;
  onAssign: (person: AssignTo, share?: boolean) => void;
  /** Opens the task for editing; absent for a subtask and for someone who cannot edit. */
  onEdit?: () => void;
  onBoard?: () => void;
}) {
  const menuButton = useRef<HTMLButtonElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const menu = useAfterMenu();
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  // Kept after use: a refused move draws the card anew in its old column, and the control takes the focus again there.
  useEffect(() => {
    const target = refocus?.current;
    if (target?.id === card.id && document.activeElement === document.body) (target.part === 'circle' ? circle : menuButton).current?.focus();
  }, [card.id, refocus]);
  const moveBy = (part: Refocus['part'], next: TaskState, claim?: true) => { if (refocus) refocus.current = { id: card.id, part }; onState(next, claim); };
  const { task, subtask, state, list } = card;
  const done = state === 'done';
  const due = subtask?.due_date ? dueDay(subtask.due_date, timezone) : null;
  const late = !done && (subtask ? due?.section === 'overdue' : isOverdue(task));
  const when = subtask ? due?.label : done && task.done_at ? `Done ${formatEventTime(task.done_at, 'd MMM', timezone)}` : task.is_todo_only ? null : taskWhen(task, timezone);
  const reasonId = `card-${card.id}-locked`;
  // A list from a calendar server takes no assignees: the entry stays in the menu, greyed, under the server's reason.
  const unassignable = card.edits && !!list && !card.mayAssign;
  const teamReasonId = `card-${card.id}-team`;
  const started = subtask ? [] : task.subtasks.filter(point => subtaskState(point) === 'in_progress');
  return (
    <li ref={drag.setNodeRef} style={drag.style} {...drag.card}
      className={cn('group rounded-row bg-muted p-3', drag.handle && 'cursor-grab', drag.dragging && 'bg-transparent outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:invisible', drag.overlay && 'cursor-grabbing shadow-lg ring-1 ring-accent', open && !drag.dragging && 'ring-2 ring-accent')}>
      <div className="grid grid-cols-[auto_1fr_auto] gap-x-3">
        <StateCircle ref={circle} state={state} title={card.title} color={list?.color} reason={card.locked ?? undefined} onState={next => moveBy('circle', next)} />
        {onEdit
          ? <button type="button" id={drag.overlay ? undefined : `card-open-${card.id}`} onClick={onEdit} className={cn('flex min-w-0 items-start self-start break-words rounded-sm text-left text-sm font-medium touch:min-h-10 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', done && 'text-muted-foreground line-through')}>{card.title}</button>
          : <p className={cn('min-w-0 break-words text-sm font-medium', done && 'text-muted-foreground line-through')}>{card.title}</p>}
        <div className="relative -my-1 -mr-1 flex items-start touch:gap-x-1">
          {/* A mouse grips the whole card, so there the handle takes no room from the title and shows only under keyboard focus. */}
          {drag.handle && <DragHandle {...drag.handle} label={`Move ${card.title}`}
            className="[@media(hover:hover)]:absolute [@media(hover:hover)]:right-8 [@media(hover:hover)]:bg-muted [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:opacity-100" />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={menuButton} variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`More actions for ${card.title}`}><MoreHorizontal aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={menu.onCloseAutoFocus}>
              {card.locked && <DropdownMenuItem id={reasonId} disabled className="max-w-64 whitespace-normal">{card.locked}</DropdownMenuItem>}
              {STATES.map(next => (
                next === 'in_progress' && card.takes
                  ? <DropdownMenuItem key={next} onClick={() => moveBy('menu', next, true)}>Start &amp; assign</DropdownMenuItem>
                  : <DropdownMenuItem key={next} disabled={!!card.locked || next === state} aria-describedby={card.locked ? reasonId : undefined} onClick={() => moveBy('menu', next)}>Move to {STATE_LABELS[next]}</DropdownMenuItem>
              ))}
              {(card.mayAssign || unassignable) && <DropdownMenuSeparator />}
              {unassignable && <DropdownMenuItem id={teamReasonId} disabled className="max-w-64 whitespace-normal">{TEAM_LISTS_ONLY}</DropdownMenuItem>}
              {(card.mayAssign || unassignable) && <DropdownMenuItem disabled={unassignable} aria-describedby={unassignable ? teamReasonId : undefined} onClick={menu.then(() => setPicker(menuButton.current))}>Assign…</DropdownMenuItem>}
              {(onEdit || onBoard) && <DropdownMenuSeparator />}
              {onEdit && <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>}
              {onBoard && <DropdownMenuItem onClick={onBoard}>Open as board</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {(when || card.assignee || (!subtask && task.subtasks.length > 0) || (showList && list)) && (
          // The initials sit clear of the menu above them, so their tap areas never overlap on a touch screen.
          <div className="col-span-2 col-start-2 mt-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {when && <span className={cn(late && 'text-warning')}>{late && <span className="sr-only">Overdue, </span>}{when}</span>}
            {/* On a touch screen the words' tap area ends where the title's begins and reaches down to the card's edge instead. */}
            {!subtask && <TaskProgress task={task} color={list?.color} onBoard={onBoard} linkClass="touch:-mb-4 touch:-mt-2 touch:pb-4 touch:pt-2" />}
            {showList && list && <span className="inline-flex min-w-0 items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} /><span className="truncate">{list.name}</span></span>}
            {card.assignee && <span className="-mr-1 ml-auto"><AssigneeMark person={card.assignee} onOpen={card.mayAssign ? setPicker : undefined} /></span>}
            {started.length > 0 && <span className="basis-full break-words"><span className="text-accent">In progress:</span> {started.map(point => point.title).join(', ')}</span>}
          </div>
        )}
      </div>
      {list && <AssigneePicker anchor={picker} onClose={() => setPicker(null)} list={list} current={card.assignee} onChoose={onAssign} />}
    </li>
  );
}
