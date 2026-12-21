import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';

import crypto from 'node:crypto';
import { db } from '../state';
import { ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS, INSTANCE_BACKUP } from '../config';
import { conflict } from '../http/errors';
import { log } from '../log';
import { decrypt, encrypt, sealedWithCurrentKey, useRestoredKeys } from '../security/encryption';

// The rows of system_settings that hold the instance backup's secrets and
// the first run, read and written only here:
//  - instance_backup_key: the generated key, sealed with ENCRYPTION_KEY like
//    a mail password. INSTANCE_BACKUP_KEY (or its file) wins and then nothing
//    is generated. Shown once to an administrator (revealed_at), never again.
//  - restored_encryption_keys: the ENCRYPTION_KEYs of the installations a
//    restore came from (instance-restore.ts), sealed the same way; decrypt
//    tries them after the installation's own keys.
//  - first_run: 'open' only on a database this start created, until its
//    owner chooses, a second person or a stored file exists, or a restore
//    replaces it.
const KEY_SETTING = 'instance_backup_key';
const REVEALED_SETTING = 'instance_backup_key_revealed_at';
const RING_SETTING = 'restored_encryption_keys';
const FIRST_RUN_SETTING = 'first_run';

let generated: Buffer | null = null;
let config = INSTANCE_BACKUP;
let unreadableLogged = false;

/** Replaces the configuration read at start (tests). */
function useKeyConfig(next: typeof INSTANCE_BACKUP) {
  config = next;
}

/** The key backups are written with: the environment's, else the generated one once loaded. */
function instanceKey(): { key: Buffer; source: 'environment' | 'generated' } | null {
  if (config.key) return { key: config.key, source: 'environment' };
  return generated ? { key: generated, source: 'generated' } : null;
}

async function readSetting(key: string, executor: SqlExecutor = db) {
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [key]);
  return row ? String(row.setting_value) : null;
}

/** A sealed row opened; written again under the current key when only an older key or the ring opened it. */
async function openSealed(setting: string, sealed: string) {
  const clear = decrypt(sealed);
  if (clear !== null && !sealedWithCurrentKey(sealed)) {
    await db.execute('UPDATE system_settings SET setting_value = ? WHERE setting_key = ? AND setting_value = ?', [encrypt(clear), setting, sealed]);
  }
  return clear;
}

/** Loads the restored keys into decrypt; at every start, before anything decrypts. */
async function loadKeyRing() {
  const sealed = await readSetting(RING_SETTING);
  if (!sealed) return useRestoredKeys([]);
  const clear = await openSealed(RING_SETTING, sealed);
  if (clear === null) {
    log.error('INSTANCE BACKUP', 'The restored encryption keys cannot be opened with ENCRYPTION_KEY; values sealed by the earlier installation stay unreadable');
    return useRestoredKeys([]);
  }
  useRestoredKeys(JSON.parse(clear) as string[]);
}

/** The ring as stored: the keys a later backup carries besides the installation's own. */
async function restoredKeys(): Promise<string[]> {
  const sealed = await readSetting(RING_SETTING);
  const clear = sealed ? decrypt(sealed) : null;
  return clear ? JSON.parse(clear) as string[] : [];
}

/**
 * Stores the keys a restored backup carried, minus the installation's own, as
 * the ring (on the restore's connection; the next start loads it).
 */
async function storeRestoredKeys(executor: SqlExecutor, keys: readonly string[]) {
  const own = new Set([ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS].filter(Boolean));
  const ring = [...new Set(keys)].filter(key => key && !own.has(key));
  if (!ring.length) {
    await executor.execute('DELETE FROM system_settings WHERE setting_key = ?', [RING_SETTING]);
    return 0;
  }
  await executor.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
    ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [RING_SETTING, encrypt(JSON.stringify(ring))]);
  return ring.length;
}

// ── First run ─────────────────────────────────────────────────────────

/** Whether the first run is open: the row says so, its owner is still alone and nothing is stored. Ends it otherwise. */
async function firstRunOpen(executor: SqlExecutor = db) {
  if (await readSetting(FIRST_RUN_SETTING, executor) !== 'open') return false;
  const [[people]] = await executor.execute<RowDataPacket[]>('SELECT COUNT(*) AS count FROM users');
  if (Number(people.count) === 1 && !await holdsStoredFiles()) return true;
  await endFirstRun(executor);
  return false;
}

/** A stored file makes the restore here impossible (instance-restore.ts), so it ends the first run too. */
async function holdsStoredFiles() {
  // Typed by shape: database.ts loads this file, and the scripts' type check must not reach the backup modules.
  const { fileRoots } = require('./instance-backup') as { fileRoots(): { dir: string }[] };
  const { holdsFiles } = require('./instance-restore') as { holdsFiles(dir: string): Promise<boolean> };
  for (const root of fileRoots()) if (await holdsFiles(root.dir)) return true;
  return false;
}

