import { forwardRef, type MouseEvent } from 'react';
import { Check } from 'lucide-react';
import { markColors } from '@/lib/accent';
import type { TaskAssignee } from '@/lib/calendar-api';
import { NEXT_STATE, initialsOf, type TaskState } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

/** The ring of a mark in its list's colour; High contrast draws it in the text colour, so a pale list colour still reads (--mark-ring, index.css). */
const MARK_RING = 'border-[color:var(--mark-ring,var(--mark))]';
/**
 * The state of a task or subtask as one mark, the same on rows, cards and in
 * "Assigned to me": empty for To do, half filled for In progress, filled
 * with the tick for Done. A click takes it to the next state, and a done
 * one back to To do. It carries its list's colour; a task without a list
 * keeps the accent.
 */
export const StateCircle = forwardRef<HTMLButtonElement, {
  state: TaskState; title: string; disabled?: boolean;
  /** Why the person cannot tick it; the circle stays in view, greyed. */
  reason?: string;
  /** What the click does beyond the state (it takes the item, or someone keeps it), as the tooltip. */
  hint?: string;
  /** The colour of the task's list, as '#rrggbb'. */
  color?: string;
  /** Takes the state the click leads to. */
  onState: (next: TaskState) => void;
}>(function StateCircle({ state, title, disabled = false, reason, hint, color, onState }, ref) {
  const done = state === 'done';
  return (
    <button ref={ref} type="button" disabled={disabled || !!reason} title={reason ?? hint} onClick={() => onState(NEXT_STATE[state])}
      aria-label={done ? t('Reopen {title}', { title }) : state === 'in_progress' ? t('Mark {title} done', { title }) : t('Start {title}', { title })}
      style={markColors(color)}
      className={cn('tap-area mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] touch:h-6 touch:w-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        reason && 'cursor-not-allowed opacity-50',
        done ? `${MARK_RING} bg-[var(--mark)] text-[color:var(--mark-on)]` : 'text-transparent',
        state === 'in_progress' && `${MARK_RING} bg-[linear-gradient(90deg,var(--mark)_50%,transparent_50%)]`,
        state === 'open' && (reason ? 'border-muted-foreground/60' : 'border-muted-foreground/60 hover:border-[color:var(--mark)]'))}>
      <Check aria-hidden="true" className="h-3 w-3 touch:h-3.5 touch:w-3.5" strokeWidth={3} />
    </button>
  );
});

type Person = Pick<TaskAssignee, 'name'> & { sees?: boolean };
const givenTo = (person: Person) => person.sees === false ? t('Given to {name}, who no longer sees this list', { name: person.name }) : t('Given to {name}', { name: person.name });

/** A person's initials in a 24 px circle, greyed once they no longer see the list. With `you` it says "You" on the accent: the board marks what is the person's own. */
export function Initials({ person, you = false, className }: { person: Person; you?: boolean; className?: string }) {
  return (
    <Avatar className={cn('h-6 w-6', className)}>
      <AvatarFallback className={cn('select-none text-[10px] font-medium', you ? 'bg-accent font-semibold tracking-tight text-accent-foreground' : person.sees === false ? 'bg-transparent text-muted-foreground/60 ring-1 ring-inset ring-border' : 'bg-foreground/10 text-foreground')}>
        {you ? t('You') : initialsOf(person.name)}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * Who an item is given to, at the right of its row or card. With `onOpen` it
 * opens the picker (for whoever may give it to someone); without,
 * it only says the name.
 */
export function AssigneeMark({ person, you, onOpen }: { person: Person; you?: boolean; onOpen?: (anchor: HTMLElement) => void }) {
  const label = givenTo(person);
  if (!onOpen) return <span role="img" aria-label={label} title={label} className="flex h-8 w-8 shrink-0 items-center justify-center touch:h-10 touch:w-10"><Initials person={person} you={you} /></span>;
  return (
    <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 rounded-full" aria-label={label} title={label}
      onClick={(event: MouseEvent<HTMLButtonElement>) => onOpen(event.currentTarget)}>
      <Initials person={person} you={you} />
    </Button>
  );
}
