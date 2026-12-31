import { useMyGroups } from '@/hooks/use-organisation';
import { GroupRow } from '@/components/organisation/GroupRow';
import { SettingsBlock, SettingsSection } from '@/components/settings/SettingsLayout';
import { ErrorState } from '@/components/ui/page-states';
import { t, tn } from '@/i18n';

/**
 * "Your groups": the groups the signed-in person is in, with their role in
 * each. A group's rules apply to its members; a manager opens it to add and
 * remove members. Shown under Settings › Profile and as its own page.
 */
export function MyGroups() {
  const query = useMyGroups();
  return (
    <SettingsSection title={t('Your groups')} description={t('An administrator puts people in groups; a group\'s rules apply to its members. You can add and remove members of a group you manage.')}>
      {query.isLoading ? <SettingsBlock><p role="status" className="text-sm text-muted-foreground">{t('Loading your groups…')}</p></SettingsBlock>
        : query.isLoadingError ? <SettingsBlock><ErrorState title={t('Could not load your groups')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SettingsBlock>
        : !query.data?.length ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('You are in no group. The rules for everyone apply to you.')}</p></SettingsBlock>
        : (
          <ul aria-label={t('Your groups')}>
            {query.data.map(group => (
              <GroupRow key={group.id} to={`/groups/${encodeURIComponent(group.id)}`} name={group.name} description={group.description}
                meta={group.role === 'manager' ? tn('You manage it, {count} member', 'You manage it, {count} members', group.member_count) : t('Member')} />
            ))}
          </ul>
        )}
    </SettingsSection>
  );
}
