
// Recovery declarations are shared by export, section scoping and restore locks.
// columns is an explicit archive allowlist. fieldPolicies describes import behavior;
// metadata retained for inspection need not overwrite destination operational state.
import {
  ARCHIVE_COLUMNS,
  ARCHIVE_KEYS,
  EXTRA_COLUMNS,
  NEW_OPERATION_COLUMNS,
  LATER_ARCHIVE_FIELDS,
} from './mail-engine/recovery-policy';

interface SectionPolicy { tables: readonly string[]; fileKinds: readonly string[] }
interface TablePolicy {
  section: string;
  columns: readonly string[];
  keyColumns: readonly string[];
  introducedIn: Readonly<Record<string, number>>;
  ownership: 'user_id' | 'owned_parents';
  fieldPolicies: Readonly<Record<string, string>>;
  rowPolicy?: string;
  /**
   * A table several sections share (section '*'): this column of a row names
   * its module, whose section the row goes with (the bin, D13).
   */
  rowSection?: string;
}
const SECTION_POLICIES: Readonly<Record<string, SectionPolicy>> = Object.freeze({
  settings: { tables: ["user", "user_settings"], fileKinds: [] },
  contacts: { tables: ["contacts", "contact_values", "contact_properties", "contact_photos", "contact_uid_aliases", "contact_duplicate_dismissals", "bin_items"], fileKinds: ["contact_photo"] },
  calendar: { tables: ["calendar_accounts", "calendar_calendars", "calendar_settings", "calendar_series", "calendar_events", "calendar_event_subtasks", "calendar_event_attendees", "calendar_event_external_refs", "task_order", "calendar_overlay_restores", "bin_items"], fileKinds: [] },
  mail: { tables: ["mail_accounts", "mail_account_settings", "mail_templates", "mail_folders", "mail_folder_remote_boxes", "mail_sender_rules", "emails", "email_attachments", "mail_email_scores", "mail_folder_reconciliations", "mail_folder_recovery_items", "mail_folder_rule_overrides", ...Object.keys(ARCHIVE_COLUMNS)], fileKinds: ["email_attachment", "raw_email"] },
  recordings: { tables: ["recordings", "recording_tags", "recording_tag_links", "recording_transcription_jobs", "bin_items"], fileKinds: ["recording", "recording_bin"] },
});

function table(section: string, columns: string, keyColumns: readonly string[] = ['id'], overrides: Readonly<Record<string, string>> = {}, introducedIn: Readonly<Record<string, number>> = {}): Readonly<TablePolicy> {
  const names = columns.split(' ');
  return Object.freeze({ section, columns: Object.freeze(names), keyColumns,
    introducedIn: Object.freeze(introducedIn),
    ownership: names.includes('user_id') ? 'user_id' : 'owned_parents',
    fieldPolicies: Object.freeze(Object.fromEntries(names.map(column => [column, overrides[column] || (column === 'id' || column.endsWith('_id') && column !== 'message_id' && column !== 'external_id' && column !== 'external_event_id' && column !== 'content_id' ? 'remap' : column.startsWith('encrypted_') ? 'credential' : ['created_at', 'updated_at'].includes(column) ? 'rebuild' : 'preserve')]))),
  });
}

// Every listed column arrived with upgrade step `id`.
const since = (id: number, columns: string) => Object.fromEntries(columns.split(' ').map(column => [column, id]));

