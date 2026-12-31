import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { mergesQueryOptions } from '@/lib/contacts-api';
import type { ContactActions } from '@/hooks/use-contact-actions';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { t } from '@/i18n';
import { formatDate } from '@/i18n/format';

const formatDay = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : formatDate(date, { day: 'numeric', month: 'long' });
};

/** The merges of the last 30 days, each undoable until its expiry. The first piece of the bin (0.28). */
export function RecentlyMergedView({ actions }: { actions: ContactActions }) {
  const query = useQuery(mergesQueryOptions);
  if (query.isLoading) return <LoadingState label={t('Loading recent merges…')} />;
  if (query.isLoadingError) return <ErrorState title={t('Could not load recent merges')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  const merges = query.data ?? [];
  if (!merges.length) return <EmptyState icon={History} title={t('Nothing merged in the last 30 days')} description={t('A merge can be undone here until it expires.')} />;
  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">{t('Undo puts the merged contacts back as they were. Entries leave this list after 30 days.')}</p>
      <ul className="rounded-card bg-card p-1.5">
        {merges.map(merge => {
          const undone = !!merge.undone_at;
          const names = merge.merged.map(entry => entry.display_name || t('No name')).join(', ');
          return (
            <li key={merge.id} className="flex items-center gap-3 px-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{merge.survivor_name || t('No name')}</p>
                <p className="truncate text-xs text-muted-foreground">{undone ? t('Undone') : t('Folded in {names}', { names })}</p>
                <p className="text-xs text-muted-foreground">{t('Merged {day}', { day: formatDay(merge.created_at) })}{!undone && t(' · Undo until {day}', { day: formatDay(merge.purge_after) })}</p>
              </div>
              <Button variant="outline" size="sm" disabled={undone || actions.undoMerge.isPending} onClick={() => actions.undoMerge.mutate(merge.id)}
                aria-label={merge.survivor_name ? t('Undo the merge into {name}', { name: merge.survivor_name }) : t('Undo the merge into this contact')}>{t('Undo')}</Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
