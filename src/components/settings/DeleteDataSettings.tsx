import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { ApiError, unwrap } from '@/lib/api-error';
import { deleteOwnAccount } from '@/lib/auth-api';
import type { ModuleId } from '@/lib/modules';
import { calendarApi, calendarQueryKeys, invalidateCalendarQueries, isRemoteCalendarAccount } from '@/lib/calendar-api';
import { invalidateContactQueries } from '@/lib/contacts-api';
import { invalidateMailQueries } from '@/lib/mail-api';
import { recordingsQueryKeys } from '@/lib/recordings-api';
import { senderCandidatesQueryKey } from '@/lib/mail-rules-api';
import { useModules } from '@/hooks/use-modules';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { usePolicy } from '@/hooks/use-policies';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { t } from '@/i18n';

interface Target {
  id: string;
  module?: ModuleId;
  label: string;
  description: string;
  confirm: string;
  consequence: string;
  path: string;
  done: string;
  failed: string;
  refresh?: (client: QueryClient) => unknown;
}

const TARGETS: Target[] = [
  { id: 'contacts', module: 'contacts', label: t('Contacts'), description: '', confirm: t('Delete all contacts?'),
    consequence: t('Every contact in your list is deleted. Contacts in the bin stay there until you empty the bin (Settings › Bin). This cannot be undone.'), path: '/settings/clear-contacts', done: t('All contacts deleted'), failed: t('Could not delete contacts'),
    refresh: invalidateContactQueries },
  { id: 'calendar', module: 'calendar', label: t('Calendar and ToDo'), description: '', confirm: t('Delete all events and tasks?'),
    consequence: t('Every calendar event and task is deleted, with your calendars and calendar accounts. Events and tasks in the bin stay there until you empty the bin (Settings › Bin). This cannot be undone.'), path: '/settings/clear-calendar', done: t('All events and tasks deleted'), failed: t('Could not delete calendar and todo'),
    refresh: invalidateCalendarQueries },
  { id: 'mail', module: 'mail', label: t('Mail accounts'), description: t('Mail on your mail servers is not touched.'), confirm: t('Delete all mail accounts?'),
    consequence: t('Every mail account and its mail in UniHub is deleted. Mail on your mail servers is not touched. This cannot be undone.'),
    path: '/settings/clear-mail-accounts', done: t('All mail accounts deleted'), failed: t('Could not delete mail accounts'),
    refresh: client => Promise.all([invalidateMailQueries(client), client.invalidateQueries({ queryKey: senderCandidatesQueryKey })]) },
  { id: 'recordings', module: 'recordings', label: t('Recordings'), description: '', confirm: t('Delete all recordings?'),
    consequence: t('Every recording in your library and its audio file is deleted. Recordings in the bin stay there until you empty the bin (Settings › Bin). This cannot be undone.'), path: '/settings/clear-recordings', done: t('All recordings deleted'), failed: t('Could not delete recordings'),
    refresh: client => client.invalidateQueries({ queryKey: recordingsQueryKeys.all }) },
];

// Deleting the account asks for the password again, as every action
// on an account through the admin path does.
const ACCOUNT_CONSEQUENCE = t('Your account and all of its UniHub data are deleted permanently: mail copies, contacts, calendars, tasks and recordings. This cannot be undone.');

/** What a refused account deletion says: the password missing, wrong, or asked too often; anything else in the server's words. Nothing was deleted in any case. */
function accountDeleteFailure(error: Error): { title: string; description: string } {
  const code = error instanceof ApiError ? error.code : undefined;
  const status = error instanceof ApiError ? error.status : undefined;
  if (code === 'PASSWORD_REQUIRED') return { title: t('Your password is needed'), description: t('Type your password to delete your account. Nothing was deleted.') };
  if (code === 'PASSWORD_INCORRECT') return { title: t('That is not your password'), description: t('Nothing was deleted. Check the password and try again.') };
  if (status === 429) return { title: t('Too many attempts'), description: t('{message} Nothing was deleted.', { message: error.message.replace(/\.?$/, '.') }) };
  return { title: t('Could not delete your account'), description: error.message };
}

