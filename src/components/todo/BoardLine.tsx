import { Fragment, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { MoreHorizontal, UserPlus } from 'lucide-react';
import { useAfterMenu } from '@/hooks/use-after-menu';
import type { TaskActions } from '@/hooks/use-task-actions';
import { NEXT_STATE, STATE_LABELS, TEAM_LISTS_ONLY, dueDay, isOverdue, taskWhen, type TaskState } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { BoardCardDrag } from '@/components/ui/sortable-board';
import { DragHandle } from '@/components/ui/sortable-list';
import { AssigneePicker } from '@/components/todo/AssigneePicker';
import { AssigneeMark, StateCircle } from '@/components/todo/TaskMarks';
import { assignItem, startsOnly, type Item, type Refocus } from '@/components/todo/board-item';
import { DueDayForm } from '@/components/todo/TaskRow';
import { t } from '@/i18n';

const STATES = Object.keys(STATE_LABELS) as TaskState[];
// The menu shows with the mouse on the line or the keyboard's focus in it, always on touch screens; its place is kept, so nothing moves.
const ON_LINE = 'opacity-0 transition-opacity group-hover/line:opacity-100 group-has-[:focus-visible]/line:opacity-100 data-[state=open]:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100';

interface Props {
  item: Item;
  actions: TaskActions;
  timezone: string | null;
  /** The person looking: what is theirs says "You". */
  me?: string;
  /** Its drag state on the board; absent for a project's heading, which stays where it is. */
  drag?: BoardCardDrag;
  /** The line of a project at the top of its card: the same parts, one size larger. */
  heading?: boolean;
  /** Under the title: the project it belongs to, its list, a project's progress. */
  under?: ReactNode;
  refocus?: MutableRefObject<Refocus | null>;
  /** Its neighbours in a group that keeps an order: absent where there is none, a side undefined at that end. */
  order?: { up?: () => void; down?: () => void };
  onState: (state: TaskState, part: Refocus['part'], keepFree?: boolean) => void;
  /** Opens its task (a subtask's project); absent where the person has nothing to open. */
  onOpen?: () => void;
}

/**
 * A task or subtask on the board, the same in every view: the circle takes it
 * to its next state, a click on the title edits it in place, the initials (or
 * the dashed icon while nobody has it) open the picker, and the menu holds
 * every move for those who do not drag.
 */
export function BoardLine({ item, actions, timezone, me, drag, heading = false, under, refocus, order, onState, onOpen }: Props) {
  const menuButton = useRef<HTMLButtonElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const titleButton = useRef<HTMLButtonElement>(null);
  const menu = useAfterMenu(menuButton);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  // A picker opened on a free item gives it only while it is still free, even after a refresh shows someone else.
  const freeAtOpen = useRef(false);
  const openPicker = (anchor: HTMLElement | null) => { freeAtOpen.current = !item.assignee; setPicker(anchor); };
  const [dueDraft, setDueDraft] = useState<string | null>(null);
  // The title while it is a field, and what was typed until the server answers.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const editing = useRef(false);
  const backToTitle = useRef(false);
  // Kept after use: a refused move draws the line anew in its old place, and the control takes the focus again there.
  useEffect(() => {
    const target = refocus?.current;
    if (target?.id === item.id && document.activeElement === document.body) (target.part === 'circle' ? circle : menuButton).current?.focus();
  }, [item.id, refocus]);
  // Enter and Escape leave the focus on the title; a click elsewhere keeps it where it went.
  useEffect(() => {
    if (draft === null && backToTitle.current) { backToTitle.current = false; titleButton.current?.focus(); }
  }, [draft]);

  const { task, subtask, state, list } = item;
  const done = state === 'done';
  const title = saving ?? item.title;
  const overlay = drag?.overlay ?? false;
  const mine = !!me && item.assignee?.id === me;
  const due = subtask?.due_date ? dueDay(subtask.due_date, timezone) : null;
  const late = !done && (subtask ? due?.section === 'overdue' : isOverdue(task));
  const when = subtask ? due?.label : task.is_todo_only || done ? null : taskWhen(task, timezone);
  const renames = item.edits && !done && !overlay;
  const assigns = item.mayAssign && !done;
  // A list from a calendar server takes no assignees: the entries stay in the menu, greyed, under the server's reason.
  const unassignable = item.edits && !!list && !item.mayAssign;
  const reasonId = `line-${item.id}-locked`, teamReasonId = `line-${item.id}-team`;
  const hint = item.takes ? t('Move to In progress and take it')
    : item.assignee && !mine && !item.locked ? t('Move to {stateLabel}. {name} keeps it.', { stateLabel: STATE_LABELS[NEXT_STATE[state]], name: item.assignee.name }) : undefined;

  const finish = (keep: boolean, back: boolean) => {
    if (!editing.current) return;
    editing.current = false;
    backToTitle.current = back;
    const typed = draft?.trim();
    setDraft(null);
    // An emptied title goes back to the old one.
    if (!keep || !typed || typed === item.title) return;
    setSaving(typed);
    const settled = { onSettled: () => setSaving(null) };
    if (subtask) actions.updateSubtask.mutate({ eventId: task.id, subtaskId: subtask.id, update: { title: typed } }, settled);
    else actions.update.mutate({ id: task.id, update: { title: typed } }, settled);
  };
  const saveDue = (day: string | null) => {
    if (subtask) actions.updateSubtask.mutate({ eventId: task.id, subtaskId: subtask.id, update: { due_date: day }, shown: { due_date: day } });
    setDueDraft(null);
  };

  const text = cn('min-w-0 break-words text-left', heading ? 'text-base font-semibold leading-[22px] tracking-[-0.01em]' : 'text-sm', done && 'text-muted-foreground line-through');
  const Line = drag ? 'li' : 'div';
  const Title = heading ? 'h2' : Fragment;
  return (
    // While it is a field the line cannot be picked up; a hold on a touch screen selects nothing and opens no menu of the browser's.
    // On a touch screen a line is 46 px: the circle's tap area with its ring, so two under each other never overlap.
    <Line ref={drag?.setNodeRef} style={drag?.style} {...(draft === null ? drag?.card : undefined)} onContextMenu={drag?.card.onTouchStart ? event => { if ((event.nativeEvent as PointerEvent).pointerType === 'touch') event.preventDefault(); } : undefined}
      className={cn('group/line relative flex min-h-[38px] items-center gap-1 rounded-xl px-1 touch:min-h-[46px] touch:px-0',
        !heading && !overlay && 'hover:bg-foreground/[0.06]', drag?.card.onMouseDown && draft === null && 'cursor-grab', drag?.card.onTouchStart && 'touch:select-none touch:[-webkit-touch-callout:none]',
        drag?.dragging && 'outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/60 [&>*]:invisible', overlay && 'cursor-grabbing bg-popover shadow-lg ring-1 ring-accent')}>
      <span className={cn('flex h-8 w-[30px] shrink-0 items-center justify-center touch:h-[46px] touch:w-11 [&>button]:mt-0', heading && 'self-start')}>
        <StateCircle ref={circle} state={state} title={item.title} color={list?.color} reason={item.locked ?? undefined} hint={hint} onState={next => onState(next, 'circle')} />
      </span>
      {/* On a touch screen the title's tap area reaches 10 px above and below its text; the room for it is the line's own. */}
      <div className={cn('min-w-0 flex-1 py-1.5 touch:pt-2.5', heading && 'pt-[5px]', draft === null && (under || (!heading && when)) ? 'touch:pb-1' : 'touch:pb-2.5')}>
        {draft !== null ? <>
          <Input autoFocus value={draft} aria-label={t('Title of {title}', { title: item.title })} className={cn('-ml-1.5 h-8 w-[calc(100%+0.375rem)] rounded-lg bg-background px-1.5 focus-visible:ring-offset-0', heading && 'font-semibold md:text-base')}
            onChange={event => setDraft(event.target.value)} onFocus={event => event.currentTarget.select()} onBlur={() => finish(true, false)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); finish(true, true); } else if (event.key === 'Escape') { event.stopPropagation(); finish(false, true); } }} />
          <p className="mt-1 text-xs text-muted-foreground">{t('Enter saves, Escape cancels')}</p>
        </> : <>
          {/* The due day follows the title on its line, or starts the next one under a title that fills it. */}
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <Title>
              {renames
                ? <button ref={titleButton} type="button" aria-label={t('Rename {title}', { title })} title={t('Click to rename')} onClick={() => { editing.current = true; setDraft(title); }}
                  className={cn(text, 'cursor-text rounded-md touch:-my-2.5 touch:py-2.5 hover:bg-foreground/10 hover:shadow-[0_0_0_4px_hsl(var(--foreground)/0.1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}>{title}</button>
                : <span className={text}>{title}</span>}
            </Title>
            {!heading && when && <span className={cn('whitespace-nowrap text-xs', late ? 'text-warning' : 'text-muted-foreground')}>{late && <span className="sr-only">{t('Overdue,')} </span>}{when}</span>}
          </div>
          {under && <div className="flex flex-wrap items-center gap-x-2.5 text-xs leading-[18px] text-muted-foreground">{under}</div>}
        </>}
      </div>
      {/* A mouse grips the whole line and a touch holds it, so the handle takes no room and shows only under keyboard focus. */}
      {drag?.handle && <DragHandle {...drag.handle} label={t('Move {title}', { title: item.title })}
        className="sr-only !h-px !w-px focus-visible:not-sr-only focus-visible:absolute focus-visible:right-9 focus-visible:z-10 focus-visible:!h-8 focus-visible:!w-8 focus-visible:bg-popover touch:focus-visible:right-11" />}
      <span className={cn('flex shrink-0 items-center', heading && 'self-start', done && 'opacity-60')}>
        {item.assignee ? <AssigneeMark person={item.assignee} you={mine} onOpen={assigns ? openPicker : undefined} />
          : assigns ? (
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground [&_svg]:size-3.5" aria-label={t('Assign {title}', { title: item.title })} title={t('Assign…')} onClick={event => openPicker(event.currentTarget)}>
              <span className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-muted-foreground/60"><UserPlus aria-hidden="true" /></span>
            </Button>
          ) : <span className="w-8 touch:w-10" />}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={menuButton} variant="ghost" size="icon-sm" className={cn('shrink-0 text-muted-foreground', heading ? 'self-start' : ON_LINE)} aria-label={t('More actions for {title}', { title: item.title })}><MoreHorizontal aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={menu.onCloseAutoFocus}>
          {onOpen && <>
            <DropdownMenuItem onClick={menu.then(onOpen)}>{subtask ? t('Open project') : t('Open task')}</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>}
          {item.locked && <DropdownMenuItem id={reasonId} disabled className="max-w-64 whitespace-normal">{item.locked}</DropdownMenuItem>}
          {STATES.map(next => (
            <Fragment key={next}>
              {/* Someone who may only take a free item starts it; Done is for whoever holds or edits it. */}
              <DropdownMenuItem disabled={!!item.locked || next === state || (startsOnly(item) && next !== 'in_progress')} aria-describedby={item.locked ? reasonId : undefined} onClick={() => onState(next, 'menu')}>{t('Move to {stateLabel}', { stateLabel: STATE_LABELS[next] })}</DropdownMenuItem>
              {next === 'in_progress' && item.takes && item.edits && <DropdownMenuItem onClick={() => onState('in_progress', 'menu', true)}>{t('Move to In progress, keep it free')}</DropdownMenuItem>}
            </Fragment>
          ))}
          {(item.mayAssign || unassignable) && <>
            <DropdownMenuSeparator />
            {unassignable && <DropdownMenuItem id={teamReasonId} disabled className="max-w-64 whitespace-normal">{TEAM_LISTS_ONLY}</DropdownMenuItem>}
            <DropdownMenuItem disabled={unassignable || done} aria-describedby={unassignable ? teamReasonId : undefined} onClick={menu.then(() => openPicker(menuButton.current))}>{t('Assign…')}</DropdownMenuItem>
            {subtask && <DropdownMenuItem disabled={unassignable} aria-describedby={unassignable ? teamReasonId : undefined} onClick={menu.then(() => setDueDraft(subtask.due_date ?? ''))}>{t('Due date…')}</DropdownMenuItem>}
          </>}
          {order && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!order.up} onClick={order.up}>{t('Move up')}</DropdownMenuItem>
            <DropdownMenuItem disabled={!order.down} onClick={order.down}>{t('Move down')}</DropdownMenuItem>
          </>}
          {subtask && item.edits && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => actions.deleteSubtask.mutate({ eventId: task.id, subtaskId: subtask.id })}>{t('Delete')}</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
      {list && !overlay && <AssigneePicker anchor={picker} fallback={menuButton} onClose={() => setPicker(null)} list={list} current={item.assignee}
        onChoose={(person, share) => { if (refocus) refocus.current = { id: item.id, part: 'menu' }; assignItem(actions, item, person, share, freeAtOpen.current); }} />}
      {subtask && !overlay && <DueDayForm id={`line-${item.id}-due`} anchor={menuButton} draft={dueDraft} onDraft={setDueDraft} onSave={saveDue} />}
    </Line>
  );
}
