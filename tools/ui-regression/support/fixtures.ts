// Synthetic data and the /api router for the browser checks. Shapes follow the
// frontend's API types (src/lib/*-api.ts, src/hooks/use-*-queries.ts) and the
// offline snapshot reader (src/lib/offline.ts), which rebuilds the same
// responses. Names and addresses use reserved example domains only.

/** The fixed "now" of every run: Monday 15 June 2026, 09:30 UTC. */
export const FIXED_NOW = new Date('2026-06-15T09:30:00Z');
const at = (iso: string) => `2026-${iso}`;
const STAMP = at('06-01T08:00:00.000Z');
/** Defaults overridden by a row's own fields, typed as the result. */
const row = <B extends object, T extends object>(defaults: B, fields: T) => ({ ...defaults, ...fields }) as Omit<B, keyof T> & T;

export const USER = {
  id: 'user-ada', email: 'ada@example.com', full_name: 'Ada Example', role: 'user' as const,
  timezone: 'UTC', two_factor_enabled: false,
};

const MODULES = [
  { id: 'mail', label: 'Mail', visible: true, enabled: true, background: true, backgroundSupported: true },
  { id: 'calendar', label: 'Calendar and ToDo', visible: true, enabled: true, background: true, backgroundSupported: true },
  { id: 'contacts', label: 'Contacts', visible: true, enabled: true, background: false, backgroundSupported: false },
  { id: 'recordings', label: 'Recordings and Music', visible: true, enabled: true, background: false, backgroundSupported: false },
];
const PAGES = [
  { id: 'mail', label: 'Mail', module: 'mail', visible: true },
  { id: 'todo', label: 'ToDo', module: 'calendar', visible: true },
  { id: 'calendar', label: 'Calendar', module: 'calendar', visible: true },
  { id: 'contacts', label: 'Contacts', module: 'contacts', visible: true },
  { id: 'recordings', label: 'Recordings', module: 'recordings', visible: true },
  { id: 'music', label: 'Music', module: 'recordings', visible: true },
  { id: 'today', label: 'Today', module: null, visible: true },
];
// A person who uses Chat: its page second in their order, so the phone's bottom bar shows it.
export const MODULES_WITH_CHAT = {
  modules: [...MODULES, { id: 'chat', label: 'Chat', visible: true, enabled: true, background: false, backgroundSupported: false }],
  pages: [PAGES[0], { id: 'chat', label: 'Chat', module: 'chat', visible: true }, ...PAGES.slice(1)],
};

const PREFERENCES = { email_link_behavior: 'internal', default_start_page: 'mail', default_mail_account_id: 'acct-work', accent_color: 'blue' };
// GET /settings/values (0.24): the same choices as resolved settings; the
// frontend fills every other setting with its default.
const SETTINGS = Object.fromEntries(Object.entries(PREFERENCES).map(([key, value]) => [key, { value, source: 'user', locked: false }]));

const MAIL_ACCOUNTS = [
  { id: 'acct-work', email_address: 'ada@work.example.com', display_name: 'Work', provider: 'imap', is_active: true,
    has_saved_password: true, last_synced_at: at('06-15T09:25:00.000Z'), sync_mode: 'sync', sync_status: 'ok',
    sync_policy_confirmed: true, sync_window_days: null, trash_window_days: 30, delete_emails_on_server: false, sync_warnings: [] },
  { id: 'acct-home', email_address: 'ada@home.example.org', display_name: 'Home', provider: 'imap', is_active: true,
    has_saved_password: true, last_synced_at: at('06-15T09:20:00.000Z'), sync_mode: 'download', sync_status: 'ok',
    delete_emails_on_server: false, sync_warnings: [] },
];

const FOLDERS = [
  { id: 'f-inbox', slug: 'inbox', display_name: 'Inbox', is_system: true, position: 0, special_use: '\\Inbox' },
  { id: 'f-starred', slug: 'starred', display_name: 'Starred', is_system: true, position: 1 },
  { id: 'f-sent', slug: 'sent', display_name: 'Sent', is_system: true, position: 2, special_use: '\\Sent' },
  { id: 'f-drafts', slug: 'drafts', display_name: 'Drafts', is_system: true, position: 3, special_use: '\\Drafts' },
  { id: 'f-archive', slug: 'archive', display_name: 'Archive', is_system: true, position: 4, special_use: '\\Archive' },
  { id: 'f-trash', slug: 'trash', display_name: 'Trash', is_system: true, position: 5, special_use: '\\Trash' },
  { id: 'f-projects', slug: 'projects', display_name: 'Projects', is_system: false, position: 6,
    mail_account_id: 'acct-work', connected_account_ids: ['acct-work'] },
];
// The Work account with folders of its own: two pinned, in the person's order, the rest under "More folders".
const ownFolder = (display_name: string, place?: number, unread_count = 0) => {
  const slug = display_name.toLowerCase().replace(/ /g, '-');
  return { id: `f-${slug}`, slug, display_name, is_system: false, position: 10, special_use: null, mail_account_id: 'acct-work', connected_account_ids: ['acct-work'],
    server_copies: [{ account_id: 'acct-work', remote_name: display_name, uidvalidity: '7', mailbox_id: null }],
    legacy_count: 0, total_count: unread_count, unread_count, pins: place === undefined ? {} : { 'acct-work': place } };
};
export const MAIL_PINNED_FOLDERS = {
  folders: [
    ...FOLDERS.filter(folder => folder.is_system).map(folder => ({ connected_account_ids: ['acct-work'], legacy_count: 0, mail_account_id: null, special_use: null, total_count: 0, unread_count: 0, pins: {}, ...folder })),
    ownFolder('Clients', 1), ownFolder('Garden club'), ownFolder('Invoices', 0, 2), ownFolder('Newsletters', undefined, 14), ownFolder('Receipts'),
    ownFolder('School'), ownFolder('Taxes 2026'), ownFolder('Travel'), ownFolder('Waiting for an answer'),
  ],
  unread: { unreadByFolder: { inbox: 2, invoices: 2, newsletters: 14 }, unreadByFolderAccount: {} },
};
// The Work account with subfolders: a pinned subfolder, parents that fold, and "Lists", a level that only holds folders.
const subfolder = (path: string, inside: string | null, place?: number, unread_count = 0) => ({ ...ownFolder(path, place, unread_count), id: `f-${path}`, slug: path.toLowerCase().replace(/[ /]/g, '-'),
  name: path.split('/').pop()!, parent_id: inside === null ? null : `f-${inside}` });
export const MAIL_SUBFOLDERS = {
  folders: [
    ...MAIL_PINNED_FOLDERS.folders.filter(folder => folder.is_system),
    subfolder('Clients', null), subfolder('Clients/Acme', 'Clients', 0, 2), subfolder('Clients/Birchwood', 'Clients'), subfolder('Clients/Old clients', 'Clients'),
    subfolder('Clients/Old clients/2024', 'Clients/Old clients'), subfolder('Clients/Old clients/2025', 'Clients/Old clients'),
    subfolder('Garden club', null), subfolder('Invoices', null, 1),
    { ...subfolder('Lists', null), selectable: false }, subfolder('Lists/Announcements', 'Lists', undefined, 14), subfolder('Lists/Planning', 'Lists'),
    subfolder('Receipts', null), subfolder('School', null),
  ],
  unread: { unreadByFolder: { inbox: 2, 'clients-acme': 2, 'lists-announcements': 14 }, unreadByFolderAccount: {} },
};

const email = <T extends object>(id: string, account: string, minutesAgo: number, fields: T) => row({
  id, mail_account_id: account, folder: 'inbox', is_read: true, is_starred: false, is_draft: false,
  to_addresses: [account === 'acct-work' ? 'ada@work.example.com' : 'ada@home.example.org'],
  cc_addresses: [], bcc_addresses: [], body_html: null, has_attachments: false, attachments: [], tasks: [], task_count: 0,
  received_at: new Date(FIXED_NOW.getTime() - minutesAgo * 60_000).toISOString(),
}, fields);

export const EMAILS = [
  email('mail-1', 'acct-work', 12, {
    subject: 'Quarterly planning notes for the platform, infrastructure and documentation working groups, with the revised schedule',
    from_name: 'Grace Hopper', from_address: 'grace@example.com', is_read: false, has_attachments: true,
    attachments: [{ id: 'att-1', filename: 'planning-notes.pdf', content_type: 'application/pdf', size_bytes: 48213 }],
    body_text: 'Hi Ada,\n\nHere are the notes from Thursday. The revised schedule moves the documentation review to the second week of July so the platform group can finish the migration first.\n\nAction items:\n- Confirm the review dates with the infrastructure group\n- Share the updated roadmap draft by Friday\n- Book the large meeting room for the kickoff\n\nThanks,\nGrace',
  }),
  email('mail-2', 'acct-work', 55, {
    subject: 'Re: Design review', from_name: 'Alan Turing', from_address: 'alan@example.net', is_starred: true,
    body_text: 'The new layout works for me. One question about the panel width on small laptops.', task_count: 1,
  }),
  email('mail-3', 'acct-home', 140, {
    subject: 'Garden club meeting moved to Saturday', from_name: 'Katherine Johnson', from_address: 'katherine@example.org', is_read: false,
    body_text: 'We meet at ten in the community hall this week.',
  }),
  email('mail-4', 'acct-work', 600, {
    subject: 'Invoice 2026-0612', from_name: null, from_address: 'billing@example.com',
    body_text: 'Your invoice for June is attached.', has_attachments: true,
    attachments: [{ id: 'att-2', filename: 'invoice-2026-0612.pdf', content_type: 'application/pdf', size_bytes: 20480 }],
  }),
  email('mail-5', 'acct-home', 1500, {
    subject: 'Photos from the weekend', from_name: 'Margaret Hamilton', from_address: 'margaret@example.org',
    body_text: 'A few pictures from the hike.',
  }),
  email('mail-6', 'acct-work', 2900, {
    subject: 'Build status: all checks passed', from_name: 'CI Robot', from_address: 'ci@example.com',
    body_text: 'Pipeline 1234 finished successfully.',
  }),
];

const CALENDAR_ACCOUNT = {
  id: 'cal-acct-local', user_id: USER.id, provider: 'local', account_email: null, display_name: 'On this server',
  token_expires_at: null, provider_config: {}, capabilities: {}, is_active: true, sync_status: 'ok', sync_error: null,
  last_synced_at: null, next_sync_at: null, mail_account_id: null, created_at: STAMP, updated_at: STAMP,
};
// A calendar server account, so the list chooser (0.27) shows a second group
// and a calendar that takes no task without a date.
const CALDAV_ACCOUNT = {
  ...CALENDAR_ACCOUNT, id: 'cal-acct-work', provider: 'caldav', account_email: 'ada@work.example.com', display_name: 'Work',
  mail_account_id: 'acct-work', last_synced_at: at('06-15T09:20:00.000Z'),
};
// Microsoft 365: the app registration as Server settings and its own page show
// it, a mailbox that waits for its owner to sign in at Microsoft again, and
// that mailbox's calendars (one of them shared to read) while they wait with it.
export const MICROSOFT_REGISTRATION = {
  registration: { client_id: '7c1e4f0a-52b3-4d86-9a1f-3e6b8d2c5a70', tenant_id: 'd4a9b6e2-18f3-4c57-8b0d-6f2e9a1c3b54', audience: 'organisation',
    redirect_origin: 'https://unihub.example.com', has_secret: true, secret_expires_on: '2027-05-14', changed_at: at('05-14T10:00:00.000Z'), refused_since: null },
  redirect_uri: 'https://unihub.example.com/api/oauth/microsoft/callback', origins: ['https://unihub.example.com'], accounts: 3,
};
// Server mail as Server settings and its own page show it: set up, the password saved.
export const SERVER_MAIL = {
  settings: { host: 'smtp.example.com', port: 465, security: 'tls', username: 'unihub@example.com', has_password: true, password_unreadable: false,
    from_address: 'unihub@example.com', from_name: 'Example Works', public_origin: 'https://unihub.example.com', trusted_fingerprint256: null,
    changed_at: at('05-20T10:00:00.000Z'), last_failure: null },
  origins: ['https://unihub.example.com'],
};
export const MICROSOFT_MAILBOX = {
  id: 'acct-contoso', email_address: 'ada@contoso.example', display_name: 'Contoso', provider: 'microsoft', username: 'ada@contoso.example',
  imap_host: 'outlook.office365.com', imap_port: 993, smtp_host: 'smtp.office365.com', smtp_port: 587, is_active: false, has_saved_password: false,
  last_synced_at: at('06-14T18:05:00.000Z'), sync_mode: 'sync', sync_status: 'ok', sync_policy_confirmed: true, sync_window_days: null, trash_window_days: 30,
  delete_emails_on_server: false, sync_warnings: [], unread_count: 0,
};
export const MAIL_ACCOUNTS_WITH_MICROSOFT = { accounts: [...MAIL_ACCOUNTS.map(account => ({ ...account, unread_count: 0 })), MICROSOFT_MAILBOX] };
export const MICROSOFT_CALENDAR = {
  enabled: true, event_count: 42, provider: null, link_pending: false,
  account: { ...CALENDAR_ACCOUNT, id: 'cal-acct-contoso', provider: 'graph', account_email: MICROSOFT_MAILBOX.email_address, display_name: 'Contoso', mail_account_id: MICROSOFT_MAILBOX.id,
    provider_config: { server: { url: 'https://graph.microsoft.com/v1.0', source: 'microsoft', label: 'Microsoft 365' } }, capabilities: { reminders: 1 },
    sync_status: 'paused', sync_error: 'Paused until its mail account is connected again.', last_synced_at: at('06-14T18:05:00.000Z') },
  calendars: [{ id: 'cal-contoso', name: 'Calendar', color: '#0ea5e9', read_only: false, is_visible: true }, { id: 'cal-contoso-team', name: 'Support team', color: '#f59e0b', read_only: true, is_visible: true }],
};

