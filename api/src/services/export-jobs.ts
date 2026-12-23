// The jobs of "Export my data" (data-export.ts): one at a time per
// installation, queued, cancellable, resumed after a restart. A ready export
// is <root>/<person>/<job>.zip (folders 0700, files 0600), outside every
// backup root; its random password is kept sealed until the person asks for
// it, once. The file and its row go 7 days after the export ended, or when
// the person, an administrator or the person's deletion removes them.
import type { ResultSetHeader, RowDataPacket, ExecuteValues } from 'mysql2/promise';
import type { SqlExecutor, StoredFlag } from '../types';
import type { ExportJob, ExportJobStatus, ExportSection } from '../contracts/export';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../state';
import { log } from '../log';
import { encrypt, decrypt } from '../security/encryption';
import { ApiError, conflict, notFound } from '../http/errors';
import { withTransaction } from './transactions';
import { exportEntries, EXPORT_SECTIONS } from './data-export';
import { writeEnvelope, writeZip } from './export-zip';
import { currentLanguage } from '../i18n/language';
import { trMaybe, type Lang } from '../i18n';

interface ExportRow extends RowDataPacket {
  id: string;
  user_id: string;
  status: ExportJobStatus;
  phase: string;
  progress: number;
  cancel_requested: StoredFlag;
  requested_sections: unknown;
  provider_copies: StoredFlag;
  file_path: string | null;
  file_size: number | string | null;
  password_ciphertext: string | null;
  password_revealed_at: Date | string | null;
  error: string | null;
  created_at: Date | string;
  completed_at: Date | string | null;
  downloaded_at: Date | string | null;
  expires_at: Date | string | null;
}

const KEEP_DAYS = 7;
const ACTIVE = ['queued', 'running', 'cancelling'];
const exportsRoot = () => path.resolve(process.env.DATA_EXPORT_ROOT || '/app/uploads/exports');
const README = `UniHub: Export my data
======================

This file is a password-protected ZIP archive, encrypted with AES-256. Open
it with the password UniHub showed you when the export was ready.

1. Open this file with 7-Zip (Windows, Linux), Keka (macOS), Ark (KDE),
   WinRAR, or on the command line with "7z x" followed by the file name.
   The built-in ZIP support of Windows Explorer and the macOS Archive
   Utility cannot open AES-encrypted ZIP files.
2. Enter the password. Inside is unihub-export.zip, an ordinary ZIP
   archive: open or extract it as usual. Its README.txt says what is in it.
`;
let workerRunning = false;
let workerScheduled = false;
let workerNeedsRun = false;

class CancelledError extends Error {}

const iso = (value: Date | string | null) => value instanceof Date ? value.toISOString() : value || null;
const UTC_SQL = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');

function sectionsOf(value: unknown): ExportSection[] {
  let parsed = Buffer.isBuffer(value) ? value.toString('utf8') : value;
  if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch { parsed = []; } }
  return Array.isArray(parsed) ? EXPORT_SECTIONS.filter(section => parsed.includes(section)) : [];
}

function serializeJob(row: ExportRow, lang: Lang = 'en'): ExportJob {
  return {
    id: row.id,
    status: row.status,
    phase: row.phase || row.status,
    progress: Number(row.progress) || 0,
    sections: sectionsOf(row.requested_sections),
    provider_copies: Boolean(Number(row.provider_copies)),
    file_size: row.file_size === null ? null : Number(row.file_size),
    password_available: row.status === 'ready' && !!row.password_ciphertext,
    password_revealed: !!row.password_revealed_at,
    error: trMaybe(lang, row.error || null),
    created_at: iso(row.created_at)!,
    completed_at: iso(row.completed_at),
    downloaded_at: iso(row.downloaded_at),
    expires_at: iso(row.expires_at),
  };
}

/** A job's files besides the export itself, by the names the runner gives them. */
const workFiles = (row: Pick<ExportRow, 'id' | 'user_id'>) => ['.zip.partial', '.inner.partial', '.vcf.partial']
  .map(ending => path.join(exportsRoot(), String(row.user_id), `${row.id}${ending}`));
const finalFile = (row: Pick<ExportRow, 'id' | 'user_id'>) => path.join(exportsRoot(), String(row.user_id), `${row.id}.zip`);
const removeFiles = (files: readonly string[]) => Promise.all(files.map(file => fs.promises.rm(file, { force: true }).catch(error =>
  log.warn('EXPORT', 'An export file could not be removed', { file }, error))));

