import { Link } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { openExternal } from '@/lib/platform';
import type { Reader } from './content';
import { helpHref, type LINKED_ARTICLES } from './use-help';

/**
 * The "?" beside a place people get stuck at: opens its Help article.
 * `label` says what the article explains. In a dialog it opens beside the
 * page (`newTab`: a new tab, in the apps the phone's browser), so what was typed there stays. An administrator's screen
 * asks for the Admin version (`reader`); the others open as Help was last read.
 */
export function HelpLink({ article, label, reader, newTab = false, className }: { article: (typeof LINKED_ARTICLES)[number]; label: string; reader?: Reader; newTab?: boolean; className?: string }) {
  return (
    <Link to={helpHref(article, reader)} aria-label={label} title={label} target={newTab ? '_blank' : undefined}
      // The apps have one window: there the article opens in the phone's browser, and the dialog stays.
      onClick={newTab ? event => { if (openExternal(new URL(event.currentTarget.href, window.location.href).href)) event.preventDefault(); } : undefined}
      className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors touch:h-10 touch:w-10 hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <CircleHelp aria-hidden="true" className="h-4 w-4" />
    </Link>
  );
}
