import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';

export const TAB = 'inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:h-10';

/** The tab an address asks for (`?tab=`); the first one when it names none. */
export function useTab<T extends string>(tabs: readonly (readonly [T, string])[]): T {
  const asked = useSearchParams()[0].get('tab');
  return tabs.find(([value]) => value === asked)?.[0] ?? tabs[0][0];
}

/** A page in tabs, each an address of its own, so a reload and Back keep the open one. */
export function PageTabs<T extends string>({ label, tabs, tab }: { label: string; tabs: readonly (readonly [T, string])[]; tab: T }) {
  const strip = useRef<HTMLElement>(null);
  // On a phone the tabs can be wider than the screen: the open one must not start off its edge.
  useEffect(() => { strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [tab]);
  return (
    <nav ref={strip} aria-label={label} className="mb-5 flex gap-1 overflow-x-auto">
      {tabs.map(([value, name], index) => (
        <Link key={value} to={{ search: index === 0 ? '' : `?tab=${value}` }} aria-current={tab === value ? 'page' : undefined}
          className={cn(TAB, tab === value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>{name}</Link>
      ))}
    </nav>
  );
}
