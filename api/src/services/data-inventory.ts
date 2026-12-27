import type { DataClass } from '../modules/data-class';
import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';

import { CHAT_MANIFEST } from '../modules/chat';

// Every column of every table, checked against the database at every upgrade
// step (database.ts), and every table declared with its owner, sharing, data
// class, module and what an instance restore does with it (AGENTS.md,
// Building toward 1.0).

/** What an instance restore does with a table (instance-restore.ts). */
type InstanceRestore = 'restored' | 'restored and paused' | 'cleared' | 'left out and downloaded again';
interface InventoryField { introducedIn: number; removedIn: number }
interface ColumnRow { table_name: string; column_name: string }

// The columns of each table: "name" comes with the table's step (after "|",
// default 1, the frozen baseline's), "name@N" with upgrade step N. The Chat
// module's tables are in its manifest.
const COLUMNS: Readonly<Record<string, string>> = {
  ai_clients: 'id name redirect_uris created_at | 43',
  ai_connections: 'id user_id client_id kind levels redirect_uri created_at expires_at revoked_at last_used_at last_ip use_recorded_at access_hash access_expires_at refresh_hash previous_refresh_hash previous_refresh_until | 43',
  activity_log: 'id created_at owner_id actor_id source ip_address device_id module action item_type item_id item_count item_ids from_ref to_ref resource_kind resource_id request_id details | 40',
  address_books: 'id name description owner_kind owner_id created_by created_at updated_at deleted_at | 29',
  audit_log: 'id created_at actor_id action target_user_id ip_address request_id details device_id@40 user_agent@40 source@40 | 19',
  bin_items: 'id user_id module item_type item_id title reason group_id payload payload_version file_refs deleted_at purge_after calendar_id@30 restored_at@22 address_book_id@29 | 25',
  calendar_accounts: 'id user_id provider account_email display_name username encrypted_password discovery_url base_url encrypted_access_token encrypted_refresh_token token_expires_at provider_config capabilities is_active sync_status sync_error last_synced_at created_at updated_at mail_account_id@12 next_sync_at@12',
  calendar_calendars: 'id user_id account_id name external_id color is_visible auto_todo_enabled read_only is_primary sync_token created_at updated_at uid@25 remote_ctag@12 remote_expanded_on@12 group_id@30 deleted_at@30 archived_at@30 offer_to@30 offer_by@30',
  calendar_event_attendees: 'id user_id event_id email display_name response_status is_organizer optional_attendee comment created_at updated_at',
  calendar_event_external_refs: 'id user_id event_id calendar_id account_id provider external_event_id external_etag external_updated_at last_synced_at created_at updated_at remote_object_id@12 recurrence_id@12',
  calendar_event_moves: 'id user_id event_id source_calendar_id source_object_id source_etag target_calendar_id target_uid target_href target_etag target_ics state attempts last_error next_attempt_at created_at updated_at bin_item_id@25 counted_before_send@25 | 24',
  calendar_event_subtasks: 'id event_id user_id title is_done position created_at updated_at in_progress@36 due_date@36 created_by@30 assignee_id@36 assigned_by@36',
  calendar_events: 'id user_id calendar_id title description start_time end_time all_day location color recurrence reminder_minutes reminders todo_status is_todo_only done_at created_at updated_at source_email_id@16 source_email_json@16 order_key@24 uid@25 series_id@30 recurrence_id@30 assignee_id@36 assigned_by@36 all_day_zone@44',
  calendar_overlay_restores: 'id user_id calendar_id account_identity uid recurrence_id match_kind shape_title shape_start payload created_at expires_at failed_at failure | 25',
  calendar_reminders: 'id user_id event_id series_id reminders | 30',
  calendar_remote_objects: 'id user_id account_id calendar_id href href_hash etag uid ics created_at updated_at | 12',
  calendar_series: 'id calendar_id uid ics created_at updated_at | 30',
  calendar_settings: 'calendar_id user_id setting_key setting_value updated_at | 20',
  calendar_views: 'calendar_id user_id is_visible color notify_changes updated_at | 30',
  contact_duplicate_dismissals: 'contact_a contact_b user_id created_at | 22',
  contact_imports: 'id user_id status format file_path summary result progress created_at expires_at committed_at | 22',
  contact_merges: 'id user_id survivor_id merged_ids survivor_before survivor_version_after created_at purge_after undone_at | 22',
  contact_photos: 'contact_id user_id sha256 width height bytes thumb_sha256 source created_at address_book_id@29 | 22',
  contact_properties: 'id contact_id user_id position vcard_group name params value source_version created_at address_book_id@29 | 22',
  contact_uid_aliases: 'user_id uid_hash uid contact_id merge_id created_at | 22',
  contact_values: 'id contact_id user_id kind position is_preferred label custom_label value value_key po_box extended street locality region postal_code country params vcard_group legacy_slot created_at updated_at address_book_id@29 | 22',
  contacts: 'id@1 user_id@1 first_name@1 last_name@1 company@1 job_title@1 notes@1 is_favorite@1 created_at@1 updated_at@1 uid uid_hash version display_name middle_name name_prefix name_suffix department birthday anniversary name_key address_book_id@29 | 22',
  data_export_jobs: 'id user_id status phase progress cancel_requested requested_sections file_path file_size file_sha256 error created_at updated_at started_at completed_at downloaded_at password_ciphertext@41 password_revealed_at@41 expires_at@41 provider_copies@41',
  device_settings: 'device_id user_id setting_key setting_value updated_at | 26',
  devices: 'id user_id key_hash kind app_version bridge_level user_agent capabilities lock_applied lock_reported_at open_until created_at last_seen_at | 26',
  directory_entries: 'user_id phone job_title department updated_by updated_at | 29',
  email_attachments: 'id email_id user_id filename content_type size_bytes storage_path content_id created_at',
  emails: 'id user_id mail_account_id message_id subject from_address from_name to_addresses cc_addresses bcc_addresses body_text body_html folder source_folder imap_uid imap_uidvalidity raw_storage_path raw_sha256 is_read is_starred is_draft has_attachments received_at created_at filing_account_id is_legacy import_complete remote_folder@3 remote_uid@3 remote_uidvalidity@3 remote_missing@3 in_reply_to@20 references_header@20 thread_key@20 snoozed_until@20 snooze_returned_at@20 remote_gmail_msgid@25 smime_signature@37 smime_encryption@37 smime_detail@37 observation_revision@6 observed_modseq@6 raw_format@6 raw_bytes@6 raw_verified@6 content_state@6',
  file_tickets: 'id token_hash user_id session_id kind resource_id expires_at created_at redeemed_at@25 | 21',
  grants: 'id resource_kind resource_id principal_kind principal_id permission granted_by granted_at | 29',
  instance_backups: 'id trigger_kind actor_id status file_name size_bytes sha256 key_fingerprint app_version migration_id error started_at finished_at removed_at completion_seq legacy_chat_copies@39 | 25',
  invites: 'id user_id token_hash created_by created_at expires_at used_at | 27',
  legacy_personal_backups: 'path_hash path kind created_at | 41',
  login_attempts: 'scope identity_hash attempts window_ends_at | 27',
  mail_account_settings: 'mail_account_id user_id setting_key setting_value updated_at | 20',
  mail_accounts: 'id user_id email_address display_name provider username imap_host imap_port smtp_host smtp_port encrypted_password sync_fetch_limit sync_mode@3 sync_status@3 delete_emails_on_server server_delete_enabled_at server_delete_grace_until server_delete_last_run_at allow_self_signed trusted_imap_fingerprint256 trusted_smtp_fingerprint256 is_active last_synced_at created_at updated_at sync_window_days@10 trash_window_days@10 sync_policy_confirmed_at@10 signature_html@20 signature_text@20 disconnected_at@6 engine_version@6',
  mail_command_receipts: 'user_id client_key request_hash response_json created_at updated_at | 6',
  mail_email_scores: 'id email_id user_id score_version total_score risk_level spf_result dkim_result dmarc_result language_risk_score sender_reputation_score source_risk_score classifier_confidence reasons metadata scored_at created_at updated_at',
  mail_engine_accounts: 'mail_account_id user_id generation lease_owner lease_until paused_reason updated_at | 6',
  mail_engine_cursors: 'mailbox_id stream user_id mail_account_id uidvalidity window_start window_end covered_through checkpoint sweep_generation coverage_json last_covered_at updated_at | 6',
  mail_engine_jobs: 'id user_id mail_account_id mailbox_id operation_id kind priority state phase due_at lease_owner lease_until worker_generation cancellation_requested processed total coverage_json error started_at completed_at heartbeat_at created_at updated_at manual_refresh@8 | 6',
  mail_engine_migration_progress: 'source_table last_id processed updated_at | 6',
  mail_engine_quarantine: 'source_table source_id user_id mail_account_id reason evidence_json created_at | 6',
  mail_folder_reconciliations: 'mail_account_id user_id inventory previous_mappings completed_at',
  mail_folder_recovery_items: 'email_id user_id source_account_id original_folder original_filing_account_id target_folder target_account_id action created_at',
  mail_folder_remote_boxes: 'folder_id mail_account_id remote_name created_at updated_at',
  mail_folder_rule_overrides: 'rule_id mail_account_id target_folder',
  mail_folders: 'id user_id slug display_name is_system position created_at updated_at mail_account_id special_use',
  mail_gmail_messages: 'mail_account_id gmail_msgid user_id email_id created_at | 6',
  mail_operation_attempts: 'id operation_id user_id mail_account_id worker_generation dispatch_fence outcome transmission evidence_json started_at dispatched_at completed_at | 6',
  mail_remote_mailboxes: 'id user_id mail_account_id remote_name delimiter special_use provider_mailbox_id uidvalidity state epoch_revision created_at updated_at | 6',
  mail_remote_occurrences: 'id user_id mail_account_id mailbox_id uidvalidity uid email_id observed_flags observed_modseq gmail_msgid presence observation_revision observed_at absent_at quarantine_reason created_at updated_at internal_date@10 | 6',
  mail_scheduled_sends: 'id user_id email_id mail_account_id send_at status origin client_key attempts last_error created_at updated_at | 20',
  mail_sender_rules: 'id user_id mail_account_id match_type match_value target_folder priority is_active created_at updated_at',
  mail_server_messages: 'id user_id mail_account_id email_id source_folder imap_uid imap_uidvalidity delete_status delete_attempts delete_error deleted_at created_at updated_at',
  mail_sync_state: 'mail_account_id source_folder uidvalidity last_uid initialized last_synced_at',
  mail_templates: 'id user_id name subject body_html body_text created_at updated_at | 20',
  mail_writebacks: 'id user_id mail_account_id email_id action target_value base_value target_folder remote_folder remote_uid remote_uidvalidity status attempts dispatched dispatch_modseq error available_at created_at updated_at state@6 is_current@6 intent_revision@6 client_key@6 source_occurrence_id@6 evidence_json@6 | 5',
  network_labels: 'name mode ranges range_count updated_at updated_by | 40',
  notification_config: 'id public_key encrypted_private_key subject last_reminder_scan_at reminder_revision scanned_revision created_at | 15',
  notification_deliveries: 'event_id subscription_id status attempts available_at delivered_at last_error | 15',
  notification_events: 'id user_id event_key kind source_id payload expires_at created_at | 15',
  notification_reminders: 'event_id user_id minutes due_at queued_at | 15',
  org_group_members: 'group_id user_id role added_by added_at | 27',
  org_groups: 'id name description created_by created_at updated_at | 27',
  policy_notices: 'user_id revision acknowledged_at rules_hash@27 | 25',
  push_subscriptions: 'id user_id session_id endpoint endpoint_hash p256dh auth created_at updated_at transport@17 device_id@26 | 15',
  recording_tag_links: 'recording_id tag_id user_id created_at',
  recording_tags: 'id user_id name color created_at updated_at',
  recording_transcription_jobs: 'id user_id recording_id status provider model language transcript_text error created_at updated_at',
  recording_uploads: 'id user_id title description original_filename content_type total_bytes bytes_received duration_seconds source category recorded_at metadata tags temp_path expires_at created_at updated_at',
  recordings: 'id user_id title description original_filename content_type size_bytes duration_seconds storage_path source category recorded_at metadata created_at updated_at uid@25',
  schema_migrations: 'id name completed_at',
  security_findings: 'id created_at last_seen_at rule dedupe_key user_id device_id network hits details source state acknowledged_at acknowledged_by reviewed_at reviewed_by | 40',
  sessions: 'id user_id token expires_at ip_address user_agent created_at device_id@26',
  setting_policies: 'target_kind target_id setting_key setting_value locked updated_by updated_at | 20',
  sign_in_networks: 'user_id network first_seen_at last_seen_at sign_ins known known_by | 40',
  smime_certificates: 'id user_id mail_account_id fingerprint256 certificate chain encrypted_key not_before not_after can_sign can_encrypt source installed_by created_at | 37',
  smime_peer_certificates: 'email fingerprint256 certificate chain not_before not_after first_seen_at last_seen_at | 37',
  system_settings: 'setting_key setting_value updated_at',
  task_order: 'user_id item_key calendar_id event_id remote_uid recurrence_id sort_rank updated_at | 24',
  tetris_scores: 'user_id score lines level achieved_at',
  two_factor_challenges: 'id user_id token_hash expires_at ip_address user_agent created_at',
  user_settings: 'user_id setting_key setting_value updated_at',
  users: 'id email full_name avatar_url role is_active email_verified timezone created_at updated_at password_hash two_factor_enabled encrypted_two_factor_secret two_factor_recovery_codes owner_marker@27 two_factor_required_since@27 two_factor_last_step@38',
};
// Columns and tables an upgrade step dropped: absent from that step on.
const REMOVED: Readonly<Record<string, readonly [string, number]>> = {
  contacts: ['email email2 email3 phone phone2 phone3 avatar_url', 23],
  notes: ['id origin_key user_id title body revision trashed_at created_at updated_at | 4', 11],
  note_revisions: ['id user_id note_id revision title body created_at | 4', 11],
  note_attachments: ['id user_id note_id filename content_type size_bytes storage_path created_at | 4', 11],
  note_links: ['user_id note_id linked_note_id | 4', 11],
  // Personal backups (upgrade step 41).
  data_export_jobs: ['scope content_type encryption_enabled backup_uuid mail_account_id@10 keep_until@25 include_download_mail@25 contents@25', 41],
  backup_restore_jobs: ['id user_id source_type source_export_job_id status operation phase progress cancel_requested requested_sections conflict_mode calendar_mode credentials_mode archive_path archive_size archive_sha256 backup_uuid is_encrypted validation_result result_counts error attempt_count created_at updated_at started_at completed_at expires_at', 41],
  backup_archive_keys: ['backup_uuid user_id export_job_id restore_job_id server_wrapped_key recovery_password_ciphertext recovery_password_revealed_at expires_at created_at updated_at', 41],
};

