import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Globe, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useAdminGroups, usePersonDevices, invalidateOrganisation } from '@/hooks/use-organisation';
import { usePolicy } from '@/hooks/use-policies';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { lastActiveLabel } from '@/lib/account-api';
import { endPersonDevices, personDevicesQueryKey, setGroupManager, type Person } from '@/lib/admin-api';
import { fetchPersonAiConnections, personAiConnectionsQueryKey, revokePersonAiConnection, type AiConnection } from '@/lib/ai-access-api';
import { invalidateBookQueries } from '@/lib/address-books-api';
import { deviceLabel } from '@/lib/devices-api';
import { directoryApi, directoryQueryKeys, type DirectoryEntryInput } from '@/lib/directory-api';
import { addGroupMembers, removeGroupMember } from '@/lib/groups-api';
import { can } from '@/lib/permissions';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import type { usePersonActions } from '@/components/admin/PersonActions';
import { ROLE_LABELS, ROW_LINK, formatDay, personName, personTarget } from '@/components/admin/person-words';
import { connectionFacts, connectionLabel } from '@/components/settings/AiAccessSettings';
import { DEVICE_KIND_ICONS, describeDeviceLock } from '@/components/settings/Devices';
import { DirectoryEntryForm } from '@/components/settings/DirectoryEntryForm';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PolicyNote } from '@/components/ui/policy-note';
import { Switch } from '@/components/ui/switch';
import { t } from '@/i18n';
import { isolated, rich } from '@/i18n/rich';
import { formatPattern } from '@/i18n/format';

// The person page's own sections (0.30), above what an administrator does
// with the person's accounts, backups and bin: who they are here, their
// groups, where they are signed in, and the account itself.

type Actions = ReturnType<typeof usePersonActions>;

const ROLE_WORDS: Record<Person['role'], string> = {
  owner: t('The one owner of this server: makes and removes administrators and can hand ownership on.'),
  admin: t('Manages people, groups, the rules and this server.'),
  user: t('Uses UniHub; manages nothing beyond their own data and the groups they are a manager of.'),
};

const signInWords = (person: Person) => person.status === 'invited' ? t('Has no password yet. A setup link is waiting to be opened.')
  : person.status === 'not_set_up' ? t('Has no password and no setup link: they cannot sign in.')
  : person.status === 'inactive' ? t('Cannot sign in while the account is inactive.')
  : person.two_factor_enabled ? t('Password and two-factor authentication.')
  : person.two_factor_grace_ends_at ? t('Password only. Two-factor authentication is required: they have until {day} to set it up.', { day: formatDay(person.two_factor_grace_ends_at) })
  : t('Password only.');

/** The person at a glance: a small card for each of the page's tabs, leading to it. `data` is what an administrator who manages people sees of their accounts and data. */
export function PersonOverview({ person, data }: { person: Person; data?: string[] }) {
  const devices = usePersonDevices(person.id).data;
  const card = (title: string, tab: string, link: string, lines: ReactNode[]) => (
    <section aria-label={title} className="rounded-card bg-card p-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link to={`?tab=${tab}`} aria-label={`${link}: ${title}`} className={`${ROW_LINK} shrink-0 text-right text-xs text-muted-foreground hover:text-foreground touch:min-w-10`}>{link}</Link>
      </div>
      {lines.map((line, index) => <p key={index} className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{line}</p>)}
    </section>
  );
  return (
    <div className="mb-8 grid gap-3 sm:grid-cols-2">
      {card(t('Sign-in'), 'sign-in', t('Manage'), [person.email, ROLE_LABELS[person.role], signInWords(person), person.last_active_at ? t('Last active {when}', { when: lastActiveLabel(person.last_active_at) }) : t('Never active')])}
      {card(t('Devices'), 'sign-in', t('All devices'), !devices ? [t('Loading…')] : devices.length ? devices.slice(0, 3).map(deviceLabel) : [t('Not signed in anywhere.')])}
      {card(t('Groups and rules'), 'groups', t('Edit'), person.groups.length ? person.groups.map(group => group.role === 'manager' ? t('{name} · manager', { name: group.name }) : group.name) : [t('In no group: only the rules for everyone apply.')])}
      {data && card(t('Accounts and data'), 'data', t('Manage'), data)}
    </div>
  );
}

