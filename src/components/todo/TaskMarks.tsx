import { forwardRef, type MouseEvent } from 'react';
import { Check } from 'lucide-react';
import type { TaskAssignee } from '@/lib/calendar-api';
import { initialsOf, type TaskState } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';

/**
 * The state of a task or subtask as one mark, the same on rows, cards and in
 * "Assigned to me": empty for To do, half filled for In progress, filled
 * with the tick for Done. A click ticks it done, or reopens it.
 */
export const StateCircle = forwardRef<HTMLButtonElement, {
  state: TaskState; title: string; disabled?: boolean;
  /** Why the person cannot tick it; the circle stays in view, greyed. */
  reason?: string;
  onToggle: () => void;
}>(function StateCircle({ state, title, disabled = false, reason, onToggle }, ref) {
  const done = state === 'done';
  return (
    <button ref={ref} type="button" disabled={disabled || !!reason} title={reason} onClick={onToggle}
      aria-label={done ? `Reopen ${title}` : `Mark ${title} done`}
      className={cn('tap-area mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] touch:h-6 touch:w-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        reason && 'cursor-not-allowed opacity-50',
        done ? 'border-accent bg-accent text-accent-foreground' : 'text-transparent',
        state === 'in_progress' && 'border-accent bg-[linear-gradient(90deg,hsl(var(--accent))_50%,transparent_50%)]',
        state === 'open' && (reason ? 'border-muted-foreground/60' : 'border-muted-foreground/60 hover:border-accent hover:text-accent'))}>
      <Check aria-hidden="true" className="h-3 w-3 touch:h-3.5 touch:w-3.5" strokeWidth={3} />
    </button>
  );
});

type Person = Pick<TaskAssignee, 'name'> & { sees?: boolean };
const givenTo = (person: Person) => `Given to ${person.name}${person.sees === false ? ', who no longer sees this list' : ''}`;

/** A person's initials in a 24 px circle, greyed once they no longer see the list. */
export function Initials({ person, className }: { person: Person; className?: string }) {
  return (
    <Avatar className={cn('h-6 w-6', className)}>
      <AvatarFallback className={cn('select-none text-[10px] font-medium', person.sees === false ? 'bg-transparent text-muted-foreground/60 ring-1 ring-inset ring-border' : 'bg-foreground/10 text-foreground')}>
        {initialsOf(person.name)}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * Who an item is given to, at the right of its row or card. With `onOpen` it
 * opens the picker (for whoever may reassign it or hand it back); without,
 * it only says the name.
 */
export function AssigneeMark({ person, onOpen, size = 'icon-sm' }: { person: Person; onOpen?: (anchor: HTMLElement) => void; size?: 'icon-sm' | 'icon-xs' }) {
  const label = givenTo(person);
  if (!onOpen) return <span role="img" aria-label={label} title={label} className={cn('flex shrink-0 items-center justify-center', size === 'icon-sm' ? 'h-8 w-8 touch:h-10 touch:w-10' : 'h-7 w-7 touch:h-9 touch:w-9')}><Initials person={person} /></span>;
  return (
    <Button type="button" variant="ghost" size={size} className="shrink-0 rounded-full" aria-label={label} title={label}
      onClick={(event: MouseEvent<HTMLButtonElement>) => onOpen(event.currentTarget)}>
      <Initials person={person} />
    </Button>
  );
}
