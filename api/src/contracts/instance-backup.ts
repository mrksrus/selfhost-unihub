// Request and response shapes of the instance backup's admin routes (D4,
// F11). The frontend imports these as types only; the rules are in
// services/instance-backup.ts, instance-backup-key.ts and
// instance-restore-here.ts. The folder is /app/uploads/instance-backups or
// INSTANCE_BACKUP_DIR; the key is INSTANCE_BACKUP_KEY (or _FILE) or the one
// the server made. A compromised admin session cannot redirect backups.
// The time of the daily run, how many are kept and whether synced mail is
// included are installation settings an administrator changes.

export type InstanceBackupRunStatus = 'running' | 'succeeded' | 'failed';
export type InstanceBackupTrigger = 'schedule' | 'manual';

/** One run, as the instance_backups table records it. */
export interface InstanceBackupRun {
  id: string;
  trigger: InstanceBackupTrigger;
  /** The administrator who pressed "Back up now"; null for the schedule. */
  actor_email: string | null;
  status: InstanceBackupRunStatus;
  file_name: string | null;
  size_bytes: number | null;
  app_version: string;
  error: string | null;
  started_at: string;
  finished_at: string | null;
  /** Chat archive copies under the old encryption when the run started; null for a run from before they were counted. */
  legacy_chat_copies: number | null;
  /** Its file is no longer at the destination: beyond the kept number, or removed by an administrator. */
  removed: boolean;
  /** Succeeded and still kept: POST .../runs/:id/download offers it. */
  downloadable: boolean;
  /** Made with the key in use now; false: it needs the key it was made with (after "Replace the key"). */
  key_matches: boolean;
}

/** Why backups cannot be written: /app/uploads not a mounted volume (the default folder only), the folder not writable or not there. */
export type InstanceBackupDestinationProblem = 'not_mounted' | 'not_writable' | 'missing';

/** What the last in-app restore left in the backup folder, shown until dismissed. */
export interface InstanceRestoreOutcome { ok: boolean; file: string; at: string; error: string | null }

/** POST /api/admin/instance-backup/remove-legacy, with the administrator's password: removes the backups but the newest that hold such copies or are from before. */
export interface InstanceBackupRemoveLegacyRequest { current_password: string }
export interface InstanceBackupRemoveLegacyResponse { removed: number }

/** GET /api/admin/instance-backup (permission server.settings). */
export interface InstanceBackupStatus {
  /** False while the folder has a problem, there is no key yet (first run) or the configuration is refused. */
  enabled: boolean;
  /** The backup folder. */
  destination: string;
  /** 'default': /app/uploads/instance-backups; 'environment': INSTANCE_BACKUP_DIR. */
  destination_source: 'default' | 'environment';
  destination_problem: InstanceBackupDestinationProblem | null;
  /** A finding that does not stop backups (INSTANCE_BACKUP_DIR inside the container, a mount UniHub cannot check). */
  destination_warning: string | null;
  /** Where the key comes from; null before it is made (first run). */
  key_source: 'environment' | 'generated' | null;
  /** The generated key was shown (it is never shown again); always true for an environment key. */
  key_shown: boolean;
  /** The key's fingerprint (its version in every file); null without a key. */
  key_fingerprint: string | null;
  /** Mail the providers hold is in the backups too (off: it downloads again after a restore). */
  include_synced_mail: boolean;
  /** The first run is open: the owner may restore a backup into this installation. */
  first_run: boolean;
  last_restore: InstanceRestoreOutcome | null;
  /** "HH:MM" UTC, as in force. */
  time_utc: string;
  keep: number;
  /** Whether the daily run is on: on unless an administrator switched it off; Back up now works either way. */
  scheduled: boolean;
  /** 'admin': set on the admin page; 'environment': INSTANCE_BACKUP_TIME/_KEEP or the defaults. Always sent since 0.28 C2. */
  schedule_source?: 'admin' | 'environment';
  /** What holds without the administrator's values. Always sent since 0.28 C2. */
  schedule_defaults?: { time_utc: string; keep: number };
  next_run_at: string | null;
  /** The daily run is on and no backup has succeeded for more than two days (the administrators' bell says so). */
  overdue: boolean;
  /** The latest run of any status; null before the first. */
  last_run: InstanceBackupRun | null;
  /** The latest successful run. */
  last_success: InstanceBackupRun | null;
  /** Files kept at the destination; `legacy`: how many of them "remove-legacy" would remove now. */
  kept: { count: number; bytes: number; legacy: number };
  /** A run is in progress. */
  running: boolean;
  /** The newest runs first (up to 20). */
  runs: InstanceBackupRun[];
  /** How to restore, in the image; never from the web. */
  restore_command: string;
}

