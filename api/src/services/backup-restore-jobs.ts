import type { RowDataPacket, ResultSetHeader, ExecuteValues } from 'mysql2/promise';
import { recordActivity } from './activity';
import type { ApiError, SqlExecutor, StoredFlag } from '../types';
import type { ImportOptions } from '../types/backup-restore';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db } from '../state';
import { withTransaction } from './transactions';
import { assertFinalStep } from './final-step';
import {
  backupFromZipFile,
  importBackupForUser,
  normalizeBackupImportSections,
  sha256File,
} from './backup';
import {
  decryptBackupFile,
  decryptPortableCredentialBundle,
  readContainerHeader,
  unlockContainerWithPassword,
  unwrapDataKeyFromServer,
  unwrapEnvelopePasswordFromServer,
  wrapDataKeyForServer,
  wrapEnvelopePasswordForServer,
} from './backup-container';
import { UNLOCK_FAILED, checkEnvelopePassword, envelopeDataKey, openBackupEnvelope, readBackupEnvelope } from './backup-envelope';
import { controlPool } from './side-pools';
import { pruneArchiveKeyIfUnreferenced } from './backup-archive-keys';
import { attachmentsRoot, rawRoot } from './mail-storage';
import { BACKUP_RESTORES_ROOT } from './export-jobs';
import { RECORDINGS_ROOT } from './recordings';
import { isAnyDraftSendRunning } from './mail-drafts';
import { withPersonLock } from './person-lock';
import {
  isAnyMailAccountSyncRunning,
  isAnyMailServerDeleteRunning,
} from './mail';

interface RestoreJob extends RowDataPacket {
  id: string;
  user_id: string;
  status: string;
  source_type: string;
  source_export_job_id?: string | null;
  operation: string;
  phase: string;
  progress: number;
  cancel_requested: StoredFlag;
  requested_sections: unknown;
  conflict_mode: string;
  calendar_mode: string;
  credentials_mode: string;
  archive_path: string | null;
  archive_size: number | null;
  archive_sha256: string | null;
  backup_uuid: string | null;
  is_encrypted: StoredFlag;
  validation_result: unknown;
  result_counts: unknown;
  error: string | null;
  attempt_count: number;
  created_at: Date | string;
  updated_at: Date | string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  expires_at: Date | string | null;
}
const RESTORE_ROOT = BACKUP_RESTORES_ROOT;
const ATTACHMENTS_ROOT = attachmentsRoot();
const MAIL_RAW_STORAGE_ROOT = rawRoot();
const UPLOAD_RETENTION_DAYS = 7;
const ACTIVE_RESTORE_STATUSES = new Set(['queued', 'running', 'cancelling']);
// An uploaded archive past its UPLOAD_RETENTION_DAYS is not unlocked or
// started any more, also before the hourly sweep removes it: part of
// the same state change as the transition it guards. MariaDB reads
// UTC_TIMESTAMP() once, when a statement starts, so the transition first
// takes the job's row (lockJobRow) and only then runs the statement that
// compares the deadline: a wait for the row cannot carry an old clock past it.
const NOT_EXPIRED_SQL = '(expires_at IS NULL OR expires_at > UTC_TIMESTAMP())';
const EXPIRED_UPLOAD = 'This uploaded backup has expired. Upload it again to restore it.';
const BUSY_RESTORE_STATUSES = new Set(['uploaded', 'validating', 'queued', 'running', 'cancelling']);
let restoreWorkerRunning = false;
let restoreWorkerScheduled = false;

class RestoreJobCancelledError extends Error {
  constructor() {
    super('Restore cancelled');
    this.name = 'RestoreJobCancelledError';
  }
}

function parseJsonValue(value: unknown, fallback: unknown): unknown {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object' && !Buffer.isBuffer(value)) return value;
  try {
    return JSON.parse(Buffer.isBuffer(value) ? value.toString('utf8') : String(value));
  } catch {
    return fallback;
  }
}

function serializeRestoreJob(row: RestoreJob) {
  return {
    id: row.id,
    user_id: row.user_id,
    source_type: row.source_type,
    source_export_job_id: row.source_export_job_id || null,
    status: row.status,
    operation: row.operation,
    phase: row.phase,
    progress: Number(row.progress) || 0,
    cancel_requested: Boolean(row.cancel_requested),
    requested_sections: normalizeBackupImportSections(parseJsonValue(row.requested_sections, 'full')),
    conflict_mode: row.conflict_mode,
    calendar_mode: row.calendar_mode,
    credentials_mode: row.credentials_mode,
    archive_available: Boolean(row.archive_path),
    archive_size: row.archive_size === null || row.archive_size === undefined ? null : Number(row.archive_size),
    archive_sha256: row.archive_sha256 || null,
    backup_uuid: row.backup_uuid || null,
    is_encrypted: Boolean(row.is_encrypted),
    validation_result: parseJsonValue(row.validation_result, null),
    result_counts: parseJsonValue(row.result_counts, null),
    error: row.error || null,
    attempt_count: Number(row.attempt_count) || 0,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    started_at: row.started_at instanceof Date ? row.started_at.toISOString() : (row.started_at || null),
    completed_at: row.completed_at instanceof Date ? row.completed_at.toISOString() : (row.completed_at || null),
    expires_at: row.expires_at instanceof Date ? row.expires_at.toISOString() : (row.expires_at || null),
  };
}