const BASE_TABLE_POLICIES: Readonly<Record<string, Readonly<TablePolicy>>> = Object.freeze({
  user: table('settings', 'id email full_name avatar_url role is_active email_verified timezone created_at updated_at', ["id"], {"email": "destination_identity", "role": "destination_identity", "is_active": "destination_identity", "email_verified": "destination_identity"}),
  user_settings: table('settings', 'user_id setting_key setting_value updated_at', ["user_id", "setting_key"], {}),
  // Upgrade step 22 (0.26.0, F12): the vCard model. Keys and the version are
  // computed again by the restore, never taken from the archive.
  contacts: table('contacts', 'id user_id first_name last_name company job_title notes is_favorite created_at updated_at uid uid_hash version display_name middle_name name_prefix name_suffix department birthday anniversary name_key', ["id"],
    { uid_hash: 'rebuild', version: 'rebuild', name_key: 'rebuild' }, since(22, 'uid uid_hash version display_name middle_name name_prefix name_suffix department birthday anniversary name_key')),
  contact_values: table('contacts', 'id contact_id user_id kind position is_preferred label custom_label value value_key po_box extended street locality region postal_code country params vcard_group legacy_slot created_at updated_at', ['id'],
    { value_key: 'rebuild' }, since(22, 'id contact_id user_id kind position is_preferred label custom_label value value_key po_box extended street locality region postal_code country params vcard_group legacy_slot created_at updated_at')),
  contact_properties: table('contacts', 'id contact_id user_id position vcard_group name params value source_version created_at', ['id'], {},
    since(22, 'id contact_id user_id position vcard_group name params value source_version created_at')),
  // Both files are content-addressed (CONTENT_FILE_POLICIES); a restored photo
  // is marked as restored.
  contact_photos: table('contacts', 'contact_id user_id sha256 width height bytes thumb_sha256 source created_at', ['contact_id'],
    { sha256: 'content_file', thumb_sha256: 'content_file', source: 'reset' },
    since(22, 'contact_id user_id sha256 width height bytes thumb_sha256 source created_at')),
  // merge_id names a merge record, which is not archived (see data-inventory.ts).
  contact_uid_aliases: table('contacts', 'user_id uid_hash uid contact_id merge_id created_at', ['user_id', 'uid_hash'], { uid_hash: 'rebuild', merge_id: 'reset' },
    since(22, 'user_id uid_hash uid contact_id merge_id created_at')),
  contact_duplicate_dismissals: table('contacts', 'contact_a contact_b user_id created_at', ['contact_a', 'contact_b'], { contact_a: 'remap', contact_b: 'remap' },
    since(22, 'contact_a contact_b user_id created_at')),
  calendar_accounts: table('calendar', 'id user_id provider account_email display_name username encrypted_password discovery_url base_url encrypted_access_token encrypted_refresh_token token_expires_at provider_config capabilities is_active sync_status sync_error last_synced_at created_at updated_at', ["id"], {}),
  // uid (step 25, data schema 7): the identity a restore matches an item by
  // after a rename, a move or in another installation.
  calendar_calendars: table('calendar', 'id user_id account_id name external_id color is_visible auto_todo_enabled read_only is_primary sync_token created_at updated_at uid', ["id"], {}, since(25, 'uid')),
  calendar_settings: table('calendar', 'calendar_id user_id setting_key setting_value updated_at', ['calendar_id', 'setting_key'], {}, since(20, 'calendar_id user_id setting_key setting_value updated_at')),
  // created_at is restored (0.27): a task without a date is ordered by it.
  // order_key (step 24) keeps a task's place among equal dates over new ids.
  // Upgrade step 30 (data schema 8): a repeating event is its series (the
  // iCalendar text) and a row per date, keyed by its recurrence id.
  calendar_series: table('calendar', 'id calendar_id uid ics created_at updated_at', ['id'], {}, since(30, 'id calendar_id uid ics created_at updated_at')),
  calendar_events: table('calendar', 'id user_id calendar_id title description start_time end_time all_day location color recurrence reminder_minutes reminders todo_status is_todo_only done_at created_at updated_at source_email_id source_email_json order_key uid series_id recurrence_id', ["id"],
    { source_email_id: 'preserve', created_at: 'preserve', recurrence_id: 'preserve' }, { source_email_id: 16, source_email_json: 16, order_key: 24, uid: 25, ...since(30, 'series_id recurrence_id') }),
  // Upgrade step 36 (data schema 9): a point in progress and its due day.
  calendar_event_subtasks: table('calendar', 'id event_id user_id title is_done position created_at updated_at in_progress due_date', ["id"], {}, since(36, 'in_progress due_date')),
  calendar_event_attendees: table('calendar', 'id user_id event_id email display_name response_status is_organizer optional_attendee comment created_at updated_at', ["id"], {}),
  calendar_event_external_refs: table('calendar', 'id user_id event_id calendar_id account_id provider external_event_id external_etag external_updated_at last_synced_at created_at updated_at', ["id"], {}),
  // Upgrade step 24 (0.27.0): the hand order of tasks. A row names a local
  // task by event_id, a synced one by calendar_id + remote_uid +
  // recurrence_id; the key is the hash of that identity, computed again.
  task_order: table('calendar', 'user_id item_key calendar_id event_id remote_uid recurrence_id sort_rank updated_at', ['user_id', 'item_key'],
    { item_key: 'rebuild', recurrence_id: 'preserve' }, since(24, 'user_id item_key calendar_id event_id remote_uid recurrence_id sort_rank updated_at')),
  // Upgrade step 25 (data schema 7): UniHub's own state on synced tasks (ToDo
  // state, done time, source email, subtasks), keyed by the calendar and the
  // task's UID and recurrence id. The export writes one for every synced task
  // with such state and for those a restore left waiting; the restore applies
  // it to the task the next sync brings back.
  // One the database refused to write (failed_at, failure) travels as it
  // is and is restored set aside, never applied.
  calendar_overlay_restores: table('calendar', 'id user_id calendar_id account_identity uid recurrence_id match_kind shape_title shape_start payload created_at expires_at failed_at failure', ['id'],
    { recurrence_id: 'preserve', created_at: 'preserve', failed_at: 'preserve', failure: 'preserve' },
    since(25, 'id user_id calendar_id account_identity uid recurrence_id match_kind shape_title shape_start payload created_at expires_at failed_at failure')),
  mail_accounts: table('mail', 'id user_id email_address display_name provider username imap_host imap_port smtp_host smtp_port encrypted_password sync_fetch_limit sync_mode sync_status delete_emails_on_server server_delete_enabled_at server_delete_grace_until server_delete_last_run_at allow_self_signed trusted_imap_fingerprint256 trusted_smtp_fingerprint256 is_active last_synced_at created_at updated_at sync_window_days trash_window_days sync_policy_confirmed_at signature_html signature_text', ["id"], {"delete_emails_on_server": "reset_server_deletion", "server_delete_enabled_at": "reset_server_deletion", "server_delete_grace_until": "reset_server_deletion", "server_delete_last_run_at": "reset_server_deletion", "sync_status": "reset_sync_progress", "sync_policy_confirmed_at": "reset_sync_policy_confirmation"}, { sync_mode: 3, sync_status: 3, sync_window_days: 10, trash_window_days: 10, sync_policy_confirmed_at: 10, signature_html: 20, signature_text: 20 }),
  // Settings of one mail account (F1); folder references are remapped.
  mail_account_settings: table('mail', 'mail_account_id user_id setting_key setting_value updated_at', ['mail_account_id', 'setting_key'], { setting_value: 'remap_setting_references' }, since(20, 'mail_account_id user_id setting_key setting_value updated_at')),
  mail_templates: table('mail', 'id user_id name subject body_html body_text created_at updated_at', ['id'], {}, since(20, 'id user_id name subject body_html body_text created_at updated_at')),
  mail_folders: table('mail', 'id user_id slug display_name is_system position created_at updated_at mail_account_id special_use', ["id"], {}),
  mail_folder_remote_boxes: table('mail', 'folder_id mail_account_id remote_name created_at updated_at', ["folder_id", "mail_account_id"], {}),
  mail_sender_rules: table('mail', 'id user_id mail_account_id match_type match_value target_folder priority is_active created_at updated_at', ["id"], {}),
  emails: table('mail', 'id user_id mail_account_id message_id subject from_address from_name to_addresses cc_addresses bcc_addresses body_text body_html folder source_folder imap_uid imap_uidvalidity raw_storage_path raw_sha256 is_read is_starred is_draft has_attachments received_at created_at filing_account_id is_legacy import_complete remote_folder remote_uid remote_uidvalidity remote_missing in_reply_to references_header thread_key snoozed_until snooze_returned_at remote_gmail_msgid smime_signature smime_encryption smime_detail', ["id"], {"raw_storage_path": "restored_file", "body_html": "remap_inline_attachments", "import_complete": "require_raw_file"}, { remote_folder: 3, remote_uid: 3, remote_uidvalidity: 3, remote_missing: 3, ...since(20, 'in_reply_to references_header thread_key snoozed_until snooze_returned_at'), ...since(25, 'remote_gmail_msgid'), ...since(37, 'smime_signature smime_encryption smime_detail') }),
  email_attachments: table('mail', 'id email_id user_id filename content_type size_bytes storage_path content_id created_at', ["id"], {"storage_path": "restored_file"}),
  mail_email_scores: table('mail', 'id email_id user_id score_version total_score risk_level spf_result dkim_result dmarc_result language_risk_score sender_reputation_score source_risk_score classifier_confidence reasons metadata scored_at created_at updated_at', ["id"], {}),
  mail_folder_reconciliations: table('mail', 'mail_account_id user_id inventory previous_mappings completed_at', ["mail_account_id"], {"previous_mappings": "remap_journal", "completed_at": "preserve"}),
  mail_folder_recovery_items: table('mail', 'email_id user_id source_account_id original_folder original_filing_account_id target_folder target_account_id action created_at', ["email_id"], { created_at: 'preserve', original_filing_account_id: 'remap_optional_history', target_account_id: 'remap_optional_history' }),
  mail_folder_rule_overrides: table('mail', 'rule_id mail_account_id target_folder', ["rule_id", "mail_account_id"], {}),
  // Upgrade step 25 (0.28.0): the bin goes with each item's section (row
  // module), with the time it has left (bin.ts restoreBinItems: new ids and
  // groups, the payload checked again by its kind's restore). A recording's
  // file is its own file kind; a contact's photos are content files.
  // calendar_id (step 30): the calendar whose bin shows the item too, as restored.
  bin_items: Object.freeze({ ...table('*', 'id user_id module item_type item_id title reason group_id payload payload_version file_refs deleted_at purge_after calendar_id', ['id'],
    { item_id: 'preserve', group_id: 'rebuild', file_refs: 'restored_file', deleted_at: 'preserve', purge_after: 'rebuild', calendar_id: 'rebuild' },
    { ...since(25, 'id user_id module item_type item_id title reason group_id payload payload_version file_refs deleted_at purge_after'), ...since(30, 'calendar_id') }),
  rowSection: 'module', rowPolicy: 'Only items still in the bin are exported; a restored one is not.' }),
  recordings: table('recordings', 'id user_id title description original_filename content_type size_bytes duration_seconds storage_path source category recorded_at metadata created_at updated_at uid', ["id"], {"storage_path": "restored_file", "created_at": "preserve"}, since(25, 'uid')),
  recording_tags: table('recordings', 'id user_id name color created_at updated_at', ["id"], {}),
  recording_tag_links: table('recordings', 'recording_id tag_id user_id created_at', ["recording_id", "tag_id"], {}),
  recording_transcription_jobs: Object.freeze({ ...table('recordings', 'id user_id recording_id status provider model language transcript_text error created_at updated_at', ['id'], { status: 'completed_only', error: 'reset', created_at: 'preserve', updated_at: 'preserve' }), rowPolicy: 'Only completed transcripts are exported; queued, running and failed attempts are not resumed.' }),
});

