import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock, PowerOff } from 'lucide-react';
import { useModules, type ModuleId, type PageId } from '@/hooks/use-modules';
import { usePolicies } from '@/hooks/use-policies';
import { pageLock } from '@/lib/policies-api';
import { useAppLock } from '@/hooks/use-app-lock';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { LockScreen } from '@/components/app-lock/LockScreen';
import { AppLockRequiredPrompt } from '@/components/app-lock/AppLockRequiredPrompt';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, StartingScreen } from '@/components/ui/page-states';
import { t, tc } from '@/i18n';

/**
 * Shows a page only while its module is on and unlocked; otherwise the lock
 * screen in the page's frame, or how to turn the module back on. A module or
 * page an administrator's rule takes away (`page` names the page for a rule
 * of its own, such as Music) says so in the server's words: there is nothing
 * for the person to switch.
 */
export default function ModuleGuard({ id, page, children }: { id: ModuleId; page?: PageId; children: ReactNode }) {
  const { modules, pages, isPending, isLoadingError, error, isEnabled, refetch, isFetching } = useModules();
  const { policies } = usePolicies();
  const lock = useAppLock();
  // Only until the modules are first known, which is while UniHub starts.
  if (isPending || lock.status === 'checking') return <StartingScreen />;
  // A re-check that failed leaves the last answer in force.
  if (isLoadingError) return (
    <div className="p-6">
      <ErrorState title={t('Could not check whether this page is on')} error={error} onRetry={() => void refetch()} retrying={isFetching} />
    </div>
  );
  const forbidden = pageLock(policies, page ?? id as PageId, id);
  if (forbidden) return (
    <EmptyState icon={Lock} className="min-h-full px-6"
      title={page && pages.find(entry => entry.id === page)?.label ? tc('page', '{name} is not available', { name: pages.find(entry => entry.id === page)?.label ?? '' })
        : tc('module', '{name} is not available', { name: modules.find(module => module.id === id)?.label || id })}
      description={page && isEnabled(id) ? forbidden : <>{t('{forbidden} Its data is kept.', { forbidden })}</>} />
  );
  if (!isEnabled(id)) return (
    <EmptyState icon={PowerOff} className="min-h-full px-6"
      title={t('{name} is disabled', { name: modules.find(module => module.id === id)?.label || id })}
      description={t('Its data is kept and included in the server\'s backups.')}
      action={<div className="flex flex-wrap justify-center gap-2">
        <Button asChild><Link to="/settings?section=pages">{t('Module settings')}</Link></Button>
        <Button asChild variant="outline"><Link to="/settings?section=export">{t('Export my data')}</Link></Button>
      </div>} />
  );
  // The module's lock sits inside its page: header and body, nothing of the module itself.
  if (lock.locked(id)) {
    const label = modules.find(module => module.id === id)?.label || id;
    return (
      <PageShell>
        <PageHeader title={label} />
        <PageBody width="reading">
          {lock.status === 'setup' ? <AppLockRequiredPrompt area={id} variant="inline" /> : <LockScreen area={id} variant="inline" />}
        </PageBody>
      </PageShell>
    );
  }
  return children;
}