async function updateRestoreJob(jobId: string, fields: Record<string, ExecuteValues>, executor: SqlExecutor = db) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  await executor.execute(
    `UPDATE backup_restore_jobs
     SET ${keys.map(key => `${key} = ?`).join(', ')}
     WHERE id = ?`,
    [...keys.map(key => fields[key]), jobId]
  );
}

async function getRestoreJob(userId: string, jobId: string | null) {
  const [rows] = await db.execute<RestoreJob[]>(
    'SELECT * FROM backup_restore_jobs WHERE id = ? AND user_id = ? LIMIT 1',
    [jobId, userId]
  );
  return rows[0] || null;
}

async function listRestoreJobs(userId: string) {
  const [rows] = await db.execute<RestoreJob[]>(
    'SELECT * FROM backup_restore_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
    [userId]
  );
  return (rows || []).map(serializeRestoreJob);
}

function getJobWorkDir(jobId: string) {
  return path.join(RESTORE_ROOT, 'work', String(jobId));
}

function getRestoreDataDirs(userId: string, jobId: string) {
  return [ATTACHMENTS_ROOT, MAIL_RAW_STORAGE_ROOT, RECORDINGS_ROOT].map(root => (
    path.join(root, String(userId), 'restores', String(jobId))
  ));
}

async function cleanupJobWork(job: RestoreJob) {
  await fs.promises.rm(getJobWorkDir(job.id), { recursive: true, force: true }).catch(() => {});
}

async function cleanupRestoredFiles(job: RestoreJob) {
  await Promise.all(getRestoreDataDirs(job.user_id, job.id).map(dir => (
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
  )));
}

async function checkRestoreCancelled(jobId: string, executor: SqlExecutor = db) {
  const [rows] = await executor.execute<RestoreJob[]>(
    'SELECT cancel_requested, status FROM backup_restore_jobs WHERE id = ? LIMIT 1',
    [jobId]
  );
  if (!rows.length || rows[0].cancel_requested || rows[0].status === 'cancelling') {
    throw new RestoreJobCancelledError();
  }
}

// How the server opens an encrypted archive it holds the key of: the
// password of an encrypted ZIP (0.28 on) or the data key of a UNIHUBBK1
// container (0.27). portableKey encrypts the portable credentials inside.
type ArchiveUnlock =
  | { kind: 'envelope'; password: string; portableKey: Buffer }
  | { kind: 'container'; dataKey: Buffer; portableKey: Buffer };

async function getServerUnlock(job: RestoreJob): Promise<ArchiveUnlock | null> {
  if (!job.is_encrypted) return null;
  const [rows] = await db.execute<RestoreJob[]>(
    `SELECT server_wrapped_key
     FROM backup_archive_keys
     WHERE backup_uuid = ? AND user_id = ?
     LIMIT 1`,
    [job.backup_uuid, job.user_id]
  );
  if (!rows.length) return null;
  const envelope = await readBackupEnvelope(job.archive_path!);
  try {
    if (envelope) {
      const password = unwrapEnvelopePasswordFromServer(rows[0].server_wrapped_key, job.backup_uuid!);
      return { kind: 'envelope', password, portableKey: envelopeDataKey(password, job.backup_uuid!) };
    }
    const dataKey = unwrapDataKeyFromServer(rows[0].server_wrapped_key, job.backup_uuid!);
    return { kind: 'container', dataKey, portableKey: dataKey };
  } catch {
    return null;
  }
}

async function prepareZipForJob(job: RestoreJob, unlock: ArchiveUnlock | null): Promise<{ zipPath: string; temporary: boolean }> {
  if (!job.is_encrypted) return { zipPath: job.archive_path!, temporary: false };
  const workDir = getJobWorkDir(job.id);
  const zipPath = path.join(workDir, 'archive.zip');
  await fs.promises.rm(workDir, { recursive: true, force: true });
  await fs.promises.mkdir(workDir, { recursive: true });
  await updateRestoreJob(job.id, { phase: 'decrypting', progress: 5 });
  const options = {
    checkCancelled: () => checkRestoreCancelled(job.id),
    onProgress: async (processed: number, total: number) => {
      await updateRestoreJob(job.id, {
        progress: 5 + Math.round((processed / Math.max(total, 1)) * 30),
      });
    },
  };
  if (unlock?.kind === 'envelope') await openBackupEnvelope(job.archive_path!, zipPath, unlock.password, options);
  else await decryptBackupFile(job.archive_path!, zipPath, unlock?.kind === 'container' ? unlock.dataKey : Buffer.alloc(0), options);
  return { zipPath, temporary: true };
}

async function loadBackupForJob(job: RestoreJob, unlock: ArchiveUnlock | null) {
  const prepared = await prepareZipForJob(job, unlock);
  try {
    const parsed = await backupFromZipFile(prepared.zipPath);
    // The archive inside an encrypted ZIP names the UUID its envelope gave
    // (every writer of the envelope records it).
    const innerUuid = (parsed.manifest as { backup_uuid?: unknown } | undefined)?.backup_uuid;
    if (unlock?.kind === 'envelope' && innerUuid !== job.backup_uuid) throw new Error(UNLOCK_FAILED);
    if (parsed.backup.portable_credentials) {
      if (!unlock) throw new Error('Protected portable credentials require an encrypted backup key.');
      decryptPortableCredentialBundle(parsed.backup.portable_credentials as Parameters<typeof decryptPortableCredentialBundle>[0], unlock.portableKey);
    }
    return { ...parsed, prepared };
  } catch (error) {
    if (prepared.temporary) await cleanupJobWork(job);
    throw error;
  }
}

