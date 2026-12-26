import type { SettingScope } from '../contracts/settings';
import type { BinMinimumRetention, PolicyKey, PolicyValues } from '../contracts/policies';
import type { AppLockArea } from '../contracts/devices';
import { msg, s, tr, type Lang } from '../i18n';

// The settings registry (F1): every option of every scope, with its type,
// default and, where an administrator may set a minimum, how strict each
// value is. Pure data, so the frontend's defaults can be checked against it;
// services/settings.ts stores, resolves and checks the values.

export type ReferenceTarget = 'mail_account' | 'calendar' | 'task_list';
export type Value = string | number | boolean | null | string[];
export type Kind =
  | { type: 'enum'; values: readonly string[] }
  | { type: 'boolean' }
  | { type: 'integer'; min: number; max: number; values?: readonly number[]; nullable?: boolean }
  // An id of one of the user's records ('' for none); checked when written
  // (settings.ts checkReference), remapped on restore by its target's id map.
  // A task_list is a calendar that can take tasks without a date.
  | { type: 'reference'; target: ReferenceTarget }
  | { type: 'list'; item: RegExp; maxItems: number; unique: true; allowed?: readonly string[] };

export interface Entry {
  scope: SettingScope;
  kind: Kind;
  default: Value;
  // Values from the most to the least detail (least to most strict). A key
  // with an order can have a floor: an unlocked policy then lets the person
  // choose only as strict or stricter. Without one, an unlocked policy is the
  // installation's default.
  strictness?: readonly string[];
  // A list whose strictness is containment: a value covering more is
  // stricter, and the stricter of two is their union (in the kind's allowed
  // order). `alone` covers every other item and stands alone (the app
  // lock's 'app'). Such a key can have a floor like one with an order.
  union?: Union;
}

export interface Union { alone: string }

const FOLDER_REF = /^(role:[a-z0-9_]{1,32}|folder:[0-9a-f-]{36})$/;
// The app lock (0.29): the whole app, or modules by the module catalog's ids
// (calendar is Calendar and ToDo, recordings is Recordings and Music).
const APP_LOCK_AREAS = ['app', 'mail', 'contacts', 'calendar', 'recordings', 'chat'] as const satisfies readonly AppLockArea[];
const APP_LOCK_SCOPE = { type: 'list', item: /^[a-z]{1,16}$/, maxItems: APP_LOCK_AREAS.length, unique: true, allowed: APP_LOCK_AREAS } as const satisfies Kind;
const APP_LOCK_UNION: Union = { alone: 'app' };
// Seconds in the background before the lock asks again, from the longest
// (least strict) to every time UniHub opens.
const RELOCK_AFTER = ['900', '300', '60', '0'] as const;
// The longest session after its sign-in, in days, from no limit to a day.
const SESSION_MAX_DAYS = ['none', '30', '14', '7', '1'] as const;
const SNOOZE_CHOICES =['1h', '3h', 'tomorrow', '1d', '2d', 'next_week', '1w', '2w', '1mo'] as const;

