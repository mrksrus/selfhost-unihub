import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { useBinActions } from '@/hooks/use-bin-actions';
import { ACCOUNT_CHANGED, hasCode } from '@/lib/api-error';
import { policiesQueryKey } from '@/lib/policies-api';
import {
  browserTimeZone, calendarApi, calendarQueryKeys, invalidateCalendarQueries,
  type CalendarAccount, type CalendarCalendar, type CalendarProvider,
} from '@/lib/calendar-api';
import { t, tn } from '@/i18n';

export interface NewCalendarAccount {
  provider: CalendarProvider;
  account_email: string;
  display_name: string;
  username: string;
  password: string;
  url: string;
}

const EMPTY_ACCOUNTS: CalendarAccount[] = [];
const EMPTY_CALENDARS: CalendarCalendar[] = [];

/** Calendar accounts and calendars: what they are, and every change to them. */
export function useCalendarAccounts() {
  const client = useQueryClient();
  const { toast } = useToast();
  const bin = useBinActions('calendar');
  const refresh = () => { void invalidateCalendarQueries(client); };
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });
  // 409 ACCOUNT_CHANGED wrote nothing: the server's sentence, and the accounts read again.
  const failedOrChanged = (title: string) => (error: Error) => { if (hasCode(error, ACCOUNT_CHANGED)) refresh(); failed(title)(error); };

  const accountsQuery = useQuery({ queryKey: calendarQueryKeys.accounts, queryFn: ({ signal }) => calendarApi.fetchAccounts(signal) });
  const calendarsQuery = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal) });

  const createAccount = useMutation({
    mutationFn: (form: NewCalendarAccount) => calendarApi.createAccount({
      provider: form.provider,
      account_email: form.provider === 'ics' ? null : form.account_email.trim() || null,
      display_name: form.display_name.trim() || null,
      ...(form.provider === 'caldav' ? { username: form.username.trim() || form.account_email.trim(), password: form.password } : {}),
      ...(form.provider !== 'local' ? { url: form.url.trim() || null, time_zone: browserTimeZone() } : {}),
    }),
    onSuccess: (data) => {
      refresh();
      const count = data.calendars?.length;
      toast({
        title: data.account.provider === 'local' ? t('Calendar account created') : t('Calendar connected'),
        description: data.account.provider === 'local' ? undefined
          : [count !== undefined && (data.server?.label ? tn('{count} calendar on {label}.', '{count} calendars on {label}.', count, { label: data.server.label }) : tn('{count} calendar.', '{count} calendars.', count)),
            t('Events appear as the first sync finishes.')].filter(Boolean).join(' '),
      });
    },
    onError: error => {
      // accounts.add refused at the final check (403): the rules are read again, so the add control greys out with its reason.
      if (hasCode(error, 'POLICY_FORBIDS')) void client.invalidateQueries({ queryKey: policiesQueryKey });
      failed(t('Could not add the calendar account'))(error);
    },
  });

  const deleteAccount = useMutation({
    mutationFn: (id: string) => calendarApi.deleteAccount(id),
    onSuccess: () => { refresh(); toast({ title: t('Account removed') }); },
    onError: failedOrChanged(t('Could not remove the account')),
  });

  const syncAccount = useMutation({
    mutationFn: (id: string) => calendarApi.syncAccount(id),
    onSettled: refresh,
    onError: failed(t('Calendar sync failed')),
  });

  const setAccountActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => calendarApi.updateAccount(id, { is_active: active }),
    onSuccess: (account) => {
      refresh();
      void client.invalidateQueries({ queryKey: ['mail-calendar'] });
      toast({ title: account.is_active ? t('Sync resumed') : t('Sync paused') });
    },
    // A Microsoft 365 or Exchange calendar has no password of its own to enter: it syncs with its mailbox's login.
    onError: (error: Error, { id }) => {
      const provider = hasCode(error, 'CALDAV_NO_PASSWORD') ? accountsQuery.data?.find(account => account.id === id)?.provider : null;
      if (provider === 'graph') toast({ title: t('Could not resume sync'), description: t('A Microsoft 365 calendar syncs with its mailbox\'s sign-in. Connect the mailbox again in Mail, then turn its calendar on there.'), variant: 'destructive' });
      else if (provider === 'ews') toast({ title: t('Could not resume sync'), description: t('Enter the mailbox\'s password in its mail account.'), variant: 'destructive' });
      else failedOrChanged(t('Could not change sync'))(error);
    },
  });

  const createCalendar = useMutation({
    mutationFn: (form: { account_id: string; name: string; color: string; auto_todo_enabled: boolean }) =>
      calendarApi.createCalendar({ ...form, name: form.name.trim() }),
    onSuccess: () => { refresh(); toast({ title: t('Calendar created') }); },
    onError: failed(t('Could not create the calendar')),
  });

  const updateCalendar = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Pick<CalendarCalendar, 'is_visible' | 'auto_todo_enabled'> & { color: string | null }> }) =>
      calendarApi.updateCalendar(id, data),
    onSuccess: refresh,
    onError: failed(t('Could not update the calendar')),
  });

  const deleteCalendar = useMutation({
    mutationFn: (id: string) => calendarApi.deleteCalendar(id),
    // The calendar and its events wait in the bin as one group; the notice offers Undo.
    onSuccess: binItemIds => { refresh(); bin.movedToBin(t('The calendar with its events'), binItemIds); },
    onError: failed(t('Could not delete the calendar')),
  });

  return {
    accountsQuery, calendarsQuery,
    accounts: accountsQuery.data ?? EMPTY_ACCOUNTS,
    calendars: calendarsQuery.data ?? EMPTY_CALENDARS,
    createAccount, deleteAccount, syncAccount, setAccountActive, createCalendar, updateCalendar, deleteCalendar,
  };
}

export type CalendarAccounts = ReturnType<typeof useCalendarAccounts>;
