import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { invalidateOrganisation } from '@/hooks/use-organisation';
import { useToast } from '@/hooks/use-toast';
import {
  adminUserQueryKeys, createSetupLink, deleteAdminUser, fetchAdminUserAccounts, resetUserTwoFactor, revokeSetupLink, setUserActive, setUserPassword, setUserRole, transferOwnership,
  type Person, type SetupLink,
} from '@/lib/admin-api';
import { NO_MAIL, mailInput, type InvitationMail, type MailChoice } from '@/lib/server-mail-api';
import { invalidateCalendarQueries } from '@/lib/calendar-api';
import { calendarSharesApi } from '@/lib/calendar-shares-api';
import { can } from '@/lib/permissions';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { MailLinkFields, SetupLinkDialog } from '@/components/admin/SetupLink';
import { NewOwnerSelect } from '@/components/calendar/SharedCalendarActions';
import { personName, personTarget } from '@/components/admin/person-words';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { t, tn } from '@/i18n';

// What an administrator does to a person's account, for the People list's
// row menus and the person page alike: one implementation of each change and
// of its confirmation. Every change that needs it carries the
// administrator's own password (useSecretMutation keeps it for the request
// only) and names the person in the dialog. A dialog has a generation: an
// answer closes only the dialog it was sent from, never one opened since for
// someone else. Before a person is deactivated or deleted, each calendar they
// share gets a choice, carried out first through the administrator's
// hand-over of that calendar.

export type PersonAction = 'role' | 'password' | 'reset-2fa' | 'deactivate' | 'delete' | 'setup-link' | 'transfer';

export const OWNER_ONLY_REASON = t('Only the owner makes or removes administrators.');
export const OWNER_PROTECTED_REASON = t('The owner cannot be deactivated or deleted. They hand ownership to another administrator first.');
/** The server's words (OWNER_PROTECTED): an administrator who could change the owner's sign-in could sign in as the owner. */
export const OWNER_SIGN_IN_REASON = t('Only the owner can change the owner\'s password, two-factor authentication or setup link.');
/** The server's words (ADMINS_OWNER_ONLY): another administrator's account is the owner's to change. */
export const ADMIN_ACCOUNT_REASON = t('Only the owner can deactivate, activate or delete another administrator, or change their password, two-factor authentication, setup link or data.');

type Open = { action: PersonAction; person: Person; generation: number };

/** What each action may do for this person, as the page shows it; the server decides anyway. */
export function personAbilities(viewer: Parameters<typeof can>[0] & { id?: string } | null | undefined, person: Person) {
  const manage = can(viewer, 'users.manage');
  const self = person.id === viewer?.id;
  const owner = person.role === 'owner';
  const pending = person.status === 'invited' || person.status === 'not_set_up';
  // Signing an administrator's devices out stays open; their account and data are the owner's to change.
  const adminLock = (person.role === 'admin' || owner) && !self && !can(viewer, 'admins.manage') ? ADMIN_ACCOUNT_REASON : undefined;
  return {
    manage, self, owner, pending,
    role: manage && !owner && !self,
    roleLock: can(viewer, 'admins.manage') ? undefined : OWNER_ONLY_REASON,
    password: manage,
    setupLink: manage && pending,
    revokeLink: manage && person.status === 'invited',
    resetTwoFactor: manage && person.two_factor_enabled && !self,
    deactivate: manage && person.is_active && !self,
    activate: manage && !person.is_active,
    remove: manage && !self,
    protectedLock: owner ? OWNER_PROTECTED_REASON : adminLock,
    signInLock: owner && !self ? OWNER_SIGN_IN_REASON : adminLock,
    activateLock: adminLock,
    dataLock: adminLock,
    transfer: owner && self && can(viewer, 'owner.transfer'),
  };
}

