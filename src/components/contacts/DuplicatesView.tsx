import { useMemo, useState, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { duplicatesQueryOptions, type Contact, type DuplicateConfidence, type DuplicateGroup, type DuplicateMember } from '@/lib/contacts-api';
import { reasonText } from '@/lib/contact-fields';
import type { ContactActions } from '@/hooks/use-contact-actions';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { ContactRow } from '@/components/contacts/ContactList';
import { lower, t, tc, tn } from '@/i18n';

const CONFIDENCE_TEXT: Record<DuplicateConfidence, string> = { high: t('High confidence'), medium: t('Medium confidence'), low: t('Low confidence') };
// The filter's chip, and its empty list.
const CONFIDENCE_FILTER: Record<DuplicateConfidence, [string, string]> = {
  high: [tc('confidence', 'High'), t('No high confidence groups')], medium: [tc('confidence', 'Medium'), t('No medium confidence groups')], low: [tc('confidence', 'Low'), t('No low confidence groups')],
};
type Filter = 'all' | DuplicateConfidence;

/** A member whose full record is not in the page's list yet (it was just created elsewhere). */
function MemberFallback({ member, onOpen }: { member: DuplicateMember; onOpen: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-row px-2 hover:bg-muted/50">
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground touch:h-10 touch:w-10">{member.display_name.charAt(0).toUpperCase() || '?'}</span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="block truncate text-sm font-medium">{member.display_name || t('No name')}</span>
        <span className="block truncate text-xs text-muted-foreground">{[member.organization, member.phones[0] || member.emails[0]].filter(Boolean).join(' · ')}</span>
      </button>
    </li>
  );
}

/**
 * The groups the server finds, with why, how sure it is and whether a merge
 * needs a choice. Merging is never automatic: a group is reviewed, or the
 * high-confidence groups without conflicts are merged together after a
 * confirmation. Everything can be undone for 30 days.
 */
export function DuplicatesView({ contacts, activeId, selectedIds, actions, onOpen, onToggleSelect, onToggleFavorite, onReview, onMergeAll }: {
  contacts: Contact[];
  activeId: string | null;
  selectedIds: Set<string>;
  actions: ContactActions;
  onOpen: (contact: Contact, event: MouseEvent) => void;
  onToggleSelect: (contact: Contact) => void;
  onToggleFavorite: (contact: Contact) => void;
  onReview: (group: DuplicateGroup) => void;
  onMergeAll: (groups: DuplicateGroup[]) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const query = useQuery(duplicatesQueryOptions('low'));
  const byId = useMemo(() => new Map(contacts.map(contact => [contact.id, contact])), [contacts]);
  const groups = query.data?.groups ?? [];
  const shown = filter === 'all' ? groups : groups.filter(group => group.confidence === filter);
  // The server marks what "Merge all" takes: high, not large, nothing to choose, nobody kept apart inside.
  const mergeable = groups.filter(group => group.auto_merge);
  const counts = { all: groups.length, high: 0, medium: 0, low: 0 };
  for (const group of groups) counts[group.confidence] += 1;

  if (query.isLoading) return <LoadingState label={t('Looking for duplicates…')} />;
  if (query.isLoadingError) return <ErrorState title={t('Could not check for duplicates')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  if (!groups.length) return <EmptyState icon={Copy} title={t('No duplicates found')} description={t('Contacts that share an email, a number or a name would be listed here.')} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ChipGroup label={t('Confidence')} className="sm:flex-1">
          {(['all', 'high', 'medium', 'low'] as Filter[]).map(value => (
            <Chip key={value} selected={filter === value} onSelect={() => setFilter(value)} count={counts[value]} countLabel={count => tn('{count} group', '{count} groups', count)}>
              {value === 'all' ? t('All') : CONFIDENCE_FILTER[value][0]}
            </Chip>
          ))}
        </ChipGroup>
        {mergeable.length > 0 && (
          <Button variant="outline" size="sm" className="self-start" onClick={() => onMergeAll(mergeable)} disabled={actions.mergeAll.isPending}>
            {t('Merge all high-confidence ({count})', { count: mergeable.length })}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {t('A merge keeps every number, email and other value of every contact, and can be undone for 30 days under Recently merged.')}
      </p>
      {shown.length === 0 && <EmptyState compact icon={Copy} title={filter === 'all' ? t('No duplicates found') : CONFIDENCE_FILTER[filter][1]} />}
      {shown.map(group => {
        const reasons = [...new Set(group.reasons.map(reasonText))];
        const needsChoice = group.conflicts.length > 0;
        return (
          <section key={group.id} aria-label={t('Group of {count}, {confidence}', { count: group.members.length, confidence: lower(CONFIDENCE_TEXT[group.confidence]) })} className="rounded-card bg-card p-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1 pt-2 text-xs">
              <span className={cn('font-medium', group.confidence === 'high' ? 'text-foreground' : 'text-muted-foreground')}>{CONFIDENCE_TEXT[group.confidence]}</span>
              {needsChoice && <span className="font-medium text-warning">{t('Needs your choice')}</span>}
              {group.large && <span className="font-medium text-warning">{t('Large group, check carefully')}</span>}
              <span className="text-muted-foreground">{reasons.join(' · ')}</span>
            </div>
            <ul>
              {group.members.map(member => {
                const contact = byId.get(member.id);
                return contact
                  ? <ContactRow key={member.id} contact={contact} active={member.id === activeId} selected={selectedIds.has(member.id)}
                      onOpen={event => onOpen(contact, event)} onToggleSelect={() => onToggleSelect(contact)} onToggleFavorite={() => onToggleFavorite(contact)} />
                  : <MemberFallback key={member.id} member={member} onOpen={() => { /* not in the list yet: review shows it */ onReview(group); }} />;
              })}
            </ul>
            <div className="flex flex-wrap gap-2 px-1 pb-1 pt-2 touch:gap-3">
              <Button variant="outline" size="sm" onClick={() => onReview(group)}>{t('Review and merge')}</Button>
              <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={actions.dismissDuplicates.isPending}
                onClick={() => actions.dismissDuplicates.mutate(group.members.map(member => member.id))}>{t('Not the same person')}</Button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
