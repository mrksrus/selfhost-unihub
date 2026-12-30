import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { InstanceBackupRun, InstanceBackupStatus } from '../contracts/instance-backup';
import type { InstanceBackupConfig } from '../config';
import type { AuthRequest, DatabaseConfig, SqlExecutor } from '../types';

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import packageJson = require('../../package.json');
import { db } from '../state';
import { ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS, INSTANCE_BACKUP, INSTANCE_BACKUP_DEFAULT_DIR, INSTANCE_BACKUP_MAX_KEEP, mayBeSecretGeneration, readSecretFile, rememberSecretGeneration, secretGenerationNames } from '../config';
import { log } from '../log';
import { badRequest, conflict } from '../http/errors';
import { getDatabaseConfig } from './database-config';
import { fileRemovalGate } from './file-removal-gate';
import { attachmentsRoot, rawRoot } from './mail-storage';
import { RECORDINGS_ROOT } from './recordings';
import { photosRoot } from './contact-photos';
import { chatFilesRoot } from './chat-attachments';
import { isWorkerOwner } from './worker-owner';
import { ensureInstanceKey, firstRunOpen, instanceKey, keyShown, restoredKeys, useKeyConfig } from './instance-backup-key';
import { KEPT_MAIL_TABLES, keptByIdWhere, keptRowsWhere, leftOutFiles } from './instance-backup-scope';
import {
  EncryptedWriter, TarWriter, InstanceBackupFormatError, INSTANCE_BACKUP_PART_BYTES, keyFingerprint, scanInstanceBackup,
  type IndexLine, type InstanceBackupManifest,
} from './instance-backup-format';
import { msg, s } from '../i18n';
import { currentLanguage } from '../i18n/language';
import { trMaybe, type Lang } from '../i18n';

// The instance backup (D4, F10): a daily, encrypted copy of the installation,
// the database and the stored files, written by the worker owner to
// /app/uploads/instance-backups (or INSTANCE_BACKUP_DIR), never only to the
// container's own layer. By default mail the provider still holds is left out
// (instance-backup-scope.ts); an administrator can include it. The key is the
// environment's or the generated one (instance-backup-key.ts); a file is
// downloaded only through its own ticket after the administrator's password.
//
// A run, one at a time:
//  1. closes the file removal gate (file-removal-gate.ts), so a file whose row
//     is deleted after the dump stays until the copy has ended
//  2. streams mariadb-dump and then the files into the tar of
//     instance-backup-format.ts, encrypted as it is written, to
//     <name>.uhib.partial; nothing goes through /tmp. With mail left out the
//     dump is four runs, snapshots a moment apart that the restore's repair
//     pass joins
//  3. reads the whole file back with the key and checks every hash; only then
//     renames it to <name>.uhib and records the run as succeeded
//  4. removes the oldest succeeded backups beyond the kept count
// A failed or interrupted run removes its partial file and is never counted.
// In the file, never in its manifest: ENCRYPTION_KEY and the keys it
// replaced (keys.json), so the instance key alone restores everything. Not in
// it: JWT_SECRET, the instance key, uploads in progress,
// restore staging and spooled request bodies.

const LOG = 'INSTANCE BACKUP';
const EXTENSION = '.uhib';
const PARTIAL = '.partial';
// <UTC time>-<version>-<run id>: the run id makes each run's file its own.
const NAME_PATTERN = /^unihub-instance-\d{8}T\d{6}Z-[0-9A-Za-z.+-]{1,32}-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.uhib$/;
const MAX_RUN_MS = 12 * 60 * 60 * 1000;
const MIN_FREE_BYTES = 64 * 1024 * 1024;
const SPACE_CHECK_BYTES = 8 * 1024 * 1024;
const RUNS_SHOWN = 20;
const STDERR_BYTES = 4096;
const INDEX_FLUSH_BYTES = 1024 * 1024;
const LEFT_OUT = [
  'the keys: JWT_SECRET and the instance backup key',
  'personal backup archives and exports, the app log files',
  'uploads in progress, restore staging, spooled request bodies and partial files',
];
const LEFT_OUT_MAIL = 'Sync-mode mail the providers still hold, with its files: it downloads again after the accounts reconnect';
const SYNCED_MAIL_SETTING = 'instance_backup_synced_mail';
// What a run on the shared data volume leaves free beyond the backup itself: the installation keeps working.
const SHARED_DISK_RESERVE = { bytes: 1024 * 1024 * 1024, share: 0.05 };
const RESTORE_COMMAND = 'node /app/api/src/instance-restore.js --file <backup.uhib> --key-file <instance key file>';

class InstanceBackupError extends Error {}

// ── Configuration ─────────────────────────────────────────────────────

let config: InstanceBackupConfig = INSTANCE_BACKUP;

/** Replaces the configuration read at start (tests; the restore command). */
function useInstanceBackupConfig(next: InstanceBackupConfig) {
  config = next;
  useKeyConfig(next);
}

// ── Where backups go ──────────────────────────────────────────────────

/** The mount point a path lies on: the longest one in mountinfo above its real path; null when unknown. */
function mountedAt(dir: string, mountinfo: string | null) {
  if (mountinfo === null) return null;
  let real = path.resolve(dir);
  for (let probe = real; ; probe = path.dirname(probe)) {
    try { real = path.join(fs.realpathSync(probe), path.relative(probe, real)); break; } catch { if (probe === path.dirname(probe)) break; }
  }
  let best: string | null = null;
  for (const line of mountinfo.split('\n')) {
    const point = line.split(' ')[4]?.replace(/\\([0-7]{3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8)));
    if (point && inside(real, point) && (!best || point.length > best.length)) best = point;
  }
  return best;
}

let mountinfoOverride: string | null | undefined;
/** Tests: the mountinfo text the check reads (null: none to read). */
function useMountinfo(text: string | null | undefined) { mountinfoOverride = text; }
const readMountinfo = () => mountinfoOverride !== undefined ? mountinfoOverride : (() => {
  try { return fs.readFileSync('/proc/self/mountinfo', 'utf8'); } catch { return null; }
})();

type DestinationProblem = 'not_mounted' | 'not_writable' | 'missing';

/** Why backups cannot be written to the folder, and what only warns. */
function destinationState(settings = config): { problem: DestinationProblem | null; warning: string | null } {
  const stat = (() => { try { return fs.statSync(settings.dir); } catch { return null; } })();
  if (!stat?.isDirectory()) return { problem: 'missing', warning: null };
  try { fs.accessSync(settings.dir, fs.constants.W_OK); } catch { return { problem: 'not_writable', warning: null }; }
  const mount = mountedAt(settings.dir, readMountinfo());
  if (mount === null) return { problem: null, warning: s('UniHub cannot tell whether the backup folder is on a mounted volume; make sure it is not only inside the container.') };
  if (mount !== '/') return { problem: null, warning: null };
  if (settings.dirSource === 'default') return { problem: 'not_mounted', warning: null };
  return { problem: null, warning: s('INSTANCE_BACKUP_DIR is inside the container, not on a mounted volume: its backups are lost when the container is recreated.') };
}

const PROBLEMS: Record<DestinationProblem, string> = {
  not_mounted: s('Backups are off: /app/uploads is not a mounted volume, so a backup would be lost with the container. Mount storage at /app/uploads (see Installation).'),
  not_writable: s('Backups are off: the API user cannot write the backup folder.'),
  missing: s('Backups are off: the backup folder does not exist; is its volume mounted?'),
};

/** The key and the folder a run writes with, or why it cannot run. */
function runSettings(settings = config): { ok: true; settings: InstanceBackupConfig & { key: Buffer } } | { ok: false; reason: string } {
  if (settings.errors.length) return { ok: false, reason: String(msg`The instance backup is off: ${settings.errors.join('\n')}`) };
  const { problem } = destinationState(settings);
  if (problem) return { ok: false, reason: PROBLEMS[problem] };
  const key = instanceKey();
  if (!key) return { ok: false, reason: s('Backups are off until the first run is over: the key is made then.') };
  return { ok: true, settings: { ...settings, key: key.key } };
}

/** At the worker owner's start: the default folder exists, the API user's alone. */
async function prepareDestination(settings = config) {
  if (settings.dirSource !== 'default') return;
  await fs.promises.mkdir(settings.dir, { recursive: true, mode: 0o700 }).catch(error => log.warn(LOG, 'Could not create the backup folder', { dir: settings.dir }, error));
  await fs.promises.chmod(settings.dir, 0o700).catch(() => {});
}