const TABLE_POLICIES: Readonly<Record<string, Readonly<TablePolicy>>> = Object.freeze({
  ...BASE_TABLE_POLICIES,
  ...Object.fromEntries(Object.entries(EXTRA_COLUMNS).map(([name, extra]) => {
    const original = BASE_TABLE_POLICIES[name];
    const fields = extra.split(' ');
    return [name, Object.freeze({ ...original,
      columns: Object.freeze([...original.columns, ...fields]),
      fieldPolicies: Object.freeze({ ...original.fieldPolicies, ...Object.fromEntries(fields.map(field => [field, field.startsWith('raw_') ? 'verify_restored_archive' : 'reset_provider_observation'])) }),
      introducedIn: Object.freeze({ ...original.introducedIn, ...Object.fromEntries(fields.map(field => [field, 6])) }),
    })];
  })),
  ...Object.fromEntries(Object.entries(ARCHIVE_COLUMNS).map(([name, columns]) => [name,
    table('mail', columns, (ARCHIVE_KEYS as Readonly<Record<string, readonly string[]>>)[name] || ['id'],
      Object.fromEntries(columns.split(' ').map(field => [field, 'quarantine_provider_evidence'])),
      Object.fromEntries(columns.split(' ').map(field => [field, (LATER_ARCHIVE_FIELDS as Readonly<Record<string, number>>)[`${name}.${field}`]
        || (name === 'mail_writebacks' && !NEW_OPERATION_COLUMNS.has(field) ? 5 : 6)])))
  ])),
});