async function validateRestoreJob(job: RestoreJob) {
  await updateRestoreJob(job.id, {
    status: 'validating',
    phase: 'hashing',
    progress: 1,
    error: null,
    started_at: job.started_at || new Date(),
  });
  await checkRestoreCancelled(job.id);
  const archiveHash = await sha256File(job.archive_path!, () => checkRestoreCancelled(job.id));
  await updateRestoreJob(job.id, { archive_sha256: archiveHash, progress: 4 });
  const unlock = await getServerUnlock(job);
  if (job.is_encrypted && !unlock) {
    await updateRestoreJob(job.id, {
      status: 'awaiting_password',
      phase: 'awaiting_password',
      progress: 0,
    });
    return;
  }

  const parsed = await loadBackupForJob(job, unlock);
  try {
    await updateRestoreJob(job.id, { phase: 'validating', progress: 40 });
    const validation = await importBackupForUser(job.user_id, parsed.backup, {
      mode: 'dry-run',
      sections: parseJsonValue(job.requested_sections, 'full'),
      conflict_mode: job.conflict_mode,
      calendar_mode: job.calendar_mode,
      credentials_mode: job.credentials_mode,
      fileSourcesByPath: parsed.fileSourcesByPath,
      portableCredentialKey: unlock?.portableKey ?? null,
    });
    if (!validation.valid || validation.errors?.length) {
      await updateRestoreJob(job.id, {
        status: 'failed',
        phase: 'validation_failed',
        progress: 100,
        validation_result: JSON.stringify(validation),
        error: validation.errors?.[0] || 'Backup validation failed',
        completed_at: new Date(),
      });
      await discardInvalidUpload(job);
      return;
    }
    await updateRestoreJob(job.id, {
      status: 'validated',
      phase: 'validated',
      progress: 100,
      validation_result: JSON.stringify(validation),
      error: null,
      completed_at: new Date(),
    });
  } finally {
    if (parsed.prepared.temporary) await cleanupJobWork(job);
  }
}

