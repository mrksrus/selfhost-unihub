import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { BackupDataClass as DataClass } from '../contracts/backup';

import { TABLE_POLICIES, REFERENCES, assertRecoveryCatalog } from './backup-catalog';
import { EPHEMERAL_COLUMNS } from './mail-engine/recovery-policy';
import { CHAT_MANIFEST } from '../modules/chat';

interface ExcludedPolicy {
  treatment: string;
  reason: string;
  columns: readonly string[];
  introducedIn?: Readonly<Record<string, number>>;
  removedIn?: number;
}
interface InventoryField { treatment: string; introducedIn: number; removedIn: number }
interface ColumnRow { table_name: string; column_name: string }
interface RelationshipRow extends ColumnRow { parent_table: string; parent_column: string }

// Only non-archive data belongs here. Archive fields and their import treatment
// come from the same allowlist used by export; every excluded field is named.
// Fields present in the adopted baseline default to migration 1. Future fields
// declare introducedIn: { column_name: migrationId } on their owning policy so
// baseline verification never requires DDL from a later, pending upgrade.
// Dropped tables declare removedIn: the migration that drops them; from then on
// they must be absent.
function excluded(treatment: string, reason: string, columns: string): ExcludedPolicy {
  return Object.freeze({ treatment, reason, columns: Object.freeze(columns.split(' ')) });
}
const NON_ARCHIVE_POLICIES: Readonly<Record<string, ExcludedPolicy>> = Object.freeze({
  ...Object.fromEntries(Object.entries(EPHEMERAL_COLUMNS).map(([name, columns]) => [name, Object.freeze({
    ...excluded('rebuilt', 'Installation-local leases, jobs and coverage are invalid after restore; accepted intents and attempts are exported separately and quarantined.', columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column =>
      [column, name === 'mail_engine_jobs' && column === 'manual_refresh' ? 8 : 6])),
  })])),
  users: Object.freeze({ ...excluded('security_only', 'Login credentials and 2FA stay with the destination identity.',
    'password_hash two_factor_enabled encrypted_two_factor_secret two_factor_recovery_codes owner_marker two_factor_required_since two_factor_last_step'),
  // Step 27: owner_marker follows the role (one owner at most); the start of
  // a person's two-factor grace belongs to this installation's rules.
  // Step 38: the last accepted authenticator step only guards against a code's reuse.
  introducedIn: Object.freeze({ owner_marker: 27, two_factor_required_since: 27, two_factor_last_step: 38 }) }),
  // Calendar sync state is rediscovered from the server by the next sync. A
  // restored CalDAV account is linked to its mail account again by address.
  ...Object.fromEntries([
    ['calendar_accounts', 'Mail account links and sync schedules belong to this installation; the link is restored by address.', 'mail_account_id next_sync_at'],
    ['calendar_calendars', 'Server change markers are read again by the next calendar sync.', 'remote_ctag remote_expanded_on'],
    ['calendar_event_external_refs', 'Links to server copies are rebuilt by the next calendar sync.', 'remote_object_id recurrence_id'],
    ['calendar_remote_objects', 'Server copies of calendar entries are downloaded again by the next calendar sync.', 'id user_id account_id calendar_id href href_hash etag uid ics created_at updated_at'],
  ].map(([name, reason, columns]) => [name, Object.freeze({ ...excluded('rebuilt', reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 12])) })])),
  sessions: Object.freeze({ ...excluded('security_only', 'A restore must not resurrect authenticated sessions.', 'id user_id token expires_at ip_address user_agent created_at device_id'),
    // device_id (step 26): the device the session signed in on.
    introducedIn: Object.freeze({ device_id: 26 }) }),
  audit_log: Object.freeze({ ...excluded('deliberately_excluded', 'The audit trail records what happened on this installation; a restore must neither carry it elsewhere nor rewrite it.',
    'id created_at actor_id action target_user_id ip_address request_id details device_id user_agent source'),
  // Step 40: the device, user agent and source of an entry.
  introducedIn: Object.freeze({ ...Object.fromEntries('id created_at actor_id action target_user_id ip_address request_id details'.split(' ').map(column => [column, 19])),
    device_id: 40, user_agent: 40, source: 40 }) }),
  two_factor_challenges: excluded('security_only', 'Login challenges expire and must not be restored.', 'id user_id token_hash expires_at ip_address user_agent created_at'),
  system_settings: excluded('deliberately_excluded', 'Server administration and installation migration markers are outside user recovery.', 'setting_key setting_value updated_at'),
  mail_server_messages: excluded('rebuilt', 'Provider deletion bookkeeping is rediscovered; restore must not replay remote deletes.', 'id user_id mail_account_id email_id source_folder imap_uid imap_uidvalidity delete_status delete_attempts delete_error deleted_at created_at updated_at'),
  mail_sync_state: excluded('rebuilt', 'Provider UID progress is rediscovered after restore.', 'mail_account_id source_folder uidvalidity last_uid initialized last_synced_at'),
  recording_uploads: excluded('temporary', 'Incomplete upload chunks expire; only completed recordings are archived.', 'id user_id title description original_filename content_type total_bytes bytes_received duration_seconds source category recorded_at metadata tags temp_path expires_at created_at updated_at'),
  data_export_jobs: Object.freeze({ ...excluded('temporary', 'Archive jobs and download paths belong to the originating installation.', 'id user_id scope status phase progress cancel_requested requested_sections file_path file_size file_sha256 content_type encryption_enabled backup_uuid error created_at updated_at started_at completed_at downloaded_at mail_account_id keep_until include_download_mail contents'),
    introducedIn: Object.freeze({ mail_account_id: 10, keep_until: 25, include_download_mail: 25, contents: 25 }) }),
  backup_restore_jobs: excluded('temporary', 'A restore must not resume jobs from the originating installation.', 'id user_id source_type source_export_job_id status operation phase progress cancel_requested requested_sections conflict_mode calendar_mode credentials_mode archive_path archive_size archive_sha256 backup_uuid is_encrypted validation_result result_counts error attempt_count created_at updated_at started_at completed_at expires_at'),
  backup_archive_keys: excluded('security_only', 'Archive unlock keys are installation secrets with their own recovery password.', 'backup_uuid user_id export_job_id restore_job_id server_wrapped_key recovery_password_ciphertext recovery_password_revealed_at expires_at created_at updated_at'),
  // Created by upgrade step 15 (the notification service created them at
  // every start before 0.19.2, so older databases have them earlier).
  ...Object.fromEntries([
    ['notification_config', 'security_only', 'Push identity and scan cursors are generated by the destination server.', 'id public_key encrypted_private_key subject last_reminder_scan_at reminder_revision scanned_revision created_at'],
    ['push_subscriptions', 'security_only', 'Browser and app push credentials belong to a current authenticated session.', 'id user_id session_id endpoint endpoint_hash p256dh auth created_at updated_at transport device_id'],
    ['notification_events', 'rebuilt', 'Expired or pending notifications must not be replayed during recovery.', 'id user_id event_key kind source_id payload expires_at created_at'],
    ['notification_deliveries', 'rebuilt', 'Delivery attempts belong to destination browser subscriptions.', 'event_id subscription_id status attempts available_at delivered_at last_error'],
    ['notification_reminders', 'rebuilt', 'Reminders are scheduled again from restored calendar events.', 'event_id user_id minutes due_at queued_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    // The transport column comes with upgrade step 17 (Android devices), the
    // device_id column with step 26 (devices as records).
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, name !== 'push_subscriptions' ? 15 : column === 'transport' ? 17 : column === 'device_id' ? 26 : 15])) })])),
  tetris_scores: excluded('deliberately_excluded', 'The Games module was removed in 0.12.0; existing scores stay in the database but are no longer used or exported.', 'user_id score lines level achieved_at'),
  ...Object.fromEntries(Object.entries({
    notes: 'id origin_key user_id title body revision trashed_at created_at updated_at',
    note_revisions: 'id user_id note_id revision title body created_at',
    note_attachments: 'id user_id note_id filename content_type size_bytes storage_path created_at',
    note_links: 'user_id note_id linked_note_id',
  }).map(([name, columns]) => [name, Object.freeze({
    ...excluded('deliberately_excluded', 'The Notes module was removed in 0.14.0; migration 11 drops its tables and files.', columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 4])), removedIn: 11 })])),
  schema_migrations: excluded('deliberately_excluded', 'Database upgrade history describes this installation, never user archive contents.', 'id name completed_at'),
  // Upgrade step 20 (0.24.0).
  ...Object.fromEntries([
    ['setting_policies', 'deliberately_excluded', 'Administrator policies belong to the installation, not to one person; the instance backup carries them.', 'target_kind target_id setting_key setting_value locked updated_by updated_at'],
    ['mail_scheduled_sends', 'deliberately_excluded', 'A restore must not send mail again; the draft is restored and can be scheduled again.', 'id user_id email_id mail_account_id send_at status origin client_key attempts last_error created_at updated_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 20])) })])),
  // Upgrade step 21 (0.25.0).
  file_tickets: Object.freeze({ ...excluded('security_only', 'Download tickets are short-lived credentials of a live session; a restore must not bring them back.',
    'id token_hash user_id session_id kind resource_id expires_at created_at redeemed_at'),
  introducedIn: Object.freeze({ ...Object.fromEntries('id token_hash user_id session_id kind resource_id expires_at created_at'.split(' ').map(column => [column, 21])), redeemed_at: 25 }) }),
  // The fixed 3+3 fields: copied into contact_values by upgrade step 22 and
  // dropped by step 23. Archives up to version 4 still carry them
  // (RETIRED_ARCHIVE_FIELDS); avatar_url was never filled.
  contacts: Object.freeze({ ...excluded('converted', 'Upgrade 22 copies the fixed email and phone fields into contact_values; upgrade 23 drops them.',
    'email email2 email3 phone phone2 phone3 avatar_url'), removedIn: 23 }),
  // Upgrade step 22 (0.26.0).
  ...Object.fromEntries([
    ['contact_merges', 'deliberately_excluded', 'Merge records are a 30-day undo on this installation; a merged-away contact in an archive comes back as an ordinary deleted one in the bin.',
      'id user_id survivor_id merged_ids survivor_before survivor_version_after created_at purge_after undone_at'],
    // The bin's other columns are archived with each item's section (backup-catalog.ts).
    ['bin_items', 'rebuilt', 'Only items still in the bin are exported, so a restored item never has this set.', 'restored_at'],
    ['contact_imports', 'temporary', 'A staged import file expires after 24 hours and belongs to this installation.',
      'id user_id status format file_path summary result progress created_at expires_at committed_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 22])) })])),
  // Upgrade step 24 (0.27.0).
  calendar_event_moves: Object.freeze({ ...excluded('deliberately_excluded', 'A move in progress writes to calendar servers; a restore must not replay provider writes. The task comes back as archived, in whichever calendar held it.',
    'id user_id event_id source_calendar_id source_object_id source_etag target_calendar_id target_uid target_href target_etag target_ics state attempts last_error next_attempt_at created_at updated_at bin_item_id counted_before_send'),
  // bin_item_id (step 25): a synced item the bin creates at its server again;
  // counted_before_send (step 25): its attempts are counted before they are sent.
  introducedIn: Object.freeze({ ...Object.fromEntries('id user_id event_id source_calendar_id source_object_id source_etag target_calendar_id target_uid target_href target_etag target_ics state attempts last_error next_attempt_at created_at updated_at'.split(' ').map(column => [column, 24])), bin_item_id: 25, counted_before_send: 25 }) }),
  // Upgrade step 25 (0.28.0).
  ...Object.fromEntries([
    ['policy_notices', 'deliberately_excluded', 'A person confirms the data rules of the installation they are on; a restore must not carry the confirmation elsewhere.',
      'user_id revision acknowledged_at rules_hash'],
    ['instance_backups', 'deliberately_excluded', 'The runs of the instance backup belong to this installation; its own dump carries them, a personal backup never does.',
      'id trigger_kind actor_id status file_name size_bytes sha256 key_fingerprint app_version migration_id error started_at finished_at removed_at completion_seq legacy_chat_copies'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    // policy_notices.rules_hash: step 27 (the rules a person confirmed); instance_backups.legacy_chat_copies: step 39.
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, ({ rules_hash: 27, legacy_chat_copies: 39 } as Record<string, number>)[column] ?? 25])) })])),
  // Upgrade step 26 (0.29.0).
  ...Object.fromEntries([
    ['devices', 'security_only', 'A device is one browser or app installation of this installation, with its sessions and push channels; a restore must not resurrect devices or their sessions.',
      'id user_id key_hash kind app_version bridge_level user_agent capabilities lock_applied lock_reported_at open_until created_at last_seen_at'],
    ['device_settings', 'security_only', 'The app lock and calendar layout of a device of this installation go with the device record; a restore must not bring them back.',
      'device_id user_id setting_key setting_value updated_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 26])) })])),
  // Upgrade step 27 (0.30.0).
  ...Object.fromEntries([
    ['org_groups', 'deliberately_excluded', 'Groups belong to the organisation, not to one person; only the instance backup carries them, with their ids.',
      'id name description created_by created_at updated_at'],
    ['org_group_members', 'deliberately_excluded', 'Memberships belong to the organisation; only the instance backup carries them. A person restored elsewhere starts in no group.',
      'group_id user_id role added_by added_at'],
    ['invites', 'security_only', 'A setup or reset link is a credential of this installation; a restore must not bring it back.',
      'id user_id token_hash created_by created_at expires_at used_at'],
    ['login_attempts', 'security_only', 'Sign-in attempt budgets belong to this installation and expire; a restore must not bring them back.',
      'scope identity_hash attempts window_ends_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 27])) })])),
  // Upgrade step 29 (0.31.0).
  ...Object.fromEntries([
    ['address_books', 'Shared address books belong to the organisation, not to one person; only the instance backup carries them, with their ids.',
      'id name description owner_kind owner_id created_by created_at updated_at deleted_at'],
    ['grants', 'Who may reach a shared resource is organisation data; only the instance backup carries it. A person restored elsewhere holds no grant.',
      'id resource_kind resource_id principal_kind principal_id permission granted_by granted_at'],
    ['directory_entries', 'The company directory belongs to the organisation; only the instance backup carries it.',
      'user_id phone job_title department updated_by updated_at'],
  ].map(([name, reason, columns]) => [name, Object.freeze({ ...excluded('deliberately_excluded', reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 29])) })])),
  // Upgrade step 30.
  ...Object.fromEntries([
    ['calendar_views', "A person's view of a calendar others share with them points at calendars a personal restore elsewhere does not have; only the instance backup carries it.",
      'calendar_id user_id is_visible color notify_changes updated_at'],
    ['calendar_reminders', "A person's own reminders on a calendar they do not own point at events a personal restore elsewhere does not have; only the instance backup carries them.",
      'id user_id event_id series_id reminders'],
  ].map(([name, reason, columns]) => [name, Object.freeze({ ...excluded('deliberately_excluded', reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 30])) })])),
  // Upgrade step 37: S/MIME.
  ...Object.fromEntries([
    ['smime_certificates', 'deliberately_excluded', "S/MIME keys never leave the server in a person's backup; the instance backup carries them encrypted, and the .p12 file installs them again.",
      'id user_id mail_account_id fingerprint256 certificate chain encrypted_key not_before not_after can_sign can_encrypt source installed_by created_at'],
    ['smime_peer_certificates', 'rebuilt', "Correspondents' certificates belong to the organisation and are collected again from signed mail.",
      'email fingerprint256 certificate chain not_before not_after first_seen_at last_seen_at'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 37])) })])),
  // Upgrade step 40: security and activity logs, never in a personal backup.
  ...Object.fromEntries([
    ['activity_log', 'deliberately_excluded', 'What people changed on this installation; a restore must neither carry it elsewhere nor rewrite it.',
      'id created_at owner_id actor_id source ip_address device_id module action item_type item_id item_count item_ids from_ref to_ref resource_kind resource_id request_id details'],
    ['security_findings', 'deliberately_excluded', 'What the security rules flagged on this installation and how it was reviewed.',
      'id created_at last_seen_at rule dedupe_key user_id device_id network hits details source state acknowledged_at acknowledged_by reviewed_at reviewed_by'],
    ['sign_in_networks', 'security_only', "The networks a person signed in from on this installation; a restore must not bring them back, and an instance restore deletes them with the devices.",
      'user_id network first_seen_at last_seen_at sign_ins known known_by'],
    ['network_labels', 'deliberately_excluded', 'Named address ranges are installation configuration; only the instance backup carries them.',
      'name mode ranges range_count updated_at updated_by'],
  ].map(([name, treatment, reason, columns]) => [name, Object.freeze({ ...excluded(treatment, reason, columns),
    introducedIn: Object.fromEntries(columns.split(' ').map(column => [column, 40])) })])),
  // The Chat module's tables (its manifest): none is in a personal backup.
  ...Object.fromEntries(Object.entries(CHAT_MANIFEST.tables).map(([name, table]) => [name, Object.freeze({ ...excluded('deliberately_excluded', CHAT_MANIFEST.excludedReason, table.columns),
    introducedIn: Object.fromEntries(table.columns.split(' ').map(column => [column, table.added?.[column] ?? table.introducedIn ?? CHAT_MANIFEST.introducedIn])) })])),
});

