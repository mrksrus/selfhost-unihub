import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil, X } from 'lucide-react';
import { AuthContext } from '@/contexts/auth-context';
import { useSourceEmailUnlink } from '@/hooks/use-source-email-unlink';
import type { TaskActions } from '@/hooks/use-task-actions';
import { formatEventTime, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import type { CalendarPermission } from '@/lib/calendar-shares-api';
import { STATE_LABELS, statusFor, taskSection, taskState, taskWhen, undatedRefusal, type TaskState } from '@/lib/tasks';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AssigneePicker } from '@/components/todo/AssigneePicker';
import { SourceEmailBlock } from '@/components/todo/SourceEmail';
import { Initials, StateCircle } from '@/components/todo/TaskMarks';
import { Subtasks, TaskProgress } from '@/components/todo/TaskRow';

interface Props {
  task: CalendarEvent;
  actions: TaskActions;
  timezone: string | null;
  onEdit: (task: CalendarEvent) => void;
  onMove: (task: CalendarEvent) => void;
  onMoveList?: (task: CalendarEvent) => void;
  /** The list a move not confirmed yet goes to; the task's day and list wait for it. */
  movingTo?: string | null;
  canReorder?: boolean;
  level?: CalendarPermission;
  list?: CalendarCalendar;
  onBoard?: (task: CalendarEvent) => void;
  onClose: () => void;
}

const STATES = Object.keys(STATE_LABELS) as TaskState[];
const value = 'h-7 max-w-full gap-1.5 px-2.5 text-xs';

/**
 * A task beside its board on a wide window: what its row shows, each value a
 * control that saves at once through the row's own actions. The title, notes,
 * times and reminders are changed in the dialog behind Edit, so nothing
 * typed here can be left unsaved. Escape closes it.
 */
export function TaskPanel({ task, actions, timezone, onEdit, onMove, onMoveList, movingTo = null, canReorder = true, level, list, onBoard, onClose }: Props) {
  const me = useContext(AuthContext)?.user?.id;
  const unlink = useSourceEmailUnlink();
  const panel = useRef<HTMLElement>(null);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const edits = !level || level === 'edit' || level === 'manage';
  const contributes = level === 'contribute';
  const mine = !!me && task.assignee?.id === me && !list?.archived;
  const state = taskState(task);
  const done = state === 'done';
  const moving = movingTo !== null;
  const dates = edits && canReorder && !done && !moving;
  const undatedReason = undatedRefusal(task, list);

  // The card takes the focus when a task opens in it, so a screen reader lands on what just appeared.
  useEffect(() => { panel.current?.focus(); }, [task.id]);
  // Escape closes the card unless something else took the key: a menu or dialog, a move with the keyboard, a field being typed in.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, [aria-pressed="true"]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const row = (label: string, control: ReactNode) => <><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0">{control}</dd></>;
  const fixed = (content: ReactNode) => <span className="inline-flex h-7 max-w-full items-center gap-1.5 px-2.5 text-xs">{content}</span>;
  const listName = list && <><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} /><span className="truncate">{list.name}</span></>;
  const person = task.assignee ? <><Initials person={task.assignee} className="h-4 w-4" /><span className="truncate">{task.assignee.id === me ? 'You' : task.assignee.name}</span></> : 'Nobody';

  return (
    <aside ref={panel} tabIndex={-1} aria-label={task.title}
      className="sticky top-0 max-h-[70dvh] w-80 shrink-0 space-y-4 self-start overflow-y-auto rounded-card bg-card p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <div className="flex items-start justify-between gap-2">
        <p className="pt-1.5 text-xs text-muted-foreground">Changed {formatEventTime(task.updated_at, 'd MMM, HH:mm', timezone)}</p>
        <div className="-mr-1.5 -mt-1 flex shrink-0">
          {edits && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${task.title}`} title="Edit" disabled={moving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button>}
          <Button variant="ghost" size="icon-sm" aria-label="Close the task" title="Close" onClick={onClose}><X aria-hidden="true" /></Button>
        </div>
      </div>
      <div className="flex gap-3">
        <StateCircle state={state} title={task.title} color={list?.color} reason={edits || mine ? undefined : 'Only people who can edit this list, or the person a task is given to, tick it'}
          onToggle={() => actions.setStatus.mutate({ id: task.id, todo_status: done ? null : 'done' })} />
        <h2 className="min-w-0 break-words text-lg font-semibold leading-6">{task.title}</h2>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5 text-sm">
        {row('Due', dates ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className={value} aria-label={`Due: ${taskWhen(task, timezone)}`}>{taskWhen(task, timezone)}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {taskSection(task, timezone) !== 'today' && <DropdownMenuItem onClick={() => actions.doToday(task, timezone)}>Do today</DropdownMenuItem>}
              {!task.is_todo_only && <DropdownMenuItem onClick={() => onMove(task)}>Move to another time</DropdownMenuItem>}
              {!task.is_todo_only && undatedReason && <DropdownMenuItem id={`panel-${task.id}-undated`} disabled className="max-w-64 whitespace-normal">{undatedReason}</DropdownMenuItem>}
              {!task.is_todo_only && <DropdownMenuItem disabled={!!undatedReason} aria-describedby={undatedReason ? `panel-${task.id}-undated` : undefined} onClick={() => actions.noDate(task)}>No date</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : fixed(moving ? `Moving to ${movingTo}…` : taskWhen(task, timezone)))}
        {list && row('List', edits && onMoveList && !moving
          ? <Button variant="outline" size="sm" className={value} aria-label={`List: ${list.name}`} onClick={() => onMoveList(task)}>{listName}</Button> : fixed(listName))}
        {list && row('Assigned to', !done && (edits || mine)
          ? <Button variant="outline" size="sm" className={value} aria-label={`Assigned to: ${task.assignee?.name ?? 'nobody'}`} onClick={event => setPicker(event.currentTarget)}>{person}</Button> : fixed(person))}
        {row('State', edits || mine ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className={value} aria-label={`State: ${STATE_LABELS[state]}`}>{STATE_LABELS[state]}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {STATES.map(next => <DropdownMenuItem key={next} disabled={next === state} onClick={() => actions.setStatus.mutate({ id: task.id, todo_status: statusFor(next) })}>Move to {STATE_LABELS[next]}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : fixed(STATE_LABELS[state]))}
      </dl>
      {task.description && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{task.description}</p>}
      {task.source_email && <SourceEmailBlock source={task.source_email} timezone={timezone} onUnlink={done ? undefined : () => unlink.mutate(task)} unlinking={unlink.isPending} />}
      {(task.subtasks.length > 0 || (!done && (edits || contributes))) && (
        <section aria-label="Subtasks">
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Subtasks</h3>
            {onBoard && task.subtasks.length > 0 && <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => onBoard(task)}>Open as board</Button>}
          </div>
          <div className="mb-1.5 text-xs text-muted-foreground"><TaskProgress task={task} color={list?.color} /></div>
          <Subtasks task={task} actions={actions} readOnly={done || !(edits || contributes)} ownOnly={contributes} canReorder={canReorder && !done && edits} autoFocus={false} list={list} timezone={timezone} compact />
        </section>
      )}
      {list && <AssigneePicker anchor={picker} onClose={() => setPicker(null)} list={list} current={task.assignee ?? null} mayAssign={edits}
        onChoose={(chosen, share) => actions.assign.mutate({ id: task.id, person: chosen, share, handBack: !chosen && mine })} />}
    </aside>
  );
}