/** The stored-file roots, by the name they have in a backup (as user-lifecycle.ts lists them). */
function fileRoots() {
  return [
    { name: 'attachments', dir: path.resolve(attachmentsRoot()) },
    { name: 'mail-raw', dir: path.resolve(rawRoot()) },
    { name: 'recordings', dir: path.resolve(RECORDINGS_ROOT) },
    { name: 'contact-photos', dir: path.resolve(photosRoot()) },
    { name: 'chat', dir: chatFilesRoot() },
  ];
}
// A backup without one of them (made before it existed) restores with that
// root empty. 'backups' (personal backup archives) is read from backups made
// before 0.42 and never written back.
const ROOT_NAMES = ['attachments', 'mail-raw', 'recordings', 'contact-photos', 'backups', 'chat'];

// What a backup leaves out of a root: only the work in progress of the app's
// own writers, by the exact names they give it, which a restore must not
// bring back. A stored file keeps any name a person gave it (an attachment
// called report.tmp is data), so nothing else is matched by its ending.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const TEMPORARY_FILES: Readonly<Record<string, { name: RegExp; depth?: readonly number[] }>> = {
  // mail-engine/content.ts publishRaw: <user>/<email>-<uuid>.eml.part, renamed when written.
  'mail-raw': { name: new RegExp(`^${UUID}-${UUID}\\.eml\\.part$`, 'i'), depth: [2] },
  // recordings.ts conversion: <final>.<uuid>.tmp.mp3 beside the recording.
  recordings: { name: new RegExp(`\\.${UUID}\\.tmp\\.mp3$`, 'i') },
  // contact-photos.ts writes: <user>/.<name>.<uuid>.tmp, a shared book's books/<book>/.<name>.<uuid>.tmp.
  'contact-photos': { name: new RegExp(`^\\..+\\.${UUID}\\.tmp$`, 'i'), depth: [2, 3] },
  // export-jobs.ts: <user>/<job>.zip.partial until the archive is complete.
  backups: { name: new RegExp(`^${UUID}\\.zip\\.partial$`, 'i'), depth: [2] },
};
// Directories that hold only work in progress: recording chunks being
// uploaded (recordings.ts), backup uploads being received (request-handler.ts
// imports) and uploaded restore archives with their work (backup-restore-jobs.ts).
// Files a finished account restore wrote stay in <root>/<user>/restores/<job>
// of the mail and recording roots and are data.
const TEMPORARY_DIRECTORIES: Readonly<Record<string, readonly string[]>> = {
  recordings: ['.tmp'],
  backups: ['imports', 'restores'],
};

function leftOut(root: string, segments: readonly string[], isDirectory: boolean) {
  const name = segments[segments.length - 1];
  if (isDirectory) return segments.length === 1 && (TEMPORARY_DIRECTORIES[root] ?? []).includes(name);
  const temporary = TEMPORARY_FILES[root];
  return !!temporary && (temporary.depth === undefined || temporary.depth.includes(segments.length)) && temporary.name.test(name);
}

function inside(child: string, parent: string) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// A path and the path it really is (symbolic links resolved), for a check
// that an alias must not pass.
function bothPaths(target: string) {
  const resolved = path.resolve(target);
  try { return [...new Set([resolved, fs.realpathSync(resolved)])]; } catch { return [resolved]; }
}

function storedDataDirs(withUploads = true) {
  return [...new Set([...withUploads ? ['/app/uploads'] : [], ...fileRoots().map(root => root.dir)].flatMap(bothPaths))];
}

/** The secret files the deployment names (every NAME_FILE that is set). */
function secretFiles(env: NodeJS.ProcessEnv = process.env) {
  return Object.entries(env).filter(([name, value]) => /_FILE$/.test(name) && !!value).map(([name, value]) => ({ name, path: value! }));
}

/**
 * Startup refusals the configuration alone cannot see: a destination inside
 * the stored data (only the default folder, beside the file roots, may be in
 * /app/uploads), and a secret file inside what the backup copies (the backup
 * must never carry a key, F10), also through a symbolic link.
 */
function instanceBackupSetupErrors(settings = config, env: NodeJS.ProcessEnv = process.env) {
  const errors: string[] = [];
  const data = storedDataDirs(path.resolve(settings.dir) !== INSTANCE_BACKUP_DEFAULT_DIR);
  if (bothPaths(settings.dir).some(dir => data.some(root => inside(dir, root) || inside(root, dir)))) {
    errors.push(settings.dirSource === 'default'
      ? String(msg`A storage root (one of the *_ROOT settings) contains ${settings.dir}, where backups go; move that root.`)
      : s('INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.'));
  }
  for (const secret of secretFiles(env)) {
    if (bothPaths(secret.path).some(file => data.some(root => inside(file, root)))) {
      errors.push(String(msg`${secret.name} (${secret.path}) is inside the stored files, which backups copy; keep secret files outside /app/uploads.`));
    }
  }
  return errors;
}

// Deployment secrets a misplaced mount could put in a root: the configured
// secret files, recognised by their content, and Compose's .env files, a
// name no writer of the app gives a stored file.
const DEPLOYMENT_FILE = /^\.env(\..*)?$/;
//
// Content, not the file: every generation of a secret file the process has
// seen (config.ts) is remembered by size and hash, so a stored file with the
// same bytes (a hard link, a copy, a second mount) is left out, also after
// the secret has been rotated away. A run samples the configured files at its
// start and its end and remembers both. A configured file that cannot be read
// at the start refuses the run; one that changed by the end makes the run not
// count (its new bytes may have been copied before they were known), and the
// next run, which knows them, leaves them out. What this cannot see is a
// generation that came and went within one run (DATA_RECOVERY.md).
const secretLabel = (secret: { name: string; path: string }) => `${secret.name} (${secret.path})`;

/** The configured secret files as they are now: file and content, remembered as generations. */
function sampleSecretFiles(env: NodeJS.ProcessEnv = process.env) {
  const sampled = new Map<string, string>();
  const unreadable: string[] = [];
  for (const secret of secretFiles(env)) {
    try {
      // Bounded and without blocking (config.ts): what is remembered is what was checked.
      const { bytes, dev, ino } = readSecretFile(secret.path);
      rememberSecretGeneration(secret.name, bytes);
      sampled.set(secretLabel(secret), `${dev}:${ino}:${bytes.length}:${crypto.createHash('sha256').update(bytes).digest('hex')}`);
    } catch {
      unreadable.push(secretLabel(secret));
    }
  }
  return { sampled, unreadable };
}

function sampleSecretsAtStart(env: NodeJS.ProcessEnv = process.env) {
  const { sampled, unreadable } = sampleSecretFiles(env);
  if (unreadable.length) {
    throw new InstanceBackupError(String(msg`The backup did not run: ${unreadable.join(', ')} cannot be checked now, so it cannot make sure a key stays out. Put the file back or restart without it.`));
  }
  return sampled;
}

/** The configured secret files that are another file or other bytes than at the run's start, or unreadable. */
function secretsChangedSince(start: ReadonlyMap<string, string>, env: NodeJS.ProcessEnv = process.env) {
  const { sampled } = sampleSecretFiles(env);
  return secretFiles(env).map(secretLabel).filter(label => sampled.get(label) !== start.get(label));
}