export function usePersonActions({ people = [], onDeleted }: { people?: readonly Person[]; onDeleted?: (person: Person) => void } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<Open | null>(null);
  const [link, setLink] = useState<{ link: SetupLink; name: string; mail?: InvitationMail; email?: string } | null>(null);
  const [mail, setMail] = useState(NO_MAIL);
  const [newPassword, setNewPassword] = useState('');
  const [heir, setHeir] = useState('');
  // What happens to each shared calendar of a person who leaves: 'leave', 'organisation', 'bin' or a person's id.
  const [fates, setFates] = useState<Record<string, string>>({});
  const generations = useRef(0);
  const open = (action: PersonAction, person: Person) => { setNewPassword(''); setHeir(''); setFates({}); setMail(NO_MAIL); setDialog({ action, person, generation: ++generations.current }); };
  const close = (generation: number) => setDialog(current => (current?.generation === generation ? null : current));
  const refresh = () => { void invalidateOrganisation(client); };

  type Run = { action: PersonAction; person: Person; generation: number; password: string; newPassword: string; heir: string; mail: MailChoice; handOvers: [calendarId: string, to: string][] };
  const run = useSecretMutation({
    mutationFn: async ({ action, person, password, newPassword: next, heir: to, mail: choice, handOvers }: Run): Promise<Awaited<ReturnType<typeof createSetupLink>> | void> => {
      for (const [calendarId, newOwner] of handOvers) await calendarSharesApi.adminHandOver(calendarId, newOwner, password);
      if (action === 'role') return setUserRole(person.id, person.role === 'admin' ? 'user' : 'admin', password);
      if (action === 'password') return setUserPassword(person.id, next, password);
      if (action === 'reset-2fa') return resetUserTwoFactor(person.id, password);
      if (action === 'deactivate') return setUserActive(person.id, false, password);
      if (action === 'delete') return deleteAdminUser(person.id, password);
      if (action === 'transfer') return transferOwnership(to, password);
      return createSetupLink(person.id, password, mailInput(choice));
    },
    // Reports on the person the request was sent for; the dialog may be open for someone else by now.
    onSuccess: (answer, { action, person, generation, handOvers }) => {
      refresh();
      if (handOvers.length) void invalidateCalendarQueries(client);
      close(generation);
      const name = personName(person);
      if (action === 'setup-link' && answer) { setLink({ link: answer.setup_link, name, mail: answer.mail, email: person.email }); return; }
      if (action === 'delete') onDeleted?.(person);
      toast({
        role: { title: person.role === 'admin' ? t('{name} is a member now', { name }) : t('{name} is an administrator now', { name }) },
        password: { title: t('Password set for {email}', { email: person.email }), description: t('They were signed out everywhere.') },
        'reset-2fa': { title: t('Two-factor authentication reset for {email}', { email: person.email }), description: t('They were signed out and can sign in with their password.') },
        deactivate: { title: t('{name} deactivated', { name }), description: t('Their devices were signed out. Their data and groups stay.') },
        delete: { title: t('{name} deleted', { name }) },
        transfer: { title: t('Ownership handed over'), description: t('You are an administrator now.') },
        'setup-link': { title: t('Setup link created') },
      }[action]);
    },
    // A calendar handed over before the refusal stays handed over; the dialog lists what is left.
    onError: (error: Error, { action, person }) => { refresh(); toast({
      title: {
        role: t('Could not change the role'), password: t('Could not set the password'), 'reset-2fa': t('Could not reset two-factor authentication for {email}', { email: person.email }),
        deactivate: t('Could not deactivate the account'), delete: t('Could not delete the person'), transfer: t('Could not hand over ownership'), 'setup-link': t('Could not create a setup link'),
      }[action], description: error.message, variant: 'destructive',
    }); },
  });
  // Activating and revoking a link need no password: neither opens anything that was closed for a reason of security.
  const activate = useSessionMutation({
    mutationFn: (person: Person) => setUserActive(person.id, true),
    onSuccess: (_answer, person) => { refresh(); toast({ title: t('{name} activated', { name: personName(person) }) }); },
    onError: (error: Error) => toast({ title: t('Could not activate the account'), description: error.message, variant: 'destructive' }),
  });
  const revoke = useSessionMutation({
    mutationFn: (person: Person) => revokeSetupLink(person.id),
    onSuccess: (_answer, person) => { refresh(); toast({ title: t('Setup link revoked'), description: t('{name} cannot set a password until you create a new link or set one.', { name: personName(person) }) }); },
    onError: (error: Error) => toast({ title: t('Could not revoke the setup link'), description: error.message, variant: 'destructive' }),
  });

  const person = dialog?.person;
  const email = person?.email ?? '';
  // The shared address books the person manages, named before they are deactivated or deleted.
  const leaving = dialog?.action === 'deactivate' || dialog?.action === 'delete' ? dialog.person.id : '';
  const leavingQuery = useQuery({ queryKey: adminUserQueryKeys.accounts(leaving), queryFn: ({ signal }) => fetchAdminUserAccounts(leaving, signal), enabled: !!leaving && can(user, 'users.manage') });
  const leavingWith = leavingQuery.data;
  const managedBooks = leavingWith?.managed_books ?? [];
  // Their calendars shared with someone. Deactivating leaves one as it is unless told otherwise; deleting takes it along unless it goes to the organisation (the default) or a colleague.
  const sharedCalendars = can(user, 'calendars.manage') ? leavingWith?.shared_calendars ?? [] : [];
  const deleting = dialog?.action === 'delete';
  const fateOf = (calendarId: string) => fates[calendarId] ?? (deleting ? 'organisation' : 'leave');
  const handOvers = sharedCalendars.map(calendar => [calendar.id, fateOf(calendar.id)] as [string, string]).filter(([, to]) => to !== 'leave' && !(deleting && to === 'bin'));
  // The server hands ownership only to an administrator who can sign in.
  const admins = people.filter(entry => entry.role === 'admin' && entry.status === 'active');
  const copy: Record<PersonAction, { title: string; description: ReactNode; action: string; destructive?: boolean }> = {
    role: person?.role === 'admin'
      ? { title: t('Remove administrator rights from {email}?', { email }), description: t('They keep their account and data but can no longer manage people, groups or the server.'), action: t('Remove administrator rights') }
      : { title: t('Make {email} an administrator?', { email }), description: t('Administrators manage every account on this server, its groups and its rules. Only you, the owner, can undo this.'), action: t('Make administrator') },
    password: { title: t('New password for {email}', { email }), description: t('They are signed out everywhere and sign in with this password. At least 12 characters, more where a rule asks for it.'), action: t('Set password') },
    'reset-2fa': { title: t('Reset 2FA for {email}', { email }), description: t('For a person who lost their authenticator and recovery codes. Two-factor authentication is turned off and they are signed out everywhere; they sign in with their password and can set it up again. Check that the request really comes from them first.'), action: t('Reset 2FA'), destructive: true },
    deactivate: { title: t('Deactivate {email}?', { email }), description: t('They are signed out on every device and cannot sign in until an administrator activates the account again. Their data, groups and manager roles stay.'), action: t('Deactivate') },
    delete: { title: t('Delete {email}?', { email }), description: t('Their account and all of their data are deleted permanently. This cannot be undone. To keep the data, deactivate instead.'), action: t('Delete person'), destructive: true },
    'setup-link': { title: t('New setup link for {email}?', { email }), description: t('A link they open once to choose their password. An earlier link stops working.'), action: t('Create link') },
    transfer: { title: t('Hand over ownership?'), description: t('The new owner alone makes and removes administrators. You stay an administrator and cannot take ownership back yourself.'), action: t('Hand over ownership'), destructive: true },
  };
  const shown = dialog ? copy[dialog.action] : null;
  // Deleting or deactivating waits for the person's books and calendars as they are now: one missing from an older list would not be handed over.
  const incomplete = dialog?.action === 'password' ? !newPassword : dialog?.action === 'transfer' ? !heir : !!leaving && can(user, 'users.manage') && (!leavingWith || leavingQuery.isFetching || leavingQuery.isError);

  const dialogs = (
    <>
      <PasswordConfirmDialog open={!!dialog} onClose={() => setDialog(null)} title={shown?.title ?? ''} description={shown?.description ?? ''} actionLabel={shown?.action ?? ''}
        target={person && dialog?.action !== 'transfer' ? personTarget(person) : undefined} destructive={shown?.destructive} pending={run.isPending} confirmDisabled={incomplete}
        onConfirm={password => { if (dialog) run.mutate({ ...dialog, password, newPassword, heir, mail, handOvers: leaving ? handOvers : [] }); }}>
        {!!leaving && leavingQuery.isLoadingError ? <ErrorState title={t('Could not load the calendars and address books they share')} error={leavingQuery.error} onRetry={() => void leavingQuery.refetch()} retrying={leavingQuery.isFetching} />
          : !!leaving && leavingQuery.isLoading && <LoadingState label={t('Loading the calendars and address books they share…')} compact />}
        {!!leaving && managedBooks.length > 0 && (
          <div className="text-sm" data-testid="managed-books">
            <p className="font-medium">{t('Shared address books they manage')}</p>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">{managedBooks.map(book => <li key={book.id} className="break-words">{book.name}</li>)}</ul>
            <p className="mt-1 text-muted-foreground">{t('They stay; administrators keep managing them.')}</p>
          </div>
        )}
        {!!leaving && sharedCalendars.length > 0 && (
          <fieldset className="space-y-3 text-sm" data-testid="shared-calendars">
            <legend className="font-medium">{t('Calendars they share')}</legend>
            <p className="text-muted-foreground">
              {deleting ? t('Choose what happens to each. A calendar deleted with the person is gone for good, for everyone it is shared with.')
                : t('Choose what happens to each. Left as it is, a calendar keeps working for everyone it is shared with while the person is away.')}
            </p>
            {sharedCalendars.map(calendar => (
              <div key={calendar.id} className="space-y-1.5">
                <Label htmlFor={`calendar-fate-${calendar.id}`} className="break-words">
                  {calendar.name} <span className="font-normal text-muted-foreground">({tn('{count} share', '{count} shares', calendar.share_count)}, {tn('{count} event', '{count} events', calendar.event_count)})</span>
                </Label>
                <NewOwnerSelect id={`calendar-fate-${calendar.id}`} value={fateOf(calendar.id)} onChange={to => setFates(prev => ({ ...prev, [calendar.id]: to }))} except={leaving}
                  first={deleting ? [] : [['leave', t('Leave it as it is')]]} last={[['bin', deleting ? t('Delete it with the person') : t('Delete it to their bin')]]} />
              </div>
            ))}
          </fieldset>
        )}
        {dialog?.action === 'setup-link' && <MailLinkFields id="setup-link-mail" value={mail} onChange={setMail} />}
        {dialog?.action === 'password' && (
          <div className="space-y-2">
            <Label htmlFor="person-new-password">{t('New password')}</Label>
            <Input id="person-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} />
          </div>
        )}
        {dialog?.action === 'transfer' && (
          <div className="space-y-2">
            <Label htmlFor="person-heir">{t('New owner')}</Label>
            <Select value={heir} onValueChange={setHeir} disabled={admins.length === 0}>
              <SelectTrigger id="person-heir"><SelectValue placeholder={admins.length ? t('Choose an administrator') : t('No other active administrator')} /></SelectTrigger>
              <SelectContent>{admins.map(admin => <SelectItem key={admin.id} value={admin.id}>{personTarget(admin)}</SelectItem>)}</SelectContent>
            </Select>
            {admins.length === 0 && <p className="text-xs text-muted-foreground">{t('Make someone an administrator first; ownership goes to an active administrator.')}</p>}
          </div>
        )}
      </PasswordConfirmDialog>
      <SetupLinkDialog link={link?.link ?? null} name={link?.name ?? ''} mail={link?.mail} email={link?.email} onClose={() => setLink(null)} />
    </>
  );

  return {
    open, dialogs, abilities: (target: Person) => personAbilities(user, target),
    activate: (target: Person) => activate.mutate(target), revokeLink: (target: Person) => revoke.mutate(target),
    showLink: (shownLink: SetupLink, name: string, sent?: InvitationMail, email?: string) => setLink({ link: shownLink, name, mail: sent, email }),
    busy: run.isPending || activate.isPending || revoke.isPending,
  };
}
