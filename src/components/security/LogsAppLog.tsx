import { useId, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import {
  APP_LOG_PROVIDERS, APP_LOG_SECTIONS, fetchAppLog, fetchLogsSummary, logsQueryKeys, prepareAppLogDownload, saveLogSettings,
  type AppLogFilter, type AppLogLevel, type AppLogLine, type LogsSummaryResponse,
} from '@/lib/logs-api';
import { can } from '@/lib/permissions';
import { downloadTicket } from '@/lib/platform';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { LogTable } from '@/components/security/LogTable';
import { FilterSelect, usePersonOptions } from '@/components/security/SecurityEvents';
import { cn } from '@/lib/utils';
import { formatFixed } from '@/components/admin/person-words';
import { t, tc, tn } from '@/i18n';
import { formatDate } from '@/i18n/format';

// The level chips, each the set of levels it asks the server for.
const LEVELS = [['error', t('Errors')], ['error,warn', t('Errors and warnings')], ['error,warn,info', t('Everything but debug')], ['error,warn,info,debug', t('Everything')]] as const;
const LEVEL_TONE: Record<AppLogLine['level'], string> = { error: 'text-destructive', warn: 'text-warning', info: '', debug: 'text-muted-foreground' };
const SECTION_NAMES: Record<(typeof APP_LOG_SECTIONS)[number], string> = {
  mail: t('Mail'), calendar: t('Calendar'), tasks: t('Tasks'), contacts: t('Contacts'), chat: t('Chat'), calls: t('Calls'), recordings: t('Recordings'), files: t('Files'),
  auth: t('Sign-in'), admin: t('Administration'), backup: t('Backup'), system: t('System'),
};
const PROVIDER_NAMES: Record<(typeof APP_LOG_PROVIDERS)[number], string> = {
  // i18n-skip: protocol and product names
  imap: 'IMAP', smtp: 'SMTP', caldav: 'CalDAV', carddav: 'CardDAV', ics: 'ICS', google: 'Google', microsoft: 'Microsoft', ews: 'Exchange (EWS)', push: 'Push',
};
const NO_SETTINGS = t('Only an administrator who may change server settings changes this.');
// A longer search asks first.
const QUICK_DAYS = 7;
const MAX_TEXT = 100;

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${formatFixed(bytes / 1024 / 1024)} MB`;
const dayName = (day: string) => formatDate(new Date(`${day}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const lineTime = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' });
/** What a line carries besides its message: ids, counts, codes and a provider's own error text. */
const fields = ({ time: _time, level: _level, msg: _msg, section: _section, ...rest }: AppLogLine) =>
  Object.entries(rest).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(' ');

/**
 * Admin › Logs › App log: the level the server writes at, a day's file to
 * download, and the lines of a range of days, newest first. Every filter is
 * the server's: the page only sends what was chosen.
 */
export function LogsAppLog() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const edits = can(user, 'server.settings');
  const summary = useQuery({ queryKey: logsQueryKeys.summary, queryFn: ({ signal }) => fetchLogsSummary(signal) });
  const settings = summary.data?.settings;
  const days = summary.data?.days ?? [];
  const newest = days[0]?.day;

  const level = useSessionMutation({
    mutationFn: (next: AppLogLevel) => saveLogSettings({ level: next }),
    onSuccess: saved => client.setQueryData<LogsSummaryResponse>(logsQueryKeys.summary, current => current && { ...current, settings: saved }),
    onError: (error: Error) => toast({ title: t('Could not change the level'), description: error.message, variant: 'destructive' }),
  });

  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const downloadDay = chosenDay && days.some(entry => entry.day === chosenDay) ? chosenDay : newest;
  const download = useSessionMutation({
    mutationFn: (which: string) => prepareAppLogDownload(which),
    onSuccess: downloadTicket,
    onError: (error: Error) => toast({ title: t('Could not download the log'), description: error.message, variant: 'destructive' }),
  });

  // The search opens on the newest day, errors and warnings.
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [asking, setAsking] = useState<{ from: string; to: string } | null>(null);
  const kept = (day: string | undefined) => !!day && days.some(entry => entry.day === day);
  const from = kept(range?.from) ? range!.from : newest;
  const to = kept(range?.to) ? range!.to : newest;
  const [rest, setRest] = useState<Omit<AppLogFilter, 'from' | 'to'>>({ level: 'error,warn' });
  const [text, setText] = useState('');
  const choose = (next: { from: string; to: string }) => {
    // The earlier day leads, whichever field named it.
    const ordered = next.from <= next.to ? next : { from: next.to, to: next.from };
    if (daysBetween(ordered.from, ordered.to) > QUICK_DAYS) setAsking(ordered); else setRange(ordered);
  };

  const filter: AppLogFilter = { from: from ?? '', to: to ?? '', ...rest };
  // Keyed by the whole filter: an answer for a range or filter no longer chosen is never shown.
  const lines = useInfiniteQuery({
    queryKey: logsQueryKeys.app(filter),
    queryFn: ({ pageParam, signal }) => fetchAppLog(filter, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next ?? undefined,
    enabled: !!from && !!to,
  });
  const shown = lines.data?.pages.flatMap(page => page.lines) ?? [];
  const searched = lines.data?.pages.reduce((sum, page) => sum + page.scanned_bytes, 0) ?? 0;
  const people = usePersonOptions();
  const dayOptions = days.map(entry => [entry.day, dayName(entry.day)] as const);

  return (
    <>
      <SettingsSection title={t('App log')} description={t('What the UniHub server itself reports: starts, clean-ups, warnings and errors, with a mail or calendar server\'s own error text. Ids, counts and codes, never content. Kept for 14 days, never in a backup.')}>
        <SettingsRow label={t('Level')} htmlFor={`${id}-level`} lock={edits ? undefined : NO_SETTINGS}
          description={settings?.level === 'debug' && settings.debug_until ? t('Debug ends by itself on {when}.', { when: formatDate(new Date(settings.debug_until), { weekday: 'long', hour: '2-digit', minute: '2-digit' }) })
            : t('Debug adds every request and step for 24 hours, then goes back to Normal.')}>
          <Select value={settings?.level ?? ''} disabled={!edits || !settings || level.isPending} onValueChange={next => level.mutate(next as AppLogLevel)}>
            <SelectTrigger id={`${id}-level`} className="w-full sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="normal">{t('Normal')}</SelectItem><SelectItem value="debug">{t('Debug')}</SelectItem></SelectContent>
          </Select>
        </SettingsRow>
        {downloadDay && (
          <SettingsRow label={t('Download a day')} htmlFor={`${id}-day`} description={t('The day\'s whole file, as the server wrote it.')}>
            <Select value={downloadDay} onValueChange={setChosenDay}>
              <SelectTrigger id={`${id}-day`} className="w-full sm:w-64"><SelectValue /></SelectTrigger>
              <SelectContent>{days.map(entry => <SelectItem key={entry.day} value={entry.day}>{dayName(entry.day)} · {size(entry.bytes)}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" onClick={() => download.mutate(downloadDay)} disabled={download.isPending}>
              {download.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Download aria-hidden="true" />}{t('Download')}
            </Button>
          </SettingsRow>
        )}
        {summary.error && <SettingsBlock><ErrorState title={t('Could not load the app log')} error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} /></SettingsBlock>}
      </SettingsSection>

      {summary.isSuccess && !days.length && <p className="px-3.5 text-sm text-muted-foreground">{t('No log file has been written yet.')}</p>}
      {from && to && (
        <section aria-label={t('App log lines')}>
          <ChipGroup label={t('Level')} className="mb-3">
            {LEVELS.map(([value, name]) => <Chip key={value} selected={rest.level === value} onSelect={() => setRest(current => ({ ...current, level: value }))}>{name}</Chip>)}
          </ChipGroup>
          <form className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap" onSubmit={event => { event.preventDefault(); setRest(current => ({ ...current, q: text.trim() || undefined })); }}>
            <FilterSelectDay label={tc('day', 'From')} value={from} options={dayOptions} onChange={next => choose({ from: next, to })} />
            <FilterSelectDay label={tc('day', 'To')} value={to} options={dayOptions} onChange={next => choose({ from, to: next })} />
            <FilterSelect label={t('Section')} all={t('Every section')} value={rest.section} onChange={section => setRest(current => ({ ...current, section }))} options={Object.entries(SECTION_NAMES)} />
            <FilterSelect label={t('Provider')} all={t('Every provider')} value={rest.provider} onChange={provider => setRest(current => ({ ...current, provider }))} options={Object.entries(PROVIDER_NAMES)} />
            {!!people.length && <FilterSelect label={t('Person')} all={t('Everyone')} value={rest.user} onChange={next => setRest(current => ({ ...current, user: next }))} options={people} className="w-full sm:w-56" />}
            <div className="flex gap-2">
              <Input aria-label={t('Text in a line')} placeholder={t('Text in a line')} value={text} maxLength={MAX_TEXT} onChange={event => setText(event.target.value)} autoComplete="off" spellCheck={false} className="w-full sm:w-64" />
              <Button type="submit" variant="outline">{tc('action', 'Search')}</Button>
            </div>
          </form>
          <div className="rounded-card bg-card p-1.5">
            {lines.isLoading && <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('Searching the log…')}</p>}
            {lines.error && <div className="px-3.5 py-3"><ErrorState title={t('Could not read the log')} error={lines.error} onRetry={() => void lines.refetch()} retrying={lines.isFetching} /></div>}
            {lines.isSuccess && !shown.length && !lines.hasNextPage && <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('No lines match. Choose a wider level, more days or fewer filters.')}</p>}
            {!!shown.length && (
              <LogTable mono label={t('App log')} columns={[t('Time (UTC)'), t('Level'), t('Section'), t('Message')]} rows={shown.map((line, index) => ({
                key: `${line.time}-${index}`,
                cells: [
                  lineTime(line.time),
                  <span className={cn('uppercase', LEVEL_TONE[line.level])}>{line.level}</span>,
                  typeof line.section === 'string' ? line.section : line.area,
                  <>{line.msg}{fields(line) && <span className="block text-muted-foreground">{fields(line)}</span>}</>,
                ],
              }))} />
            )}
            {lines.isSuccess && (
              <div className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                {lines.hasNextPage && (
                  <Button variant="outline" onClick={() => void lines.fetchNextPage()} disabled={lines.isFetchingNextPage}>
                    {lines.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Load more')}
                  </Button>
                )}
                {/* A page can be short of its 200 lines: the server stops reading after 4 MB. */}
                <p role="status" className="text-sm text-muted-foreground">
                  {lines.hasNextPage ? tn('{count} line from {size} searched. Older lines are not searched yet.', '{count} lines from {size} searched. Older lines are not searched yet.', shown.length, { size: size(searched) })
                    : from === to ? tn('{count} line from {size} searched, all of {day}.', '{count} lines from {size} searched, all of {day}.', shown.length, { size: size(searched), day: dayName(from) })
                    : tn('{count} line from {size} searched, all of {from} to {to}.', '{count} lines from {size} searched, all of {from} to {to}.', shown.length, { size: size(searched), from: dayName(from), to: dayName(to) })}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      <AlertDialog open={asking !== null} onOpenChange={open => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Search {days} days?', { days: asking ? daysBetween(asking.from, asking.to) : '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('Searching more than 7 days can take a while.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (asking) setRange(asking); setAsking(null); }}>{tc('action', 'Search')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** One end of the range: a kept day. */
function FilterSelectDay({ label, value, options, onChange }: { label: string; value: string; options: (readonly [string, string])[]; onChange: (day: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full sm:w-52"><span className="text-muted-foreground">{label}</span><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([day, name]) => <SelectItem key={day} value={day}>{name}</SelectItem>)}</SelectContent>
    </Select>
  );
}