// References describe archive IDs, including logical links without SQL FKs.
// user_id is always rebound to the authenticated destination, never copied.
const REFERENCES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
  contact_values: { contact_id: 'contacts' },
  contact_properties: { contact_id: 'contacts' },
  contact_photos: { contact_id: 'contacts' },
  contact_uid_aliases: { contact_id: 'contacts' },
  contact_duplicate_dismissals: { contact_a: 'contacts', contact_b: 'contacts' },
  calendar_calendars: { account_id: 'calendar_accounts' },
  calendar_settings: { calendar_id: 'calendar_calendars' },
  // calendar_events.source_email_id is a link across sections (to emails),
  // so it is preserved as written; the import follows a restored email's new
  // id afterwards, and a calendar-only restore keeps the task's own snapshot.
  calendar_series: { calendar_id: 'calendar_calendars' },
  calendar_events: { calendar_id: 'calendar_calendars', series_id: 'calendar_series' },
  calendar_event_subtasks: { event_id: 'calendar_events' },
  calendar_event_attendees: { event_id: 'calendar_events' },
  calendar_event_external_refs: { event_id: 'calendar_events', calendar_id: 'calendar_calendars', account_id: 'calendar_accounts' },
  // Both nullable: a local task's row has only event_id, a synced one only calendar_id.
  task_order: { calendar_id: 'calendar_calendars', event_id: 'calendar_events' },
  calendar_overlay_restores: { calendar_id: 'calendar_calendars' },
  mail_account_settings: { mail_account_id: 'mail_accounts' },
  mail_templates: {},
  mail_folders: { mail_account_id: 'mail_accounts' },
  mail_folder_remote_boxes: { folder_id: 'mail_folders', mail_account_id: 'mail_accounts' },
  mail_sender_rules: { mail_account_id: 'mail_accounts' },
  emails: { mail_account_id: 'mail_accounts', filing_account_id: 'mail_accounts' },
  email_attachments: { email_id: 'emails' },
  mail_email_scores: { email_id: 'emails' },
  mail_folder_reconciliations: { mail_account_id: 'mail_accounts' },
  mail_folder_recovery_items: { email_id: 'emails', source_account_id: 'mail_accounts', original_filing_account_id: 'mail_accounts', target_account_id: 'mail_accounts' },
  mail_folder_rule_overrides: { rule_id: 'mail_sender_rules', mail_account_id: 'mail_accounts' },
  mail_remote_mailboxes: { mail_account_id: 'mail_accounts' },
  mail_remote_occurrences: { mail_account_id: 'mail_accounts', mailbox_id: 'mail_remote_mailboxes', email_id: 'emails' },
  mail_gmail_messages: { mail_account_id: 'mail_accounts', email_id: 'emails' },
  mail_writebacks: { mail_account_id: 'mail_accounts', email_id: 'emails', source_occurrence_id: 'mail_remote_occurrences' },
  mail_operation_attempts: { mail_account_id: 'mail_accounts', operation_id: 'mail_writebacks' },
  mail_command_receipts: {},
  mail_engine_quarantine: {},
  recording_tag_links: { recording_id: 'recordings', tag_id: 'recording_tags' },
  recording_transcription_jobs: { recording_id: 'recordings' },
});
const FILE_POLICIES: Readonly<Record<string, { table: string; column: string }>> = Object.freeze({
  email_attachment: { table: 'email_attachments', column: 'storage_path' },
  raw_email: { table: 'emails', column: 'raw_storage_path' },
  recording: { table: 'recordings', column: 'storage_path' },
  // A recording in the bin: its file under the bin's name (payload.bin_path, also in file_refs).
  recording_bin: { table: 'bin_items', column: 'file_refs' },
});
// Files named by their SHA-256 under a per-user root. Each listed column holds
// the hash of one file; the archive entry's id is that hash, so one file
// shared by several rows is archived once, and restore verifies the bytes
// against the name before any row may point at them.
const CONTENT_FILE_POLICIES: Readonly<Record<string, { table: string; columns: readonly string[] }>> = Object.freeze({
  contact_photo: { table: 'contact_photos', columns: ['sha256', 'thumb_sha256'] },
});
const BACKGROUND_WRITERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  settings: [],
  // The bin purge (0.28.0) skips a person's module while its section is restored.
  recordings: ['bin.purge'],
  // The bin purge, the photo sweep and the expiry of staged imports (0.26.0);
  // each skips a user whose contacts restore is running.
  contacts: ['bin.purge', 'contacts.sweepPhotos', 'contacts.expireImports'],
  mail: ['mail.runDurableMailJob', 'mail.syncMailAccount', 'mail.runMailServerDeletionPass', 'notifications.deliverPending'],
  calendar: ['calendarSync.runCalendarSyncPass', 'notifications.reconcileReminders', 'notifications.enqueueDueReminders', 'notifications.deliverPending', 'bin.purge'],
});
// Fields older archives carry that the current schema no longer has. A
// reader converts them (the 3+3 contact fields become contact_values,
// backup-formats/v5.ts); validation accepts them only up to the archive
// version that still wrote them.
const RETIRED_ARCHIVE_FIELDS: Readonly<Record<string, { columns: readonly string[]; throughVersion: number }>> = Object.freeze({
  contacts: Object.freeze({ columns: Object.freeze(['email', 'email2', 'email3', 'phone', 'phone2', 'phone3', 'avatar_url']), throughVersion: 4 }),
});

