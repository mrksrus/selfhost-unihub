import { useRef, useState, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { NavLink, useLocation } from 'react-router-dom';
import { Bell, CircleHelp, LogOut, PanelLeft, Search, Settings, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useChatWaiting, useNavigationCounts } from '@/hooks/use-navigation-counts';
import { useAppLock } from '@/hooks/use-app-lock';
import { NARROW_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { navigationPages } from '@/lib/navigation';
import { can } from '@/lib/permissions';
import { emitAppEvent } from '@/lib/app-events';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AttentionList } from '@/components/layout/AttentionList';
import { useVisibleAttention } from '@/components/layout/visible-attention';
import { MY_GROUPS_PAGE, SERVER_PAGES } from '@/components/settings/settings-sections';
import { t, tc, tn } from '@/i18n';

type IconType = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const entryClass = (mini: boolean, active: boolean) => cn(
  'relative flex shrink-0 font-medium transition-colors', FOCUS,
  mini ? 'w-[68px] flex-col items-center gap-0.5 rounded-2xl py-1 text-[10.5px] leading-tight' : 'h-[42px] w-full items-center gap-3.5 rounded-full px-4 text-[14.5px] touch:h-11',
  active ? cn('text-foreground', !mini && 'bg-accent-soft') : cn('text-muted-foreground hover:text-foreground', !mini && 'hover:bg-muted/50'),
);
const roundClass = cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors touch:h-11 touch:w-11 hover:bg-muted/50 hover:text-foreground', FOCUS);

/** One place of the sidebar: icon and name in a row, or, folded, the icon in a pill over a short name. */
function Entry({ icon: Icon, label, mini, active = false, count, dot }: { icon: IconType; label: string; mini: boolean; active?: boolean; count?: number; dot?: 'warning' | 'quiet' }) {
  const shown = count && count > 99 ? '99+' : count;
  return <>
    <span className={cn('relative flex items-center justify-center', mini && 'h-8 w-[52px] rounded-full', mini && active && 'bg-accent-soft')}>
      <Icon aria-hidden="true" className="h-5 w-5" />
      {mini && !!count && <span aria-hidden="true" className="absolute -top-1 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold tabular-nums text-accent-foreground">{shown}</span>}
      {dot && <span aria-hidden="true" className={cn('absolute h-2 w-2 rounded-full ring-2 ring-background', mini ? 'right-2.5 top-0.5' : '-right-0.5 -top-0.5', dot === 'quiet' ? 'bg-muted-foreground' : 'bg-warning')} />}
    </span>
    {/* Folded, a name that does not fit breaks onto a second line instead of being cut. */}
    <span className={mini ? 'max-w-full overflow-hidden text-ellipsis text-center' : 'min-w-0 flex-1 truncate text-left'}>{label}</span>
    {!mini && !!count && <span aria-hidden="true" className="text-xs font-semibold tabular-nums text-foreground">{shown}</span>}
  </>;
}

/**
 * Wide windows: the places of the app with their names, and under the last
 * page, behind a hairline, the open page's lists, which the page hands over
 * through `slotRef`, so no page moves when another opens. Folded (by the
 * person, or below 1024 px) it is a column of icons and the lists open as a sheet.
 */
export default function AppSidebar({ folded, onFold, slotRef }: { folded: boolean; onFold: (folded: boolean) => void; slotRef: (slot: HTMLElement | null) => void }) {
  const { pages, canNavigate } = useModules();
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const attention = useVisibleAttention();
  const counts = useNavigationCounts();
  const chatWaiting = useChatWaiting();
  const lock = useAppLock();
  const narrow = useMediaQuery(NARROW_QUERY);
  const mini = folded || narrow;
  // A locked module gives nothing away, not even a count.
  const countOf = (pageId: string) => { const module = pages.find(page => page.id === pageId)?.module; return module && lock.locked(module) ? undefined : counts[pageId as keyof typeof counts]; };
  const [trayOpen, setTrayOpen] = useState(false);
  const foldRef = useRef<HTMLButtonElement>(null);
  // The button stands in another place once folded; focus stays on it.
  const fold = () => { flushSync(() => onFold(!folded)); foldRef.current?.focus(); };
  const initials = user?.full_name?.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase() || user?.email?.[0]?.toUpperCase() || '?';
  const all = navigationPages(pages, canNavigate);
  const admin = SERVER_PAGES.find(page => can(user, page.permission));

  const pageLink = (page: (typeof all)[number]) => {
    const active = pathname.startsWith(page.href), count = countOf(page.id), waiting = page.id === 'chat' && chatWaiting;
    return (
      <NavLink key={page.id} to={page.href} aria-current={active ? 'page' : undefined} className={entryClass(mini, active)}
        aria-label={waiting ? t('{name}, not on this device yet', { name: page.name }) : count ? t('{name}, {count} unread', { name: page.name, count }) : page.name}>
        <Entry icon={page.icon} label={page.name} mini={mini} active={active} count={count} dot={waiting ? 'quiet' : undefined} />
      </NavLink>
    );
  };
  const placeLink = (to: string, icon: IconType, label: string, active: boolean) => (
    <NavLink to={to} aria-current={active ? 'page' : undefined} className={entryClass(mini, active)}><Entry icon={icon} label={label} mini={mini} active={active} /></NavLink>
  );
  const entries = all.map(pageLink);
  if (!mini) entries.push(
    <div key="rule" aria-hidden="true" className="mx-1 mb-1 mt-2 shrink-0 border-t border-border [&:has(+:empty)]:hidden" />,
    <div key="lists" ref={slotRef} className="-mx-0.5 -mb-0.5 min-h-32 overflow-y-auto px-0.5 pb-0.5 empty:hidden" />,
  );
  const foldButton = !narrow && (
    <button ref={foldRef} type="button" className={roundClass} aria-expanded={!folded} aria-label={folded ? t('Unfold sidebar') : t('Fold sidebar')} title={folded ? t('Unfold sidebar') : t('Fold sidebar')} onClick={fold}>
      <PanelLeft aria-hidden="true" className="h-[18px] w-[18px]" />
    </button>
  );
  const attentionTray = (
    <Popover open={trayOpen} onOpenChange={setTrayOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={mini ? entryClass(true, false) : cn(roundClass, 'relative')}
          aria-label={attention.length ? tn('Attention, {count} item', 'Attention, {count} items', attention.length) : t('Attention')}>
          {mini ? <Entry icon={Bell} label={tc('folded sidebar', 'Attention')} mini dot={attention.length ? 'warning' : undefined} /> : <>
            <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
            {attention.length > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-warning ring-2 ring-background touch:right-3 touch:top-3" />}
          </>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align={mini ? 'end' : 'start'} className="max-h-[min(70vh,32rem)] w-80 overflow-y-auto">
        <h2 className="mb-1 text-sm font-semibold">{t('Needs your attention')}</h2>
        <AttentionList items={attention} onNavigate={() => setTrayOpen(false)} />
      </PopoverContent>
    </Popover>
  );

  return (
    <nav aria-label={t('Main')} className={cn('flex h-dvh shrink-0 flex-col border-r border-border bg-background py-3.5', mini ? 'w-[76px] items-center gap-1' : 'w-[264px] px-3')}>
      <div className={cn('flex shrink-0 items-center', mini ? 'flex-col gap-1' : 'gap-1 pl-1.5')}>
        <div aria-hidden="true" className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] bg-accent text-sm font-bold text-accent-foreground">{t('U')}</div>
        {!mini && <span aria-hidden="true" className="ml-1.5 min-w-0 flex-1 truncate font-semibold tracking-tight">{t('UniHub')}</span>}
        {!mini && attentionTray}
        {foldButton}
      </div>
      <button type="button" title={t('Search (Ctrl K)')} aria-keyshortcuts="Control+K" onClick={() => emitAppEvent('unihub:open-search')}
        className={mini ? entryClass(true, false) : cn('my-2.5 flex h-[42px] shrink-0 items-center gap-2.5 rounded-full bg-card px-4 text-sm text-muted-foreground transition-colors touch:h-11 hover:text-foreground', FOCUS)}>
        {mini ? <Entry icon={Search} label={t('Search')} mini /> : <>
          <Search aria-hidden="true" className="h-[18px] w-[18px]" />
          <span className="flex-1 text-left">{t('Search')}</span>
          <kbd aria-hidden="true" className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px]">{t('Ctrl K')}</kbd>
        </>}
      </button>
      {/* The lists scroll in their place under the pages, over the column's padding so a row's focus ring is not cut off; only a window too low for a few of their rows scrolls the pages along. */}
      <div className={cn('flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-0.5', mini && 'items-center')}>
        {entries}
      </div>
      <div className={cn('flex shrink-0 flex-col gap-0.5 pt-2', mini && 'items-center')}>
        {mini && attentionTray}
        {admin && placeLink(admin.href, ShieldCheck, t('Admin'), pathname.startsWith('/admin'))}
        {placeLink('/settings', Settings, t('Settings'), pathname === '/settings' || pathname.startsWith(MY_GROUPS_PAGE.href))}
        {placeLink('/help', CircleHelp, t('Help'), pathname.startsWith('/help'))}
        {!mini && <div aria-hidden="true" className="mx-1 my-1.5 border-t border-border" />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t('Account')} className={cn('flex items-center text-left', FOCUS, mini ? 'mt-1 rounded-full' : 'gap-3 rounded-2xl px-2.5 py-1.5')}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                {user?.avatar_url ? <img src={user.avatar_url} alt="" className="h-full w-full object-cover" /> : initials}
              </span>
              {!mini && <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{user?.full_name || t('Signed in')}</span>
                <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
              </span>}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-60">
            <DropdownMenuLabel className="font-normal">
              <p className="truncate text-sm font-medium">{user?.full_name || t('Signed in')}</p>
              <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut}><LogOut className="mr-2 h-4 w-4" />{t('Sign out')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