// Google: the OAuth client as Server settings and its own page show it, and a
// connected Google mailbox with its calendars at Google.
export const GOOGLE_REGISTRATION = {
  registration: { client_id: '481516234200-unihubexample0123456789abcdef.apps.googleusercontent.com', redirect_origin: 'https://unihub.example.com',
    has_secret: true, changed_at: at('05-20T10:00:00.000Z'), refused_since: null },
  redirect_uri: 'https://unihub.example.com/api/oauth/google/callback', origins: ['https://unihub.example.com'], accounts: 2,
};
export const GOOGLE_MAILBOX = {
  ...MICROSOFT_MAILBOX, id: 'acct-google', email_address: 'ada.lovelace@example.org', display_name: 'Ada (Google)', provider: 'google', username: 'ada.lovelace@example.org',
  imap_host: 'imap.gmail.com', smtp_host: 'smtp.gmail.com', is_active: true, has_saved_password: true,
};
export const MAIL_ACCOUNTS_WITH_GOOGLE = { accounts: [...MAIL_ACCOUNTS.map(account => ({ ...account, unread_count: 0 })), GOOGLE_MAILBOX] };
export const GOOGLE_CALENDAR = {
  enabled: true, event_count: 87, provider: null, link_pending: false,
  account: { ...CALENDAR_ACCOUNT, id: 'cal-acct-google', provider: 'caldav', account_email: GOOGLE_MAILBOX.email_address, display_name: 'Ada (Google)', mail_account_id: GOOGLE_MAILBOX.id,
    provider_config: { server: { url: 'https://apidata.googleusercontent.com/caldav/v2/ada.lovelace%40example.org/user', source: 'google', label: 'Google' } },
    sync_status: 'ok', sync_error: null, last_synced_at: at('06-15T09:20:00.000Z') },
  calendars: [{ id: 'cal-google', name: 'Ada Lovelace', color: '#0ea5e9', read_only: false, is_visible: true }, { id: 'cal-google-family', name: 'Family', color: '#f59e0b', read_only: false, is_visible: true }],
};

// Exchange on-premises: a mailbox with a password whose calendars sync through the Exchange address, a colleague's among them.
export const EXCHANGE_MAILBOX = {
  ...MICROSOFT_MAILBOX, id: 'acct-exchange', email_address: 'ada@northwind.example', display_name: 'Northwind', provider: 'exchange', username: 'ada@northwind.example',
  imap_host: 'mail.northwind.example', smtp_host: 'mail.northwind.example', is_active: true, has_saved_password: true,
};
export const MAIL_ACCOUNTS_WITH_EXCHANGE = { accounts: [...MAIL_ACCOUNTS.map(account => ({ ...account, unread_count: 0 })), EXCHANGE_MAILBOX] };
export const EXCHANGE_CALENDAR = {
  enabled: true, event_count: 64, provider: null, link_pending: false,
  account: { ...CALENDAR_ACCOUNT, id: 'cal-acct-exchange', provider: 'ews', account_email: EXCHANGE_MAILBOX.email_address, display_name: 'Northwind', mail_account_id: EXCHANGE_MAILBOX.id,
    base_url: 'https://mail.northwind.example/EWS/Exchange.asmx',
    provider_config: { server: { url: 'https://mail.northwind.example/EWS/Exchange.asmx', source: 'manual', label: 'mail.northwind.example' },
      shared: [{ address: 'grace@northwind.example', id: 'folder-grace' }, { address: 'linus@northwind.example', id: 'folder-linus' }] },
    capabilities: { reminders: 1 }, sync_status: 'ok', sync_error: null, last_synced_at: at('06-15T09:20:00.000Z') },
  calendars: [{ id: 'cal-exchange', name: 'Calendar', color: '#0ea5e9', read_only: false, is_visible: true }, { id: 'cal-exchange-team', name: 'Team', color: '#f59e0b', read_only: false, is_visible: true },
    { id: 'cal-exchange-grace', name: 'Calendar (grace@northwind.example)', color: '#10b981', read_only: true, is_visible: true }],
};
// S/MIME: Server › S/MIME certificates with its import's answer, the Work
// account's certificates in Settings › Mail, a signed message and one whose
// issuer the server does not know (api/src/contracts/smime.ts).
const smimeCertificate = <T extends object>(id: string, address: string, fields: T) => row({
  id, mail_account_id: `acct-${id}`, fingerprint256: id.padEnd(64, '0'), addresses: [address], subject: address, issuer: 'Example Corp Issuing CA',
  not_before: at('01-10T00:00:00.000Z'), not_after: '2028-01-10T00:00:00.000Z', expiry: 'valid', can_sign: true, can_encrypt: true, source: 'admin', issuer_trusted: true, created_at: STAMP,
}, fields);
const installedFor = (id: string, user_id: string, full_name: string | null, email_address: string, fields: object = {}) =>
  ({ ...smimeCertificate(id, email_address, fields), user_id, full_name, email_address, username: email_address, imap_host: 'mail.example.com', replaced: false, ...fields });
export const SMIME_ADMIN = {
  available: true, version: 'OpenSSL 3.5.9', mail_servers: ['mail.example.com'],
  certificates: [
    installedFor('c1', 'user-casey', 'Casey Example', 'casey@example.com', { not_after: at('05-02T00:00:00.000Z'), expiry: 'expired' }),
    installedFor('c2', 'user-blair', 'Blair Example', 'blair@example.com', { not_after: at('07-03T00:00:00.000Z'), expiry: 'expiring' }),
    installedFor('c6', 'user-alex', 'Alex Example', 'alex@example.com', { mail_account_id: 'acct-c3', not_after: '2027-01-10T00:00:00.000Z', replaced: true }),
    installedFor('c5', 'user-robin', null, 'robin@example.org', { source: 'person', not_after: '2027-03-21T00:00:00.000Z', username: 'robin', imap_host: 'imap.example.org' }),
    installedFor('c3', 'user-alex', 'Alex Example', 'alex@example.com'),
    installedFor('c4', 'user-katherine', 'Katherine Johnson-Example of the Accounting Office', 'katherine.johnson-example@accounting.example.com', { issuer: 'Accounting Partners Ltd CA', issuer_trusted: false }),
  ],
  issuers: [{ fingerprint256: 'a'.repeat(64), subject: 'Example Corp Root CA', not_after: '2036-01-01T00:00:00.000Z', added_at: at('06-01T08:00:00.000Z') }],
  unknown_issuers: [{ subject: 'Accounting Partners Ltd CA', certificate: '-----BEGIN CERTIFICATE-----\nc3ludGhldGlj\n-----END CERTIFICATE-----\n' }],
};
const importResult = (name: string, outcome: string, fields: object = {}) =>
  ({ name, outcome, addresses: [] as string[], accounts: [] as ReturnType<typeof importedFor>[], issuer: 'Example Corp Issuing CA', issuer_trusted: true, not_after: '2028-01-10T00:00:00.000Z', ...fields });
const importedFor = (user_id: string, full_name: string, email_address: string, outcome: string, username = email_address, imap_host = 'mail.example.com') =>
  ({ mail_account_id: `acct-${user_id}`, user_id, full_name, username, email_address, imap_host, outcome });
// Seven files; two of them name accounts that wait for the administrator: a server that is not listed, a login
// that is another address, and an account that has not signed in yet.
export const SMIME_IMPORT = { results: [
  importResult('alex.p12', 'renewed', { addresses: ['alex@example.com'], accounts: [importedFor('user-alex', 'Alex Example', 'alex@example.com', 'renewed')] }),
  importResult('katherine.johnson-example_accounting-office_smime-2026-renewal.pfx', 'installed', { addresses: ['katherine.johnson-example@accounting.example.com'], issuer: 'Accounting Partners Ltd CA', issuer_trusted: false,
    accounts: [importedFor('user-katherine', 'Katherine Johnson-Example of the Accounting Office', 'katherine.johnson-example@accounting.example.com', 'installed'),
      importedFor('user-grace', 'Grace Hopper', 'katherine.johnson-example@accounting.example.com', 'owner_only')] }),
  importResult('blair.p12', 'wrong_password', { issuer: null, issuer_trusted: null, not_after: null }),
  importResult('dana.p12', 'address_not_confirmed', { addresses: ['dana@example.org'], accounts: [
    importedFor('user-dana', 'Dana Example', 'dana@example.org', 'address_not_confirmed', 'dana@example.org', 'imap.example.org'),
    importedFor('user-robin', 'Robin Example', 'dana@example.org', 'address_not_confirmed', 'robin@example.org')] }),
  importResult('sales.p12', 'address_not_confirmed', { addresses: ['sales@example.com'], accounts: [
    importedFor('user-blair', 'Blair Example', 'sales@example.com', 'address_not_confirmed'),
    importedFor('user-casey', 'Casey Example', 'sales@example.com', 'address_not_confirmed', 'casey@example.com'),
    importedFor('user-katherine', 'Katherine Johnson-Example of the Accounting Office', 'sales@example.com', 'address_not_confirmed', 'k.johnson-example', 'exchange.accounting.example.com')] }),
  importResult('casey-2025.p12', 'expired', { addresses: ['casey@example.com'], not_after: at('05-02T00:00:00.000Z') }),
  importResult('notes.txt', 'not_a_certificate_file', { issuer: null, issuer_trusted: null, not_after: null }),
] };
// "Install for selected": every chosen account installs, except an administrator's, which only the owner changes.
function smimeImport(body: unknown) {
  const files = (body as { files: { name: string; install_anyway?: string[] }[] }).files;
  if (!files.some(file => file.install_anyway)) return SMIME_IMPORT;
  return { results: files.map(file => {
    const result = SMIME_IMPORT.results.find(entry => entry.name === file.name)!;
    return { ...result, accounts: result.accounts.map(account => !file.install_anyway?.includes(account.mail_account_id) ? account
      : { ...account, outcome: account.user_id === 'user-casey' ? 'owner_only' : 'installed' }) };
  }) };
}
// Bulk removal: Casey is left without a certificate, and Alex's older one signs again.
const SMIME_REMOVED = (body: unknown) => {
  const ids = (body as { ids: string[] }).ids;
  const account = (id: string) => { const { mail_account_id, user_id, full_name, username, email_address, imap_host } = SMIME_ADMIN.certificates.find(certificate => certificate.id === id)!; return { mail_account_id, user_id, full_name, username, email_address, imap_host }; };
  return { results: ids.map(id => ({ id, outcome: 'removed' })), accounts: ids.filter(id => id !== 'c6').map(id => ({ ...account(id), signing_certificate_id: id === 'c3' ? 'c6' : null })) };
};
const SMIME_STATE = { can_sign: true, can_encrypt: true, expires_at: '2028-01-10T00:00:00.000Z' };
export const MAIL_ACCOUNTS_WITH_SMIME = { accounts: MAIL_ACCOUNTS.map(account => ({ ...account, unread_count: 0, smime: account.id === 'acct-work' ? SMIME_STATE : null })) };
export const SMIME_ACCOUNT_CERTIFICATES = { certificates: [
  { ...smimeCertificate('w1', 'ada@work.example.com', {}), mail_account_id: 'acct-work' },
  { ...smimeCertificate('w2', 'ada@work.example.com', { source: 'person', not_after: at('07-03T00:00:00.000Z'), expiry: 'expiring' }), mail_account_id: 'acct-work' },
] };
const resolvedSetting = (value: unknown, source = 'default') => ({ value, source, locked: false });
export const MAIL_ACCOUNT_SETTINGS_WITH_SMIME = { accounts: Object.fromEntries(MAIL_ACCOUNTS.map(account => [account.id, {
  notify_enabled: resolvedSetting(true), notify_folder_mode: resolvedSetting('except'), notify_folders: resolvedSetting(['role:junk', 'role:sent', 'role:drafts', 'role:trash', 'role:archive']),
  notify_detail: resolvedSetting('full'), smime_sign: resolvedSetting(account.id === 'acct-work', 'user'),
  quiet_hours_enabled: resolvedSetting(false), quiet_hours_start: resolvedSetting(1320), quiet_hours_end: resolvedSetting(420) }])) };
const SIGNER = { email: 'grace@example.com', name: 'Grace Hopper', issuer: 'Example Corp Issuing CA', fingerprint256: 'b'.repeat(64), not_after: '2027-09-30T00:00:00.000Z' };
/** The long-subject message from Grace Hopper as a signed one: `valid`, or signed under an issuer the server does not know. */
export const signedEmail = (state: 'valid' | 'unverified') => ({ ...EMAILS[0], smime_signature: state, smime_encryption: null, smime_earlier_signed: false,
  smime_detail: { v: 1, trust: 'synthetic', signer: state === 'valid' ? SIGNER : { ...SIGNER, issuer: 'Hopper Family CA' }, ...(state === 'valid' ? {} : { reason: 'issuer_unknown' }) } });
/**
 * The same message as an encrypted one: opened with a valid signature inside (`signed`), opened without one and
 * with a remote picture (`unsigned`), or one that no installed key opens (`locked`).
 */
export const encryptedEmail = (state: 'signed' | 'unsigned' | 'locked') => state === 'locked'
  ? { ...EMAILS[0], body_text: '', body_html: null, has_attachments: false, attachments: [], smime_signature: null, smime_encryption: 'locked', smime_earlier_signed: false, smime_detail: null }
  : state === 'signed' ? { ...signedEmail('valid'), smime_encryption: 'decrypted', smime_detail: { ...signedEmail('valid').smime_detail, integrity: 'signed' } }
  : { ...EMAILS[0], smime_signature: null, smime_encryption: 'decrypted', smime_earlier_signed: false, smime_detail: { v: 1, integrity: 'none' },
    body_html: '<p>Hi Ada,</p><p>The figures for Thursday are in the picture below.</p><p><img src="https://images.example.com/figures.png" alt="Figures" width="320" height="120"></p><p>Grace</p>' };
/** POST /mail/smime/recipients: Grace has a certificate, Lee's has expired, nobody else has one. */
export const smimeRecipients = (body: unknown) => ({ recipients: (body as { addresses: string[] }).addresses.map(address => ({ address,
  state: address === 'grace@example.com' ? 'ok' : address === 'lee@partner.example.com' ? 'expired' : 'none' })) });

// The choice fields of GET /calendar/calendars (api/src/contracts/tasks.ts,
// 0.27): where new items go and what each calendar can take.
const calendar = (id: string, name: string, color: string, primary = false, choice: Partial<{ default_for_tasks: boolean; default_for_events: boolean; write_block: string | null; takes_undated_tasks: boolean; takes_assignees: boolean; auto_todo_enabled: boolean }> = {}) => ({
  id, user_id: USER.id, account_id: CALENDAR_ACCOUNT.id, name, external_id: null, color, is_visible: true,
  auto_todo_enabled: true, read_only: false, is_primary: primary, sync_token: null, account_provider: 'local',
  account_display_name: 'On this server', account_email: null, created_at: STAMP, updated_at: STAMP,
  default_for_tasks: false, default_for_events: false, write_block: null, takes_undated_tasks: true, takes_assignees: true, ...choice,
});
const CALENDARS = [
  calendar('cal-personal', 'Personal', '#3b82f6', true, { default_for_tasks: true, default_for_events: true }),
  calendar('cal-work', 'Work', '#14b8a6'),
  { ...calendar('cal-team', 'Team', '#f59e0b', false, { takes_undated_tasks: false, takes_assignees: false, auto_todo_enabled: false }),
    account_id: CALDAV_ACCOUNT.id, account_provider: 'caldav', account_display_name: 'Work', account_email: 'ada@work.example.com', external_id: '/calendars/ada/team/',
    color_kept: 'provider', own_color: false, color_choices: null },
];
// What the Work account's server lists (GET /calendar/accounts/:id/calendars): one in UniHub, a read-only one that has not synced yet, one taken out.
const PROVIDER_CALENDARS = { kind: 'caldav', create_refusal: null, calendars: [
  { external_id: '/calendars/ada/team/', name: 'Team', color: '#f59e0b', read_only: false, in_unihub: true, calendar_id: 'cal-team' },
  { external_id: '/calendars/ada/holidays/', name: 'Public holidays', color: '#22c55e', read_only: true, in_unihub: true, calendar_id: null },
  { external_id: '/calendars/ada/garden/', name: 'Garden club', color: '#a78bfa', read_only: false, in_unihub: false, calendar_id: null },
] };
/** The calendar list with Team as a Microsoft 365 calendar: Outlook's nine colours, and a colour Microsoft answers that is none of them. */
export const OUTLOOK_CALENDARS = CALENDARS.map(entry => entry.id === 'cal-team' ? { ...entry, account_provider: 'graph', color: '#0078d4',
  color_choices: ['#5194f0', '#5ec75a', '#ffb055', '#b4b4b4', '#ffe16e', '#5ed3c4', '#ff8dc7', '#c29a7b', '#ff5a5c'] } : entry);

