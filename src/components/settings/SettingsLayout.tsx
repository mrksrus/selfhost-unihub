import { useContext, useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PolicyNote } from '@/components/ui/policy-note';
import { PageTitleContext } from '@/components/settings/settings-sections';

export { PolicyNote };

/** A titled group of settings rows: the title on the page, the rows in one card. */
export function SettingsSection({ title, description, action, children, className }: {
  title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  const id = useId();
  // The page's header already says it.
  const repeated = useContext(PageTitleContext) === title;
  return (
    <section aria-labelledby={id} className={cn('mb-8 last:mb-0', className)}>
      <div className="mb-2.5 flex items-start justify-between gap-4 px-3.5">
        <div className="min-w-0">
          <h2 id={id} className={repeated ? 'sr-only' : 'text-base font-semibold'}>{title}</h2>
          {description && <p className={cn('max-w-prose text-sm text-muted-foreground', !repeated && 'mt-1')}>{description}</p>}
        </div>
        {action && <div className="flex shrink-0 flex-wrap justify-end gap-2">{action}</div>}
      </div>
      <div className="rounded-card bg-card p-1.5">{children}</div>
    </section>
  );
}

/**
 * One setting: what it is on the left, its control on the right (below on
 * phones). `lock` is the reason a policy fixes or narrows the choice; the row
 * says so under its description and the caller disables the control.
 */
export function SettingsRow({ label, description, htmlFor, children, tone = 'default', lock, stack = false, className }: {
  label: ReactNode; description?: ReactNode; htmlFor?: string; children?: ReactNode; tone?: 'default' | 'destructive'; lock?: string;
  /** The control takes the full width under the label at every width (a list of choices, not one control). */
  stack?: boolean; className?: string;
}) {
  const Label = htmlFor ? 'label' : 'p';
  return (
    <div className={cn('flex min-h-[52px] flex-col gap-3 px-3.5 py-3', !stack && 'sm:flex-row sm:items-center sm:justify-between sm:gap-6', className)}>
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className={cn('block text-sm font-medium', tone === 'destructive' && 'text-destructive')}>{label}</Label>
        {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
        {lock && <PolicyNote reason={lock} />}
      </div>
      {children && <div className={cn('flex flex-wrap items-center gap-2', stack ? 'w-full' : 'shrink-0 sm:justify-end')}>{children}</div>}
    </div>
  );
}

/** Content inside a section that is not a label and control pair (lists, forms, notes). */
export function SettingsBlock({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('px-3.5 py-3', className)}>{children}</div>;
}
