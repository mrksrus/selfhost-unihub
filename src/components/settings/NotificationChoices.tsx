import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ROW_LINK } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';
import { useUserTimezone } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import { useCalendarSettings, useMailAccountSettings, useUserSettings } from '@/hooks/use-settings';
import { useMailAccountFolders, useMailAccounts } from '@/hooks/use-mail-queries';
import type { MailAccount } from '@/lib/mail-api';
import { folderRef, refersTo, toggleFolder } from '@/lib/notification-folders';
import { calendarApi, calendarQueryKeys } from '@/lib/calendar-api';
import { DEFAULT_CALENDAR_SETTINGS, DEFAULT_MAIL_ACCOUNT_SETTINGS, defaultsResolved, settingValues, type MailAccountSettings, type MailAccountSettingValues, type NotificationFolderRef, type UserSettingValues } from '@/lib/settings-api';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON, allowedByFloor, policyReason } from '@/components/settings/setting-policy';
import { folderName } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';
import { settingsHref } from '@/components/settings/settings-sections';

// What is announced, per mail account and per calendar (F6). The server
// applies every choice here before a notification leaves it; the page only
// reflects them.

const MAIL_DETAIL: { value: MailAccountSettingValues['notify_detail']; label: string }[] = [
  { value: 'full', label: t('Sender and subject') },
  { value: 'sender', label: t('Sender only') },
  { value: 'none', label: t('Nothing, just “New email”') },
];
const MAIL_DETAIL_ORDER = MAIL_DETAIL.map(option => option.value);
const REMINDER_DETAIL: { value: UserSettingValues['reminder_notification_detail']; label: string }[] = [
  { value: 'full', label: t('Title and time') },
  { value: 'none', label: t('Nothing, just “Event reminder”') },
];
const REMINDER_DETAIL_ORDER = REMINDER_DETAIL.map(option => option.value);
// Quiet hours are stored as minutes after midnight; the field shows HH:MM.
const clockTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const minutesOf = (time: string) => /^\d{2}:\d{2}$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;
const SERVER_NOTE = t('The server applies these choices before a notification leaves it.');
const ACCOUNT_NOTE = t('Saved with your account, so every device follows.');

export function NotificationChoices() {
  const { isEnabled } = useModules();
  return (
    <>
      {isEnabled('mail') && <MailNotificationChoices />}
      {isEnabled('calendar') && <CalendarNotificationChoices />}
    </>
  );
}

