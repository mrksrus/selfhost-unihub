import type { RowDataPacket } from 'mysql2/promise';
import type { InstanceRestoreCandidate, InstanceRestoreOutcome, InstanceRestoreStatus } from '../contracts/instance-backup';

import fs from 'node:fs';
import path from 'node:path';
import { db } from '../state';
import { decodeKeyText } from '../config';
import { log } from '../log';
import { badRequest, conflict, forbidden } from '../http/errors';
import { LATEST_MIGRATION_ID } from './database';
import { getDatabaseConfig } from './database-config';
import { isWorkerOwner } from './worker-owner';
import { INSTANCE_BACKUP_NAME_PATTERN, backupFolder, fileRoots, stopInstanceBackup } from './instance-backup';
import { keyFingerprint, readInstanceBackupHeader } from './instance-backup-format';
import { ensureInstanceKey, endFirstRun, firstRunOpen } from './instance-backup-key';
import { holdsFiles, restoreInstanceBackup } from './instance-restore';

// The first run's restore (D267, D271): the owner of an installation started
// minutes ago, still alone and without a stored file, restores a backup from
// the backup folder instead of starting empty.
//  1. 'checking': the whole file is read and checked with the key while the
//     server keeps running; a wrong key or a damaged file changes nothing.
//  2. 'restoring': background work stops, every request but /health and
//     /api/version answers 503, the fresh installation's tables are dropped
//     and the backup is restored (instance-restore.ts checks the conditions
//     again on its own connection first).
//  3. The outcome goes to .last-restore.json in the backup folder and the
//     process exits; the container's restart policy starts the restored
//     installation, whose start runs the migrations of an older backup. After
//     a failure in step 2 the database is empty again: the next start is a
//     first start, and the outcome file says why.
// The key travels in the request body only: never logged, stored or audited.

const LOG = 'INSTANCE RESTORE';
const MARKER = '.last-restore.json';
const CANDIDATES_SHOWN = 50;

let state: { state: InstanceRestoreStatus['state']; error: string | null } = { state: 'idle', error: null };
let stopWork: () => void = () => {};
/** How the process ends after the restore (tests replace it). */
const afterRestore: { exit: () => void } = { exit: () => process.exit(0) };

/** app.ts hands over how to stop the background work of this process. */
function useBackgroundWorkStop(stop: () => void) { stopWork = stop; }

/** While true the request boundary answers 503 RESTORE_IN_PROGRESS. */
const restoreInProgress = () => state.state === 'restoring';

async function lastRestore(): Promise<InstanceRestoreOutcome | null> {
  const text = await fs.promises.readFile(path.join(backupFolder(), MARKER), 'utf8').catch(() => null);
  if (!text) return null;
  try {
    const outcome = JSON.parse(text) as Partial<InstanceRestoreOutcome>;
    return { ok: outcome.ok === true, file: String(outcome.file ?? ''), at: String(outcome.at ?? ''), error: outcome.error ? String(outcome.error) : null };
  } catch { return null; }
}

async function dismissLastRestore() {
  await fs.promises.rm(path.join(backupFolder(), MARKER), { force: true });
}

async function restoreCandidates(): Promise<InstanceRestoreCandidate[]> {
  const dir = backupFolder();
  // The name starts with the time it was made, so the newest sort last.
  const names = (await fs.promises.readdir(dir).catch(() => [] as string[])).filter(name => INSTANCE_BACKUP_NAME_PATTERN.test(name)).sort().reverse().slice(0, CANDIDATES_SHOWN);
  const candidates: InstanceRestoreCandidate[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const [header, stat] = await Promise.all([readInstanceBackupHeader(file).catch(() => null), fs.promises.stat(file).catch(() => null)]);
    if (!header || !stat?.isFile()) continue;
    candidates.push({ file_name: name, created_at: header.created_at, app_version: header.app_version, key_fingerprint: header.key_fingerprint,
      size_bytes: stat.size, restorable: header.migration_id <= LATEST_MIGRATION_ID });
  }
  return candidates;
}

/** The first run's conditions: the caller is the owner, alone, with no stored file, in the process that runs background work. */
async function assertFirstRun(userId: string) {
  const [[caller]] = await db.execute<RowDataPacket[]>('SELECT role FROM users WHERE id = ?', [userId]);
  if (caller?.role !== 'owner') throw forbidden('FORBIDDEN', 'Only the owner of a new installation can do this.');
  if (!await firstRunOpen()) throw conflict('FIRST_RUN_OVER', 'This installation is no longer new: a backup is restored here only on its first run. Use the restore command.');
}

