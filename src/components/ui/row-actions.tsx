import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/**
 * A row's most used actions as a pill of icon buttons at its right end, shown
 * while the mouse is on the row or the keyboard's focus is in it, and while
 * one of them holds a menu open. Each is a shortcut to an entry that stays in
 * the row's menu or toolbar. Touch screens have no hover and get none of it.
 * The row needs `group`; `className` places the pill.
 */
export function RowActions({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn('z-10 flex rounded-full bg-muted opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden', className)}>
      {children}
    </span>
  );
}

interface RowActionProps extends ComponentPropsWithoutRef<typeof Button> {
  icon: LucideIcon;
  /** What it does to which row: "Do Pay rent today". */
  label: string;
  /** The entry's own words, shown under the mouse: "Do today". */
  hint: string;
  /** Why it cannot be used now; the button stays in view, greyed, and says so under the mouse. */
  reason?: string | null;
}

export const RowAction = forwardRef<HTMLButtonElement, RowActionProps>(function RowAction({ icon: Icon, label, hint, reason, onClick, className, ...props }, ref) {
  return (
    <Button ref={ref} type="button" variant="ghost" size="icon-sm" aria-label={label} title={reason ?? hint} aria-disabled={reason ? true : undefined}
      className={cn('text-muted-foreground hover:bg-foreground/10', reason && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground', className)}
      {...props} onClick={reason ? undefined : onClick}>
      <Icon aria-hidden="true" />
    </Button>
  );
});