/** Email, role and how the person signs in. */
export function PersonProfile({ person, actions }: { person: Person; actions: Actions }) {
  const able = actions.abilities(person);
  const signIn = signInWords(person);
  return (
    <SettingsSection title={t('Profile and role')}>
      <SettingsRow label={t('Email')}><span className="text-sm [overflow-wrap:anywhere]">{person.email}</span></SettingsRow>
      <SettingsRow label={ROLE_LABELS[person.role]} description={ROLE_WORDS[person.role]} lock={able.role ? able.roleLock : undefined}>
        {able.role && <Button variant="outline" disabled={!!able.roleLock} onClick={() => actions.open('role', person)}>{person.role === 'admin' ? t('Remove administrator rights') : t('Make administrator')}</Button>}
        {able.transfer && <Button variant="outline" onClick={() => actions.open('transfer', person)}>{t('Hand over ownership…')}</Button>}
      </SettingsRow>
      <SettingsRow label={t('Sign-in')} description={signIn} lock={able.signInLock}>
        {able.setupLink && <Button variant="outline" disabled={!!able.signInLock} onClick={() => actions.open('setup-link', person)}>{t('New setup link')}</Button>}
        {able.revokeLink && <Button variant="outline" onClick={() => actions.revokeLink(person)} disabled={actions.busy || !!able.signInLock}>{t('Revoke link')}</Button>}
        {able.password && <Button variant="outline" disabled={!!able.signInLock} onClick={() => actions.open('password', person)}>{able.pending ? t('Set a password') : t('Set a new password')}</Button>}
        {able.resetTwoFactor && <Button variant="outline" disabled={!!able.signInLock} onClick={() => actions.open('reset-2fa', person)}>{t('Reset 2FA')}</Button>}
      </SettingsRow>
    </SettingsSection>
  );
}

/** The person's company directory entry, corrected by an administrator; the activity log records it. */
export function PersonDirectory({ person }: { person: Person }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const manage = can(user, 'users.manage');
  const queryKey = [...directoryQueryKeys.all, 'person', person.id];
  const entry = useQuery({ queryKey, queryFn: ({ signal }) => directoryApi.ofPerson(person.id, signal), enabled: manage && person.is_active });
  const name = personName(person);
  const correct = useSessionMutation({
    mutationFn: (input: DirectoryEntryInput) => directoryApi.correct(person.id, input),
    onSuccess: answer => {
      client.setQueryData(queryKey, answer);
      // Company shows the entry too.
      void invalidateBookQueries(client);
      toast({ title: t('Directory entry of {name} corrected', { name }) });
    },
    onError: (error: Error) => toast({ title: t('Could not correct the directory entry'), description: error.message, variant: 'destructive' }),
  });
  if (!manage) return null;
  return (
    <SettingsSection title={t('Company directory')} description={t('What colleagues see about {name} in the Company address book, beside the name and email. They fill it in themselves under Settings › Profile; a correction here is recorded in the security log.', { name })}>
      {!person.is_active ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} is not listed while the account is inactive. The entry is kept.', { name })}</p></SettingsBlock>
        : entry.data ? <DirectoryEntryForm id={`directory-${person.id}`} entry={entry.data} pending={correct.isPending} saveLabel={t('Save correction')} onSave={input => correct.mutate(input)} />
        : entry.isLoadingError ? <SettingsBlock><ErrorState title={t('Could not load the directory entry')} error={entry.error} onRetry={() => void entry.refetch()} retrying={entry.isFetching} /></SettingsBlock>
        : <SettingsBlock><LoadingState compact label={t('Loading the directory entry…')} /></SettingsBlock>}
    </SettingsSection>
  );
}