async function restoreValidatedJob(job: RestoreJob) {
  // Not started once restoring is forbidden: the job fails with the rule's
  // reason (a current read; the restore's own transaction asks again).
  await restoreAllowed(db, job.user_id);
  await cleanupRestoredFiles(job);
  await updateRestoreJob(job.id, {
    status: 'running',
    phase: 'preparing',
    progress: 1,
    error: null,
    started_at: new Date(),
    completed_at: null,
    attempt_count: Number(job.attempt_count || 0) + 1,
  });
  await checkRestoreCancelled(job.id);
  const restoreSections = new Set(normalizeBackupImportSections(parseJsonValue(job.requested_sections, 'full')));
  if (restoreSections.has('mail')) {
    while (isAnyMailAccountSyncRunning() || isAnyMailServerDeleteRunning() || isAnyDraftSendRunning()) {
      await updateRestoreJob(job.id, { phase: 'waiting_for_mail', progress: 1 });
      await new Promise(resolve => setTimeout(resolve, 1000));
      await checkRestoreCancelled(job.id);
    }
  }
  const unlock = await getServerUnlock(job);
  if (job.is_encrypted && !unlock) {
    throw new Error('The encrypted backup key is no longer available. Upload the backup and enter its recovery password again.');
  }
  const parsed = await loadBackupForJob(job, unlock);
  try {
    await updateRestoreJob(job.id, { phase: 'restoring', progress: 40 });
    const result = await importBackupForUser(job.user_id, parsed.backup, {
      mode: 'apply',
      sections: parseJsonValue(job.requested_sections, 'full'),
      conflict_mode: job.conflict_mode,
      calendar_mode: job.calendar_mode,
      credentials_mode: job.credentials_mode,
      fileSourcesByPath: parsed.fileSourcesByPath,
      portableCredentialKey: unlock?.portableKey ?? null,
      restoreJobId: job.id,
      // These run while the import's transaction holds its connection and
      // row locks, which requests may wait for with every main connection:
      // they use the control pool (side-pools.ts).
      checkCancelled: () => checkRestoreCancelled(job.id, controlPool()),
      onProgress: async (phase, progress) => {
        await updateRestoreJob(job.id, { phase, progress }, controlPool());
      },
      beforeCommit: async (connection, restoreResult) => {
        // Publishing phase=commit prevents new cancellation requests. Honor a
        // request accepted just before that boundary before marking completion.
        await checkRestoreCancelled(job.id, controlPool());
        // And the rule, read under its lock in the restore's own transaction.
        await restoreAllowed(connection, job.user_id);
        await connection.execute(
          `UPDATE backup_restore_jobs
           SET status = 'completed',
               phase = 'completed',
               progress = 100,
               result_counts = ?,
               error = NULL,
               completed_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          [JSON.stringify(restoreResult), job.id]
        );
      },
    });
    if (!result.valid || result.errors?.length) {
      throw new Error(result.errors?.[0] || 'Backup validation failed before restore.');
    }
    await cleanupSuccessfulUpload(job).catch(error => {
      console.warn('[BACKUP RESTORE] Restore completed but upload cleanup failed:', (error as ApiError).message);
    });
    return result;
  } finally {
    if (parsed.prepared.temporary) await cleanupJobWork(job);
  }
}

async function cleanupSuccessfulUpload(job: RestoreJob) {
  if (job.source_type !== 'upload') return;
  if (job.archive_path) {
    await fs.promises.rm(job.archive_path!, { force: true }).catch(() => {});
  }
  await updateRestoreJob(job.id, { archive_path: null, expires_at: null });
  await pruneArchiveKeyIfUnreferenced(job.user_id, job.backup_uuid!);
}

async function discardInvalidUpload(job: RestoreJob) {
  if (job.source_type !== 'upload') return;
  if (job.archive_path) {
    await fs.promises.rm(job.archive_path!, { force: true }).catch(() => {});
  }
  await updateRestoreJob(job.id, { archive_path: null, expires_at: null });
  await pruneArchiveKeyIfUnreferenced(job.user_id, job.backup_uuid!);
}

async function runRestoreJob(jobId: string) {
  const [rows] = await db.execute<RestoreJob[]>('SELECT * FROM backup_restore_jobs WHERE id = ? LIMIT 1', [jobId]);
  const job = rows[0];
  if (!job || !['uploaded', 'queued'].includes(job.status)) return;
  try {
    if (job.operation === 'restore') await restoreValidatedJob(job);
    else await validateRestoreJob(job);
  } catch (error) {
    if ((error as ApiError & { backupCommitUncertain?: boolean }).backupCommitUncertain) {
      // The job's completed marker and restored rows share one transaction.
      // A locking read waits for that transaction to settle, unlike an ordinary
      // snapshot read which could still see the previous running marker.
      // If the database is unavailable, throw and retain both files and state;
      // startup recovery can determine the committed result when it reconnects.
      const connection = await db.getConnection();
      let committed;
      try {
        await connection.beginTransaction();
        const [current] = await connection.execute<RowDataPacket[]>(
          'SELECT status FROM backup_restore_jobs WHERE id = ? AND user_id = ? FOR UPDATE',
          [job.id, job.user_id]
        );
        committed = current[0]?.status === 'completed';
        await connection.commit();
      } catch (confirmationError) {
        await connection.rollback().catch(() => {});
        throw confirmationError;
      } finally {
        connection.release();
      }
      if (committed) {
        await cleanupJobWork(job);
        await cleanupSuccessfulUpload(job).catch(() => {});
        return;
      }
    }
    await cleanupJobWork(job);
    await cleanupRestoredFiles(job);
    if (error instanceof RestoreJobCancelledError) {
      await updateRestoreJob(job.id, {
        status: 'cancelled',
        phase: 'cancelled',
        progress: 100,
        error: null,
        completed_at: new Date(),
      });
      return;
    }
    if (
      job.operation === 'validate'
      && /(backup|zip|checksum|encrypted|credential bundle|archive)/i.test((error as ApiError).message || '')
    ) {
      await discardInvalidUpload(job).catch(() => {});
    }
    console.error('[BACKUP RESTORE] Job failed:', error);
    await updateRestoreJob(job.id, {
      status: 'failed',
      phase: 'failed',
      progress: 100,
      error: (error as ApiError).message || 'Backup restore failed',
      completed_at: new Date(),
    });
  }
}

async function pumpRestoreJobs() {
  if (restoreWorkerRunning) return;
  restoreWorkerRunning = true;
  try {
    while (true) {
      const [rows] = await db.execute<RestoreJob[]>(
        `SELECT id FROM backup_restore_jobs
         WHERE status IN ('uploaded', 'queued')
         ORDER BY created_at ASC
         LIMIT 1`
      );
      if (!rows.length) break;
      await runRestoreJob(rows[0].id);
    }
  } finally {
    restoreWorkerRunning = false;
  }
}

function scheduleRestoreWorker() {
  if (restoreWorkerScheduled) return;
  restoreWorkerScheduled = true;
  setTimeout(() => {
    restoreWorkerScheduled = false;
    pumpRestoreJobs().catch(error => console.error('[BACKUP RESTORE] Worker crashed:', error));
  }, 20);
}

function normalizeRestoreOptions(options: ImportOptions = {}) {
  return {
    sections: normalizeBackupImportSections(options.sections || 'full'),
    conflictMode: ['keep_existing', 'replace', 'keep_both'].includes(options.conflict_mode as string)
      ? options.conflict_mode as string
      : 'keep_existing',
    calendarMode: ['merge_same_name', 'copy'].includes(options.calendar_mode as string)
      ? options.calendar_mode as string
      : 'merge_same_name',
    credentialsMode: ['keep_existing', 'restore'].includes(options.credentials_mode as string)
      ? options.credentials_mode as string
      : 'keep_existing',
  };
}

async function createUploadedRestoreJob(userId: string, sourcePath: string, options: ImportOptions = {}) {
  const jobId = crypto.randomUUID();
  const normalized = normalizeRestoreOptions(options);
  // An encrypted ZIP (0.28 on), the UNIHUBBK1 container (0.27) or an
  // unencrypted ZIP (before 0.27).
  let envelope;
  try {
    envelope = await readBackupEnvelope(sourcePath);
  } catch (error) {
    throw Object.assign(new Error((error as Error).message), { status: 400 });
  }
  const parsedHeader = envelope ? null : await readContainerHeader(sourcePath);
  const encrypted = Boolean(envelope || parsedHeader);
  const backupUuid = (envelope?.backupUuid || parsedHeader?.header?.backup_uuid || null) as string | null;
  const targetDir = path.join(RESTORE_ROOT, String(userId));
  await fs.promises.mkdir(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, `${jobId}.${parsedHeader ? 'unihub-backup' : 'zip'}`);
  await fs.promises.rename(sourcePath, targetPath);
  const stat = await fs.promises.stat(targetPath);
  let status = 'uploaded';
  if (encrypted) {
    const [keys] = await db.execute<RestoreJob[]>(
      'SELECT backup_uuid FROM backup_archive_keys WHERE backup_uuid = ? AND user_id = ? LIMIT 1',
      [backupUuid, userId]
    );
    if (!keys.length) status = 'awaiting_password';
  }

  try {
    // Admitted under the person's lock (person-lock.ts), only for the write:
    // a change of the person's accounts in progress finishes first; and
    // under the rules in force then (restoreAllowed).
    await withPersonLock(userId, () => withTransaction(async connection => { await restoreAllowed(connection, userId); return connection.execute(
      `INSERT INTO backup_restore_jobs
         (id, user_id, source_type, status, operation, phase, progress, requested_sections,
          conflict_mode, calendar_mode, credentials_mode, archive_path, archive_size,
          backup_uuid, is_encrypted, expires_at)
       VALUES (?, ?, 'upload', ?, 'validate', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        jobId,
        userId,
        status,
        status,
        JSON.stringify(normalized.sections),
        normalized.conflictMode,
        normalized.calendarMode,
        normalized.credentialsMode,
        targetPath,
        stat.size,
        backupUuid,
        encrypted ? 1 : 0,
        new Date(Date.now() + (UPLOAD_RETENTION_DAYS * 24 * 60 * 60 * 1000)),
      ]
    ); }));
  } catch (error) {
    await fs.promises.rm(targetPath, { force: true }).catch(() => {});
    throw error;
  }
  if (status === 'uploaded') scheduleRestoreWorker();
  return serializeRestoreJob((await getRestoreJob(userId, jobId))!);
}