const subtask = (eventId: string, id: string, title: string, done: boolean, position: number) => ({
  id, event_id: eventId, user_id: USER.id, title, is_done: done, position, created_at: STAMP, updated_at: STAMP,
});
const task = <T extends object>(id: string, fields: T) => row({
  id, user_id: USER.id, calendar_id: 'cal-personal', description: null, all_day: false, location: null, color: '#3b82f6',
  recurrence: null, reminder_minutes: null, reminders: null, todo_status: null, is_todo_only: false, done_at: null,
  created_at: STAMP, updated_at: STAMP, subtasks: [], attendees: [], source_email: null,
  start_time: at('06-20T10:00:00.000Z'), end_time: at('06-20T10:30:00.000Z'),
}, fields);

/** The task with everything a row can hold: description, source email and subtasks. */
export const RICH_TASK = task('task-today', {
  title: 'Confirm the documentation review dates', calendar_id: 'cal-work', color: '#14b8a6',
  description: 'Check with the infrastructure group first, then reply to Grace with two options for the second week of July.',
  start_time: at('06-15T14:00:00.000Z'), end_time: at('06-15T14:30:00.000Z'),
  source_email: { email_id: 'mail-1', subject: EMAILS[0].subject, from_name: 'Grace Hopper', from_address: 'grace@example.com',
    received_at: EMAILS[0].received_at, attachments: ['planning-notes.pdf'], account: 'ada@work.example.com', available: true },
  subtasks: [
    subtask('task-today', 'sub-1', 'Ask the infrastructure group', true, 0),
    subtask('task-today', 'sub-2', 'Pick two dates', false, 1),
    subtask('task-today', 'sub-3', 'Reply to Grace', false, 2),
  ],
});

export const TASKS = [
  task('task-overdue', {
    title: 'Send the signed lease renewal back to the property office', calendar_id: 'cal-personal',
    start_time: at('06-12T16:00:00.000Z'), end_time: at('06-12T16:30:00.000Z'),
  }),
  RICH_TASK,
  task('task-later', {
    title: 'Book the large meeting room for the kickoff', calendar_id: 'cal-work', color: '#14b8a6', all_day: true,
    start_time: at('06-22T00:00:00.000Z'), end_time: at('06-23T00:00:00.000Z'),
  }),
  task('task-undated', {
    title: 'Water the balcony plants', is_todo_only: true, description: 'Tomatoes need more than the herbs.',
    start_time: at('06-15T00:00:00.000Z'), end_time: at('06-15T00:00:00.000Z'),
  }),
];

// A week of events for the week with hours (15 to 21 June): at their times, at the same
// time, all day, before and after the shown hours, across their edge, and on the weekend.
const weekEvent = (id: string, calendarId: 'cal-personal' | 'cal-work' | 'cal-team', title: string, start: string, end: string, allDay = false) => task(`week-${id}`, {
  title, calendar_id: calendarId, color: CALENDARS.find(entry => entry.id === calendarId)!.color, all_day: allDay, start_time: at(`06-${start}:00.000Z`), end_time: at(`06-${end}:00.000Z`),
});
export const WEEK_EVENTS = [
  weekEvent('standup-1', 'cal-work', 'Stand-up', '15T09:00', '15T09:30'),
  weekEvent('floor-plan', 'cal-team', 'Floor plan review', '15T10:00', '15T11:00'),
  weekEvent('dentist', 'cal-personal', 'Dentist', '15T14:00', '15T15:00'),
  weekEvent('movers', 'cal-team', 'Movers on site', '16T10:00', '16T13:00'),
  weekEvent('on-call', 'cal-work', 'On call', '16T13:00', '16T18:00'),
  weekEvent('training-1', 'cal-personal', 'Training', '16T17:00', '16T18:30'),
  weekEvent('feast', 'cal-team', 'Feast day', '16T00:00', '17T00:00', true),
  weekEvent('standup-2', 'cal-work', 'Stand-up', '17T09:00', '17T09:30'),
  weekEvent('lunch', 'cal-personal', 'Lunch with Grace', '17T12:30', '17T13:30'),
  weekEvent('boxes', 'cal-team', 'Label the boxes', '17T16:00', '17T18:00'),
  weekEvent('committee', 'cal-personal', 'Committee meeting', '17T19:00', '17T21:00'),
  weekEvent('run', 'cal-personal', 'Morning run', '18T05:00', '18T05:45'),
  weekEvent('keys', 'cal-team', 'Keys for the new office', '18T08:00', '18T08:30'),
  weekEvent('training-2', 'cal-personal', 'Training', '18T17:00', '18T18:30'),
  weekEvent('choir', 'cal-personal', 'Choir practice', '18T18:00', '18T19:30'),
  weekEvent('standup-3', 'cal-work', 'Stand-up', '19T09:00', '19T09:30'),
  weekEvent('cabinet', 'cal-team', 'Move the network cabinet', '19T11:00', '19T13:00'),
  weekEvent('landlord', 'cal-personal', 'Call the landlord', '19T11:30', '19T12:00'),
  weekEvent('play', 'cal-personal', 'School play', '19T15:30', '19T17:00'),
  weekEvent('firewall', 'cal-work', 'Firewall update', '19T22:30', '19T23:30'),
  weekEvent('backup', 'cal-work', 'Backup restore test', '19T22:00', '19T23:00'),
  weekEvent('match', 'cal-personal', 'Match at Northfield', '20T09:30', '20T11:30'),
  weekEvent('pruning', 'cal-personal', 'Summer pruning', '20T10:00', '20T12:00'),
  weekEvent('market', 'cal-personal', 'Midsummer market', '20T16:00', '20T18:00'),
  weekEvent('birthday', 'cal-personal', 'Grandpa turns 80', '20T00:00', '21T00:00', true),
  weekEvent('grandma', 'cal-personal', 'Lunch at Grandma\'s', '21T12:00', '21T14:00'),
  weekEvent('night', 'cal-work', 'Night shift', '21T20:30', '22T05:00'),
];

const recording = <T extends object>(id: string, fields: T) => row({
  id, description: null, original_filename: null, content_type: 'audio/webm', size_bytes: 512000, duration_seconds: 95,
  source: 'recorded', category: 'none', metadata: {}, tags: [], created_at: STAMP, updated_at: STAMP,
  recorded_at: at('06-10T18:00:00.000Z'),
}, fields);
export const RECORDINGS = [
  recording('rec-1', { title: 'Morning idea about the garden layout', description: 'Raised beds along the fence, herbs near the door.',
    tags: ['garden', 'ideas'], category: 'memory', recorded_at: at('06-14T07:45:00.000Z'), duration_seconds: 74 }),
  recording('rec-2', { title: 'Song sketch in G', category: 'music', metadata: { chords: 'G  D  Em  C\nG  D  C' }, tags: ['sketch'],
    recorded_at: at('06-12T20:10:00.000Z'), duration_seconds: 182 }),
  recording('rec-3', { title: 'Reminder: renew passport', category: 'reminder', recorded_at: at('06-08T12:00:00.000Z'), duration_seconds: 21 }),
];

// Contacts in the vCard model of api/src/contracts/contacts.ts, plus the 3+3
// projection old apps read. Grace holds every kind of field for the detail
// and editor pictures; Alan and Jane have a duplicate each.
type Value = { id: string; value: string; label: string; custom_label: string | null; preferred: boolean };
const value = (id: string, text: string, label = '', preferred = false, custom_label: string | null = null): Value => ({ id, value: text, label, custom_label, preferred });
const emptyName = { display: null, given: null, family: null, middle: null, prefix: null, suffix: null };
const contact = <T extends object>(id: string, given: string, family: string | null, fields: T & { emails?: Value[]; phones?: Value[]; organization?: { name: string | null; department: string | null } }) => {
  const emails = fields.emails ?? [];
  const phones = fields.phones ?? [];
  const organization = fields.organization ?? { name: null, department: null };
  return row({
    id, uid: `urn:uuid:${id}`, version: 1, display_name: [given, family].filter(Boolean).join(' '),
    name: { ...emptyName, given, family }, organization, job_title: null, birthday: null, anniversary: null, notes: null, is_favorite: false,
    emails, phones, addresses: [], urls: [], impp: [], related: [], nicknames: [], categories: [], photo: null, kept_properties: 0,
    created_at: STAMP, updated_at: STAMP,
  }, fields);
};
export const CONTACTS = [
  contact('c-1', 'Grace', 'Hopper', {
    name: { ...emptyName, given: 'Grace', family: 'Hopper', prefix: 'Dr.', middle: 'Brewster' }, display_name: 'Grace Brewster Hopper',
    organization: { name: 'Example Labs', department: 'Research' }, job_title: 'Engineer', is_favorite: true,
    emails: [value('e-1', 'grace@example.com', 'work', true), value('e-2', 'grace.hopper@example.net', 'home')],
    phones: [value('p-1', '+1 555 0100', 'mobile', true), value('p-2', '+1 555 0101', 'work'), value('p-3', '+1 555 0102', 'custom', false, 'Ship')],
    addresses: [{ ...value('a-1', '', 'work'), po_box: null, extended: 'Building 4', street: '1 Example Street', locality: 'Exampleton', region: 'Example State', postal_code: '12345', country: 'Examplia' }],
    urls: [value('u-1', 'https://example.com/grace', 'homepage')], impp: [value('i-1', 'xmpp:grace@example.com', 'work')],
    related: [value('r-1', 'Alan Turing', 'colleague')], nicknames: [value('n-1', 'Amazing Grace', 'short_name')],
    birthday: { year: 1906, month: 12, day: 9 }, anniversary: { year: null, month: 6, day: 1 }, categories: ['Computing', 'Navy'],
    notes: 'Met at the Example Labs open day. Prefers email in the morning.', kept_properties: 2,
  }),
  contact('c-2', 'Alan', 'Turing', { organization: { name: 'Example University', department: null }, emails: [value('e-3', 'alan@example.net')], phones: [value('p-4', '+1 555 0103', 'mobile')] }),
  contact('c-3', 'Katherine', 'Johnson', { emails: [value('e-4', 'katherine@example.org', 'work')] }),
  contact('c-4', 'Margaret', 'Hamilton', { organization: { name: 'Example Labs', department: null }, emails: [value('e-5', 'margaret@example.org', 'work')] }),
  contact('c-5', 'Jane', 'Doe', { emails: [value('e-6', 'jane@example.com', 'home'), value('e-7', 'jane.doe@example.net', 'work')] }),
  contact('c-6', 'Alan', 'M. Turing', { display_name: 'Alan M. Turing', organization: { name: 'Example Institute', department: null }, emails: [value('e-8', 'ALAN@example.net', 'work')], phones: [value('p-5', '+1 555 0104', 'work')] }),
  contact('c-7', 'Jane', 'Doe', { phones: [value('p-6', '+1 555 0105', 'mobile')], emails: [value('e-9', 'jane@example.com')] }),
];
// A member as GET /api/contacts/duplicates sends it: `field_values` holds its
// value of each conflicting field as the server words it (the name with all its parts).
const member = (id: string, fieldValues: Record<string, string | null> = {}) => {
  const found = CONTACTS.find(entry => entry.id === id)!;
  return { id, version: found.version, display_name: found.display_name, organization: found.organization?.name ?? null,
    emails: (found.emails ?? []).map(entry => entry.value), phones: (found.phones ?? []).map(entry => entry.value), photo: null, field_values: fieldValues };
};
export const DUPLICATE_GROUPS = [
  // The family names differ ("Turing", "M. Turing"), so the name is chosen as well as the organisation.
  { id: 'dup-turing', confidence: 'high', large: false,
    members: [member('c-2', { name: 'Alan Turing', organization: 'Example University' }), member('c-6', { name: 'Alan M. Turing', organization: 'Example Institute' })],
    reasons: [{ kind: 'email', detail: 'alan@example.net', a: 'c-2', b: 'c-6' }, { kind: 'name_subset', detail: 'Alan Turing', a: 'c-2', b: 'c-6' }], conflicts: ['name', 'organization'], auto_merge: false },
  { id: 'dup-doe', confidence: 'high', large: false, members: [member('c-5'), member('c-7')],
    reasons: [{ kind: 'email', detail: 'jane@example.com', a: 'c-5', b: 'c-7' }, { kind: 'name', detail: 'Jane Doe', a: 'c-5', b: 'c-7' }], conflicts: [], auto_merge: true },
];
const KEPT_PROPERTIES = [
  { name: 'X-ABShowAs', group: null, params: null, value: 'PERSON' },
  { name: 'ROLE', group: null, params: null, value: 'Rear admiral' },
];