interface TableDeclaration {
  owner: 'user' | 'organisation' | 'installation';
  shareable: boolean;
  dataClass: DataClass | readonly DataClass[];
  module: string | null;
  restore: InstanceRestore;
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
// A person's rows are local; a shared address book's, an organisation's or a
// group's calendar's rows in the same tables belong to the organisation.
const BOOK_ROW_CLASSES: readonly DataClass[] = Object.freeze(['local', 'org']);
const CALENDAR_SETUP_ROWS: readonly DataClass[] = Object.freeze([...CALENDAR_SETUP, 'org']);
const CALENDAR_CONTENT_ROWS: readonly DataClass[] = Object.freeze([...CALENDAR_CONTENT, 'org']);
const DECLARED: Readonly<Record<string, Omit<TableDeclaration, 'restore'>>> = {
  // Identity, settings and the installation.
  users: { owner: 'user', shareable: false, dataClass: 'config', module: null },
  user_settings: { owner: 'user', shareable: false, dataClass: 'config', module: null },
  sessions: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  two_factor_challenges: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  audit_log: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  system_settings: { owner: 'installation', shareable: false, dataClass: 'config', module: null },
  // Upgrade step 40: security and activity logs.
  activity_log: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  // AI access: credentials, never in Export my data.
  ai_clients: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  ai_connections: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  security_findings: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  sign_in_networks: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  network_labels: { owner: 'installation', shareable: false, dataClass: 'config', module: null },
  schema_migrations: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  setting_policies: { owner: 'installation', shareable: false, dataClass: 'config', module: null },
  // Upgrade step 25 (0.28.0).
  policy_notices: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  instance_backups: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  // Notifications. Each event's kind names the module that gates it.
  notification_config: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  push_subscriptions: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  devices: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  device_settings: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  // The organisation (upgrade step 27, 0.30.0, F3). A group is a principal,
  // not a shared resource.
  org_groups: { owner: 'organisation', shareable: false, dataClass: 'org', module: null },
  org_group_members: { owner: 'organisation', shareable: false, dataClass: 'org', module: null },
  invites: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  // Shared address books and the company directory (upgrade step 29, 0.31.0, F4).
  // Grants serve every shared kind, so they belong to no module.
  address_books: { owner: 'organisation', shareable: true, dataClass: 'org', module: 'contacts' },
  grants: { owner: 'organisation', shareable: false, dataClass: 'org', module: null },
  directory_entries: { owner: 'organisation', shareable: false, dataClass: 'org', module: 'contacts' },
  login_attempts: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  notification_events: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  notification_deliveries: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  notification_reminders: { owner: 'user', shareable: false, dataClass: 'installation', module: 'calendar' },
  // Download tickets (0.25.0); each ticket's kind names the module that gates it (services/file-tickets.ts).
  file_tickets: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  // Export my data (export-jobs.ts); the personal backup files of releases before 0.42.
  data_export_jobs: { owner: 'user', shareable: false, dataClass: 'installation', module: null },
  legacy_personal_backups: { owner: 'installation', shareable: false, dataClass: 'installation', module: null },
  // Contacts; the vCard model since upgrade step 22 (0.26.0, F12).
  contacts: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts' },
  contact_values: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts' },
  contact_properties: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts' },
  contact_photos: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'contacts' },
  contact_uid_aliases: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts' },
  contact_duplicate_dismissals: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts' },
  contact_merges: { owner: 'user', shareable: false, dataClass: 'local', module: 'contacts' },
  contact_imports: { owner: 'user', shareable: false, dataClass: 'installation', module: 'contacts' },
  // Each item's module column names the module that gates it.
  bin_items: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: null },
  // Calendar and ToDo.
  calendar_accounts: { owner: 'user', shareable: false, dataClass: CALENDAR_SETUP, module: 'calendar' },
  calendar_calendars: { owner: 'user', shareable: true, dataClass: CALENDAR_SETUP_ROWS, module: 'calendar' },
  calendar_settings: { owner: 'user', shareable: false, dataClass: CALENDAR_SETUP, module: 'calendar' },
  calendar_events: { owner: 'user', shareable: true, dataClass: CALENDAR_CONTENT_ROWS, module: 'calendar' },
  calendar_event_subtasks: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'calendar' },
  calendar_event_attendees: { owner: 'user', shareable: true, dataClass: CALENDAR_CONTENT_ROWS, module: 'calendar' },
  calendar_event_external_refs: { owner: 'user', shareable: false, dataClass: 'mirror', module: 'calendar' },
  calendar_remote_objects: { owner: 'user', shareable: false, dataClass: 'mirror', module: 'calendar' },
  task_order: { owner: 'user', shareable: false, dataClass: 'local', module: 'calendar' },
  calendar_event_moves: { owner: 'user', shareable: false, dataClass: 'installation', module: 'calendar' },
  calendar_series: { owner: 'user', shareable: true, dataClass: BOOK_ROW_CLASSES, module: 'calendar' },
  calendar_views: { owner: 'user', shareable: false, dataClass: 'config', module: 'calendar' },
  calendar_reminders: { owner: 'user', shareable: false, dataClass: 'config', module: 'calendar' },
  calendar_overlay_restores: { owner: 'user', shareable: false, dataClass: 'local', module: 'calendar' },
  // Mail.
  mail_accounts: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail' },
  mail_account_settings: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  mail_templates: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  mail_folders: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  mail_folder_remote_boxes: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail' },
  mail_sender_rules: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  mail_folder_rule_overrides: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  emails: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', instanceBackup: 'kept-mail' },
  email_attachments: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', instanceBackup: 'kept-mail' },
  mail_email_scores: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', instanceBackup: 'kept-mail' },
  mail_folder_reconciliations: { owner: 'user', shareable: false, dataClass: 'local', module: 'mail' },
  mail_folder_recovery_items: { owner: 'user', shareable: false, dataClass: MAIL_CONTENT, module: 'mail', instanceBackup: 'kept-mail' },
  mail_scheduled_sends: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail' },
  mail_server_messages: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail' },
  mail_sync_state: { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail' },
  smime_certificates: { owner: 'user', shareable: false, dataClass: 'config', module: 'mail' },
  smime_peer_certificates: { owner: 'organisation', shareable: false, dataClass: 'org', module: 'mail' },
  // The mail engine.
  ...Object.fromEntries(['mail_remote_mailboxes', 'mail_remote_occurrences', 'mail_gmail_messages', 'mail_writebacks', 'mail_operation_attempts', 'mail_command_receipts', 'mail_engine_quarantine'].map(name =>
    [name, { owner: 'user', shareable: false, dataClass: MAIL_EVIDENCE, module: 'mail' }])),
  ...Object.fromEntries(['mail_engine_cursors', 'mail_engine_accounts', 'mail_engine_jobs'].map(name =>
    [name, { owner: 'user', shareable: false, dataClass: 'installation', module: 'mail' }])),
  mail_engine_migration_progress: { owner: 'installation', shareable: false, dataClass: 'installation', module: 'mail' },
  // Recordings and Music.
  recordings: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings' },
  recording_tags: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings' },
  recording_tag_links: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings' },
  recording_transcription_jobs: { owner: 'user', shareable: false, dataClass: 'local', module: 'recordings' },
  recording_uploads: { owner: 'user', shareable: false, dataClass: 'installation', module: 'recordings' },
  // Chat (its manifest).
  ...Object.fromEntries(Object.entries(CHAT_MANIFEST.tables).map(([name, { owner, shareable, dataClass }]) =>
    [name, { owner, shareable, dataClass, module: CHAT_MANIFEST.module.id }])),
  // Removed in 0.12.0 with the Games module.
  tetris_scores: { owner: 'user', shareable: false, dataClass: 'local', module: null },
};
// What the restore deletes or pauses (instance-restore.ts clearInstallationState);
// the devices' cascade takes their settings and chat devices with them.
const CLEARED = new Set(['sessions', 'two_factor_challenges', 'push_subscriptions', 'devices', 'device_settings', 'invites', 'login_attempts', 'sign_in_networks',
  'file_tickets', 'data_export_jobs', 'calendar_event_moves', 'mail_scheduled_sends', 'mail_server_messages', 'mail_engine_cursors',
  'chat_devices', 'chat_key_packages', 'chat_group_devices', 'ai_clients', 'ai_connections']);
