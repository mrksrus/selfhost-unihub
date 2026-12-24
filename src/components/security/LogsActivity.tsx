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

const RETENTIONS: ActivityRetentionDays[] = [30, 90, 180, 365];
const NO_SETTINGS = 'Only an administrator who may change server settings changes this.';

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
      toast({ title: to === 'on' ? 'The Activity log is on' : 'The Activity log is off', description: to === 'on' ? 'Everyone is told at their next start.' : 'Older entries stay until they age out.' });
    },
    onError: (error: Error) => toast({ title: 'Could not change the Activity log', description: error.message, variant: 'destructive' }),
    onSettled: () => client.invalidateQueries({ queryKey: logsQueryKeys.summary, exact: true }),
  });
  const keep = useSessionMutation({
    mutationFn: (days: ActivityRetentionDays) => saveLogSettings({ activity_retention_days: days }),
    onSuccess: (settings, days) => {
      const before = client.getQueryData<LogsSummaryResponse>(logsQueryKeys.summary)?.settings.activity_retention_days;
      client.setQueryData<LogsSummaryResponse>(logsQueryKeys.summary, current => current && { ...current, settings });
      if (before !== undefined && days < before) toast({ title: 'Saved', description: `Entries older than ${days} days are deleted.` });
    },
    onError: (error: Error) => toast({ title: 'Could not save', description: error.message, variant: 'destructive' }),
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
      <SettingsSection title="Activity log">
        <SettingsRow label="Note what people change" htmlFor={`${id}-on`} lock={edits ? undefined : NO_SETTINGS}
          description="Created, moved, binned, deleted, sent, shared, settings: by whom, when and from where. Item numbers and folder names, never subjects, text or addresses. Everyone is told while it is on.">
          {summary.isLoading ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" />
            : <Switch id={`${id}-on`} checked={!!on} disabled={!edits || on === undefined || turn.isPending} onCheckedChange={next => setSwitching(next ? 'on' : 'off')} />}
        </SettingsRow>
        <SettingsRow label="Keep entries for" htmlFor={`${id}-keep`} lock={edits ? undefined : NO_SETTINGS} description="Older entries are deleted. Addresses and device details go earlier, as set under Security › Checks.">
          <Select value={summary.data ? String(summary.data.settings.activity_retention_days) : ''} disabled={!edits || !summary.data || keep.isPending}
            onValueChange={days => keep.mutate(Number(days) as ActivityRetentionDays)}>
            <SelectTrigger id={`${id}-keep`} className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent>{RETENTIONS.map(days => <SelectItem key={days} value={String(days)}>{days} days</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>
        {summary.error && <SettingsBlock><ErrorState title="Could not load the log settings" error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} /></SettingsBlock>}
      </SettingsSection>

      <section aria-label="Activity entries">
        <form className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap" onSubmit={event => { event.preventDefault(); setFilter(current => ({ ...current, item: item.trim() || undefined })); }}>
          {!!people.length && <FilterSelect label="Person" all="Everyone" value={filter.user} onChange={next => setFilter(current => ({ ...current, user: next }))} options={people} className="w-full sm:w-56" />}
          <FilterSelect label="Module" all="Every module" value={filter.module} onChange={next => setFilter(current => ({ ...current, module: next as ActivityModule | undefined }))} options={Object.entries(ACTIVITY_MODULES)} />
          <FilterSelect label="Source" all="Every source" value={filter.source} onChange={next => setFilter(current => ({ ...current, source: next as ActivitySource | undefined }))} options={Object.entries(ACTIVITY_SOURCES)} />
          <div className="flex gap-2">
            <Input aria-label="Item number" placeholder="Item number" value={item} onChange={event => setItem(event.target.value)} autoComplete="off" spellCheck={false} className="w-full sm:w-64" />
            <Button type="submit" variant="outline">Find</Button>
          </div>
        </form>
        <div className="rounded-card bg-card p-1.5">
          {entries.isLoading && <p className="px-3.5 py-3 text-sm text-muted-foreground">Loading the entries…</p>}
          {entries.error && <div className="px-3.5 py-3"><ErrorState title="Could not load the entries" error={entries.error} onRetry={() => void entries.refetch()} retrying={entries.isFetching} /></div>}
          {entries.isSuccess && !list.length && <p className="px-3.5 py-3 text-sm text-muted-foreground">{on === false && !Object.values(filter).some(Boolean) ? 'The Activity log is off, and no earlier entries are kept.' : 'No entries match.'}</p>}
          {!!list.length && (
            <LogTable label="Activity" columns={['When', 'What', 'Who', 'Source', 'Address']} rows={list.map(entry => ({
              key: entry.id,
              cells: [
                logTime(entry.created_at),
                <span className="font-medium">{activityWords(entry)}</span>,
                <>{activityActor(entry)}{entry.owner && entry.owner.id !== entry.actor?.id && <span className="text-muted-foreground">{entry.actor ? ' · data' : 'Data'} of {entry.owner.full_name || entry.owner.email || 'a deleted account'}</span>}</>,
                activitySource(entry),
                entry.ip_address ?? null,
              ],
            }))} />
          )}
          {entries.hasNextPage && (
            <div className="px-3.5 py-3">
              <Button variant="outline" onClick={() => void entries.fetchNextPage()} disabled={entries.isFetchingNextPage}>
                {entries.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}Show older
              </Button>
            </div>
          )}
        </div>
      </section>

      <PasswordConfirmDialog open={switching !== null} onClose={() => setSwitching(null)} pending={turn.isPending}
        title={switching === 'off' ? 'Turn the Activity log off?' : 'Turn the Activity log on?'} actionLabel={switching === 'off' ? 'Turn off' : 'Turn on'}
        description={switching === 'off' ? 'Nothing new is noted from now on. The entries made so far stay until they reach their age.'
          : 'From now on UniHub notes what people change, never content. Everyone gets a notice at their next start: “Your administrator keeps a record of your actions.” It also stands on the sign-up form and in everyone\'s Settings.'}
        onConfirm={password => { if (switching) turn.mutate({ to: switching, password }); }} />
    </>
  );
}
