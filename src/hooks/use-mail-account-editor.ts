import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ACCOUNT_CHANGED, ApiError, hasCode } from '@/lib/api-error';
import { policiesQueryKey } from '@/lib/policies-api';
import type { MailAccount } from '@/lib/mail-api';
import { useToast } from '@/hooks/use-toast';
import { browserTimeZone, calendarApi } from '@/lib/calendar-api';
import { useSessionScope } from '@/lib/session-scope';
import { useProviderSignIn } from '@/hooks/use-provider-sign-in';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { SIGN_IN_PROVIDERS, convertibleTo, signInProvider } from '@/lib/sign-in-api';
import { accountSyncWindow, accountTrashWindow, useMailModeImpact } from '@/hooks/use-mail-mode-impact';
import {
  calendarSubscriptionHints, initialAccountForm, mailProviders,
  type AccountFormState, type AddMailAccountResponse, type MailHostTrustError, type MailHostTrustResult, type PendingHostTrust,
} from '@/components/mail/mail-page-model';
import { t, tn } from '@/i18n';

type HostTrustFields = { accept_host_trust?: boolean; trusted_imap_fingerprint256?: string | null; trusted_smtp_fingerprint256?: string | null };

const createHostTrustError = (message: string, mailHostTrust?: unknown) => {
  const error = new Error(message) as MailHostTrustError;
  error.requiresHostTrustConfirmation = true;
  error.mailHostTrust = mailHostTrust as MailHostTrustResult | undefined;
  return error;
};

// The API refuses a switch to Sync without the typed account address.
type ConfirmationError = Error & { requiresConfirmation?: boolean };
const isConfirmationError = (error: Error): error is ConfirmationError => (error as ConfirmationError).requiresConfirmation === true;

const isHostTrustError = (error: Error): error is MailHostTrustError => (
  Boolean((error as MailHostTrustError).requiresHostTrustConfirmation && (error as MailHostTrustError).mailHostTrust)
);

/** State and requests of the add/edit mail account dialog, including the host trust review step. */
/**
 * Saving an inactive account reconnects it. Disconnect deleted its password, so
 * a new one is needed; an account a restore paused may still have its saved
 * password, which the server tests again before switching it back on.
 */
export function reconnects(account: MailAccount, password: string) {
  if (!account.disconnected_at && account.is_active) return false;
  return !!password || (!account.disconnected_at && !!account.has_saved_password);
}

