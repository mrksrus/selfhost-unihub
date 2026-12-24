import { useInfiniteQuery } from '@tanstack/react-query';
import { ACTIVITY_SOURCES, activityActor, activityQueryKeys, activityWords, fetchResourceActivity, nextActivityPage, type ActivityResourceKind } from '@/lib/activity-api';
import { Button } from '@/components/ui/button';
import { logTime } from '@/components/security/LogTable';
import { t } from '@/i18n';

/**
 * "Changes" in the share dialog of a shared calendar, task list or address
 * book: who changed what in it, when and by which way, for its managers
 * while the Activity log is on (or entries remain). The server decides who
 * may see it; anyone else is shown nothing.
 */
export function ResourceActivity({ kind, id, open }: { kind: ActivityResourceKind; id: string; open: boolean }) {
  const query = useInfiniteQuery({
    queryKey: activityQueryKeys.resource(kind, id),
    queryFn: ({ pageParam, signal }) => fetchResourceActivity(kind, id, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: nextActivityPage,
    enabled: open,
    retry: false,
  });
  const entries = query.data?.pages.flatMap(page => page.entries) ?? [];
  if (!query.data || (!query.data.pages[0].on && !entries.length)) return null;
  return (
    <section aria-label={t('Changes')}>
      <h3 className="text-sm font-medium">{t('Changes')}</h3>
      {!entries.length ? <p className="py-2 text-sm text-muted-foreground">{t('No changes are noted yet.')}</p> : (
        <ul className="mt-1">
          {entries.map(entry => (
            <li key={entry.id} className="py-2">
              <span className="block text-sm">{activityWords(entry)}</span>
              <span className="block text-xs text-muted-foreground">{[activityActor(entry), ACTIVITY_SOURCES[entry.source] ?? entry.source, logTime(entry.created_at)].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && <Button variant="outline" size="sm" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>{t('Show older')}</Button>}
    </section>
  );
}