// Upgrade step 29 (0.31.0): rows of these personal tables may belong to a
// shared address book instead of a person (address_book_id set, user_id
// NULL). A personal backup selects and writes only the person's rows, so the
// column is never archived; the instance backup carries a book's rows.
const BOOK_ROWS = Object.freeze({
  treatment: 'deliberately_excluded', introducedIn: 29,
  reason: "A shared address book's rows are organisation data; a personal backup carries only the person's own rows, the instance backup the book's.",
  tables: Object.freeze(['contacts', 'contact_values', 'contact_properties', 'contact_photos', 'bin_items']),
});

// Upgrade step 30: a calendar's rows belong to no person (user_id NULL)
// when the calendar is an organisation's or a group's; a personal backup
// selects only the person's rows, the instance backup carries the others.
// Who owns, shares, offers or archived a calendar, who added a checklist
// point and who a task or point is given to (step 36) are never archived.
const CALENDAR_ROWS = Object.freeze({
  treatment: 'deliberately_excluded', introducedIn: 30,
  reason: "An organisation's or a group's calendar, the sharing of a person's calendar and who a task is given to are organisation data; a personal backup carries only the person's own rows.",
  tables: Object.freeze(['calendar_calendars', 'calendar_events', 'calendar_event_subtasks', 'calendar_event_attendees', 'bin_items']),
  columns: Object.freeze({
    calendar_calendars: Object.freeze(['group_id', 'deleted_at', 'archived_at', 'offer_to', 'offer_by']),
    calendar_events: Object.freeze(['assignee_id', 'assigned_by']),
    calendar_event_subtasks: Object.freeze(['created_by', 'assignee_id', 'assigned_by']),
  }) as Readonly<Record<string, readonly string[]>>,
  added: Object.freeze({ assignee_id: 36, assigned_by: 36 }) as Readonly<Record<string, number>>,
});