export function useMailAccountEditor() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [opened, setEditingAccount] = useState<MailAccount | null>(null);
  // The server's state of the account (waiting for a sign-in, paused) follows the live list; the form keeps what is typed.
  const accounts = useMailAccounts().data;
  const editingAccount = (opened && accounts?.find(account => account.id === opened.id)) ?? opened;
  const [accountForm, setAccountForm] = useState<AccountFormState>(initialAccountForm);
  const [pendingHostTrust, setPendingHostTrust] = useState<PendingHostTrust | null>(null);
  const [typedAddress, setTypedAddress] = useState('');
  const [serverRequiresConfirmation, setServerRequiresConfirmation] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const modeReview = useMailModeImpact({
    account: editingAccount, mode: accountForm.sync_mode, syncWindow: accountForm.sync_window_days,
    trashWindow: accountForm.trash_window_days, typedAddress, serverRequiresConfirmation,
  });

  const scope = useSessionScope();
  const refreshAccounts = () => {
    for (const key of ['mail-accounts', 'mail-accounts-count', 'stats', 'calendar-accounts', 'calendar-calendars', 'calendar-events', 'mail-calendar']) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  // The calendar of a mailbox just added, turned on with a request of its own; `connected` is the notice when it worked.
  const connectCalendar = (accountId: string, connected?: string, address: { ews_url?: string } = {}) => {
    calendarApi.setMailCalendar(accountId, { enabled: true, ...address, time_zone: browserTimeZone() }).then(() => {
      if (scope.ended) return;
      refreshAccounts();
      if (connected) toast({ title: connected, description: t('Events appear as the first sync finishes.') });
    }, (error: Error) => {
      if (!scope.ended) toast({ title: t('Mail connected, calendar not connected'), description: t('{message} You can turn it on later in the account settings.', { message: error.message }), variant: 'destructive', duration: 10000 });
    });
  };
  // The result of a sign-in at the provider. A refusal read after the browser came back is a notice; one that arrives while the dialog waits shows in it.
  const signIn = useProviderSignIn(result => {
    const { name } = SIGN_IN_PROVIDERS[result.provider];
    if (result.state === 'failed') {
      if (result.resumed) toast({ title: t('{name} mailbox not connected', { name }), description: result.error, variant: 'destructive', duration: 10000 });
      return;
    }
    refreshAccounts();
    toast({ title: t('{name} mailbox connected', { name }), description: t('Mail appears as the first sync finishes.'), duration: 10000 });
    setIsOpen(false);
    resetForm();
    // The sign-in itself adds no calendar: the mailbox's own is turned on with it when that was ticked.
    if (result.calendarAsked && result.account_id) {
      // Google says which permissions the person left ticked: without the calendar's there is nothing to turn on.
      if (result.calendar === false) toast({ title: t('Mail connected, calendar not connected'), description: t('{name} did not give UniHub access to your calendars. To sync them, connect the calendar in the account settings: it offers to sign in again, with the calendar permission ticked.', { name }), variant: 'destructive', duration: 10000 });
      else connectCalendar(result.account_id);
    }
  });

  // The backend verifies host safety, certificate trust, then IMAP auth.
  const addAccount = useMutation({
    mutationFn: async (account: AccountFormState & HostTrustFields) => {
      // Providers without CalDAV only get a calendar when a subscription address was pasted.
      // An Exchange mailbox's calendar is turned on with its Exchange address once the mailbox is added (onSuccess).
      const exchange = account.provider === 'exchange';
      const tryCalendar = !exchange && account.try_calendar_sync && (!calendarSubscriptionHints[account.provider] || account.caldav_url.trim() !== '');
      const response = await api.post<AddMailAccountResponse>('/mail/accounts', {
        ...account,
        ...(exchange ? { caldav_url: '' } : {}),
        try_calendar_sync: tryCalendar,
        time_zone: browserTimeZone(),
        encrypted_password: account.password, // Will be encrypted on server
      });
      if (response.status === 409 && response.requiresHostTrustConfirmation) {
        throw createHostTrustError(response.error || t('Review mail server authenticity before continuing.'), response.mailHostTrust);
      }
      if (response.error) throw new ApiError(response);
      return response.data ?? {};
    },
    onSuccess: (data, account) => {
      refreshAccounts();
      setPendingHostTrust(null);
      // The mailbox stays added whatever Exchange answers about its calendar.
      const ewsUrl = account.provider === 'exchange' && account.try_calendar_sync ? account.caldav_url.trim() : '';
      if (ewsUrl && data.account?.id) connectCalendar(data.account.id, t('Exchange calendar connected'), { ews_url: ewsUrl });

      const syncMsg = data?.syncInProgress
        ? data.message || t('Syncing emails in the background. First sync will take a long time.')
        : t('Account connected successfully');

      toast({
        title: t('✓ Account connected successfully'),
        description: syncMsg,
        duration: 10000,
      });
      if (data.calendarSync?.attempted) {
        if (data.calendarSync.success) {
          const count = data.calendarSync.calendars ?? 0;
          const server = data.calendarSync.server?.label;
          toast({
            title: t('Calendar connected'),
            description: server ? tn('{count} calendar on {server}. Events appear as the first sync finishes.', '{count} calendars on {server}. Events appear as the first sync finishes.', count, { server })
              : tn('{count} calendar. Events appear as the first sync finishes.', '{count} calendars. Events appear as the first sync finishes.', count),
          });
        } else if (data.calendarSync.code === 'POLICY_FORBIDS') {
          // The mail account is in; a rule (accounts.add) refused the calendar at its final check.
          toast({
            title: t('Mail account added; its calendar wasn\'t connected'),
            description: data.calendarSync.warning || t('Your administrator does not allow adding accounts.'),
            variant: 'destructive',
            duration: 10000,
          });
        } else {
          toast({
            title: t('Mail connected, calendar not connected'),
            description: t('{warning} You can change this later in the account settings.', { warning: data.calendarSync.warning || t('The calendar server was not found.') }),
            variant: 'destructive',
            duration: 10000,
          });
        }
      }

      setIsOpen(false);
      setAccountForm(initialAccountForm);
    },
    onError: (error: Error, variables) => {
      if (isHostTrustError(error)) {
        setPendingHostTrust({ mode: 'add', account: variables, trust: error.mailHostTrust! });
        return;
      }
      // A rule set while the login was being tested (403 POLICY_FORBIDS naming the policy): the reason
      // stays in the dialog and the rules are read again, so the form takes the forced value for the next try.
      if (hasCode(error, 'POLICY_FORBIDS') && ['mail.mode.new_accounts', 'mail.provider_delete'].includes(String((error.details as { policy?: unknown } | undefined)?.policy))) {
        void queryClient.invalidateQueries({ queryKey: policiesQueryKey });
      }
      setSaveError(error.message);
      toast({
        title: t('Failed to add mail account'),
        description: error.message,
        variant: 'destructive',
        duration: 8000,
      });
    },
  });

  const updateAccount = useMutation({
    mutationFn: async ({ id, ...data }: { id: string; is_active?: boolean; confirm_address?: string; sync_mode_confirmed?: boolean } & Partial<AccountFormState> & HostTrustFields) => {
      const response = await api.put(`/mail/accounts/${id}`, {
        ...data,
        encrypted_password: data.password || undefined,
      });
      if (response.status === 400 && response.requires_confirmation === true) {
        throw Object.assign(new Error(response.error || t('Type the account address to confirm this change.')), { requiresConfirmation: true });
      }
      if (response.status === 409 && response.requiresHostTrustConfirmation) {
        throw createHostTrustError(response.error || t('Review mail server authenticity before continuing.'), response.mailHostTrust);
      }
      if (response.error) throw new ApiError(response);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mail-accounts'] });
      // A new password or a disconnect also resumes or pauses the linked calendar.
      queryClient.invalidateQueries({ queryKey: ['mail-calendar'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-accounts'] });
      setPendingHostTrust(null);
      toast({ title: t('✓ Account updated successfully') });
      resetForm();
      setIsOpen(false);
    },
    onError: (error: Error, variables) => {
      if (isHostTrustError(error)) {
        setPendingHostTrust({ mode: 'edit', accountId: variables.id, account: { ...accountForm, ...variables }, trust: error.mailHostTrust! });
        return;
      }
      // Keep every edit; show the reason next to the confirmation it needs.
      setSaveError(error.message);
      if (isConfirmationError(error)) setServerRequiresConfirmation(true);
      // Changed meanwhile (409): nothing was written; the account and its calendar are read again, the edits stay.
      if (hasCode(error, ACCOUNT_CHANGED)) { queryClient.invalidateQueries({ queryKey: ['mail-accounts'] }); queryClient.invalidateQueries({ queryKey: ['mail-calendar'] }); }
      toast({
        title: t('Failed to update account'),
        description: error.message,
        variant: 'destructive'
      });
    },
  });

  const resetForm = () => {
    setEditingAccount(null);
    setAccountForm(initialAccountForm);
    setPendingHostTrust(null);
    setTypedAddress('');
    setServerRequiresConfirmation(false);
    setSaveError(null);
  };

  const onOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) { resetForm(); signIn.cancel(); }
  };

  /** Mode and window edits invalidate an earlier typed confirmation: the counts it confirmed may differ. */
  const changeModeChoice = (patch: Partial<Pick<AccountFormState, 'sync_mode' | 'sync_window_days' | 'trash_window_days' | 'delete_emails_on_server'>>) => {
    setAccountForm(form => ({ ...form, ...patch }));
    if (patch.sync_mode !== undefined || patch.sync_window_days !== undefined || patch.trash_window_days !== undefined) {
      setTypedAddress('');
      setServerRequiresConfirmation(false);
      setSaveError(null);
    }
  };

  // Sent with every confirmed change; the API requires it to switch to Sync.
  const confirmation = () => modeReview.requiresAddress && modeReview.addressOk
    ? { confirm_address: typedAddress.trim(), ...(modeReview.switchingToSync || serverRequiresConfirmation ? { sync_mode_confirmed: true } : {}) }
    : {};

  const changeProvider = (provider: string) => {
    // A sign-in under way or refused belongs to the provider it was started for.
    signIn.cancel();
    const providerConfig = mailProviders.find(p => p.value === provider);
    setAccountForm({
      ...accountForm,
      provider,
      imap_host: providerConfig?.imapHost || '',
      smtp_host: providerConfig?.smtpHost || '',
      imap_port: providerConfig?.imapPort || 993,
      smtp_port: providerConfig?.smtpPort || 587,
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { display_name, sync_fetch_limit, sync_mode, sync_window_days, trash_window_days, delete_emails_on_server, try_calendar_sync } = accountForm;
    if (editingAccount) {
      if (modeReview.blocked) return;
      setSaveError(null);
      // A signed-in mailbox's address and login are its provider's: only what the person chooses is sent, and it reconnects by signing in.
      if (signInProvider(editingAccount.provider)) updateAccount.mutate({ id: editingAccount.id, display_name, sync_fetch_limit, sync_mode, sync_window_days, trash_window_days, delete_emails_on_server, ...confirmation() });
      else updateAccount.mutate({ id: editingAccount.id, ...accountForm, ...confirmation(),
        ...(reconnects(editingAccount, accountForm.password) ? { is_active: true } : {}) });
    } else if (signInProvider(accountForm.provider)) {
      setSaveError(null);
      void signIn.start(signInProvider(accountForm.provider)!, { display_name: display_name.trim() || undefined, sync_mode, sync_window_days, trash_window_days, delete_emails_on_server, try_calendar_sync, time_zone: browserTimeZone() });
    } else {
      addAccount.mutate(accountForm);
    }
  };

  const confirmHostTrust = () => {
    if (!pendingHostTrust) return;
    // The account trusts exactly the certificates shown in the confirmation.
    const trusted = {
      accept_host_trust: true,
      trusted_imap_fingerprint256: pendingHostTrust.trust.certificates.imap?.fingerprint256 ?? null,
      trusted_smtp_fingerprint256: pendingHostTrust.trust.certificates.smtp?.fingerprint256 ?? null,
    };
    if (pendingHostTrust.mode === 'edit' && pendingHostTrust.accountId) {
      updateAccount.mutate({
        id: pendingHostTrust.accountId,
        ...pendingHostTrust.account,
        ...confirmation(),
        ...trusted,
      });
    } else {
      addAccount.mutate({
        ...pendingHostTrust.account,
        ...trusted,
      });
    }
    setPendingHostTrust(null);
  };

  const startEdit = (account: MailAccount) => {
    setEditingAccount(account);
    setAccountForm({
      email_address: account.email_address,
      display_name: account.display_name || '',
      provider: account.provider,
      username: account.username || account.email_address,
      password: '',
      imap_host: account.imap_host || '',
      smtp_host: account.smtp_host || '',
      imap_port: account.imap_port || 993,
      smtp_port: account.smtp_port || 587,
      sync_fetch_limit: account.sync_fetch_limit || 'all',
      sync_mode: account.sync_mode || 'download',
      sync_window_days: accountSyncWindow(account),
      trash_window_days: accountTrashWindow(account),
      delete_emails_on_server: account.delete_emails_on_server === true,
      try_calendar_sync: false,
      caldav_url: '',
    });
    setTypedAddress('');
    setServerRequiresConfirmation(false);
    setSaveError(null);
    setIsOpen(true);
  };

  return {
    isOpen, onOpenChange, openAdd: () => setIsOpen(true), close: () => { setIsOpen(false); signIn.cancel(); },
    editingAccount, startEdit, accountForm, setAccountForm, changeProvider, submit,
    pendingHostTrust, confirmHostTrust, denyHostTrust: () => setPendingHostTrust(null),
    isSaving: addAccount.isPending || updateAccount.isPending,
    signIn,
    /** Signs a mailbox in at its provider again, or a password account at the provider of its mail server; `calendar` turns its calendar on afterwards. */
    signInAgain: (account: MailAccount, calendar = false) => {
      const provider = signInProvider(account.provider) ?? convertibleTo(account);
      if (provider) void signIn.start(provider, { account_id: account.id }, calendar);
    },
    changeModeChoice, modeReview, typedAddress, setTypedAddress, saveError,
  };
}

export type MailAccountEditor = ReturnType<typeof useMailAccountEditor>;
