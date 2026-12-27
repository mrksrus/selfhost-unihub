import { Link } from 'react-router-dom';
import { ChevronRight, CircleHelp, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { useModules } from '@/hooks/use-modules';
import { useAppLock } from '@/hooks/use-app-lock';
import { useChatWaiting, useNavigationCounts } from '@/hooks/use-navigation-counts';
import { useAuth } from '@/contexts/useAuth';
import { BOTTOM_NAV_PAGES, navigationPages } from '@/lib/navigation';
import { can } from '@/lib/permissions';
import { SERVER_PAGES } from '@/components/settings/settings-sections';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { AttentionList } from '@/components/layout/AttentionList';
import { useVisibleAttention } from '@/components/layout/visible-attention';
import { t } from '@/i18n';

const rowClass = 'flex min-h-[52px] items-center gap-3 rounded-row px-3.5 text-[15px] hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Phone: pages that do not fit in the bottom bar, decisions waiting, Settings, Admin and sign out. */
const More = () => {
  const { pages, canNavigate } = useModules();
  const { user, signOut } = useAuth();
  const attention = useVisibleAttention();
  const counts = useNavigationCounts();
  const chatWaiting = useChatWaiting();
  const lock = useAppLock();
  const links: { title: string; href: string; icon: typeof Settings; count?: number; note?: string }[] = [
    // Pages that do not fit in the mobile bar, in the user's order, with the count the bar would show (none for a locked module).
    ...navigationPages(pages, canNavigate).slice(BOTTOM_NAV_PAGES).map(page => {
      const module = pages.find(entry => entry.id === page.id)?.module;
      return { title: page.name, href: page.href, icon: page.icon, count: module && lock.locked(module) ? 0 : counts[page.id as keyof typeof counts] ?? 0,
        note: page.id === 'chat' && chatWaiting ? t('Not on this device yet') : undefined };
    }),
    { title: t('Settings'), href: '/settings', icon: Settings },
    // Admin opens on the first of its pages the person's permissions open.
    ...SERVER_PAGES.filter(page => can(user, page.permission)).slice(0, 1).map(page => ({ title: t('Admin'), href: page.href, icon: ShieldCheck })),
    { title: t('Help'), href: '/help', icon: CircleHelp },
  ];

  return (
    <PageShell>
      <PageHeader title={t('More')} />
      <PageBody width="reading">
        {attention.length > 0 && (
          <section aria-labelledby="more-attention" className="mb-6">
            <h2 id="more-attention" className="mb-1 text-sm font-medium text-muted-foreground">{t('Needs your attention')}</h2>
            <AttentionList items={attention} />
          </section>
        )}
        <nav aria-label={t('More pages')} className="rounded-card bg-card p-1.5">
          {links.filter(item => canNavigate(item.href)).map((item) => (
            <Link key={item.href} to={item.href} className={rowClass}>
              <item.icon aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
              <span className="flex-1">{item.title}</span>
              {item.note && <span className="text-xs text-muted-foreground">{item.note}</span>}
              {!!item.count && <>
                <span aria-hidden="true" className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-accent-foreground">{item.count > 99 ? '99+' : item.count}</span>
                <span className="sr-only">{t(', {count} unread', { count: item.count })}</span>
              </>}
              <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
            </Link>
          ))}
        </nav>
        <div className="mt-8 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user?.full_name || t('Signed in')}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
          </div>
          <button type="button" onClick={signOut} className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <LogOut aria-hidden="true" className="h-4 w-4" />{t('Sign out')}
          </button>
        </div>
      </PageBody>
    </PageShell>
  );
};

export default More;
