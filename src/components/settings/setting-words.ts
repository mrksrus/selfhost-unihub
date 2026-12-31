// What each setting is called and how its values read: the settings pages and
// the Activity log name them from here. Every setting of the registry has its
// entry; the type demands it, and a word for each choice.
import type { SettingScope, SettingValuesByScope } from '../../../api/src/contracts/settings';
import { AREA_LABELS, RELOCK_LABELS } from '@/components/app-lock/area-names';
import { ACCENTS, type AccentId } from '@/lib/accent';
import { BIN_RETENTIONS, type BinRetention } from '@/lib/bin-api';
import { EVENT_LENGTHS, REMINDER_OPTIONS } from '@/lib/calendar-api';
import { MAIL_WINDOW_CHOICES } from '@/lib/mail-api';
import { sendDelayLabel } from '@/lib/mail-times';
import { PAGE_CATALOG } from '@/lib/modules';
import { t, tc, tn } from '@/i18n';

interface Name {
  label: string;
  /** The heading it stands under on its page, for a label that says too little without it. */
  within?: string;
}
// A choice has a word per value, a number a function; a switch, a list and a reference need none.
type Words<V> = Name & ([V] extends [boolean | readonly unknown[]] ? unknown
  : [V] extends [string] ? (string extends V ? unknown : { values: Readonly<Record<V, string>> })
  : { value: (value: V) => string });

const minutes = (count: number) => tn('{count} minute', '{count} minutes', count);
/** Quiet hours are stored as minutes after midnight and read as HH:MM. */
export const clockTime = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const mailWindow = (days: number | null, all: string) => days === null ? all : MAIL_WINDOW_CHOICES.find(choice => choice.value === days)?.label ?? tn('{count} day', '{count} days', days);

const SWIPE = { read: t('Read or unread'), delete: t('Delete'), task: t('Add task') };

export const SETTING_WORDS: { readonly [S in SettingScope]: { readonly [K in keyof SettingValuesByScope[S]]: Words<SettingValuesByScope[S][K]> } } = {
  user: {
    email_link_behavior: { label: t('Email addresses'), values: { internal: t('Write in UniHub'), mailto: t('Open the device mail app') } },
    default_start_page: {
      label: t('Start page'),
      values: { mail: t('Mail'), calendar: t('Calendar'), todo: t('ToDo'), contacts: t('Contacts'), recordings: t('Recordings'), music: t('Music'), chat: t('Chat'), dashboard: t('Today') },
    },
    default_mail_account_id: { label: t('Send from') },
    accent_color: { label: t('Accent colour'), values: Object.fromEntries(ACCENTS.map(accent => [accent.id, accent.label])) as Record<AccentId, string> },
    week_start: { label: t('Week starts on'), values: { monday: t('Monday'), sunday: t('Sunday'), saturday: t('Saturday') } },
    calendar_return: { label: t('When you come back to Calendar'), values: { stay: t('Stay where I was'), period: t('Show this week'), today: t('Show today') } },
    calendar_return_after: { label: t('After'), within: t('When you come back to Calendar'), value: count => count === 0 ? t('Every time') : minutes(count) },
    default_event_reminder: { label: t('Reminder for new events'), value: before => before === null ? t('No reminder') : REMINDER_OPTIONS.find(option => option.value === before)?.label ?? minutes(before) },
    default_event_length: { label: t('Default length for new events'), value: count => EVENT_LENGTHS.find(length => length.minutes === count)?.label ?? minutes(count) },
    default_task_list_id: { label: t('New tasks go to') },
    default_calendar_id: { label: t('New events go to') },
    reminder_notification_detail: { label: t('What a reminder shows'), values: { full: t('Title and time'), none: t('Nothing, just “Event reminder”') } },
    compose_format: { label: t('Format'), within: t('Writing'), values: { rich: t('Formatted'), plain: t('Plain text') } },
    compose_format_switch: { label: t('Format switch') },
    compose_templates: { label: t('Templates') },
    compose_scheduled_send: { label: t('Send later') },
    compose_send_delay: { label: t('Send delay'), value: sendDelayLabel },
    reading_format: {
      label: t('Message appearance'),
      values: { theme: t('Match the app’s theme'), simplified: t('Simplified'), original: t('Original appearance'), auto: t('Decide per message') },
    },
    mail_remote_images: { label: t('Remote images'), values: { except_trackers: t('Load, except trackers'), allowed: t('Load all'), blocked: t('Block') } },
    mail_threaded_view: { label: t('Conversations') },
    mail_preview_lines: { label: t('Preview lines'), value: lines => lines === 0 ? tc('preview lines', 'None') : tn('{count} line', '{count} lines', lines) },
    mail_mark_read: { label: t('Mark messages as read'), values: { open: t('On open'), reply: t('On reply'), manual: t('Manual only') } },
    snooze_choices: { label: t('Snooze choices') },
    snoozed_messages: { label: t('Snoozed messages'), values: { hide: t('Hide until due'), keep: t('Keep in the folder') } },
    mail_swipe_left: { label: t('Swipe left'), values: SWIPE },
    mail_swipe_right: { label: t('Swipe right'), values: SWIPE },
    bin_retention: { label: t('Keep deleted items for'), values: Object.fromEntries(BIN_RETENTIONS.map(choice => [choice.value, choice.label])) as Record<BinRetention, string> },
    contacts_phone_books_off: { label: t('Address books on my phones') },
    chat_presence: { label: t('Show when I have UniHub open') },
    chat_read_receipts: { label: t('Read receipts') },
    chat_notification_detail: { label: t('What a notification shows'), within: t('Chat'), values: { full: t('Who it is from'), sender: t('Who it is from'), none: t('Nothing, just “New message”') } },
    // i18n-skip: each language by its own name
    language: { label: t('Language'), values: { auto: t('Same as this device'), en: 'English', de: 'Deutsch' } },
    // i18n-skip: each language by its own name
    language_seen: { label: t('Language last used'), values: { en: 'English', de: 'Deutsch' } },
  },
  mail_account: {
    notify_enabled: { label: t('Notifications') },
    notify_folder_mode: { label: t('Folders'), within: t('Notifications'), values: { except: t('All folders except'), only: t('Only these folders') } },
    notify_folders: { label: t('Announced folders') },
    notify_detail: { label: t('What it shows'), within: t('Notifications'), values: { full: t('Sender and subject'), sender: t('Sender only'), none: t('Nothing, just “New email”') } },
    quiet_hours_enabled: { label: t('Quiet hours') },
    quiet_hours_start: { label: t('Quiet hours start'), value: clockTime },
    quiet_hours_end: { label: t('Quiet hours end'), value: clockTime },
    pinned_folders: { label: t('Pinned folders') },
    smime_sign: { label: t('Sign new messages by default') },
  },
  calendar: { notify_enabled: { label: t('Notifications') } },
  device: {
    calendar_layout: { label: t('Calendar layout') },
    app_lock_scope: { label: t('Lock'), within: t('App lock') },
    app_lock_relock_after: { label: t('Ask again'), within: t('App lock'), values: RELOCK_LABELS },
    app_lock_on_device_lock: { label: t('Also when the phone is locked'), within: t('App lock') },
  },
};