// ── 0.28 data safety: policies, exports, the bin, the admin pages ──
// The default rules allow everything; the pictures of the greyed state set
// one rule through the admin answer below (the policies page) and the
// person's answer (POLICIES_EFFECTIVE) alike.
const POLICY_DEFAULTS: Record<string, unknown> = {
  'mail.mode.download': 'allowed', 'mail.mode.sync': 'allowed', 'mail.mode.new_accounts': 'user_choice', 'mail.provider_delete': 'user_choice',
  'data.export': 'allowed',
  'accounts.add': 'allowed', 'accounts.remove': 'allowed', 'accounts.reset': 'allowed', 'accounts.admin_manage': 'available', 'account.delete': 'allowed', 'data.clear': 'allowed', 'bin.delete': 'allowed',
  'app_lock.required': [], 'app_lock.max_background': 'none', 'app_lock.screenshots': 'allowed',
  // 0.30: sign-in, modules and pages, notifications, phone and offline.
  'auth.two_factor': 'optional', 'auth.password_min_length': 12, 'auth.password_reset_email': 'forbidden', 'auth.session_max_days': 'none',
  'modules.mail': 'allowed', 'modules.calendar': 'allowed', 'modules.contacts': 'allowed', 'modules.recordings': 'allowed', 'pages.music': 'allowed',
  'notifications.detail': 'full', 'contacts.phone_sync': 'allowed', 'contacts.directory': 'organisation', 'offline.copies': 'allowed',
  'modules.chat': 'allowed', 'chat.presence': 'user_choice', 'chat.read_receipts': 'user_choice',
  'chat.retention_days': null, 'chat.attachment_max_mb': 50, 'chat.reach': 'own_groups', 'chat.calls': 'allowed', 'calendar.reach': 'own_groups',
};
const POLICY_VALUES: Record<string, unknown[]> = {
  'mail.mode.new_accounts': ['user_choice', 'download', 'download_delete', 'sync'], 'mail.provider_delete': ['user_choice', 'forbidden', 'required'],
  'accounts.admin_manage': ['available'],
  'app_lock.required': [[]], 'app_lock.max_background': ['none', '900', '300', '60', '0'],
  'auth.two_factor': ['optional', 'required'], 'auth.password_min_length': [12, 14, 16, 20], 'auth.session_max_days': ['none', '30', '14', '7', '1'],
  'notifications.detail': ['full', 'sender', 'none'],
  'chat.presence': ['user_choice', 'on', 'off'], 'chat.read_receipts': ['user_choice', 'on', 'off'],
  'chat.retention_days': [null, 30, 90, 180, 365], 'chat.attachment_max_mb': [10, 25, 50, 100], 'chat.reach': ['own_groups', 'organisation'], 'calendar.reach': ['own_groups', 'organisation'],
  'contacts.directory': ['organisation', 'own_groups'],
};
/** The server's effects of the app lock rules (settings-registry.ts POLICY_EFFECTS), shown under a changed row. */
const APP_LOCK_EFFECTS: Record<string, string> = {
  'app_lock.required': 'People are asked to turn the app lock on at their next start; until then their devices cannot open the locked parts.',
  'app_lock.max_background': 'Devices set to lock later are asked to shorten the time.',
  'app_lock.screenshots': 'Applies in the Android and iPhone apps; browsers cannot block screenshots. On an iPhone a screenshot is still taken but shows a black page, which may not hold in every iOS version.',
};
/** The server's effects of the 0.30 rules the pictures set (settings-registry.ts POLICY_EFFECTS). */
const ORGANISATION_EFFECTS: Record<string, string> = {
  'auth.two_factor': 'People without two-factor authentication have 7 days to set it up; then they can use nothing else until they do.',
  'auth.session_max_days': 'Applies to existing sessions too: an older one signs out at its next use. Nothing is deleted.',
  'offline.copies': 'New offline copies are refused; each browser and app deletes its own copy the next time it is online.',
};
/** One rule set for the pictures: deleting from the bin for good is not allowed. */
const POLICY_SET: Record<string, { value: unknown; reason: string }> = {
  'bin.delete': { value: 'forbidden', reason: 'Your administrator does not allow deleting items from the bin for good.' },
};
const POLICIES_EFFECTIVE = {
  policies: Object.fromEntries(Object.keys(POLICY_DEFAULTS).map(key => [key, key in POLICY_SET
    ? { value: POLICY_SET[key].value, source: 'policy', allowed: false, reason: POLICY_SET[key].reason }
    : { value: POLICY_DEFAULTS[key], source: 'default', allowed: true, reason: null }])),
  revision: 2, acknowledged_revision: 2, rules: [POLICY_SET['bin.delete'].reason],
  two_factor: { required: false, grace_ends_at: null },
};
const POLICIES_ADMIN = {
  policies: Object.fromEntries(Object.keys(POLICY_DEFAULTS).map(key => [key, {
    value: key in POLICY_SET ? POLICY_SET[key].value : POLICY_DEFAULTS[key], source: key in POLICY_SET ? 'policy' : 'default', default: POLICY_DEFAULTS[key],
    values: POLICY_VALUES[key] ?? ['allowed', 'forbidden'], effect: key === 'mail.mode.sync' ? 'Existing Sync accounts keep working.' : key === 'bin.delete' ? 'Items stay in the bin until restored.' : APP_LOCK_EFFECTS[key] ?? ORGANISATION_EFFECTS[key] ?? null,
  }])),
  bin_min_retention: { value: 'forever', source: 'default', default: 'forever', values: ['30', '90', 'forever'], applies: true, effect: 'Applies while deleting from the bin for good is not allowed; people may keep items longer.' },
  revision: 2,
};

/** Chat retention as the Policies page asks for it: nothing waits, and 30 days would delete what the dialog's picture counts. */
const RETENTION_PREVIEW = { messages: 0, files: 0, conversations: 0, waiting: 0, waiting_from: null as string | null };
const RETENTION_PREVIEW_30 = { ...RETENTION_PREVIEW, messages: 128, files: 9, conversations: 6 };
/** 30 days set for everyone the day before, with three chats still in their 24 hours. */
export const RETENTION_WAITING = { ...RETENTION_PREVIEW, waiting: 3, waiting_from: at('06-16T08:00:00.000Z') };
export const POLICIES_ADMIN_RETENTION = {
  ...POLICIES_ADMIN,
  policies: { ...POLICIES_ADMIN.policies, 'chat.retention_days': { ...POLICIES_ADMIN.policies['chat.retention_days'], value: 30, source: 'policy',
    effect: 'Messages older than this are deleted from the chats it applies to, starting 24 hours after a chat\'s time gets shorter; devices delete their copies when next opened. Instance backups made before keep them.' } },
};

// Settings › Export my data: one export being made, one ready whose password waits, one downloaded.
export const EXPORT_CAPABILITIES = {
  allowed: true, reason: null as string | null, provider_copies_default: false, keep_days: 7,
  sections: [{ id: 'mail', label: 'Mail' }, { id: 'contacts', label: 'Contacts' }, { id: 'calendar', label: 'Calendar and ToDo' }, { id: 'recordings', label: 'Recordings and Music' }],
};
const exportJob = <T extends object>(id: string, fields: T) => row({
  id, status: 'ready', phase: 'ready', progress: 100, sections: ['mail', 'contacts'], provider_copies: false, file_size: 1_840_000_000, password_available: true, password_revealed: false,
  error: null, created_at: at('06-15T09:02:00.000Z'), completed_at: at('06-15T09:14:00.000Z'), downloaded_at: null, expires_at: at('06-22T09:14:00.000Z'),
}, fields);
export const EXPORT_JOBS = [
  exportJob('ex-running', { status: 'running', phase: 'collecting', progress: 35, sections: ['mail', 'contacts', 'calendar', 'recordings'], file_size: null, password_available: false,
    created_at: at('06-15T09:28:00.000Z'), completed_at: null, expires_at: null }),
  exportJob('ex-ready', {}),
  exportJob('ex-done', { sections: ['contacts'], file_size: 320_000, password_available: false, password_revealed: true, created_at: at('06-13T18:00:00.000Z'),
    completed_at: at('06-13T18:00:20.000Z'), downloaded_at: at('06-13T18:02:00.000Z'), expires_at: at('06-20T18:00:20.000Z') }),
];

const binItem = <T extends object>(id: string, fields: T) => row({
  id, module: 'contacts', item_type: 'contact', title: '', reason: 'deleted', group_id: null, deleted_at: at('06-13T15:20:00.000Z'), purge_after: at('07-13T15:20:00.000Z'), provider: 'local', origin: null,
}, fields);
export const BIN_ITEMS = [
  binItem('bin-task', { module: 'calendar', item_type: 'task', title: 'Share the updated roadmap draft', provider: 'caldav', origin: 'Team', deleted_at: at('06-15T08:10:00.000Z'), purge_after: at('07-15T08:10:00.000Z') }),
  binItem('bin-contact', { title: 'Margaret Hamilton', deleted_at: at('06-14T11:00:00.000Z'), purge_after: at('07-14T11:00:00.000Z') }),
  binItem('bin-rec', { module: 'recordings', item_type: 'recording', title: 'Reminder: renew passport', deleted_at: at('06-13T15:20:00.000Z') }),
  binItem('bin-cal', { module: 'calendar', item_type: 'calendar', title: 'Garden club', reason: 'calendar_deleted', group_id: 'grp-garden', deleted_at: at('06-12T09:00:00.000Z'), purge_after: at('07-12T09:00:00.000Z') }),
  binItem('bin-cal-ev1', { module: 'calendar', item_type: 'event', title: 'Seed swap', reason: 'calendar_deleted', group_id: 'grp-garden', deleted_at: at('06-12T09:00:00.000Z'), purge_after: at('07-12T09:00:00.000Z') }),
  binItem('bin-cal-ev2', { module: 'calendar', item_type: 'event', title: 'Compost workshop', reason: 'calendar_deleted', group_id: 'grp-garden', deleted_at: at('06-12T09:00:00.000Z'), purge_after: at('07-12T09:00:00.000Z') }),
  binItem('bin-merge-a', { title: 'Jane Doe', reason: 'merged', group_id: 'grp-merge', deleted_at: at('06-11T16:45:00.000Z'), purge_after: at('07-11T16:45:00.000Z') }),
];

// Server settings › Chat encryption, two weeks into the change: two people have not entered their passphrase yet, one more is deactivated, and two chats wait for a device.
const CHAT_ENCRYPTION = {
  accounts: 9, upgraded: 6, waiting: [{ user_id: 'user-casey', name: 'Casey Example', old_copies: 1204 }, { user_id: 'user-finley', name: 'Finley Example', old_copies: 318 }],
  old_copies: 1946, unreadable_copies: 0, classical_chats: 2, window_ends_at: at('07-01T02:10:00.000Z'),
};

// Admin › Backups on an installation whose key was saved; the pictures of the key card, the off state and the old personal backups change this through page.route.
const instanceRun = <T extends object>(id: string, fields: T) => row({
  id, trigger: 'schedule', actor_email: null, status: 'succeeded', file_name: `unihub-instance-202606${id}T033000Z-0.42.0.uhib`, size_bytes: 412_000_000, app_version: '0.42.0', error: null,
  started_at: at('06-15T03:30:00.000Z'), finished_at: at('06-15T03:41:00.000Z'), legacy_chat_copies: 0, removed: false, downloadable: true, key_matches: true,
}, fields);
const INSTANCE_RUNS = [
  instanceRun('15', {}),
  instanceRun('14', { trigger: 'manual', actor_email: 'ada@example.com', status: 'failed', file_name: null, size_bytes: null, error: 'Not enough free space on the shared disk: the backup would leave less than 2 GB.',
    started_at: at('06-14T14:02:00.000Z'), finished_at: at('06-14T14:02:30.000Z'), downloadable: false }),
  instanceRun('13', { size_bytes: 409_000_000, started_at: at('06-13T03:30:00.000Z'), finished_at: at('06-13T03:40:00.000Z'), key_matches: false }),
];
export const INSTANCE_BACKUP = {
  enabled: true, destination: '/app/uploads/instance-backups', destination_source: 'default', destination_problem: null, destination_warning: null,
  key_source: 'generated', key_shown: true, key_fingerprint: '3f9a12c477e0a1b2', include_synced_mail: false, first_run: false, last_restore: null,
  time_utc: '03:30', keep: 14, scheduled: true, schedule_source: 'environment', schedule_defaults: { time_utc: '03:30', keep: 14 }, next_run_at: at('06-16T03:30:00.000Z'), overdue: false,
  last_run: INSTANCE_RUNS[0], last_success: INSTANCE_RUNS[0], kept: { count: 14, bytes: 5_600_000_000, legacy: 0 }, running: false, runs: INSTANCE_RUNS,
  restore_command: 'node /app/api/src/instance-restore.js --file <backup.uhib> --key-file <key>',
};