function MailNotificationChoices() {
  const accountsQuery = useMailAccounts();
  const accounts = (accountsQuery.data ?? []).filter(account => account.is_active && !account.disconnected_at);
  const { accounts: settings, change, unavailable, error, refetch, refetching } = useMailAccountSettings();
  return (
    <SettingsSection title={t('New mail')} description={t('For each mail account. {accountNote} {serverNote}', { accountNote: ACCOUNT_NOTE, serverNote: SERVER_NOTE })}>
      {accountsQuery.isLoading && <SettingsBlock><LoadingState compact label={t('Loading accounts…')} /></SettingsBlock>}
      {accountsQuery.error && <SettingsBlock><ErrorState title={t('Could not load the mail accounts')} error={accountsQuery.error} onRetry={() => void accountsQuery.refetch()} retrying={accountsQuery.isFetching} /></SettingsBlock>}
      {error && <SettingsBlock><ErrorState title={t('Could not load the mail notification settings')} error={error} onRetry={refetch} retrying={refetching} /></SettingsBlock>}
      {accountsQuery.isSuccess && accounts.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Add a mail account to choose what it announces.')}</p></SettingsBlock>}
      {accounts.map(account => (
        <AccountNotifications key={account.id} account={account} unavailable={unavailable}
          settings={settings[account.id] ?? defaultsResolved(DEFAULT_MAIL_ACCOUNT_SETTINGS)} change={patch => change(account.id, patch)} />
      ))}
    </SettingsSection>
  );
}

/**
 * One account's rows under its address; a group, so the same labels can repeat
 * per account. Each account is a block of its own tone inside the card, so one
 * account's rows are told from the next in every look and accent.
 */
function AccountNotifications({ account, settings, unavailable, change }: {
  account: MailAccount; settings: MailAccountSettings; unavailable: boolean; change: (patch: Partial<MailAccountSettingValues>) => void;
}) {
  const values = settingValues(settings);
  const id = (key: string) => `notify-${key}-${account.id}`;
  const disabled = (key: keyof MailAccountSettingValues) => unavailable || settings[key].locked;
  const lock = (key: keyof MailAccountSettingValues) => settings[key].locked ? ADMIN_REASON : undefined;
  return (
    <div role="group" aria-labelledby={id('title')} className="m-1.5 rounded-row bg-muted/50 py-1.5">
      <h3 id={id('title')} className="px-3.5 pt-2 text-sm font-semibold">{account.email_address}</h3>
      {account.display_name && <p className="mt-0.5 px-3.5 text-sm text-muted-foreground">{account.display_name}</p>}
      <SettingsRow label={t('Notifications')} description={t('New mail in this account.')} htmlFor={id('enabled')} lock={lock('notify_enabled')}>
        <Switch id={id('enabled')} checked={values.notify_enabled} disabled={disabled('notify_enabled')} onCheckedChange={checked => change({ notify_enabled: checked })} />
      </SettingsRow>
      {/* Off hides the details, except those an administrator fixed: their reason stays in view. */}
      {(values.notify_enabled || [settings.notify_folder_mode, settings.notify_folders, settings.notify_detail].some(setting => policyReason<unknown>(setting))) && (
        <>
          <SettingsRow label={t('Folders')} description={t('Which folders announce new mail.')} htmlFor={id('mode')} lock={lock('notify_folder_mode')}>
            <Select value={values.notify_folder_mode} disabled={disabled('notify_folder_mode')} onValueChange={value => change({ notify_folder_mode: value as MailAccountSettingValues['notify_folder_mode'] })}>
              <SelectTrigger id={id('mode')} className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="except">{t('All folders except')}</SelectItem>
                <SelectItem value="only">{t('Only these folders')}</SelectItem>
              </SelectContent>
            </Select>
          </SettingsRow>
          <FolderPicker account={account} mode={values.notify_folder_mode} refs={values.notify_folders} disabled={disabled('notify_folders')} lock={lock('notify_folders')}
            onChange={notify_folders => change({ notify_folders })} />
          <SettingsRow label={t('What it shows')} description={t('The sender and subject, the sender, or only that mail arrived.')} htmlFor={id('detail')} lock={policyReason(settings.notify_detail)}>
            <Select value={values.notify_detail} disabled={disabled('notify_detail')} onValueChange={value => change({ notify_detail: value as MailAccountSettingValues['notify_detail'] })}>
              <SelectTrigger id={id('detail')} className="w-full sm:w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MAIL_DETAIL.map(option => (
                  <SelectItem key={option.value} value={option.value} disabled={!allowedByFloor(settings.notify_detail, MAIL_DETAIL_ORDER, option.value)}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow label={t('Quiet hours')} description={t('No notifications from this account during these hours. The mail still arrives.')} htmlFor={id('quiet')} lock={lock('quiet_hours_enabled')}>
            <Switch id={id('quiet')} checked={values.quiet_hours_enabled} disabled={disabled('quiet_hours_enabled')} onCheckedChange={checked => change({ quiet_hours_enabled: checked })} />
          </SettingsRow>
          {values.quiet_hours_enabled && <QuietHours id={id} values={values} disabled={disabled('quiet_hours_start') || disabled('quiet_hours_end')} change={change} />}
        </>
      )}
    </div>
  );
}

/** The start and end of the quiet hours, in the time zone the server uses for the person. */
function QuietHours({ id, values, disabled, change }: {
  id: (key: string) => string; values: MailAccountSettingValues; disabled: boolean; change: (patch: Partial<MailAccountSettingValues>) => void;
}) {
  const timezone = useUserTimezone();
  const field = (key: 'quiet_hours_start' | 'quiet_hours_end', label: string) => (
    <Input id={id(key)} type="time" aria-label={label} className="w-32" value={clockTime(values[key])} disabled={disabled}
      onChange={event => { const minutes = minutesOf(event.target.value); if (minutes !== null) change({ [key]: minutes }); }} />
  );
  return (
    <SettingsRow label={t('From and until')} htmlFor={id('quiet_hours_start')}
      description={timezone
        ? t('In your time zone, {timezone}. An end before the start runs over midnight.', { timezone })
        : rich('The server keeps your quiet hours in its own time zone until you choose yours under <a>Profile</a>. An end before the start runs over midnight.', { a: text => <Link className={cn(ROW_LINK, 'underline')} to={settingsHref('account')}>{text}</Link> })}>
      {field('quiet_hours_start', t('Quiet hours start'))}
      <span className="text-sm text-muted-foreground">{t('to')}</span>
      {field('quiet_hours_end', t('Quiet hours end'))}
    </SettingsRow>
  );
}

/** The account's folders as checkboxes; a system folder is stored by its role, another by its id. */
function FolderPicker({ account, mode, refs, disabled, lock, onChange }: {
  account: MailAccount; mode: MailAccountSettingValues['notify_folder_mode']; refs: NotificationFolderRef[]; disabled: boolean; lock?: string;
  onChange: (refs: NotificationFolderRef[]) => void;
}) {
  const folders = useMailAccountFolders(account.id);
  const listed = (folders.data ?? []).filter(folder => folderRef(folder));
  const label = mode === 'only' ? t('Announced folders') : t('Quiet folders');
  if (folders.isLoading) return <SettingsBlock><LoadingState compact label={t('Loading folders…')} /></SettingsBlock>;
  if (folders.error) return <SettingsBlock><ErrorState title={t('Could not load the folders')} error={folders.error} onRetry={() => void folders.refetch()} retrying={folders.isFetching} /></SettingsBlock>;
  return (
    <SettingsRow label={label} description={mode === 'only' ? t('New mail in a ticked folder is announced.') : t('New mail in a ticked folder is not announced.')} lock={lock} stack>
      <div role="group" aria-label={label} className="grid w-full grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 touch:gap-y-4">
        {listed.map(folder => (
          <label key={folder.id} className="flex min-h-6 min-w-0 cursor-pointer items-center gap-2 text-sm touch:min-h-11">
            <Checkbox checked={refs.some(ref => refersTo(ref, folder))} disabled={disabled} onCheckedChange={checked => onChange(toggleFolder(refs, folder, checked === true))} />
            <span className="truncate" title={folderName(folder)}>{folderName(folder)}</span>
          </label>
        ))}
      </div>
    </SettingsRow>
  );
}

function CalendarNotificationChoices() {
  const { settings, values, change, unavailable } = useUserSettings();
  const calendars = useQuery({ queryKey: calendarQueryKeys.calendars, queryFn: ({ signal }) => calendarApi.fetchCalendars(signal) });
  const { calendars: calendarSettings, change: changeCalendar, unavailable: calendarsUnavailable, error, refetch, refetching } = useCalendarSettings();
  const detail = settings.reminder_notification_detail;
  return (
    <SettingsSection title={t('Reminders')} description={t('Event and task reminders, and new items in shared calendars. {accountNote} {serverNote}', { accountNote: ACCOUNT_NOTE, serverNote: SERVER_NOTE })}>
      <SettingsRow label={t('What a reminder shows')} description={t('The title and time, or only that a reminder is due.')} htmlFor="reminder-detail" lock={policyReason(detail)}>
        <Select value={values.reminder_notification_detail} disabled={unavailable || detail.locked}
          onValueChange={value => change({ reminder_notification_detail: value as UserSettingValues['reminder_notification_detail'] })}>
          <SelectTrigger id="reminder-detail" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            {REMINDER_DETAIL.map(option => (
              <SelectItem key={option.value} value={option.value} disabled={!allowedByFloor(detail, REMINDER_DETAIL_ORDER, option.value)}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      {error && <SettingsBlock><ErrorState title={t('Could not load the calendar notification settings')} error={error} onRetry={refetch} retrying={refetching} /></SettingsBlock>}
      {calendars.isLoading && <SettingsBlock><LoadingState compact label={t('Loading calendars…')} /></SettingsBlock>}
      {calendars.error && <SettingsBlock><ErrorState title={t('Could not load the calendars')} error={calendars.error} onRetry={() => void calendars.refetch()} retrying={calendars.isFetching} /></SettingsBlock>}
      {(calendars.data ?? []).map(calendar => {
        const setting = (calendarSettings[calendar.id] ?? defaultsResolved(DEFAULT_CALENDAR_SETTINGS)).notify_enabled;
        return (
          <SettingsRow key={calendar.id} htmlFor={`notify-calendar-${calendar.id}`} lock={setting.locked ? ADMIN_REASON : undefined}
            label={<span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />{calendar.name}</span>}
            description={calendar.account_display_name || calendar.account_email || undefined}>
            <Switch id={`notify-calendar-${calendar.id}`} checked={setting.value} disabled={calendarsUnavailable || setting.locked}
              onCheckedChange={checked => changeCalendar(calendar.id, { notify_enabled: checked })} />
          </SettingsRow>
        );
      })}
    </SettingsSection>
  );
}