/** The person's groups: add, remove, and who manages. A group's rules apply to its members at once. */
export function PersonGroups({ person }: { person: Person }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const groups = useAdminGroups();
  const manage = can(user, 'groups.manage');
  const name = personName(person);
  const change = useSessionMutation({
    mutationFn: async ({ kind, groupId, manager }: { kind: 'add' | 'remove' | 'manager'; groupId: string; groupName: string; manager?: boolean }) => {
      if (kind === 'add') return addGroupMembers(groupId, [person.id]);
      if (kind === 'remove') return removeGroupMember(groupId, person.id);
      return setGroupManager(groupId, person.id, !!manager);
    },
    onSuccess: (_answer, { kind, groupName, manager }) => toast({ title: kind === 'add' ? t('{name} added to {groupName}', { name, groupName }) : kind === 'remove' ? t('{name} removed from {groupName}', { name, groupName }) : manager ? t('{name} manages {groupName} now', { name, groupName }) : t('{name} no longer manages {groupName}', { name, groupName }) }),
    // A refusal is the server's: a combination of rules that cannot hold names the group or the person.
    onError: (error: Error) => toast({ title: t('Could not change the groups'), description: error.message, variant: 'destructive' }),
    onSettled: () => invalidateOrganisation(client),
  });
  const others = (groups.data ?? []).filter(group => !person.groups.some(own => own.id === group.id));
  return (
    <SettingsSection title={t('Groups')} description={t('A group\'s rules apply to its members as soon as they are added. A manager adds and removes its members and renames it.')}
      action={manage && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={others.length === 0 || change.isPending}><Plus aria-hidden="true" />{t('Add to group')}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {others.map(group => <DropdownMenuItem key={group.id} onClick={() => change.mutate({ kind: 'add', groupId: group.id, groupName: group.name })}>{group.name}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}>
      {person.groups.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} is in no group: only the rules for everyone apply.', { name })}</p></SettingsBlock>}
      {person.groups.map(group => (
        <SettingsRow key={group.id} label={<Link to={`/admin/groups/${encodeURIComponent(group.id)}`} className={ROW_LINK}>{group.name}</Link>}
          description={manage ? undefined : group.role === 'manager' ? t('Manager') : t('Member')}>
          {manage && <>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              {t('Manager')}
              <Switch aria-label={t('{name}: manager', { name: group.name })} checked={group.role === 'manager'} disabled={change.isPending}
                onCheckedChange={manager => change.mutate({ kind: 'manager', groupId: group.id, groupName: group.name, manager })} />
            </label>
            <Button variant="outline" size="sm" disabled={change.isPending} aria-label={t('Remove from {name}', { name: group.name })}
              onClick={() => change.mutate({ kind: 'remove', groupId: group.id, groupName: group.name })}>{t('Remove')}</Button>
          </>}
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}

/** Where the person is signed in, as their own Settings › Security and devices shows it; an administrator signs a device out with their password. */
export function PersonDevices({ person }: { person: Person }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const { modules } = useModules();
  const query = usePersonDevices(person.id);
  const manage = can(user, 'users.manage');
  const name = personName(person);
  // null: every device; the id binds the confirmation to the person it was opened for.
  const [ending, setEnding] = useState<{ userId: string; deviceId: string | null; label: string } | null>(null);
  const end = useSecretMutation({
    mutationFn: ({ userId, deviceId, password }: { userId: string; deviceId: string | null; password: string }) => endPersonDevices(userId, password, deviceId ?? undefined),
    onSuccess: (ended, { userId, deviceId }) => {
      void client.invalidateQueries({ queryKey: personDevicesQueryKey(userId) });
      setEnding(current => (current?.userId === userId && current.deviceId === deviceId ? null : current));
      toast({ title: ended === 1 ? t('Device signed out') : t('{count} devices signed out', { count: ended }) });
    },
    onError: (error: Error) => toast({ title: t('Could not sign out'), description: error.message, variant: 'destructive' }),
  });
  const devices = query.data ?? [];
  return (
    <SettingsSection title={t('Devices')} description={t('Where {name} is signed in. Signing a device out deletes nothing: it asks for the password again, and the Android app notices at its next request.', { name })}
      action={manage && <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={devices.length === 0}
        onClick={() => setEnding({ userId: person.id, deviceId: null, label: t('every device') })}>{t('Sign out all')}</Button>}>
      {query.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading devices…')} /></SettingsBlock>
        : query.isLoadingError ? <SettingsBlock><ErrorState title={t('Could not load the devices')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SettingsBlock>
        : devices.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} is not signed in anywhere.', { name })}</p></SettingsBlock>
        : devices.map(device => {
          const Icon = DEVICE_KIND_ICONS[device.kind] ?? Globe;
          const label = deviceLabel(device);
          return (
            <SettingsRow key={device.id}
              label={<span className="flex min-w-0 items-center gap-2"><Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{label}</span></span>}
              description={<>
                <span className="block">{t('Last used {when} · signed in since {date}', { when: lastActiveLabel(device.last_seen_at), date: formatPattern(new Date(device.created_at), 'd MMM yyyy') })}</span>
                <span className="block">{device.notifications ? t('{lock} · Notifications on', { lock: describeDeviceLock(device, modules) }) : t('{lock} · Notifications off', { lock: describeDeviceLock(device, modules) })}</span>
              </>}>
              {manage && <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" aria-label={t('Sign out {label}', { label })}
                onClick={() => setEnding({ userId: person.id, deviceId: device.id, label })}>{t('Sign out')}</Button>}
            </SettingsRow>
          );
        })}
      <PasswordConfirmDialog open={!!ending && ending.userId === person.id} onClose={() => setEnding(null)} target={personTarget(person)}
        title={ending?.deviceId ? t('Sign out {label}?', { label: ending.label }) : t('Sign out every device of {name}?', { name })}
        description={ending?.deviceId ? t('It is signed out at once and stops receiving notifications. Nothing on the server is deleted.') : t('They are signed out everywhere at once and sign in again with their password. Nothing on the server is deleted.')}
        actionLabel={ending?.deviceId ? t('Sign out') : t('Sign out all')} destructive pending={end.isPending}
        onConfirm={password => { if (ending?.userId === person.id) end.mutate({ userId: ending.userId, deviceId: ending.deviceId, password }); }} />
    </SettingsSection>
  );
}

/**
 * The AI apps the person let in, each with Revoke. Listed while AI access is
 * on or a connection remains: one made before it was turned off waits, and
 * works again when it is on.
 */
export function PersonAiConnections({ person }: { person: Person }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const on = usePolicy('ai.access').value === 'on';
  const manage = can(user, 'users.manage');
  const name = personName(person);
  const query = useQuery({ queryKey: personAiConnectionsQueryKey(person.id), queryFn: ({ signal }) => fetchPersonAiConnections(person.id, signal), enabled: can(user, 'users.read') });
  // The id binds the confirmation to the person it was opened for.
  const [revoking, setRevoking] = useState<{ userId: string; connection: AiConnection } | null>(null);
  const revoke = useSecretMutation({
    mutationFn: ({ userId, id, password }: { userId: string; id: string; password: string }) => revokePersonAiConnection(userId, id, password),
    onSuccess: (_answer, { userId, id }) => {
      void client.invalidateQueries({ queryKey: personAiConnectionsQueryKey(userId) });
      setRevoking(current => (current?.userId === userId && current.connection.id === id ? null : current));
      toast({ title: t('Connection revoked') });
    },
    onError: (error: Error, { userId }) => {
      void client.invalidateQueries({ queryKey: personAiConnectionsQueryKey(userId) });
      toast({ title: t('Could not revoke the connection'), description: error.message, variant: 'destructive' });
    },
  });
  if (!on && !query.data?.length) return null;
  return (
    <SettingsSection title={t('AI connections')} description={t('The AI apps {name} let into their UniHub. Revoking one deletes nothing: the app loses its access at once, and {name} can connect it again.', { name })}>
      {query.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading the connections…')} /></SettingsBlock>
        : query.isLoadingError ? <SettingsBlock><ErrorState title={t('Could not load the connections')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SettingsBlock>
        : !query.data?.length ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('{name} has connected no AI app.', { name })}</p></SettingsBlock>
        : query.data.map(connection => (
          <SettingsRow key={connection.id} label={connectionLabel(connection)} description={connectionFacts(connection)}>
            {manage && <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" aria-label={t('Revoke {client_name}', { client_name: connection.client_name })}
              onClick={() => setRevoking({ userId: person.id, connection })}>{t('Revoke')}</Button>}
          </SettingsRow>
        ))}
      <PasswordConfirmDialog open={!!revoking && revoking.userId === person.id} onClose={() => setRevoking(null)} target={personTarget(person)}
        title={revoking?.connection.client_name ? rich('Revoke <name>{name}</name>?', ...isolated(revoking.connection.client_name)) : t('Revoke this connection?')}
        description={t('It loses its access at once. Nothing is deleted, and what it changed stays. The person can connect it again.')}
        actionLabel={t('Revoke')} destructive pending={revoke.isPending}
        onConfirm={password => { if (revoking?.userId === person.id) revoke.mutate({ userId: revoking.userId, id: revoking.connection.id, password }); }} />
    </SettingsSection>
  );
}

/** Deactivate (keeps everything) or delete (keeps nothing). The owner is protected until ownership is handed over. */
export function PersonAccount({ person, actions }: { person: Person; actions: Actions }) {
  const able = actions.abilities(person);
  if (!able.manage || able.self) return null;
  return (
    <SettingsSection title={t('Account')}>
      {person.is_active ? (
        <SettingsRow label={t('Deactivate')} description={t('Signs them out everywhere and stops sign-in. Activating brings back their data, groups and manager roles, but not a calendar you hand over or delete while deactivating.')}>
          <Button variant="outline" disabled={!!able.protectedLock} onClick={() => actions.open('deactivate', person)}>{t('Deactivate')}</Button>
        </SettingsRow>
      ) : (
        <SettingsRow label={t('Inactive')} description={t('They cannot sign in. Their data, groups and manager roles are kept.')}>
          <Button onClick={() => actions.activate(person)} disabled={actions.busy || !!able.activateLock}>{t('Activate')}</Button>
        </SettingsRow>
      )}
      <SettingsRow label={t('Delete person')} tone="destructive" description={t('Deletes the account with all of its data, for good.')}>
        <Button variant="outline" className="text-destructive hover:text-destructive" disabled={!!able.protectedLock} onClick={() => actions.open('delete', person)}>{t('Delete person')}</Button>
      </SettingsRow>
      {able.protectedLock && <SettingsBlock><PolicyNote reason={able.protectedLock} className="mt-0" /></SettingsBlock>}
    </SettingsSection>
  );
}