// ── 0.29 app lock: this person's devices and this device's lock settings ──
// The default device locks nothing, so every other picture is unchanged; the
// app lock pictures answer /devices/current with a lock through page.route.
const WEB_UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
export const DEVICES = [
  { id: 'dev-laptop', current: true, kind: 'web', app_version: null, user_agent: WEB_UA, created_at: at('05-02T09:00:00.000Z'), last_seen_at: at('06-15T09:29:00.000Z'),
    lock: { scope: ['mail', 'contacts'], method: 'pin' }, notifications: true, chat: true },
  { id: 'dev-phone', current: false, kind: 'android', app_version: '0.29.0', user_agent: 'Mozilla/5.0 (Linux; Android 16; Pixel 8a; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36 UniHubAndroid/0.29.0 (29000)',
    created_at: at('05-20T18:00:00.000Z'), last_seen_at: at('06-15T07:10:00.000Z'), lock: { scope: ['app'], method: 'biometric' }, notifications: true, chat: true },
  { id: 'dev-tablet', current: false, kind: 'pwa', app_version: null, user_agent: 'Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    created_at: at('06-01T12:00:00.000Z'), last_seen_at: at('06-12T20:40:00.000Z'), lock: null, notifications: false, chat: true, chat_waiting: true },
];
// The person's devices that are in Chat, as a waiting device lists them, and a request of a waiting one as the approving device shows it.
export const CHAT_DEVICES_IN_CHAT = DEVICES.slice(0, 2).map(({ id, kind, app_version, user_agent }) => ({ id, kind, app_version, user_agent }));
export const CHAT_APPROVAL = { chat_device_id: 'chat-dev-new', device: { id: 'dev-new', kind: 'web', app_version: null, user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36' },
  requested_at: at('06-15T09:29:40.000Z'), code: '481516234', signed_in_at: at('06-15T09:27:00.000Z') };

// The chat with Blair Example as a morning of calls: every kind of entry, the newest a missed one.
const callEntry = (id: string, time: string, outcome: string, from_me: boolean, minutes = 0) => ({
  kind: 'call', id, seq: 1, from_me, created_at: at(`06-15T${time}:00.000Z`),
  call: { call_id: id, outcome, caller_user_id: from_me ? 'user-ada' : 'user-blair', callee_user_id: from_me ? 'user-blair' : 'user-ada', started_at: at(`06-15T${time}:00.000Z`),
    answered_at: minutes ? at(`06-15T${time}:10.000Z`) : null, ended_at: at(`06-15T${time.slice(0, 3)}${String(Number(time.slice(3)) + minutes).padStart(2, '0')}:10.000Z`) },
});
export const CHAT_CALL_THREAD = { 'chat-blair': [
  { kind: 'message', id: 'cb1', seq: 1, sender_user_id: 'user-blair', sender_name: 'Blair Example', from_me: false, text: 'Can you talk for a minute?', former_colleague: false, mentions: [], mentions_me: false,
    read_by: null, files: [], reply_to: null, edited: false, deleted: false, unreadable: false, created_at: at('06-15T08:10:00.000Z'), delivery: null, edit_state: null, error: null },
  callEntry('call-a', '08:12', 'answered', true, 5),
  callEntry('call-b', '08:40', 'declined', true),
  callEntry('call-c', '08:52', 'missed', true),
  callEntry('call-d', '09:05', 'failed', false),
  callEntry('call-e', '09:21', 'missed', false),
] };
/** A call that was answered three minutes and seven seconds before the fixed time. */
export const CALL_ANSWERED_AT = at('06-15T09:26:53.000Z');

// A group chat's call as Ada's page shows it: the chat's name, and its people in the order they joined, those still rung last.
const inCall = (name: string, fields: { state?: string; speaking?: boolean; muted?: boolean } = {}) =>
  ({ user_id: `user-${name.split(' ')[0].toLowerCase()}`, name, state: 'joined', speaking: false, muted: false, ...fields });
const GROUP_CALL_PEOPLE = [
  inCall('Blair Example', { speaking: true }), inCall('Ada Example'), inCall('Alex Example', { muted: true }), inCall('Casey Example', { state: 'ringing' }),
  inCall('Katherine Johnson-Example of the Accounting Office', { state: 'ringing' }), inCall('Finley Example'), inCall('Grace Hopper', { muted: true }), inCall('Drew Example'),
];
/** The call of "Warehouse planning" with the first `people` of them: two talk, five with two still rung, eight fill it. */
export const groupCall = (people: number, fields: Record<string, unknown> = {}) => ({
  conversation_id: 'chat-planning', peer: { user_id: null, name: 'Warehouse planning' }, incoming: true, state: 'active', answered_at: CALL_ANSWERED_AT,
  members: GROUP_CALL_PEOPLE.slice(0, people).map(member => (people === 8 ? { ...member, state: 'joined' } : member)), ...fields,
});
/** The same call ringing for Ada: Blair started it. */
export const GROUP_CALL_RINGING = groupCall(3, { state: 'ringing', here: false, answered_at: null,
  members: [inCall('Blair Example'), inCall('Ada Example', { state: 'ringing' }), inCall('Alex Example', { state: 'ringing' })] });
/** The chat's call going on without Ada, for the bar with "Join". */
export const groupCallGoingOn = (people: number) => ({ 'chat-planning': { id: 'call-g', started_at: at('06-15T09:24:00.000Z'), people, full: people === 8 } });
// The group chat's earlier calls: one that four people were in, one of Ada's that nobody joined, one she missed.
const groupCallEntry = (id: string, time: string, outcome: string, caller: string, people: number, minutes = 0) => ({
  ...callEntry(id, time, outcome, caller === USER.id, minutes), call: { ...callEntry(id, time, outcome, caller === USER.id, minutes).call, caller_user_id: caller, callee_user_id: null, people },
});
export const CHAT_GROUP_CALL_THREAD = { 'chat-planning': [
  { ...CHAT_CALL_THREAD['chat-blair'][0], id: 'cg1', text: 'Shall we go through the count together?' },
  groupCallEntry('call-ga', '08:12', 'answered', 'user-blair', 4, 12),
  groupCallEntry('call-gb', '08:40', 'missed', USER.id, 1),
  groupCallEntry('call-gc', '09:05', 'missed', 'user-alex', 1),
] };

const DEVICE_SETTINGS_OFF = {
  app_lock_scope: { value: [], source: 'default', locked: false },
  app_lock_relock_after: { value: '60', source: 'default', locked: false },
  app_lock_on_device_lock: { value: true, source: 'default', locked: false },
};
export const CURRENT_DEVICE = {
  device: { ...DEVICES[0], lock: null }, settings: DEVICE_SETTINGS_OFF,
  compliance: { meets: true, required: [], max_background: null, reason: null }, policy: { screenshots: 'allowed' },
};
/** The same device with Mail and Contacts locked under a rule that requires them and allows 5 minutes at most. */
export const CURRENT_DEVICE_LOCKED = {
  device: DEVICES[0],
  settings: {
    app_lock_scope: { value: ['mail', 'contacts'], source: 'user', locked: false, floor: ['mail', 'contacts'] },
    app_lock_relock_after: { value: '60', source: 'user', locked: false, floor: '300' },
    app_lock_on_device_lock: { value: true, source: 'default', locked: false },
  },
  compliance: { meets: true, required: ['mail', 'contacts'], max_background: '300', reason: 'Your administrator requires the app lock for Mail and Contacts.' },
  policy: { screenshots: 'allowed' },
};
/** The person's rules with the app lock required (the reasons are the server's, settings-registry.ts), for the app lock pictures. */
export const POLICIES_EFFECTIVE_APP_LOCK = {
  ...POLICIES_EFFECTIVE,
  policies: { ...POLICIES_EFFECTIVE.policies,
    'app_lock.required': { value: ['mail', 'contacts'], source: 'policy', allowed: false, reason: CURRENT_DEVICE_LOCKED.compliance.reason },
    'app_lock.max_background': { value: '300', source: 'policy', allowed: false, reason: 'Your administrator allows at most 5 minutes in the background before UniHub locks again.' },
  },
  rules: [...POLICIES_EFFECTIVE.rules, CURRENT_DEVICE_LOCKED.compliance.reason, 'Your administrator allows at most 5 minutes in the background before UniHub locks again.'],
};
/** The administrator's answer with the app lock rules set, for the Policies picture. */
export const POLICIES_ADMIN_APP_LOCK = {
  ...POLICIES_ADMIN,
  policies: { ...POLICIES_ADMIN.policies,
    'app_lock.required': { ...POLICIES_ADMIN.policies['app_lock.required'], value: ['mail', 'contacts'], source: 'policy' },
    'app_lock.max_background': { ...POLICIES_ADMIN.policies['app_lock.max_background'], value: '300', source: 'policy' },
  },
};

// ── 0.30 organisation: people, groups, a group's rules, setup links, required two-factor authentication ──
/** Server settings › Storage: two folders, nobody listed per person. */
const SERVER_STORAGE = {
  generated_at: at('06-15T09:00:00.000Z'),
  totals: { users: 6, active_users: 5, mail_accounts: 4, emails: 1830, contacts: 212, calendar_events: 96, bytes: 734_003_200, files: 1204 },
  sections: [
    { key: 'mail', label: 'Mail attachments', bytes: 512_000_000, files: 940, path_exists: true, scan_error: null },
    { key: 'recordings', label: 'Recordings', bytes: 222_003_200, files: 264, path_exists: true, scan_error: null },
  ],
  users: [],
};

const ALL_PERMISSIONS = ['users.read', 'users.manage', 'server.settings', 'storage.read', 'audit.read', 'groups.manage', 'admins.manage', 'owner.transfer', 'contacts.books.manage', 'calendars.manage'];
/** The administrator of the server pages is the owner: every permission, so every control shows. */
const OWNER = { ...USER, role: 'owner' as const, permissions: ALL_PERMISSIONS, manages_groups: false, two_factor_enabled: true };
export const GROUPS = [
  { id: 'grp-support', name: 'Support', description: 'Customer support, both shifts', member_count: 4, manager_count: 2, has_policies: true },
  { id: 'grp-finance', name: 'Finance', description: 'Invoices, payroll and the year-end close', member_count: 3, manager_count: 1, has_policies: true },
  { id: 'grp-night', name: 'Night shift', description: null, member_count: 1, manager_count: 0, has_policies: false },
];
const inGroup = (id: string, role: 'member' | 'manager' = 'member') => ({ id, name: GROUPS.find(group => group.id === id)!.name, role });
const personRow = <T extends object>(id: string, email: string, full_name: string | null, fields: T) => row({
  id, email, full_name, role: 'user', status: 'active', is_active: true, two_factor_enabled: true, two_factor_grace_ends_at: null as string | null,
  groups: [] as ReturnType<typeof inGroup>[], created_at: at('01-12T09:00:00.000Z'), last_active_at: at('06-15T08:50:00.000Z') as string | null,
}, fields);
export const PEOPLE = [
  personRow(USER.id, USER.email, USER.full_name, { role: 'owner' }),
  personRow('user-grace', 'grace@example.com', 'Grace Hopper', { role: 'admin', groups: [inGroup('grp-support', 'manager')], last_active_at: at('06-14T17:20:00.000Z') }),
  personRow('user-alex', 'alex@example.com', 'Alex Example', { groups: [inGroup('grp-support', 'manager'), inGroup('grp-finance')], two_factor_enabled: false, two_factor_grace_ends_at: at('06-20T09:00:00.000Z') }),
  personRow('user-blair', 'blair@example.com', 'Blair Example', { groups: [inGroup('grp-support')], last_active_at: at('06-12T11:00:00.000Z') }),
  personRow('user-katherine', 'katherine.johnson-example@accounting.example.com', 'Katherine Johnson-Example of the Accounting Office', {
    groups: [inGroup('grp-support'), inGroup('grp-finance', 'manager'), inGroup('grp-night')], two_factor_enabled: false, last_active_at: at('06-15T06:05:00.000Z') }),
  personRow('user-casey', 'casey@example.com', 'Casey Example', { status: 'invited', two_factor_enabled: false, groups: [inGroup('grp-finance')], last_active_at: null }),
  personRow('user-robin', 'robin@example.org', null, { status: 'not_set_up', two_factor_enabled: false, last_active_at: null }),
  personRow('user-drew', 'drew@example.com', 'Drew Example', { status: 'inactive', is_active: false, two_factor_enabled: false, last_active_at: at('05-02T16:30:00.000Z') }),
];
const groupDetail = (id: string) => {
  const group = GROUPS.find(entry => entry.id === id);
  if (!group) return null;
  const members = PEOPLE.flatMap(person => person.groups.filter(entry => entry.id === id).map(entry => ({ id: person.id, email: person.email, full_name: person.full_name, role: entry.role, added_at: at('03-02T10:00:00.000Z') })));
  return { group, can_manage: true, members };
};
/** Support requires two-factor authentication and locks sooner than Everyone; the rest is Everyone's. */
const GROUP_POLICY_SET: Record<string, unknown> = { 'auth.two_factor': 'required', 'auth.session_max_days': '14', 'offline.copies': 'forbidden' };
const groupPolicies = (id: string) => {
  const group = GROUPS.find(entry => entry.id === id);
  if (!group) return null;
  const set = id === 'grp-support' ? GROUP_POLICY_SET : {};
  return {
    // A group's page: its own value where it sets one, else Everyone's; `default` is Everyone's, and only values at least as strict are listed.
    policies: Object.fromEntries(Object.entries(POLICIES_ADMIN.policies).map(([key, policy]) => {
      const from = Math.max(0, policy.values.findIndex(value => JSON.stringify(value) === JSON.stringify(policy.value)));
      return [key, { ...policy, default: policy.value, value: key in set ? set[key] : policy.value, source: key in set ? 'policy' : 'default',
        values: key === 'mail.mode.new_accounts' || key === 'app_lock.required' ? policy.values : policy.values.slice(from),
        effect: policy.effect }];
    })),
    bin_min_retention: POLICIES_ADMIN.bin_min_retention, revision: 2, target: { kind: 'group', id, name: group.name },
  };
};
/** Casey's setup link, as the public page reads it. */
export const INVITE = {
  email: 'casey@example.com', full_name: 'Casey Example', expires_at: at('06-22T09:30:00.000Z'), rules_revision: 2,
  data_rules: ['Your administrator requires two-factor authentication. You have 7 days to set it up.', 'Your administrator requires passwords of at least 14 characters.', POLICY_SET['bin.delete'].reason],
};
/** A person whose 7 days to set up two-factor authentication ended: the prompt stands in place of the app. */
export const POLICIES_EFFECTIVE_TWO_FACTOR = {
  ...POLICIES_EFFECTIVE,
  policies: { ...POLICIES_EFFECTIVE.policies, 'auth.two_factor': { value: 'required', source: 'policy', allowed: false, reason: 'Your administrator requires two-factor authentication.' } },
  rules: [...POLICIES_EFFECTIVE.rules, 'Your administrator requires two-factor authentication.'],
  two_factor: { required: true, grace_ends_at: at('06-12T09:00:00.000Z') },
};

export interface ApiReply { status?: number; body: unknown }
type Handler = (url: URL, method: string, body: unknown) => ApiReply | undefined;
// ── Security and logs (0.41) ─────────────────────────────────────
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const CHROME_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ANDROID_APP = 'Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile UniHubAndroid/0.41.0 (41000)';
const finding = (id: string, rule: string, fields: Record<string, unknown>) => ({
  id, created_at: at('06-15T08:02:00.000Z'), last_seen_at: at('06-15T08:02:00.000Z'), rule, state: 'open', user: null, device: null, network: null, label: null, hits: 1,
  details: null, acknowledged: false, reviewed_at: null, reviewed_by: null, ...fields,
});
export const SECURITY_FINDINGS = {
  unacknowledged: 3,
  open: [
    finding('f-new-device', 'new-device', { user: { id: 'user-grace', email: 'grace@example.com', full_name: 'Grace Hopper' },
      device: { id: 'dev-grace-new', user_agent: FIREFOX_LINUX, signed_in: true }, network: '203.0.113.0/24', label: { name: 'Office', mode: 'allowed' }, details: { entry: 'e-1' } }),
    finding('f-attack', 'attack.network', { last_seen_at: at('06-15T07:40:00.000Z'), network: '198.51.100.0/24', hits: 14, details: { failures: 14, accounts: 3 } }),
    finding('f-guessed', 'guessed', { last_seen_at: at('06-14T22:17:00.000Z'), user: { id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example' },
      device: { id: 'dev-alex-new', user_agent: CHROME_WINDOWS, signed_in: true }, network: '192.0.2.0/24', hits: 6 }),
    finding('f-admin-change', 'admin-change', { last_seen_at: at('06-13T16:05:00.000Z'), acknowledged: true, user: { id: 'user-grace', email: 'grace@example.com', full_name: 'Grace Hopper' },
      details: { action: 'auth.two_factor_disabled', entry: 'e-2' } }),
  ],
  reviewed: [
    finding('f-old-1', 'new-device', { state: 'fine', acknowledged: true, last_seen_at: at('06-10T09:12:00.000Z'), reviewed_at: at('06-10T10:00:00.000Z'), reviewed_by: { id: USER.id, email: USER.email },
      user: { id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example' }, device: { id: 'dev-alex-app', user_agent: ANDROID_APP, signed_in: true }, network: '203.0.113.0/24', label: { name: 'Office', mode: 'allowed' } }),
    finding('f-old-2', 'reported', { state: 'ended', acknowledged: true, last_seen_at: at('06-08T19:30:00.000Z'), reviewed_at: at('06-08T19:41:00.000Z'), reviewed_by: { id: 'user-grace', email: 'grace@example.com' },
      user: { id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example' }, device: { id: 'dev-gone', user_agent: null, signed_in: false }, network: '198.51.100.0/24' }),
  ],
};
export const SECURITY_SUMMARY = {
  settings: { checks: true, rules: { attacks: true, new_device: true, admin_changes: true, mass_changes: false }, ip_retention_days: 90 },
  open: 4, unacknowledged: 3, single_address: null,
  proxies: { socket: '127.0.0.1', hops: [{ address: '203.0.113.7', trusted: false }, { address: '172.20.0.8', trusted: false }], resolved: '172.20.0.8', configured: ['127.0.0.1/32'], saved: null },
};
export const SECURITY_NETWORKS = [
  { network: '203.0.113.0/24', label: { name: 'Office', mode: 'allowed' }, people: 5, sign_ins: 212, first_seen_at: at('01-08T08:00:00.000Z'), last_seen_at: at('06-15T08:02:00.000Z'), known_for: 2 },
  { network: '192.0.2.0/24', label: null, people: 1, sign_ins: 3, first_seen_at: at('06-14T22:17:00.000Z'), last_seen_at: at('06-14T22:20:00.000Z'), known_for: 0 },
  { network: '2001:db8:42::/64', label: { name: 'Hosting providers', mode: 'flag' }, people: 1, sign_ins: 1, first_seen_at: at('06-02T03:10:00.000Z'), last_seen_at: at('06-02T03:10:00.000Z'), known_for: 0 },
];
export const SECURITY_LABELS = [
  { name: 'Hosting providers', mode: 'flag', range_count: 1840, updated_at: at('05-20T10:00:00.000Z') },
  { name: 'Office', mode: 'allowed', range_count: 2, updated_at: at('01-08T09:00:00.000Z') },
];
const securityEvent = (id: string, createdAt: string, action: string, fields: Record<string, unknown> = {}) => ({
  id, createdAt: at(createdAt), action, actor: { id: 'user-grace', email: 'grace@example.com' }, target: { id: 'user-grace', email: 'grace@example.com' },
  ipAddress: '203.0.113.7', requestId: null, details: null, kind: 'signins', userAgent: FIREFOX_LINUX, source: 'web', label: { name: 'Office', mode: 'allowed' }, ...fields,
});
export const SECURITY_EVENTS = [
  securityEvent('e-1', '06-15T08:02:00.000Z', 'auth.signin', { details: { new_device: true, new_network: false } }),
  securityEvent('e-3', '06-15T07:40:00.000Z', 'auth.signin_failed', { kind: 'failed', actor: null, target: null, ipAddress: '198.51.100.23', label: null, userAgent: null }),
  securityEvent('e-4', '06-14T16:30:00.000Z', 'admin.role_changed', { kind: 'administration', actor: { id: USER.id, email: USER.email }, target: { id: 'user-grace', email: 'grace@example.com' }, details: { role: 'admin' } }),
  securityEvent('e-2', '06-13T16:05:00.000Z', 'auth.two_factor_disabled', { kind: 'account' }),
  securityEvent('e-5', '06-13T09:00:00.000Z', 'auth.signin', { actor: { id: 'user-alex', email: 'alex@example.com' }, target: { id: 'user-alex', email: 'alex@example.com' }, userAgent: ANDROID_APP, source: 'android' }),
];
export const SIGN_INS = [
  { id: 's-1', created_at: at('06-15T09:10:00.000Z'), kind: 'signin', user_agent: FIREFOX_LINUX, ip_address: '203.0.113.7', this_device: true, new_device: false, new_network: false, can_report: false },
  { id: 's-2', created_at: at('06-14T22:17:00.000Z'), kind: 'signin', user_agent: CHROME_WINDOWS, ip_address: '192.0.2.44', this_device: false, new_device: true, new_network: true, can_report: true },
  { id: 's-3', created_at: at('06-14T22:15:00.000Z'), kind: 'failed', user_agent: CHROME_WINDOWS, ip_address: '192.0.2.44', this_device: false, new_device: false, new_network: false, can_report: false },
  { id: 's-4', created_at: at('06-12T07:55:00.000Z'), kind: 'signin', user_agent: ANDROID_APP, ip_address: '203.0.113.7', this_device: false, new_device: false, new_network: false, can_report: true },
];
export const LOGS_SUMMARY = {
  settings: { activity_retention_days: 90, level: 'debug', debug_until: at('06-16T08:40:00.000Z') }, activity: true,
  days: [{ day: '2026-06-15', bytes: 482_113 }, { day: '2026-06-14', bytes: 1_903_442 }, { day: '2026-06-13', bytes: 1_211_020 }],
};
const GRACE = { id: 'user-grace', email: 'grace@example.com', full_name: 'Grace Hopper' };
const ALEX = { id: 'user-alex', email: 'alex@example.com', full_name: 'Alex Example' };
const activity = (id: string, createdAt: string, fields: Record<string, unknown>) => ({
  id, created_at: at(createdAt), actor: GRACE, owner: GRACE, source: 'web', ip_address: '203.0.113.7', device_id: 'dev-grace', module: 'mail', action: 'moved', item_type: 'email',
  item_id: null, item_count: 1, item_ids: null, from_ref: null, to_ref: null, resource: null, request_id: null, details: null, ...fields,
});
export const ACTIVITY_ENTRIES = [
  activity('a-1', '06-15T09:14:00.000Z', { item_count: 3, from_ref: 'inbox', to_ref: 'archive' }),
  activity('a-2', '06-15T09:02:00.000Z', { actor: null, owner: ALEX, source: 'rule', ip_address: null, device_id: null, to_ref: 'newsletters' }),
  activity('a-3', '06-15T08:47:00.000Z', { actor: ALEX, owner: ALEX, source: 'android', ip_address: '192.0.2.44', module: 'contacts', action: 'binned', item_type: 'contact', item_count: 12 }),
  activity('a-4', '06-15T08:30:00.000Z', { module: 'settings', action: 'changed', item_type: 'user', details: { keys: ['mail.threaded', 'mail.signature'], values: { 'mail.threaded': [false, true] } } }),
  activity('a-5', '06-15T08:12:00.000Z', { module: 'calendar', action: 'shared', item_type: 'calendar', resource: { kind: 'calendar', id: 'cal-team' } }),
  activity('a-6', '06-15T07:58:00.000Z', { actor: null, owner: ALEX, source: 'sync', ip_address: null, device_id: null, action: 'deleted', item_count: 2 }),
  activity('a-7', '06-15T07:31:00.000Z', { actor: ALEX, owner: ALEX, ip_address: '192.0.2.44', module: 'chat', action: 'wrote', item_type: 'message' }),
];
export const ACTIVITY_NOTICE = { turned_on_by: 'Ada Example', turned_on_at: at('06-01T10:00:00.000Z'), retention_days: 90, ip_retention_days: 90 };
export const APP_LOG_LINES = [
  { time: at('06-15T09:21:07.412Z'), level: 'error', area: 'MAIL', section: 'mail', provider: 'imap', msg: 'Sync failed', account_id: 'acct-work', user_id: 'user-grace', error: 'A0004 NO [UNAVAILABLE] Temporary authentication failure', attempt: 3 },
  { time: at('06-15T09:20:41.090Z'), level: 'warn', area: 'CALDAV', section: 'calendar', provider: 'caldav', msg: 'Calendar server answered slowly', account_id: 'cal-acct-1', ms: 8412 },
  { time: at('06-15T09:02:00.004Z'), level: 'warn', area: 'PUSH', section: 'system', provider: 'push', msg: 'A push subscription has expired and was removed', device: 'dev-phone' },
  { time: at('06-15T08:40:12.300Z'), level: 'warn', area: 'LOG', section: 'admin', msg: 'Level set to debug for 24 hours' },
];

type Route = [method: string, path: RegExp, handler: Handler];

const ok = (body: unknown): ApiReply => ({ body });

// ── 0.31 shared address books and the company directory ──
// Company is every active person; Suppliers is a book the synthetic person made and shares; Press contacts is shared with them to read.
const DIRECTORY_FIELDS: Record<string, { phone: string | null; job_title: string | null; department: string | null }> = {
  [USER.id]: { phone: '+1 555 0140', job_title: 'Operations lead', department: 'Operations' },
  'user-grace': { phone: '+1 555 0141', job_title: 'Head of support', department: 'Support' },
  'user-alex': { phone: '+1 555 0142', job_title: 'Support agent', department: 'Support' },
  'user-blair': { phone: null, job_title: 'Support agent', department: 'Support' },
  'user-katherine': { phone: '+1 555 0144', job_title: 'Senior accountant for payroll and the year-end close', department: 'Finance' },
};
export const DIRECTORY = PEOPLE.filter(person => person.is_active).map(person => ({
  user_id: person.id, full_name: person.full_name, email: person.email, ...(DIRECTORY_FIELDS[person.id] ?? { phone: null, job_title: null, department: null }),
  groups: person.groups.map(({ id, name }) => ({ id, name })), version: 1,
}));
const book = (id: string, name: string, description: string | null, permission: 'read' | 'edit' | 'manage', contacts: unknown[]) =>
  ({ id, name, description, permission, contact_count: contacts.length, created_at: STAMP, updated_at: STAMP, contacts });
export const BOOKS = [
  book('company', 'Company', null, 'read', DIRECTORY.map(entry => contact(entry.user_id, entry.full_name ?? entry.email, null, {
    name: { ...emptyName, display: entry.full_name }, organization: { name: null, department: entry.department }, job_title: entry.job_title,
    emails: [value(`${entry.user_id}-email`, entry.email, 'work', true)], phones: entry.phone ? [value(`${entry.user_id}-phone`, entry.phone, 'work', true)] : [],
  }))),
  book('book-suppliers', 'Suppliers', 'Who we order from, and who to call when a delivery is late', 'manage', [
    contact('bc-1', 'Maria', 'Okafor', { organization: { name: 'Example Paper Ltd', department: 'Sales' }, job_title: 'Account manager',
      emails: [value('be-1', 'maria.okafor@paper.example.com', 'work', true)], phones: [value('bp-1', '+1 555 0160', 'work', true), value('bp-2', '+1 555 0161', 'mobile')],
      notes: 'Orders before Wednesday noon ship the same week.' }),
    contact('bc-2', 'Jonas', 'Lindqvist', { organization: { name: 'Example Couriers', department: null }, emails: [value('be-2', 'dispatch@couriers.example.net', 'work')], phones: [value('bp-3', '+1 555 0162', 'work')] }),
    contact('bc-3', 'Priya', 'Raman', { organization: { name: 'Example Print Works', department: null }, emails: [value('be-3', 'priya@printworks.example.org', 'work')] }),
    contact('bc-4', 'Grace', 'Hopper', { organization: { name: 'Example Labs', department: 'Research' }, emails: [value('be-4', 'grace@example.com', 'work')] }),
  ]),
  book('book-press', 'Press contacts', null, 'read', [
    contact('bc-5', 'Sam', 'Reporter', { organization: { name: 'The Example Courier', department: null }, emails: [value('be-5', 'sam@courier.example.org', 'work')] }),
    contact('bc-6', 'Noor', 'Haddad', { organization: { name: 'Example Radio', department: 'News desk' }, phones: [value('bp-4', '+1 555 0170', 'work')] }),
  ]),
];
const BOOK_SHARES = [
  { principal: { kind: 'user', id: USER.id }, name: USER.full_name, email: USER.email, permission: 'manage' },
  { principal: { kind: 'group', id: 'grp-support' }, name: 'Support', email: null, permission: 'edit' },
  { principal: { kind: 'user', id: 'user-katherine' }, name: 'Katherine Johnson-Example of the Accounting Office', email: 'katherine.johnson-example@accounting.example.com', permission: 'read' },
];
const BOOK_BIN = [binItem('bin-book-1', { title: 'Old Example Stationers', deleted_at: at('06-13T10:00:00.000Z'), purge_after: at('07-13T10:00:00.000Z') })];
const adminBook = ({ contacts: _contacts, permission: _permission, ...fields }: typeof BOOKS[number], created_by: string | null, deleted_at: string | null = null) => {
  const creator = PEOPLE.find(person => person.id === created_by);
  return { ...fields, created_by: creator ? { id: creator.id, full_name: creator.full_name, email: creator.email } : null, deleted_at };
};
const ADMIN_BOOKS = [
  adminBook(BOOKS[1], USER.id), adminBook(BOOKS[2], 'user-grace'),
  adminBook(book('book-night', 'Night shift handover', 'Numbers the night shift needs', 'manage', [1, 2, 3]), null),
  adminBook(book('book-fair', 'Trade fair 2025', null, 'manage', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'user-alex', at('06-09T14:00:00.000Z')),
];
// Calendars others share with the synthetic person (0.32): a colleague's at
// edit and at free/busy, a group's at contribute, the organisation's (one
// archived), and an own calendar with a pending offer. The reference screens
// answer the calendar list and the events with these; every other screen
// keeps the person's own three.
const colleague = (id: 'user-alex' | 'user-blair') => { const { email, full_name } = PEOPLE.find(entry => entry.id === id)!; return { id, email, full_name }; };
const reached = (id: string, name: string, color: string, permission: string, whose: object) => ({
  ...calendar(id, name, color, false, { write_block: permission === 'edit' ? null : 'read_only', takes_undated_tasks: permission === 'edit', takes_assignees: permission !== 'freebusy', auto_todo_enabled: permission !== 'freebusy' }),
  account_display_name: null, permission, owner_kind: 'user', owner: null, group: null, archived: false, offer: null,
  view: { is_visible: true, color, notify_changes: false }, ...whose,
});
export const SHARED_CALENDARS = [
  ...CALENDARS.map(entry => ({ ...entry, permission: 'manage', owner_kind: 'user', owner: null, group: null, archived: false,
    offer: entry.id === 'cal-work' ? { to: colleague('user-blair'), by: null } : null, view: { is_visible: true, color: entry.color, notify_changes: entry.id === 'cal-personal' } })),
  reached('cal-rota', 'Support rota', '#8b5cf6', 'edit', { user_id: 'user-blair', account_id: 'cal-acct-blair', owner: colleague('user-blair') }),
  reached('cal-travel', 'Travel', '#ec4899', 'freebusy', { user_id: 'user-alex', account_id: 'cal-acct-alex', owner: colleague('user-alex') }),
  reached('cal-meetings', 'Team meetings', '#22c55e', 'contribute', { user_id: null, account_id: null, owner_kind: 'group', group: { id: 'grp-support', name: 'Support' } }),
  reached('cal-holidays', 'Company holidays', '#f97316', 'read', { user_id: null, account_id: null, owner_kind: 'organisation' }),
  reached('cal-move', 'Office move 2025', '#64748b', 'read', { user_id: null, account_id: null, owner_kind: 'organisation', archived: true }),
];
const point = (id: string, title: string, done: boolean, position: number, by: { id: string; full_name: string | null }) =>
  ({ ...subtask('ev-meeting', id, title, done, position), user_id: null, created_by: by.id, created_by_name: by.full_name });
/** The group's weekly meeting: a contributor reads it and adds subtasks; each says who added it. */
export const SHARED_MEETING = task('ev-meeting', {
  user_id: null, calendar_id: 'cal-meetings', color: '#22c55e', title: 'Weekly support meeting', location: 'Room 2',
  description: 'Bring what the team should decide. Alex keeps the notes.', start_time: at('06-15T15:00:00.000Z'), end_time: at('06-15T16:00:00.000Z'),
  subtasks: [
    point('pt-1', 'Rota for July', true, 0, colleague('user-alex')),
    point('pt-2', 'New ticket categories', false, 1, colleague('user-blair')),
    point('pt-3', 'Printer in room 2 keeps jamming', false, 2, USER),
  ],
});
export const SHARED_EVENTS = [
  ...TASKS.filter(entry => !entry.is_todo_only),
  SHARED_MEETING,
  task('ev-busy', { user_id: 'user-alex', calendar_id: 'cal-travel', color: '#ec4899', title: 'Busy', start_time: at('06-15T11:00:00.000Z'), end_time: at('06-15T12:30:00.000Z') }),
  task('ev-shift', { user_id: 'user-blair', calendar_id: 'cal-rota', color: '#8b5cf6', title: 'Late shift: Blair', start_time: at('06-16T12:00:00.000Z'), end_time: at('06-16T20:00:00.000Z') }),
  task('ev-holiday', { user_id: null, calendar_id: 'cal-holidays', color: '#f97316', title: 'Midsummer, office closed', all_day: true, start_time: at('06-19T00:00:00.000Z'), end_time: at('06-20T00:00:00.000Z') }),
];
// Team tasks: a list the synthetic person manages and shares, with tasks
// given to colleagues, one in progress that is a project (a task with
// subtasks), one given to someone who no longer sees the list, and two done.
const given = (id: string | null, by: string | null = USER.id, sees = true) => {
  const person = PEOPLE.find(entry => entry.id === id);
  return { assignee: person ? { id: person.id, name: person.full_name ?? person.email, sees } : null, assigned_by_name: person ? PEOPLE.find(entry => entry.id === by)?.full_name ?? null : null };
};
const step = (id: string, title: string, state: 'open' | 'in_progress' | 'done', position: number, due_date: string | null, assignee: string | null, by: string = USER.id, project = 'team-checklist') =>
  ({ ...subtask(project, id, title, state === 'done', position), state, due_date, created_by: USER.id, created_by_name: USER.full_name, ...given(assignee, by) });
const teamTask = <T extends object>(id: string, fields: T) => task(id, { calendar_id: 'cal-launch', color: '#a855f7', is_todo_only: true, ...given(null), ...fields });
export const TEAM_CALENDARS = [
  ...CALENDARS,
  { ...calendar('cal-launch', 'Website launch', '#a855f7'), permission: 'manage', owner_kind: 'user', owner: null, group: null, archived: false, offer: null },
];
export const TEAM_TASKS = [
  ...TASKS,
  teamTask('team-newsletter', { title: 'Write the announcement for the newsletter', is_todo_only: false, all_day: true, start_time: at('06-18T00:00:00.000Z'), end_time: at('06-19T00:00:00.000Z'), sort_rank: 1, ...given('user-blair') }),
  teamTask('team-quotes', { title: 'Collect quotes from three print shops', sort_rank: 2 }),
  teamTask('team-redirects', { title: 'Check the redirect list with the hosting provider, including the old campaign addresses', is_todo_only: false,
    start_time: at('06-12T09:00:00.000Z'), end_time: at('06-12T10:00:00.000Z'), sort_rank: 3, ...given('user-katherine') }),
  teamTask('team-checklist', { title: 'Prepare the launch checklist', todo_status: 'in_progress', is_todo_only: false, start_time: at('06-15T13:00:00.000Z'), end_time: at('06-15T14:00:00.000Z'),
    sort_rank: 4, ...given(USER.id, 'user-blair'), subtasks: [
      step('step-1', 'Draft the checklist', 'done', 0, null, USER.id),
      step('step-2', 'Review it with the support team', 'in_progress', 1, '2026-06-16', 'user-blair'),
      step('step-3', 'Test the contact form on a phone', 'open', 2, '2026-06-12', USER.id, 'user-blair'),
      step('step-4', 'Check the imprint and the privacy page', 'open', 3, null, null),
      step('step-5', 'Sign off', 'open', 4, '2026-06-19', 'user-katherine'),
    ] }),
  teamTask('team-translate', { title: 'Translate the landing page', todo_status: 'in_progress', sort_rank: 5, ...given('user-drew', USER.id, false) }),
  teamTask('team-photographer', { title: 'Book the photographer', todo_status: 'done', done_at: at('06-14T15:20:00.000Z'), ...given('user-blair') }),
  teamTask('team-date', { title: 'Agree on the launch date', todo_status: 'done', done_at: at('06-10T11:05:00.000Z') }),
];
// The board of all lists: the calendar server's list shows in ToDo too, with a task in progress and one to do.
export const ALL_LISTS_CALENDARS = TEAM_CALENDARS.map(entry => entry.id === 'cal-team' ? { ...entry, auto_todo_enabled: true } : entry);
export const ALL_LISTS_TASKS = [
  ...TEAM_TASKS,
  task('server-rota', { calendar_id: 'cal-team', color: '#f59e0b', title: 'Send the rota for July to the team', todo_status: 'in_progress', sort_rank: 6, start_time: at('06-17T09:00:00.000Z'), end_time: at('06-17T09:30:00.000Z') }),
  task('server-room', { calendar_id: 'cal-team', color: '#f59e0b', title: 'Book the meeting room for the review', sort_rank: 7, start_time: at('06-22T13:00:00.000Z'), end_time: at('06-22T14:00:00.000Z') }),
];
// The board: "Website launch" is the task list of a group the synthetic person is in, so a free item shows the assign
// icon and what is theirs says "You"; a second project stands beside the first.
const asGroupList = <T extends { id: string }>(calendars: readonly T[]) => calendars.map(entry => entry.id === 'cal-launch'
  ? { ...entry, user_id: null, permission: 'edit', owner_kind: 'group', group: { id: 'grp-support', name: 'Support', member: true } } : entry);
const BOARD_PROJECT = teamTask('team-flyers', { title: 'Print the flyers', is_todo_only: false, all_day: true, start_time: at('06-22T00:00:00.000Z'), end_time: at('06-23T00:00:00.000Z'), sort_rank: 4.5, subtasks: [
  step('flyer-1', 'Choose the paper', 'done', 0, null, 'user-blair', USER.id, 'team-flyers'),
  step('flyer-2', 'Get the final artwork from the designer', 'open', 1, '2026-06-17', null, USER.id, 'team-flyers'),
  step('flyer-3', 'Order 500 copies', 'open', 2, null, null, USER.id, 'team-flyers'),
] });
export const BOARD_CALENDARS = asGroupList(TEAM_CALENDARS);
export const BOARD_TASKS = [...TEAM_TASKS, BOARD_PROJECT];
export const BOARD_ALL_LISTS_CALENDARS = asGroupList(ALL_LISTS_CALENDARS);
export const BOARD_ALL_LISTS_TASKS = [...ALL_LISTS_TASKS, BOARD_PROJECT];
/** GET /calendar/calendars/:id/assignees: who sees the list, and with a search text the people in reach who do not yet. */
const assignees = (url: URL) => {
  const needle = (url.searchParams.get('q') ?? '').toLowerCase();
  const found = (ids: string[]) => PEOPLE.filter(person => ids.includes(person.id) && `${person.full_name} ${person.email}`.toLowerCase().includes(needle)).map(({ id, email, full_name }) => ({ id, email, full_name }));
  return ok({ people: [...found([USER.id, 'user-blair', 'user-katherine']).map(person => ({ ...person, sees: true, offer: null })),
    ...(needle ? found(['user-alex', 'user-grace']).map(person => ({ ...person, sees: false, offer: 'share' })) : [])] });
};

/** The calendar list with a colleague's calendar offered to the synthetic person. */
export const OFFERED_CALENDARS = SHARED_CALENDARS.map(entry => entry.id === 'cal-rota' ? { ...entry, offer: { to: { id: USER.id, email: USER.email, full_name: USER.full_name }, by: colleague('user-blair') } } : entry);
// Server › Calendars: the organisation's and the groups' calendars, people's shared ones by name and counts, and a deleted one.
const adminCalendar = (id: string, name: string, color: string, counts: [shares: number, events: number], whose: object = {}) => ({
  id, name, color, owner_kind: 'organisation', owner: null as ReturnType<typeof colleague> | null, group: null, share_count: counts[0], event_count: counts[1],
  archived_at: null as string | null, deleted_at: null as string | null, created_at: at('02-03T09:00:00.000Z'), ...whose,
});
const ADMIN_CALENDARS = [
  adminCalendar('cal-holidays', 'Company holidays', '#f97316', [1, 14]),
  adminCalendar('cal-move', 'Office move 2025', '#64748b', [2, 37], { archived_at: at('05-30T12:00:00.000Z') }),
  adminCalendar('cal-meetings', 'Team meetings', '#22c55e', [1, 52], { owner_kind: 'group', group: { id: 'grp-support', name: 'Support' } }),
  adminCalendar('cal-close', 'Year-end close', '#0ea5e9', [1, 9], { owner_kind: 'group', group: { id: 'grp-finance', name: 'Finance' } }),
  adminCalendar('cal-rota', 'Support rota', '#8b5cf6', [2, 31], { owner_kind: 'user', owner: colleague('user-blair') }),
  adminCalendar('cal-fair', 'Trade fair planning', '#ec4899', [1, 6], { owner_kind: 'user', owner: colleague('user-blair') }),
  adminCalendar('cal-party', 'Summer party 2025', '#eab308', [1, 4], { deleted_at: at('06-09T14:00:00.000Z') }),
];
/** A person's calendars shared with someone, for the choice before they are deactivated or deleted. */
const sharedCalendarsOf = (userId: string) => ADMIN_CALENDARS.filter(entry => entry.owner?.id === userId).map(({ id, name, share_count, event_count }) => ({ id, name, share_count, event_count }));

const CALENDAR_SHARES = [
  { principal: { kind: 'group', id: 'grp-support' }, name: 'Support', email: null, permission: 'contribute' },
  { principal: { kind: 'user', id: 'user-alex' }, name: 'Alex Example', email: 'alex@example.com', permission: 'edit' },
  { principal: { kind: 'everyone' }, name: 'Everyone', email: null, permission: 'freebusy' },
];

const bookOf = (url: URL) => BOOKS.find(entry => entry.id === decodeURIComponent(url.pathname.split('/')[3] ?? ''));
const noBook: ApiReply = { status: 404, body: { error: 'Address book not found', code: 'BOOK_NOT_FOUND' } };
const bookRoutes = (admin: boolean): Route[] => [
  ['GET', /^\/address-books$/, () => ok({ books: BOOKS.map(({ contacts: _contacts, ...entry }) => entry) })],
  ['GET', /^\/address-books\/[^/]+\/contacts$/, url => { const found = bookOf(url); return found ? ok({ contacts: found.contacts, has_more: false, offset: 0 }) : noBook; }],
  ['GET', /^\/address-books\/[^/]+\/shares$/, () => ok({ shares: BOOK_SHARES })],
  ['GET', /^\/address-books\/[^/]+\/share-candidates$/, () => ok({ people: PEOPLE.filter(person => ['user-blair', 'user-alex'].includes(person.id)).map(({ id, email, full_name }) => ({ id, email, full_name })),
    groups: GROUPS.map(({ id, name }) => ({ id, name })), everyone: admin })],
  // A member's reach (0.32): their groups and the people in them, found by name or address as the server's search does.
  ['GET', /^\/calendar\/calendars\/[^/]+\/shares$/, () => ok({ shares: CALENDAR_SHARES })],
  ['GET', /^\/calendar\/calendars\/[^/]+\/assignees$/, assignees],
  ['GET', /^\/calendar\/calendars\/[^/]+\/share-candidates$/, url => {
    const needle = (url.searchParams.get('q') ?? '').toLowerCase();
    return ok({ people: PEOPLE.filter(person => ['user-blair', 'user-alex', 'user-katherine'].includes(person.id) && `${person.full_name} ${person.email}`.toLowerCase().includes(needle)).map(({ id, email, full_name }) => ({ id, email, full_name })),
      groups: GROUPS.filter(group => group.id === 'grp-support' && group.name.toLowerCase().includes(needle)).map(({ id, name }) => ({ id, name })), everyone: admin });
  }],
  ['GET', /^\/directory$/, () => ok({ entries: DIRECTORY })],
  ['GET', /^\/directory\/me$/, () => ok({ entry: DIRECTORY.find(entry => entry.user_id === USER.id) })],
  ['GET', /^\/admin\/users\/[^/]+\/directory$/, url => ok({ entry: DIRECTORY.find(entry => entry.user_id === url.pathname.split('/')[4]) })],
  ['GET', /^\/admin\/address-books$/, () => ok({ books: ADMIN_BOOKS })],
];

function mailList(emails: typeof EMAILS, url: URL) {
  const account = url.searchParams.get('account_id');
  const folder = url.searchParams.get('folder') || 'inbox';
  const rows = emails.filter(row => (!account || account === 'all' || row.mail_account_id === account)
    && (folder === 'starred' ? row.is_starred : folder === 'all' || row.folder === folder));
  const limit = Number(url.searchParams.get('limit') || 50);
  const offset = Number(url.searchParams.get('offset') || 0);
  return {
    emails: rows.slice(offset, offset + limit).map(row => ({ ...row, body_html: null })),
    pagination: { total: rows.length, limit, offset, page: Math.floor(offset / limit) + 1, totalPages: Math.ceil(rows.length / limit), hasMore: offset + limit < rows.length },
  };
}

function unreadCounts(emails: typeof EMAILS) {
  const unreadByFolder: Record<string, number> = {};
  const unreadByFolderAccount: Record<string, Record<string, number>> = {};
  for (const row of emails.filter(row => !row.is_read)) {
    unreadByFolder[row.folder] = (unreadByFolder[row.folder] ?? 0) + 1;
    (unreadByFolderAccount[row.folder] ??= {})[row.mail_account_id] = (unreadByFolderAccount[row.folder][row.mail_account_id] ?? 0) + 1;
  }
  return { unreadByFolder, unreadByFolderAccount };
}

function savedDraft(id: string, body: unknown) {
  const { subject = '', attachments = [] } = (body ?? {}) as { subject?: string; attachments?: Array<{ client_id: string }> };
  return {
    draft: { id, subject, folder: 'drafts', attachments: [] },
    uploaded: attachments.map((file, index) => ({ client_id: file.client_id, id: `att-${id}-${index}` })),
  };
}

/**
 * Routes the reference screens use. A request without a route is
 * answered 501 and fails the test (see support/test.ts), so a new request in
 * the product shows up as a fixture to add, never as a silent real call.
 */
function defaultRoutes(emails: typeof EMAILS, admin = false): Route[] {
  const byId = (url: URL) => emails.find(entry => entry.id === decodeURIComponent(url.pathname.split('/')[4] ?? ''));
  return [
    ['GET', /^\/auth\/me$/, () => ok({ user: admin ? OWNER : { ...USER, permissions: [], manages_groups: false }, csrfToken: 'synthetic-csrf-token' })],
    // The start answer: the same parts as their own routes below (api/src/contracts/start.ts).
    ['GET', /^\/start$/, () => ok({ user: admin ? OWNER : { ...USER, permissions: [], manages_groups: false }, csrfToken: 'synthetic-csrf-token',
      modules: MODULES, pages: PAGES, policies: POLICIES_EFFECTIVE, settings: SETTINGS, device: { ...CURRENT_DEVICE, keyed: true, reported: null }, view_key: 'A'.repeat(43),
      security: { activity: false, new_sign_ins: { count: 0, latest: null }, findings: admin ? 0 : null } })],
    ['GET', /^\/modules$/, () => ok({ modules: MODULES, pages: PAGES })],
    ['GET', /^\/settings\/preferences$/, () => ok({ preferences: PREFERENCES })],
    ['GET', /^\/settings\/values$/, () => ok({ settings: SETTINGS })],
    ['GET', /^\/settings\/values\/calendars$/, () => ok({ calendars: {} })],
    ['GET', /^\/mail\/templates$/, () => ok({ templates: [{ id: 'tpl-weekly', name: 'Weekly report', subject: 'Weekly report',
      body_html: '<p>Numbers attached.</p>', body_text: 'Numbers attached.', updated_at: at('06-14T08:00:00.000Z') }] })],
    ['GET', /^\/version$/, () => ok({ app: 'unihub', server: '0.21.4', android: null })],
    ['GET', /^\/auth\/2fa\/status$/, () => ok({ enabled: false, recoveryCodesRemaining: 0, secretReadable: true })],
    ['GET', /^\/mail\/accounts$/, () => ok({ accounts: MAIL_ACCOUNTS.map(account => ({ ...account,
      unread_count: emails.filter(row => row.mail_account_id === account.id && !row.is_read).length })) })],
    ['GET', /^\/mail\/oauth\/(microsoft|google)$/, () => ok({ available: true })],
    ['GET', /^\/mail\/accounts\/acct-contoso\/calendar$/, () => ok({ calendar: MICROSOFT_CALENDAR })],
    ['GET', /^\/mail\/accounts\/acct-google\/calendar$/, () => ok({ calendar: GOOGLE_CALENDAR })],
    ['GET', /^\/mail\/accounts\/acct-exchange\/calendar$/, () => ok({ calendar: EXCHANGE_CALENDAR })],
    ['GET', /^\/mail\/folders$/, () => ok({ folders: FOLDERS.map(folder => ({ connected_account_ids: ['acct-work'], legacy_count: 0, mail_account_id: null, special_use: null, ...folder,
      total_count: emails.filter(row => row.folder === folder.slug).length,
      unread_count: emails.filter(row => row.folder === folder.slug && !row.is_read).length })) })],
    ['GET', /^\/mail\/unread-counts$/, () => ok(unreadCounts(emails))],
    ['GET', /^\/mail\/emails$/, url => ok(mailList(emails, url))],
    ['GET', /^\/mail\/emails\/[^/]+$/, url => {
      const row = byId(url);
      return row ? ok({ email: row }) : { status: 404, body: { error: 'Email not found' } };
    }],
    // Opening a message marks it read; the synthetic server accepts at once.
    ['PUT', /^\/mail\/emails\/[^/]+\/read$/, (url, _method, body) => {
      const row = byId(url);
      if (!row) return { status: 404, body: { error: 'Email not found' } };
      row.is_read = (body as { is_read?: boolean } | null)?.is_read !== false;
      return ok({ sync_pending: false, operation_ids: [] });
    }],
    // Draft saves (the composer's autosave): each uploaded file answers with the attachment it became.
    ['POST', /^\/mail\/drafts$/, (_url, _method, body) => ok(savedDraft('draft-synthetic', body))],
    ['PUT', /^\/mail\/drafts\/[^/]+$/, (url, _method, body) => ok(savedDraft(decodeURIComponent(url.pathname.split('/').pop()!), body))],
    ['GET', /^\/mail\/operations$/, () => ok({ found: false })],
    ['GET', /^\/mail\/sync\/status$/, () => ok({ accounts: MAIL_ACCOUNTS.map(account => ({
      account_id: account.id, job_id: null, state: 'idle', phase: null, processed: 0, total: null,
      started_at: null, updated_at: account.last_synced_at, error: null,
      coverage: { recent: { complete: true, current: true }, history: { complete: true, current: true }, flags: { complete: true, current: true }, bodies: { complete: true, current: true } },
    })) })],
    ['GET', /^\/mail\/writebacks$/, () => ok({ operations: [] })],
    ['GET', /^\/calendar\/accounts$/, () => ok({ accounts: [CALENDAR_ACCOUNT, CALDAV_ACCOUNT] })],
    ['GET', /^\/calendar\/calendars$/, () => ok({ calendars: CALENDARS })],
    ['GET', /^\/calendar\/accounts\/[^/]+\/calendars$/, () => ok(PROVIDER_CALENDARS)],
    ['GET', /^\/calendar\/events$/, url => ok({ events: url.searchParams.get('include_todos') === 'true' ? TASKS : TASKS.filter(row => !row.is_todo_only) })],
    ['GET', /^\/recordings$/, url => {
      const category = url.searchParams.get('category');
      return ok({ recordings: RECORDINGS.filter(row => !category || row.category === category) });
    }],
    // 0.28 data safety. The person's own rules; the bin by module; exports; the admin pages.
    ['GET', /^\/policies\/effective$/, () => ok(POLICIES_EFFECTIVE)],
    ['GET', /^\/bin$/, url => {
      const module = url.searchParams.get('module');
      if (url.searchParams.get('book')) return ok({ items: BOOK_BIN, retention: '30' });
      return ok({ items: BIN_ITEMS.filter(item => !module || item.module === module), retention: '30' });
    }],
    ['GET', /^\/export$/, () => ok(EXPORT_CAPABILITIES)],
    ['GET', /^\/export\/jobs$/, () => ok({ jobs: EXPORT_JOBS })],
    ['GET', /^\/admin\/policies$/, () => ok(POLICIES_ADMIN)],
    ['GET', /^\/admin\/chat\/encryption$/, () => ok(CHAT_ENCRYPTION)],
    ['GET', /^\/admin\/chat\/retention-preview$/, url => ok(url.searchParams.get('days') === '30' ? RETENTION_PREVIEW_30 : RETENTION_PREVIEW)],
    // 0.29 app lock: the device routes. The reports are accepted and change nothing here.
    ['GET', /^\/devices$/, () => ok({ devices: DEVICES })],
    ['GET', /^\/devices\/current$/, () => ok(CURRENT_DEVICE)],
    ['POST', /^\/devices\/current\/key$/, () => ok({})],
    ['PUT', /^\/devices\/current\/lock$/, () => ok({})],
    ['POST', /^\/devices\/current\/lock-state$/, () => ok({})],
    ['GET', /^\/settings\/values\/device$/, () => ok({ device_id: DEVICES[0].id, settings: CURRENT_DEVICE.settings })],
    // Calendar's layout is kept by the browser and written to the device; no other device has one.
    ['PUT', /^\/settings\/values\/device$/, () => ok({ device_id: DEVICES[0].id, settings: CURRENT_DEVICE.settings })],
    ['GET', /^\/calendar\/layouts$/, () => ok({ devices: [] })],
    ['GET', /^\/admin\/instance-backup$/, () => ok(INSTANCE_BACKUP)],
    ['GET', /^\/admin\/personal-backups$/, () => ok({ files: 0, left: null })],
    // Server settings, on an installation that still sets a variable of the removed relay. The calls' check: the harness passes no WebSocket, and the plain request gets UniHub's answer to that.
    ['GET', /^\/admin\/settings\/signup-mode$/, () => ok({ signup_mode: 'approval', calls_relay_leftover: true })],
    ['GET', /^\/admin\/settings\/language$/, () => ok({ language: 'en' })],
    ['GET', /^\/chat\/calls\/check$/, () => ({ status: 426, body: { error: 'This address takes a WebSocket. The reverse proxy in front of UniHub may not pass WebSockets.', code: 'CHAT_CALL_MEDIA_UPGRADE' } })],
    ['GET', /^\/admin\/microsoft$/, () => ok(MICROSOFT_REGISTRATION)],
    ['GET', /^\/admin\/google$/, () => ok(GOOGLE_REGISTRATION)],
    ['GET', /^\/admin\/server-mail$/, () => ok(SERVER_MAIL)],
    ['GET', /^\/admin\/smime$/, () => ok(SMIME_ADMIN)],
    ['POST', /^\/admin\/smime\/import$/, (_url, _method, body) => ok(smimeImport(body))],
    ['PUT', /^\/admin\/smime\/mail-servers$/, (_url, _method, body) => ok(body)],
    ['DELETE', /^\/admin\/smime\/certificates$/, (_url, _method, body) => ok(SMIME_REMOVED(body))],
    ['GET', /^\/admin\/storage$/, () => ok({ storage: SERVER_STORAGE })],
    ['GET', /^\/admin\/audit$/, () => ok({ entries: SECURITY_EVENTS, cursor: null })],
    // 0.41 security and logs: the review, networks and labels, the checks, the Activity log and the app log.
    ['GET', /^\/admin\/security$/, () => ok(SECURITY_SUMMARY)],
    ['GET', /^\/admin\/security\/findings$/, () => ok(SECURITY_FINDINGS)],
    ['GET', /^\/admin\/security\/networks$/, () => ok({ networks: SECURITY_NETWORKS })],
    ['GET', /^\/admin\/security\/labels$/, () => ok({ labels: SECURITY_LABELS })],
    ['GET', /^\/admin\/logs$/, () => ok(LOGS_SUMMARY)],
    ['GET', /^\/admin\/logs\/app$/, () => ok({ from: '2026-06-15', to: '2026-06-15', lines: APP_LOG_LINES, next: '2026-06-15:181204', scanned_bytes: 4 * 1024 * 1024 })],
    ['GET', /^\/admin\/activity$/, () => ok({ on: true, entries: ACTIVITY_ENTRIES, more: true })],
    ['GET', /^\/auth\/sign-ins$/, () => ok({ entries: SIGN_INS })],
    // The person's own activity and a shared resource's: the log is off unless a screen switches it on.
    ['GET', /^\/activity$/, () => ok({ on: false, entries: [], more: false })],
    ['GET', /^\/activity\/resources\/[^/]+\/[^/]+$/, () => ok({ on: false, entries: [], more: false })],
    // 0.30 organisation: people, a person's devices and data, groups and their rules, the setup link's public check.
    ['GET', /^\/admin\/users$/, () => ok({ users: PEOPLE })],
    ['GET', /^\/admin\/users\/[^/]+\/devices$/, () => ok({ devices: DEVICES.slice(1) })],
    ['GET', /^\/admin\/users\/[^/]+\/ai-connections$/, () => ok({ connections: [] })],
    ['GET', /^\/ai\/connections$/, () => ok({ connections: [], ceilings: { mail: 'read_write', contacts: 'read_write', calendar: 'read_write', recordings: 'read_write' } })],
    ['GET', /^\/admin\/users\/[^/]+\/accounts$/, url => ok({ user_id: url.pathname.split('/')[4], mail_accounts: [], calendar_accounts: [],
      managed_books: url.pathname.split('/')[4] === 'user-grace' ? [{ id: 'book-press', name: 'Press contacts' }] : [], shared_calendars: sharedCalendarsOf(url.pathname.split('/')[4]) })],
    ['GET', /^\/admin\/calendars$/, () => ok({ calendars: ADMIN_CALENDARS })],
    ['GET', /^\/admin\/users\/[^/]+\/exports$/, () => ok({ exports: [] })],
    ['GET', /^\/admin\/users\/[^/]+\/bin$/, () => ok({ items: [], retention: '30', next_cursor: null })],
    ['GET', /^\/admin\/groups$/, () => ok({ groups: GROUPS })],
    ['GET', /^\/admin\/groups\/[^/]+\/policies$/, url => { const body = groupPolicies(url.pathname.split('/')[4]); return body ? ok(body) : { status: 404, body: { error: 'Group not found', code: 'GROUP_NOT_FOUND' } }; }],
    ['GET', /^\/groups$/, () => ok({ groups: [] })],
    ['GET', /^\/groups\/[^/]+$/, url => { const body = groupDetail(url.pathname.split('/')[3]); return body ? ok(body) : { status: 404, body: { error: 'Group not found', code: 'GROUP_NOT_FOUND' } }; }],
    ['GET', /^\/groups\/[^/]+\/candidates$/, () => ok({ people: PEOPLE.filter(person => person.is_active && person.groups.length === 0).map(({ id, email, full_name }) => ({ id, email, full_name })) })],
    ['POST', /^\/auth\/invite\/check$/, () => ok(INVITE)],
    ['POST', /^\/auth\/password-reset\/check$/, () => ok({ email: INVITE.email, minimum: 14 })],
    ['GET', /^\/contacts$/, url => {
      const offset = Number(url.searchParams.get('offset') || 0);
      return ok({ contacts: CONTACTS.slice(offset), has_more: false, offset });
    }],
    ['GET', /^\/contacts\/duplicates$/, () => ok({ groups: DUPLICATE_GROUPS })],
    ['GET', /^\/contacts\/merges$/, () => ok({ merges: [] })],
    ['GET', /^\/contacts\/[^/]+$/, url => {
      const found = CONTACTS.find(entry => `/contacts/${entry.id}` === url.pathname.replace(/^\/api/, ''));
      // Grace is also in the Suppliers book: the detail says so.
      return found ? ok({ contact: { ...found, properties: found.kept_properties ? KEPT_PROPERTIES : [], also_in: found.id === 'c-1' ? [{ book_id: 'book-suppliers', name: 'Suppliers' }] : [] } }) : { status: 404, body: { error: 'Not found' } };
    }],
    ...bookRoutes(admin),
  ];
}

export interface ApiRouter {
  handle(url: URL, method: string, body: unknown): ApiReply;
  /** How many requests were answered; the page has settled when it stops growing. */
  readonly requests: number;
  /** Requests the router could not answer; each fails the test. */
  readonly unhandled: string[];
}

export function createApiRouter({ admin = false } = {}): ApiRouter {
  // Each test gets its own copy, so a message read in one test is unread in the next.
  const routes = defaultRoutes(EMAILS.map(row => ({ ...row })), admin);
  const unhandled: string[] = [];
  let requests = 0;
  return {
    unhandled,
    get requests() { return requests; },
    handle(url, method, body) {
      requests++;
      const path = url.pathname.replace(/^\/api(?=\/)/, '');
      for (const [routeMethod, pattern, handler] of routes) {
        if (routeMethod !== method || !pattern.test(path)) continue;
        const reply = handler(url, method, body);
        if (reply) return reply;
      }
      unhandled.push(`${method} ${url.pathname}${url.search}`);
      return { status: 501, body: { error: `ui-regression: no synthetic fixture for ${method} ${path}` } };
    },
  };
}
