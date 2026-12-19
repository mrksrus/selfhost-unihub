-- UniHub MariaDB schema after all startup upgrades. GENERATED, do not edit.
-- Regenerate with: scripts/local-db.sh schema-dump (api/scripts/dump-schema.cts).
-- Schema changes are numbered migrations in api/src/services/database.ts; the app
-- creates and upgrades its own schema on startup. This file is a reviewable
-- reference, and a database test fails when it differs from a freshly migrated database.
-- Through migration 40.

CREATE TABLE `activity_log` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `owner_id` char(36) DEFAULT NULL,
  `actor_id` char(36) DEFAULT NULL,
  `source` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `device_id` char(36) DEFAULT NULL,
  `module` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `action` varchar(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `item_type` varchar(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `item_id` varchar(64) DEFAULT NULL,
  `item_count` int(11) NOT NULL DEFAULT 1,
  `item_ids` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`item_ids`)),
  `from_ref` varchar(191) DEFAULT NULL,
  `to_ref` varchar(191) DEFAULT NULL,
  `resource_kind` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `resource_id` char(36) DEFAULT NULL,
  `request_id` varchar(64) DEFAULT NULL,
  `details` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`details`)),
  PRIMARY KEY (`id`),
  KEY `idx_activity_created` (`created_at`,`id`),
  KEY `idx_activity_actor` (`actor_id`,`created_at`),
  KEY `idx_activity_owner` (`owner_id`,`created_at`),
  KEY `idx_activity_resource` (`resource_kind`,`resource_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `address_books` (
  `id` char(36) NOT NULL,
  `name` varchar(100) NOT NULL,
  `description` varchar(500) DEFAULT NULL,
  `owner_kind` enum('org','user') NOT NULL DEFAULT 'org',
  `owner_id` char(36) DEFAULT NULL,
  `created_by` char(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_address_books_deleted` (`deleted_at`),
  KEY `fk_address_books_created_by` (`created_by`),
  CONSTRAINT `fk_address_books_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `audit_log` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `actor_id` char(36) DEFAULT NULL,
  `action` varchar(64) NOT NULL,
  `target_user_id` char(36) DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `request_id` varchar(64) DEFAULT NULL,
  `details` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`details`)),
  `device_id` char(36) DEFAULT NULL,
  `user_agent` varchar(512) DEFAULT NULL,
  `source` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_created` (`created_at`),
  KEY `idx_audit_target` (`target_user_id`,`created_at`),
  KEY `idx_audit_actor` (`actor_id`,`created_at`),
  KEY `idx_audit_action` (`action`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `backup_archive_keys` (
  `backup_uuid` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `export_job_id` char(36) DEFAULT NULL,
  `restore_job_id` char(36) DEFAULT NULL,
  `server_wrapped_key` longtext NOT NULL,
  `recovery_password_ciphertext` longtext DEFAULT NULL,
  `recovery_password_revealed_at` timestamp NULL DEFAULT NULL,
  `expires_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`backup_uuid`,`user_id`),
  KEY `user_id` (`user_id`),
  KEY `idx_backup_archive_keys_export` (`export_job_id`),
  KEY `idx_backup_archive_keys_restore` (`restore_job_id`),
  KEY `idx_backup_archive_keys_expiry` (`expires_at`),
  CONSTRAINT `backup_archive_keys_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `backup_restore_jobs` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `source_type` varchar(32) NOT NULL DEFAULT 'upload',
  `source_export_job_id` char(36) DEFAULT NULL,
  `status` varchar(32) NOT NULL DEFAULT 'uploaded',
  `operation` varchar(32) NOT NULL DEFAULT 'validate',
  `phase` varchar(32) NOT NULL DEFAULT 'uploaded',
  `progress` int(11) NOT NULL DEFAULT 0,
  `cancel_requested` tinyint(1) NOT NULL DEFAULT 0,
  `requested_sections` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`requested_sections`)),
  `conflict_mode` varchar(32) NOT NULL DEFAULT 'keep_existing',
  `calendar_mode` varchar(32) NOT NULL DEFAULT 'merge_same_name',
  `credentials_mode` varchar(32) NOT NULL DEFAULT 'keep_existing',
  `archive_path` text DEFAULT NULL,
  `archive_size` bigint(20) DEFAULT NULL,
  `archive_sha256` char(64) DEFAULT NULL,
  `backup_uuid` char(36) DEFAULT NULL,
  `is_encrypted` tinyint(1) NOT NULL DEFAULT 0,
  `validation_result` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`validation_result`)),
  `result_counts` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`result_counts`)),
  `error` text DEFAULT NULL,
  `attempt_count` int(11) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `started_at` timestamp NULL DEFAULT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  `expires_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_backup_restore_jobs_user_created` (`user_id`,`created_at` DESC),
  KEY `idx_backup_restore_jobs_status` (`status`),
  KEY `idx_backup_restore_jobs_backup_uuid` (`backup_uuid`),
  KEY `idx_backup_restore_jobs_user_backup` (`user_id`,`backup_uuid`),
  CONSTRAINT `backup_restore_jobs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `bin_items` (
  `id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `module` varchar(32) NOT NULL,
  `item_type` varchar(32) NOT NULL,
  `item_id` char(36) NOT NULL,
  `title` varchar(255) NOT NULL DEFAULT '',
  `reason` varchar(32) NOT NULL,
  `group_id` char(36) DEFAULT NULL,
  `payload` longtext NOT NULL,
  `payload_version` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `file_refs` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`file_refs`)),
  `deleted_at` timestamp NULL DEFAULT current_timestamp(),
  `purge_after` datetime DEFAULT NULL,
  `restored_at` datetime DEFAULT NULL,
  `address_book_id` char(36) DEFAULT NULL,
  `calendar_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_bin_items_purge` (`user_id`,`purge_after`),
  KEY `idx_bin_items_item` (`user_id`,`item_type`,`item_id`),
  KEY `idx_bin_items_group` (`group_id`),
  KEY `idx_bin_items_due` (`purge_after`),
  KEY `fk_bin_items_book` (`address_book_id`),
  KEY `idx_bin_items_calendar` (`calendar_id`),
  CONSTRAINT `bin_items_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_bin_items_book` FOREIGN KEY (`address_book_id`) REFERENCES `address_books` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_bin_items_owner` CHECK ((`user_id` is not null) + (`address_book_id` is not null) + (`user_id` is null and `calendar_id` is not null) = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_accounts` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `provider` varchar(32) NOT NULL COMMENT 'local',
  `account_email` varchar(255) DEFAULT NULL,
  `display_name` varchar(255) DEFAULT NULL,
  `username` varchar(255) DEFAULT NULL,
  `encrypted_password` text DEFAULT NULL,
  `discovery_url` text DEFAULT NULL,
  `base_url` text DEFAULT NULL,
  `encrypted_access_token` text DEFAULT NULL,
  `encrypted_refresh_token` text DEFAULT NULL,
  `token_expires_at` datetime DEFAULT NULL,
  `provider_config` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL COMMENT 'account configuration' CHECK (json_valid(`provider_config`)),
  `capabilities` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL COMMENT 'feature flags/capabilities for this account' CHECK (json_valid(`capabilities`)),
  `is_active` tinyint(1) DEFAULT 1,
  `sync_status` varchar(32) DEFAULT NULL,
  `sync_error` text DEFAULT NULL,
  `last_synced_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `mail_account_id` char(36) DEFAULT NULL,
  `next_sync_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_calendar_accounts_user` (`user_id`),
  KEY `idx_calendar_accounts_provider` (`provider`),
  KEY `idx_calendar_accounts_active` (`user_id`,`is_active`),
  KEY `idx_calendar_accounts_mail` (`user_id`,`mail_account_id`),
  CONSTRAINT `calendar_accounts_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_calendars` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) DEFAULT NULL,
  `account_id` char(36) DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `external_id` varchar(500) DEFAULT NULL,
  `color` varchar(20) DEFAULT '#2563eb',
  `is_visible` tinyint(1) DEFAULT 1,
  `auto_todo_enabled` tinyint(1) DEFAULT 1,
  `read_only` tinyint(1) DEFAULT 0,
  `is_primary` tinyint(1) DEFAULT 0,
  `sync_token` text DEFAULT NULL COMMENT 'provider incremental sync token',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `remote_ctag` varchar(255) DEFAULT NULL,
  `remote_expanded_on` date DEFAULT NULL,
  `uid` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL DEFAULT uuid(),
  `group_id` char(36) DEFAULT NULL,
  `deleted_at` datetime DEFAULT NULL,
  `archived_at` datetime DEFAULT NULL,
  `offer_to` char(36) DEFAULT NULL,
  `offer_by` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_calendar_external` (`account_id`,`external_id`),
  KEY `idx_calendar_calendars_user` (`user_id`),
  KEY `idx_calendar_calendars_account` (`account_id`),
  KEY `idx_calendar_calendars_user_uid` (`user_id`,`uid`),
  KEY `fk_calendar_calendars_group` (`group_id`),
  KEY `fk_calendar_calendars_offer_to` (`offer_to`),
  KEY `fk_calendar_calendars_offer_by` (`offer_by`),
  CONSTRAINT `calendar_calendars_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_calendars_ibfk_2` FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_calendars_group` FOREIGN KEY (`group_id`) REFERENCES `org_groups` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_calendars_offer_by` FOREIGN KEY (`offer_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_calendars_offer_to` FOREIGN KEY (`offer_to`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_calendar_calendars_owner` CHECK (`user_id` is null = (`account_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_event_attendees` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) DEFAULT NULL,
  `event_id` char(36) NOT NULL,
  `email` varchar(255) NOT NULL,
  `display_name` varchar(255) DEFAULT NULL,
  `response_status` varchar(32) DEFAULT 'needsAction' COMMENT 'needsAction, accepted, tentative, declined',
  `is_organizer` tinyint(1) DEFAULT 0,
  `optional_attendee` tinyint(1) DEFAULT 0,
  `comment` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_attendee_email` (`event_id`,`email`),
  KEY `idx_event_attendees_user` (`user_id`),
  KEY `idx_event_attendees_event` (`event_id`),
  CONSTRAINT `calendar_event_attendees_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_attendees_ibfk_2` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_event_external_refs` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `event_id` char(36) NOT NULL,
  `calendar_id` char(36) NOT NULL,
  `account_id` char(36) NOT NULL,
  `provider` varchar(32) NOT NULL,
  `external_event_id` varchar(500) NOT NULL,
  `external_etag` varchar(255) DEFAULT NULL,
  `external_updated_at` datetime DEFAULT NULL,
  `last_synced_at` timestamp NULL DEFAULT current_timestamp(),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `remote_object_id` char(36) DEFAULT NULL,
  `recurrence_id` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_provider_event` (`account_id`,`external_event_id`),
  KEY `calendar_id` (`calendar_id`),
  KEY `idx_event_refs_user` (`user_id`),
  KEY `idx_event_refs_event` (`event_id`),
  KEY `idx_event_refs_remote_object` (`remote_object_id`),
  CONSTRAINT `calendar_event_external_refs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_external_refs_ibfk_2` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_external_refs_ibfk_3` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_external_refs_ibfk_4` FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_event_moves` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `event_id` char(36) DEFAULT NULL,
  `source_calendar_id` char(36) DEFAULT NULL,
  `source_object_id` char(36) DEFAULT NULL,
  `source_etag` varchar(255) DEFAULT NULL,
  `target_calendar_id` char(36) DEFAULT NULL,
  `target_uid` varchar(255) NOT NULL,
  `target_href` text DEFAULT NULL,
  `target_etag` varchar(255) DEFAULT NULL,
  `target_ics` mediumtext DEFAULT NULL,
  `state` enum('creating','removing') NOT NULL,
  `attempts` int(11) NOT NULL DEFAULT 0,
  `last_error` varchar(255) DEFAULT NULL,
  `next_attempt_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `bin_item_id` char(36) DEFAULT NULL,
  `counted_before_send` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_move` (`event_id`),
  KEY `idx_event_moves_due` (`state`,`next_attempt_at`),
  KEY `idx_event_moves_user` (`user_id`),
  KEY `source_calendar_id` (`source_calendar_id`),
  KEY `source_object_id` (`source_object_id`),
  KEY `target_calendar_id` (`target_calendar_id`),
  KEY `idx_event_moves_bin_item` (`bin_item_id`),
  CONSTRAINT `calendar_event_moves_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_moves_ibfk_2` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE SET NULL,
  CONSTRAINT `calendar_event_moves_ibfk_3` FOREIGN KEY (`source_calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_moves_ibfk_4` FOREIGN KEY (`source_object_id`) REFERENCES `calendar_remote_objects` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_moves_ibfk_5` FOREIGN KEY (`target_calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_event_moves_bin_item` FOREIGN KEY (`bin_item_id`) REFERENCES `bin_items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_event_subtasks` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `event_id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `title` varchar(255) NOT NULL,
  `is_done` tinyint(1) DEFAULT 0,
  `position` int(11) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `created_by` char(36) DEFAULT NULL,
  `assignee_id` char(36) DEFAULT NULL,
  `assigned_by` char(36) DEFAULT NULL,
  `in_progress` tinyint(1) NOT NULL DEFAULT 0,
  `due_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_subtasks_event` (`event_id`),
  KEY `idx_subtasks_user` (`user_id`),
  KEY `idx_subtasks_order` (`event_id`,`position`),
  KEY `fk_calendar_event_subtasks_created_by` (`created_by`),
  KEY `idx_calendar_event_subtasks_assignee` (`assignee_id`),
  KEY `fk_calendar_event_subtasks_assigned_by` (`assigned_by`),
  CONSTRAINT `calendar_event_subtasks_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_event_subtasks_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_event_subtasks_assigned_by` FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_event_subtasks_assignee` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_event_subtasks_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_events` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) DEFAULT NULL,
  `calendar_id` char(36) DEFAULT NULL,
  `title` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `start_time` datetime NOT NULL,
  `end_time` datetime NOT NULL,
  `all_day` tinyint(1) DEFAULT 0,
  `location` varchar(500) DEFAULT NULL,
  `color` varchar(20) DEFAULT '#2563eb',
  `recurrence` varchar(100) DEFAULT NULL,
  `reminder_minutes` int(11) DEFAULT NULL,
  `reminders` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL COMMENT 'Array of reminder minutes before event: [0, 15, 60] for default + 15min + 1hr before' CHECK (json_valid(`reminders`)),
  `todo_status` varchar(20) DEFAULT NULL COMMENT 'done, changed, time_moved, cancelled',
  `is_todo_only` tinyint(1) DEFAULT 0 COMMENT 'True for standalone todos without calendar dates',
  `done_at` datetime DEFAULT NULL COMMENT 'Timestamp when task was marked as done',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `source_email_id` char(36) DEFAULT NULL,
  `source_email_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`source_email_json`)),
  `order_key` varchar(64) DEFAULT NULL,
  `uid` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL DEFAULT uuid(),
  `series_id` char(36) DEFAULT NULL,
  `recurrence_id` varchar(64) DEFAULT NULL,
  `assignee_id` char(36) DEFAULT NULL,
  `assigned_by` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_calendar_events_series` (`series_id`,`recurrence_id`),
  KEY `idx_events_user` (`user_id`),
  KEY `idx_events_start` (`start_time`),
  KEY `idx_events_user_time` (`user_id`,`start_time`,`end_time`),
  KEY `idx_events_calendar` (`calendar_id`),
  KEY `idx_events_notification_scan` (`updated_at`,`start_time`),
  KEY `idx_events_source_email` (`user_id`,`source_email_id`),
  KEY `idx_events_user_uid` (`user_id`,`uid`),
  KEY `idx_calendar_events_assignee` (`assignee_id`),
  KEY `fk_calendar_events_assigned_by` (`assigned_by`),
  CONSTRAINT `calendar_events_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_events_assigned_by` FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_events_assignee` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_events_calendar_id` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_calendar_events_series` FOREIGN KEY (`series_id`) REFERENCES `calendar_series` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_overlay_restores` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `calendar_id` char(36) NOT NULL,
  `account_identity` varchar(500) NOT NULL DEFAULT '',
  `uid` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin DEFAULT NULL,
  `recurrence_id` varchar(64) NOT NULL DEFAULT '',
  `match_kind` enum('uid','shape','row') NOT NULL,
  `shape_title` varchar(255) DEFAULT NULL,
  `shape_start` datetime DEFAULT NULL,
  `payload` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`payload`)),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `expires_at` datetime DEFAULT NULL,
  `failed_at` datetime DEFAULT NULL,
  `failure` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_overlay_restores_item` (`calendar_id`,`uid`,`recurrence_id`),
  KEY `idx_overlay_restores_user` (`user_id`),
  KEY `idx_overlay_restores_expires` (`expires_at`),
  CONSTRAINT `calendar_overlay_restores_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_overlay_restores_ibfk_2` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_reminders` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `event_id` char(36) DEFAULT NULL,
  `series_id` char(36) DEFAULT NULL,
  `reminders` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`reminders`)),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_calendar_reminders_event` (`user_id`,`event_id`),
  UNIQUE KEY `uq_calendar_reminders_series` (`user_id`,`series_id`),
  KEY `fk_calendar_reminders_event` (`event_id`),
  KEY `fk_calendar_reminders_series` (`series_id`),
  CONSTRAINT `fk_calendar_reminders_event` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_reminders_series` FOREIGN KEY (`series_id`) REFERENCES `calendar_series` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_reminders_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_calendar_reminders_target` CHECK (`event_id` is null <> (`series_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_remote_objects` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `account_id` char(36) NOT NULL,
  `calendar_id` char(36) NOT NULL,
  `href` text NOT NULL,
  `href_hash` char(64) NOT NULL,
  `etag` varchar(255) DEFAULT NULL,
  `uid` varchar(500) DEFAULT NULL,
  `ics` mediumtext NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_calendar_remote_object` (`calendar_id`,`href_hash`),
  KEY `user_id` (`user_id`),
  KEY `idx_calendar_remote_objects_account` (`account_id`),
  CONSTRAINT `calendar_remote_objects_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_remote_objects_ibfk_2` FOREIGN KEY (`account_id`) REFERENCES `calendar_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_remote_objects_ibfk_3` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_series` (
  `id` char(36) NOT NULL,
  `calendar_id` char(36) NOT NULL,
  `uid` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL,
  `ics` mediumtext NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_calendar_series_calendar` (`calendar_id`),
  CONSTRAINT `fk_calendar_series_calendar` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_settings` (
  `calendar_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`calendar_id`,`setting_key`),
  KEY `idx_calendar_settings_user` (`user_id`),
  CONSTRAINT `calendar_settings_ibfk_1` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE,
  CONSTRAINT `calendar_settings_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `calendar_views` (
  `calendar_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `is_visible` tinyint(1) NOT NULL DEFAULT 1,
  `color` varchar(20) DEFAULT NULL,
  `notify_changes` tinyint(1) NOT NULL DEFAULT 0,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`calendar_id`,`user_id`),
  KEY `idx_calendar_views_user` (`user_id`),
  CONSTRAINT `fk_calendar_views_calendar` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_calendar_views_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_accounts` (
  `user_id` char(36) NOT NULL,
  `history_public` varchar(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `key_backup` text CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `backup_salt` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `backup_rounds` int(10) unsigned NOT NULL,
  `backup_format` smallint(5) unsigned NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `history_old_public` varchar(128) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `history_old_sealed` text CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `upgraded_at` datetime DEFAULT NULL,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_chat_accounts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_archive` (
  `user_id` char(36) NOT NULL,
  `message_id` char(36) NOT NULL,
  `sealed` mediumtext CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `format` tinyint(3) unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`user_id`,`message_id`),
  KEY `idx_chat_archive_message` (`message_id`),
  KEY `idx_chat_archive_format` (`user_id`,`format`),
  CONSTRAINT `fk_chat_archive_message` FOREIGN KEY (`message_id`) REFERENCES `chat_messages` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_archive_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_attachments` (
  `id` char(36) NOT NULL,
  `conversation_id` char(36) NOT NULL,
  `message_id` char(36) DEFAULT NULL,
  `uploader_user_id` char(36) DEFAULT NULL,
  `size_bytes` bigint(20) unsigned NOT NULL,
  `storage_path` varchar(255) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_chat_attachments_conversation` (`conversation_id`),
  KEY `idx_chat_attachments_message` (`message_id`,`created_at`),
  KEY `idx_chat_attachments_uploader` (`uploader_user_id`),
  CONSTRAINT `fk_chat_attachments_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_attachments_message` FOREIGN KEY (`message_id`) REFERENCES `chat_messages` (`id`),
  CONSTRAINT `fk_chat_attachments_uploader` FOREIGN KEY (`uploader_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_call_members` (
  `call_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `chat_device_id` char(36) DEFAULT NULL,
  `state` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sender` tinyint(3) unsigned DEFAULT NULL,
  `joined_at` datetime DEFAULT NULL,
  `left_at` datetime DEFAULT NULL,
  `alive_at` datetime DEFAULT NULL,
  PRIMARY KEY (`call_id`,`user_id`),
  KEY `idx_chat_call_members_user` (`user_id`,`state`),
  KEY `fk_chat_call_members_device` (`chat_device_id`),
  CONSTRAINT `fk_chat_call_members_call` FOREIGN KEY (`call_id`) REFERENCES `chat_calls` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_call_members_device` FOREIGN KEY (`chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_call_members_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_call_signals` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `call_id` char(36) NOT NULL,
  `from_chat_device_id` char(36) DEFAULT NULL,
  `payload` text NOT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_chat_call_signals_call` (`call_id`,`id`),
  KEY `fk_chat_call_signals_device` (`from_chat_device_id`),
  CONSTRAINT `fk_chat_call_signals_call` FOREIGN KEY (`call_id`) REFERENCES `chat_calls` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_call_signals_device` FOREIGN KEY (`from_chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_calls` (
  `id` char(36) NOT NULL,
  `conversation_id` char(36) NOT NULL,
  `caller_user_id` char(36) DEFAULT NULL,
  `callee_user_id` char(36) DEFAULT NULL,
  `caller_chat_device_id` char(36) DEFAULT NULL,
  `answered_chat_device_id` char(36) DEFAULT NULL,
  `state` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outcome` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `answered_at` datetime DEFAULT NULL,
  `ended_at` datetime DEFAULT NULL,
  `alive_at` datetime NOT NULL,
  `message_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_calls_message` (`message_id`),
  KEY `idx_chat_calls_caller` (`caller_user_id`,`state`),
  KEY `idx_chat_calls_callee` (`callee_user_id`,`state`),
  KEY `idx_chat_calls_state` (`state`,`created_at`),
  KEY `fk_chat_calls_conversation` (`conversation_id`),
  KEY `fk_chat_calls_caller_device` (`caller_chat_device_id`),
  KEY `fk_chat_calls_answered_device` (`answered_chat_device_id`),
  CONSTRAINT `fk_chat_calls_answered_device` FOREIGN KEY (`answered_chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_calls_callee` FOREIGN KEY (`callee_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_calls_caller` FOREIGN KEY (`caller_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_calls_caller_device` FOREIGN KEY (`caller_chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_calls_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_calls_message` FOREIGN KEY (`message_id`) REFERENCES `chat_messages` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_conversations` (
  `id` char(36) NOT NULL,
  `kind` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `direct_key` varchar(73) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `current_group_id` char(36) DEFAULT NULL,
  `last_seq` bigint(20) unsigned NOT NULL DEFAULT 0,
  `created_by` char(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `name` varchar(80) DEFAULT NULL,
  `retention_days` smallint(5) unsigned DEFAULT NULL,
  `retention_from` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_conversations_direct` (`direct_key`),
  KEY `fk_chat_conversations_created_by` (`created_by`),
  CONSTRAINT `fk_chat_conversations_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_devices` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `device_id` char(36) DEFAULT NULL,
  `preview_p256dh` varchar(128) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `preview_auth` varchar(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `approved_at` datetime DEFAULT NULL,
  `pair_public` varchar(2048) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `pair_sealed` varchar(2048) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `pair_requested_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_devices_device` (`device_id`),
  KEY `idx_chat_devices_user` (`user_id`),
  CONSTRAINT `fk_chat_devices_device` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_devices_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_group_devices` (
  `group_id` char(36) NOT NULL,
  `chat_device_id` char(36) NOT NULL,
  `joined_at` datetime DEFAULT NULL,
  PRIMARY KEY (`group_id`,`chat_device_id`),
  KEY `idx_chat_group_devices_device` (`chat_device_id`),
  CONSTRAINT `fk_chat_group_devices_device` FOREIGN KEY (`chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_group_devices_group` FOREIGN KEY (`group_id`) REFERENCES `chat_groups` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_groups` (
  `id` char(36) NOT NULL,
  `conversation_id` char(36) NOT NULL,
  `welcome` mediumtext CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `suite` tinyint(3) unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_chat_groups_conversation` (`conversation_id`),
  CONSTRAINT `fk_chat_groups_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_key_packages` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `chat_device_id` char(36) NOT NULL,
  `key_package` text CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `last_resort` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `suite` tinyint(3) unsigned NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_chat_key_packages_device` (`chat_device_id`,`last_resort`,`id`),
  CONSTRAINT `fk_chat_key_packages_device` FOREIGN KEY (`chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_members` (
  `conversation_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `read_seq` bigint(20) unsigned NOT NULL DEFAULT 0,
  `delivered_seq` bigint(20) unsigned NOT NULL DEFAULT 0,
  `joined_seq` bigint(20) unsigned NOT NULL DEFAULT 0,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `notify` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'all',
  PRIMARY KEY (`conversation_id`,`user_id`),
  KEY `idx_chat_members_user` (`user_id`),
  CONSTRAINT `fk_chat_members_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_members_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `chat_messages` (
  `id` char(36) NOT NULL,
  `conversation_id` char(36) NOT NULL,
  `seq` bigint(20) unsigned NOT NULL,
  `group_id` char(36) DEFAULT NULL,
  `sender_user_id` char(36) DEFAULT NULL,
  `sender_chat_device_id` char(36) DEFAULT NULL,
  `kind` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'message',
  `replaces` char(36) DEFAULT NULL,
  `format` smallint(5) unsigned NOT NULL DEFAULT 1,
  `ciphertext` mediumtext CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_chat_messages_seq` (`conversation_id`,`seq`),
  KEY `idx_chat_messages_replaces` (`replaces`),
  KEY `fk_chat_messages_group` (`group_id`),
  KEY `fk_chat_messages_sender` (`sender_user_id`),
  KEY `fk_chat_messages_sender_device` (`sender_chat_device_id`),
  CONSTRAINT `fk_chat_messages_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_messages_group` FOREIGN KEY (`group_id`) REFERENCES `chat_groups` (`id`),
  CONSTRAINT `fk_chat_messages_sender` FOREIGN KEY (`sender_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_chat_messages_sender_device` FOREIGN KEY (`sender_chat_device_id`) REFERENCES `chat_devices` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_duplicate_dismissals` (
  `contact_a` char(36) NOT NULL,
  `contact_b` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`contact_a`,`contact_b`),
  KEY `idx_contact_dismissals_user` (`user_id`),
  KEY `idx_contact_dismissals_b` (`contact_b`),
  CONSTRAINT `contact_duplicate_dismissals_ibfk_1` FOREIGN KEY (`contact_a`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_duplicate_dismissals_ibfk_2` FOREIGN KEY (`contact_b`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_duplicate_dismissals_ibfk_3` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_imports` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'staged',
  `format` varchar(16) DEFAULT NULL,
  `file_path` text DEFAULT NULL,
  `summary` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`summary`)),
  `result` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`result`)),
  `progress` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `expires_at` datetime NOT NULL,
  `committed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_contact_imports_user` (`user_id`),
  KEY `idx_contact_imports_expires` (`expires_at`),
  CONSTRAINT `contact_imports_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_merges` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `survivor_id` char(36) NOT NULL,
  `merged_ids` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`merged_ids`)),
  `survivor_before` longtext NOT NULL,
  `survivor_version_after` int(10) unsigned NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `purge_after` datetime NOT NULL,
  `undone_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_contact_merges_user` (`user_id`,`created_at`),
  KEY `idx_contact_merges_purge` (`purge_after`),
  CONSTRAINT `contact_merges_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_photos` (
  `contact_id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `sha256` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `width` smallint(5) unsigned NOT NULL,
  `height` smallint(5) unsigned NOT NULL,
  `bytes` int(10) unsigned NOT NULL,
  `thumb_sha256` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `source` varchar(16) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `address_book_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`contact_id`),
  KEY `idx_contact_photos_sha` (`user_id`,`sha256`),
  KEY `fk_contact_photos_book` (`address_book_id`),
  CONSTRAINT `contact_photos_ibfk_1` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_photos_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_contact_photos_book` FOREIGN KEY (`address_book_id`) REFERENCES `address_books` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_contact_photos_owner` CHECK (`user_id` is null <> (`address_book_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_properties` (
  `id` char(36) NOT NULL,
  `contact_id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `position` smallint(5) unsigned NOT NULL DEFAULT 0,
  `vcard_group` varchar(64) DEFAULT NULL,
  `name` varchar(64) NOT NULL,
  `params` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`params`)),
  `value` mediumtext NOT NULL,
  `source_version` varchar(8) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `address_book_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_contact_properties_contact` (`contact_id`,`position`),
  KEY `user_id` (`user_id`),
  KEY `fk_contact_properties_book` (`address_book_id`),
  CONSTRAINT `contact_properties_ibfk_1` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_properties_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_contact_properties_book` FOREIGN KEY (`address_book_id`) REFERENCES `address_books` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_contact_properties_owner` CHECK (`user_id` is null <> (`address_book_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_uid_aliases` (
  `user_id` char(36) NOT NULL,
  `uid_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `uid` varchar(255) NOT NULL,
  `contact_id` char(36) NOT NULL,
  `merge_id` char(36) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`user_id`,`uid_hash`),
  KEY `idx_contact_uid_aliases_contact` (`contact_id`),
  CONSTRAINT `contact_uid_aliases_ibfk_1` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_uid_aliases_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contact_values` (
  `id` char(36) NOT NULL,
  `contact_id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `kind` enum('email','phone','address','url','impp','related','nickname','category') NOT NULL,
  `position` smallint(5) unsigned NOT NULL DEFAULT 0,
  `is_preferred` tinyint(1) NOT NULL DEFAULT 0,
  `label` varchar(32) NOT NULL DEFAULT '',
  `custom_label` varchar(100) DEFAULT NULL,
  `value` varchar(2048) NOT NULL,
  `value_key` varchar(255) NOT NULL DEFAULT '',
  `po_box` varchar(255) DEFAULT NULL,
  `extended` varchar(255) DEFAULT NULL,
  `street` text DEFAULT NULL,
  `locality` varchar(255) DEFAULT NULL,
  `region` varchar(255) DEFAULT NULL,
  `postal_code` varchar(255) DEFAULT NULL,
  `country` varchar(255) DEFAULT NULL,
  `params` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`params`)),
  `vcard_group` varchar(64) DEFAULT NULL,
  `legacy_slot` tinyint(3) unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `address_book_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_contact_values_legacy_slot` (`contact_id`,`kind`,`legacy_slot`),
  KEY `idx_contact_values_contact` (`contact_id`,`kind`,`position`),
  KEY `idx_contact_values_key` (`user_id`,`kind`,`value_key`),
  KEY `fk_contact_values_book` (`address_book_id`),
  CONSTRAINT `contact_values_ibfk_1` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `contact_values_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_contact_values_book` FOREIGN KEY (`address_book_id`) REFERENCES `address_books` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_contact_values_owner` CHECK (`user_id` is null <> (`address_book_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `contacts` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) DEFAULT NULL,
  `first_name` varchar(255) NOT NULL DEFAULT '',
  `last_name` varchar(255) DEFAULT NULL,
  `company` varchar(255) DEFAULT NULL,
  `job_title` varchar(255) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `is_favorite` tinyint(1) DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `uid` varchar(255) NOT NULL,
  `uid_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `version` int(10) unsigned NOT NULL DEFAULT 1,
  `display_name` varchar(255) DEFAULT NULL,
  `middle_name` varchar(255) DEFAULT NULL,
  `name_prefix` varchar(255) DEFAULT NULL,
  `name_suffix` varchar(255) DEFAULT NULL,
  `department` varchar(255) DEFAULT NULL,
  `birthday` varchar(32) DEFAULT NULL,
  `anniversary` varchar(32) DEFAULT NULL,
  `name_key` varchar(255) NOT NULL DEFAULT '',
  `address_book_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_contacts_uid` (`user_id`,`uid_hash`),
  UNIQUE KEY `uq_contacts_book_uid` (`address_book_id`,`uid_hash`),
  KEY `idx_contacts_user` (`user_id`),
  KEY `idx_contacts_name` (`first_name`,`last_name`),
  KEY `idx_contacts_favorite` (`user_id`,`is_favorite`),
  KEY `idx_contacts_user_fav_name` (`user_id`,`is_favorite`,`first_name`,`last_name`),
  KEY `idx_contacts_name_key` (`user_id`,`name_key`),
  CONSTRAINT `contacts_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_contacts_book` FOREIGN KEY (`address_book_id`) REFERENCES `address_books` (`id`) ON DELETE CASCADE,
  CONSTRAINT `chk_contacts_owner` CHECK (`user_id` is null <> (`address_book_id` is null))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `data_export_jobs` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `scope` varchar(32) NOT NULL DEFAULT 'full',
  `status` varchar(32) NOT NULL DEFAULT 'queued',
  `phase` varchar(32) NOT NULL DEFAULT 'queued',
  `progress` int(11) NOT NULL DEFAULT 0,
  `cancel_requested` tinyint(1) NOT NULL DEFAULT 0,
  `requested_sections` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`requested_sections`)),
  `file_path` text DEFAULT NULL,
  `file_size` bigint(20) DEFAULT NULL,
  `file_sha256` char(64) DEFAULT NULL,
  `content_type` varchar(128) DEFAULT NULL,
  `encryption_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `backup_uuid` char(36) DEFAULT NULL,
  `error` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `started_at` timestamp NULL DEFAULT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  `downloaded_at` timestamp NULL DEFAULT NULL,
  `mail_account_id` char(36) DEFAULT NULL,
  `keep_until` datetime DEFAULT NULL,
  `include_download_mail` tinyint(1) NOT NULL DEFAULT 1,
  `contents` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`contents`)),
  PRIMARY KEY (`id`),
  KEY `idx_data_export_jobs_user_created` (`user_id`,`created_at` DESC),
  KEY `idx_data_export_jobs_status` (`status`),
  KEY `idx_data_export_jobs_user_backup` (`user_id`,`backup_uuid`),
  KEY `idx_data_export_jobs_keep_until` (`keep_until`),
  CONSTRAINT `data_export_jobs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `device_settings` (
  `device_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`device_id`,`setting_key`),
  KEY `idx_device_settings_user` (`user_id`),
  CONSTRAINT `device_settings_ibfk_1` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE,
  CONSTRAINT `device_settings_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `devices` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `key_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `kind` varchar(16) NOT NULL,
  `app_version` varchar(32) DEFAULT NULL,
  `bridge_level` smallint(5) unsigned DEFAULT NULL,
  `user_agent` varchar(512) DEFAULT NULL,
  `capabilities` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`capabilities`)),
  `lock_applied` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`lock_applied`)),
  `lock_reported_at` datetime DEFAULT NULL,
  `open_until` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `last_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_device_key` (`user_id`,`key_hash`),
  KEY `idx_devices_last_seen` (`last_seen_at`),
  CONSTRAINT `devices_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `directory_entries` (
  `user_id` char(36) NOT NULL,
  `phone` varchar(64) DEFAULT NULL,
  `job_title` varchar(255) DEFAULT NULL,
  `department` varchar(255) DEFAULT NULL,
  `updated_by` char(36) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`user_id`),
  KEY `fk_directory_entries_updated_by` (`updated_by`),
  CONSTRAINT `fk_directory_entries_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_directory_entries_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `email_attachments` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `email_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `filename` varchar(255) NOT NULL,
  `content_type` varchar(100) DEFAULT NULL,
  `size_bytes` bigint(20) DEFAULT NULL,
  `storage_path` text DEFAULT NULL,
  `content_id` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_attachments_email` (`email_id`),
  KEY `idx_attachments_user` (`user_id`),
  KEY `idx_attachments_content_id` (`content_id`),
  CONSTRAINT `email_attachments_ibfk_1` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE,
  CONSTRAINT `email_attachments_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `emails` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `message_id` varchar(500) DEFAULT NULL,
  `subject` text DEFAULT NULL,
  `from_address` varchar(255) NOT NULL,
  `from_name` varchar(255) DEFAULT NULL,
  `to_addresses` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`to_addresses`)),
  `cc_addresses` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`cc_addresses`)),
  `bcc_addresses` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`bcc_addresses`)),
  `body_text` longtext DEFAULT NULL,
  `body_html` longtext DEFAULT NULL,
  `folder` varchar(64) DEFAULT 'inbox',
  `source_folder` varchar(255) DEFAULT NULL,
  `imap_uid` bigint(20) DEFAULT NULL,
  `imap_uidvalidity` bigint(20) DEFAULT NULL,
  `raw_storage_path` text DEFAULT NULL,
  `raw_sha256` char(64) DEFAULT NULL,
  `is_read` tinyint(1) DEFAULT 0,
  `is_starred` tinyint(1) DEFAULT 0,
  `is_draft` tinyint(1) DEFAULT 0,
  `has_attachments` tinyint(1) DEFAULT 0,
  `received_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `filing_account_id` char(36) DEFAULT NULL,
  `is_legacy` tinyint(1) NOT NULL DEFAULT 0,
  `import_complete` tinyint(1) NOT NULL DEFAULT 0,
  `remote_folder` varchar(255) DEFAULT NULL,
  `remote_uid` bigint(20) DEFAULT NULL,
  `remote_uidvalidity` bigint(20) DEFAULT NULL,
  `remote_missing` tinyint(1) NOT NULL DEFAULT 0,
  `observation_revision` bigint(20) NOT NULL DEFAULT 0,
  `observed_modseq` varchar(32) DEFAULT NULL,
  `raw_format` varchar(24) NOT NULL DEFAULT 'legacy_normalized',
  `raw_bytes` bigint(20) DEFAULT NULL,
  `raw_verified` tinyint(1) NOT NULL DEFAULT 0,
  `content_state` varchar(24) NOT NULL DEFAULT 'legacy',
  `in_reply_to` varchar(998) DEFAULT NULL,
  `references_header` text DEFAULT NULL,
  `thread_key` char(64) DEFAULT NULL,
  `snoozed_until` datetime DEFAULT NULL,
  `snooze_returned_at` datetime DEFAULT NULL,
  `remote_gmail_msgid` varchar(32) DEFAULT NULL,
  `smime_signature` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `smime_encryption` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `smime_detail` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_emails_user` (`user_id`),
  KEY `idx_emails_account` (`mail_account_id`),
  KEY `idx_emails_folder` (`mail_account_id`,`folder`),
  KEY `idx_emails_imap_uid` (`mail_account_id`,`source_folder`,`imap_uid`),
  KEY `idx_emails_date` (`received_at` DESC),
  KEY `idx_emails_unread` (`user_id`,`is_read`,`received_at` DESC),
  KEY `idx_emails_user_date` (`user_id`,`received_at` DESC,`id`),
  KEY `idx_emails_user_account_date` (`user_id`,`mail_account_id`,`received_at` DESC,`id`),
  KEY `idx_emails_user_folder_date` (`user_id`,`folder`,`received_at` DESC,`id`),
  KEY `idx_emails_user_account_folder_date` (`user_id`,`mail_account_id`,`folder`,`received_at` DESC,`id`),
  KEY `idx_emails_user_starred_date` (`user_id`,`is_starred`,`received_at` DESC),
  KEY `idx_emails_user_read_folder_account` (`user_id`,`is_read`,`folder`,`mail_account_id`),
  KEY `fk_emails_filing_account` (`filing_account_id`),
  KEY `idx_emails_user_thread` (`user_id`,`thread_key`),
  KEY `idx_emails_user_message_id` (`user_id`,`message_id`),
  KEY `idx_emails_user_snoozed` (`user_id`,`snoozed_until`),
  KEY `idx_emails_remote_address` (`mail_account_id`,`remote_uidvalidity`,`remote_uid`),
  KEY `idx_emails_remote_gmail` (`mail_account_id`,`remote_gmail_msgid`),
  FULLTEXT KEY `ft_emails_search` (`subject`,`body_text`),
  CONSTRAINT `emails_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `emails_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_emails_filing_account` FOREIGN KEY (`filing_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `file_tickets` (
  `id` char(36) NOT NULL,
  `token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` char(36) NOT NULL,
  `session_id` char(36) NOT NULL,
  `kind` varchar(32) NOT NULL,
  `resource_id` varchar(64) NOT NULL,
  `expires_at` datetime NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `redeemed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_file_ticket_token` (`token_hash`),
  KEY `idx_file_tickets_session` (`session_id`),
  KEY `idx_file_tickets_expires` (`expires_at`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `file_tickets_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `file_tickets_ibfk_2` FOREIGN KEY (`session_id`) REFERENCES `sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `grants` (
  `id` char(36) NOT NULL,
  `resource_kind` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `resource_id` char(36) NOT NULL,
  `principal_kind` enum('user','group','everyone') NOT NULL,
  `principal_id` varchar(36) NOT NULL DEFAULT '',
  `permission` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `granted_by` char(36) DEFAULT NULL,
  `granted_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_grants_principal` (`resource_kind`,`resource_id`,`principal_kind`,`principal_id`),
  KEY `idx_grants_principal` (`principal_kind`,`principal_id`),
  KEY `fk_grants_granted_by` (`granted_by`),
  CONSTRAINT `fk_grants_granted_by` FOREIGN KEY (`granted_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `instance_backups` (
  `id` char(36) NOT NULL,
  `trigger_kind` enum('schedule','manual') NOT NULL,
  `actor_id` char(36) DEFAULT NULL,
  `status` enum('running','succeeded','failed') NOT NULL,
  `file_name` varchar(255) DEFAULT NULL,
  `size_bytes` bigint(20) unsigned DEFAULT NULL,
  `sha256` char(64) DEFAULT NULL,
  `key_fingerprint` varchar(64) DEFAULT NULL,
  `app_version` varchar(32) NOT NULL,
  `migration_id` int(10) unsigned NOT NULL,
  `error` text DEFAULT NULL,
  `started_at` datetime NOT NULL,
  `finished_at` datetime DEFAULT NULL,
  `removed_at` datetime DEFAULT NULL,
  `completion_seq` bigint(20) unsigned DEFAULT NULL,
  `legacy_chat_copies` int(10) unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_instance_backups_completion` (`completion_seq`),
  KEY `idx_instance_backups_started` (`started_at`),
  KEY `idx_instance_backups_status` (`status`,`started_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `invites` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_by` char(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_invites_user` (`user_id`),
  UNIQUE KEY `unique_invites_token` (`token_hash`),
  KEY `idx_invites_expires` (`expires_at`),
  KEY `fk_invites_created_by` (`created_by`),
  CONSTRAINT `fk_invites_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_invites_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `login_attempts` (
  `scope` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `identity_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `attempts` int(10) unsigned NOT NULL DEFAULT 0,
  `window_ends_at` datetime(3) NOT NULL,
  PRIMARY KEY (`scope`,`identity_hash`),
  KEY `idx_login_attempts_window` (`window_ends_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_account_settings` (
  `mail_account_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`mail_account_id`,`setting_key`),
  KEY `idx_mail_account_settings_user` (`user_id`),
  CONSTRAINT `mail_account_settings_ibfk_1` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_account_settings_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_accounts` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `email_address` varchar(255) NOT NULL,
  `display_name` varchar(255) DEFAULT NULL,
  `provider` varchar(50) NOT NULL,
  `username` varchar(255) DEFAULT NULL,
  `imap_host` varchar(255) DEFAULT NULL,
  `imap_port` int(11) DEFAULT 993,
  `smtp_host` varchar(255) DEFAULT NULL,
  `smtp_port` int(11) DEFAULT 587,
  `encrypted_password` text DEFAULT NULL,
  `sync_fetch_limit` varchar(16) NOT NULL DEFAULT 'all',
  `delete_emails_on_server` tinyint(1) DEFAULT 0,
  `server_delete_enabled_at` timestamp NULL DEFAULT NULL,
  `server_delete_grace_until` timestamp NULL DEFAULT NULL,
  `server_delete_last_run_at` timestamp NULL DEFAULT NULL,
  `allow_self_signed` tinyint(1) DEFAULT 0,
  `trusted_imap_fingerprint256` varchar(128) DEFAULT NULL,
  `trusted_smtp_fingerprint256` varchar(128) DEFAULT NULL,
  `is_active` tinyint(1) DEFAULT 1,
  `last_synced_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `sync_mode` varchar(16) NOT NULL DEFAULT 'download',
  `sync_status` varchar(16) NOT NULL DEFAULT 'idle',
  `disconnected_at` datetime DEFAULT NULL,
  `engine_version` int(11) NOT NULL DEFAULT 11,
  `sync_window_days` int(11) DEFAULT NULL,
  `trash_window_days` int(11) DEFAULT 30,
  `sync_policy_confirmed_at` datetime DEFAULT NULL,
  `signature_html` mediumtext DEFAULT NULL,
  `signature_text` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_user_email` (`user_id`,`email_address`),
  KEY `idx_mail_accounts_user` (`user_id`),
  KEY `idx_mail_accounts_email` (`email_address`),
  CONSTRAINT `mail_accounts_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_command_receipts` (
  `user_id` char(36) NOT NULL,
  `client_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` char(64) NOT NULL,
  `response_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`response_json`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`user_id`,`client_key`),
  CONSTRAINT `mail_command_receipts_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_email_scores` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `email_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `score_version` varchar(32) NOT NULL DEFAULT 'v1',
  `total_score` decimal(6,2) NOT NULL DEFAULT 0.00,
  `risk_level` varchar(32) DEFAULT NULL,
  `spf_result` varchar(64) DEFAULT NULL,
  `dkim_result` varchar(64) DEFAULT NULL,
  `dmarc_result` varchar(64) DEFAULT NULL,
  `language_risk_score` decimal(6,2) DEFAULT NULL,
  `sender_reputation_score` decimal(6,2) DEFAULT NULL,
  `source_risk_score` decimal(6,2) DEFAULT NULL,
  `classifier_confidence` decimal(6,2) DEFAULT NULL,
  `reasons` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`reasons`)),
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `scored_at` timestamp NULL DEFAULT current_timestamp(),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_mail_email_score` (`email_id`,`score_version`),
  KEY `idx_mail_email_scores_user` (`user_id`,`scored_at` DESC),
  KEY `idx_mail_email_scores_risk` (`risk_level`),
  KEY `idx_mail_email_scores_total` (`total_score` DESC),
  CONSTRAINT `mail_email_scores_ibfk_1` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_email_scores_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_engine_accounts` (
  `mail_account_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `generation` bigint(20) NOT NULL DEFAULT 0,
  `lease_owner` varchar(128) DEFAULT NULL,
  `lease_until` datetime DEFAULT NULL,
  `paused_reason` varchar(255) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`mail_account_id`),
  KEY `user_id` (`user_id`),
  KEY `idx_engine_account_lease` (`lease_until`),
  CONSTRAINT `mail_engine_accounts_ibfk_1` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_engine_accounts_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_engine_cursors` (
  `mailbox_id` char(36) NOT NULL,
  `stream` varchar(16) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `uidvalidity` bigint(20) unsigned NOT NULL,
  `window_start` bigint(20) unsigned NOT NULL DEFAULT 0,
  `window_end` bigint(20) unsigned NOT NULL DEFAULT 0,
  `covered_through` bigint(20) unsigned NOT NULL DEFAULT 0,
  `checkpoint` varchar(32) DEFAULT NULL,
  `sweep_generation` bigint(20) unsigned NOT NULL DEFAULT 0,
  `coverage_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`coverage_json`)),
  `last_covered_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`mailbox_id`,`stream`),
  KEY `user_id` (`user_id`),
  KEY `mail_account_id` (`mail_account_id`),
  CONSTRAINT `mail_engine_cursors_ibfk_1` FOREIGN KEY (`mailbox_id`) REFERENCES `mail_remote_mailboxes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_engine_cursors_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_engine_cursors_ibfk_3` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_engine_jobs` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `mailbox_id` char(36) DEFAULT NULL,
  `operation_id` char(36) DEFAULT NULL,
  `kind` varchar(32) NOT NULL,
  `priority` int(11) NOT NULL DEFAULT 50,
  `state` varchar(24) NOT NULL DEFAULT 'queued',
  `phase` varchar(64) DEFAULT NULL,
  `due_at` datetime NOT NULL DEFAULT current_timestamp(),
  `lease_owner` varchar(128) DEFAULT NULL,
  `lease_until` datetime DEFAULT NULL,
  `worker_generation` bigint(20) DEFAULT NULL,
  `cancellation_requested` tinyint(1) NOT NULL DEFAULT 0,
  `processed` bigint(20) NOT NULL DEFAULT 0,
  `total` bigint(20) DEFAULT NULL,
  `coverage_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`coverage_json`)),
  `error` varchar(255) DEFAULT NULL,
  `started_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `heartbeat_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `manual_refresh` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `mail_account_id` (`mail_account_id`),
  KEY `mailbox_id` (`mailbox_id`),
  KEY `operation_id` (`operation_id`),
  KEY `idx_job_due` (`state`,`due_at`,`priority`,`mail_account_id`),
  KEY `idx_job_lease` (`state`,`lease_until`),
  KEY `idx_job_account` (`user_id`,`mail_account_id`,`state`,`created_at`),
  CONSTRAINT `mail_engine_jobs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_engine_jobs_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_engine_jobs_ibfk_3` FOREIGN KEY (`mailbox_id`) REFERENCES `mail_remote_mailboxes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `mail_engine_jobs_ibfk_4` FOREIGN KEY (`operation_id`) REFERENCES `mail_writebacks` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_engine_migration_progress` (
  `source_table` varchar(32) NOT NULL,
  `last_id` char(36) NOT NULL DEFAULT '',
  `processed` bigint(20) NOT NULL DEFAULT 0,
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`source_table`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_engine_quarantine` (
  `source_table` varchar(32) NOT NULL,
  `source_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `reason` varchar(64) NOT NULL,
  `evidence_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`evidence_json`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`source_table`,`source_id`,`reason`),
  KEY `idx_quarantine_account` (`user_id`,`mail_account_id`,`reason`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_folder_reconciliations` (
  `mail_account_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `inventory` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`inventory`)),
  `previous_mappings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`previous_mappings`)),
  `completed_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`mail_account_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `mail_folder_reconciliations_ibfk_1` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_folder_reconciliations_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_folder_recovery_items` (
  `email_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `source_account_id` char(36) NOT NULL,
  `original_folder` varchar(64) NOT NULL,
  `original_filing_account_id` char(36) DEFAULT NULL,
  `target_folder` varchar(64) NOT NULL,
  `target_account_id` char(36) DEFAULT NULL,
  `action` varchar(32) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`email_id`),
  KEY `idx_folder_recovery_user` (`user_id`),
  CONSTRAINT `mail_folder_recovery_items_ibfk_1` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_folder_recovery_items_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_folder_remote_boxes` (
  `folder_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `remote_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`folder_id`,`mail_account_id`),
  UNIQUE KEY `unique_mail_folder_remote_box` (`mail_account_id`,`remote_name`),
  KEY `idx_mail_folder_remote_boxes_account` (`mail_account_id`),
  CONSTRAINT `mail_folder_remote_boxes_ibfk_1` FOREIGN KEY (`folder_id`) REFERENCES `mail_folders` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_folder_remote_boxes_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_folder_rule_overrides` (
  `rule_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `target_folder` varchar(64) NOT NULL,
  PRIMARY KEY (`rule_id`,`mail_account_id`),
  KEY `mail_account_id` (`mail_account_id`),
  CONSTRAINT `mail_folder_rule_overrides_ibfk_1` FOREIGN KEY (`rule_id`) REFERENCES `mail_sender_rules` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_folder_rule_overrides_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_folders` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `slug` varchar(64) NOT NULL,
  `display_name` varchar(128) NOT NULL,
  `is_system` tinyint(1) DEFAULT 1,
  `position` int(11) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `mail_account_id` char(36) DEFAULT NULL,
  `special_use` varchar(32) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_mail_folder_user_slug` (`user_id`,`slug`),
  KEY `idx_mail_folders_user` (`user_id`),
  KEY `idx_mail_folders_order` (`user_id`,`position`),
  KEY `fk_mail_folders_account` (`mail_account_id`),
  CONSTRAINT `fk_mail_folders_account` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_folders_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_gmail_messages` (
  `mail_account_id` char(36) NOT NULL,
  `gmail_msgid` varchar(32) NOT NULL,
  `user_id` char(36) NOT NULL,
  `email_id` char(36) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`mail_account_id`,`gmail_msgid`),
  KEY `user_id` (`user_id`),
  KEY `email_id` (`email_id`),
  CONSTRAINT `mail_gmail_messages_ibfk_1` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_gmail_messages_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_gmail_messages_ibfk_3` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_operation_attempts` (
  `id` char(36) NOT NULL,
  `operation_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `worker_generation` bigint(20) NOT NULL,
  `dispatch_fence` char(36) NOT NULL,
  `outcome` varchar(32) NOT NULL DEFAULT 'prepared',
  `transmission` varchar(32) NOT NULL DEFAULT 'unknown',
  `evidence_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`evidence_json`)),
  `started_at` datetime NOT NULL DEFAULT current_timestamp(),
  `dispatched_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `idx_attempt_operation` (`operation_id`,`started_at`),
  KEY `idx_attempt_account` (`mail_account_id`,`outcome`),
  CONSTRAINT `mail_operation_attempts_ibfk_1` FOREIGN KEY (`operation_id`) REFERENCES `mail_writebacks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_operation_attempts_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_operation_attempts_ibfk_3` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_remote_mailboxes` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `remote_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL,
  `delimiter` varchar(16) DEFAULT NULL,
  `special_use` varchar(64) DEFAULT NULL,
  `provider_mailbox_id` varchar(255) DEFAULT NULL,
  `uidvalidity` bigint(20) unsigned DEFAULT NULL,
  `state` varchar(24) NOT NULL DEFAULT 'active',
  `epoch_revision` bigint(20) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remote_mailbox` (`mail_account_id`,`remote_name`),
  KEY `idx_remote_mailbox_owner` (`user_id`,`mail_account_id`),
  CONSTRAINT `mail_remote_mailboxes_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_remote_mailboxes_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_remote_occurrences` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `mailbox_id` char(36) NOT NULL,
  `uidvalidity` bigint(20) unsigned NOT NULL,
  `uid` bigint(20) unsigned NOT NULL,
  `email_id` char(36) NOT NULL,
  `observed_flags` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`observed_flags`)),
  `observed_modseq` varchar(32) DEFAULT NULL,
  `gmail_msgid` varchar(32) DEFAULT NULL,
  `presence` varchar(24) NOT NULL DEFAULT 'present',
  `observation_revision` bigint(20) NOT NULL DEFAULT 0,
  `observed_at` datetime DEFAULT NULL,
  `absent_at` datetime DEFAULT NULL,
  `quarantine_reason` varchar(64) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `internal_date` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_occurrence_tuple` (`mailbox_id`,`uidvalidity`,`uid`),
  KEY `email_id` (`email_id`),
  KEY `idx_occurrence_owner_item` (`user_id`,`mail_account_id`,`email_id`,`presence`),
  KEY `idx_occurrence_window` (`mailbox_id`,`uidvalidity`,`uid`,`presence`),
  KEY `idx_occurrence_gmail` (`mail_account_id`,`gmail_msgid`),
  CONSTRAINT `mail_remote_occurrences_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_remote_occurrences_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_remote_occurrences_ibfk_3` FOREIGN KEY (`mailbox_id`) REFERENCES `mail_remote_mailboxes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_remote_occurrences_ibfk_4` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_scheduled_sends` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `email_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `send_at` datetime NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'scheduled',
  `origin` varchar(16) NOT NULL DEFAULT 'schedule',
  `client_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `attempts` int(11) NOT NULL DEFAULT 0,
  `last_error` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_scheduled_send_email` (`email_id`),
  KEY `idx_scheduled_sends_due` (`status`,`send_at`),
  KEY `idx_scheduled_sends_user` (`user_id`),
  KEY `mail_account_id` (`mail_account_id`),
  CONSTRAINT `mail_scheduled_sends_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_scheduled_sends_ibfk_2` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_scheduled_sends_ibfk_3` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_sender_rules` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) DEFAULT NULL,
  `match_type` enum('domain','email') NOT NULL,
  `match_value` varchar(255) NOT NULL,
  `target_folder` varchar(64) NOT NULL,
  `priority` int(11) NOT NULL DEFAULT 100,
  `is_active` tinyint(1) DEFAULT 1,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_mail_sender_rules_user` (`user_id`,`is_active`),
  KEY `idx_mail_sender_rules_account` (`mail_account_id`,`is_active`),
  KEY `idx_mail_sender_rules_match` (`match_type`,`match_value`),
  KEY `idx_mail_sender_rules_target` (`target_folder`),
  KEY `idx_mail_sender_rules_priority` (`priority`),
  CONSTRAINT `mail_sender_rules_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_sender_rules_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_server_messages` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `email_id` char(36) NOT NULL,
  `source_folder` varchar(255) NOT NULL,
  `imap_uid` bigint(20) NOT NULL,
  `imap_uidvalidity` bigint(20) DEFAULT NULL,
  `delete_status` enum('pending','deleted','missing','failed','skipped') NOT NULL DEFAULT 'pending',
  `delete_attempts` int(11) NOT NULL DEFAULT 0,
  `delete_error` text DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_mail_server_message_location` (`mail_account_id`,`source_folder`,`imap_uid`),
  KEY `idx_mail_server_messages_account_status` (`mail_account_id`,`delete_status`,`created_at`),
  KEY `idx_mail_server_messages_user_status` (`user_id`,`delete_status`),
  KEY `idx_mail_server_messages_email` (`email_id`),
  CONSTRAINT `mail_server_messages_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_server_messages_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_server_messages_ibfk_3` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_sync_state` (
  `mail_account_id` char(36) NOT NULL,
  `source_folder` varchar(255) NOT NULL,
  `uidvalidity` bigint(20) DEFAULT NULL,
  `last_uid` bigint(20) NOT NULL DEFAULT 0,
  `initialized` tinyint(1) NOT NULL DEFAULT 0,
  `last_synced_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`mail_account_id`,`source_folder`),
  CONSTRAINT `mail_sync_state_ibfk_1` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_templates` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `name` varchar(120) NOT NULL,
  `subject` text DEFAULT NULL,
  `body_html` mediumtext DEFAULT NULL,
  `body_text` mediumtext DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_mail_template_name` (`user_id`,`name`),
  CONSTRAINT `mail_templates_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `mail_writebacks` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `email_id` char(36) NOT NULL,
  `action` varchar(16) NOT NULL,
  `target_value` varchar(255) NOT NULL,
  `base_value` varchar(255) NOT NULL,
  `target_folder` varchar(255) DEFAULT NULL,
  `remote_folder` varchar(255) NOT NULL,
  `remote_uid` bigint(20) NOT NULL,
  `remote_uidvalidity` bigint(20) NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'pending',
  `attempts` int(11) NOT NULL DEFAULT 0,
  `dispatched` tinyint(1) NOT NULL DEFAULT 0,
  `dispatch_modseq` varchar(32) DEFAULT NULL,
  `error` varchar(255) DEFAULT NULL,
  `available_at` datetime NOT NULL DEFAULT current_timestamp(),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `state` varchar(24) DEFAULT NULL,
  `is_current` tinyint(1) NOT NULL DEFAULT 0,
  `intent_revision` bigint(20) NOT NULL DEFAULT 0,
  `client_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `source_occurrence_id` char(36) DEFAULT NULL,
  `evidence_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`evidence_json`)),
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `idx_mail_writeback_pending` (`mail_account_id`,`status`,`available_at`),
  KEY `idx_mail_writeback_email_action` (`email_id`,`action`,`is_current`,`created_at`),
  KEY `idx_mail_writeback_state` (`state`,`mail_account_id`,`available_at`),
  CONSTRAINT `mail_writebacks_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_writebacks_ibfk_2` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `mail_writebacks_ibfk_3` FOREIGN KEY (`email_id`) REFERENCES `emails` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `network_labels` (
  `name` varchar(64) NOT NULL,
  `mode` varchar(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `ranges` longtext NOT NULL,
  `range_count` int(11) NOT NULL,
  `updated_at` datetime NOT NULL,
  `updated_by` char(36) DEFAULT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notification_config` (
  `id` tinyint(4) NOT NULL,
  `public_key` varchar(128) NOT NULL,
  `encrypted_private_key` text NOT NULL,
  `subject` varchar(320) NOT NULL,
  `last_reminder_scan_at` datetime DEFAULT NULL,
  `reminder_revision` bigint(20) NOT NULL DEFAULT 0,
  `scanned_revision` bigint(20) NOT NULL DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notification_deliveries` (
  `event_id` char(36) NOT NULL,
  `subscription_id` char(36) NOT NULL,
  `status` varchar(12) NOT NULL DEFAULT 'pending',
  `attempts` int(11) NOT NULL DEFAULT 0,
  `available_at` datetime NOT NULL,
  `delivered_at` datetime DEFAULT NULL,
  `last_error` varchar(120) DEFAULT NULL,
  PRIMARY KEY (`event_id`,`subscription_id`),
  KEY `subscription_id` (`subscription_id`),
  KEY `idx_notification_due` (`status`,`available_at`),
  CONSTRAINT `notification_deliveries_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `notification_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `notification_deliveries_ibfk_2` FOREIGN KEY (`subscription_id`) REFERENCES `push_subscriptions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notification_events` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `event_key` char(64) NOT NULL,
  `kind` varchar(24) NOT NULL,
  `source_id` char(36) DEFAULT NULL,
  `payload` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`payload`)),
  `expires_at` datetime NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_notification_event` (`user_id`,`event_key`),
  KEY `idx_notification_event_expiry` (`expires_at`),
  CONSTRAINT `notification_events_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notification_reminders` (
  `event_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `minutes` int(11) NOT NULL,
  `due_at` datetime NOT NULL,
  `queued_at` datetime DEFAULT NULL,
  PRIMARY KEY (`event_id`,`user_id`,`minutes`),
  KEY `user_id` (`user_id`),
  KEY `idx_reminder_due` (`queued_at`,`due_at`),
  CONSTRAINT `notification_reminders_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `notification_reminders_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `org_group_members` (
  `group_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `role` enum('member','manager') NOT NULL DEFAULT 'member',
  `added_by` char(36) DEFAULT NULL,
  `added_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`group_id`,`user_id`),
  KEY `idx_org_group_members_user` (`user_id`),
  KEY `fk_org_group_members_added_by` (`added_by`),
  CONSTRAINT `fk_org_group_members_added_by` FOREIGN KEY (`added_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_org_group_members_group` FOREIGN KEY (`group_id`) REFERENCES `org_groups` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_org_group_members_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `org_groups` (
  `id` char(36) NOT NULL,
  `name` varchar(100) NOT NULL,
  `description` varchar(500) DEFAULT NULL,
  `created_by` char(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_org_groups_name` (`name`),
  KEY `fk_org_groups_created_by` (`created_by`),
  CONSTRAINT `fk_org_groups_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `policy_notices` (
  `user_id` char(36) NOT NULL,
  `revision` bigint(20) unsigned NOT NULL,
  `acknowledged_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `rules_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  PRIMARY KEY (`user_id`,`revision`),
  CONSTRAINT `policy_notices_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `push_subscriptions` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `session_id` char(36) NOT NULL,
  `endpoint` text NOT NULL,
  `endpoint_hash` char(64) NOT NULL,
  `p256dh` varchar(128) NOT NULL,
  `auth` varchar(64) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `transport` varchar(16) NOT NULL DEFAULT 'webpush',
  `device_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `endpoint_hash` (`endpoint_hash`),
  UNIQUE KEY `unique_push_device_transport` (`device_id`,`transport`),
  KEY `session_id` (`session_id`),
  KEY `idx_push_user` (`user_id`),
  KEY `idx_push_device` (`device_id`),
  CONSTRAINT `fk_push_device` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE,
  CONSTRAINT `push_subscriptions_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `push_subscriptions_ibfk_2` FOREIGN KEY (`session_id`) REFERENCES `sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `recording_tag_links` (
  `recording_id` char(36) NOT NULL,
  `tag_id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`recording_id`,`tag_id`),
  KEY `idx_recording_tag_links_user` (`user_id`),
  KEY `idx_recording_tag_links_tag` (`tag_id`),
  CONSTRAINT `recording_tag_links_ibfk_1` FOREIGN KEY (`recording_id`) REFERENCES `recordings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `recording_tag_links_ibfk_2` FOREIGN KEY (`tag_id`) REFERENCES `recording_tags` (`id`) ON DELETE CASCADE,
  CONSTRAINT `recording_tag_links_ibfk_3` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `recording_tags` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `name` varchar(80) NOT NULL,
  `color` varchar(20) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_recording_tag_user_name` (`user_id`,`name`),
  KEY `idx_recording_tags_user` (`user_id`),
  CONSTRAINT `recording_tags_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `recording_transcription_jobs` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `recording_id` char(36) NOT NULL,
  `status` varchar(32) NOT NULL DEFAULT 'queued',
  `provider` varchar(64) DEFAULT NULL,
  `model` varchar(128) DEFAULT NULL,
  `language` varchar(32) DEFAULT NULL,
  `transcript_text` longtext DEFAULT NULL,
  `error` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_recording_transcription_jobs_user` (`user_id`),
  KEY `idx_recording_transcription_jobs_recording` (`recording_id`),
  KEY `idx_recording_transcription_jobs_status` (`status`),
  CONSTRAINT `recording_transcription_jobs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `recording_transcription_jobs_ibfk_2` FOREIGN KEY (`recording_id`) REFERENCES `recordings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `recording_uploads` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `original_filename` varchar(255) DEFAULT NULL,
  `content_type` varchar(128) NOT NULL,
  `total_bytes` bigint(20) NOT NULL,
  `bytes_received` bigint(20) NOT NULL DEFAULT 0,
  `duration_seconds` decimal(12,3) DEFAULT NULL,
  `source` varchar(32) NOT NULL DEFAULT 'imported',
  `category` varchar(32) NOT NULL DEFAULT 'none',
  `recorded_at` datetime DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `tags` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`tags`)),
  `temp_path` text NOT NULL,
  `expires_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_recording_uploads_user` (`user_id`),
  KEY `idx_recording_uploads_expires` (`expires_at`),
  CONSTRAINT `recording_uploads_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `recordings` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `original_filename` varchar(255) DEFAULT NULL,
  `content_type` varchar(128) NOT NULL,
  `size_bytes` bigint(20) NOT NULL DEFAULT 0,
  `duration_seconds` decimal(12,3) DEFAULT NULL,
  `storage_path` text NOT NULL,
  `source` varchar(32) NOT NULL DEFAULT 'imported',
  `category` varchar(32) NOT NULL DEFAULT 'none',
  `recorded_at` datetime DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `uid` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin NOT NULL DEFAULT uuid(),
  PRIMARY KEY (`id`),
  KEY `idx_recordings_user_created` (`user_id`,`created_at` DESC),
  KEY `idx_recordings_user_category_created` (`user_id`,`category`,`created_at` DESC),
  KEY `idx_recordings_user_title` (`user_id`,`title`),
  KEY `idx_recordings_user_uid` (`user_id`,`uid`),
  CONSTRAINT `recordings_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `schema_migrations` (
  `id` int(10) unsigned NOT NULL,
  `name` varchar(128) NOT NULL,
  `completed_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `security_findings` (
  `id` char(36) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `last_seen_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `rule` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `dedupe_key` varchar(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `device_id` char(36) DEFAULT NULL,
  `network` varchar(43) DEFAULT NULL,
  `hits` int(11) NOT NULL DEFAULT 1,
  `details` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`details`)),
  `source` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'rule',
  `state` varchar(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'open',
  `acknowledged_at` datetime DEFAULT NULL,
  `acknowledged_by` char(36) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `reviewed_by` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_security_findings_dedupe` (`dedupe_key`),
  KEY `idx_security_findings_state` (`state`,`created_at`),
  KEY `idx_security_findings_user` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sessions` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `token` varchar(512) NOT NULL,
  `expires_at` timestamp NOT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `user_agent` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `device_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `token` (`token`),
  KEY `idx_sessions_token` (`token`),
  KEY `idx_sessions_user` (`user_id`),
  KEY `idx_sessions_expires` (`expires_at`),
  KEY `idx_sessions_device` (`device_id`),
  CONSTRAINT `fk_sessions_device` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE,
  CONSTRAINT `sessions_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `setting_policies` (
  `target_kind` varchar(16) NOT NULL,
  `target_id` varchar(36) NOT NULL DEFAULT '',
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `locked` tinyint(1) NOT NULL DEFAULT 0,
  `updated_by` char(36) DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`target_kind`,`target_id`,`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sign_in_networks` (
  `user_id` char(36) NOT NULL,
  `network` varchar(43) NOT NULL,
  `first_seen_at` datetime NOT NULL,
  `last_seen_at` datetime NOT NULL,
  `sign_ins` int(11) NOT NULL DEFAULT 1,
  `known` tinyint(1) NOT NULL DEFAULT 0,
  `known_by` char(36) DEFAULT NULL,
  PRIMARY KEY (`user_id`,`network`),
  KEY `idx_sign_in_networks_network` (`network`),
  KEY `idx_sign_in_networks_seen` (`last_seen_at`),
  CONSTRAINT `fk_sign_in_networks_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `smime_certificates` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `mail_account_id` char(36) NOT NULL,
  `fingerprint256` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `certificate` text NOT NULL,
  `chain` text DEFAULT NULL,
  `encrypted_key` text NOT NULL,
  `not_before` datetime NOT NULL,
  `not_after` datetime NOT NULL,
  `can_sign` tinyint(1) NOT NULL DEFAULT 0,
  `can_encrypt` tinyint(1) NOT NULL DEFAULT 0,
  `source` varchar(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `installed_by` char(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_smime_certificates_account` (`mail_account_id`,`fingerprint256`),
  KEY `idx_smime_certificates_user` (`user_id`),
  KEY `fk_smime_certificates_installed_by` (`installed_by`),
  CONSTRAINT `fk_smime_certificates_account` FOREIGN KEY (`mail_account_id`) REFERENCES `mail_accounts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_smime_certificates_installed_by` FOREIGN KEY (`installed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_smime_certificates_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `smime_peer_certificates` (
  `email` varchar(255) NOT NULL,
  `fingerprint256` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `certificate` text NOT NULL,
  `chain` text DEFAULT NULL,
  `not_before` datetime NOT NULL,
  `not_after` datetime NOT NULL,
  `first_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
  `last_seen_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`email`,`fingerprint256`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `system_settings` (
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `task_order` (
  `user_id` char(36) NOT NULL,
  `item_key` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `calendar_id` char(36) DEFAULT NULL,
  `event_id` char(36) DEFAULT NULL,
  `remote_uid` varchar(500) DEFAULT NULL,
  `recurrence_id` varchar(64) NOT NULL DEFAULT '',
  `sort_rank` bigint(20) NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`user_id`,`item_key`),
  KEY `idx_task_order_rank` (`user_id`,`sort_rank`),
  KEY `idx_task_order_event` (`event_id`),
  KEY `idx_task_order_calendar` (`calendar_id`),
  CONSTRAINT `task_order_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `task_order_ibfk_2` FOREIGN KEY (`calendar_id`) REFERENCES `calendar_calendars` (`id`) ON DELETE CASCADE,
  CONSTRAINT `task_order_ibfk_3` FOREIGN KEY (`event_id`) REFERENCES `calendar_events` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tetris_scores` (
  `user_id` char(36) NOT NULL,
  `score` int(10) unsigned NOT NULL DEFAULT 0,
  `lines` int(10) unsigned NOT NULL DEFAULT 0,
  `level` int(10) unsigned NOT NULL DEFAULT 1,
  `achieved_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`user_id`),
  KEY `idx_tetris_scores_ranking` (`score` DESC,`lines` DESC,`achieved_at`),
  CONSTRAINT `tetris_scores_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `two_factor_challenges` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `user_id` char(36) NOT NULL,
  `token_hash` char(64) NOT NULL,
  `expires_at` timestamp NOT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `user_agent` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `token_hash` (`token_hash`),
  KEY `idx_2fa_challenges_token` (`token_hash`),
  KEY `idx_2fa_challenges_user` (`user_id`),
  KEY `idx_2fa_challenges_expires` (`expires_at`),
  CONSTRAINT `two_factor_challenges_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `user_settings` (
  `user_id` char(36) NOT NULL,
  `setting_key` varchar(100) NOT NULL,
  `setting_value` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`user_id`,`setting_key`),
  KEY `idx_user_settings_key` (`setting_key`),
  CONSTRAINT `user_settings_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` char(36) NOT NULL DEFAULT uuid(),
  `email` varchar(255) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `full_name` varchar(255) DEFAULT NULL,
  `avatar_url` text DEFAULT NULL,
  `role` enum('user','admin','owner') NOT NULL DEFAULT 'user',
  `is_active` tinyint(1) DEFAULT 1,
  `email_verified` tinyint(1) DEFAULT 0,
  `timezone` varchar(64) DEFAULT NULL,
  `two_factor_enabled` tinyint(1) DEFAULT 0,
  `encrypted_two_factor_secret` text DEFAULT NULL,
  `two_factor_recovery_codes` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`two_factor_recovery_codes`)),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `owner_marker` tinyint(4) GENERATED ALWAYS AS (if(`role` = 'owner',1,NULL)) STORED,
  `two_factor_required_since` datetime DEFAULT NULL,
  `two_factor_last_step` bigint(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`),
  UNIQUE KEY `unique_users_owner` (`owner_marker`),
  KEY `idx_users_email` (`email`),
  KEY `idx_users_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