// Every table states who owns a row, whether it can be shared, its data
// class (F2), the module that gates it and what restore does with it
// (AGENTS.md, Building toward 1.0). A table whose rows differ lists each
// class its rows can have; the export tells them apart by row.
interface TableDeclaration {
  owner: 'user' | 'organisation' | 'installation';
  shareable: boolean;
  dataClass: DataClass | readonly DataClass[];
  module: string | null;
  restore: string;
  /** An instance backup without synced mail keeps only the rows of kept mail (instance-backup-scope.ts); absent: the whole table. */
  instanceBackup?: 'kept-mail';
}
// Mail rows follow their account's mode: Download-mode mail is local by
// policy, Sync-mode mail with a server copy is a mirror, mail without one
// (UniHub's own sent copies, local filing) is local.
const MAIL_CONTENT: readonly DataClass[] = Object.freeze(['local', 'local-by-policy', 'mirror']);
const MAIL_EVIDENCE: readonly DataClass[] = Object.freeze(['local-by-policy', 'mirror']);
// Accounts and calendars of the UniHub provider are local; CalDAV and ICS
// ones are configuration pointing at the provider.
const CALENDAR_SETUP: readonly DataClass[] = Object.freeze(['local', 'config']);
// Events of local calendars are local; those of CalDAV and ICS calendars
// mirror the provider, with UniHub's ToDo state on them as a local overlay.
const CALENDAR_CONTENT: readonly DataClass[] = Object.freeze(['local', 'mirror']);
// A person's contacts and bin are local; a shared address book's rows in the
// same tables belong to the organisation (BOOK_ROWS).
const BOOK_ROW_CLASSES: readonly DataClass[] = Object.freeze(['local', 'org']);
// So are an organisation's or a group's calendar and its rows (CALENDAR_ROWS).
const CALENDAR_SETUP_ROWS: readonly DataClass[] = Object.freeze([...CALENDAR_SETUP, 'org']);
const CALENDAR_CONTENT_ROWS: readonly DataClass[] = Object.freeze([...CALENDAR_CONTENT, 'org']);
const TABLE_DECLARATIONS: Readonly<Record<string, TableDeclaration>> = Object.freeze({
  // Identity, settings and the installation.
  users: { owner: 'user', shareable: false, dataClass: 'config', module: null, restore: 'Profile fields restored onto the signed-in person; login, role and 2FA stay with the destination identity.' },
  user_settings: { owner: 'user', shareable: false, dataClass: 'config', module: null, restore: 'Restored with the Settings section; references remapped.' },
  sessions: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a restore must not resurrect a signed-in session.' },
  two_factor_challenges: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: login challenges expire.' },
  audit_log: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never in personal backups: the trail of this installation.' },
  system_settings: { owner: 'installation', shareable: false, dataClass: 'config', module: null, restore: 'Not in personal backups; the instance backup carries it.' },
  // Upgrade step 40: security and activity logs.
  activity_log: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never in personal backups: what people changed on this installation.' },
  security_findings: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never in personal backups: the review of this installation\'s sign-ins.' },
  sign_in_networks: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: an instance restore deletes them with the devices.' },
  network_labels: { owner: 'installation', shareable: false, dataClass: 'config', module: null, restore: 'Not in personal backups; the instance backup carries it.' },
  schema_migrations: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: the upgrade history of this database.' },
  setting_policies: { owner: 'installation', shareable: false, dataClass: 'config', module: null, restore: 'Not in personal backups; the instance backup carries it.' },
  // Upgrade step 25 (0.28.0).
  policy_notices: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a person sees the rules of the installation they are on.' },
  instance_backups: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Not in personal backups; the instance dump carries it, so an instance restore shows the runs up to that backup.' },
  // Notifications. Each event's kind names the module that gates it.
  notification_config: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: the push identity of this server.' },
  push_subscriptions: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: push credentials belong to a live session.' },
  devices: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a device belongs to one installation; a restore must not resurrect devices or their sessions, and an instance restore deletes them.' },
  device_settings: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: per-device choices go with the device record.' },
  // The organisation (upgrade step 27, 0.30.0, F3). A group is a principal,
  // not a shared resource.
  org_groups: { owner: 'organisation', shareable: false, dataClass: 'org', module: null, restore: 'Never in a personal backup; the instance backup restores it with its id.' },
  org_group_members: { owner: 'organisation', shareable: false, dataClass: 'org', module: null, restore: 'Never in a personal backup; the instance backup restores it with the group; a person\'s rows go with the person.' },
  invites: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a setup or reset link is a credential of its person; an instance restore deletes them and the administrator makes a new one.' },
  // Shared address books and the company directory (upgrade step 29, 0.31.0, F4).
  // Grants serve every shared kind, so they belong to no module.
  address_books: { owner: 'organisation', shareable: true, dataClass: 'org', module: 'contacts', restore: 'Never in a personal backup; the instance backup restores it with its id, its contacts and its bin.' },
  grants: { owner: 'organisation', shareable: false, dataClass: 'org', module: null, restore: "Never in a personal backup; the instance backup restores it with its resource; a person's or a group's grants go with them." },
  directory_entries: { owner: 'organisation', shareable: false, dataClass: 'org', module: 'contacts', restore: 'Never in a personal backup; the instance backup restores it; it goes with its person.' },
  login_attempts: { owner: 'installation', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: attempt budgets expire; an instance restore deletes them.' },
  notification_events: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: pending notifications are not replayed.' },
  notification_deliveries: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: delivery attempts belong to this server\'s devices.' },
  notification_reminders: { owner: 'user', shareable: false, dataClass: 'installation', module: 'calendar', restore: 'Rebuilt from the restored events.' },
  // Download tickets (0.25.0); each ticket's kind names the module that gates it (services/file-tickets.ts).
  file_tickets: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a ticket is a short-lived credential of a live session.' },
  // Backups and their jobs.
  data_export_jobs: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: archive jobs and their files belong to this installation.' },
  backup_restore_jobs: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: a restore does not resume another installation\'s jobs.' },
  backup_archive_keys: { owner: 'user', shareable: false, dataClass: 'installation', module: null, restore: 'Never restored: archive keys are this installation\'s secrets.' },
  // Contacts; the vCard model since upgrade step 22 (0.26.0, F12).
  contacts: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts', restore: "Restored with the Contacts section, matched by vCard UID; ids remapped. A shared book's rows: only in the instance backup." },
  contact_values: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts', restore: "Restored with its contact, which it replaces wholesale; ids remapped. A shared book's rows: only in the instance backup." },
  contact_properties: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts', restore: "Restored with its contact, which it replaces wholesale; ids remapped. A shared book's rows: only in the instance backup." },
  contact_photos: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts', restore: "Restored with its contact and its photo files. A shared book's rows: only in the instance backup." },
  contact_uid_aliases: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts', restore: 'Restored with the contact it points to.' },
  contact_duplicate_dismissals: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts', restore: 'Restored when both contacts are; ids remapped.' },
  contact_merges: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts', restore: 'Not archived: a restore brings back contacts, not a 30-day undo.' },
  contact_imports: { owner: 'user', shareable: false, dataClass: 'installation', module: 'contacts', restore: 'Never restored: a staged import expires after 24 hours.' },
  // Each item's module column names the module that gates it.
  bin_items: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: null, restore: "From data schema 7 restored with the section of its module, with the time it had left (bin.ts restoreBinItems); not archived before. A shared book's bin and an organisation's or a group's calendar's: only in the instance backup." },
  // Calendar and ToDo.
  calendar_accounts: { owner: 'user', shareable: false, dataClass: CALENDAR_SETUP, module: 'calendar', restore: 'Restored with the Calendar section; a CalDAV or ICS account comes back paused until it signs in.' },
  calendar_calendars: { owner: 'user', shareable: true, dataClass: CALENDAR_SETUP_ROWS, module: 'calendar', restore: "Restored with its account, unshared; matched by UID, id, server id, then name. An organisation's or a group's calendar: only in the instance backup." },
  calendar_settings: { owner: 'user', shareable: false, dataClass: CALENDAR_SETUP, module: 'calendar', restore: 'Restored with its calendar.' },
  calendar_events: { owner: 'user', shareable: true, dataClass: CALENDAR_CONTENT_ROWS, module: 'calendar', restore: "Local events restored with the Calendar section, matched by UID across the local calendars, then by shape; synced ones download again, their UniHub state travels as an overlay. An organisation's or a group's calendar: only in the instance backup." },
  calendar_event_subtasks: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'calendar', restore: "Restored with its task. An organisation's or a group's calendar: only in the instance backup." },
  calendar_event_attendees: { owner: 'user', shareable: true, dataClass: CALENDAR_CONTENT_ROWS, module: 'calendar', restore: "Restored with its event. An organisation's or a group's calendar: only in the instance backup." },
  calendar_event_external_refs: { owner: 'user', shareable: false, dataClass: 'mirror', module: 'calendar', restore: 'Restored with its event; the link to the server copy is rebuilt by the next sync.' },
  calendar_remote_objects: { owner: 'user', shareable: false, dataClass: 'mirror', module: 'calendar', restore: 'Never restored: downloaded again by the next sync.' },
  // Upgrade step 24 (0.27.0). The hand order is UniHub's own overlay on
  // tasks, including mirrored ones: keyed by the provider identity (calendar,
  // UID, recurrence id) for those, so a re-sync or restore matches it again.
  task_order: { owner: 'user', shareable: false, dataClass: 'local', module: 'calendar', restore: 'Restored with the Calendar section; calendar and event ids remapped, the key rebuilt. A synced task\'s order matches its UID after the next sync.' },
  calendar_event_moves: { owner: 'user', shareable: false, dataClass: 'installation', module: 'calendar', restore: 'Never restored: a restore must not replay provider writes.' },
  // Upgrade step 25 (0.28.0): UniHub's overlay on a synced task, waiting for
  // the sync that creates the task's row.
  // Upgrade step 30: a repeating local event goes with its calendar; a
  // person's own view of and reminders on a calendar they reach.
  calendar_series: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'calendar', restore: "From data schema 8 restored with its calendar and its dates; ids remapped, a copy kept beside it gets a new UID. An organisation's or a group's calendar: only in the instance backup." },
  calendar_views: { owner: 'user', shareable: false, dataClass: 'config', module: 'calendar', restore: 'Never in a personal backup; the instance backup restores it; it goes with its calendar or person.' },
  calendar_reminders: { owner: 'user', shareable: false, dataClass: 'config', module: 'calendar', restore: 'Never in a personal backup; the instance backup restores it; it goes with its event, series or person.' },
  calendar_overlay_restores: { owner: 'user', shareable: false, dataClass: 'local', module: 'calendar', restore: 'Exported with the Calendar section, also for every synced task with UniHub state; a restore applies it to the live task or keeps it until the sync that creates the task takes it; goes with its calendar.' },
  // Mail.
  mail_accounts: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail', restore: 'Restored with the Mail section, paused until it signs in; provider deletion off.' },
  mail_account_settings: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with its mail account; folder references follow the restored folders.' },
  mail_templates: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with the Mail section.' },
  mail_folders: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with the Mail section; matched to existing folders.' },
  mail_folder_remote_boxes: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail', restore: 'Restored with its folder and account.' },
  mail_sender_rules: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with the Mail section.' },
  mail_folder_rule_overrides: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with its rule and account.' },
  emails: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', restore: 'Restored with the Mail section, with its files; matched by id, server identity, then Message-ID.', instanceBackup: 'kept-mail' },
  email_attachments: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', restore: 'Restored with its email and file.', instanceBackup: 'kept-mail' },
  mail_email_scores: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', restore: 'Restored with its email.', instanceBackup: 'kept-mail' },
  mail_folder_reconciliations: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail', restore: 'Restored with its account, also a Sync one: the folder moves it records are not made again.' },
  mail_folder_recovery_items: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', restore: 'Restored with its email as filing history.', instanceBackup: 'kept-mail' },
  mail_scheduled_sends: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail', restore: 'Never restored: the draft comes back unscheduled.' },
  mail_server_messages: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail', restore: 'Never restored: provider deletion bookkeeping; a restore replays no remote delete.' },
  mail_sync_state: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail', restore: 'Never restored: provider progress is found again after sign-in.' },
  smime_certificates: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail', restore: 'Never in a personal backup: the .p12 file installs it again; the instance backup carries it with the key encrypted.' },
  smime_peer_certificates: { owner: 'organisation', shareable: false, dataClass: 'org', module: 'mail', restore: 'Never in a personal backup: collected again from signed mail; the instance backup carries it.' },
  // The mail engine (data schema 5 and 6): provider evidence exported and
  // quarantined, never executed again; leases, cursors and jobs rebuilt.
  ...Object.fromEntries(['mail_remote_mailboxes', 'mail_remote_occurrences', 'mail_gmail_messages', 'mail_writebacks', 'mail_operation_attempts', 'mail_command_receipts', 'mail_engine_quarantine'].map(name =>
    [name, { owner: 'user', shareable: false, dataClass: MAIL_EVIDENCE, module: 'mail', restore: 'Restored as quarantined evidence; never sent to the provider again.' }])),
  ...Object.fromEntries(['mail_engine_cursors', 'mail_engine_accounts', 'mail_engine_jobs'].map(name =>
    [name, { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail', restore: 'Never restored: rebuilt by the destination\'s mail engine.' }])),
  mail_engine_migration_progress: { owner: 'installation', shareable: false, dataClass: 'installation', module: 'mail', restore: 'Never restored: the progress of this database\'s mail upgrade.' },
  // Recordings and Music.
  recordings: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings', restore: 'Restored with the Recordings section and its file; matched by UID, id, then shape.' },
  recording_tags: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings', restore: 'Restored with the Recordings section.' },
  recording_tag_links: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings', restore: 'Restored with its recording and tag.' },
  recording_transcription_jobs: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings', restore: 'Completed transcripts restored with their recording; other attempts are not resumed.' },
  recording_uploads: { owner: 'user', shareable: false, dataClass: 'installation', module: 'recordings', restore: 'Never restored: unfinished uploads expire.' },
  // Chat (its manifest).
  ...Object.fromEntries(Object.entries(CHAT_MANIFEST.tables).map(([name, { owner, shareable, dataClass, restore }]) =>
    [name, { owner, shareable, dataClass, module: CHAT_MANIFEST.module.id, restore }])),
  // Removed in 0.12.0 with the Games module.
  tetris_scores: { owner: 'user', shareable: false, dataClass: 'local', module: null, restore: 'Never restored: the Games module was removed in 0.12.0.' },
});

