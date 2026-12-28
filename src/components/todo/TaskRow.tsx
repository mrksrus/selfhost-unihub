import { useContext, useRef, useState, type FormEvent, type RefObject } from 'react';
import { CalendarClock, Loader2, MapPin, MoreHorizontal, Plus, Sun, UserPlus } from 'lucide-react';
import { formatEventTime, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import { NEXT_STATE, TEAM_LISTS_ONLY, dueDay, isOverdue, progressOf, startTakes, subtaskState, taskSection, taskState, taskWhen, tickRefusal, undatedRefusal } from '@/lib/tasks';
import type { TaskActions } from '@/hooks/use-task-actions';
import { useAfterMenu } from '@/hooks/use-after-menu';
import { useSourceEmailUnlink } from '@/hooks/use-source-email-unlink';
import { AuthContext } from '@/contexts/auth-context';
import type { CalendarPermission } from '@/lib/calendar-shares-api';
import { markColors } from '@/lib/accent';
import { cn } from '@/lib/utils';
import { ROW_LINK } from '@/components/admin/person-words';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { RowAction, RowActions } from '@/components/ui/row-actions';
import { DragHandle, SortableList, draggingRowClass, type SortableRow } from '@/components/ui/sortable-list';
import type { BoardCardDrag } from '@/components/ui/sortable-board';
import { AssigneePicker } from '@/components/todo/AssigneePicker';
import { AssigneeMark, StateCircle } from '@/components/todo/TaskMarks';
import { SourceEmailBlock } from '@/components/todo/SourceEmail';
import { t, tc } from '@/i18n';

const statusText: Partial<Record<NonNullable<CalendarEvent['todo_status']>, string>> = {
  changed: t('Changed'),
  time_moved: t('Moved'),
};

/** The row's place in its section, for the menu's Move up and Move down. */
export interface RowOrder {
  index: number;
  count: number;
  up: () => void;
  down: () => void;
}

interface Props {
  task: CalendarEvent;
  actions: TaskActions;
  timezone: string | null;
  onEdit: (task: CalendarEvent) => void;
  onMove: (task: CalendarEvent) => void;
  /** Opens "Move to another list"; absent where lists cannot be changed. */
  onMoveList?: (task: CalendarEvent) => void;
  /** Color of the task's calendar, shown as a dot. */
  calendarColor?: string;
  /** The row's drag state from the sections' drag area; absent where nothing is reordered (Done, offline). */
  drag?: BoardCardDrag;
  order?: RowOrder;
  /** Whether the order can be changed at all (not offline, list loaded); subtasks follow it. */
  canReorder?: boolean;
  /** The list the task is being moved to while the calendar server has not confirmed (move_pending 'creating'). */
  movingTo?: string | null;
  /** Cancels that move; absent offline, where it cannot be sent. */
  onCancelMove?: (task: CalendarEvent) => void;
  /** What the person may do in the task's list; absent means everything (an older server, a task without a list). */
  level?: CalendarPermission;
  /** Whose list it is, when not the person's own. */
  listOwner?: string | null;
  /** The task's list: whether it takes assignees, and whose people the picker offers. */
  list?: CalendarCalendar;
  /** Opens the task's subtasks as a board; absent where there is none. */
  onBoard?: (task: CalendarEvent) => void;
}

/** "3 of 7 done" with its thin bar in the list's colour: a project's progress on its row and card. With `onBoard` the words open the project's board; `linkClass` places their tap area. */
export function TaskProgress({ task, color, onBoard, linkClass }: { task: CalendarEvent; color?: string; onBoard?: () => void; linkClass?: string }) {
  const progress = progressOf(task);
  const words = progress && t('{done} of {total} done', { done: progress.done, total: progress.total });
  return progress && (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      {onBoard ? <button type="button" title={t('Open as board')} onClick={onBoard} className={cn(ROW_LINK, linkClass)}>{words}</button> : words}
      <Progress aria-hidden="true" value={100 * progress.done / progress.total} color={color} className="h-1 w-24" />
    </span>
  );
}

/**
 * One task with everything it holds in view: title and when it is due, its
 * description, the email it came from and its subtasks. The circle takes it
 * to its next state; the ≡ handle (shown on hover with a mouse, always on touch screens)
 * drags it within its section; the remaining actions sit in the row's menu.
 */
export function TaskRow({ task, actions, timezone, onEdit, onMove, onMoveList, calendarColor, drag, order, canReorder = true, movingTo = null, onCancelMove, level, listOwner, list, onBoard }: Props) {
  const unlink = useSourceEmailUnlink();
  const me = useContext(AuthContext)?.user?.id;
  // Below edit the task itself is read-only: a contributor adds subtasks and
  // changes their own, a reader none. The order stays each person's own.
  const edits = !level || level === 'edit' || level === 'manage';
  const contributes = level === 'contribute';
  const state = taskState(task);
  const done = state === 'done';
  const overdue = !done && isOverdue(task);
  // The person a task is given to moves it between its states, whatever their level; an archived list takes nothing.
  const given = !!me && task.assignee?.id === me;
  const mine = given && !list?.archived;
  const team = !!list?.takes_assignees;
  const groupWork = team && list?.owner_kind === 'group' && !list.archived;
  const boards = !!onBoard && task.subtasks.length > 0;
  const teamReasonId = `task-${task.id}-team`;
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useAfterMenu(menuButton);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  // While a move waits for the calendar server, the server refuses the changes
  // that would reach the server (the title, dates, another time or list); the
  // done state, subtasks and the order stay local and keep working.
  const moving = movingTo !== null;
  const movingReasonId = `task-${task.id}-moving`;
  const cancellingMove = actions.cancelMove.isPending && actions.cancelMove.variables?.id === task.id;
  // The first subtask is added from the menu; a task with subtasks always offers the next one.
  const [addingSubtask, setAddingSubtask] = useState(false);
  const subtasks = task.subtasks.length > 0 || (addingSubtask && !done);
  const dragging = drag?.dragging ?? false;
  // Do today and No date change the day as a drop on a section does; a list from a calendar server keeps dated tasks only.
  const dates = edits && canReorder;
  const undatedReason = undatedRefusal(task, list);
  const movingReason = moving ? t('Still being moved to {movingTo}', { movingTo }) : null;
  const undatedReasonId = `task-${task.id}-undated`;
  const sortsSubtasks = canReorder && !done && edits;

  return (
    // While it is moved, the row keeps its place as an outline and its copy under the pointer keeps its content; the
    // outlined row stays in the accessibility tree (opacity, not visibility), as its handle holds the keyboard's focus.
    <li id={drag?.overlay ? undefined : `task-${task.id}`} ref={drag?.setNodeRef} style={drag?.style}
      className={cn('group grid grid-cols-[auto_1fr_auto] gap-x-3 rounded-row px-3 py-3', dragging && 'outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:opacity-0', drag?.overlay && draggingRowClass)}>
      <StateCircle state={state} title={task.title} color={list?.color} reason={tickRefusal(task, list, me)}
        onState={next => actions.moveItem({ task }, next, list)} />
      <div className="min-w-0">
        <p className={cn('break-words font-medium', done && 'text-muted-foreground line-through')}>{task.title}</p>
        {/* A div: the progress bar is one, which a paragraph cannot hold. */}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className={cn(overdue && 'text-warning')}>{overdue ? t('Overdue · {taskWhen}', { taskWhen: taskWhen(task, timezone) }) : taskWhen(task, timezone)}</span>
          {task.location && <span className="inline-flex min-w-0 items-center gap-1"><MapPin aria-hidden="true" className="h-3 w-3" /><span className="truncate">{task.location}</span></span>}
          {task.todo_status && statusText[task.todo_status] && <span>{statusText[task.todo_status]}</span>}
          {state === 'in_progress' && <span className="text-accent">{t('In progress')}</span>}
          <TaskProgress task={task} color={list?.color} onBoard={boards ? () => onBoard?.(task) : undefined} />
          {moving && (
            <span role="status" className="inline-flex items-center gap-1 text-accent">
              <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin motion-reduce:animate-none" />{t('Moving to {movingTo}…', { movingTo })}
            </span>
          )}
          {done && task.done_at && <span>{t('Done {eventTime}', { eventTime: formatEventTime(task.done_at, 'd MMM yyyy, HH:mm', timezone) })}</span>}
          {calendarColor && <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: calendarColor }} />}
          {listOwner && <span className="min-w-0 truncate">{listOwner}</span>}
          {given && task.assigned_by_name && <span className="min-w-0 truncate">{t('from {assigned_by_name}', { assigned_by_name: task.assigned_by_name })}</span>}
        </div>
      </div>
      {/* The initials, the handle and the menu keep a gap on touch screens so their tap areas never overlap (P-11). */}
      <div className="relative -my-1 -mr-1 flex items-start touch:gap-x-1">
        {/* Under the mouse: the three entries of the menu used most, each greyed as its entry is. */}
        {!done && !drag?.overlay && edits && (
          <RowActions className="absolute right-full top-0 mr-1">
            {/* The sun keeps its place: lit on a task due today, where it takes the date away as the menu's No date does. */}
            {dates && (taskSection(task, timezone) !== 'today'
              ? <RowAction icon={Sun} label={t('Do {title} today', { title: task.title })} hint={t('Do today')} reason={movingReason} onClick={() => actions.doToday(task, timezone)} />
              : <RowAction icon={Sun} label={t('Take the date of {title} away', { title: task.title })} hint={t('Due today. Click to take the date away')} reason={movingReason ?? undatedReason}
                className="bg-accent-soft text-accent" onClick={() => actions.noDate(task)} />)}
            {!task.is_todo_only && <RowAction icon={CalendarClock} label={t('Move {title} to another time', { title: task.title })} hint={t('Move to another time')} reason={movingReason} onClick={() => onMove(task)} />}
            {list && <RowAction icon={UserPlus} label={t('Assign {title}', { title: task.title })} hint={t('Assign…')} reason={team ? null : TEAM_LISTS_ONLY} onClick={event => setPicker(event.currentTarget)} />}
          </RowActions>
        )}
        {!done && drag?.handle && <DragHandle {...drag.handle} label={t('Reorder {title}', { title: task.title })} revealOnHover dragging={dragging} />}
        {/* The copy shows the handle that holds the focus underneath it. */}
        {drag?.overlay && <DragHandle label="" tabIndex={-1} dragging className="ring-2 ring-ring" />}
        {task.assignee && <AssigneeMark person={task.assignee} onOpen={!done && list && edits ? setPicker : undefined} />}
        {!done && (edits || mine || groupWork || drag || (contributes && task.subtasks.length === 0) || boards) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={menuButton} variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={t('More actions for {title}', { title: task.title })}>
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={menu.onCloseAutoFocus}>
              {groupWork && me && !task.assignee && !!list?.group?.member && (
                <DropdownMenuItem disabled={actions.assign.isPending} onClick={() => actions.assign.mutate({ id: task.id, person: { id: me, name: tc('assignee', 'me') }, claim: true })}>{t('Take task')}</DropdownMenuItem>
              )}
              {groupWork && mine && <DropdownMenuItem disabled={actions.assign.isPending} onClick={() => actions.assign.mutate({ id: task.id, person: null })}>{t('Hand back task')}</DropdownMenuItem>}
              {edits && moving && <>
                {/* The reason the greyed-out actions name, then the one the server takes meanwhile. */}
                <DropdownMenuItem id={movingReasonId} disabled>{movingReason}</DropdownMenuItem>
                {onCancelMove && <DropdownMenuItem disabled={cancellingMove} onClick={() => onCancelMove(task)}>{t('Cancel move')}</DropdownMenuItem>}
                <DropdownMenuSeparator />
              </>}
              {edits && <DropdownMenuItem disabled={moving} aria-describedby={moving ? movingReasonId : undefined} onClick={menu.then(() => onEdit(task))}>{t('Edit')}</DropdownMenuItem>}
              {(edits || contributes) && task.subtasks.length === 0 && <DropdownMenuItem onClick={() => setAddingSubtask(true)}>{t('Add a subtask')}</DropdownMenuItem>}
              {(edits || mine) && <>
                {(edits || (contributes && task.subtasks.length === 0)) && <DropdownMenuSeparator />}
                <DropdownMenuItem onClick={() => actions.moveItem({ task }, state === 'in_progress' ? 'open' : 'in_progress', list)}>{state === 'in_progress' ? t('Back to To do') : t('Start')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => actions.moveItem({ task }, 'done', list)}>{t('Mark done')}</DropdownMenuItem>
                {/* What a list from a calendar server refuses stays in the menu, greyed, under the server's reason. */}
                {list && edits && !team && <DropdownMenuItem id={teamReasonId} disabled className="max-w-64 whitespace-normal">{TEAM_LISTS_ONLY}</DropdownMenuItem>}
                {list && edits && <DropdownMenuItem disabled={!team} aria-describedby={team ? undefined : teamReasonId} onClick={menu.then(() => setPicker(menuButton.current))}>{t('Assign…')}</DropdownMenuItem>}
              </>}
              {boards && <DropdownMenuItem onClick={() => onBoard?.(task)}>{t('Open as board')}</DropdownMenuItem>}
              {order && <>
                {(edits || mine || (contributes && task.subtasks.length === 0) || boards) && <DropdownMenuSeparator />}
                <DropdownMenuItem disabled={order.index === 0} onClick={order.up}>{t('Move up')}</DropdownMenuItem>
                <DropdownMenuItem disabled={order.index >= order.count - 1} onClick={order.down}>{t('Move down')}</DropdownMenuItem>
              </>}
              {edits && <>
                {(!task.is_todo_only || onMoveList || dates) && <DropdownMenuSeparator />}
                {dates && taskSection(task, timezone) !== 'today' && <DropdownMenuItem disabled={moving} aria-describedby={moving ? movingReasonId : undefined} onClick={() => actions.doToday(task, timezone)}>{t('Do today')}</DropdownMenuItem>}
                {!task.is_todo_only && <DropdownMenuItem disabled={moving} aria-describedby={moving ? movingReasonId : undefined} onClick={() => onMove(task)}>{t('Move to another time')}</DropdownMenuItem>}
                {dates && !task.is_todo_only && <>
                  {undatedReason && <DropdownMenuItem id={undatedReasonId} disabled className="max-w-64 whitespace-normal">{undatedReason}</DropdownMenuItem>}
                  <DropdownMenuItem disabled={moving || !!undatedReason} aria-describedby={moving ? movingReasonId : undatedReason ? undatedReasonId : undefined} onClick={() => actions.noDate(task)}>{t('No date')}</DropdownMenuItem>
                </>}
                {onMoveList && <DropdownMenuItem disabled={moving} aria-describedby={moving ? movingReasonId : undefined} onClick={() => onMoveList(task)}>{t('Move to another list')}</DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => actions.setStatus.mutate({ id: task.id, todo_status: 'cancelled' })}>{t('Cancel task')}</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {list && <AssigneePicker anchor={picker} fallback={menuButton} onClose={() => setPicker(null)} list={list} current={task.assignee ?? null}
        onChoose={(person, share) => actions.assign.mutate({ id: task.id, person, share })} />}
      {(task.description || task.source_email) && (
        // On a phone the text and the email reach under the row's handle and menu, as the subtasks do: the column between is too narrow for them.
        <div className="col-start-2 mt-2 min-w-0 space-y-2.5 max-sm:col-span-2 max-sm:col-start-2">
          {task.description && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{task.description}</p>}
          {task.source_email && <SourceEmailBlock source={task.source_email} timezone={timezone} onUnlink={done ? undefined : () => unlink.mutate(task)} unlinking={unlink.isPending} />}
        </div>
      )}
      {/* Subtasks reach under the row's person and menu, so their own line up there; with a mouse their handle stands under the circle, on a touch screen clear of the screen's edge. */}
      {subtasks && (
        <div className={cn('col-span-2 col-start-2 -mr-1 mt-2 min-w-0', sortsSubtasks && '-ml-8 touch:ml-0')}>
          <Subtasks task={task} actions={actions} readOnly={done || !(edits || contributes)} ownOnly={contributes} canReorder={sortsSubtasks} autoFocus={addingSubtask} list={list} timezone={timezone} />
        </div>
      )}
    </li>
  );
}

type Subtask = CalendarEvent['subtasks'][number];

/** A subtask's due day as a small form by the menu button that opened it (`draft` null while closed); focus returns to that button. */
export function DueDayForm({ id, anchor, draft, onDraft, onSave }: { id: string; anchor: RefObject<HTMLElement>; draft: string | null; onDraft: (day: string | null) => void; onSave: (day: string | null) => void }) {
  return (
    <Popover open={draft !== null} onOpenChange={open => { if (!open) onDraft(null); }} modal>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent align="end" className="w-auto" onCloseAutoFocus={event => { event.preventDefault(); anchor.current?.focus(); }}>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); onSave(draft || null); }}>
          <div className="space-y-2">
            <Label htmlFor={id}>{t('Due date')}</Label>
            <Input id={id} type="date" autoFocus value={draft ?? ''} onChange={event => onDraft(event.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onSave(null)}>{t('No date')}</Button>
            <Button type="submit" size="sm">{t('Save')}</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

// A subtask's handle and menu show with the mouse on its row or the keyboard's focus in it, always on touch screens; their places are kept, so nothing moves.
const ON_ROW = 'opacity-0 transition-opacity group-hover/subtask:opacity-100 group-has-[:focus-visible]/subtask:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100';
/** The width a handle takes before the tick box, for the line that has none. On a phone that line starts under the handle, so its text has the room. */
const HANDLE_PLACE = 'pl-8 touch:pl-[54px] max-sm:touch:pl-[14px]';

interface SubtasksProps {
  task: CalendarEvent; actions: TaskActions; readOnly: boolean; canReorder: boolean; autoFocus: boolean; ownOnly?: boolean;
  /** The list the task is in; where it takes assignees, a subtask can be given to someone and given a due day. */
  list?: CalendarCalendar;
  timezone?: string | null;
  /** In a narrow card each subtask keeps only its menu, which holds every action, so its title has the room. */
  compact?: boolean;
}

/**
 * A task's or event's subtasks. With `ownOnly` (the contribute level) the
 * person adds subtasks and changes, ticks and deletes those they added;
 * the others are read-only and nothing is reordered. A subtask someone
 * else added says who added it.
 */
export function Subtasks({ task, actions, readOnly, canReorder, autoFocus, ownOnly = false, list, timezone = null, compact = false }: SubtasksProps) {
  const me = useContext(AuthContext)?.user?.id;
  const subtaskId = (subtask: Subtask) => subtask.id;
  const subtaskName = (subtask: Subtask) => subtask.title;
  return (
    <div>
      {task.subtasks.length > 0 && (
        <SortableList items={task.subtasks} getId={subtaskId} getName={subtaskName} label={t('subtasks of {title}', { title: task.title })} disabled={!canReorder}
          aria-label={t('Subtasks')} className="space-y-0.5"
          onReorder={({ order }) => actions.reorderSubtasks.mutate({ eventId: task.id, subtaskIds: order.map(subtask => subtask.id) })}>
          {(subtask, row, index) => (
            <SubtaskRow key={subtask.id} task={task} subtask={subtask} row={row} index={index} actions={actions} me={me} list={list} timezone={timezone} compact={compact}
              locked={readOnly || (ownOnly && subtask.created_by !== me)} ownOnly={ownOnly} canReorder={canReorder}
              author={subtask.created_by && subtask.created_by !== me ? subtask.created_by_name ?? null : null} />
          )}
        </SortableList>
      )}
      {!readOnly && <AddSubtask task={task} actions={actions} autoFocus={autoFocus} className={cn(canReorder && !compact && HANDLE_PLACE)} />}
    </div>
  );
}

/** The line under a task's subtasks that adds the next one: typed, then Enter or Add. */
export function AddSubtask({ task, actions, autoFocus = false, className }: { task: CalendarEvent; actions: TaskActions; autoFocus?: boolean; className?: string }) {
  const [draft, setDraft] = useState('');
  const add = (event: FormEvent) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    actions.addSubtask.mutate({ eventId: task.id, title }, { onSuccess: () => setDraft('') });
  };
  return (
    <form onSubmit={add} className={cn('flex items-center gap-2.5', className)}>
      <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <Input autoFocus={autoFocus} value={draft} onChange={event => setDraft(event.target.value)} placeholder={t('Add a subtask')} aria-label={t('Add a subtask to {title}', { title: task.title })}
        className="h-8 border-transparent bg-transparent pl-2 pr-0 shadow-none focus-visible:ring-offset-0" />
      {draft.trim() && <Button type="submit" size="sm" disabled={actions.addSubtask.isPending}>{t('Add')}</Button>}
    </form>
  );
}