async function endFirstRun(executor: SqlExecutor = db) {
  await executor.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, 'done')
    ON DUPLICATE KEY UPDATE setting_value = 'done'`, [FIRST_RUN_SETTING]);
}

/** Written once by the start that set the database up (or found it set up before 0.42). */
async function recordFirstRun(createdNow: boolean, executor: SqlExecutor = db) {
  await executor.execute('INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, ?)', [FIRST_RUN_SETTING, createdNow ? 'open' : 'done']);
}

// ── The generated key ─────────────────────────────────────────────────

/**
 * At the worker owner's start and from the schedule's tick: loads the stored
 * key, or makes one once the first run is over. Two processes at a handover
 * make one key: the insert loses to a row already there.
 */
async function ensureInstanceKey() {
  if (config.key) return instanceKey();
  let sealed = await readSetting(KEY_SETTING);
  if (!sealed) {
    if (await firstRunOpen()) return null;
    await db.execute('INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, ?)', [KEY_SETTING, encrypt(crypto.randomBytes(32).toString('base64'))]);
    sealed = await readSetting(KEY_SETTING);
  }
  const clear = sealed ? await openSealed(KEY_SETTING, sealed) : null;
  if (clear === null) {
    // The schedule's tick asks every minute: once per process is enough.
    if (!unreadableLogged) log.error('INSTANCE BACKUP', 'The stored instance backup key cannot be opened with ENCRYPTION_KEY; backups are off until it is replaced');
    unreadableLogged = true;
    generated = null;
    return null;
  }
  generated = Buffer.from(clear, 'base64');
  return instanceKey();
}

/** Locks the key's rows and refuses an environment key (the key is not the server's to show or change). */
async function lockKeyRows(executor: SqlExecutor) {
  if (config.key) throw conflict('INSTANCE_BACKUP_KEY_ENVIRONMENT', 'The key is set in the server\'s environment (INSTANCE_BACKUP_KEY); UniHub does not show or change it.');
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN (?, ?) FOR UPDATE', [KEY_SETTING, REVEALED_SETTING]);
  return new Map(rows.map(row => [String(row.setting_key), String(row.setting_value)]));
}

/**
 * After the route checked the administrator's password, on its transaction:
 * the key's text, once. 409 INSTANCE_BACKUP_KEY_SHOWN after that.
 */
async function revealInstanceKey(executor: SqlExecutor, adminId: string, req: AuthRequest | null) {
  const rows = await lockKeyRows(executor);
  const sealed = rows.get(KEY_SETTING);
  const clear = sealed ? decrypt(sealed) : null;
  if (!clear) throw conflict('INSTANCE_BACKUP_KEY_MISSING', 'There is no key yet; it is made when the first run is over.');
  if (rows.has(REVEALED_SETTING)) throw conflict('INSTANCE_BACKUP_KEY_SHOWN', 'The key was shown once and is not shown again. If it was not saved, replace it.');
  await executor.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)', [REVEALED_SETTING, new Date().toISOString()]);
  const { recordAudit } = require('./audit') as typeof import('./audit');
  await recordAudit({ action: 'admin.instance_backup_key_shown', actorId: adminId, req }, executor);
  return clear;
}

/**
 * A new generated key in place of the old one, shown in this answer and never
 * again. Backups already written keep needing the old key.
 */
async function replaceInstanceKey(executor: SqlExecutor, adminId: string, req: AuthRequest | null) {
  await lockKeyRows(executor);
  const clear = crypto.randomBytes(32).toString('base64');
  await executor.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?), (?, ?)
    ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [KEY_SETTING, encrypt(clear), REVEALED_SETTING, new Date().toISOString()]);
  const { recordAudit } = require('./audit') as typeof import('./audit');
  await recordAudit({ action: 'admin.instance_backup_key_replaced', actorId: adminId, req }, executor);
  return clear;
}

/** Takes a key the route's transaction committed into use. */
function useGeneratedKey(text: string) {
  generated = Buffer.from(text, 'base64');
}

async function keyShown() {
  return !!config.key || (await readSetting(REVEALED_SETTING)) !== null;
}

export {
  instanceKey,
  ensureInstanceKey,
  loadKeyRing,
  restoredKeys,
  storeRestoredKeys,
  revealInstanceKey,
  replaceInstanceKey,
  useGeneratedKey,
  useKeyConfig,
  keyShown,
  firstRunOpen,
  endFirstRun,
  recordFirstRun,
};