/**
 * POST /api/admin/instance-backup/run (permission server.settings): 202 with
 * the started run. 409 INSTANCE_BACKUP_OFF without a destination or key, 409
 * INSTANCE_BACKUP_RUNNING while one runs, 503 INSTANCE_BACKUP_NOT_READY while
 * this process is not (yet) the one running background work.
 */
export interface InstanceBackupRunResponse { run: InstanceBackupRun }

/**
 * PUT /api/admin/instance-backup/settings (permission server.settings): the
 * time of the daily run and how many backups are kept, with the
 * administrator's password; the answer is InstanceBackupStatus. One
 * transaction with the activity-log entry (admin.instance_backup_settings_changed).
 * The schedule picks the change up within a minute, without a restart; a
 * lower count removes the oldest backups at the next verified success.
 * 400 INSTANCE_BACKUP_TIME_INVALID, INSTANCE_BACKUP_KEEP_INVALID (1 to 1000),
 * ADMIN_PASSWORD_REQUIRED; 403 ADMIN_PASSWORD_INCORRECT.
 */
export interface InstanceBackupSettingsRequest {
  time_utc: string;
  keep: number;
  /** Turns the daily run on or off; left out, it stays as it is. 400 INSTANCE_BACKUP_SCHEDULED_INVALID. */
  scheduled?: boolean;
  /** Includes mail the providers hold; left out, it stays as it is. 400 INSTANCE_BACKUP_SYNCED_MAIL_INVALID. */
  include_synced_mail?: boolean;
  current_password: string;
}

/**
 * POST /api/admin/instance-backup/key/reveal and .../key/replace, with the
 * administrator's password: the generated key's text (base64), once. Reveal:
 * 409 INSTANCE_BACKUP_KEY_SHOWN after the first time, INSTANCE_BACKUP_KEY_MISSING
 * before it is made. Replace: a new key, shown in this answer only; backups
 * made before need the old key (key_matches false). Both: 409
 * INSTANCE_BACKUP_KEY_ENVIRONMENT when INSTANCE_BACKUP_KEY is set.
 */
export interface InstanceBackupKeyRequest { current_password: string }
export interface InstanceBackupKeyResponse { key: string; key_fingerprint: string }

/**
 * POST /api/admin/instance-backup/runs/:id/download, with the administrator's
 * password: a download ticket for the backup file (FileTicketResponse of
 * contracts/files.ts, valid an hour, with ranges). 404 when the run has no kept file.
 */
export interface InstanceBackupDownloadRequest { current_password: string }

/** A backup file in the folder the in-app restore can read. */
export interface InstanceRestoreCandidate {
  file_name: string;
  created_at: string;
  app_version: string;
  key_fingerprint: string;
  size_bytes: number;
  /** False for a backup of a newer UniHub. */
  restorable: boolean;
}

/**
 * GET /api/admin/instance-backup/restore (the owner, while the first run is
 * open; 409 FIRST_RUN_OVER after): the files to restore from, newest first, and
 * the restore's state. While 'restoring' and until the server is back every
 * other request answers 503 RESTORE_IN_PROGRESS.
 */
export interface InstanceRestoreStatus {
  candidates: InstanceRestoreCandidate[];
  state: 'idle' | 'checking' | 'restoring' | 'failed';
  /** What failed in the check (state 'failed'); nothing was changed. */
  error: string | null;
  last_restore: InstanceRestoreOutcome | null;
}

/**
 * POST /api/admin/instance-backup/restore, with the owner's password: 202
 * with InstanceRestoreStatus. The whole file is checked with the key before
 * anything is written; then the installation is replaced and the server
 * restarts. 400 INSTANCE_RESTORE_KEY_WRONG (another key) or
 * INSTANCE_RESTORE_FILE_INVALID; 409 FIRST_RUN_OVER, INSTANCE_RESTORE_NOT_EMPTY
 * (another person or a stored file), INSTANCE_RESTORE_RUNNING; 403 for anyone
 * but the owner.
 */
export interface InstanceRestoreRequest { file_name: string; key: string; current_password: string }