async function restoreStatus(userId: string): Promise<InstanceRestoreStatus> {
  await assertFirstRun(userId);
  return { candidates: await restoreCandidates(), state: state.state, error: state.error, last_restore: await lastRestore() };
}

/** "Start with an empty installation": the first run ends and the backup key is made. */
async function finishFirstRun(userId: string) {
  await assertFirstRun(userId);
  await endFirstRun();
  await ensureInstanceKey();
}

/**
 * POST /api/admin/instance-backup/restore, after the route checked the
 * owner's password. Answers once the check has started.
 */
async function startRestoreHere({ fileName, keyText, userId }: { fileName: unknown; keyText: unknown; userId: string }) {
  // Taken before the first await: a second request in this process is refused.
  if (state.state === 'checking' || state.state === 'restoring') throw conflict('INSTANCE_RESTORE_RUNNING', 'A restore is already running.');
  state = { state: 'checking', error: null };
  try {
    await assertFirstRun(userId);
    if (!isWorkerOwner()) throw conflict('INSTANCE_RESTORE_NOT_READY', 'The server is starting its background work; try again in a minute.');
    for (const root of fileRoots()) {
      if (await holdsFiles(root.dir)) throw conflict('INSTANCE_RESTORE_NOT_EMPTY', 'This installation already holds stored files; restore into a new one with the restore command.');
    }
    if (typeof fileName !== 'string' || !INSTANCE_BACKUP_NAME_PATTERN.test(fileName)) throw badRequest('INSTANCE_RESTORE_FILE_INVALID', 'Choose a backup from the list.');
    const file = path.join(backupFolder(), fileName);
    const header = await readInstanceBackupHeader(file).catch(() => null);
    if (!header) throw badRequest('INSTANCE_RESTORE_FILE_INVALID', 'That backup cannot be read.');
    if (header.migration_id > LATEST_MIGRATION_ID) throw badRequest('INSTANCE_RESTORE_FILE_INVALID', 'That backup comes from a newer UniHub; update this installation first.');
    const key = typeof keyText === 'string' && keyText.length <= 1024 ? decodeKeyText(keyText) : null;
    if (!key || key.length < 32 || keyFingerprint(key) !== header.key_fingerprint) throw badRequest('INSTANCE_RESTORE_KEY_WRONG', 'This is not the key that backup was made with.');
    const database = getDatabaseConfig();
    if (!database) throw conflict('INSTANCE_RESTORE_NOT_READY', 'The database configuration is missing.');
    void run(file, key, database);
  } catch (error) {
    state = { state: 'idle', error: null };
    throw error;
  }
  return { candidates: await restoreCandidates(), state: state.state, error: null, last_restore: await lastRestore() };
}

async function run(file: string, key: Buffer, database: NonNullable<ReturnType<typeof getDatabaseConfig>>) {
  const print = (line: string) => log.info(LOG, line);
  try {
    await restoreInstanceBackup({ file, key, database, verifyOnly: true, print });
  } catch (error) {
    log.warn(LOG, 'The backup did not pass the check; nothing was changed', { file: path.basename(file) }, error);
    state = { state: 'failed', error: (error as Error).message };
    return;
  }
  state = { state: 'restoring', error: null };
  stopInstanceBackup();
  stopWork();
  let outcome: InstanceRestoreOutcome = { ok: true, file: path.basename(file), at: new Date().toISOString(), error: null };
  try {
    await restoreInstanceBackup({ file, key, database, replaceFresh: true, print });
    log.info(LOG, 'Restored; restarting', { file: outcome.file });
  } catch (error) {
    log.error(LOG, 'The restore failed; the installation starts empty again', error, { file: outcome.file });
    outcome = { ...outcome, ok: false, error: (error as Error).message };
  }
  await fs.promises.writeFile(path.join(backupFolder(), MARKER), JSON.stringify(outcome), { mode: 0o600 })
    .catch(error => log.error(LOG, 'Could not record the outcome of the restore', error));
  afterRestore.exit();
}

export { afterRestore, restoreInProgress, restoreStatus, startRestoreHere, finishFirstRun, lastRestore, dismissLastRestore, useBackgroundWorkStop };