/** A run of a time-ordered id (UUID version 7): a later run has a larger id, also within one second. */
let lastIdMs = 0;
function timeOrderedId() {
  const ms = Math.max(Date.now(), lastIdMs + 1);
  lastIdMs = ms;
  const bytes = crypto.randomBytes(16);
  bytes.writeUIntBE(ms, 0, 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ── Runs ──────────────────────────────────────────────────────────────

interface RunRow extends RowDataPacket {
  id: string; trigger_kind: 'schedule' | 'manual'; actor_id: string | null; actor_email: string | null;
  status: 'running' | 'succeeded' | 'failed'; file_name: string | null; size_bytes: number | string | null; sha256: string | null;
  key_fingerprint: string | null; app_version: string; migration_id: number; error: string | null;
  started_at: Date | string; finished_at: Date | string | null; removed_at: Date | string | null; completion_seq: number | string | null;
  legacy_chat_copies: number | null;
}

const iso = (value: Date | string | null) => value === null ? null : new Date(value instanceof Date ? value : `${String(value).replace(' ', 'T')}Z`).toISOString();

function serializeRun(row: RunRow, lang: Lang = 'en'): InstanceBackupRun {
  const key = instanceKey();
  return {
    key_matches: !!key && row.key_fingerprint === keyFingerprint(key.key),
    downloadable: row.status === 'succeeded' && row.removed_at === null && !!row.file_name,
    id: row.id, trigger: row.trigger_kind, actor_email: row.actor_email ?? null, status: row.status, file_name: row.file_name,
    size_bytes: row.size_bytes === null ? null : Number(row.size_bytes), app_version: row.app_version, error: trMaybe(lang, row.error),
    started_at: iso(row.started_at)!, finished_at: iso(row.finished_at), legacy_chat_copies: row.legacy_chat_copies == null ? null : Number(row.legacy_chat_copies),
    removed: row.removed_at !== null,
  };
}

async function readRun(id: string) {
  const [[row]] = await db.execute<RunRow[]>(`SELECT b.*, u.email AS actor_email FROM instance_backups b
    LEFT JOIN users u ON u.id = b.actor_id WHERE b.id = ?`, [id]);
  return row ?? null;
}

const timestamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const appVersion = () => String((packageJson as { version?: string }).version || '0.0.0').replace(/[^0-9A-Za-z.+-]/g, '').slice(0, 32) || '0.0.0';

interface RunHooks {
  /** After the dump, before the files are copied (tests: a removal that must wait). */
  afterDump?: () => Promise<void>;
  /** Before each later dump of a backup without synced mail (tests: changes between the snapshots). */
  betweenDumps?: (index: number) => Promise<void>;
}

type Slot = { id: string; abort: AbortController; done: Promise<RunRow | null> };
let current: Slot | null = null;

/**
 * Frees the run slot `slot` holds. Every way out of a start or a run ends
 * here, after its last await. Right before, with no await in between, it
 * samples the secret files: they are remembered as they are when the run
 * ends, so bytes it may have copied stay out of the next run.
 */
function releaseSlot(slot: Slot) {
  if (current !== slot) return;
  try {
    // Names and paths only, never what a file holds; the run's outcome stands.
    const { unreadable } = sampleSecretFiles();
    if (unreadable.length) log.warn(LOG, 'Could not read secret files as the run ended; their current versions are not remembered', { run: slot.id, settings: unreadable });
  } catch (sampling) { log.error(LOG, 'Could not read the secret files at the end of a run', sampling, { run: slot.id }); }
  current = null;
}

/**
 * Starts a run and answers its row (status running) without waiting for it;
 * `done` settles with the finished row. Refused while a run is going on.
 */
async function startInstanceBackup({ trigger, day, actorId = null, hooks = {} }: { trigger: 'schedule' | 'manual'; /** A scheduled run's day. */ day?: Date; actorId?: string | null; hooks?: RunHooks }) {
  const ready = runSettings();
  if (!ready.ok) throw conflict('INSTANCE_BACKUP_OFF', ready.reason);
  const settings = ready.settings;
  if (current) throw conflict('INSTANCE_BACKUP_RUNNING', 'An instance backup is already running.');
  const id = timeOrderedId();
  const abort = new AbortController();
  const slot: Slot = { id, abort, done: Promise.resolve<RunRow | null>(null) };
  current = slot;
  let row: RunRow;
  try {
    const [migration] = await db.execute<RowDataPacket[]>('SELECT COALESCE(MAX(id), 0) AS id FROM schema_migrations');
    // The database keeps one run at a time even if a second process tried.
    const [inserted] = await db.execute<ResultSetHeader>(`INSERT INTO instance_backups (id, trigger_kind, actor_id, status, app_version, migration_id, key_fingerprint, started_at)
      SELECT ?, ?, ?, 'running', ?, ?, ?, UTC_TIMESTAMP() FROM DUAL
      WHERE NOT EXISTS (SELECT 1 FROM instance_backups WHERE status = 'running')`,
    [id, trigger, actorId, appVersion(), Number(migration[0]?.id) || 0, keyFingerprint(settings.key)]);
    if (!inserted.affectedRows) {
      releaseSlot(slot);
      throw conflict('INSTANCE_BACKUP_RUNNING', 'An instance backup is already running.');
    }
    if (day) await db.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [DAY_SETTING, `${id} ${day.toISOString().slice(0, 10)}`]);
    // The chat archive copies under the old encryption, counted now: during the run they only become fewer.
    // A database of an earlier step (restore tests of old schemas) has none to count.
    await db.execute('UPDATE instance_backups SET legacy_chat_copies = (SELECT COUNT(*) FROM chat_archive WHERE format = 1) WHERE id = ?', [id])
      .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ER_NO_SUCH_TABLE' && error.code !== 'ER_BAD_FIELD_ERROR') throw error; });
    const read = await readRun(id);
    if (!read) throw new InstanceBackupError('The new run could not be read back.');
    row = read;
  } catch (error) {
    if (current === slot) {
      // The row may exist (an insert whose answer was lost, a failed read):
      // it is marked failed, or, if that fails too, the next worker owner's
      // start does (recoverInterruptedInstanceBackups). The slot is free again.
      await db.execute(`UPDATE instance_backups SET status = 'failed', error = ?, finished_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'running'`,
        ['The backup could not start; the server log has the details.', id])
        .catch(mark => log.error(LOG, 'Could not record a run that could not start', mark, { run: id }));
      releaseSlot(slot);
    }
    throw error;
  }
  slot.done = execute(row, settings, abort.signal, hooks).finally(() => releaseSlot(slot));
  return { run: serializeRun(row), done: slot.done };
}

/** Runs a backup to its end (the schedule); answers the finished row. */
async function runInstanceBackup(options: Parameters<typeof startInstanceBackup>[0]) {
  return (await startInstanceBackup(options)).done;
}

/** Stops a running backup (shutdown, lost worker role); it is recorded as failed. */
function stopInstanceBackup() {
  current?.abort.abort(new InstanceBackupError('The backup stopped because the server stopped its background work.'));
}

function shownError(error: unknown) {
  if (error instanceof InstanceBackupError || error instanceof InstanceBackupFormatError) return error.message;
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'ENOSPC') return s('The destination ran out of space.');
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return s('The destination cannot be written by the API user.');
  if (code === 'ENOENT') return s('The destination disappeared during the backup.');
  return s('The backup failed; the server log has the details.');
}

async function execute(row: RunRow, settings: InstanceBackupConfig & { key: Buffer }, signal: AbortSignal, hooks: RunHooks) {
  const startedAt = Date.now();
  const name = `unihub-instance-${timestamp(new Date(iso(row.started_at)!))}-${row.app_version}-${row.id}${EXTENSION}`;
  const finalPath = path.join(settings.dir, name);
  const partialPath = finalPath + PARTIAL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new InstanceBackupError('The backup took longer than 12 hours and was stopped.')), MAX_RUN_MS);
  timer.unref?.();
  const onAbort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  log.info(LOG, 'Started', { run: row.id, trigger: row.trigger_kind });
  let published = false;
  try {
    const syncedMail = await includesSyncedMail();
    const reserve = await checkDestination(settings, syncedMail, controller.signal);
    // The setup checks of the start, again: secret files can have moved since.
    const refused = instanceBackupSetupErrors(settings);
    if (refused.length) throw new InstanceBackupError(String(msg`The backup did not run: ${refused.join('\n')}`));
    const secrets = sampleSecretsAtStart();
    const { bytes, sha256, manifest } = await writeBackup(partialPath, row, { ...settings, reserve }, controller.signal, hooks, syncedMail);
    // Counted only once the whole file reads back with the key.
    const verified = await scanInstanceBackup(partialPath, settings.key, ROOT_NAMES, { signal: controller.signal });
    if (verified.sha256 !== sha256 || verified.header.backup_id !== row.id) throw new InstanceBackupError('The backup did not read back as written.');
    controller.signal.throwIfAborted();
    // A secret rotated during the run has bytes the copy did not know to leave
    // out, perhaps reachable under the stored files: the run does not count,
    // and its end sample has taught the next run those bytes.
    const moved = secretsChangedSince(secrets);
    if (moved.length) {
      throw new InstanceBackupError(String(msg`The backup did not count: ${moved.join(', ')} changed during the run, so the copy may hold the new key. The next run tries again.`));
    }
    await publish(partialPath, finalPath, name);
    published = true;
    await fs.promises.rm(partialPath, { force: true });
    await syncDirectory(settings.dir);
    // Succeeded and what retention removes, in one transaction: the run
    // counts together with the removal of the oldest beyond the kept count.
    // The count kept as the administrator set it now, not at the start.
    const removing = await recordSuccess(row.id, { name, bytes, sha256, migrationId: manifest.migration_id }, await scheduleSettings());
    log.info(LOG, 'Succeeded', { run: row.id, bytes, files: manifest.files.count, seconds: Math.round((Date.now() - startedAt) / 1000) });
    await removeBackupFiles(settings.dir, removing);
  } catch (error) {
    const reason = controller.signal.aborted ? controller.signal.reason : error;
    log.error(LOG, 'Failed', reason, { run: row.id });
    await fs.promises.rm(partialPath, { force: true }).catch(cleanup => log.error(LOG, 'Could not remove a partial backup', cleanup, { run: row.id }));
    let failedRecorded = false;
    try {
      const [failed] = await db.execute<ResultSetHeader>(`UPDATE instance_backups SET status = 'failed', error = ?, finished_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'running'`,
        [shownError(reason), row.id]);
      failedRecorded = failed.affectedRows > 0;
    } catch (update) { log.error(LOG, 'Could not record a failed run', update, { run: row.id }); }
    // The file of a run that does not count goes too.
    if (published && failedRecorded) await fs.promises.rm(finalPath, { force: true }).catch(() => {});
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
  return readRun(row.id).catch(() => null);
}