const PAUSED = new Set(['mail_accounts', 'mail_engine_accounts', 'mail_engine_jobs', 'mail_writebacks']);
const TABLE_DECLARATIONS: Readonly<Record<string, TableDeclaration>> = Object.freeze(Object.fromEntries(Object.entries(DECLARED).map(([table, declaration]) =>
  [table, Object.freeze({ ...declaration, restore: declaration.instanceBackup === 'kept-mail' ? 'left out and downloaded again' as const
    : CLEARED.has(table) ? 'cleared' as const : PAUSED.has(table) ? 'restored and paused' as const : 'restored' as const })])));

function assertTableDeclarations(fields: ReadonlyMap<string, InventoryField>) {
  // A table whose every field a step removed needs none.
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
  const fields = new Map<string, InventoryField>();
  function add(table: string, list: string, removedIn = Infinity) {
    const [names, since = '1'] = list.split(' | ');
    for (const entry of names.split(' ')) {
      const [column, step = since] = entry.split('@');
      const key = `${table}.${column}`;
      const introducedIn = Number(step);
      if (!Number.isSafeInteger(introducedIn) || introducedIn < 1 || !(removedIn > introducedIn) || fields.has(key)) throw new Error(`Invalid or duplicate column: ${key}`);
      fields.set(key, { introducedIn, removedIn });
    }
  }
  for (const [table, list] of Object.entries(COLUMNS)) add(table, list);
  for (const [table, [list, removedIn]] of Object.entries(REMOVED)) add(table, list, removedIn);
  for (const [table, { columns, added, introducedIn }] of Object.entries(CHAT_MANIFEST.tables)) {
    const since = introducedIn ?? CHAT_MANIFEST.introducedIn;
    add(table, columns.split(' ').map(column => added?.[column] ? `${column}@${added[column]}` : `${column}@${since}`).join(' '));
  }
  assertTableDeclarations(fields);
  return fields;
}

