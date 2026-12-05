import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A card of rows under an optional title: a date section of ToDo, a block of
 * Today, the recordings of a device. Its rows carry no lines; a row that can
 * be picked is `rounded-row`.
 */
export function SectionCard({ label, title, count, tone, action, children, className }: {
  /** The section's accessible name. */
  label: string;
  /** The visible title; left out where the page's header already says it. */
  title?: ReactNode; count?: number; tone?: 'warning';
  /** A link or button at the end of the title row. */
  action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section aria-label={label} className={cn('rounded-card bg-card p-1.5', className)}>
      {(title || action) && (
        <div className="flex min-h-10 items-center justify-between gap-3 px-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className={cn('text-sm font-semibold', tone === 'warning' && 'text-warning')}>{title}</h2>
            {count != null && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