export const SETTINGS = {
  user: {
    email_link_behavior: { scope: 'user', kind: { type: 'enum', values: ['mailto', 'internal'] }, default: 'internal' },
    default_start_page: { scope: 'user', kind: { type: 'enum', values: ['mail', 'calendar', 'todo', 'contacts', 'recordings', 'music', 'chat', 'dashboard'] }, default: 'mail' },
    default_mail_account_id: { scope: 'user', kind: { type: 'reference', target: 'mail_account' }, default: '' },
    accent_color: { scope: 'user', kind: { type: 'enum', values: ['blue', 'indigo', 'violet', 'pink', 'teal', 'green'] }, default: 'blue' },
    week_start: { scope: 'user', kind: { type: 'enum', values: ['monday', 'sunday', 'saturday'] }, default: 'monday' },
    // What Calendar shows when it is opened again, and after how many minutes
    // out of sight (0: every time). The place itself stays on the device.
    calendar_return: { scope: 'user', kind: { type: 'enum', values: ['stay', 'period', 'today'] }, default: 'today' },
    calendar_return_after: { scope: 'user', kind: { type: 'integer', min: 0, max: 1440 }, default: 15 },
    // The event dialog's reminder choices (REMINDER_OPTIONS in src/lib/calendar-api.ts).
    default_event_reminder: { scope: 'user', kind: { type: 'integer', min: 0, max: 1440, values: [0, 5, 15, 30, 60, 120, 1440], nullable: true }, default: 0 },
    // Minutes a new event lasts; "all day" is chosen per event.
    default_event_length: { scope: 'user', kind: { type: 'integer', min: 1, max: 1440 }, default: 60 },
    // Where new tasks and events go (0.27); '' is UniHub's choice
    // (services/calendar.ts resolveCalendarDefaults).
    default_task_list_id: { scope: 'user', kind: { type: 'reference', target: 'task_list' }, default: '' },
    default_calendar_id: { scope: 'user', kind: { type: 'reference', target: 'calendar' }, default: '' },
    reminder_notification_detail: { scope: 'user', kind: { type: 'enum', values: ['full', 'none'] }, default: 'full', strictness: ['full', 'none'] },
    compose_format: { scope: 'user', kind: { type: 'enum', values: ['rich', 'plain'] }, default: 'rich' },
    compose_format_switch: { scope: 'user', kind: { type: 'boolean' }, default: false },
    compose_templates: { scope: 'user', kind: { type: 'boolean' }, default: false },
    compose_scheduled_send: { scope: 'user', kind: { type: 'boolean' }, default: false },
    // Seconds Send waits as a scheduled draft, so it can be undone; 0 sends at once.
    compose_send_delay: { scope: 'user', kind: { type: 'integer', min: 0, max: 900, values: [0, 30, 60, 300, 900] }, default: 0 },
    // 'theme' is the behaviour before 0.24: the reading view in the dark
    // theme, the original appearance in the light one (P-14).
    reading_format: { scope: 'user', kind: { type: 'enum', values: ['theme', 'simplified', 'original', 'auto'] }, default: 'theme' },
    // Remote images in a message, fetched through UniHub (mail-remote-images.ts); the reader can still change it per message.
    mail_remote_images: { scope: 'user', kind: { type: 'enum', values: ['blocked', 'except_trackers', 'allowed'] }, default: 'except_trackers' },
    mail_threaded_view: { scope: 'user', kind: { type: 'boolean' }, default: false },
    mail_preview_lines: { scope: 'user', kind: { type: 'integer', min: 0, max: 5 }, default: 1 },
    // Opening a message; a reply is marked on the server when it is sent (mail-send.ts markAnsweredRead).
    mail_mark_read: { scope: 'user', kind: { type: 'enum', values: ['open', 'reply', 'manual'] }, default: 'open' },
    snooze_choices: { scope: 'user', kind: { type: 'list', item: /^[a-z0-9_]{1,16}$/, maxItems: SNOOZE_CHOICES.length, unique: true, allowed: SNOOZE_CHOICES }, default: ['1h', '1d', '1w'] },
    // A view rule (mail-snooze.ts): which lists show a message while it is
    // snoozed. 'hide' is the behaviour before 0.25.
    snoozed_messages: { scope: 'user', kind: { type: 'enum', values: ['hide', 'keep'] }, default: 'hide' },
    // A swipe on a message in the phone's list; the person's habit, so it follows the account to every device.
    mail_swipe_left: { scope: 'user', kind: { type: 'enum', values: ['read', 'delete', 'task'] }, default: 'read' },
    mail_swipe_right: { scope: 'user', kind: { type: 'enum', values: ['read', 'delete', 'task'] }, default: 'delete' },
    // How long the bin keeps deleted items (services/bin.ts, D13; bin_retention).
    // Keeping longer is stricter, so an administrator's policy is a minimum;
    // while bin.delete is forbidden, BIN_MIN_RETENTION is one.
    bin_retention: { scope: 'user', kind: { type: 'enum', values: ['7', '30', '90', 'forever'] }, default: '30', strictness: ['7', '30', '90', 'forever'] },
    // The shared books (and `company`) the person keeps off their phones
    // (GET /api/address-books/phone); every other visible book goes there.
    contacts_phone_books_off: { scope: 'user', kind: { type: 'list', item: /^(company|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/, maxItems: 500, unique: true }, default: [] },
    // Chat: whether others see that UniHub is open, and whether they see that
    // their messages were read (chat.presence and chat.read_receipts can lock
    // them); how much a chat notification shows, floored by notifications.detail.
    chat_presence: { scope: 'user', kind: { type: 'boolean' }, default: true },
    chat_read_receipts: { scope: 'user', kind: { type: 'boolean' }, default: true },
    chat_notification_detail: { scope: 'user', kind: { type: 'enum', values: ['full', 'sender', 'none'] }, default: 'full', strictness: ['full', 'sender', 'none'] },
    // The language of the person's pages, notifications and mails; 'auto'
    // follows each device (its pages send their language, i18n/language.ts).
    language: { scope: 'user', kind: { type: 'enum', values: ['auto', 'en', 'de'] }, default: 'auto' },
    // Hidden: the language a device of the person last used with 'auto', for
    // pushes and mails. Until one is seen, the installation's default (an
    // unlocked installation row on this key, settings.ts setDefaultLanguage).
    language_seen: { scope: 'user', kind: { type: 'enum', values: ['en', 'de'] }, default: 'en' },
  },
  mail_account: {
    notify_enabled: { scope: 'mail_account', kind: { type: 'boolean' }, default: true },
    notify_folder_mode: { scope: 'mail_account', kind: { type: 'enum', values: ['except', 'only'] }, default: 'except' },
    // By role, so the default covers each account's own Junk folder too.
    notify_folders: { scope: 'mail_account', kind: { type: 'list', item: FOLDER_REF, maxItems: 100, unique: true }, default: ['role:junk', 'role:sent', 'role:drafts', 'role:trash', 'role:archive'] },
    notify_detail: { scope: 'mail_account', kind: { type: 'enum', values: ['full', 'sender', 'none'] }, default: 'full', strictness: ['full', 'sender', 'none'] },
    // Minutes after midnight in the person's time zone (services/notifications.ts mailLevel).
    quiet_hours_enabled: { scope: 'mail_account', kind: { type: 'boolean' }, default: false },
    quiet_hours_start: { scope: 'mail_account', kind: { type: 'integer', min: 0, max: 1439 }, default: 1320 },
    quiet_hours_end: { scope: 'mail_account', kind: { type: 'integer', min: 0, max: 1439 }, default: 420 },
    // The folders the person keeps above "More folders" in Mail, in their order; the folder list answers each folder's place.
    pinned_folders: { scope: 'mail_account', kind: { type: 'list', item: /^folder:[0-9a-f-]{36}$/, maxItems: 100, unique: true }, default: [] },
    // New messages from this account start signed (S/MIME), once it has a certificate that signs.
    smime_sign: { scope: 'mail_account', kind: { type: 'boolean' }, default: false },
  },
  calendar: {
    notify_enabled: { scope: 'calendar', kind: { type: 'boolean' }, default: true },
  },
  // One device of the person (F5): the app lock, kept with the device record
  // (device_settings) so the server can enforce a requirement and hide
  // notification content while the device is locked. Never in a backup.
  device: {
    // How Calendar is laid out on the device, kept here so another device of the person can copy it
    // (GET /api/calendar/layouts): one text of calendar ids per strip of the week, top to bottom,
    // and one starting "off:" with the calendars that are not ticked. [] is no layout yet.
    calendar_layout: { scope: 'device', kind: { type: 'list', item: /^(off:)?[0-9a-f-]{36}(,[0-9a-f-]{36}){0,255}$/, maxItems: 65, unique: true }, default: [] },
    app_lock_scope: { scope: 'device', kind: APP_LOCK_SCOPE, default: [], union: APP_LOCK_UNION },
    app_lock_relock_after: { scope: 'device', kind: { type: 'enum', values: RELOCK_AFTER }, default: '60', strictness: RELOCK_AFTER },
    app_lock_on_device_lock: { scope: 'device', kind: { type: 'boolean' }, default: true },
  },
} as const satisfies Record<SettingScope, Record<string, Entry>>;

// Data-safety policies (F13): rules on actions, not settings of a person.
// Each key's default allows what UniHub does today, so nothing changes until
// an administrator sets a policy (stored in setting_policies as
// policy.<key>). services/settings.ts resolves them; the boundary and the
// services refuse a forbidden action with POLICY_FORBIDS and the key's reason.
export interface PolicyEntry<V extends Value = Value> {
  kind: Kind;
  default: V;
  // Values from the least to the most strict, where the key has an order.
  strictness?: readonly string[];
  // A list key whose strictness is containment (Entry.union).
  union?: Union;
  // The values that refuse the action the key names.
  refuses: readonly V[];
  // A plain sentence for each value other than the default, shown beside a
  // greyed control and in the notice of the rules in force.
  reasons: Readonly<Record<string, string>>;
  // The sentence of a value `reasons` cannot list (a list key's); null for none.
  reasonOf?(value: V): string | null;
  // The key also refuses while this one does.
  impliedBy?: PolicyKey;
}

const ALLOWANCE: Kind = { type: 'enum', values: ['allowed', 'forbidden'] };
const allowance = (reason: string, impliedBy?: PolicyKey): PolicyEntry<'allowed' | 'forbidden'> => ({
  kind: ALLOWANCE, default: 'allowed', strictness: ['allowed', 'forbidden'], refuses: ['forbidden'], reasons: { forbidden: reason }, ...(impliedBy ? { impliedBy } : {}),
});

export const POLICIES: { readonly [K in PolicyKey]: PolicyEntry<PolicyValues[K]> } = {
  'mail.mode.download': allowance('Your administrator does not allow Download mode for mail accounts.'),
  'mail.mode.sync': allowance('Your administrator does not allow Sync mode for mail accounts.'),
  'mail.mode.new_accounts': {
    kind: { type: 'enum', values: ['user_choice', 'download', 'download_delete', 'sync'] }, default: 'user_choice', refuses: [],
    reasons: {
      download: s('New mail accounts use Download mode, as your administrator set.'),
      download_delete: s('New mail accounts use Download mode and delete downloaded mail at the provider, as your administrator set.'),
      sync: s('New mail accounts use Sync mode, as your administrator set.'),
    },
  },
  'mail.provider_delete': {
    kind: { type: 'enum', values: ['user_choice', 'forbidden', 'required'] }, default: 'user_choice', refuses: ['forbidden'],
    reasons: {
      forbidden: s('Your administrator does not allow deleting mail at the provider.'),
      required: s('New mail accounts delete downloaded mail at the provider, as your administrator requires.'),
    },
  },
  'data.export': allowance('Your administrator does not allow exporting your data.'),
  'accounts.add': allowance('Your administrator does not allow adding accounts.'),
  'accounts.remove': allowance('Your administrator does not allow removing accounts.'),
  'accounts.reset': allowance('Your administrator does not allow deleting UniHub\'s copy of an account\'s mail.'),
  // The administrator's path for a person (F13) is always there.
  'accounts.admin_manage': { kind: { type: 'enum', values: ['available'] }, default: 'available', refuses: [], reasons: {} },
  'account.delete': allowance('Your administrator does not allow deleting your UniHub account.'),
  'data.clear': allowance('Your administrator does not allow deleting data.', 'bin.delete'),
  'bin.delete': allowance('Your administrator does not allow deleting items from the bin for good.'),
  // The app lock (0.29). None refuses a route by name: the request boundary
  // refuses the locked parts to a device that does not report a lock
  // covering them (APP_LOCK_REQUIRED), and the first two become the floors
  // of each device's app_lock_scope and app_lock_relock_after
  // (services/settings.ts withAppLockFloor).
  'app_lock.required': { kind: APP_LOCK_SCOPE, default: [], union: APP_LOCK_UNION, refuses: [], reasons: {}, reasonOf: appLockRequiredReason },
  'app_lock.max_background': {
    kind: { type: 'enum', values: ['none', ...RELOCK_AFTER] }, default: 'none', strictness: ['none', ...RELOCK_AFTER], refuses: [],
    reasons: {
      900: s('Your administrator allows at most 15 minutes in the background before UniHub locks again.'),
      300: s('Your administrator allows at most 5 minutes in the background before UniHub locks again.'),
      60: s('Your administrator allows at most 1 minute in the background before UniHub locks again.'),
      0: s('Your administrator requires UniHub to lock every time you leave it.'),
    },
  },
  'app_lock.screenshots': { ...allowance('Your administrator does not allow screenshots in the UniHub app.'), refuses: [] },
  // Sign-in, modules, notifications, phone and offline (0.30). Registered
  // here with their values and reasons; the request boundary, the services
  // and the workers enforce them.
  'auth.two_factor': {
    kind: { type: 'enum', values: ['optional', 'required'] }, default: 'optional', strictness: ['optional', 'required'], refuses: ['required'],
    reasons: { required: s('Your administrator requires two-factor authentication.') },
  },
  'auth.password_min_length': {
    kind: { type: 'integer', min: 12, max: 20, values: [12, 14, 16, 20] }, default: 12, strictness: ['12', '14', '16', '20'], refuses: [],
    reasons: Object.fromEntries([14, 16, 20].map(length => [String(length), String(msg`Passwords need at least ${length} characters, as your administrator set.`)])),
  },
  // Off by default, read by services/password-reset.ts; no rule people are told about, so switching it shows nobody the rules notice.
  'auth.password_reset_email': { kind: ALLOWANCE, default: 'forbidden', strictness: ['allowed', 'forbidden'], refuses: [], reasons: {} },
  'auth.session_max_days': {
    kind: { type: 'enum', values: SESSION_MAX_DAYS }, default: 'none', strictness: SESSION_MAX_DAYS, refuses: [],
    reasons: {
      30: s('You sign in again at least every 30 days, as your administrator set.'),
      14: s('You sign in again at least every 14 days, as your administrator set.'),
      7: s('You sign in again at least every 7 days, as your administrator set.'),
      1: s('You sign in again every day, as your administrator set.'),
    },
  },
  'modules.mail': allowance('Your administrator turned Mail off.'),
  'modules.calendar': allowance('Your administrator turned Calendar and ToDo off.'),
  'modules.contacts': allowance('Your administrator turned Contacts off.'),
  'modules.recordings': allowance('Your administrator turned Recordings and Music off.'),
  'modules.chat': allowance('Your administrator turned Chat off.'),
  'pages.music': allowance('Your administrator turned the Music page off.'),
  // Lock the person's chat_presence or chat_read_receipts on or off. Neither
  // value is stricter, so a group's holds only when the person's groups agree.
  'chat.presence': {
    kind: { type: 'enum', values: ['user_choice', 'on', 'off'] }, default: 'user_choice', refuses: [],
    reasons: { on: s('Your administrator keeps presence on: people you chat with see when UniHub is open.'), off: s('Your administrator turned presence off.') },
  },
  'chat.read_receipts': {
    kind: { type: 'enum', values: ['user_choice', 'on', 'off'] }, default: 'user_choice', refuses: [],
    reasons: { on: s('Your administrator keeps read receipts on.'), off: s('Your administrator turned read receipts off.') },
  },
  // Shorter is stricter. The deleting itself waits 24 hours after a chat's
  // time got shorter (services/chat-retention.ts).
  'chat.retention_days': {
    kind: { type: 'integer', min: 30, max: 365, values: [30, 90, 180, 365], nullable: true }, default: null, strictness: ['null', '365', '180', '90', '30'], refuses: [],
    reasons: Object.fromEntries([30, 90, 180, 365].map(days => [String(days), String(msg`Chat messages are deleted after ${days} days, as your administrator set.`)])),
  },
  'chat.attachment_max_mb': {
    kind: { type: 'integer', min: 10, max: 100, values: [10, 25, 50, 100] }, default: 50, strictness: ['100', '50', '25', '10'], refuses: [],
    reasons: Object.fromEntries([10, 25, 100].map(mb => [String(mb), String(msg`Files you send in a chat can be at most ${mb} MB, as your administrator set.`)])),
  },
  'chat.reach': {
    kind: { type: 'enum', values: ['own_groups', 'organisation'] }, default: 'own_groups', strictness: ['organisation', 'own_groups'], refuses: [],
    reasons: { organisation: s('You can add anyone in the organisation to a group chat, as your administrator set.') },
  },
  'chat.calls': allowance('Your administrator turned calls off.'),
  'calendar.reach': {
    kind: { type: 'enum', values: ['own_groups', 'organisation'] }, default: 'own_groups', strictness: ['organisation', 'own_groups'], refuses: [],
    reasons: { organisation: s('You can share calendars and task lists with anyone in the organisation and give them tasks, as your administrator set.') },
  },
  'notifications.detail': {
    kind: { type: 'enum', values: ['full', 'sender', 'none'] }, default: 'full', strictness: ['full', 'sender', 'none'], refuses: [],
    reasons: {
      sender: s('Notifications show at most who a message is from, as your administrator set.'),
      none: s('Notifications show no content, as your administrator set.'),
    },
  },
  'contacts.phone_sync': allowance('Your administrator does not allow UniHub contacts in the phone\'s contacts.'),
  'contacts.directory': {
    kind: { type: 'enum', values: ['organisation', 'own_groups'] }, default: 'organisation', strictness: ['organisation', 'own_groups'], refuses: [],
    reasons: { own_groups: s('The company directory shows you the people of your groups, as your administrator set.') },
  },
  'offline.copies': allowance('Your administrator does not allow offline copies.'),
  // Installation only (settings.ts refuses it for a group). Its sentence joins the rules people are told about.
  'logs.activity': {
    kind: { type: 'enum', values: ['off', 'on'] }, default: 'off', refuses: [],
    reasons: { on: s('Your administrator keeps a record of your actions.') },
  },
  // AI access over MCP. None refuses a route: services/ai-access.ts reads
  // them on every tool call, and a lower value applies at the next call.
  'ai.access': { kind: { type: 'enum', values: ['off', 'on'] }, default: 'off', refuses: [],
    reasons: { on: s('AI assistants can connect to your account if you allow them, within the limits your administrator set.') } },
  'ai.level': { kind: { type: 'enum', values: ['read_write', 'read'] }, default: 'read', strictness: ['read_write', 'read'], refuses: [],
    reasons: { read_write: s('AI assistants you connect can read and change your data, as far as your administrator allows.') } },
  'ai.mail': aiModule({ read: s('AI assistants can only read your mail, as your administrator set.'), off: s('AI assistants cannot use your mail, as your administrator set.') }),
  'ai.contacts': aiModule({ read: s('AI assistants can only read your contacts, as your administrator set.'), off: s('AI assistants cannot use your contacts, as your administrator set.') }),
  'ai.calendar': aiModule({ read: s('AI assistants can only read your Calendar and ToDo, as your administrator set.'), off: s('AI assistants cannot use your Calendar and ToDo, as your administrator set.') }),
  'ai.recordings': aiModule({ read: s('AI assistants can only read your recordings, as your administrator set.'), off: s('AI assistants cannot use your recordings, as your administrator set.') }),
  'ai.admin': { kind: { type: 'enum', values: ['off', 'on'] }, default: 'off', refuses: [],
    reasons: { on: s('Administrators can connect an AI assistant to the administration tools.') } },
  'ai.connection_max_days': { kind: { type: 'integer', min: 7, max: 180, values: [7, 30, 90, 180] }, default: 90, strictness: ['180', '90', '30', '7'], refuses: [],
    reasons: {
      7: s('An AI connection lasts at most 7 days, as your administrator set.'),
      30: s('An AI connection lasts at most 30 days, as your administrator set.'),
      180: s('An AI connection lasts at most 180 days, as your administrator set.'),
    } },
  'ai.connections_per_person': { kind: { type: 'integer', min: 1, max: 10, values: [1, 2, 3, 5, 10] }, default: 3, strictness: ['10', '5', '3', '2', '1'], refuses: [],
    reasons: {
      1: s('You can have one AI connection at a time, as your administrator set.'),
      2: s('You can have at most 2 AI connections, as your administrator set.'),
      5: s('You can have at most 5 AI connections, as your administrator set.'),
      10: s('You can have at most 10 AI connections, as your administrator set.'),
    } },
  'ai.outgoing': { kind: { type: 'enum', values: ['notice', 'drafts', 'unmarked'] }, default: 'notice', refuses: [],
    reasons: {
      drafts: s('AI assistants cannot send mail or outside invitations. Check drafts and send them yourself in UniHub.'),
      unmarked: s('UniHub does not add its own notice when an AI assistant sends mail or outside invitations for you.'),
    } },
};

// A module's AI ceiling: read_write leaves ai.level alone, read or off lowers it.
function aiModule(reasons: { read: string; off: string }): PolicyEntry<'off' | 'read' | 'read_write'> {
  return { kind: { type: 'enum', values: ['read_write', 'read', 'off'] }, default: 'read_write', strictness: ['read_write', 'read', 'off'], refuses: [], reasons };
}

const APP_LOCK_AREA_NAMES: Readonly<Record<Exclude<AppLockArea, 'app'>, string>> = {
  mail: s('Mail'), contacts: s('Contacts'), calendar: s('Calendar and ToDo'), recordings: s('Recordings and Music'), chat: s('Chat'),
};
// The sentence lists modules, so it is built in the reader's language; the rules revision compares the English.
function appLockRequiredReason(value: readonly string[], lang: Lang = 'en'): string | null {
  if (!value.length) return null;
  if (value.includes('app')) return tr(lang, 'Your administrator requires the app lock for the whole app.');
  const names = APP_LOCK_AREAS.filter(area => area !== 'app' && value.includes(area)).map(area => tr(lang, APP_LOCK_AREA_NAMES[area as Exclude<AppLockArea, 'app'>]));
  // "Mail and Contacts"; with more, commas and a last "and" keep "Calendar and ToDo" one name.
  const list = names.length > 2 ? msg`${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}` : names.length === 2 ? msg`${names[0]} and ${names[1]}` : names[0];
  return tr(lang, msg`Your administrator requires the app lock for ${list}.`);
}

// The bin's minimum retention while bin.delete is forbidden, stored as
// policy.bin.min_retention. It only ever adds a floor to the person's
// bin_retention (services/settings.ts), so it refuses nothing itself.
export const BIN_MIN_RETENTION: PolicyEntry<BinMinimumRetention> = {
  kind: { type: 'enum', values: ['30', '90', 'forever'] }, default: 'forever', strictness: ['30', '90', 'forever'], refuses: [],
  reasons: {
    30: s('Deleted items stay in the bin for at least 30 days.'),
    90: s('Deleted items stay in the bin for at least 90 days.'),
    forever: s('Deleted items stay in the bin until they are restored.'),
  },
};

// What a key's restrictive value means for data that already exists, for the
// administrator's page. Changing a policy deletes nothing (F13).
export const POLICY_EFFECTS: Readonly<Partial<Record<PolicyKey | 'bin.min_retention', string>>> = {
  'mail.mode.download': s('Existing Download accounts keep working; adding one or switching to Download is refused.'),
  'mail.mode.sync': s('Existing Sync accounts keep working; adding one or switching to Sync is refused.'),
  'mail.mode.new_accounts': s('Existing accounts keep their mode.'),
  'mail.provider_delete': s('Not allowed: accounts that delete at the provider stop deleting there. Required: applies to new Download accounts only.'),
  'data.export': s('Exports already made can still be downloaded and deleted.'),
  'accounts.remove': s('Existing accounts keep working.'),
  'account.delete': s('Administrators can still delete accounts.'),
  'bin.delete': s('The automatic purge then keeps items for the minimum below.'),
  'bin.min_retention': s('Applies while deleting from the bin for good is not allowed; people may keep items longer.'),
  'app_lock.required': s('People are asked to turn the app lock on at their next start; until then their devices cannot open the locked parts.'),
  'app_lock.max_background': s('Devices set to lock later are asked to shorten the time.'),
  'app_lock.screenshots': s('Applies in the Android and iPhone apps; browsers cannot block screenshots. On an iPhone a screenshot is still taken but shows a black page, which may not hold in every iOS version.'),
  'auth.two_factor': s('People without two-factor authentication have 7 days to set it up; then they can use nothing else until they do.'),
  'auth.password_min_length': s('Applies to passwords set from now on; existing passwords keep working.'),
  'auth.password_reset_email': s('Needs server mail. Forbidden again, links already sent stop working; the second factor is always asked at sign-in.'),
  'auth.session_max_days': s('Applies to existing sessions too: an older one signs out at its next use. Nothing is deleted.'),
  'modules.mail': s('Mail is off for these people; their mail and accounts stay and come back when it is allowed again.'),
  'modules.calendar': s('Calendar and ToDo are off for these people; their data stays.'),
  'modules.contacts': s('Contacts are off for these people; their contacts stay. Phones remove UniHub contacts at their next sync.'),
  'modules.recordings': s('Recordings and Music are off for these people; their recordings stay.'),
  'modules.chat': s('Chat is off for these people; their chats stay and come back when it is allowed again.'),
  'chat.presence': s('Applies at once; nobody sees presence unless both people have it on.'),
  'chat.read_receipts': s('Applies at once; with receipts off, neither person sees that a message was read.'),
  'chat.retention_days': s('Messages older than this are deleted from the chats it applies to, starting 24 hours after a chat\'s time gets shorter; devices delete their copies when next opened. Instance backups made before keep them.'),
  'chat.attachment_max_mb': s('Applies to files sent from now on; files already sent stay.'),
  'chat.reach': s('Applies to people added from now on; nobody is removed from a chat.'),
  'calendar.reach': s('Applies to shares and assignments made from now on; nobody loses a calendar or a task.'),
  'chat.calls': s('Applies to calls started from now on; a call going on is not ended. Nobody can call these people, and they can call nobody.'),
  'pages.music': s('Only the Music page goes; recordings keep working.'),
  'notifications.detail': s('Applies to notifications sent from now on.'),
  'contacts.phone_sync': s('Phones remove UniHub contacts at their next sync; they stay in UniHub. Changes made on a phone since its last sync are lost.'),
  'contacts.directory': s('People see only those they share a group with; administrators see everyone. Phones drop the others at their next sync. Nothing is deleted.'),
  'offline.copies': s('New offline copies are refused; each browser and app deletes its own copy the next time it is online.'),
  'logs.activity': s('Everyone is told at their next start. Switched off, nothing new is recorded; older entries stay until they age out. Cannot be switched off while AI access is on.'),
  'ai.access': s('Needs the Activity log on. Off, every AI connection is refused at its next call; connections stay and work again when it is on.'),
  'ai.level': s('Applies at each connection\'s next call; no connection is changed.'),
  'ai.admin': s('Off, admin connections are refused at their next call.'),
  'ai.connection_max_days': s('A shorter time also ends existing connections earlier: each lasts at most this long from the day it was made.'),
  'ai.connections_per_person': s('A lower number also revokes existing connections: a person who has more loses the ones they used least recently.'),
  'ai.outgoing': s('The rule applies to the next send attempt. The security log records who saved the change.'),
};

export { APP_LOCK_AREAS, appLockRequiredReason };
