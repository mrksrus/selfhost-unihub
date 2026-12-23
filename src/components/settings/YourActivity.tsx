import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { ACTIVITY_SOURCES, activityActor, activityQueryKeys, activityWords, fetchOwnActivity, nextActivityPage } from '@/lib/activity-api';
import { startSecurityQueryOptions } from '@/lib/security-api';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/page-states';
import { ActivityNotice } from '@/components/settings/ActivityNotice';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { logTime } from '@/components/security/LogTable';
import { t } from '@/i18n';

/**
 * Settings › Security › Your activity: what the Activity log holds about the
 * person, shown while the log is on or entries of theirs remain.
 */
export function YourActivity() {
  const { user } = useAuth();
  const start = useQuery({ ...startSecurityQueryOptions, enabled: false }).data;
  const query = useInfiniteQuery({
    queryKey: activityQueryKeys.own,
    queryFn: ({ pageParam, signal }) => fetchOwnActivity(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: nextActivityPage,
  });
  const first = query.data?.pages[0];
  const entries = query.data?.pages.flatMap(page => page.entries) ?? [];
  const on = first?.on ?? start?.activity ?? false;
  if (!on && !entries.length) return null;

  return (
    <SettingsSection title={t('Your activity')}
      description={on ? <ActivityNotice notice={first?.notice} /> : t('The Activity log is off now. These earlier entries stay until they reach their age.')}>
      {query.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading your activity…')}</p></SettingsBlock>}
      {query.error && <SettingsBlock><ErrorState title={t('Could not load your activity')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SettingsBlock>}
      {query.isSuccess && !entries.length && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Nothing is noted yet.')}</p></SettingsBlock>}
      {entries.map(entry => (
        <SettingsRow key={entry.id} label={activityWords(entry)}
          description={[
            entry.actor && entry.actor.id !== user?.id && t('by {name}', { name: activityActor(entry) ?? '' }),
            ACTIVITY_SOURCES[entry.source] ?? entry.source,
            entry.ip_address,
            logTime(entry.created_at),
          ].filter(Boolean).join(' · ')} />
      ))}
      {query.hasNextPage && (
        <SettingsBlock>
          <Button variant="outline" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Show older')}
          </Button>
        </SettingsBlock>
      )}
    </SettingsSection>
  );
}