// includeNotifications is accepted for the frozen 0.16.0 baseline, which still
// passes it; the notification tables are now ordinary step-15 fields, so the
// throughMigration bound already covers them and the option has no effect.
function assertInventoryCoverage(rows: readonly ColumnRow[], { requireAll = true, throughMigration = Infinity }: { includeNotifications?: boolean; requireAll?: boolean; throughMigration?: number } = {}) {
  const fields = declaredFields();
  const removed = (field: InventoryField) => Number.isFinite(field.removedIn) && field.removedIn <= throughMigration;
  const actual = new Set();
  const failures = [];
  for (const row of rows) {
    const key = `${row.table_name}.${row.column_name}`;
    actual.add(key);
    if (!fields.has(key)) failures.push(`Unclassified field ${key}`);
    else if (removed(fields.get(key)!)) failures.push(`Removed field still present ${key}`);
  }
  if (requireAll) for (const [key, field] of fields) {
    if (field.introducedIn > throughMigration || removed(field)) continue;
    // A field a later step removes may already be gone when an earlier step
    // is verified again after an interrupted upgrade (step 23 drops the
    // fixed contact fields that steps 12 to 22 still list).
    if (Number.isFinite(field.removedIn) && !actual.has(key)) continue;
    if (!actual.has(key)) failures.push(`Missing declared field ${key}`);
  }
  if (failures.length) throw new Error(`Database recovery inventory failed:\n${failures.join('\n')}`);
}

async function verifyDatabaseInventory(connection: SqlExecutor, options?: Parameters<typeof assertInventoryCoverage>[1]) {
  const [rows] = await connection.execute<(RowDataPacket & ColumnRow)[]>(`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`);
  assertInventoryCoverage(rows, options);
}

export { TABLE_DECLARATIONS, declaredFields, assertInventoryCoverage, verifyDatabaseInventory };
export type { DataClass, TableDeclaration };
