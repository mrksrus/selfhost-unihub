import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useAfterMenu } from '@/hooks/use-after-menu';
import type { AssignTo } from '@/hooks/use-task-actions';
import { formatEventTime, type CalendarCalendar, type CalendarEvent, type CalendarSubtask, type TaskAssignee } from '@/lib/calendar-api';
import { STATE_LABELS, dueDay, isOverdue, taskWhen, type TaskState } from '@/lib/tasks';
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
  /** It is given to the person looking at it. */
  mine: boolean;
  /** The person may give it to someone. */
  mayAssign: boolean;
  /** Why the person cannot move it between states; null when they can. */
  locked: string | null;
}

const STATES = Object.keys(STATE_LABELS) as TaskState[];

/**
 * A task or subtask on a board: its row in a box. The circle ticks it, the
 * title opens the task, the initials open the picker, the ≡ handle moves it,
 * and the menu holds every move for those who do not drag.
 */
export function BoardCard({ card, drag, list, timezone, refocus, open = false, onState, onAssign, onEdit, onBoard }: {
  card: Card; drag: BoardCardDrag; list: CalendarCalendar; timezone: string | null;
  /** Its task is open beside the board. */
  open?: boolean;
  refocus?: MutableRefObject<Refocus | null>;
  onState: (state: TaskState) => void;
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
  const moveBy = (part: Refocus['part'], next: TaskState) => { if (refocus) refocus.current = { id: card.id, part }; onState(next); };
  const { task, subtask, state } = card;
  const done = state === 'done';
  const due = subtask?.due_date ? dueDay(subtask.due_date, timezone) : null;
  const late = !done && (subtask ? due?.section === 'overdue' : isOverdue(task));
  const when = subtask ? due?.label : done && task.done_at ? `Done ${formatEventTime(task.done_at, 'd MMM', timezone)}` : task.is_todo_only ? null : taskWhen(task, timezone);
  const reasonId = `card-${card.id}-locked`;
  return (
    <li ref={drag.setNodeRef} style={drag.style} {...drag.card}
      className={cn('group rounded-row bg-muted p-3', drag.handle && 'cursor-grab', drag.dragging && 'bg-transparent outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:invisible', drag.overlay && 'cursor-grabbing shadow-lg ring-1 ring-accent', open && !drag.dragging && 'ring-2 ring-accent')}>
      <div className="grid grid-cols-[auto_1fr_auto] gap-x-3">
        <StateCircle ref={circle} state={state} title={card.title} color={list.color} reason={card.locked ?? undefined} onToggle={() => moveBy('circle', done ? 'open' : 'done')} />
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
                <DropdownMenuItem key={next} disabled={!!card.locked || next === state} aria-describedby={card.locked ? reasonId : undefined} onClick={() => moveBy('menu', next)}>Move to {STATE_LABELS[next]}</DropdownMenuItem>
              ))}
              {(card.mayAssign || card.mine) && <DropdownMenuSeparator />}
              {card.mayAssign && <DropdownMenuItem onClick={menu.then(() => setPicker(menuButton.current))}>Assign…</DropdownMenuItem>}
              {card.mine && <DropdownMenuItem onClick={() => onAssign(null)}>Hand back</DropdownMenuItem>}
              {(onEdit || onBoard) && <DropdownMenuSeparator />}
              {onEdit && <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>}
              {onBoard && <DropdownMenuItem onClick={onBoard}>Open as board</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {(when || card.assignee || (!subtask && task.subtasks.length > 0)) && (
          // The initials sit clear of the menu above them, so their tap areas never overlap on a touch screen.
          <div className="col-span-2 col-start-2 mt-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {when && <span className={cn(late && 'text-warning')}>{late && <span className="sr-only">Overdue, </span>}{when}</span>}
            {!subtask && <TaskProgress task={task} color={list.color} />}
            {card.assignee && <span className="-mr-1 ml-auto"><AssigneeMark person={card.assignee} onOpen={card.mayAssign || card.mine ? setPicker : undefined} /></span>}
          </div>
        )}
      </div>
      <AssigneePicker anchor={picker} onClose={() => setPicker(null)} list={list} current={card.assignee} mayAssign={card.mayAssign} onChoose={onAssign} />
    </li>
  );
}