function assertTableDeclarations(fields: ReadonlyMap<string, InventoryField>) {
  // A table whose every field a step removed (the Notes tables) needs none.
  const current = new Set<string>();
  const known = new Set<string>();
  for (const [key, field] of fields) {
    const table = key.slice(0, key.indexOf('.'));
    known.add(table);
    if (!Number.isFinite(field.removedIn)) current.add(table);
  }
  for (const table of current) if (!TABLE_DECLARATIONS[table]) throw new Error(`Table ${table} lacks its declaration (owner, sharing, data class, module, restore)`);
  for (const table of Object.keys(TABLE_DECLARATIONS)) if (!current.has(table)) throw new Error(`Declared table ${table} is ${known.has(table) ? 'removed' : 'not a table of the schema'}`);
}

function declaredFields() {
  assertRecoveryCatalog();
  const fields = new Map<string, InventoryField>();
  function add(table: string, column: string, policy: string, introducedIn = 1, removedIn = Infinity) {
    const key = `${table}.${column}`;
    if (!policy || !Number.isSafeInteger(introducedIn) || introducedIn < 1 || !(removedIn > introducedIn) || fields.has(key)) throw new Error(`Invalid or duplicate data policy: ${key}`);
    fields.set(key, { treatment: policy, introducedIn, removedIn });
  }
  for (const [key, policy] of Object.entries(TABLE_POLICIES)) {
    const table = key === 'user' ? 'users' : key;
    if (Object.keys(policy.fieldPolicies).length !== policy.columns.length) throw new Error(`Archive policy mismatch: ${table}`);
    for (const column of policy.columns) add(table, column, policy.fieldPolicies[column], policy.introducedIn?.[column]);
  }
  for (const [table, policy] of Object.entries(NON_ARCHIVE_POLICIES)) {
    if (!policy.reason) throw new Error(`Missing exclusion reason: ${table}`);
    for (const column of policy.columns) add(table, column, policy.treatment, policy.introducedIn?.[column], policy.removedIn);
  }
  for (const table of BOOK_ROWS.tables) add(table, 'address_book_id', BOOK_ROWS.treatment, BOOK_ROWS.introducedIn);
  for (const [table, columns] of Object.entries(CALENDAR_ROWS.columns)) for (const column of columns) add(table, column, CALENDAR_ROWS.treatment, CALENDAR_ROWS.added[column] ?? CALENDAR_ROWS.introducedIn);
  assertTableDeclarations(fields);
  return fields;
}

