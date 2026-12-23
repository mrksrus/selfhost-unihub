import { useModules } from '@/hooks/use-modules';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { MoreHorizontal } from 'lucide-react';
import { BOTTOM_NAV_PAGES, navigationPages, pageLink } from '@/lib/navigation';
import { useVisibleAttention } from '@/components/layout/visible-attention';
import { useChatWaiting, useNavigationCounts } from '@/hooks/use-navigation-counts';
import { useAppLock } from '@/hooks/use-app-lock';
import { t, tn } from '@/i18n';

const MORE_PATHS = ['/more', '/settings', '/admin'];

/** Phone navigation: the first pages in the user's order, then More. */
const BottomNav = () => {
  const { pages, canNavigate } = useModules();
  const location = useLocation();
  const attention = useVisibleAttention();
  const counts = useNavigationCounts();
  const chatWaiting = useChatWaiting();
  const lock = useAppLock();
  // A locked module gives nothing away, not even a count.
  const countOf = (pageId: string) => { const module = pages.find(page => page.id === pageId)?.module; return module && lock.locked(module) ? 0 : counts[pageId as keyof typeof counts] ?? 0; };
  // The first pages in the user's order; the rest are listed on More, which
  // is also marked for hidden pages opened by link and for Settings.
  const all = navigationPages(pages, canNavigate);
  const shown = all.slice(0, BOTTOM_NAV_PAGES);
  // More stands for the pages it lists: their counts add up on it.
  const moreCount = all.slice(BOTTOM_NAV_PAGES).reduce((sum, page) => sum + countOf(page.id), 0);
  const navItems = [...shown, { id: 'more' as const, name: t('More'), href: '/more', icon: MoreHorizontal }];
  const moreHrefs = [...MORE_PATHS, ...pages.map((page) => pageLink(page.id).href).filter((href) => !shown.some((page) => page.href === href))];

  return (
    <nav
      aria-label={t('Main')}
      data-bottom-bar
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 grid auto-cols-fr grid-flow-col bg-card"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0)' }}
    >
      {navItems.map((item) => {
        const isActive =
          item.href === '/more'
            ? moreHrefs.some((path) => location.pathname.startsWith(path))
            : location.pathname.startsWith(item.href);
        const count = item.id === 'more' ? moreCount : countOf(item.id);
        // The count takes the dot's place while there is one; the label says both.
        const needs = item.id === 'more' && attention.length > 0 ? tn('{count} item needs attention', '{count} items need attention', attention.length) : '';
        const dot = !!needs && !count;
        const waiting = item.id === 'chat' && chatWaiting;
        return (
          <NavLink
            key={item.id}
            to={item.href}
            aria-label={count || needs || waiting ? [item.name, count ? t('{count} unread', { count }) : '', needs, waiting ? t('not on this device yet') : ''].filter(Boolean).join(', ') : undefined}
            className={cn(
              'flex h-[4.25rem] min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {/* The open page's icon stands in a pill. */}
            <span className={cn('relative flex h-8 w-[60px] shrink-0 items-center justify-center rounded-full', isActive && 'bg-accent-soft')}>
              <item.icon aria-hidden="true" className="h-6 w-6" />
              {count > 0 && <span aria-hidden="true" className="absolute -top-0.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold tabular-nums text-accent-foreground">{count > 99 ? '99+' : count}</span>}
              {(dot || waiting) && <span aria-hidden="true" className={cn('absolute right-3.5 top-0.5 h-2 w-2 rounded-full ring-2 ring-card', waiting ? 'bg-muted-foreground' : 'bg-warning')} />}
            </span>
            <span className="max-w-full truncate">{item.name}</span>
          </NavLink>
        );
      })}
    </nav>
  );
};

export default BottomNav;
