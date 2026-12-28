import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { usePeople } from '@/hooks/use-organisation';
import { auditActionLabel, auditLogQueryKey, fetchAuditLog, type AuditEntry, type AuditFilter, type AuditKind } from '@/lib/admin-api';
import { connectionRef } from '@/lib/ai-access-api';
import { describeUserAgent } from '@/lib/platform';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { personName } from '@/components/admin/person-words';
import { LogTable, logTime } from '@/components/security/LogTable';
import { t } from '@/i18n';
import { policyWords } from '@/components/organisation/PolicyEditor';

const KINDS: [AuditKind, string][] = [['signins', t('Sign-ins')], ['failed', t('Failed')], ['account', t('Account changes')], ['administration', t('Administration')]];
const SOURCES = { web: t('Browser'), android: t('Android app'), ios: t('iPhone app'), ai: t('AI assistant') } as const;
const ALL = 'all';

const person = (who: NonNullable<AuditEntry['actor']>) => who.email ?? t('Deleted account');
// An action on one's own account names the person once; a failed sign-in for an unknown address has nobody.
function who(entry: AuditEntry) {
  if (entry.target && entry.target.id === entry.actor?.id) return person(entry.target);
  return [entry.target && person(entry.target), entry.actor && t('by {name}', { name: person(entry.actor) })].filter(Boolean).join(' · ') || (entry.details?.unknown ? t('An address without an account') : t('Nobody signed in'));
}

// An AI client's request is named by its connection, as the connection lists name it; its user agent is the client's own word.
function origin(entry: AuditEntry) {
  if (entry.source === 'ai') return typeof entry.details?.connection === 'string' ? t('AI assistant (connection {ref})', { ref: connectionRef(entry.details.connection) }) : SOURCES.ai;
  return entry.userAgent ? describeUserAgent(entry.userAgent) : entry.source ? SOURCES[entry.source as keyof typeof SOURCES] ?? entry.source : null;
}

/** A filter as a select with "all" first. */
export function FilterSelect({ label, value, onChange, all, options, className = 'w-full sm:w-48' }: {
  label: string; value: string | undefined; onChange: (next: string | undefined) => void; all: string; options: (readonly [string, string])[]; className?: string;
}) {
  return (
    <Select value={value ?? ALL} onValueChange={next => onChange(next === ALL ? undefined : next)}>
      <SelectTrigger aria-label={label} className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{all}</SelectItem>
        {options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Everyone a list can be filtered by; empty for someone who may not list people. */
export function usePersonOptions() {
  return (usePeople().data ?? []).map(entry => [entry.id, personName(entry)] as const);
}

/** Admin › Security › Events: sign-ins and account and server changes of the last year, newest first. */
export function SecurityEvents() {
  const [filter, setFilter] = useState<AuditFilter>({});
  const people = usePersonOptions();
  const query = useInfiniteQuery({
    queryKey: [...auditLogQueryKey, filter],
    queryFn: ({ pageParam, signal }) => fetchAuditLog(pageParam, signal, filter),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.cursor,
  });
  const entries = query.data?.pages.flatMap(page => page.entries) ?? [];

  return (
    <section aria-label={t('Security events')}>
      <p className="mb-3 max-w-prose px-3.5 text-sm text-muted-foreground">{t('Sign-ins, refused requests and changes to accounts and server settings. Entries are kept for a year.')}</p>
      <ChipGroup label={t('Kind')} className="mb-3">
        <Chip selected={!filter.kind} onSelect={() => setFilter(({ kind: _kind, ...rest }) => rest)}>{t('All')}</Chip>
        {KINDS.map(([kind, name]) => <Chip key={kind} selected={filter.kind === kind} onSelect={() => setFilter(current => ({ ...current, kind }))}>{name}</Chip>)}
      </ChipGroup>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        {!!people.length && <FilterSelect label={t('Person')} all={t('Everyone')} value={filter.user} onChange={user => setFilter(current => ({ ...current, user }))} options={people} className="w-full sm:w-56" />}
        <FilterSelect label={t('Source')} all={t('Every source')} value={filter.source} onChange={source => setFilter(current => ({ ...current, source }))} options={Object.entries(SOURCES)} />
      </div>
      <div className="rounded-card bg-card p-1.5">
        {query.isLoading && <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('Loading the events…')}</p>}
        {query.error && <div className="px-3.5 py-3"><ErrorState title={t('Could not load the events')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></div>}
        {query.isSuccess && !entries.length && <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('No events match.')}</p>}
        {!!entries.length && (
          <LogTable label={t('Security events')} columns={[t('When'), t('What'), t('Who'), t('Device'), t('Address')]} rows={entries.map(entry => ({
            key: entry.id,
            cells: [
              logTime(entry.createdAt),
              <span className="font-medium">{auditActionLabel(entry, policyWords)}{entry.details?.new_device === true && <Badge variant="secondary" className="ml-2">{t('New device')}</Badge>}</span>,
              who(entry),
              origin(entry),
              entry.ipAddress && <>{entry.ipAddress}{entry.label && ` (${entry.label.name})`}{entry.details?.new_network === true && <Badge variant="secondary" className="ml-2">{t('New network')}</Badge>}</>,
            ],
          }))} />
        )}
        {query.hasNextPage && (
          <div className="px-3.5 py-3">
            <Button variant="outline" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
              {query.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Show older')}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