// Which routes are read-only while a section is restored is declared on the
// route specs (routes/*.ts, checked by http/route.ts assertRouteTable).
function assertRecoveryCatalog({ sections = SECTION_POLICIES, tables = TABLE_POLICIES, references = REFERENCES, files = FILE_POLICIES, contentFiles = CONTENT_FILE_POLICIES, backgroundWriters = BACKGROUND_WRITERS } = {}) {
  const seen = new Set();
  const seenFiles = new Set();
  const fail = (message: string): never => { throw new Error(`Invalid recovery catalog: ${message}`); };
  for (const [section, policy] of Object.entries(sections)) {
    if (!Array.isArray(backgroundWriters[section])) fail(`${section} has no background-writer declaration`);
    for (const name of policy.tables) {
      const shared = tables[name]?.section === '*' && !!tables[name].rowSection;
      if (!tables[name] || (tables[name].section !== section && !shared) || (seen.has(name) && !shared)) fail(`invalid or duplicate section table ${name}`);
      seen.add(name);
    }
    for (const kind of policy.fileKinds) {
      const file = files[kind] || contentFiles[kind];
      const fileSection = file ? tables[file.table]?.section : undefined;
      if (!file || (files[kind] && contentFiles[kind]) || (fileSection !== section && fileSection !== '*') || seenFiles.has(kind)) fail(`invalid file kind ${kind}`);
      seenFiles.add(kind);
    }
  }
  for (const [name, policy] of Object.entries(tables)) {
    if (!seen.has(name)) fail(`${name} is not exported by any section`);
    if (!policy.keyColumns.length || policy.keyColumns.some(key => !policy.columns.includes(key))) fail(`${name} has invalid keys`);
    for (const [column, treatment] of Object.entries(policy.fieldPolicies)) {
      if ((treatment === 'remap' || treatment === 'remap_optional_history') && !['id', 'user_id'].includes(column) && !references[name]?.[column]) fail(`missing reference ${name}.${column}`);
      if (treatment === 'restored_file' && !Object.values(files).some(file => file.table === name && file.column === column)) fail(`missing file policy ${name}.${column}`);
      if (treatment === 'content_file' && !Object.values(contentFiles).some(file => file.table === name && file.columns.includes(column))) fail(`missing file policy ${name}.${column}`);
    }
  }
  for (const [name, fields] of Object.entries(references)) for (const [column, target] of Object.entries(fields)) {
    if (!tables[name]?.columns.includes(column) || !tables[target] || tables[name].section !== tables[target].section || tables[name].section === '*') fail(`invalid reference ${name}.${column}`);
  }
  for (const [kind, file] of Object.entries(files)) {
    if (!seenFiles.has(kind) || tables[file.table]?.fieldPolicies[file.column] !== 'restored_file') fail(`unhandled file ${kind}`);
  }
  for (const [kind, file] of Object.entries(contentFiles)) {
    if (!seenFiles.has(kind) || !file.columns.length || file.columns.some(column => tables[file.table]?.fieldPolicies[column] !== 'content_file')) fail(`unhandled file ${kind}`);
  }
}
assertRecoveryCatalog();

