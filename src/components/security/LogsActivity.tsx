import { useId, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import {
  ACTIVITY_MODULES, ACTIVITY_SOURCES, activityActor, activityQueryKeys, activitySource, activityWords, fetchAllActivity, nextActivityPage, type ActivityFilter, type ActivityModule, type ActivitySource,
} from '@/lib/activity-api';
import { adminPoliciesQueryKey, saveAdminPolicies } from '@/lib/admin-api';
import { fetchLogsSummary, logsQueryKeys, saveLogSettings, type ActivityRetentionDays, type LogsSummaryResponse } from '@/lib/logs-api';
import { can } from '@/lib/permissions';
import { policiesQueryKey } from '@/lib/policies-api';
import { securityQueryKeys, type StartSecurity } from '@/lib/security-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { LogTable, logTime } from '@/components/security/LogTable';
import { FilterSelect, usePersonOptions } from '@/components/security/SecurityEvents';
import { t, tn } from '@/i18n';

const RETENTIONS: ActivityRetentionDays[] = [30, 90, 180, 365];
// Whose data an entry concerns, after the person who acted or on its own.
const ownerWords = (afterActor: boolean, name: string | null | undefined) => afterActor
  ? name ? t('· data of {name}', { name }) : t('· data of a deleted account')
  : name ? t('Data of {name}', { name }) : t('Data of a deleted account');
const NO_SETTINGS = t('Only an administrator who may change server settings changes this.');

/** Admin › Logs › Activity: the switch, how long entries are kept, and every entry. */
export function LogsActivity() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const edits = can(user, 'server.settings');
  const summary = useQuery({ queryKey: logsQueryKeys.summary, queryFn: ({ signal }) => fetchLogsSummary(signal) });
  const on = summary.data?.activity;

  // The switch is a policy: it is saved with the password, and everyone is told through the rules notice.
  const [switching, setSwitching] = useState<'on' | 'off' | null>(null);
  const turn = useSessionMutation({
    mutationFn: ({ to, password }: { to: 'on' | 'off'; password: string }) => saveAdminPolicies({ 'logs.activity': to }, password),
    onSuccess: (_answer, { to }) => {
      client.setQueryData<LogsSummaryResponse>(logsQueryKeys.summary, current => current && { ...current, activity: to === 'on' });
      client.setQueryData<StartSecurity | null>(securityQueryKeys.start, current => current && { ...current, activity: to === 'on' });
      void client.invalidateQueries({ queryKey: adminPoliciesQueryKey });
      void client.invalidateQueries({ queryKey: policiesQueryKey });
      setSwitching(null);
      toast({ title: to === 'on' ? t('The Activity log is on') : t('The Activity log is off'), description: to === 'on' ? t('Everyone is told at their next start.') : t('Older entries stay until they age out.') });
    },
    onError: (error: Error) => toast({ title: t('Could not change the Activity log'), description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: logsQueryKeys.summary, exact: true }),
  });
  const keep = useSessionMutation({
    mutationFn: (days: ActivityRetentionDays) => saveLogSettings({ activity_retention_days: days }),
    onSuccess: (settings, days) => {
      const before = client.getQueryData<LogsSummaryResponse>(logsQueryKeys.summary)?.settings.activity_retention_days;
      client.setQueryData<LogsSummaryResponse>(logsQueryKeys.summary, current => current && { ...current, settings });
      if (before !== undefined && days < before) toast({ title: t('Saved'), description: tn('Entries older than {count} day are deleted.', 'Entries older than {count} days are deleted.', days) });
    },
    onError: (error: Error) => toast({ title: t('Could not save'), description: error.message, variant: 'destructive' }),
  });

  const [filter, setFilter] = useState<ActivityFilter>({});
  const [item, setItem] = useState('');
  const people = usePersonOptions();
  const entries = useInfiniteQuery({
    queryKey: activityQueryKeys.all(filter),
    queryFn: ({ pageParam, signal }) => fetchAllActivity(filter, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: nextActivityPage,
  });
  const list = entries.data?.pages.flatMap(page => page.entries) ?? [];

  return (
    <>
      <SettingsSection title={t('Activity log')}>
        <SettingsRow label={t('Note what people change')} htmlFor={`${id}-on`} lock={edits ? undefined : NO_SETTINGS}
          description={t('Created, moved, binned, deleted, sent, shared, settings: by whom, when and from where. Item numbers and folder names, never subjects, text or addresses. Everyone is told while it is on.')}>
          {summary.isLoading ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" />
            : <Switch id={`${id}-on`} checked={!!on} disabled={!edits || on === undefined || turn.isPending} onCheckedChange={next => setSwitching(next ? 'on' : 'off')} />}
        </SettingsRow>
        <SettingsRow label={t('Keep entries for')} htmlFor={`${id}-keep`} lock={edits ? undefined : NO_SETTINGS} description={t('Older entries are deleted. Addresses and device details go earlier, as set under Security › Checks.')}>
          <Select value={summary.data ? String(summary.data.settings.activity_retention_days) : ''} disabled={!edits || !summary.data || keep.isPending}
            onValueChange={days => keep.mutate(Number(days) as ActivityRetentionDays)}>
            <SelectTrigger id={`${id}-keep`} className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>{RETENTIONS.map(days => <SelectItem key={days} value={String(days)}>{tn('{count} day', '{count} days', days)}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>
        {summary.error && <SettingsBlock><ErrorState title={t('Could not load the log settings')} error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} /></SettingsBlock>}
      </SettingsSection>

      <section aria-label={t('Activity entries')}>
        <form className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap" onSubmit={event => { event.preventDefault(); setFilter(current => ({ ...current, item: item.trim() || undefined })); }}>
          {!!people.length && <FilterSelect label={t('Person')} all={t('Everyone')} value={filter.user} onChange={next => setFilter(current => ({ ...current, user: next }))} options={people} className="w-full sm:w-56" />}
          <FilterSelect label={t('Module')} all={t('Every module')} value={filter.module} onChange={next => setFilter(current => ({ ...current, module: next as ActivityModule | undefined }))} options={Object.entries(ACTIVITY_MODULES)} />
          <FilterSelect label={t('Source')} all={t('Every source')} value={filter.source} onChange={next => setFilter(current => ({ ...current, source: next as ActivitySource | undefined }))} options={Object.entries(ACTIVITY_SOURCES)} />
          <div className="flex gap-2">
            <Input aria-label={t('Item number')} placeholder={t('Item number')} value={item} onChange={event => setItem(event.target.value)} autoComplete="off" spellCheck={false} className="w-full sm:w-64" />
            <Button type="submit" variant="outline">{t('Find')}</Button>
          </div>
        </form>
        <div className="rounded-card bg-card p-1.5">
          {entries.isLoading && <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('Loading the entries…')}</p>}
          {entries.error && <div className="px-3.5 py-3"><ErrorState title={t('Could not load the entries')} error={entries.error} onRetry={() => void entries.refetch()} retrying={entries.isFetching} /></div>}
          {entries.isSuccess && !list.length && <p className="px-3.5 py-3 text-sm text-muted-foreground">{on === false && !Object.values(filter).some(Boolean) ? t('The Activity log is off, and no earlier entries are kept.') : t('No entries match.')}</p>}
          {!!list.length && (
            <LogTable label={t('Activity')} columns={[t('When'), t('What'), t('Who'), t('Source'), t('Address')]} rows={list.map(entry => ({
              key: entry.id,
              cells: [
                logTime(entry.created_at),
                <span className="font-medium">{activityWords(entry)}</span>,
                <>{activityActor(entry)}{entry.owner && entry.owner.id !== entry.actor?.id && <span className="text-muted-foreground">{entry.actor && ' '}{ownerWords(!!entry.actor, entry.owner.full_name || entry.owner.email)}</span>}</>,
                activitySource(entry),
                entry.ip_address ?? null,
              ],
            }))} />
          )}
          {entries.hasNextPage && (
            <div className="px-3.5 py-3">
              <Button variant="outline" onClick={() => void entries.fetchNextPage()} disabled={entries.isFetchingNextPage}>
                {entries.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Show older')}
              </Button>
            </div>
          )}
        </div>
      </section>

      <PasswordConfirmDialog open={switching !== null} onClose={() => setSwitching(null)} pending={turn.isPending}
        title={switching === 'off' ? t('Turn the Activity log off?') : t('Turn the Activity log on?')} actionLabel={switching === 'off' ? t('Turn off') : t('Turn on')}
        description={switching === 'off' ? t('Nothing new is noted from now on. The entries made so far stay until they reach their age.')
          : t('From now on UniHub notes what people change, never content. Everyone gets a notice at their next start: “Your administrator keeps a record of your actions.” It also stands on the sign-up form and in everyone\'s Settings.')}
        onConfirm={password => { if (switching) turn.mutate({ to: switching, password }); }} />
    </>
  );
}