// includeNotifications is accepted for the frozen 0.16.0 baseline, which still
// passes it; the notification tables are now ordinary step-15 fields, so the
// throughMigration bound already covers them and the option has no effect.
function assertInventoryCoverage(rows: readonly ColumnRow[], { requireAll = true, throughMigration = Infinity }: { includeNotifications?: boolean; requireAll?: boolean; throughMigration?: number } = {}) {
  const fields = declaredFields();
  const removed = (policy: InventoryField) => Number.isFinite(policy.removedIn) && policy.removedIn <= throughMigration;
  const actual = new Set();
  const failures = [];
  for (const row of rows) {
    const key = `${row.table_name}.${row.column_name}`;
    actual.add(key);
    if (!fields.has(key)) failures.push(`Unclassified field ${key}`);
    else if (removed(fields.get(key)!)) failures.push(`Removed field still present ${key}`);
  }
  if (requireAll) for (const [key, policy] of fields) {
    if (policy.introducedIn > throughMigration || removed(policy)) continue;
    // A field a later step removes may already be gone when an earlier step
    // is verified again after an interrupted upgrade (step 23 drops the
    // fixed contact fields that steps 12 to 22 still list).
    if (Number.isFinite(policy.removedIn) && !actual.has(key)) continue;
    if (!actual.has(key)) failures.push(`Missing declared field ${key}`);
  }
  if (failures.length) throw new Error(`Database recovery inventory failed:\n${failures.join('\n')}`);
}