// Removed modules: older archives and persisted job requests may still name them.
// Their sections are skipped and their tables are dropped with a warning on import.
const RETIRED_SECTIONS = Object.freeze(['games', 'notes']);
const NOTES_SKIPPED = 'Notes from the removed Notes module were skipped.';
const RETIRED_TABLES = Object.freeze({ tetris_scores: 'Saved Tetris scores from the removed Games module were skipped.',
  notes: NOTES_SKIPPED, note_revisions: NOTES_SKIPPED, note_attachments: NOTES_SKIPPED, note_links: NOTES_SKIPPED });
const RETIRED_FILE_KINDS = Object.freeze(['note_attachment']);

// "Account settings" is a request-only section: the connection rows of mail
// and calendar (address, server, login, sync windows) without any synced
// content. A restore signs in again and downloads from the provider.
const ACCOUNT_SECTION = 'accounts';
const ACCOUNT_ONLY_TABLES: Readonly<Record<string, string>> = Object.freeze({ calendar: 'calendar_accounts', mail: 'mail_accounts' });

function sectionList(value: unknown): unknown[] {
  if (value == null) value = 'full';
  return Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
}

function normalizeBackupSections(value: unknown = 'full', { allowEmpty = false } = {}): string[] {
  const all = Object.keys(SECTION_POLICIES);
  const sections = new Set<string>();
  for (const item of sectionList(value)) {
    const section = typeof item === 'string' ? item.trim().toLowerCase() : '';
    if (section === 'full') { for (const name of all) sections.add(name); }
    else if (section === 'todo') sections.add('calendar');
    // Restore and lock scope: account settings touch both account tables.
    else if (section === ACCOUNT_SECTION) { for (const name of Object.keys(ACCOUNT_ONLY_TABLES)) sections.add(name); }
    else if (RETIRED_SECTIONS.includes(section)) continue;
    else if (Object.hasOwn(SECTION_POLICIES, section)) sections.add(section);
    else throw Object.assign(new Error(`Unsupported backup section: ${String(item)}`), { status: 400, code: 'BACKUP_SECTION_UNSUPPORTED' });
  }
  if (!sections.size && !allowEmpty) throw Object.assign(new Error('Select at least one backup section.'), { status: 400, code: 'BACKUP_SECTION_UNSUPPORTED' });
  return Array.from(sections);
}