// Filesystems without hard links (some NAS shares, FUSE mounts, FAT) answer
// a link with one of these.
const NO_HARD_LINKS = new Set(['EOPNOTSUPP', 'EPERM', 'ENOSYS']);

/**
 * Gives the finished file its name. A link refuses a name already taken,
 * unlike a rename. Where the destination has no hard links, the name is
 * checked to be free and then renamed to: two steps, not one. The run id in
 * the name keeps other runs off it; a writer other than UniHub creating the
 * name between the two would have its file replaced, which is why the
 * destination is UniHub's alone (DATA_RECOVERY.md).
 */
async function publish(partialPath: string, finalPath: string, name: string) {
  const taken = () => new InstanceBackupError(String(msg`${name} already exists in the backup folder; the backup does not replace it.`));
  try {
    await fs.promises.link(partialPath, finalPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw taken();
    if (!code || !NO_HARD_LINKS.has(code)) throw error;
    const free = await fs.promises.lstat(finalPath).then(() => false, (missing: NodeJS.ErrnoException) => {
      if (missing.code === 'ENOENT') return true;
      throw missing;
    });
    if (!free) throw taken();
    await fs.promises.rename(partialPath, finalPath);
  }
}

/** Refuses a run the backup folder has no room for; answers the space the run must leave free (writeBackup keeps to it). */
async function checkDestination(settings: InstanceBackupConfig, syncedMail: boolean, signal: AbortSignal) {
  const { problem } = destinationState(settings);
  if (problem) throw new InstanceBackupError(PROBLEMS[problem]);
  // A run needs about as much as the last one, or what it copies of the database and the stored files, whichever is more.
  // A last one from before the choice of synced mail changed held something else and says nothing.
  const [[last]] = await db.execute<RowDataPacket[]>(`SELECT size_bytes FROM instance_backups WHERE status = 'succeeded'
    AND started_at >= COALESCE((SELECT updated_at FROM system_settings WHERE setting_key = ?), started_at) ORDER BY completion_seq DESC LIMIT 1`, [SYNCED_MAIL_SETTING]);
  const [[size]] = await db.query<RowDataPacket[]>(`SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS bytes, COALESCE(SUM(IF(TABLE_NAME IN (?), DATA_LENGTH + INDEX_LENGTH, 0)), 0) AS mail
    FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`, [KEPT_MAIL_TABLES]);
  let database = Number(size.bytes);
  if (!syncedMail) {
    // Of the mail tables only the messages the run copies count: their texts, and 2 KiB for the rest of a row and what hangs on it.
    const [[mail]] = await db.query<RowDataPacket[]>(`SELECT COALESCE(SUM(2048 + COALESCE(LENGTH(body_text), 0) + COALESCE(LENGTH(body_html), 0)), 0) AS kept
      FROM emails WHERE ${keptRowsWhere('emails')}`);
    database += Number(mail.kept) - Number(size.mail);
  }
  let files = 0;
  for await (const { root, relative } of storedFiles(syncedMail, signal)) {
    files += (await fs.promises.lstat(path.join(root.dir, relative)).catch(() => null))?.size ?? 0;
  }
  const space = await fs.promises.statfs(settings.dir);
  // In the default folder the backups share the disk with the installation's data: it keeps room to work.
  const reserve = settings.dirSource === 'default' ? Math.max(SHARED_DISK_RESERVE.bytes, Number(space.blocks) * Number(space.bsize) * SHARED_DISK_RESERVE.share) : 0;
  const needed = Math.ceil(Math.max(Number(last?.size_bytes) || 0, database + files) * 1.1 + reserve) + MIN_FREE_BYTES;
  const free = Number(space.bavail) * Number(space.bsize);
  if (free < needed) throw new InstanceBackupError(String(reserve
    ? msg`Not enough free space in the backup folder: about ${Math.ceil(needed / 1048576)} MiB needed (with room left for the installation), ${Math.floor(free / 1048576)} MiB free. Nothing was written.`
    : msg`Not enough free space in the backup folder: about ${Math.ceil(needed / 1048576)} MiB needed, ${Math.floor(free / 1048576)} MiB free. Nothing was written.`));
  return reserve;
}

async function syncDirectory(dir: string) {
  const handle = await fs.promises.open(dir, 'r').catch(() => null);
  await handle?.sync().catch(() => {});
  await handle?.close().catch(() => {});
}

// ── Writing ───────────────────────────────────────────────────────────

function mariadbBinary(name: string) {
  // The image has the client tools on PATH; a host run (tests, tools/e2e) names their directory.
  const dir = process.env.UNIHUB_MARIADB_BIN_DIR;
  return dir ? path.join(dir, name) : name;
}

// The client reads no option files and gets a bare environment: the
// password in MYSQL_PWD (readable like the API's own environment, never on
// argv or on disk), nothing of the API's other secrets.
function clientEnvironment(database: DatabaseConfig) {
  return { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', MYSQL_PWD: database.password };
}

/** Spawns a MariaDB client tool with the API's connection; transport as the API's (no TLS). */
function spawnClient(tool: 'mariadb-dump' | 'mariadb', args: string[], database: DatabaseConfig, stdin: 'ignore' | 'pipe') {
  const connection = ['--no-defaults', `--host=${database.host}`, `--port=${database.port}`, `--user=${database.user}`, '--skip-ssl'];
  const child = spawn(mariadbBinary(tool), [...connection, ...args], { stdio: [stdin, 'pipe', 'pipe'], env: clientEnvironment(database) });
  // A client that exits early closes its pipes; its exit reports why.
  child.stdin?.on('error', () => {});
  let stderr = '';
  child.stderr!.on('data', (chunk: Buffer) => { if (stderr.length < STDERR_BYTES) stderr += chunk.toString('utf8').slice(0, STDERR_BYTES - stderr.length); });
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject((error as NodeJS.ErrnoException).code === 'ENOENT'
      ? new InstanceBackupError(String(msg`${tool} was not found; the image includes it (UNIHUB_MARIADB_BIN_DIR names it elsewhere).`)) : error));
    child.once('close', (code, signal) => {
      if (code === 0) return resolve();
      const detail = stderr.split('\n').map(line => line.trim()).filter(Boolean).pop()?.slice(0, 300);
      reject(new InstanceBackupError(String(msg`${tool} failed (${signal || `exit ${code}`})${detail ? `: ${detail}` : ''}`)));
    });
  });
  exited.catch(() => {});
  return { child, exited };
}

const SNAPSHOT = 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY';

/**
 * Runs `work` in a transaction (`begin`) on a connection of its own. A
 * failed one is rolled back before the connection goes back to the pool; a
 * connection whose rollback fails may still be inside the transaction, so it
 * is closed instead of handed to the next user of the pool.
 */
async function inTransaction<T>(begin: string, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await db.getConnection();
  let result: T;
  try {
    await connection.query(begin);
    result = await work(connection);
    await connection.query('COMMIT');
  } catch (error) {
    await connection.query('ROLLBACK').then(() => connection.release(), () => connection.destroy());
    throw error;
  }
  connection.release();
  return result;
}