type AnyWords = Name & { values?: Readonly<Record<string, string>>; value?: (value: never) => string };

// Saved outside the registry, by the scope the Activity log notes them under (api/src/services/activity.ts recordSettingsChange).
const OTHER_WORDS: Record<string, Record<string, AnyWords>> = {
  user: {
    module_order: { label: t('Order of the pages') },
    page_order: { label: t('Order of the pages') },
    ...Object.fromEntries(Object.entries(AREA_LABELS).flatMap(([id, label]) => [
      [`modules.${id}.enabled`, { label, within: t('Modules') }],
      [`modules.${id}.background`, { label: t('Background work'), within: label }],
      [`modules.${id}.visible`, { label: t('Show in navigation'), within: label }],
    ])),
    ...Object.fromEntries(PAGE_CATALOG.map(page => [`pages.${page.id}.visible`, { label: t('Show in navigation'), within: page.label }])),
  },
  mail_account: { signature: { label: t('Signature') } },
  mail_account_connection: {
    sync_mode: { label: t('Account mode'), values: { sync: t('Sync'), download: tc('account mode', 'Download') } },
    sync_window_days: { label: t('Keep mail from the last'), value: (days: number | null) => mailWindow(days, t('All mail')) },
    trash_window_days: { label: t('Trash & spam: keep the last'), value: (days: number | null) => mailWindow(days, tc('mail', 'All')) },
    email_address: { label: t('Email Address') },
    display_name: { label: t('Display Name') },
    username: { label: t('Username') },
    imap_host: { label: t('IMAP Server') },
    imap_port: { label: t('IMAP Port') },
    smtp_host: { label: t('SMTP Server') },
    smtp_port: { label: t('SMTP Port') },
    password: { label: t('Password') },
    is_active: { label: t('Connected') },
    delete_emails_on_server: { label: t('Delete emails on server after download') },
    sync_fetch_limit: { label: t('Messages per sync') },
    calendar: { label: t('Calendar') },
    caldav_url: { label: t('Calendar server address') },
    ews_url: { label: t('Exchange address') },
    shared: { label: t('Calendars of colleagues') },
    time_zone: { label: t('Time zone') },
  },
  calendar_connection: {
    account_email: { label: t('Email') },
    display_name: { label: t('Display name') },
    password: { label: t('Password') },
    is_active: { label: t('Sync') },
  },
};

/**
 * A setting as the Activity log names it, and a value of it as its page shows
 * it. A key no page knows (older or newer than this page) stays as stored, and
 * so does a value without a word (undefined).
 */
export function settingWords(scope: string, key: string): { label: string; value: (stored: unknown) => string | undefined } {
  const words: AnyWords | undefined = (SETTING_WORDS as Record<string, Record<string, AnyWords>>)[scope]?.[key] ?? OTHER_WORDS[scope]?.[key];
  if (!words) return { label: key, value: () => undefined };
  return {
    label: words.within ? `${words.within} › ${words.label}` : words.label,
    value: stored => words.values?.[String(stored)]
      ?? (words.value && (stored === null || typeof stored === 'number') ? words.value(stored as never) : undefined),
  };
}
