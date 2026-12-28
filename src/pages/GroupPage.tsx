import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useAdminCalendars } from '@/hooks/use-calendar-shares';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { useModules } from '@/hooks/use-modules';
import { invalidateOrganisation, useGroup } from '@/hooks/use-organisation';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { deleteGroup } from '@/lib/admin-api';
import { calendarApi, calendarQueryKeys } from '@/lib/calendar-api';
import { hasCode } from '@/lib/api-error';
import { updateGroup } from '@/lib/groups-api';
import { can } from '@/lib/permissions';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { calendarMeta, useSharedCalendarActions } from '@/components/calendar/SharedCalendarActions';
import { NewGroupDialog } from '@/components/chat/NewGroupDialog';
import { GroupDialog } from '@/components/organisation/GroupDialog';
import { GroupMembers } from '@/components/organisation/GroupMembers';
import { groupMeta } from '@/components/organisation/GroupRow';
import { PolicyEditor } from '@/components/organisation/PolicyEditor';
import { RulesList } from '@/components/policies/PolicyNoticeDialog';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { Button } from '@/components/ui/button';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { t, tn } from '@/i18n';
import { rich } from '@/i18n/rich';

// One group, on two routes. Server › Groups › a group (`admin`): members,
// who manages, the group's rules, and deleting it. Your groups › a group:
// what its manager may do, which is adding and removing members and renaming
// it; a member who manages nothing sees its managers. The server decides
// which of these the person gets (`can_manage`, 404 for a group out of sight).
// Whoever manages the group also makes and manages its calendars.

const profileLink = (text: string) => <Link to="/settings?section=account" className="underline underline-offset-2 hover:text-foreground">{text}</Link>;

