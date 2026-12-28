import { useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BellOff, ChevronLeft, ChevronRight, Search, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { usePolicies } from '@/hooks/use-policies';
import { useAiAccessShown } from '@/lib/ai-access-api';
import { PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { callsCheckQueryKey, checkCallsBetweenNetworks } from '@/lib/admin-api';
import { can, managesGroups } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader, PageShell, PanelHeader } from '@/components/layout/PageShell';
import { usePagePanel } from '@/components/layout/page-panel';
import { useVisibleAttention } from '@/components/layout/visible-attention';
import { ADMIN_GROUPS, FROM_ABOVE, MY_GROUPS_PAGE, PageTitleContext, SERVER_PAGES, SETTINGS_GROUPS, SETTINGS_SECTIONS, settingsHref } from '@/components/settings/settings-sections';
import { useNotificationsBlocked, useSettingsValues } from '@/components/settings/settings-values';
import { t } from '@/i18n';

type Icon = typeof Search;

/**
 * What waits for the person in Settings or in Admin, each line with its one
 * action; nothing is drawn while nothing waits. Asks the server for nothing
 * of its own.
 */
export function SettingsStrip({ area, className }: { area: 'settings' | 'admin'; className?: string }) {
  const { user } = useAuth();
  const blocked = useNotificationsBlocked();
  const attention = useVisibleAttention().filter(item => item.href?.startsWith(`/${area}`));
  // What Server settings found from this browser, when it was open; never checked from here.
  const calls = useQuery({ queryKey: callsCheckQueryKey, queryFn: checkCallsBetweenNetworks, enabled: false }).data;
  const lines: { id: string; icon: Icon; title: string; href: string; action: string }[] = attention.map(item => ({ id: item.id, icon: TriangleAlert, title: item.title, href: item.href!, action: item.actionLabel }));
  if (area === 'settings' && blocked) lines.push({ id: 'notifications', icon: BellOff, title: t('Notifications are blocked on this device'), href: settingsHref('notifications'), action: t('Open') });
  if (area === 'settings' && user?.two_factor_enabled === false) lines.push({ id: 'two-factor', icon: ShieldAlert, title: t('Two-factor authentication is off'), href: settingsHref('security'), action: t('Set up') });
  if (area === 'admin' && calls === 'blocked') lines.push({ id: 'calls', icon: TriangleAlert, title: t('Calls between networks are blocked by the reverse proxy'), href: '/admin/settings', action: t('Open') });
  if (!lines.length) return null;
  return (
    <ul aria-label={t('Needs your attention')} className={cn('shrink-0 rounded-card bg-warning/10 p-1.5', className)}>
      {lines.map(line => (
        <li key={line.id} className="flex items-center gap-2.5 px-2 py-1.5 text-[13px] leading-snug">
          <line.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">{line.title}</span>
          <Button size="sm" variant="outline" className="shrink-0" asChild><Link to={line.href} state={FROM_ABOVE}>{line.action}</Link></Button>
        </li>
      ))}
    </ul>
  );
}

/** A group of entries under its small heading: a list in the column, a card on the phone's list page. */
function Group({ label, page, children }: { label: string; page: boolean; children: ReactNode }) {
  return (
    <section className={page ? 'mb-5' : 'px-2 py-1.5'}>
      <h2 className={cn('px-3.5 pb-1 font-medium text-muted-foreground', page ? 'text-sm' : 'text-xs')}>{label}</h2>
      <div className={page ? 'rounded-card bg-card p-1.5' : 'space-y-0.5'}>{children}</div>
    </section>
  );
}

/** One entry: its name, and its current value where there is one. */
function Entry({ href, icon: EntryIcon, active = false, value, page, children }: { href: string; icon: Icon; active?: boolean; value?: string; page: boolean; children: ReactNode }) {
  const panel = usePagePanel();
  return (
    <Link to={href} state={page ? FROM_ABOVE : undefined} aria-current={active ? 'page' : undefined} onClick={panel.close}
      className={cn('flex min-w-0 items-center gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        page ? 'min-h-[52px] rounded-row px-3.5 text-[15px] hover:bg-muted/50' : 'flex-wrap gap-y-0.5 rounded-[17px] px-3.5 py-[7px] text-sm touch:py-3',
        !page && (active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'))}>
      <EntryIcon aria-hidden="true" className={cn('shrink-0', page ? 'h-5 w-5 text-muted-foreground' : 'h-4 w-4', !page && active && 'text-accent')} />
      {/* The entry's name keeps its room. Beside the pages a value that does not fit next to it goes under it; in the phone's list it gives way. */}
      <span className="min-w-0 flex-[1_1_auto] truncate">{children}</span>
      {value && <span className={cn('min-w-0 truncate text-xs text-muted-foreground', page ? 'flex-[0_999_auto]' : 'ml-auto max-w-full')}>{value}</span>}
      {page && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </Link>
  );
}

/**
 * The settings list: a search over the entries' names and a few words each,
 * what waits, and the entries in their groups with their current values.
 * A column beside the sidebar; with `page`, the phone's Settings page itself.
 */
export function SettingsPanel({ active, page = false }: { active?: string; page?: boolean }) {
  const { user } = useAuth();
  const { isEnabled } = useModules();
  const ai = useAiAccessShown(usePolicies().policies, user);
  const values = useSettingsValues();
  const [query, setQuery] = useState('');
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const marked = SETTINGS_SECTIONS.find(section => section.id === active)?.within ?? active;
  const groups = SETTINGS_GROUPS.map((group, index) => ({
    label: group.label,
    entries: [
      ...group.sections.filter(section => !section.within && (!section.module || isEnabled(section.module)) && (section.id !== 'ai-access' || ai)).map(section => ({ ...section, href: settingsHref(section.id), value: values[section.id] })),
      // The first group is the person's own ("You").
      ...(index === 0 && managesGroups(user) ? [{ ...MY_GROUPS_PAGE, words: t('members manager'), value: undefined }] : []),
    // shortcut: names and a few words per entry only; search the rows themselves once someone misses one.
    ].filter(entry => tokens.every(token => `${entry.label} ${entry.words ?? ''}`.toLowerCase().includes(token))),
  })).filter(group => group.entries.length > 0);
  return (
    <div className={cn('flex flex-col', !page && 'min-h-0 flex-1 overflow-y-auto')}>
      {!page && <PanelHeader title={t('Settings')} />}
      <div className={cn('relative shrink-0', page ? 'mb-3' : 'mx-2 mb-2')}>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label={t('Search settings')} placeholder={t('Search settings')} value={query} onChange={event => setQuery(event.target.value)} className="rounded-full pl-10" />
      </div>
      <SettingsStrip area="settings" className={page ? 'mb-5' : 'mx-2 mb-1'} />
      <nav aria-label={t('Settings')}>
        {groups.map(group => (
          <Group key={group.label} label={group.label} page={page}>
            {group.entries.map(entry => <Entry key={entry.id} href={entry.href} icon={entry.icon} active={marked === entry.id} value={entry.value} page={page}>{entry.label}</Entry>)}
          </Group>
        ))}
      </nav>
      {groups.length === 0 && <p role="status" className="px-5 py-3 text-sm text-muted-foreground">{t('No setting matches “{query}”.', { query: query.trim() })}</p>}
    </div>
  );
}

/** Admin's pages in their groups, each for whoever the server gave its permission. */
export function AdminPanel({ active }: { active: string }) {
  const { user } = useAuth();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PanelHeader title={t('Admin')} />
      <SettingsStrip area="admin" className="mx-2 mb-1" />
      <nav aria-label={t('Admin')}>
        {ADMIN_GROUPS.map(group => ({ ...group, pages: group.pages.filter(page => can(user, page.permission)) })).filter(group => group.pages.length > 0).map(group => (
          <Group key={group.label} label={group.label} page={false}>
            {group.pages.map(page => <Entry key={page.id} href={page.href} icon={page.icon} active={active === page.id} page={false}>{page.label}</Entry>)}
          </Group>
        ))}
      </nav>
    </div>
  );
}

type HeaderProps = Pick<ComponentProps<typeof PageHeader>, 'back' | 'actions' | 'children'>;

// The page's own name while the list stands beside it; while the list is a sheet, the area's name over the pill that opens it.
function Header({ area, title, ...rest }: HeaderProps & { area: string; title: string }) {
  return usePagePanel().collapsible ? <PageHeader title={area} scope={title} {...rest} /> : <PageHeader title={title} {...rest} />;
}

/**
 * The frame of a Settings or Admin page: the area's list in a column beside
 * the sidebar, a sheet on narrow windows. On a phone Settings' list is a page
 * of its own, so a section there has Back instead.
 */
export function SettingsShell({ active, title, back, actions, header, children }: {
  /** The entry this page belongs to: a settings section, "groups" or an Admin page ("admin-…"). */
  active: string; title: string; back?: ReactNode; actions?: ReactNode;
  /** A second header row: views, tabs. */
  header?: ReactNode; children: ReactNode;
}) {
  const admin = active.startsWith('admin-');
  const onListPage = useMediaQuery(PHONE_QUERY) && !admin;
  const up = SETTINGS_SECTIONS.find(section => section.id === active)?.within;
  const { user } = useAuth();
  const navigate = useNavigate();
  const fromAbove = !!(useLocation().state as { fromAbove?: boolean } | null)?.fromAbove;
  const toList = <Button variant="ghost" size="icon" aria-label={up ? t('Back to Mail and rules') : t('Back to Settings')} asChild><Link to={up ? settingsHref(up) : '/settings'} replace={!fromAbove}
    onClick={fromAbove ? event => { event.preventDefault(); navigate(-1); } : undefined}><ChevronLeft aria-hidden="true" /></Link></Button>;
  // Someone with no Admin permission has no list to show beside the page's refusal.
  const adminPanel = SERVER_PAGES.some(page => can(user, page.permission)) ? <AdminPanel active={active} /> : undefined;
  return (
    <PageShell panel={onListPage ? undefined : admin ? adminPanel : <SettingsPanel active={active} />} panelLabel={admin ? t('Admin pages') : t('Settings sections')} panelBeside>
      <Header area={admin ? t('Admin') : t('Settings')} title={title} back={back ?? (onListPage ? toList : undefined)} actions={actions}>{header}</Header>
      <PageTitleContext.Provider value={title}>{children}</PageTitleContext.Provider>
    </PageShell>
  );
}