// Export request: complete sections plus, when "accounts" is selected, the
// account-only sections not already exported completely. A selected Mail
// section already carries its accounts, so Mail + Account settings exports
// complete mail and only the calendar accounts.
function normalizeBackupRequest(value: unknown = 'full') {
  const source = sectionList(value);
  const isAccounts = (item: unknown) => typeof item === 'string' && item.trim().toLowerCase() === ACCOUNT_SECTION;
  const complete = normalizeBackupSections(source.filter(item => !isAccounts(item)), { allowEmpty: true });
  const accountOnlySections = source.some(isAccounts)
    ? Object.keys(ACCOUNT_ONLY_TABLES).filter(section => !complete.includes(section)) : [];
  if (!complete.length && !source.some(isAccounts)) throw Object.assign(new Error('Select at least one backup section.'), { status: 400, code: 'BACKUP_SECTION_UNSUPPORTED' });
  const order = Object.keys(SECTION_POLICIES);
  return {
    requested: [...complete.sort((a, b) => order.indexOf(a) - order.indexOf(b)), ...(accountOnlySections.length ? [ACCOUNT_SECTION] : [])],
    sections: order.filter(section => complete.includes(section) || accountOnlySections.includes(section)),
    accountOnlySections: order.filter(section => accountOnlySections.includes(section)),
  };
}

export {
  RETIRED_SECTIONS,
  RETIRED_TABLES,
  RETIRED_FILE_KINDS,
  RETIRED_ARCHIVE_FIELDS,
  SECTION_POLICIES,
  TABLE_POLICIES,
  REFERENCES,
  FILE_POLICIES,
  CONTENT_FILE_POLICIES,
  BACKGROUND_WRITERS,
  assertRecoveryCatalog,
  normalizeBackupSections,
  ACCOUNT_SECTION,
  ACCOUNT_ONLY_TABLES,
  normalizeBackupRequest,
};
