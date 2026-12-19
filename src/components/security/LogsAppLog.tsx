import { useEffect, useId, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { fetchAppLog, fetchLogsSummary, logsQueryKeys, prepareAppLogDownload, saveLogSettings, type AppLogLevel, type AppLogLine, type LogsSummaryResponse } from '@/lib/logs-api';
import { can } from '@/lib/permissions';
import { downloadTicket } from '@/lib/platform';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { LogTable } from '@/components/security/LogTable';
import { cn } from '@/lib/utils';

const LEVELS: [AppLogLine['level'], string][] = [['error', 'Errors'], ['warn', 'Warnings and errors'], ['info', 'Everything but debug'], ['debug', 'Everything']];
const LEVEL_TONE: Record<AppLogLine['level'], string> = { error: 'text-destructive', warn: 'text-warning', info: '', debug: 'text-muted-foreground' };
const NO_SETTINGS = 'Only an administrator who may change server settings changes this.';

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** What a line carries besides its message: ids, counts and codes. */
const fields = ({ time: _time, level: _level, area: _area, msg: _msg, ...rest }: AppLogLine) =>
  Object.entries(rest).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(' ');

/** Admin › Logs › App log: the level, and a day's lines newest first, filtered on the server. */
export function LogsAppLog() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const edits = can(user, 'server.settings');
  const summary = useQuery({ queryKey: logsQueryKeys.summary, queryFn: ({ signal }) => fetchLogsSummary(signal) });
  const settings = summary.data?.settings;
  const days = summary.data?.days ?? [];

  const level = useSessionMutation({
    mutationFn: (next: AppLogLevel) => saveLogSettings({ level: next }),
    onSuccess: saved => client.setQueryData<LogsSummaryResponse>(logsQueryKeys.summary, current => current && { ...current, settings: saved }),
    onError: (error: Error) => toast({ title: 'Could not change the level', description: error.message, variant: 'destructive' }),
  });

  const [chosenDay, setDay] = useState<string | null>(null);
  const day = chosenDay && days.some(entry => entry.day === chosenDay) ? chosenDay : days[0]?.day ?? null;
  const [least, setLeast] = useState<AppLogLine['level']>('warn');
  const [area, setArea] = useState('');
  const filter = { day: day ?? '', level: least, area };
  // Keyed by day and filter: an answer for a day or filter no longer chosen is never shown.
  const lines = useInfiniteQuery({
    queryKey: logsQueryKeys.app(filter),
    queryFn: ({ pageParam, signal }) => fetchAppLog(filter, pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: page => page.next ?? undefined,
    enabled: !!day,
  });
  const shown = lines.data?.pages.flatMap(page => page.lines) ?? [];
  // The areas met so far in this day, so one can be chosen and left again.
  const [areas, setAreas] = useState<{ day: string | null; names: string[] }>({ day: null, names: [] });
  const met = [...new Set(shown.map(line => line.area))].sort().join('\n');
  useEffect(() => {
    setAreas(current => {
      const names = [...new Set([...(current.day === day ? current.names : []), ...(met ? met.split('\n') : [])])].sort();
      return current.day === day && names.length === current.names.length ? current : { day, names };
    });
  }, [day, met]);

  const download = useSessionMutation({
    mutationFn: (which: string) => prepareAppLogDownload(which),
    onSuccess: downloadTicket,
    onError: (error: Error) => toast({ title: 'Could not download the log', description: error.message, variant: 'destructive' }),
  });

  return (
    <>
      <SettingsSection title="App log" description="What the UniHub server itself reports: starts, clean-ups, warnings and errors. Ids, counts and codes, never content. Kept for 14 days, never in a backup.">
        <SettingsRow label="Level" htmlFor={`${id}-level`} lock={edits ? undefined : NO_SETTINGS}
          description={settings?.level === 'debug' && settings.debug_until ? `Debug ends by itself on ${new Date(settings.debug_until).toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`
            : 'Debug adds every request and step for 24 hours, then goes back to Normal.'}>
          <Select value={settings?.level ?? ''} disabled={!edits || !settings || level.isPending} onValueChange={next => level.mutate(next as AppLogLevel)}>
            <SelectTrigger id={`${id}-level`} className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="normal">Normal</SelectItem><SelectItem value="debug">Debug</SelectItem></SelectContent>
          </Select>
        </SettingsRow>
        {summary.error && <SettingsBlock><ErrorState title="Could not load the app log" error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} /></SettingsBlock>}
      </SettingsSection>

      {summary.isSuccess && !days.length && <p className="px-3.5 text-sm text-muted-foreground">No log file has been written yet.</p>}
      {day && (
        <section aria-label="App log lines">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select value={day} onValueChange={next => { setDay(next); setArea(''); }}>
              <SelectTrigger aria-label="Day" className="w-full sm:w-72"><SelectValue /></SelectTrigger>
              <SelectContent>{days.map(entry => <SelectItem key={entry.day} value={entry.day}>{dayName(entry.day)} · {size(entry.bytes)}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" className="sm:ml-auto" onClick={() => download.mutate(day)} disabled={download.isPending}>
              {download.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Download aria-hidden="true" />}Download this day
            </Button>
          </div>
          <ChipGroup label="Level" className="mb-2">
            {LEVELS.map(([value, name]) => <Chip key={value} selected={least === value} onSelect={() => setLeast(value)}>{name}</Chip>)}
          </ChipGroup>
          {areas.day === day && areas.names.length > 1 && (
            <ChipGroup label="Area" className="mb-3">
              <Chip selected={!area} onSelect={() => setArea('')}>Every area</Chip>
              {areas.names.map(name => <Chip key={name} selected={area === name} onSelect={() => setArea(name)}>{name}</Chip>)}
            </ChipGroup>
          )}
          <div className="mt-3 rounded-card bg-card p-1.5">
            {lines.isLoading && <p className="px-3.5 py-3 text-sm text-muted-foreground">Reading the log…</p>}
            {lines.error && <div className="px-3.5 py-3"><ErrorState title="Could not read the log" error={lines.error} onRetry={() => void lines.refetch()} retrying={lines.isFetching} /></div>}
            {lines.isSuccess && !shown.length && <p className="px-3.5 py-3 text-sm text-muted-foreground">{least === 'debug' && !area ? 'This day has no lines.' : 'No lines of this day match. Choose a wider level.'}</p>}
            {!!shown.length && (
              <LogTable mono label={`App log of ${dayName(day)}`} columns={['Time (UTC)', 'Level', 'Area', 'Message']} rows={shown.map((line, index) => ({
                key: `${line.time}-${index}`,
                cells: [
                  line.time.slice(11, 19),
                  <span className={cn('uppercase', LEVEL_TONE[line.level])}>{line.level}</span>,
                  line.area,
                  <>{line.msg}{fields(line) && <span className="block text-muted-foreground">{fields(line)}</span>}</>,
                ],
              }))} />
            )}
            {lines.hasNextPage && (
              <div className="px-3.5 py-3">
                <Button variant="outline" onClick={() => void lines.fetchNextPage()} disabled={lines.isFetchingNextPage}>
                  {lines.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}Show older
                </Button>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
