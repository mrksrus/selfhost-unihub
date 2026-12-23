import { tn } from '@/i18n';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Plus, UserPlus } from 'lucide-react';
import { markColors } from '@/lib/accent';
import type { CalendarCalendar, CalendarEvent, TaskAssignee } from '@/lib/calendar-api';
import { subtaskState } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { ROW_LINK } from '@/components/admin/person-words';
import { Progress } from '@/components/ui/progress';
import { Initials } from '@/components/todo/TaskMarks';

// The frames of the board's three views: a project's card, "Single tasks", a
// person's card and the state columns' panels. What stands in them is the
// same line everywhere (BoardLine).

export const GAP = 16, MIN_CARD = 312, MAX_CARD = 376;

/** A card of the board with what decides its column: the items it holds in total, not the lines it shows now. */
export interface Packed { key: string; weight: number; node: ReactNode }

/**
 * Cards in `columns` columns, each under the shortest one so far. A card's
 * length is counted in the items it holds, so a click on a circle (a line
 * that moves within its card) never sends a card to another column.
 */
export function Pack({ cards, columns, width }: { cards: readonly Packed[]; columns: number; width?: number }) {
  const stacks: Packed[][] = Array.from({ length: columns }, () => []);
  const lengths = stacks.map(() => 0);
  for (const card of cards) {
    const at = lengths.indexOf(Math.min(...lengths));
    stacks[at].push(card);
    lengths[at] += card.weight;
  }
  return (
    <div className="flex items-start" style={{ gap: GAP }}>
      {/* A single column takes the width it has, up to what still reads as one card. */}
      {stacks.map((stack, index) => (
        <div key={index} className="grid min-w-0 max-w-[30rem] shrink-0" style={{ gap: GAP, width: width ?? '100%' }}>
          {stack.map(card => <Fragment key={card.key}>{card.node}</Fragment>)}
        </div>
      ))}
    </div>
  );
}

/** A card: a project, "Single tasks", a person, a state. */
export function BoardCard({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return <section aria-label={label} className={cn('min-w-0 rounded-card bg-card p-2.5 touch:p-2', className)}>{children}</section>;
}

/** The heading of a card that is not a line itself: its name over a few words about what it holds. */
export function CardHead({ title, meta, badge }: { title: string; meta: ReactNode; badge?: ReactNode }) {
  return (
    <header className="mb-1.5 flex items-center gap-2.5 px-2.5 pt-1.5 touch:px-3">
      {badge}
      <div className="min-w-0">
        <h2 className="break-words text-base font-semibold leading-[22px] tracking-[-0.01em]">{title}</h2>
        <p className="text-xs leading-[18px] text-muted-foreground">{meta}</p>
      </div>
    </header>
  );
}

/** A state's panel of By state: its name and how many lines it holds. */
export function StateHead({ title, count }: { title: string; count: number }) {
  return <h2 className="flex items-center gap-2 px-2.5 pb-2 pt-1.5 text-sm font-semibold touch:px-3">{title}<span className="text-xs font-normal tabular-nums text-muted-foreground">{count}</span></h2>;
}

/** The ground of what is in progress: one tone above the card. */
export function Raised({ children }: { children: ReactNode }) {
  return <div className="mb-1 rounded-row bg-muted p-1 touch:px-0">{children}</div>;
}

/** A person at the head of their card, or the dashed icon for what nobody has. */
export function PersonBadge({ person, you }: { person?: Pick<TaskAssignee, 'name' | 'sees'>; you?: boolean }) {
  return person ? <Initials person={person} you={you} className="h-9 w-9 [&>span]:text-xs" />
    : <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground"><UserPlus className="h-4 w-4" /></span>;
}

/** A project's progress as one piece per subtask in its list's colour: full when done, half while in progress. */
export function Pieces({ task, color }: { task: CalendarEvent; color?: string }) {
  // Too many pieces to tell apart: one bar.
  if (task.subtasks.length > 40) return <Progress aria-hidden="true" value={100 * task.subtasks.filter(subtask => subtask.is_done).length / task.subtasks.length} color={color} className="h-[5px]" />;
  return (
    <span aria-hidden="true" style={markColors(color)} className="flex gap-[3px]">
      {task.subtasks.map(subtask => {
        const state = subtaskState(subtask);
        return <i key={subtask.id} className={cn('h-[5px] min-w-0 flex-1 rounded-full', state === 'done' ? 'bg-[var(--mark)]' : state === 'in_progress' ? 'bg-[linear-gradient(90deg,var(--mark)_50%,hsl(var(--foreground)/0.18)_50%)]' : 'bg-foreground/[0.18]')} />;
      })}
    </span>
  );
}

/** The list an item is in, beside a dot in its colour: on the board of all lists. */
export function ListTag({ list }: { list: CalendarCalendar }) {
  return <span className="inline-flex min-w-0 items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} /><span className="truncate">{list.name}</span></span>;
}

/** The last line of a card: it adds to what the card holds, or gives the person something. */
export function CardAction({ onClick, children }: { onClick: (anchor: HTMLElement) => void; children: ReactNode }) {
  return (
    <button type="button" onClick={event => onClick(event.currentTarget)}
      className="flex h-9 w-full items-center gap-[11px] rounded-xl pl-[11px] text-left text-[13px] text-muted-foreground touch:h-11 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />{children}
    </button>
  );
}

/** Done never grows on the board: the link leads to the Done view, which has every done task. */
export function OlderDone({ count, to }: { count: number; to: string }) {
  return count > 0 && (
    <p className="flex min-h-11 items-center gap-2.5 px-2.5 touch:px-3">
      <CheckCircle2 aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <Link to={to} className={cn(ROW_LINK, 'text-[13px] text-accent')}>{tn('{count} older done task', '{count} older done tasks', count)}</Link>
    </p>
  );
}