async function createRestoreFromExport(userId: string, exportJobId: string | null, options: ImportOptions = {}) {
  // Admission (docs/AUTH_ADMIN_SETTINGS.md, "Lock order"): the backup's row
  // first, shared, so its deletion either finished (not found) or waits and
  // then sees this restore; then the person's restores, a current read.
  // Under the person's lock (person-lock.ts), for the admission only.
  type Admitted = { error: string; status: number } | { jobId: string };
  const admitted = await withPersonLock(userId, () => withTransaction(async (connection): Promise<Admitted> => {
    const [[exportJob]] = await connection.execute<RestoreJob[]>(
      'SELECT * FROM data_export_jobs WHERE id = ? AND user_id = ? LOCK IN SHARE MODE',
      [exportJobId, userId]
    );
    if (!exportJob) return { error: 'Backup not found', status: 404 };
    if (exportJob.status !== 'ready' || !exportJob.file_path) {
      return { error: 'Backup is not ready', status: 409 };
    }
    await restoreAllowed(connection, userId);
    const normalized = normalizeRestoreOptions({
      ...options,
      sections: options.sections || parseJsonValue(exportJob.requested_sections, 'full'),
    });
    if (await otherActiveRestore(connection, userId, null)) return { error: 'Another restore is already running', status: 409 };
    const jobId = crypto.randomUUID();
    await connection.execute(
      `INSERT INTO backup_restore_jobs
         (id, user_id, source_type, source_export_job_id, status, operation, phase, progress,
          requested_sections, conflict_mode, calendar_mode, credentials_mode, archive_path,
          archive_size, archive_sha256, backup_uuid, is_encrypted)
       VALUES (?, ?, 'generated', ?, 'uploaded', 'validate', 'uploaded', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        jobId,
        userId,
        exportJobId,
        JSON.stringify(normalized.sections),
        normalized.conflictMode,
        normalized.calendarMode,
        normalized.credentialsMode,
        exportJob.file_path,
        exportJob.file_size,
        exportJob.file_sha256,
        exportJob.backup_uuid,
        exportJob.encryption_enabled ? 1 : 0,
      ]
    );
    return { jobId };
  }));
  if (!('jobId' in admitted)) return { error: admitted.error, status: admitted.status };
  scheduleRestoreWorker();
  return { job: serializeRestoreJob((await getRestoreJob(userId, admitted.jobId))!) };
}

// backup.restore as it is now, under the rules revision's lock (final-step.ts),
// after the person's lock and the job's own rows: a request that waited is
// refused with POLICY_FORBIDS once an administrator forbade restoring
// meanwhile. The restore itself asks again before it starts and in its own
// transaction before it commits (restoreValidatedJob), so a queued restore a
// later rule forbids applies nothing.
async function restoreAllowed(connection: SqlExecutor, userId: string) {
  await assertFinalStep(connection, { userId, policies: ['backup.restore'] });
}

/** A current read of the person's restores, which a destructive step's final check also locks (final-step.ts). */
async function otherActiveRestore(connection: SqlExecutor, userId: string, jobId: string | null) {
  const [rows] = await connection.execute<RestoreJob[]>(
    `SELECT id, status FROM backup_restore_jobs WHERE user_id = ? LOCK IN SHARE MODE`,
    [userId]
  );
  return rows.some(row => row.id !== jobId && ACTIVE_RESTORE_STATUSES.has(row.status));
}

// Why an unlock or start found no job to move: past its deadline (410), or
// another state (409).
type JobTransition = { error?: string; status?: number; job?: ReturnType<typeof serializeRestoreJob> };
const expiredUpload = (): JobTransition => ({ error: EXPIRED_UPLOAD, status: 410 });

async function lockJobRow(connection: SqlExecutor, userId: string, jobId: string | null) {
  await connection.execute('SELECT id FROM backup_restore_jobs WHERE id = ? AND user_id = ? FOR UPDATE', [jobId, userId]);
}
async function refusedTransition(userId: string, jobId: string | null, changed: string): Promise<JobTransition> {
  const [rows] = await db.execute<RestoreJob[]>(
    `SELECT status, (expires_at IS NOT NULL AND expires_at <= UTC_TIMESTAMP()) AS past FROM backup_restore_jobs WHERE id = ? AND user_id = ?`, [jobId, userId]);
  return rows[0] && (Number(rows[0].past) === 1 || rows[0].status === 'expired') ? expiredUpload() : { error: changed, status: 409 };
}

async function unlockRestoreJob(userId: string, jobId: string | null, password?: string): Promise<JobTransition> {
  const job = await getRestoreJob(userId, jobId);
  if (!job) return { error: 'Restore job not found', status: 404 };
  // Removed by the sweep: the same answer as past its deadline.
  if (job.status === 'expired') return expiredUpload();
  if (job.status !== 'awaiting_password' || !job.is_encrypted) {
    return { error: 'Restore job is not waiting for a password', status: 409 };
  }
  if (!password) return { error: 'Recovery password is required', status: 400 };
  let wrapped: string;
  const envelope = await readBackupEnvelope(job.archive_path!).catch(() => null);
  if (envelope) {
    // The password's verifier: the whole entry's HMAC is checked when the
    // archive is opened for validation.
    if (envelope.backupUuid !== job.backup_uuid || !(await checkEnvelopePassword(job.archive_path!, password))) return { error: UNLOCK_FAILED, status: 400 };
    wrapped = wrapEnvelopePasswordForServer(password, job.backup_uuid!);
  } else {
    let unlocked;
    try {
      unlocked = await unlockContainerWithPassword(job.archive_path!, password);
    } catch {
      return { error: UNLOCK_FAILED, status: 400 };
    }
    if (unlocked.header.backup_uuid !== job.backup_uuid!) return { error: UNLOCK_FAILED, status: 400 };
    wrapped = wrapDataKeyForServer(unlocked.dataKey, job.backup_uuid!);
  }
  // The job leaves awaiting_password only while it still waits, with its
  // archive, before its deadline; the key is stored in the same transaction,
  // so a refused or expired unlock leaves no key behind. The sweep's write on
  // the row waits for it and then finds the job busy. Admitted under the
  // person's lock (person-lock.ts), for the write only.
  const unlocked = await withPersonLock(userId, () => withTransaction(async connection => {
    await lockJobRow(connection, userId, jobId);
    const [moved] = await connection.execute<ResultSetHeader>(
      `UPDATE backup_restore_jobs
       SET status = 'uploaded', phase = 'uploaded', operation = 'validate', progress = 0, error = NULL
       WHERE id = ? AND user_id = ? AND status = 'awaiting_password' AND archive_path = ? AND ${NOT_EXPIRED_SQL}`,
      [jobId, userId, job.archive_path]
    );
    if (moved.affectedRows !== 1) return false;
    await connection.execute(
      `INSERT INTO backup_archive_keys
         (backup_uuid, user_id, server_wrapped_key, expires_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         user_id = VALUES(user_id),
         restore_job_id = NULL,
         server_wrapped_key = VALUES(server_wrapped_key),
         expires_at = CASE
           WHEN export_job_id IS NULL
             THEN GREATEST(COALESCE(expires_at, VALUES(expires_at)), VALUES(expires_at))
           ELSE expires_at
         END`,
      [
        job.backup_uuid,
        userId,
        wrapped,
        job.expires_at,
      ]
    );
    return true;
  }));
  if (!unlocked) return refusedTransition(userId, jobId, 'Restore job is not waiting for a password');
  scheduleRestoreWorker();
  return { job: serializeRestoreJob((await getRestoreJob(userId, jobId))!) };
}

async function startRestoreJob(userId: string, jobId: string | null): Promise<JobTransition> {
  // Admission (docs/AUTH_ADMIN_SETTINGS.md, "Lock order"): the job's row,
  // then the person's other restores, both current. A destructive step's
  // final check holds them shared, so this start waits for it; and a
  // backup's deletion that took this job's archive is seen here. An upload
  // the sweep removed, or one past its deadline, answers 410: the deadline
  // is compared by statements that run after the row lock (NOT_EXPIRED_SQL),
  // so a wait for it carries no old clock, and the sweep's write on the row
  // waits and then finds the job busy. Under the person's lock
  // (person-lock.ts), for the admission only.
  const admitted = await withPersonLock(userId, () => withTransaction(async (connection): Promise<JobTransition | { started: true }> => {
    const [[job]] = await connection.execute<RestoreJob[]>(
      'SELECT * FROM backup_restore_jobs WHERE id = ? AND user_id = ? FOR UPDATE',
      [jobId, userId]
    );
    if (!job) return { error: 'Restore job not found', status: 404 };
    // Removed by the sweep, or past its deadline before the sweep: the same answer.
    if (job.status === 'expired') return expiredUpload();
    if (!['validated', 'failed', 'cancelled'].includes(job.status)) {
      return { error: 'Restore job must be validated before it can start', status: 409 };
    }
    const [[deadline]] = await connection.execute<RowDataPacket[]>(
      `SELECT ${NOT_EXPIRED_SQL} AS live FROM backup_restore_jobs WHERE id = ? AND user_id = ?`, [jobId, userId]);
    if (Number(deadline.live) !== 1) return expiredUpload();
    const validation = parseJsonValue(job.validation_result, null) as { valid?: boolean; errors?: string[] } | null;
    const retryValidation = !validation?.valid || Boolean(validation.errors?.length);
    await restoreAllowed(connection, userId);
    if (await otherActiveRestore(connection, userId, jobId)) return { error: 'Another restore is already running', status: 409 };
    if (!job.archive_path || !fs.existsSync(job.archive_path)) {
      return { error: 'The retained backup archive is no longer available', status: 410 };
    }
    const [moved] = await connection.execute<ResultSetHeader>(
      `UPDATE backup_restore_jobs
       SET status = ?, operation = ?, phase = ?, progress = 0, cancel_requested = 0, error = NULL, completed_at = NULL
       WHERE id = ? AND user_id = ? AND status = ? AND archive_path = ? AND ${NOT_EXPIRED_SQL}`,
      [retryValidation ? 'uploaded' : 'queued', retryValidation ? 'validate' : 'restore', retryValidation ? 'uploaded' : 'queued',
        jobId, userId, job.status, job.archive_path]
    );
    // Under the row lock only the deadline can have moved since the read.
    if (moved.affectedRows !== 1) return expiredUpload();
    if (!retryValidation) await recordActivity({ module: 'data', action: 'restored', itemType: 'backup', ownerId: userId, itemId: jobId, details: { what: 'restore_started' } }, connection);
    return { started: true };
  }));
  if (!('started' in admitted)) return admitted;
  scheduleRestoreWorker();
  return { job: serializeRestoreJob((await getRestoreJob(userId, jobId))!) };
}

async function cancelRestoreJob(userId: string, jobId: string | null) {
  // Check the state and request cancellation in one locking write. A previous
  // read can become stale while the restore commits; overwriting completed
  // would make restart recovery delete files referenced by committed rows.
  // Assign status last: MySQL evaluates single-table assignments left to right.
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE backup_restore_jobs
     SET phase = CASE WHEN status IN ('uploaded', 'queued') THEN 'cancelled' ELSE 'cancelling' END,
         progress = CASE WHEN status IN ('uploaded', 'queued') THEN 100 ELSE progress END,
         completed_at = CASE WHEN status IN ('uploaded', 'queued') THEN UTC_TIMESTAMP() ELSE completed_at END,
         cancel_requested = 1,
         status = CASE WHEN status IN ('uploaded', 'queued') THEN 'cancelled' ELSE 'cancelling' END
     WHERE id = ? AND user_id = ?
       AND status IN ('uploaded', 'validating', 'queued', 'running', 'cancelling')
       AND phase <> 'commit'`,
    [jobId, userId]
  );
  const job = await getRestoreJob(userId, jobId);
  if (!job) return { error: 'Restore job not found', status: 404 };
  if (!result.affectedRows) {
    return {
      error: job.phase === 'commit'
        ? 'Restore is committing and can no longer be stopped'
        : 'Restore job is not running',
      status: 409,
    };
  }
  return { job: serializeRestoreJob(job) };
}

async function deleteRestoreJob(userId: string, jobId: string | null) {
  // Under the job's row, so a start meanwhile either ran first (busy) or
  // finds it gone; the files go once the row is known deleted.
  type Outcome = { error: string; status: number } | { job: RestoreJob };
  const outcome = await withTransaction(async (connection): Promise<Outcome> => {
    const [[job]] = await connection.execute<RestoreJob[]>(
      'SELECT * FROM backup_restore_jobs WHERE id = ? AND user_id = ? FOR UPDATE',
      [jobId, userId]
    );
    if (!job) return { error: 'Restore job not found', status: 404 };
    if (BUSY_RESTORE_STATUSES.has(job.status)) {
      return { error: 'Stop the restore before deleting it', status: 409 };
    }
    await assertFinalStep(connection, { userId, policies: ['backup.delete'] });
    await connection.execute('DELETE FROM backup_restore_jobs WHERE id = ? AND user_id = ?', [jobId, userId]);
    return { job };
  });
  if (!('job' in outcome)) return { error: outcome.error, status: outcome.status };
  const { job } = outcome;
  await cleanupJobWork(job);
  if (job.source_type === 'upload' && job.archive_path) {
    await fs.promises.rm(job.archive_path!, { force: true }).catch(() => {});
  }
  await pruneArchiveKeyIfUnreferenced(userId, job.backup_uuid!);
  return { deleted: true };
}

async function resumePendingRestoreJobs() {
  const [completedUploads] = await db.execute<RestoreJob[]>(
    `SELECT * FROM backup_restore_jobs
     WHERE source_type = 'upload' AND status = 'completed' AND archive_path IS NOT NULL`
  );
  for (const job of completedUploads || []) {
    await cleanupSuccessfulUpload(job).catch(error => {
      console.warn('[BACKUP RESTORE] Could not finish completed upload cleanup:', (error as ApiError).message);
    });
  }
  const [interrupted] = await db.execute<RestoreJob[]>(
    `SELECT * FROM backup_restore_jobs
     WHERE status IN ('validating', 'running', 'cancelling')`
  );
  for (const job of interrupted || []) {
    await cleanupJobWork(job);
    await cleanupRestoredFiles(job);
    await updateRestoreJob(job.id, job.cancel_requested
      ? {
          status: 'cancelled',
          phase: 'cancelled',
          progress: 100,
          completed_at: new Date(),
        }
      : {
          status: job.operation === 'restore' ? 'queued' : 'uploaded',
          phase: 'queued',
          progress: 0,
        });
  }
  scheduleRestoreWorker();
  return interrupted.length;
}

// Up to 0.28.0 uploads were kept here whatever BACKUP_ARCHIVES_ROOT said; one
// it left still expires from here.
const LEGACY_RESTORE_ROOT = '/app/uploads/backups/restores';

// The stored archive as a file inside one of the restore folders, after
// following links (a link in a folder must not lead a deletion outside it);
// null for anything else, or when it is gone.
async function managedRestoreArchive(stored: string, roots: readonly string[]) {
  const resolved = path.resolve(stored);
  for (const root of new Set(roots.map(dir => path.resolve(dir)))) {
    if (!resolved.startsWith(`${root}${path.sep}`)) continue;
    try {
      const [real, realRoot] = await Promise.all([fs.promises.realpath(resolved), fs.promises.realpath(root)]);
      if (real.startsWith(`${realRoot}${path.sep}`)) return real;
    } catch { /* gone, or its folder is */ }
  }
  return null;
}

/**
 * Removes uploaded restore archives UPLOAD_RETENTION_DAYS after their upload
 * (the worker owner, hourly: background-work.ts), never while a restore
 * validates or runs from one. The row is marked expired first, by a write
 * that holds only while the job is still idle with that archive, so a restore
 * started meanwhile keeps its file; then the file and the archive's key go.
 * Uploads live outside what the instance backup copies, so no removal gate
 * is needed. Backups the user made are not touched.
 */
async function cleanupExpiredRestoreArchives({ legacyRoot = LEGACY_RESTORE_ROOT }: { legacyRoot?: string } = {}) {
  const busy = [...BUSY_RESTORE_STATUSES];
  const [rows] = await db.execute<RestoreJob[]>(
    `SELECT id, user_id, archive_path, backup_uuid FROM backup_restore_jobs
     WHERE source_type = 'upload'
       AND archive_path IS NOT NULL
       AND expires_at IS NOT NULL
       AND expires_at <= UTC_TIMESTAMP()
       AND status NOT IN (${busy.map(() => '?').join(', ')})`,
    busy
  );
  let expired = 0;
  for (const job of rows || []) {
    const [marked] = await db.execute<ResultSetHeader>(
      `UPDATE backup_restore_jobs SET status = 'expired', phase = 'expired', archive_path = NULL
       WHERE id = ? AND archive_path = ? AND expires_at <= UTC_TIMESTAMP() AND status NOT IN (${busy.map(() => '?').join(', ')})`,
      [job.id, job.archive_path, ...busy]
    );
    if (marked.affectedRows !== 1) continue;
    expired += 1;
    await cleanupJobWork(job);
    const archive = await managedRestoreArchive(job.archive_path!, [RESTORE_ROOT, legacyRoot]);
    if (archive) await fs.promises.rm(archive, { force: true }).catch(() => {});
    await pruneArchiveKeyIfUnreferenced(job.user_id, job.backup_uuid!);
  }
  return expired;
}

async function getActiveRestoreSections(userId: string) {
  const [rows] = await db.execute<RestoreJob[]>(
    `SELECT requested_sections
     FROM backup_restore_jobs
     WHERE user_id = ? AND status IN ('queued', 'running', 'cancelling')
     ORDER BY created_at ASC
     LIMIT 1`,
    [userId]
  );
  return rows.length
    ? new Set(normalizeBackupImportSections(parseJsonValue(rows[0].requested_sections, 'full')))
    : new Set();
}

async function isSectionRestoreActive(userId: string, section: string) {
  const sections = await getActiveRestoreSections(userId);
  return sections.has(section);
}

export {
  RESTORE_ROOT,
  ACTIVE_RESTORE_STATUSES,
  serializeRestoreJob,
  createUploadedRestoreJob,
  createRestoreFromExport,
  unlockRestoreJob,
  startRestoreJob,
  cancelRestoreJob,
  deleteRestoreJob,
  listRestoreJobs,
  getRestoreJob,
  resumePendingRestoreJobs,
  cleanupExpiredRestoreArchives,
  getActiveRestoreSections,
  isSectionRestoreActive,
  scheduleRestoreWorker,
  runRestoreJob,
};
