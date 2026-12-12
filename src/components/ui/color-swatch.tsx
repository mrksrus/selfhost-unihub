import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** One colour of a row of choices (`role="radiogroup"`): a round swatch, ringed and ticked when it is the chosen one. */
export function ColorSwatch({ color, foreground, selected, label, className, ...props }: Omit<ComponentProps<'button'>, 'color'> & { color: string; foreground: string; selected: boolean; label: string }) {
  return (
    <button type="button" role="radio" aria-checked={selected} aria-label={label} title={label} {...props}
      className={cn('tap-area flex h-8 w-8 items-center justify-center rounded-full touch:h-10 touch:w-10 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50',
        selected ? 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'hover:scale-105', className)}
      style={{ backgroundColor: color, color: foreground }}>
      {selected && <Check aria-hidden="true" className="h-4 w-4" strokeWidth={3} />}
    </button>
  );
}