export default function DeleteDataSettings() {
  const client = useQueryClient();
  const { toast } = useToast();
  const { isEnabled } = useModules();
  const [target, setTarget] = useState<Target | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  // Greyed with the policy's reason (F13); the server refuses the request anyway.
  const clearPolicy = usePolicy('data.clear');
  const accountPolicy = usePolicy('account.delete');

  const remove = useMutation({
    mutationFn: async (entry: Target) => unwrap(await api.post<{ message?: string }>(entry.path)),
    onSuccess: (data, entry) => {
      void entry.refresh?.(client);
      toast({ title: data?.message || entry.done });
      setTarget(null);
    },
    // A provider change with an unresolved outcome keeps the mail accounts: the server says so plainly and deletes nothing.
    onError: (error: Error, entry) => toast({
      title: error instanceof ApiError && error.code === 'MAIL_OPERATIONS_UNRESOLVED' ? t('Nothing deleted yet') : entry.failed,
      description: error.message, variant: 'destructive',
    }),
  });
  // The password is a variable of the request only while it runs (useSecretMutation).
  const removeAccount = useSecretMutation({
    mutationFn: (currentPassword: string) => deleteOwnAccount(currentPassword),
    onSuccess: () => { window.location.assign('/auth'); },
    onError: (error: Error) => toast({ variant: 'destructive', ...accountDeleteFailure(error) }),
  });

  // What happens to calendars is said by name before the person confirms; without the module they are not readable, and the sentences stand without names.
  const calendarOn = isEnabled('calendar');
  const calendars = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal), enabled: deletingAccount && calendarOn });
  const own = calendars.data?.filter(calendar => calendar.owner_kind === 'user' && !calendar.owner) ?? [];
  const shared = own.filter(calendar => !!calendar.own_shares);
  const remote = own.some(calendar => isRemoteCalendarAccount({ provider: calendar.account_provider ?? 'local' }));

  return (
    <>
      <SettingsSection title={t('Delete data')} description={t('Only a backup can bring it back.')}>
        {TARGETS.filter(entry => !entry.module || isEnabled(entry.module)).map(entry => (
          <SettingsRow key={entry.id} label={entry.label} description={entry.description || undefined} lock={clearPolicy.lock}>
            <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setTarget(entry)} disabled={!!clearPolicy.lock}>{t('Delete all')}</Button>
          </SettingsRow>
        ))}
      </SettingsSection>
      <SettingsSection title={t('Account')}>
        <SettingsRow label={t('Delete your account')} description={t('Asks for your password.')} tone="destructive" lock={accountPolicy.lock}>
          <Button variant="destructive" onClick={() => setDeletingAccount(true)} disabled={!!accountPolicy.lock}>{t('Delete account')}</Button>
        </SettingsRow>
      </SettingsSection>

      <AlertDialog open={!!target} onOpenChange={open => { if (!open && !remove.isPending) setTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{target?.confirm}</AlertDialogTitle>
            <AlertDialogDescription>{target?.consequence}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={remove.isPending}
              onClick={event => { event.preventDefault(); if (target) remove.mutate(target); }}>
              {remove.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}
              {t('Delete all')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PasswordConfirmDialog open={deletingAccount} onClose={() => { if (!removeAccount.isPending) setDeletingAccount(false); }} title={t('Delete your account?')}
        description={ACCOUNT_CONSEQUENCE} actionLabel={t('Delete account')} destructive pending={removeAccount.isPending}
        confirmDisabled={calendarOn && !calendars.data} onConfirm={password => removeAccount.mutate(password)}>
        {calendarOn && !calendars.data && (calendars.error
          ? <ErrorState title={t('Could not load your calendars')} error={calendars.error} onRetry={() => void calendars.refetch()} retrying={calendars.isFetching} />
          : <LoadingState label={t('Loading your calendars…')} compact />)}
        {(shared.length > 0 || !calendarOn) && (
          <div className="text-sm" data-testid="own-shared-calendars">
            <p className="font-medium">{t('Calendars and lists you share')}</p>
            {shared.length > 0 && <ul className="mt-1 list-disc pl-5 text-muted-foreground">{shared.map(calendar => <li key={calendar.id} className="break-words">{calendar.name}</li>)}</ul>}
            <p className="mt-1 text-muted-foreground">{t('They become organisation calendars; the people you share them with keep them.')}</p>
          </div>
        )}
        {(remote || !calendarOn) && <p className="text-sm text-muted-foreground">{t('Calendars from Google, Microsoft 365 or another server are only removed from UniHub. They stay there as they are.')}</p>}
      </PasswordConfirmDialog>
    </>
  );
}