async function verifyDatabaseInventory(connection: SqlExecutor, options?: Parameters<typeof assertInventoryCoverage>[1]) {
  const [rows] = await connection.execute<(RowDataPacket & ColumnRow)[]>(`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`);
  assertInventoryCoverage(rows, options);
  const [references] = await connection.execute<(RowDataPacket & RelationshipRow)[]>(`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
    REFERENCED_TABLE_NAME AS parent_table, REFERENCED_COLUMN_NAME AS parent_column
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`);
  assertArchiveRelationships(references);
}

function assertArchiveRelationships(rows: readonly RelationshipRow[]) {
  for (const row of rows) {
    const table = row.table_name === 'users' ? 'user' : row.table_name;
    if (!TABLE_POLICIES[table]) continue; // Non-archive relationships are not restored.
    // A book's rows are never archived, so their link to the book is not restored either.
    if (row.column_name === 'address_book_id' && row.parent_table === 'address_books' && BOOK_ROWS.tables.includes(row.table_name)) continue;
    // Nor are a calendar's owner, group, offer, a point's author and an item's assignee (CALENDAR_ROWS).
    if (CALENDAR_ROWS.columns[row.table_name]?.includes(row.column_name)) continue;
    const parent = row.column_name === 'user_id' ? 'users' : REFERENCES[table]?.[row.column_name];
    if (!parent || parent !== row.parent_table || row.parent_column !== 'id') {
      throw new Error(`Unclassified recovery relationship ${row.table_name}.${row.column_name} -> ${row.parent_table}.${row.parent_column}`);
    }
  }
}

export { NON_ARCHIVE_POLICIES, BOOK_ROWS, CALENDAR_ROWS, TABLE_DECLARATIONS, declaredFields, assertInventoryCoverage, assertArchiveRelationships, verifyDatabaseInventory };
export type { DataClass, TableDeclaration };
