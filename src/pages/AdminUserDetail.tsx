import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionScope } from '@/lib/session-scope';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { TAB } from '@/components/settings/PageTabs';
import { ChevronLeft, Loader2, MoreHorizontal, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { hasCode } from '@/lib/api-error';
import {
  AdminHostTrustError, addAdminCalendarAccount, addAdminMailAccount, adminUserQueryKeys, clearAdminUserModule, deleteAdminUserBinItem, emptyAdminUserBin,
  fetchAdminUserAccounts, fetchAdminUserBin, removeAdminCalendarAccount, removeAdminMailAccount, updateAdminCalendarAccount, updateAdminMailAccount,
  type AdminCalendarAccount, type AdminClearModule, type AdminMailAccount,
} from '@/lib/admin-api';
import { BIN_MODULES, groupBinItems, type BinItem, type BinModule } from '@/lib/bin-api';
import type { MailHostTrustResult } from '@/components/mail/mail-page-model';
import { HostTrustDetails } from '@/components/mail/MailAccountDialog';
import { deleteAdminUserExport, fetchAdminUserExports } from '@/lib/export-api';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { personAbilities, usePersonActions } from '@/components/admin/PersonActions';
import { PolicyNote } from '@/components/ui/policy-note';
import { PersonAccount, PersonAiConnections, PersonDevices, PersonDirectory, PersonGroups, PersonOverview, PersonProfile } from '@/components/admin/PersonOrganisation';
import { cn } from '@/lib/utils';
import { formatDayTime, formatFixed } from '@/components/admin/person-words';
import { usePeople } from '@/hooks/use-organisation';
import { can } from '@/lib/permissions';
import { AdminCalendarAccountDialog, AdminMailAccountDialog } from '@/components/admin/AdminAccountDialogs';
import { t, tc, tn } from '@/i18n';

// The person's own list labels sections from the server's capabilities; here the ids and status words are shown as written, in sentence case.
const sentenceCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// Server › People › a person: who they are here (role, groups, devices, the
// account itself; 0.30), then their mail and calendar accounts, exports, bin
// and data (F13, accounts.admin_manage). A rule that forbids the person an
// action never makes it impossible: the administrator does it here, with
// their own password, and the activity log records it. The routes call the
// same services as the person's own, and check the person's modules.
//
// Every action is bound to the person it was opened for: the confirmation
// holds their id, the request takes it from its variables, and a change of
// the route closes every dialog. A dialog has a generation, counted up each
// time one opens: an answer closes only the dialog it was submitted from,
// never one opened since for someone else. The administrator's password is
// a request variable only for as long as the request runs
// (useSecretMutation).

const formatWhen = formatDayTime;
const formatBytes = (bytes: number) => bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${formatFixed(bytes / 1024 ** 2)} MB`;
const CLEAR_TARGETS: { module: AdminClearModule; label: string; question: (name: string) => string; consequence: string }[] = [
  { module: 'contacts', label: t('Contacts'), question: name => t('Delete all contacts of {name}?', { name }), consequence: t('Every contact in their list is deleted. Contacts in their bin stay until the bin is emptied, here under Bin.') },
  { module: 'calendar', label: t('Calendar and ToDo'), question: name => t('Delete all calendar and todo of {name}?', { name }), consequence: t('Every event and task of this person is deleted, with their calendars and calendar accounts. Events and tasks in their bin stay until the bin is emptied, here under Bin.') },
  { module: 'mail-accounts', label: t('Mail accounts'), question: name => t('Delete all mail accounts of {name}?', { name }), consequence: t('Every mail account of this person and its mail in UniHub is deleted. Mail at the providers is not touched.') },
  { module: 'recordings', label: t('Recordings'), question: name => t('Delete all recordings of {name}?', { name }), consequence: t('Every recording in their library is deleted. Recordings in their bin stay until the bin is emptied, here under Bin.') },
];

type Confirm = { userId: string; generation: number; title: string; description: string; action: string; destructive?: boolean; run: (password: string, generation: number) => void };
type For<T> = T & { userId: string; password: string; generation: number };
type AccountDialog<A> = { open: boolean; account: A | null; generation: number };
const CLOSED = { open: false, account: null, generation: 0 };
/** A mail server the administrator may trust: the fields of the refused request, to send again with the fingerprints. */
type HostTrustAsk = { userId: string; generation: number; account: AdminMailAccount | null; fields: Parameters<typeof updateAdminMailAccount>[2]; trust: MailHostTrustResult };
const openTab = (strip: HTMLElement | null) => strip?.querySelector<HTMLElement>('[aria-current="page"]');
const UNTITLED: Record<BinItem['item_type'], string> = { contact: t('Untitled contact'), event: t('Untitled event'), task: t('Untitled task'), recording: t('Untitled recording'), calendar: t('Untitled calendar') };
// The bin of one module, asked about by name.
const EMPTY_BIN: Record<string, (name: string) => string> = {
  contacts: name => t('Empty the contacts bin of {name}?', { name }), calendar: name => t('Empty the calendar and todo bin of {name}?', { name }), recordings: name => t('Empty the recordings bin of {name}?', { name }),
};
// An export's state, in the words the server's codes read as.
const EXPORT_STATUS: Record<string, string> = { queued: t('Queued'), running: t('Running'), cancelling: t('Cancelling'), ready: t('Ready'), failed: t('Failed'), cancelled: t('Cancelled') };

function mailMeta(account: AdminMailAccount) {
  return [account.sync_mode === 'download' ? (account.delete_emails_on_server ? t('Download, deletes at the provider') : t('Download')) : t('Sync'),
    account.disconnected_at ? t('disconnected, mail kept') : !account.is_active ? t('paused') : account.sync_status ?? null,
    account.last_synced_at ? t('synced {when}', { when: formatWhen(account.last_synced_at) }) : null].filter(Boolean).join(' · ');
}
// `google`: the calendar of a mailbox signed in at Google, which is a CalDAV account at Google's address.
function calendarMeta(account: AdminCalendarAccount, google: boolean) {
  // i18n-skip: product names
  const kind = google ? 'Google' : account.provider === 'caldav' ? 'CalDAV' : account.provider === 'graph' ? 'Microsoft 365' : account.provider === 'ews' ? 'Exchange' : null;
  return [kind ?? (account.provider === 'ics' ? t('Subscription') : t('Local calendars')), account.account_email,
    !account.is_active ? t('paused') : account.sync_status ?? null, account.mail_account_id ? t('from a mail account') : null].filter(Boolean).join(' · ');
}

const AdminUserDetail = () => {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const client = useQueryClient();
  const scope = useSessionScope();
  // The sections follow the permissions the server gave: reading people shows the page, managing them its changes.
  const admin = can(user, 'users.read');
  const manage = can(user, 'users.manage');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [mailDialog, setMailDialog] = useState<AccountDialog<AdminMailAccount>>(CLOSED);
  const [calendarDialog, setCalendarDialog] = useState<AccountDialog<AdminCalendarAccount>>(CLOSED);
  const [hostTrust, setHostTrust] = useState<HostTrustAsk | null>(null);
  const generations = useRef(0);
  const openConfirm = (spec: Omit<Confirm, 'generation'>) => setConfirm({ ...spec, generation: ++generations.current });
  const openMailDialog = (account: AdminMailAccount | null) => setMailDialog({ open: true, account, generation: ++generations.current });
  const openCalendarDialog = (account: AdminCalendarAccount | null) => setCalendarDialog({ open: true, account, generation: ++generations.current });
  const closeConfirm = (generation: number) => setConfirm(current => (current?.generation === generation ? null : current));
  const closeMailDialog = (generation: number) => setMailDialog(current => (current.generation === generation ? CLOSED : current));
  const closeCalendarDialog = (generation: number) => setCalendarDialog(current => (current.generation === generation ? CLOSED : current));

  const usersQuery = usePeople();
  const person = usersQuery.data?.find(entry => entry.id === id) ?? null;
  const dataLock = person ? personAbilities(user, person).dataLock : undefined;
  const actions = usePersonActions({ people: usersQuery.data, onDeleted: () => navigate('/admin/users', { replace: true }) });
  const accountsQuery = useQuery({ queryKey: adminUserQueryKeys.accounts(id), queryFn: ({ signal }) => fetchAdminUserAccounts(id, signal), enabled: manage && !!id });
  const exportsQuery = useQuery({ queryKey: adminUserQueryKeys.exports(id), queryFn: ({ signal }) => fetchAdminUserExports(id, signal), enabled: manage && !!id });
  // The bin a page at a time, as the person's own (whole groups, newest first); "Show older items" appends the next page.
  const binQuery = useInfiniteQuery({
    queryKey: adminUserQueryKeys.bin(id), queryFn: ({ pageParam, signal }) => fetchAdminUserBin(id, pageParam, signal),
    initialPageParam: null as string | null, getNextPageParam: page => page.next_cursor, enabled: manage && !!id,
  });
  // A cursor the server no longer accepts (400 BIN_INVALID): the bin is read again from the newest items, with the server's word.
  const invalidCursor = hasCode(binQuery.error, 'BIN_INVALID') ? binQuery.error : null;
  useEffect(() => {
    if (!invalidCursor) return;
    toast({ title: t('Could not load older items'), description: invalidCursor.message, variant: 'destructive' });
    void client.resetQueries({ queryKey: adminUserQueryKeys.bin(id), exact: true });
  }, [invalidCursor, client, id, toast]);
  const refreshAccounts = (userId: string) => { void client.invalidateQueries({ queryKey: adminUserQueryKeys.accounts(userId) }); };
  const refreshExports = (userId: string) => { void client.invalidateQueries({ queryKey: adminUserQueryKeys.exports(userId) }); };
  const refreshBin = (userId: string) => { void client.invalidateQueries({ queryKey: adminUserQueryKeys.bin(userId) }); };
  // What was confirmed often removes the row whose button opened the dialog: focus then goes to the open tab's link instead of nowhere.
  const acted = useRef(false);
  const done = (title: string, generation: number, refresh: () => void) => { acted.current = true; refresh(); closeConfirm(generation); toast({ title }); };
  // The server knows no such person (400 INVALID_USER_ID, 404 USER_NOT_FOUND): deleted meanwhile, or a stale link. Back to the list.
  const personGone = (error: unknown) => hasCode(error, 'USER_NOT_FOUND') || hasCode(error, 'INVALID_USER_ID');
  const GONE = { title: t('This person no longer exists'), description: t('The account was deleted or never existed.') };
  const failed = (title: string) => (error: Error) => {
    if (personGone(error)) { toast(GONE); navigate('/admin/users', { replace: true }); return; }
    toast({ title, description: error.message, variant: 'destructive' });
  };
  const goneError = [accountsQuery.error, exportsQuery.error, binQuery.error].find(personGone);
  useEffect(() => {
    if (!goneError) return;
    toast({ title: t('This person no longer exists'), description: t('The account was deleted or never existed.') });
    navigate('/admin/users', { replace: true });
  }, [goneError, toast, navigate]);
  // Another person's page: nothing opened for the previous one may stay.
  useEffect(() => { setConfirm(null); setMailDialog(CLOSED); setCalendarDialog(CLOSED); setHostTrust(null); }, [id]);

  const saveMail = useSecretMutation({
    mutationFn: ({ userId, account, fields, password }: For<{ account: AdminMailAccount | null; fields: Parameters<typeof updateAdminMailAccount>[2] }>) =>
      account ? updateAdminMailAccount(userId, account.id, fields, password) : addAdminMailAccount(userId, fields as Parameters<typeof addAdminMailAccount>[1], password),
    onSuccess: (_result, { userId, account, generation }) => { refreshAccounts(userId); closeMailDialog(generation); closeHostTrust(generation); toast({ title: account ? t('Mail account changed') : t('Mail account added') }); },
    onError: (error: Error, { userId, account, fields, generation }) => {
      // The mail server could not be verified: the administrator reviews its certificates and may trust them, with their password again.
      if (error instanceof AdminHostTrustError && userId === id) { setHostTrust({ userId, generation, account, fields, trust: error.trust }); return; }
      failed(t('Could not save the mail account'))(error);
    },
  });
  const closeHostTrust = (generation: number) => setHostTrust(current => (current?.generation === generation ? null : current));
  const trustAndSave = (ask: HostTrustAsk, password: string) => saveMail.mutate({
    userId: ask.userId, generation: ask.generation, account: ask.account, password,
    fields: { ...ask.fields, accept_host_trust: true, trusted_imap_fingerprint256: ask.trust.certificates.imap?.fingerprint256 ?? undefined, trusted_smtp_fingerprint256: ask.trust.certificates.smtp?.fingerprint256 ?? undefined },
  });
  const saveCalendar = useSecretMutation({
    mutationFn: ({ userId, account, fields, password }: For<{ account: AdminCalendarAccount | null; fields: Parameters<typeof updateAdminCalendarAccount>[2] }>) =>
      account ? updateAdminCalendarAccount(userId, account.id, fields, password) : addAdminCalendarAccount(userId, fields as Parameters<typeof addAdminCalendarAccount>[1], password),
    onSuccess: (_result, { userId, account, generation }) => { refreshAccounts(userId); closeCalendarDialog(generation); toast({ title: account ? t('Calendar account changed') : t('Calendar account added') }); },
    onError: failed(t('Could not save the calendar account')),
  });
  const removeMail = useSecretMutation({
    mutationFn: ({ userId, accountId, password, purge }: For<{ accountId: string; purge: boolean }>) => removeAdminMailAccount(userId, accountId, password, purge),
    onSuccess: (_result, { userId, purge, generation }) => done(purge ? t('Mail account removed with its mail') : t('Mail account disconnected'), generation, () => refreshAccounts(userId)),
    onError: failed(t('Could not remove the mail account')),
  });
  const removeCalendar = useSecretMutation({
    mutationFn: ({ userId, accountId, password }: For<{ accountId: string }>) => removeAdminCalendarAccount(userId, accountId, password),
    onSuccess: (_result, { userId, generation }) => done(t('Calendar account removed'), generation, () => refreshAccounts(userId)),
    onError: failed(t('Could not remove the calendar account')),
  });
  const removeExport = useSecretMutation({
    mutationFn: ({ userId, jobId, password }: For<{ jobId: string }>) => deleteAdminUserExport(userId, jobId, password),
    onSuccess: (_result, { userId, generation }) => done(t('Export deleted'), generation, () => refreshExports(userId)),
    onError: failed(t('Could not delete the export')),
  });
  const emptyBin = useSecretMutation({
    mutationFn: ({ userId, module, password }: For<{ module?: BinModule }>) => emptyAdminUserBin(userId, password, module),
    onSuccess: (deleted, { userId, generation }) => done(deleted === 0 ? t('The bin was already empty') : tn('{count} item deleted for good', '{count} items deleted for good', deleted), generation, () => refreshBin(userId)),
    onError: failed(t('Could not empty the bin')),
  });
  // A bin group (a calendar with its events, a merge) is deleted member by
  // member through the one-item route, with the one confirmed password. The
  // count says how far it got when a member is refused, so the notice can say
  // what was deleted and what remains; one group delete runs at a time.
  const groupDeleted = useRef(0);
  const removeBinItem = useSecretMutation({
    mutationFn: async ({ userId, itemIds, password }: For<{ itemIds: string[] }>) => {
      groupDeleted.current = 0;
      for (const itemId of itemIds) {
        // Every member is sent in the session the administrator confirmed in. The hook's callbacks
        // stop when that session ends (a sign-out, another account); a running mutationFn does not,
        // so it checks after each answer, before the next request, and sends nothing under a later
        // session. What went before stays deleted; the next session's bin shows what remains.
        if (scope.ended) throw new Error(t('The session ended before every item was deleted.'));
        await deleteAdminUserBinItem(userId, itemId, password);
        groupDeleted.current += 1;
      }
      return itemIds.length;
    },
    onSuccess: (count, { userId, generation }) => done(count > 1 ? tn('{count} item deleted for good', '{count} items deleted for good', count) : t('Deleted for good'), generation, () => refreshBin(userId)),
    // The shared handler's "Nothing was changed" does not hold once members went: it says this instead.
    partly: ({ itemIds }) => groupDeleted.current ? tn('{deleted} of {total} items were deleted for good before; {count} item remains in the bin.', '{deleted} of {total} items were deleted for good before; {count} items remain in the bin.', itemIds.length - groupDeleted.current, { deleted: groupDeleted.current, total: itemIds.length }) : null,
    onError: (error: Error, { userId, itemIds, generation }) => {
      const deleted = groupDeleted.current;
      if (deleted === 0) { failed(t('Could not delete the item'))(error); return; }
      // Part of the group is gone: the row is read again (what remains is one smaller group), the confirmation is over.
      refreshBin(userId);
      closeConfirm(generation);
      const remaining = itemIds.length - deleted;
      toast({ title: t('{deleted} of {total} items deleted for good', { deleted, total: itemIds.length }), description: tn('{count} item remains in the bin. {message}', '{count} items remain in the bin. {message}', remaining, { message: error.message }), variant: 'destructive', duration: 10000 });
    },
  });
  const clear = useSecretMutation({
    mutationFn: ({ userId, module, password }: For<{ module: AdminClearModule }>) => clearAdminUserModule(userId, module, password),
    onSuccess: (_result, { userId, module, generation }) => done(t('{label} deleted', { label: CLEAR_TARGETS.find(target => target.module === module)?.label ?? '' }), generation, () => { refreshAccounts(userId); refreshExports(userId); }),
    onError: failed(t('Could not delete the data')),
  });
  const pending = removeMail.isPending || removeCalendar.isPending || removeExport.isPending || emptyBin.isPending || removeBinItem.isPending || clear.isPending;

  const name = person?.full_name || person?.email || t('this person');
  // Every dialog names the person it acts for, with the address so that two people of one name stay apart.
  const target = person ? (person.full_name ? `${person.full_name} (${person.email})` : person.email) : name;
  const binItems = binQuery.data?.pages.flatMap(page => page.items) ?? [];
  const olderItems = binQuery.hasNextPage;
  const binCount = (module: BinModule) => binItems.filter(item => item.module === module).length;
  const nothingAtAll = accountsQuery.data && exportsQuery.data && binQuery.data && accountsQuery.data.mail_accounts.length === 0 && accountsQuery.data.calendar_accounts.length === 0 && exportsQuery.data.length === 0 && binItems.length === 0;
  // The page in tabs, each an address of its own, so a reload and Back keep the open one.
  const [params] = useSearchParams();
  const tabs = [['overview', t('Overview')], ['sign-in', t('Sign-in and devices')], ['groups', t('Groups and rules')], ...(manage ? [['data', t('Accounts and data')]] : [])];
  const closing = !!person && actions.abilities(person).manage && !actions.abilities(person).self;
  const asked = params.get('tab') ?? '';
  const tab = tabs.some(([value]) => value === asked) || (asked === 'account' && closing) ? asked : 'overview';
  const tabStrip = useRef<HTMLElement>(null);
  // On a phone the tabs are wider than the screen: the open one must not start off its edge.
  useEffect(() => { openTab(tabStrip.current)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab, person?.id]);
  const dataLines = [
    accountsQuery.data && tn('{count} mail account', '{count} mail accounts', accountsQuery.data.mail_accounts.length), accountsQuery.data && tn('{count} calendar account', '{count} calendar accounts', accountsQuery.data.calendar_accounts.length),
    exportsQuery.data && tn('{count} export on this server', '{count} exports on this server', exportsQuery.data.length),
    binQuery.data && (olderItems ? t('{count} or more in the bin', { count: binItems.length }) : t('{count} in the bin', { count: binItems.length })),
  ].filter((line): line is string => !!line);
  const body = !admin ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p>
    : usersQuery.isLoading ? <LoadingState label={t('Loading the account…')} />
    : usersQuery.error ? <ErrorState title={t('Could not load the account')} error={usersQuery.error} onRetry={() => void usersQuery.refetch()} retrying={usersQuery.isFetching} />
    : !person ? <ErrorState title={t('No such account')} error={t('The account may have been deleted.')} />
    : (
      <>
        <nav ref={tabStrip} aria-label={t('About {name}', { name })} className="mb-5 flex gap-1 overflow-x-auto">
          {tabs.map(([value, label]) => (
            <Link key={value} to={{ search: value === 'overview' ? '' : `?tab=${value}` }} aria-current={tab === value ? 'page' : undefined}
              className={cn(TAB, tab === value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>{label}</Link>
          ))}
          {closing && <Link to={{ search: '?tab=account' }} aria-current={tab === 'account' ? 'page' : undefined} className={cn(TAB, 'ml-auto text-destructive', tab === 'account' && 'bg-muted')}>{t('Deactivate or delete')}</Link>}
        </nav>
        {tab === 'overview' && <>
          <PersonOverview person={person} data={manage ? dataLines : undefined} />
          <PersonDirectory key={person.id} person={person} />
        </>}
        {tab === 'sign-in' && <>
          <PersonProfile person={person} actions={actions} />
          <PersonDevices person={person} />
          <PersonAiConnections person={person} />
        </>}
        {tab === 'groups' && <PersonGroups person={person} />}
        {tab === 'account' && <PersonAccount person={person} actions={actions} />}
        {tab === 'data' && <>
        <p className={`${dataLock ? 'mb-2' : 'mb-8'} max-w-prose text-sm text-muted-foreground`}>
          {t('What you do below is done for {name} as if they did it, with your password, and recorded in the activity log. A rule that forbids them an action does not apply to you.', { name })}
        </p>
        {dataLock && <PolicyNote reason={dataLock} className="mb-8 max-w-prose text-sm" />}
        {nothingAtAll && (
          <p role="status" className="mb-8 max-w-prose text-sm text-muted-foreground">{t('{name} has no mail or calendar accounts, no exports on this server and nothing in their bin yet. Their data can still be deleted below.', { name })}</p>
        )}

        <SettingsSection title={t('Mail accounts')} action={<Button size="sm" variant="outline" disabled={!!dataLock} onClick={() => openMailDialog(null)}><Plus aria-hidden="true" />{tc('section', 'Add mail account')}</Button>}>
          {accountsQuery.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading accounts…')} /></SettingsBlock>
            : accountsQuery.error ? <SettingsBlock><ErrorState title={t('Could not load the accounts')} error={accountsQuery.error} onRetry={() => void accountsQuery.refetch()} retrying={accountsQuery.isFetching} /></SettingsBlock>
            : accountsQuery.data!.mail_accounts.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} has no mail accounts.', { name })}</p></SettingsBlock>
            : accountsQuery.data!.mail_accounts.map(account => (
              <SettingsRow key={account.id} label={account.display_name ? `${account.display_name} (${account.email_address})` : account.email_address} description={mailMeta(account)}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={!!dataLock} aria-label={t('Actions for {email}', { email: account.email_address })}><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openMailDialog(account)}>{t('Change settings or password')}</DropdownMenuItem>
                    {!account.disconnected_at && <DropdownMenuItem onClick={() => openConfirm({
                      userId: id, title: t('Disconnect {email}?', { email: account.email_address }), description: t('Sync stops and the saved password is removed. Their mail stays in UniHub.'), action: t('Disconnect'),
                      run: (password, generation) => removeMail.mutate({ userId: id, generation, accountId: account.id, password, purge: false }) })}>{t('Disconnect, keep mail')}</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => openConfirm({
                      userId: id, title: account.disconnected_at ? t('Delete UniHub\'s copy of {email}\'s mail?', { email: account.email_address }) : t('Remove {email} with its mail?', { email: account.email_address }),
                      description: t('UniHub\'s copy of the account, its mail, attachments and linked calendar is deleted. Mail at the provider is not touched.'), action: t('Remove with its mail'), destructive: true,
                      run: (password, generation) => removeMail.mutate({ userId: id, generation, accountId: account.id, password, purge: true }) })}>{account.disconnected_at ? t('Delete UniHub\'s copy of the mail') : t('Remove with its mail')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SettingsRow>
            ))}
        </SettingsSection>

        <SettingsSection title={t('Calendar accounts')} action={<Button size="sm" variant="outline" disabled={!!dataLock} onClick={() => openCalendarDialog(null)}><Plus aria-hidden="true" />{tc('section', 'Add calendar account')}</Button>}>
          {accountsQuery.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading accounts…')} /></SettingsBlock>
            : accountsQuery.error ? null
            : accountsQuery.data!.calendar_accounts.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} has no calendar accounts.', { name })}</p></SettingsBlock>
            : accountsQuery.data!.calendar_accounts.map(account => (
              <SettingsRow key={account.id} label={account.display_name || account.account_email || t('Calendars')} description={calendarMeta(account, accountsQuery.data!.mail_accounts.some(mail => mail.id === account.mail_account_id && mail.provider === 'google'))}>
                {account.provider !== 'local' && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={!!dataLock} aria-label={account.display_name || account.account_email ? t('Actions for {name}', { name: account.display_name || account.account_email || '' }) : t('Actions for the calendar account')}><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!account.mail_account_id && <DropdownMenuItem onClick={() => openCalendarDialog(account)}>{t('Change settings or password')}</DropdownMenuItem>}
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => openConfirm({
                        userId: id, title: account.display_name || account.account_email ? t('Remove {name}?', { name: account.display_name || account.account_email || '' }) : t('Remove this calendar account?'), description: t('Its calendars and events are removed from UniHub. Nothing is deleted on the calendar server.'), action: t('Remove account'), destructive: true,
                        run: (password, generation) => removeCalendar.mutate({ userId: id, generation, accountId: account.id, password }) })}>{t('Remove account')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </SettingsRow>
            ))}
        </SettingsSection>

        <SettingsSection title={t('Exports')} description={t('Exports {name} made of their data. Only they can download one; each is removed days after it is ready.', { name })}>
          {exportsQuery.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading exports…')} /></SettingsBlock>
            : exportsQuery.error ? <SettingsBlock><ErrorState title={t('Could not load the exports')} error={exportsQuery.error} onRetry={() => void exportsQuery.refetch()} retrying={exportsQuery.isFetching} /></SettingsBlock>
            : exportsQuery.data!.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} has no exports on this server.', { name })}</p></SettingsBlock>
            : exportsQuery.data!.map(job => (
              <SettingsRow key={job.id} label={t('Export of {when}', { when: formatWhen(job.created_at) })}
                description={[EXPORT_STATUS[job.status] ?? sentenceCase(job.status), job.file_size ? formatBytes(job.file_size) : null, job.expires_at ? t('removed {when}', { when: formatWhen(job.expires_at) }) : null,
                  ['queued', 'running', 'cancelling'].includes(job.status) ? t('can be deleted once it has finished') : null].filter(Boolean).join(' · ')}>
                <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!!dataLock || ['queued', 'running', 'cancelling'].includes(job.status)} onClick={() => openConfirm({
                  userId: id, title: t('Delete this export of {name}?', { name }), description: t('The archive is removed from the server. A copy they downloaded is not affected.'), action: t('Delete export'), destructive: true,
                  run: (password, generation) => removeExport.mutate({ userId: id, generation, jobId: job.id, password }) })}>{t('Delete')}</Button>
              </SettingsRow>
            ))}
        </SettingsSection>

        <SettingsSection title={t('Bin')} description={t('What {name} deleted waits in their bin until it is restored or gone for good. Deleting here is allowed whatever the bin rule says for them.', { name })}
          action={<Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={!!dataLock || binItems.length === 0} onClick={() => openConfirm({
            userId: id, title: t('Empty the bin of {name}?', { name }), description: olderItems ? t('Everything in it, also the older items not shown yet, is deleted for good and cannot be restored.') : tn('{count} item is deleted for good and cannot be restored.', '{count} items are deleted for good and cannot be restored.', binItems.length), action: t('Delete for good'), destructive: true,
            run: (password, generation) => emptyBin.mutate({ userId: id, generation, password }) })}>{t('Empty bin')}</Button>}>
          {binQuery.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading the bin…')} /></SettingsBlock>
            : binQuery.error && !binQuery.isFetchNextPageError ? <SettingsBlock><ErrorState title={t('Could not load the bin')} error={binQuery.error} onRetry={() => void binQuery.refetch()} retrying={binQuery.isFetching} /></SettingsBlock>
            : binItems.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('The bin of {name} is empty.', { name })}</p></SettingsBlock>
            : <>
              {BIN_MODULES.filter(module => binCount(module.id) > 0).map(module => (
                <SettingsRow key={module.id} label={module.label} description={olderItems ? tn('{count} item shown', '{count} items shown', binCount(module.id)) : tn('{count} item', '{count} items', binCount(module.id))}>
                  <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!!dataLock} onClick={() => openConfirm({
                    userId: id, title: EMPTY_BIN[module.id]?.(name) ?? t('Empty the bin of {name}?', { name }), description: t('Everything in it is deleted for good and cannot be restored.'), action: t('Delete for good'), destructive: true,
                    run: (password, generation) => emptyBin.mutate({ userId: id, generation, module: module.id, password }) })}>{tc('action', 'Empty')}</Button>
                </SettingsRow>
              ))}
              {groupBinItems(binItems).map(group => {
                const lead = group[0];
                const title = lead.title || UNTITLED[lead.item_type];
                return (
                  <SettingsRow key={lead.group_id ?? lead.id} label={<>{title}<span className="font-normal text-muted-foreground"> · {BIN_MODULES.find(module => module.id === lead.module)?.label ?? lead.module}</span></>}
                    description={[t('Deleted {when}', { when: formatWhen(lead.deleted_at) }), lead.purge_after ? t('gone for good {when}', { when: formatWhen(lead.purge_after) }) : t('kept until restored or deleted'), group.length > 1 ? tn('with {count} item', 'with {count} items', group.length - 1) : null].filter(Boolean).join(' · ')}>
                    <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!!dataLock} aria-label={t('Delete {title} for good', { title })} onClick={() => openConfirm({
                      userId: id, title: t('Delete {title} for good?', { title }), description: group.length > 1 ? t('{count} items of {name} are deleted for good and cannot be restored.', { count: group.length, name }) : t('It is deleted from the bin of {name} for good and cannot be restored.', { name }), action: t('Delete for good'), destructive: true,
                      run: (password, generation) => removeBinItem.mutate({ userId: id, generation, itemIds: group.map(item => item.id), password }) })}>{t('Delete for good')}</Button>
                  </SettingsRow>
                );
              })}
              {binQuery.isFetchNextPageError && !invalidCursor && (
                <SettingsRow label={<span role="alert" className="text-destructive">{t('Could not load older items')}</span>} description={binQuery.error?.message}>
                  <Button variant="outline" size="sm" onClick={() => void binQuery.fetchNextPage({ cancelRefetch: false })} disabled={binQuery.isFetching}>{t('Try again')}</Button>
                </SettingsRow>
              )}
              {olderItems && !binQuery.isFetchNextPageError && (
                <SettingsRow label={t('Older items')} description={t('The bin holds more than is shown.')}>
                  {/* Waits while the bin is being read again after a change: a next page must not cancel that refresh and extend the stale pages. */}
                  <Button variant="outline" size="sm" onClick={() => void binQuery.fetchNextPage({ cancelRefetch: false })} disabled={binQuery.isFetching}>
                    {binQuery.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Show older items')}
                  </Button>
                </SettingsRow>
              )}
            </>}
        </SettingsSection>

        <SettingsSection title={t('Delete data')} description={t('The same as the person\'s Settings › Delete data. Only a backup brings it back.')}>
          {CLEAR_TARGETS.map(target => (
            <SettingsRow key={target.module} label={target.label}>
              <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!!dataLock} onClick={() => openConfirm({
                userId: id, title: target.question(name), description: t('{consequence} This cannot be undone.', { consequence: target.consequence }), action: t('Delete all'), destructive: true,
                run: (password, generation) => clear.mutate({ userId: id, generation, module: target.module, password }) })}>{t('Delete all')}</Button>
            </SettingsRow>
          ))}
        </SettingsSection>
        </>}
      </>
    );

  return (
    <SettingsShell active="admin-users" title={person ? t('People · {name}', { name }) : t('People')}
      back={<Button variant="ghost" size="icon" aria-label={t('Back to people')} asChild><Link to="/admin/users"><ChevronLeft aria-hidden="true" /></Link></Button>}>
      <PageBody width="reading">{body}</PageBody>
      {actions.dialogs}
      <PasswordConfirmDialog open={!!confirm && confirm.userId === id} onClose={() => setConfirm(null)} title={confirm?.title ?? ''} description={confirm?.description ?? ''} target={target}
        actionLabel={confirm?.action ?? ''} destructive={confirm?.destructive} pending={pending} onConfirm={password => { if (confirm?.userId === id) confirm.run(password, confirm.generation); }}
        onCloseAutoFocus={event => { if (!acted.current) return; acted.current = false; event.preventDefault(); openTab(tabStrip.current)?.focus(); }} />
      <AdminMailAccountDialog open={mailDialog.open} account={mailDialog.account} onClose={() => setMailDialog(CLOSED)} pending={saveMail.isPending} target={target}
        onSubmit={(fields, password) => saveMail.mutate({ userId: id, generation: mailDialog.generation, account: mailDialog.account, fields, password })} />
      <AdminCalendarAccountDialog open={calendarDialog.open} account={calendarDialog.account} onClose={() => setCalendarDialog(CLOSED)} pending={saveCalendar.isPending} target={target}
        onSubmit={(fields, password) => saveCalendar.mutate({ userId: id, generation: calendarDialog.generation, account: calendarDialog.account, fields, password })} />
      <PasswordConfirmDialog open={!!hostTrust && hostTrust.userId === id} onClose={() => { if (!saveMail.isPending) setHostTrust(null); }} title={t('Trust this mail server?')}
        description={t('The server\'s certificate could not be verified. Compare the fingerprints with the ones on the mail server before the account trusts them.')} target={target}
        actionLabel={t('Trust and save')} pending={saveMail.isPending} onConfirm={password => { if (hostTrust?.userId === id) trustAndSave(hostTrust, password); }}>
        {hostTrust && <div className="max-h-[40dvh] space-y-3 overflow-y-auto"><HostTrustDetails trust={hostTrust.trust} /></div>}
      </PasswordConfirmDialog>
    </SettingsShell>
  );
};

export default AdminUserDetail;