// from: the statuses the row may have for the write to apply; whether it applied.
async function updateJob(jobId: string, fields: Record<string, ExecuteValues>, from?: readonly string[]) {
  const keys = Object.keys(fields);
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE data_export_jobs SET ${keys.map(key => `${key} = ?`).join(', ')} WHERE id = ?${from ? ` AND status IN (${from.map(() => '?').join(', ')})` : ''}`,
    [...keys.map(key => fields[key]), jobId, ...from ?? []]);
  return result.affectedRows > 0;
}

/** A cancellation check that reads the row at most once a second. */
function cancelCheck(jobId: string) {
  let next = 0;
  return async () => {
    if (Date.now() < next) return;
    next = Date.now() + 1000;
    const [[row]] = await db.execute<ExportRow[]>('SELECT status, cancel_requested FROM data_export_jobs WHERE id = ?', [jobId]);
    if (!row || row.status !== 'running' || Number(row.cancel_requested)) throw new CancelledError();
  };
}

async function runDataExportJob(jobId: string) {
  const [[job]] = await db.execute<ExportRow[]>('SELECT * FROM data_export_jobs WHERE id = ?', [jobId]);
  if (!job || !await updateJob(jobId, { status: 'running', phase: 'collecting', progress: 5, error: null }, ['queued'])) return;
  const dir = path.join(exportsRoot(), String(job.user_id));
  const [envelopePartial, inner, scratch] = workFiles(job);
  const final = finalFile(job);
  const checkCancelled = cancelCheck(jobId);
  try {
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    for (const folder of [exportsRoot(), dir]) await fs.promises.chmod(folder, 0o700);
    // Left by an earlier attempt of this job, which is not ready.
    await removeFiles([envelopePartial, inner, scratch, final]);
    await writeZip(exportEntries(job.user_id, sectionsOf(job.requested_sections), { providerCopies: Boolean(Number(job.provider_copies)), scratch }), inner, {
      checkCancelled,
      onEntry: count => count % 200 === 0 ? updateJob(jobId, { progress: Math.min(70, 5 + Math.floor(count / 200)) }, ['running']) : undefined,
    });
    await updateJob(jobId, { phase: 'encrypting', progress: 70 }, ['running']);
    const password = crypto.randomBytes(32).toString('base64url');
    let shown = 70;
    await writeEnvelope(inner, envelopePartial, { password, innerName: 'unihub-export.zip', readme: README, checkCancelled,
      onProgress: (processed, total) => {
        const progress = 70 + Math.floor((processed / Math.max(total, 1)) * 25);
        if (progress === shown) return;
        shown = progress;
        return updateJob(jobId, { progress }, ['running']);
      } });
    await fs.promises.rename(envelopePartial, final);
    const { size } = await fs.promises.stat(final);
    const now = new Date();
    // Ready only while still running: a cancel asked meanwhile ends it as cancelled.
    if (!await updateJob(jobId, { status: 'ready', phase: 'ready', progress: 100, file_path: final, file_size: size, password_ciphertext: encrypt(password),
      completed_at: UTC_SQL(now), expires_at: UTC_SQL(new Date(now.getTime() + KEEP_DAYS * 86400000)) }, ['running'])) throw new CancelledError();
  } catch (error) {
    const cancelled = error instanceof CancelledError;
    if (!cancelled) log.error('EXPORT', 'An export failed', error, { job: jobId });
    const ended = UTC_SQL(new Date());
    // A failed or cancelled job goes with the ready ones' rule: 7 days later.
    const settled = await updateJob(jobId, { status: cancelled ? 'cancelled' : 'failed', phase: cancelled ? 'cancelled' : 'failed', progress: 100,
      error: cancelled ? null : 'The export could not be made. Try again; if it fails again, ask your administrator to look at the server log.',
      completed_at: ended, expires_at: UTC_SQL(new Date(Date.now() + KEEP_DAYS * 86400000)) }, ['running', 'cancelling']).catch(() => false);
    // Not settled (the database is unreachable): the next start queues it again.
    await removeFiles(settled ? [envelopePartial, final] : [envelopePartial]);
  } finally {
    await removeFiles([inner, scratch]);
  }
}

async function pumpDataExportJobs() {
  if (workerRunning) { workerNeedsRun = true; return; }
  workerRunning = true;
  try {
    for (;;) {
      const [rows] = await db.execute<ExportRow[]>("SELECT id FROM data_export_jobs WHERE status = 'queued' ORDER BY created_at, id LIMIT 1");
      if (!rows.length) break;
      await runDataExportJob(rows[0].id);
    }
  } finally {
    workerRunning = false;
    if (workerNeedsRun) { workerNeedsRun = false; scheduleDataExportWorker(); }
  }
}

function scheduleDataExportWorker() {
  workerNeedsRun = true;
  if (workerRunning || workerScheduled) return;
  workerScheduled = true;
  setTimeout(() => {
    workerScheduled = false;
    workerNeedsRun = false;
    pumpDataExportJobs().catch(error => log.error('EXPORT', 'The export worker stopped', error));
  }, 20);
}

/** At the worker owner's start: a job the last process was making is made again, one asked to stop ends. */
async function resumePendingDataExportJobs({ schedule = true } = {}) {
  await db.execute(`UPDATE data_export_jobs SET status = 'cancelled', phase = 'cancelled', progress = 100, error = NULL,
    completed_at = UTC_TIMESTAMP(), expires_at = UTC_TIMESTAMP() + INTERVAL ${KEEP_DAYS} DAY
    WHERE status IN ('queued', 'running', 'cancelling') AND (cancel_requested = TRUE OR status = 'cancelling')`);
  await db.execute("UPDATE data_export_jobs SET status = 'queued', phase = 'queued', progress = 0, error = NULL WHERE status = 'running'");
  if (schedule) scheduleDataExportWorker();
}

async function startDataExportJob(userId: string, sections: readonly ExportSection[], providerCopies: boolean) {
  const id = crypto.randomUUID();
  // One export in progress per person: the insert happens only while none is.
  const [inserted] = await db.execute<ResultSetHeader>(`INSERT INTO data_export_jobs (id, user_id, status, phase, progress, requested_sections, provider_copies)
    SELECT ?, ?, 'queued', 'queued', 0, ?, ? FROM DUAL
    WHERE NOT EXISTS (SELECT 1 FROM data_export_jobs WHERE user_id = ? AND status IN ('queued', 'running', 'cancelling'))`,
  [id, userId, JSON.stringify(sections), providerCopies ? 1 : 0, userId]);
  if (!inserted.affectedRows) throw conflict('EXPORT_IN_PROGRESS', 'An export is already being made. Wait for it to finish, or stop it, before starting another.');
  scheduleDataExportWorker();
  return serializeJob((await getDataExportJob(userId, id))!, await currentLanguage());
}

async function listDataExportJobs(userId: string) {
  const [rows] = await db.execute<ExportRow[]>('SELECT * FROM data_export_jobs WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 25', [userId]);
  const lang = await currentLanguage();
  return rows.map(row => serializeJob(row, lang));
}

async function getDataExportJob(userId: string, jobId: string) {
  const [[row]] = await db.execute<ExportRow[]>('SELECT * FROM data_export_jobs WHERE id = ? AND user_id = ?', [jobId, userId]);
  return row || null;
}

const missing = () => notFound('EXPORT_NOT_FOUND', 'Export not found');

/** The export's password, once: then it is gone from the server. */
async function revealExportPassword(userId: string, jobId: string) {
  return withTransaction(async connection => {
    const [[row]] = await connection.execute<ExportRow[]>('SELECT status, password_ciphertext, password_revealed_at FROM data_export_jobs WHERE id = ? AND user_id = ? FOR UPDATE', [jobId, userId]);
    if (!row) throw missing();
    if (row.status !== 'ready') throw conflict('EXPORT_NOT_READY', 'The export is not ready');
    if (!row.password_ciphertext) throw new ApiError(410, 'EXPORT_PASSWORD_SHOWN', 'The password was shown once and is not kept. Delete this export and make a new one.');
    const password = decrypt(row.password_ciphertext);
    if (password === null) throw new Error('The export password does not open with this installation\'s key');
    await connection.execute('UPDATE data_export_jobs SET password_ciphertext = NULL, password_revealed_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ?', [jobId, userId]);
    return password;
  });
}

/**
 * The person's ready export to send (the export-archive ticket,
 * file-tickets.ts): only once its password was shown, without which the file
 * cannot be opened.
 */
async function exportArchiveFile(userId: string, jobId: string, executor: SqlExecutor = db) {
  const [[job]] = await executor.execute<ExportRow[]>('SELECT * FROM data_export_jobs WHERE id = ? AND user_id = ?', [jobId, userId]);
  if (!job) throw missing();
  if (job.status !== 'ready' || !job.file_path) throw conflict('EXPORT_NOT_READY', 'The export is not ready');
  if (!job.password_revealed_at) throw conflict('EXPORT_PASSWORD_UNSEEN', 'Show and save the password before the first download');
  const file = finalFile(job);
  if (path.resolve(job.file_path) !== file) throw missing();
  const { size } = await fs.promises.stat(file).catch(() => { throw missing(); });
  return { path: file, size, contentType: 'application/zip', filename: `unihub-export-${iso(job.completed_at)!.slice(0, 10)}.zip` };
}

async function markExportDownloaded(userId: string, jobId: string) {
  await db.execute('UPDATE data_export_jobs SET downloaded_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ?', [jobId, userId]);
}

/**
 * Deletes one of the person's exports that is not being made: the row, in
 * a transaction that `record` may write an audit entry in, then its files.
 */
async function deleteDataExportJob(userId: string, jobId: string, { record }: { record?: (connection: SqlExecutor) => Promise<void> } = {}) {
  const row = await withTransaction(async connection => {
    const [[found]] = await connection.execute<ExportRow[]>('SELECT id, user_id, status FROM data_export_jobs WHERE id = ? AND user_id = ? FOR UPDATE', [jobId, userId]);
    if (!found) throw missing();
    if (ACTIVE.includes(found.status)) throw conflict('EXPORT_RUNNING', 'Stop the export before deleting it');
    await connection.execute('DELETE FROM data_export_jobs WHERE id = ? AND user_id = ?', [jobId, userId]);
    if (record) await record(connection);
    return found;
  });
  await removeFiles([finalFile(row), ...workFiles(row)]);
}

async function cancelDataExportJob(userId: string, jobId: string) {
  const job = await getDataExportJob(userId, jobId);
  if (!job) throw missing();
  const now = UTC_SQL(new Date());
  const cancelled = await updateJob(jobId, { cancel_requested: 1, status: 'cancelled', phase: 'cancelled', progress: 100, completed_at: now,
    expires_at: UTC_SQL(new Date(Date.now() + KEEP_DAYS * 86400000)) }, ['queued'])
    || await updateJob(jobId, { cancel_requested: 1, status: 'cancelling', phase: 'cancelling' }, ['running', 'cancelling']);
  if (!cancelled) throw conflict('EXPORT_NOT_RUNNING', 'The export is not being made');
  return serializeJob((await getDataExportJob(userId, jobId))!, await currentLanguage());
}

/** Hourly (background-work.ts): exports whose time is up go, row first, then their files. */
async function removeExpiredExports() {
  const [rows] = await db.execute<ExportRow[]>(`SELECT id, user_id FROM data_export_jobs
    WHERE expires_at <= UTC_TIMESTAMP() AND status NOT IN ('queued', 'running', 'cancelling')`);
  for (const row of rows) {
    const [deleted] = await db.execute<ResultSetHeader>(`DELETE FROM data_export_jobs WHERE id = ? AND expires_at <= UTC_TIMESTAMP()
      AND status NOT IN ('queued', 'running', 'cancelling')`, [row.id]);
    if (deleted.affectedRows) await removeFiles([finalFile(row), ...workFiles(row)]);
  }
  return rows.length;
}

/** For an administrator: what a person's exports are, never their password. */
async function exportsOf(userId: string) {
  const [rows] = await db.execute<ExportRow[]>('SELECT * FROM data_export_jobs WHERE user_id = ? ORDER BY created_at DESC, id', [userId]);
  return rows.map(row => ({ id: row.id, status: row.status, file_size: row.file_size === null ? null : Number(row.file_size),
    created_at: iso(row.created_at)!, completed_at: iso(row.completed_at), expires_at: iso(row.expires_at) }));
}

export {
  KEEP_DAYS,
  exportsRoot,
  serializeJob,
  runDataExportJob,
  pumpDataExportJobs,
  scheduleDataExportWorker,
  resumePendingDataExportJobs,
  startDataExportJob,
  listDataExportJobs,
  getDataExportJob,
  revealExportPassword,
  exportArchiveFile,
  markExportDownloaded,
  deleteDataExportJob,
  cancelDataExportJob,
  removeExpiredExports,
  exportsOf,
};