/**
 * One subtask: its box (a dash while in progress, a tick when done; a click
 * takes it to the next state), title, due day and who it is given to.
 * `locked`: the person may not change it; if it is given to them they still
 * move it between its states.
 */
function SubtaskRow({ task, subtask, row, index, actions, me, list, timezone, locked, ownOnly, canReorder, author, compact }: {
  task: CalendarEvent; subtask: Subtask; row: SortableRow; index: number; actions: TaskActions; me?: string; list?: CalendarCalendar; timezone: string | null;
  locked: boolean; ownOnly: boolean; canReorder: boolean; author: string | null; compact: boolean;
}) {
  const [title, setTitle] = useState<string | null>(null);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [dueDraft, setDueDraft] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useAfterMenu(menuButton);
  const state = subtaskState(subtask);
  const mine = !!me && subtask.assignee?.id === me && task.todo_status !== 'done' && !list?.archived;
  const team = !!list?.takes_assignees;
  const takes = startTakes(list, { task, subtask }, me);
  const teamReasonId = `subtask-${subtask.id}-team`;
  const due = subtask.due_date ? dueDay(subtask.due_date, timezone) : null;
  const update = (change: Parameters<TaskActions['updateSubtask']['mutate']>[0]['update'], shown?: Partial<Subtask>) =>
    actions.updateSubtask.mutate({ eventId: task.id, subtaskId: subtask.id, update: change, shown });
  const saveDue = (day: string | null) => { update({ due_date: day }, { due_date: day }); setDueDraft(null); };
  // Where a subtask of the task is given to someone, every row keeps the person's place, so the due days line up.
  const people = !compact && task.subtasks.some(other => other.assignee);
  const place = <span className="w-8 touch:w-10" />;
  return (
    <li ref={row.setNodeRef} style={row.style}
      className={cn('group/subtask flex min-h-8 items-center gap-2.5 touch:min-h-11', row.dragging && draggingRowClass)}>
      {!locked && canReorder && !compact && <DragHandle {...row.handle} label={t('Reorder {title}', { title: subtask.title })} dragging={row.dragging} className={cn('mr-0.5 h-7 w-5 touch:mr-1', ON_ROW)} />}
      {/* The box carries the list's colour, as the task's mark does. */}
      <Checkbox checked={state === 'done' ? true : state === 'in_progress' ? 'indeterminate' : false} disabled={locked && !mine && !takes} aria-label={subtask.title} style={markColors(list?.color)}
        className="data-[state=checked]:border-[color:var(--mark-ring,var(--mark))] data-[state=checked]:bg-[var(--mark)] data-[state=checked]:text-[color:var(--mark-on)] data-[state=indeterminate]:border-[color:var(--mark-ring,var(--mark))] data-[state=indeterminate]:text-[color:var(--mark)]"
        onCheckedChange={() => actions.moveItem({ task, subtask }, NEXT_STATE[state], list, { quiet: true })} />
      {title !== null ? (
        <form className="flex flex-1 gap-2" onSubmit={event => {
          event.preventDefault();
          actions.updateSubtask.mutate({ eventId: task.id, subtaskId: subtask.id, update: { title } }, { onSuccess: () => setTitle(null) });
        }}>
          <Input autoFocus value={title} aria-label={t('Subtask title')} className="h-8 touch:h-10"
            onChange={event => setTitle(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') setTitle(null); }} />
          <Button type="submit" size="sm">{t('Save')}</Button>
        </form>
      ) : <>
        {/* On a phone who added it and the due day go under a title that needs the room. */}
        <span className="flex min-w-0 flex-1 items-center gap-x-2.5 max-md:flex-wrap">
          <span className={cn('min-w-0 grow break-words text-sm', subtask.is_done && 'text-muted-foreground line-through')}>
            {subtask.title}
            {/* After the title, so on a narrow line it wraps with it and takes the title no room. */}
            {state === 'in_progress' && !compact && <>{' '}<span className="whitespace-nowrap text-xs text-accent">{t('In progress')}</span></>}
          </span>
          {author && <span className="min-w-0 break-words text-xs text-muted-foreground md:shrink-0">{t('added by {author}', { author })}</span>}
          {due && <span className={cn('shrink-0 text-xs', due.section === 'overdue' && !subtask.is_done ? 'text-warning' : 'text-muted-foreground')}>{due.section === 'overdue' && !subtask.is_done && <span className="sr-only">{t('Overdue,')} </span>}{due.label}</span>}
        </span>
        {/* The person and the menu stand under the task's own. */}
        <span className="flex shrink-0 items-center empty:hidden touch:gap-x-1">
          {subtask.assignee ? <AssigneeMark person={subtask.assignee} onOpen={list && !locked ? setPicker : undefined} />
            : people && place}
          {/* The due day's small form stands by the menu that opened it. */}
          {(!locked || (mine && !subtask.is_done) || takes) ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button ref={menuButton} type="button" variant="ghost" size="icon-sm" className={cn('text-muted-foreground data-[state=open]:opacity-100', ON_ROW)} aria-label={t('More actions for {title}', { title: subtask.title })}>
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" onCloseAutoFocus={menu.onCloseAutoFocus}>
                  {!subtask.is_done && <DropdownMenuItem onClick={() => actions.moveItem({ task, subtask }, state === 'in_progress' ? 'open' : 'in_progress', list, { quiet: true })}>{state === 'in_progress' ? t('Back to To do') : t('Start')}</DropdownMenuItem>}
                  {list && !locked && <>
                    {!team && <DropdownMenuItem id={teamReasonId} disabled className="max-w-64 whitespace-normal">{TEAM_LISTS_ONLY}</DropdownMenuItem>}
                    <DropdownMenuItem disabled={!team} aria-describedby={team ? undefined : teamReasonId} onClick={menu.then(() => setPicker(menuButton.current))}>{t('Assign…')}</DropdownMenuItem>
                    <DropdownMenuItem disabled={!team} aria-describedby={team ? undefined : teamReasonId} onClick={menu.then(() => setDueDraft(subtask.due_date ?? ''))}>{t('Due date…')}</DropdownMenuItem>
                  </>}
                  {!locked && (list || !subtask.is_done) && <DropdownMenuSeparator />}
                  {!locked && <>
                    {!ownOnly && <DropdownMenuItem disabled={index === 0} onClick={() => actions.moveSubtask(task, subtask.id, -1)}>{t('Move up')}</DropdownMenuItem>}
                    {!ownOnly && <DropdownMenuItem disabled={index === task.subtasks.length - 1} onClick={() => actions.moveSubtask(task, subtask.id, 1)}>{t('Move down')}</DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => setTitle(subtask.title)}>{t('Rename')}</DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => actions.deleteSubtask.mutate({ eventId: task.id, subtaskId: subtask.id })}>{t('Delete')}</DropdownMenuItem>
                  </>}
                </DropdownMenuContent>
              </DropdownMenu>
              <DueDayForm id={`subtask-${subtask.id}-due`} anchor={menuButton} draft={dueDraft} onDraft={setDueDraft} onSave={saveDue} />
            </>
          ) : ownOnly && people && place}
        </span>
        {list && <AssigneePicker anchor={picker} fallback={menuButton} onClose={() => setPicker(null)} list={list} current={subtask.assignee ?? null}
          onChoose={(person, share) => actions.assignSubtask(task.id, subtask.id, person, share)} />}
      </>}
    </li>
  );
}