const keptWhere = (table: string) => (KEPT_MAIL_TABLES as readonly string[]).includes(table) ? keptRowsWhere(table as typeof KEPT_MAIL_TABLES[number]).replace(/\s+/g, ' ') : null;

/** `work` in one transaction, after checking the route's caller under its locks (caller-proof.ts). */
async function inCallerTransaction<T>(work: (connection: PoolConnection) => Promise<T>) {
  return inTransaction('START TRANSACTION', async connection => {
    await (require('./caller-proof') as typeof import('./caller-proof')).assertCaller(connection);
    return work(connection);
  });
}

async function tableCounts(syncedMail: boolean) {
  return inTransaction(SNAPSHOT, async connection => {
    const [tables] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME");
    const counts: Record<string, number> = {};
    for (const { name } of tables) {
      const where = syncedMail ? null : keptWhere(name);
      const [[row]] = await connection.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM ${connection.escapeId(name)}${where ? ` WHERE ${where}` : ''}`);
      counts[name] = Number(row.count);
    }
    return counts;
  });
}

async function writeBackup(partialPath: string, row: RunRow, settings: { key: Buffer; dir: string; reserve: number }, signal: AbortSignal, hooks: RunHooks, syncedMail: boolean) {
  const database = getDatabaseConfig();
  if (!database) throw new InstanceBackupError('The database configuration is missing.');
  const handle = await fs.promises.open(partialPath, 'wx', 0o600);
  let closed = false;
  const reopen = fileRemovalGate.close();
  try {
    const createdAt = iso(row.started_at)!;
    const { writer, header } = await EncryptedWriter.create(handle, settings.key, {
      backup_id: row.id, created_at: createdAt, app_version: row.app_version, migration_id: Number(row.migration_id),
    });
    // With a reserve the disk is looked at again after at most SPACE_CHECK_BYTES written: the run stops before it writes into the reserve.
    let room = 0;
    const tar = new TarWriter(async buffer => {
      if (settings.reserve && buffer.length > room) {
        const space = await fs.promises.statfs(settings.dir);
        const free = Number(space.bavail) * Number(space.bsize) - settings.reserve;
        if (buffer.length > free) throw new InstanceBackupError('Not enough free space in the backup folder: the backup stopped before using the room left for the installation. Nothing was kept.');
        room = Math.min(free, SPACE_CHECK_BYTES);
      }
      room -= buffer.length;
      return writer.write(buffer);
    });

    // 1. The dump, in parts the tar can size: one snapshot, or with mail left
    //    out four runs appended in this order: the schema, the kept messages
    //    with their attachments and scores, their folder recovery rows, every
    //    other table's rows. The rows that mail hangs on
    //    (people, accounts, folders) come from the latest snapshot, so mail of
    //    an account deleted meanwhile is a row without its parent, which the
    //    restore removes (instance-restore.ts repairScopedRestore).
    const tables = await tableCounts(syncedMail);
    const common = ['--single-transaction', '--hex-blob', '--default-character-set=utf8mb4'];
    const rows = [...common, '--no-create-info', '--skip-triggers'];
    const dumps = syncedMail ? [[...common, '--routines', '--triggers', database.database]] : [
      [...common, '--no-data', '--routines', '--triggers', database.database],
      [...rows, `--where=${keptByIdWhere.replace(/\s+/g, ' ')}`, database.database, 'emails', 'email_attachments', 'mail_email_scores'],
      [...rows, `--where=${keptWhere('mail_folder_recovery_items')}`, database.database, 'mail_folder_recovery_items'],
      [...rows, ...KEPT_MAIL_TABLES.map(table => `--ignore-table=${database.database}.${table}`), database.database],
    ];
    const dbHash = crypto.createHash('sha256');
    let dbParts = 0, dbBytes = 0, part: Buffer[] = [], partBytes = 0;
    const flushPart = async () => {
      if (!partBytes) return;
      dbParts++;
      await tar.add(`db/${String(dbParts).padStart(6, '0')}.sql`, Buffer.concat(part, partBytes));
      part = []; partBytes = 0;
    };
    for (const [index, args] of dumps.entries()) {
      if (index) await hooks.betweenDumps?.(index);
      const dump = spawnClient('mariadb-dump', args, database, 'ignore');
      const kill = () => dump.child.kill('SIGTERM');
      signal.addEventListener('abort', kill, { once: true });
      try {
        for await (const chunk of dump.child.stdout! as AsyncIterable<Buffer>) {
          signal.throwIfAborted();
          dbHash.update(chunk);
          dbBytes += chunk.length;
          for (let offset = 0; offset < chunk.length;) {
            const take = Math.min(chunk.length - offset, INSTANCE_BACKUP_PART_BYTES - partBytes);
            part.push(chunk.subarray(offset, offset + take));
            partBytes += take;
            offset += take;
            if (partBytes === INSTANCE_BACKUP_PART_BYTES) await flushPart();
          }
        }
        await dump.exited;
      } finally {
        signal.removeEventListener('abort', kill);
        if (dump.child.exitCode === null) dump.child.kill('SIGTERM');
      }
      signal.throwIfAborted();
    }
    await flushPart();
    if (!dbParts) throw new InstanceBackupError('mariadb-dump wrote nothing.');
    await hooks.afterDump?.();

    // 2. The files, with their index.
    const indexHash = crypto.createHash('sha256');
    let indexParts = 0, index: string[] = [], indexBytes = 0, fileCount = 0, fileBytes = 0, changed = 0;
    const flushIndex = async () => {
      if (!index.length) return;
      const buffer = Buffer.from(index.join(''), 'utf8');
      indexParts++;
      indexHash.update(buffer);
      await tar.add(`index/${String(indexParts).padStart(6, '0')}.ndjson`, buffer);
      index = []; indexBytes = 0;
    };
    const roots = fileRoots();
    const skipped = { secrets: 0, mail: 0 };
    const secretNames = new Set<string>();
    for await (const { root, relative } of storedFiles(syncedMail, signal, skipped)) {
      const copied = await copyFile(tar, root, relative, signal);
      if (copied && 'secret' in copied) {
        skipped.secrets++;
        for (const name of copied.secret) secretNames.add(name);
        continue;
      }
      if (!copied) continue;
      const line: IndexLine = { r: root.name, p: relative, s: copied.size, h: copied.sha256, ...(copied.changed ? { c: 1 as const } : {}) };
      const text = `${JSON.stringify(line)}\n`;
      index.push(text);
      indexBytes += Buffer.byteLength(text);
      fileCount++;
      fileBytes += copied.size;
      if (copied.changed) changed++;
      if (indexBytes >= INDEX_FLUSH_BYTES) await flushIndex();
    }
    await flushIndex();
    await reopen();
    if (skipped.secrets) log.warn(LOG, 'Left deployment secret files found among the stored files out of the backup', { run: row.id, files: skipped.secrets, secrets: [...secretNames] });
    if (skipped.mail) log.info(LOG, 'Left the files of mail the providers hold out', { run: row.id, files: skipped.mail });

    // 3. The server's keys, so the instance key alone restores what they sealed.
    const keys = [...new Set([ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS, ...await restoredKeys()].filter((key): key is string => !!key))];
    await tar.add('keys.json', Buffer.from(JSON.stringify({ format: 'unihub-instance-backup-keys', version: 1, encryption_keys: keys }), 'utf8'));

    // 4. The manifest, then the end.
    const manifest: InstanceBackupManifest = {
      format: 'unihub-instance-backup-manifest', version: 1, backup_id: row.id, created_at: createdAt, app_version: header.app_version,
      migration_id: header.migration_id,
      database: { name: database.database, parts: dbParts, bytes: dbBytes, sha256: dbHash.digest('hex'), tables },
      files: { roots: roots.map(root => root.name), count: fileCount, bytes: fileBytes, changed, index_parts: indexParts, index_sha256: indexHash.digest('hex') },
      left_out: syncedMail ? LEFT_OUT : [LEFT_OUT_MAIL, ...LEFT_OUT],
      scope: { synced_mail: syncedMail },
      keys: true,
    };
    await tar.add('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'));
    await tar.finish();
    const sealed = await writer.end();
    await handle.sync();
    await handle.close();
    closed = true;
    return { ...sealed, manifest };
  } finally {
    await reopen();
    if (!closed) await handle.close().catch(() => {});
  }
}

/** The stored files a run copies; deployment secret files and, without synced mail, the files of the mail left out are skipped and counted. */
async function* storedFiles(syncedMail: boolean, signal: AbortSignal, skipped = { secrets: 0, mail: 0 }) {
  for (const root of fileRoots()) {
    // The walk finishes one person's directory before the next: their left-out files are read once.
    let person = null as { id: string; files: Set<string> } | null;
    for await (const relative of walk(root.name, root.dir, signal)) {
      if (DEPLOYMENT_FILE.test(path.basename(relative))) { skipped.secrets++; continue; }
      if (!syncedMail && (root.name === 'attachments' || root.name === 'mail-raw')) {
        const id = relative.split('/')[0];
        if (person?.id !== id) person = { id, files: new Set(await leftOutFiles(db, id, root.name)) };
        if (person.files.has(path.join(root.dir, relative))) { skipped.mail++; continue; }
      }
      yield { root, relative };
    }
  }
}

/** The files of a root, as paths relative to it; symbolic links and other non-files are left out. */
async function* walk(rootName: string, rootDir: string, signal: AbortSignal): AsyncGenerator<string> {
  const pending: string[][] = [[]];
  while (pending.length) {
    signal.throwIfAborted();
    const segments = pending.pop()!;
    const entries = await fs.promises.readdir(path.join(rootDir, ...segments), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    entries.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    for (const entry of entries) {
      const next = [...segments, entry.name];
      if (entry.isDirectory()) { if (!leftOut(rootName, next, true)) pending.push(next); continue; }
      if (entry.isFile() && !leftOut(rootName, next, false)) yield next.join('/');
    }
  }
}

/**
 * Copies one file into the tar. Its size is taken when it is opened; a file
 * that changes while it is read (stored files are written once, so this is
 * rare) is kept at that size and marked, and a restore leaves it out. A file
 * removed before it is opened is not needed: its row went before the dump.
 */
type Copied = { size: number; sha256: string; changed: boolean } | { secret: string[] } | null;

async function copyFile(tar: TarWriter, root: { name: string; dir: string }, relative: string, signal: AbortSignal): Promise<Copied> {
  const handle = await fs.promises.open(path.join(root.dir, relative), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ELOOP') return null;
    throw error;
  });
  if (!handle) return null;
  try {
    const before = await handle.stat();
    if (!before.isFile()) return null;
    const size = before.size;
    // A file the size of a secret generation is read and hashed before it is
    // copied (secrets are small, so this is cheap): the same bytes stay out.
    let prefetched: Buffer | null = null;
    if (mayBeSecretGeneration(size)) {
      const whole = Buffer.alloc(size);
      let at = 0;
      while (at < size) {
        const { bytesRead } = await handle.read(whole, at, size - at, at);
        if (!bytesRead) break;
        at += bytesRead;
      }
      const names = at === size ? secretGenerationNames(size, crypto.createHash('sha256').update(whole).digest('hex')) : null;
      if (names) return { secret: names };
      if (at === size) prefetched = whole;
    }
    const hash = crypto.createHash('sha256');
    await tar.begin(`files/${root.name}/${relative}`, size);
    let read = 0, changed = false;
    // A file read whole for its hash is copied from that read.
    if (prefetched) {
      hash.update(prefetched);
      await tar.data(prefetched);
      read = size;
    }
    const buffer = Buffer.allocUnsafe(read < size ? 1024 * 1024 : 0);
    while (read < size) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - read), read);
      if (!bytesRead) {
        // Shorter than when it was opened: fill up, so the tar stays whole.
        changed = true;
        const zeros = Buffer.alloc(size - read);
        hash.update(zeros);
        await tar.data(zeros);
        read = size;
        break;
      }
      const piece = Buffer.from(buffer.subarray(0, bytesRead));
      hash.update(piece);
      await tar.data(piece);
      read += bytesRead;
    }
    await tar.close(size);
    const after = await handle.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) changed = true;
    const sha256 = hash.digest('hex');
    // Bytes that became a secret's while they were copied are in the file now: the run fails.
    const names = mayBeSecretGeneration(size) ? secretGenerationNames(size, sha256) : null;
    if (names) throw new InstanceBackupError(String(msg`The backup did not count: a stored file became the content of ${names.join(', ')} while it was copied. The next run tries again.`));
    return { size, sha256, changed };
  } finally { await handle.close().catch(() => {}); }
}

// ── Retention, recovery, schedule, status ─────────────────────────────

// Newest first in the order the runs counted: a number given in the success
// transaction, never a time, since a clock set back (or a restart after it)
// would otherwise put a new backup behind an old one.
const KEPT_ORDER = 'ORDER BY completion_seq DESC';
// A backup that holds chat archive copies under the old encryption, or was made before they were counted.
const LEGACY = '(legacy_chat_copies IS NULL OR legacy_chat_copies > 0)';

/**
 * Marks the oldest succeeded backups beyond the kept count removed, on
 * `connection` inside its transaction, and answers their file names (their
 * files are removed after the commit).
 */
async function markBeyondKept(connection: SqlExecutor, keep: number) {
  const [rows] = await connection.execute<RunRow[]>(`SELECT id, file_name FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL
    ${KEPT_ORDER} FOR UPDATE`);
  const beyond = rows.slice(keep);
  for (const row of beyond) await connection.execute('UPDATE instance_backups SET removed_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
  return beyond.map(row => row.file_name).filter((name): name is string => !!name);
}

async function recordSuccess(id: string, file: { name: string; bytes: number; sha256: string; migrationId: number }, settings: { keep: number }) {
  return inTransaction('START TRANSACTION', async connection => {
    // One worker owner runs one backup at a time; the unique key refuses a number given twice.
    const [[next]] = await connection.execute<RowDataPacket[]>('SELECT COALESCE(MAX(completion_seq), 0) + 1 AS seq FROM instance_backups');
    await connection.execute(`UPDATE instance_backups SET status = 'succeeded', file_name = ?, size_bytes = ?, sha256 = ?, migration_id = ?, finished_at = UTC_TIMESTAMP(),
      completion_seq = ? WHERE id = ? AND status = 'running'`, [file.name, file.bytes, file.sha256, file.migrationId, next.seq, id]);
    return markBeyondKept(connection, settings.keep);
  });
}

async function removeBackupFiles(dir: string, names: readonly string[]) {
  let removed = 0;
  for (const name of names) {
    // A name this code did not write is never a path to remove.
    if (!NAME_PATTERN.test(name)) continue;
    await fs.promises.rm(path.join(dir, name), { force: true })
      .then(() => { removed++; }, error => log.error(LOG, 'Could not remove an old backup file; it stays as an orphan', error, { file: name }));
  }
  if (names.length) log.info(LOG, 'Removed backups beyond the kept count', { removed: names.length });
  return removed;
}

/** Removes the oldest succeeded backups beyond the kept count (a run does this as it succeeds). */
async function applyRetention(settings: { dir: string; keep: number } = config) {
  const removing = await inTransaction('START TRANSACTION', connection => markBeyondKept(connection, settings.keep));
  await removeBackupFiles(settings.dir, removing);
  return removing.length;
}

/**
 * POST /api/admin/instance-backup/remove-legacy, after the route checked the
 * administrator's password: removes the succeeded backups that hold chat
 * archive copies under the old encryption (or were made before they were
 * counted), all but the newest succeeded backup, which always stays. 409
 * INSTANCE_BACKUP_NOTHING_TO_REMOVE when there is none such.
 */
async function removeLegacyBackups(adminId: string, req: AuthRequest | null) {
  const settings = config;
  const { recordAudit } = require('./audit') as typeof import('./audit');
  const removing = await inTransaction('START TRANSACTION', async connection => {
    await (require('./caller-proof') as typeof import('./caller-proof')).assertCaller(connection);
    const [rows] = await connection.execute<RunRow[]>(`SELECT id, file_name, legacy_chat_copies FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL
      ${KEPT_ORDER} FOR UPDATE`);
    const legacy = rows.slice(1).filter(row => row.legacy_chat_copies === null || Number(row.legacy_chat_copies) > 0);
    if (!legacy.length) throw conflict('INSTANCE_BACKUP_NOTHING_TO_REMOVE', 'No backup but the newest holds chat history under the old encryption.');
    for (const row of legacy) await connection.execute('UPDATE instance_backups SET removed_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
    await recordAudit({ action: 'admin.instance_backup_legacy_removed', actorId: adminId, req, details: { backups: legacy.length } }, connection);
    return legacy.map(row => row.file_name).filter((name): name is string => !!name);
  });
  await removeBackupFiles(settings.dir, removing);
  return { removed: removing.length };
}

/**
 * At the worker owner's start: the folder and the key are ready, a run the
 * last process left running failed, and its partial file goes.
 */
async function recoverInterruptedInstanceBackups() {
  await prepareDestination();
  const { warning } = destinationState();
  if (warning) log.warn(LOG, warning, { dir: config.dir });
  await ensureInstanceKey();
  const [result] = await db.execute<ResultSetHeader>(`UPDATE instance_backups SET status = 'failed', finished_at = UTC_TIMESTAMP(),
    error = 'The server stopped during the backup.' WHERE status = 'running'`);
  const names = await fs.promises.readdir(config.dir).catch(() => [] as string[]);
  for (const name of names) {
    if (name.endsWith(EXTENSION + PARTIAL) && NAME_PATTERN.test(name.slice(0, -PARTIAL.length))) {
      await fs.promises.rm(path.join(config.dir, name), { force: true }).catch(error => log.error(LOG, 'Could not remove a partial backup', error));
    }
  }
  if (result.affectedRows) log.warn(LOG, 'Recorded interrupted runs as failed', { runs: result.affectedRows });
  return result.affectedRows;
}

/** The latest scheduled moment at or before now. */
function latestSlot(now: Date, timeUtc: string) {
  const [hours, minutes] = timeUtc.split(':').map(Number);
  const slot = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hours, minutes));
  if (slot > now) slot.setUTCDate(slot.getUTCDate() - 1);
  return slot;
}

// One scheduled run for each slot's UTC day: a slot is due while no scheduled
// run for its day succeeded or is running, so a time moved later after the
// day's run waits for tomorrow. A failed one is tried again until the next
// slot, for the same day, also when that is after midnight. The latest
// scheduled run's day is kept beside its id (DAY_SETTING): the time may have
// changed since, so its start alone does not tell.
const DAY_SETTING = 'instance_backup_day';
const RETRIES = 3;
const RETRY_GAP_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Administrators are told once no backup has succeeded for this long.
const OVERDUE_MS = 2 * DAY_MS;
interface ScheduledRun { failed: boolean; started: Date; finished: Date; /** The UTC day it is the backup of. */ day: Date }
const utcDay = (time: Date) => new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate()));

/** The first slot after `now` on a UTC day that has no backup yet (`done`: the latest day that has one). */
function nextRun(now: Date, timeUtc: string, done: Date | null = null) {
  const next = latestSlot(now, timeUtc);
  next.setUTCDate(next.getUTCDate() + 1);
  if (done && done >= utcDay(next)) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** The scheduled runs since the day of the latest slot, newest first: they decide when the next one is due. One far in the future is of a clock set back since. */
async function scheduledRuns(now: Date, timeUtc: string, executor: SqlExecutor = db): Promise<ScheduledRun[]> {
  const sqlTime = (time: Date) => time.toISOString().slice(0, 19).replace('T', ' ');
  const [rows] = await executor.execute<RunRow[]>("SELECT id, status, started_at, finished_at FROM instance_backups WHERE trigger_kind = 'schedule' AND started_at BETWEEN ? AND ? ORDER BY started_at DESC",
    [sqlTime(utcDay(latestSlot(now, timeUtc))), sqlTime(new Date(now.getTime() + DAY_MS))]);
  const [[latest]] = await executor.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [DAY_SETTING]);
  const [id, day] = String(latest?.setting_value ?? '').split(' ');
  return rows.map(row => {
    const started = new Date(iso(row.started_at)!);
    return { failed: row.status === 'failed', started, finished: new Date(iso(row.finished_at ?? row.started_at)!), day: row.id === id ? new Date(day) : utcDay(started) };
  });
}

/** The latest slot's run, when it is due and its day: at its time, or an hour after a failed run ended; null once it is done or was tried often enough. */
function slotDue(now: Date, timeUtc: string, runs: readonly ScheduledRun[]) {
  const slot = latestSlot(now, timeUtc);
  const [newest] = runs;
  let day = utcDay(slot);
  if (newest && newest.day >= day) {
    if (!newest.failed) return null;
    // A time moved later since that failure: its next try is still for its own day.
    day = newest.day;
  }
  if (runs.filter(run => run.started >= slot).length > RETRIES) return null;
  return { at: new Date(Math.max(slot.getTime(), ...runs.map(run => run.finished.getTime() + RETRY_GAP_MS))), day };
}

/** The run the page names as the next one: a failed one's next try, or the next slot. */
function nextScheduledRun(now: Date, timeUtc: string, runs: readonly ScheduledRun[]) {
  const retry = slotDue(now, timeUtc, runs)?.at;
  const next = nextRun(now, timeUtc, runs[0] && !runs[0].failed ? runs[0].day : null);
  return retry && retry > now && retry < next ? retry : next;
}

// ── The administrator's schedule ──────────────────────────────────────
// The time of the daily run (UTC) and how many backups are kept are
// installation settings (system_settings) an administrator changes on the
// page; INSTANCE_BACKUP_TIME and _KEEP, or the defaults 03:30 and 14, hold
// until then. The destination and the key stay in the environment (F10).
// The schedule's tick reads them every minute and a run reads the count when
// it succeeds, so a change needs no restart. A lower count removes the
// oldest backups at the next verified success, as the count always does.
// The daily run is on unless an administrator switched it off here.
// Whether mail the providers hold is included is saved with them.

const TIME_SETTING = 'instance_backup_time_utc';
const KEEP_SETTING = 'instance_backup_keep';
const SCHEDULED_SETTING = 'instance_backup_scheduled';
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface ScheduleSettings { timeUtc: string; keep: number; scheduled: boolean; source: 'admin' | 'environment' }

/** The schedule in force: the administrator's values, else the environment's (or the defaults). */
async function scheduleSettings(executor: SqlExecutor = db): Promise<ScheduleSettings> {
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN (?, ?, ?)', [TIME_SETTING, KEEP_SETTING, SCHEDULED_SETTING]);
  const stored = new Map(rows.map(row => [String(row.setting_key), String(row.setting_value)]));
  const time = stored.get(TIME_SETTING), keepText = stored.get(KEEP_SETTING), keep = Number(keepText);
  const timeOk = time !== undefined && TIME_PATTERN.test(time);
  const keepOk = keepText !== undefined && /^\d+$/.test(keepText) && keep >= 1 && keep <= INSTANCE_BACKUP_MAX_KEEP;
  return { timeUtc: timeOk ? time : config.timeUtc, keep: keepOk ? keep : config.keep, scheduled: stored.get(SCHEDULED_SETTING) !== 'off',
    source: timeOk || keepOk ? 'admin' : 'environment' };
}

async function includesSyncedMail(executor: SqlExecutor = db) {
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [SYNCED_MAIL_SETTING]);
  return row?.setting_value === 'on';
}

/**
 * PUT /api/admin/instance-backup/settings, after the route checked the
 * administrator's password: both values in one transaction with the
 * activity-log entry. Deletes nothing by itself.
 */
async function updateInstanceBackupSchedule(adminId: string, input: unknown, { req = null }: { req?: AuthRequest | null } = {}): Promise<InstanceBackupStatus> {
  const body = (input ?? {}) as { time_utc?: unknown; keep?: unknown; scheduled?: unknown; include_synced_mail?: unknown };
  if (typeof body.time_utc !== 'string' || !TIME_PATTERN.test(body.time_utc)) throw badRequest('INSTANCE_BACKUP_TIME_INVALID', 'The time must be HH:MM, 24-hour, in UTC.');
  if (!Number.isSafeInteger(body.keep) || (body.keep as number) < 1 || (body.keep as number) > INSTANCE_BACKUP_MAX_KEEP) {
    throw badRequest('INSTANCE_BACKUP_KEEP_INVALID', msg`Keep a whole number of backups from 1 to ${INSTANCE_BACKUP_MAX_KEEP}.`);
  }
  if (body.scheduled !== undefined && typeof body.scheduled !== 'boolean') throw badRequest('INSTANCE_BACKUP_SCHEDULED_INVALID', 'Turn the daily backup on or off with true or false.');
  if (body.include_synced_mail !== undefined && typeof body.include_synced_mail !== 'boolean') throw badRequest('INSTANCE_BACKUP_SYNCED_MAIL_INVALID', 'Include synced mail with true or false.');
  const { recordAudit } = require('./audit') as typeof import('./audit');
  await inTransaction('START TRANSACTION', async connection => {
    // Locked in a fixed order, so two administrators saving at once take turns.
    for (const key of [KEEP_SETTING, SCHEDULED_SETTING, SYNCED_MAIL_SETTING, TIME_SETTING]) await connection.execute('SELECT setting_value FROM system_settings WHERE setting_key = ? FOR UPDATE', [key]);
    // Then the administrator still as their route proved them (caller-proof.ts).
    await (require('./caller-proof') as typeof import('./caller-proof')).assertCaller(connection);
    const before = { ...await scheduleSettings(connection), syncedMail: await includesSyncedMail(connection) };
    const next = { timeUtc: body.time_utc as string, keep: body.keep as number, scheduled: typeof body.scheduled === 'boolean' ? body.scheduled : before.scheduled,
      syncedMail: typeof body.include_synced_mail === 'boolean' ? body.include_synced_mail : before.syncedMail };
    await connection.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?), (?, ?), (?, ?), (?, ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [TIME_SETTING, next.timeUtc, KEEP_SETTING, String(next.keep), SCHEDULED_SETTING, next.scheduled ? 'on' : 'off',
      SYNCED_MAIL_SETTING, next.syncedMail ? 'on' : 'off']);
    await recordAudit({ action: 'admin.instance_backup_settings_changed', actorId: adminId, req,
      details: { from_time_utc: before.timeUtc, time_utc: next.timeUtc, from_keep: before.keep, keep: next.keep, from_scheduled: before.scheduled, scheduled: next.scheduled,
        ...before.syncedMail !== next.syncedMail ? { from_include_synced_mail: before.syncedMail, include_synced_mail: next.syncedMail } : {} } }, connection);
  });
  return getInstanceBackupStatus();
}

/** The schedule's tick (background-work.ts): one scheduled run per day, also when the server was down at the time, and again after a failed one. */
async function runDueInstanceBackup(now = new Date()) {
  if (current || !isWorkerOwner()) return null;
  // The key is made once the first run is over, which may happen without a restart.
  if (!instanceKey()) await ensureInstanceKey();
  if (!runSettings().ok || await firstRunOpen()) return null;
  const schedule = await scheduleSettings();
  if (!schedule.scheduled) return null;
  const due = slotDue(now, schedule.timeUtc, await scheduledRuns(now, schedule.timeUtc));
  if (!due || due.at > now) return null;
  return runInstanceBackup({ trigger: 'schedule', day: due.day }).catch(error => {
    if ((error as { code?: string }).code !== 'INSTANCE_BACKUP_RUNNING') throw error;
    return null;
  });
}

/**
 * One snapshot of the instance backup: every row read in one consistent
 * read, and running while this process still has a run going (until its
 * retention has removed the old files) or the database shows one.
 */
async function getInstanceBackupStatus(now = new Date()): Promise<InstanceBackupStatus> {
  const lang = await currentLanguage();
  // Asked before the background work has made the folder and loaded the key (right after a start), the page would say "Off" until it is loaded again.
  if (!instanceKey()) { await prepareDestination(); await ensureInstanceKey(); }
  const on = runSettings().ok;
  const destinationNow = destinationState();
  const key = instanceKey();
  const active = current !== null;
  const schedule = await scheduleSettings();
  const [syncedMail, shown, firstRun, lastRestore] = await Promise.all([includesSyncedMail(), keyShown(), firstRunOpen(),
    (require('./instance-restore-here') as typeof import('./instance-restore-here')).lastRestore()]);
  const { rows, success, kept, runningRows, scheduled, setUpAt } = await inTransaction(SNAPSHOT, async connection => {
    const [runs] = await connection.execute<RunRow[]>(`SELECT b.*, u.email AS actor_email FROM instance_backups b LEFT JOIN users u ON u.id = b.actor_id
      ORDER BY b.started_at DESC, b.id DESC LIMIT ${RUNS_SHOWN}`);
    const [[latest]] = await connection.execute<RunRow[]>(`SELECT b.*, u.email AS actor_email FROM instance_backups b LEFT JOIN users u ON u.id = b.actor_id
      WHERE b.status = 'succeeded' ORDER BY b.completion_seq DESC LIMIT 1`);
    const [[keptRow]] = await connection.execute<RowDataPacket[]>(`SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes,
        COALESCE(SUM(${LEGACY} AND completion_seq < (SELECT MAX(completion_seq) FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL)), 0) AS legacy
      FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL`);
    const [[running]] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM instance_backups WHERE status = 'running'");
    const [[history]] = await connection.execute<RowDataPacket[]>('SELECT MIN(completed_at) AS at FROM schema_migrations');
    return { rows: runs, success: latest as RunRow | undefined, kept: keptRow, runningRows: running, scheduled: await scheduledRuns(now, schedule.timeUtc, connection),
      setUpAt: history.at as Date | string };
  });
  return {
    enabled: on,
    destination: config.dir,
    destination_source: config.dirSource,
    destination_problem: destinationNow.problem,
    destination_warning: trMaybe(lang, destinationNow.warning),
    key_source: key?.source ?? null,
    key_shown: shown,
    key_fingerprint: key ? keyFingerprint(key.key) : null,
    include_synced_mail: syncedMail,
    first_run: firstRun,
    last_restore: lastRestore,
    time_utc: schedule.timeUtc,
    keep: schedule.keep,
    scheduled: schedule.scheduled,
    schedule_source: schedule.source,
    schedule_defaults: { time_utc: config.timeUtc, keep: config.keep },
    next_run_at: on && schedule.scheduled && !firstRun ? nextScheduledRun(now, schedule.timeUtc, scheduled).toISOString() : null,
    // Never one yet: counted from the installation's first start.
    overdue: on && schedule.scheduled && !firstRun && now.getTime() - Date.parse(iso(success?.finished_at ?? setUpAt)!) > OVERDUE_MS,
    last_run: rows[0] ? serializeRun(rows[0], lang) : null,
    last_success: success ? serializeRun(success, lang) : null,
    kept: { count: Number(kept.count), bytes: Number(kept.bytes), legacy: Number(kept.legacy) },
    running: active || current !== null || Number(runningRows.count) > 0,
    runs: rows.map(row => serializeRun(row, lang)),
    restore_command: RESTORE_COMMAND,
  };
}

/**
 * A kept backup's file for its download ticket: the run succeeded, was not
 * removed, and its file is in the folder. null otherwise.
 */
async function backupFileForDownload(runId: string, executor: SqlExecutor = db) {
  const [[row]] = await executor.execute<RunRow[]>("SELECT file_name, size_bytes FROM instance_backups WHERE id = ? AND status = 'succeeded' AND removed_at IS NULL", [runId]);
  if (!row?.file_name || !NAME_PATTERN.test(row.file_name)) return null;
  const file = path.join(config.dir, row.file_name);
  const stat = await fs.promises.stat(file).catch(() => null);
  return stat?.isFile() ? { path: file, size: stat.size, filename: row.file_name, contentType: 'application/octet-stream' } : null;
}

/** The backup folder as configured (the in-app restore lists it). */
const backupFolder = () => config.dir;

export {
  NAME_PATTERN as INSTANCE_BACKUP_NAME_PATTERN,
  backupFileForDownload,
  backupFolder,
  inCallerTransaction,
  mountedAt,
  useMountinfo,
  destinationState,
  ROOT_NAMES as INSTANCE_BACKUP_ROOTS,
  RESTORE_COMMAND as INSTANCE_RESTORE_COMMAND,
  InstanceBackupError,
  fileRemovalGate,
  fileRoots,
  leftOut,
  sampleSecretFiles,
  useInstanceBackupConfig,
  instanceBackupSetupErrors,
  startInstanceBackup,
  runInstanceBackup,
  stopInstanceBackup,
  runDueInstanceBackup,
  scheduleSettings,
  updateInstanceBackupSchedule,
  recoverInterruptedInstanceBackups,
  applyRetention,
  removeLegacyBackups,
  getInstanceBackupStatus,
  latestSlot,
  nextRun,
  spawnClient,
};
