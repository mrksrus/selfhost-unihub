import type { CalendarSettingValues, DeviceSettingValues, MailAccountSettingValues, ResolvedSettings, UserSettingValues } from '../../api/src/contracts/settings';

// The registry's defaults (api/src/services/settings-registry.ts, kept equal
// by settings-registry-parity.test.ts), shown until the account's settings load.
export const DEFAULT_USER_SETTINGS: UserSettingValues = {
  email_link_behavior: 'internal',
  default_start_page: 'mail',
  default_mail_account_id: '',
  accent_color: 'blue',
  week_start: 'monday',
  calendar_return: 'today',
  calendar_return_after: 15,
  default_event_reminder: 0,
  default_event_length: 60,
  default_task_list_id: '',
  default_calendar_id: '',
  reminder_notification_detail: 'full',
  compose_format: 'rich',
  compose_format_switch: false,
  compose_templates: false,
  compose_scheduled_send: false,
  compose_send_delay: 0,
  reading_format: 'theme',
  mail_remote_images: 'except_trackers',
  mail_threaded_view: false,
  mail_preview_lines: 1,
  mail_mark_read: 'open',
  snooze_choices: ['1h', '1d', '1w'],
  snoozed_messages: 'hide',
  mail_swipe_left: 'read',
  mail_swipe_right: 'delete',
  bin_retention: '30',
  contacts_phone_books_off: [],
  chat_presence: true,
  chat_read_receipts: true,
  chat_notification_detail: 'full',
  language: 'auto',
  language_seen: 'en',
};
export const DEFAULT_MAIL_ACCOUNT_SETTINGS: MailAccountSettingValues = {
  notify_enabled: true,
  notify_folder_mode: 'except',
  notify_folders: ['role:junk', 'role:sent', 'role:drafts', 'role:trash', 'role:archive'],
  notify_detail: 'full',
  quiet_hours_enabled: false,
  quiet_hours_start: 1320,
  quiet_hours_end: 420,
  pinned_folders: [],
  smime_sign: false,
};
export const DEFAULT_CALENDAR_SETTINGS: CalendarSettingValues = { notify_enabled: true };
/** This device's settings before they load: no calendar layout, the app lock off. */
export const DEFAULT_DEVICE_SETTINGS: DeviceSettingValues = { calendar_layout: [], app_lock_scope: [], app_lock_relock_after: '60', app_lock_on_device_lock: true };

/** Resolved settings for values only known by default (before loading, or offline). */
export function defaultsResolved<T extends object>(values: T): ResolvedSettings<T> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, source: 'default', locked: false }])) as ResolvedSettings<T>;
}

/** The plain values of resolved settings. */
export function settingValues<T extends object>(settings: ResolvedSettings<T>): T {
  return Object.fromEntries(Object.entries(settings).map(([key, setting]) => [key, (setting as { value: unknown }).value])) as T;
}