const GroupPage = ({ admin = false }: { admin?: boolean }) => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const query = useGroup(id);
  const list = admin ? '/admin/groups' : '/groups';
  const editRules = admin && can(user, 'server.settings');
  const view = editRules && params.get('view') === 'rules' ? 'rules' : 'members';
  const group = query.data?.group;
  // The group's calendars: an administrator has them from Server › Calendars, a manager from their own calendar list.
  const calendarsOn = useModules().isEnabled('calendar') && !!query.data?.can_manage;
  const everyCalendar = useAdminCalendars().data;
  const myCalendars = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal), enabled: calendarsOn && !can(user, 'calendars.manage') }).data;
  const calendars = (can(user, 'calendars.manage') ? everyCalendar?.filter(calendar => !calendar.deleted_at) : myCalendars?.filter(calendar => calendar.owner_kind === 'group'))
    ?.filter(calendar => calendar.group?.id === id) ?? [];
  const calendarActions = useSharedCalendarActions();
  // Null while Chat is off for the person: then the group's page offers no chat.
  const chat = useChatEngine();
  const [newChat, setNewChat] = useState(false);

  const rename = useSessionMutation({
    mutationFn: (input: { name: string; description: string | null }) => updateGroup(id, input),
    onSuccess: () => { void invalidateOrganisation(client); setRenaming(false); toast({ title: t('Group saved') }); },
    onError: (error: Error) => toast({ title: t('Could not save the group'), description: error.message, variant: 'destructive' }),
  });
  const remove = useSecretMutation({
    mutationFn: ({ groupId, password }: { groupId: string; password: string }) => deleteGroup(groupId, password),
    onSuccess: () => { void invalidateOrganisation(client); toast({ title: t('Group deleted'), description: t('Nobody\'s data was deleted.') }); navigate(list, { replace: true }); },
    onError: (error: Error) => toast({ title: t('Could not delete the group'), description: error.message, variant: 'destructive' }),
  });

  const gone = hasCode(query.error, 'GROUP_NOT_FOUND');
  const body = query.isLoading ? <LoadingState label={t('Loading the group…')} />
    : gone ? <ErrorState title={t('No such group')} error={admin ? t('It may have been deleted.') : t('It was deleted, or you are no longer in it.')} />
    : query.error || !query.data || !group ? <ErrorState title={t('Could not load the group')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
    : (
      <>
        <div className="mb-8 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{group.name}</h2>
            {group.description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{group.description}</p>}
            <p className="mt-1 text-sm text-muted-foreground">{groupMeta(group)}</p>
          </div>
          {query.data.can_manage && <Button variant="outline" onClick={() => setRenaming(true)}>{t('Rename')}</Button>}
        </div>
        {view === 'rules' ? <PolicyEditor key={id} scope={{ groupId: id }} groupName={group.name} /> : (
          <>
            <GroupMembers groupId={id} data={query.data} personHref={admin && can(user, 'users.read') ? userId => `/admin/users/${encodeURIComponent(userId)}` : undefined} />
            {calendarsOn && (
              <SettingsSection title={t('Calendars and task lists')} description={t('Every member sees a calendar of the group and adds subtasks to its events and tasks; a task list of the group is one every member edits in ToDo. The group\'s managers schedule in them, share them further and delete them.')}
                action={<Button variant="outline" onClick={() => calendarActions.open({ action: 'new', groupId: id })}><Plus aria-hidden="true" />{t('New calendar or list')}</Button>}>
                {calendars.length === 0 ? <p className="px-3.5 py-3 text-sm text-muted-foreground">{t('This group has no calendar or task list yet.')}</p>
                  : <ul aria-label={t('Calendars and task lists of the group')} className="px-3.5">{calendars.map(calendar => calendarActions.row(calendar, 'share_count' in calendar ? calendarMeta(calendar) : calendar.archived && t('Archived'), { manage: true }))}</ul>}
              </SettingsSection>
            )}
            {chat && query.data.can_manage && (
              <SettingsSection title={t('Chat')} description={t('A group chat that follows this group has exactly its members: whoever is added to the group joins the chat, whoever is removed leaves it.')}
                action={<Button variant="outline" onClick={() => setNewChat(true)}><Plus aria-hidden="true" />{t('New group chat')}</Button>}>{null}</SettingsSection>
            )}
            {!editRules && (
              <SettingsSection title={t('Rules')}>
                <SettingsBlock>
                  <p className="max-w-prose text-sm text-muted-foreground">
                    {group.has_policies ? rich('This group has rules of its own. They apply to every member, on top of the rules for everyone. An administrator sets them. The rules that apply to you are under <a>Settings › Profile</a>.', { a: profileLink }) : rich('This group has no rules of its own: the rules for everyone apply. An administrator sets them. The rules that apply to you are under <a>Settings › Profile</a>.', { a: profileLink })}
                  </p>
                  {!!query.data.rules?.length && <RulesList rules={query.data.rules} className="mt-3 max-w-prose text-sm" />}
                </SettingsBlock>
              </SettingsSection>
            )}
            {admin && can(user, 'groups.manage') && (
              <SettingsSection title={t('Delete group')}>
                <SettingsRow label={t('Delete this group')} tone="destructive" description={t('Its members lose its calendars and lists, whatever is shared with it, and its rules, so theirs may get looser. Nobody\'s account or data is deleted.')}>
                  <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDeleting(true)}>{t('Delete group')}</Button>
                </SettingsRow>
              </SettingsSection>
            )}
          </>
        )}
      </>
    );

  return (
    <SettingsShell active={admin ? 'admin-groups' : 'groups'} title={`${admin ? t('Groups') : t('Your groups')}${group ? ` · ${group.name}` : ''}`}
      back={<Button variant="ghost" size="icon" aria-label={admin ? t('Back to groups') : t('Back to your groups')} asChild><Link to={list}><ChevronLeft aria-hidden="true" /></Link></Button>}
      header={editRules && group && (
        <div className="px-4 pb-3 md:px-6">
          <ChipGroup label={t('View')}>
            <Chip selected={view === 'members'} onSelect={() => setParams({}, { replace: true })} count={group.member_count} countLabel={count => tn('{count} member', '{count} members', count)}>{t('Members')}</Chip>
            <Chip selected={view === 'rules'} onSelect={() => setParams({ view: 'rules' }, { replace: true })}>{t('Rules')}</Chip>
          </ChipGroup>
        </div>
      )}>
      <PageBody width="reading">{body}</PageBody>
      {calendarActions.dialogs}
      {newChat && chat && group && <NewGroupDialog engine={chat} follow={{ id, name: group.name }} onClose={() => setNewChat(false)} />}
      <GroupDialog open={renaming} group={group} pending={rename.isPending} onClose={() => setRenaming(false)} onSubmit={input => rename.mutate(input)} />
      <PasswordConfirmDialog open={deleting} onClose={() => setDeleting(false)} title={group ? t('Delete {name}?', { name: group.name }) : t('Delete this group?')}
        description={t('The group, its memberships and its rules are deleted. Its members keep their accounts and data; only the rules for everyone and of their other groups still apply to them, which may be looser.')}
        actionLabel={t('Delete group')} destructive pending={remove.isPending} onConfirm={password => remove.mutate({ groupId: id, password })}>
        <p className="text-sm text-muted-foreground">{t('Its members lose the group\'s calendars and lists, and every calendar and address book shared with it. The group\'s own stay, with everything in them, as organisation calendars under Admin › Calendars, where you can share them again.')}</p>
      </PasswordConfirmDialog>
    </SettingsShell>
  );
};

export default GroupPage;
