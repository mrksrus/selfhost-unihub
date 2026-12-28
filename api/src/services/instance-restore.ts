import type { Connection, ExecuteValues, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { DatabaseConfig } from '../types';

import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import mysql from 'mysql2/promise';
import { LATEST_MIGRATION_ID } from './database';
import { ENCRYPTION_KEY } from '../config';
import { backupFolder, fileRoots, spawnClient, INSTANCE_BACKUP_ROOTS } from './instance-backup';
import { readInstanceBackupHeader, scanInstanceBackup, type FileSink } from './instance-backup-format';
import { firstRunOpen, storeRestoredKeys } from './instance-backup-key';
import { syncAccountSql } from './instance-backup-scope';
import { ensureDefaultMailFoldersForUser } from './mail-folders';
import { forgetMissingLegacyFiles } from './legacy-personal-backups';

// Restores an instance backup (instance-backup.ts) into an empty
// installation: the restore command (src/instance-restore.ts), or the first
// run's restore (instance-restore-here.ts), which replaces the installation
// its owner has just started. Two passes over the file:
//  1. read and check everything with the key, writing nothing
//  2. refuse a database with tables or file roots with files (the first run:
//     anything but its owner alone with no stored file); then load the
//     dump with the mariadb client and write the files as they are read
// A failure in pass 2 drops the tables and removes the files it wrote (both
// were empty before), so the installation is empty again for another try.
// Then what belongs to the old installation's running life is cleared: its
// devices and sessions, download tickets, login challenges, worker leases and restores
// whose archive stayed behind. Provider work it had accepted is never
// replayed: mail accounts and their operations are paused as after an account
// restore, until each person reconnects; calendar moves, scheduled sends and
// queued provider deletions are retired. Users, their data, policies, the
// activity log and the push identity stay; the app's own start resumes
// interrupted jobs and runs the migrations of a backup from an older release.
// The keys the backup carries become the key ring (instance-backup-key.ts),
// sealed with this installation's ENCRYPTION_KEY. A backup that left mail out
// gets a repair pass first (repairScopedRestore).

interface RestoreOptions {
  file: string;
  key: Buffer;
  database: DatabaseConfig;
  /** Only pass 1. */
  verifyOnly?: boolean;
  /** The first run's restore: drop the fresh installation's tables, after checking again that it is one. */
  replaceFresh?: boolean;
  /** Owner of the written files when run as root in the image (UNIHUB_API_UID/GID). */
  owner?: { uid: number; gid: number } | null;
  print?: (line: string) => void;
}

const terminalRestoreStates = ['completed', 'failed', 'cancelled', 'expired'];

async function connect(database: DatabaseConfig): Promise<Connection> {
  return mysql.createConnection({ ...database, timezone: '+00:00', multipleStatements: false });
}

async function tableNames(connection: Connection) {
  const [rows] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()");
  return rows.map(row => String(row.name));
}

/** Whether a root holds a file (or anything but directories). */
async function holdsFiles(dir: string): Promise<boolean> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isDirectory()) return true;
    if (await holdsFiles(path.join(dir, entry.name))) return true;
  }
  return false;
}

/** Removes what is inside a root, never the root itself (it may be a mount). */
async function emptyRoot(dir: string) {
  const entries = await fs.promises.readdir(dir).catch(() => [] as string[]);
  for (const name of entries) await fs.promises.rm(path.join(dir, name), { recursive: true, force: true });
}

async function chownTree(dir: string, owner: { uid: number; gid: number }) {
  if (!fs.existsSync(dir)) return;
  await fs.promises.lchown(dir, owner.uid, owner.gid);
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) await chownTree(target, owner);
    else await fs.promises.lchown(target, owner.uid, owner.gid);
  }
}

/**
 * Restores what the live database would have had, had the left-out mail been
 * deleted, and joins the dump's three snapshots: every row whose parent is
 * missing goes (or loses the reference, where the key says SET NULL), until
 * nothing changes; kept mail in a folder the snapshot did not list gets its
 * folder; the accounts read again lose their coverage; a kept message whose
 * original was not copied is fetched again. References without a key are
 * counted, not changed.
 */
async function repairScopedRestore(connection: Connection, print: (line: string) => void) {
  const [columns] = await connection.query<RowDataPacket[]>(`SELECT k.TABLE_NAME AS child, k.CONSTRAINT_NAME AS name, k.COLUMN_NAME AS col,
      k.REFERENCED_TABLE_NAME AS parent, k.REFERENCED_COLUMN_NAME AS ref, r.DELETE_RULE AS rule
    FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r
      ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.TABLE_NAME = k.TABLE_NAME AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`);
  const keys = new Map<string, { child: string; parent: string; rule: string; cols: string[]; refs: string[] }>();
  for (const row of columns) {
    const id = `${row.child}.${row.name}`;
    if (!keys.has(id)) keys.set(id, { child: String(row.child), parent: String(row.parent), rule: String(row.rule), cols: [], refs: [] });
    keys.get(id)!.cols.push(String(row.col));
    keys.get(id)!.refs.push(String(row.ref));
  }
  const q = (name: string) => connection.escapeId(name);
  const changed: Record<string, number> = {};
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (let pass = true; pass;) {
      pass = false;
      for (const key of keys.values()) {
        const on = key.cols.map((col, i) => `p.${q(key.refs[i])} = c.${q(col)}`).join(' AND ');
        const orphan = `${key.cols.map(col => `c.${q(col)} IS NOT NULL`).join(' AND ')} AND p.${q(key.refs[0])} IS NULL`;
        const [result] = await connection.query<ResultSetHeader>(key.rule === 'SET NULL'
          ? `UPDATE ${q(key.child)} c LEFT JOIN ${q(key.parent)} p ON ${on} SET ${key.cols.map(col => `c.${q(col)} = NULL`).join(', ')} WHERE ${orphan}`
          : `DELETE c FROM ${q(key.child)} c LEFT JOIN ${q(key.parent)} p ON ${on} WHERE ${orphan}`);
        if (result.affectedRows) {
          pass = true;
          changed[key.child] = (changed[key.child] ?? 0) + result.affectedRows;
        }
      }
    }
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  const total = Object.values(changed).reduce((sum, count) => sum + count, 0);
  if (total) print(`Rows of left-out mail and of changes between the snapshots removed: ${Object.entries(changed).map(([table, count]) => `${table} ${count}`).join(', ')}.`);

  // A folder made while the backup ran, holding a kept message: listed again under its slug.
  const [lost] = await connection.query<RowDataPacket[]>(`SELECT e.user_id, e.folder, MIN(e.mail_account_id) AS account FROM emails e
    WHERE e.folder IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mail_folders f WHERE f.user_id = e.user_id AND f.slug = e.folder) GROUP BY e.user_id, e.folder`);
  let folders = 0;
  for (const row of lost) {
    await ensureDefaultMailFoldersForUser(String(row.user_id), connection as never);
    const [made] = await connection.execute<ResultSetHeader>(`INSERT IGNORE INTO mail_folders (id, user_id, mail_account_id, slug, display_name, is_system, position)
      SELECT UUID(), ?, ?, ?, ?, FALSE, COALESCE(MAX(position), 100) + 10 FROM mail_folders WHERE user_id = ?`, [row.user_id, row.account, row.folder, row.folder, row.user_id]);
    folders += made.affectedRows;
  }
  if (folders) print(`Folders recreated for kept mail: ${folders}.`);

  const count = async (sql: string) => Number((await connection.query<RowDataPacket[]>(sql))[0][0].count);
  const tasks = await count('SELECT COUNT(*) AS count FROM calendar_events v WHERE v.source_email_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM emails e WHERE e.id = v.source_email_id)');
  if (tasks) print(`Tasks made from a message that is not in the backup: ${tasks}; they keep the message's summary, and its link opens nothing until the message is downloaded again.`);
  const recovery = await count(`SELECT COUNT(*) AS count FROM mail_folder_recovery_items r
    WHERE NOT EXISTS (SELECT 1 FROM mail_folders f WHERE f.user_id = r.user_id AND f.slug = r.target_folder)`);
  if (recovery) print(`Mail of a removed folder waiting for a folder that is not in the backup: ${recovery}.`);

  // The Sync accounts, whose provider copies were left out, read every mailbox again.
  const [cursors] = await connection.execute<ResultSetHeader>(`DELETE FROM mail_engine_cursors WHERE ${syncAccountSql('mail_engine_cursors.mail_account_id')}`);
  const [originals] = await connection.query<RowDataPacket[]>(`SELECT id, raw_storage_path FROM emails
    WHERE raw_storage_path IS NOT NULL AND ${syncAccountSql('emails.mail_account_id')}`);
  const missing = [];
  for (const row of originals) if (!fs.existsSync(String(row.raw_storage_path))) missing.push(String(row.id));
  for (let at = 0; at < missing.length; at += 500) {
    const ids = missing.slice(at, at + 500);
    await connection.execute(`UPDATE emails SET content_state = 'queued', import_complete = FALSE WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  }
  print(`Mail the providers hold downloads again after the accounts reconnect (${cursors.affectedRows} mailbox positions reset${missing.length ? `, ${missing.length} kept messages fetched again` : ''}).`);
  return { changed, folders, tasks, recovery, missing: missing.length };
}

const inside = (child: string, parent: string) => {
  const relative = path.relative(parent, child);
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};

/**
 * The first run's check, again on the restore's own connection, and its
 * people dropped under the same table lock: no sign-up gets in between.
 */
async function dropFreshPeople(connection: Connection) {
  await connection.query('LOCK TABLES users WRITE, system_settings WRITE');
  try {
    if (!await firstRunOpen(connection)) throw new Error('This installation is no longer new: it has a second person, a stored file, or its first run is over.');
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    await connection.query('DROP TABLE users');
  } finally {
    await connection.query('UNLOCK TABLES');
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

async function dropTables(connection: Connection) {
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const name of await tableNames(connection)) await connection.query(`DROP TABLE IF EXISTS ${connection.escapeId(name)}`);
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');
}

// Every account of the person paused until it is reconnected, its engine
// jobs paused and accepted provider operations taken off the queue as
// needing attention: a restore can bring back local copies the server no
// longer has, and Sync must not remove them before the person confirms the
// account's policy again.
async function pauseMailRestore(connection: Connection, userId: string) {
  await connection.execute(`UPDATE mail_accounts SET is_active = FALSE, delete_emails_on_server = FALSE,
    server_delete_enabled_at = NULL, server_delete_grace_until = NULL, sync_policy_confirmed_at = NULL WHERE user_id = ?`, [userId]);
  await connection.execute(`UPDATE mail_engine_accounts SET generation = generation + 1,
    paused_reason = 'Restore requires provider identity revalidation',
    lease_owner = NULL, lease_until = NULL WHERE user_id = ?`, [userId]);
  await connection.execute(`UPDATE mail_engine_jobs SET state = 'paused', cancellation_requested = TRUE,
    lease_owner = NULL, lease_until = NULL, error = 'Restore requires provider identity revalidation'
    WHERE user_id = ? AND state IN ('queued','running','error')`, [userId]);
  await connection.execute(`UPDATE mail_writebacks SET state = 'needs_attention', status = 'conflict',
    is_current = FALSE,
    evidence_json = JSON_SET(COALESCE(evidence_json, JSON_OBJECT()), '$.restore_requires_revalidation', TRUE),
    error = 'Restore paused this accepted operation; verify provider identity and outcome before retrying'
    WHERE user_id = ? AND status <> 'done'
      AND (state IS NULL OR state NOT IN ('cancelled','superseded','rejected'))`, [userId]);
}

async function clearInstallationState(connection: Connection, run: { id: string; fileName: string; size: number; sha256: string }) {
  // A backup of 0.28 (upgrade step 25) has no devices yet; the next start's
  // upgrade adds the table, empty.
  const [devicesTable] = await connection.query<RowDataPacket[]>("SHOW TABLES LIKE 'devices'");
  // A backup from before 0.30 (upgrade step 27) has neither table.
  const [organisationTables] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('invites', 'login_attempts', 'sign_in_networks', 'backup_restore_jobs', 'legacy_personal_backups')");
  const present = new Set(organisationTables.map(row => String(row.name)));
  // A backup from before upgrade step 43 has no AI access tables.
  const [aiTables] = await connection.query<RowDataPacket[]>("SHOW TABLES LIKE 'ai_c%'");
  const aiPresent = new Set(aiTables.map(row => String(Object.values(row)[0])));
  const statements: [string, ExecuteValues[]][] = [
    ['DELETE FROM sessions', []],
    // AI connections and the clients they came from are credentials of the old installation.
    ...(aiPresent.has('ai_connections') ? [['DELETE FROM ai_connections', []] as [string, ExecuteValues[]]] : []),
    ...(aiPresent.has('ai_clients') ? [['DELETE FROM ai_clients', []] as [string, ExecuteValues[]]] : []),
    // Devices with their settings (F5): every browser and app signs in again
    // and becomes a device of the restored installation.
    ...(devicesTable.length ? [['DELETE FROM devices', []] as [string, ExecuteValues[]]] : []),
    // Setup links are credentials and attempt budgets expire: the restored
    // installation starts without either; groups and their policies stay.
    ...(present.has('invites') ? [['DELETE FROM invites', []] as [string, ExecuteValues[]]] : []),
    ...(present.has('login_attempts') ? [['DELETE FROM login_attempts', []] as [string, ExecuteValues[]]] : []),
    // With the devices gone every sign-in is a new device: the networks go too
    // (an older backup has none), and the new-device rule waits a week.
    ...(present.has('sign_in_networks') ? [['DELETE FROM sign_in_networks', []] as [string, ExecuteValues[]]] : []),
    [`INSERT INTO system_settings (setting_key, setting_value) VALUES ('security_quiet_until', DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 7 DAY, '%Y-%m-%dT%H:%i:%sZ'))
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, []],
    ['DELETE FROM file_tickets', []],
    // A restored installation is past its first run.
    ["INSERT INTO system_settings (setting_key, setting_value) VALUES ('first_run', 'done') ON DUPLICATE KEY UPDATE setting_value = 'done'", []],
    // Personal backup and export files are not in an instance backup.
    ['DELETE FROM data_export_jobs', []],
    ['DELETE FROM two_factor_challenges', []],
    ['UPDATE mail_engine_accounts SET lease_owner = NULL, lease_until = NULL', []],
    ['UPDATE mail_engine_jobs SET lease_owner = NULL, lease_until = NULL', []],
    // Uploaded and staged restore archives are not in an instance backup (one from before 0.42 has the table).
    ...present.has('backup_restore_jobs') ? [[`UPDATE backup_restore_jobs SET status = 'failed', phase = 'failed', archive_path = NULL, completed_at = UTC_TIMESTAMP(),
      error = 'This restore was interrupted by a restore of the whole installation; its archive was not part of that backup.'
      WHERE status NOT IN (${terminalRestoreStates.map(() => '?').join(', ')})`, terminalRestoreStates] as [string, ExecuteValues[]]] : [],
    // The run that wrote this backup was still running when its dump was
    // taken; it counts after every run the dump shows as succeeded.
    [`UPDATE instance_backups SET status = 'succeeded', file_name = ?, size_bytes = ?, sha256 = ?, finished_at = UTC_TIMESTAMP(),
      completion_seq = (SELECT seq FROM (SELECT COALESCE(MAX(completion_seq), 0) + 1 AS seq FROM instance_backups) AS next)
      WHERE id = ? AND status = 'running'`, [run.fileName, run.size, run.sha256, run.id]],
    ["UPDATE instance_backups SET status = 'failed', error = 'The server stopped during the backup.', finished_at = UTC_TIMESTAMP() WHERE status = 'running'", []],
    // Provider work the old installation still had to do is not replayed: it
    // may have been done, changed or cancelled after the dump. As after an
    // account restore (installation-class tables, data-inventory.ts):
    // a cross-calendar move's journal goes (the next sync shows a copy left
    // behind as an event of its own; nothing is deleted at the server) ...
    ['DELETE FROM calendar_event_moves', []],
    // ... a scheduled draft comes back unscheduled, and a send that had
    // started is 'unknown', which is never sent again ...
    ["DELETE FROM mail_scheduled_sends WHERE status = 'scheduled'", []],
    ["UPDATE mail_scheduled_sends SET status = 'unknown', last_error = 'Interrupted by a restore of the whole installation' WHERE status = 'sending'", []],
    // ... and queued deletions at the provider go; deletion is off until the
    // person confirms the account again, and its next pass queues afresh.
    ["DELETE FROM mail_server_messages WHERE delete_status = 'pending'", []],
  ];
  await connection.beginTransaction();
  try {
    for (const [sql, values] of statements) await connection.execute(sql, values);
    // The account restore's policy for accepted mail operations, for every
    // person (pauseMailRestore): accounts paused until reconnected, engine
    // jobs paused, accepted moves, flags and deletions taken off the queue as
    // needing attention, so only a read-only check of the provider follows.
    const [owners] = await connection.query<RowDataPacket[]>('SELECT DISTINCT user_id FROM mail_accounts');
    for (const { user_id: userId } of owners) await pauseMailRestore(connection, String(userId));
    // The old server's backups: only those whose file is in this server's folder are still kept.
    const [kept] = await connection.query<RowDataPacket[]>("SELECT id, file_name FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL");
    for (const row of kept) {
      if (!row.file_name || !fs.existsSync(path.join(backupFolder(), String(row.file_name)))) await connection.execute('UPDATE instance_backups SET removed_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
    }
    if (present.has('legacy_personal_backups')) await forgetMissingLegacyFiles(connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  }
}

async function restoreInstanceBackup({ file, key, database, verifyOnly = false, replaceFresh = false, owner = null, print = () => {} }: RestoreOptions) {
  const header = await readInstanceBackupHeader(file);
  print(`Backup ${header.backup_id} of ${header.created_at}, UniHub ${header.app_version} (upgrade step ${header.migration_id}), key ${header.key_fingerprint}.`);
  if (header.migration_id > LATEST_MIGRATION_ID) {
    throw new Error(`This backup comes from a newer UniHub (upgrade step ${header.migration_id}; this one knows ${LATEST_MIGRATION_ID}). Restore it with that release or a later one.`);
  }

  print('Checking the whole file with the key...');
  const checked = await scanInstanceBackup(file, key, INSTANCE_BACKUP_ROOTS);
  const { manifest } = checked;
  const tableCount = Object.keys(manifest.database.tables).length;
  print(`Checked: the database (${tableCount} tables, ${manifest.database.bytes} bytes of SQL) and ${manifest.files.count} files (${manifest.files.bytes} bytes).`);
  if (checked.changed.size) print(`${checked.changed.size} files changed while they were copied; they are left out.`);
  if (verifyOnly) return { verified: true as const, restored: false, manifest, tables: null };
  // The keys are sealed with this installation's key: without one the stored passwords would be lost.
  if (checked.keys && !ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY is not set. Run the restore with the new installation\'s environment, which seals the backup\'s keys.');

  const roots = fileRoots();
  const connection = await connect(database);
  let wrote = false;
  try {
    if (!replaceFresh && (await tableNames(connection)).length) throw new Error(`The database ${database.database} is not empty. Restore into a new, empty database.`);
    for (const root of roots) {
      if (await holdsFiles(root.dir)) throw new Error(`${root.dir} holds files. Restore into an installation with empty storage.`);
    }

    print('Restoring the database and the files...');
    if (replaceFresh) await dropFreshPeople(connection);
    wrote = true;
    if (replaceFresh) await dropTables(connection);
    const realRoots = new Map<string, string>();
    const rootDir = (name: string) => roots.find(root => root.name === name)!.dir;
    let load: ReturnType<typeof spawnClient> | null = null;
    const startLoad = () => {
      load ??= spawnClient('mariadb', ['--binary-mode', '--default-character-set=utf8mb4', database.database], database, 'pipe');
      return load;
    };
    const finishLoad = async () => {
      const client = startLoad();
      client.child.stdin!.end();
      await client.exited;
    };
    const restored = await scanInstanceBackup(file, key, INSTANCE_BACKUP_ROOTS, {
      skip: checked.changed,
      onDatabase: async buffer => {
        const { child, exited } = startLoad();
        if (!child.stdin!.write(buffer)) await Promise.race([once(child.stdin!, 'drain'), exited]);
      },
      onDatabaseEnd: finishLoad,
      onFile: async ({ root, path: relative }): Promise<FileSink | null> => {
        // Personal backup archives of a backup made before 0.42 are not written back.
        if (root === 'backups') return null;
        const base = rootDir(root);
        if (!realRoots.has(root)) {
          await fs.promises.mkdir(base, { recursive: true });
          realRoots.set(root, await fs.promises.realpath(base));
        }
        const target = path.join(base, ...relative.split('/'));
        await fs.promises.mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
        // A directory the restore did not create cannot redirect a file outside its root.
        const parent = await fs.promises.realpath(path.dirname(target));
        if (parent !== realRoots.get(root) && !inside(parent, realRoots.get(root)!)) throw new Error(`A file of the backup would land outside ${base}.`);
        const handle = await fs.promises.open(target, 'wx', 0o640);
        return {
          write: async buffer => { let offset = 0; while (offset < buffer.length) offset += (await handle.write(buffer, offset)).bytesWritten; },
          end: () => handle.close(),
        };
      },
    });
    if (restored.header.backup_id !== checked.header.backup_id) throw new Error('The file changed between the check and the restore.');

    if (manifest.scope?.synced_mail === false) await repairScopedRestore(connection, print);
    const ring = checked.keys ? await storeRestoredKeys(connection, checked.keys) : 0;
    // A backup from before upgrade step 40 has no source column; its upgrade adds it.
    const [sourced] = await connection.query<RowDataPacket[]>("SHOW COLUMNS FROM audit_log WHERE Field = 'source'");
    await connection.execute(`INSERT INTO audit_log (actor_id, action, details${sourced.length ? ', source' : ''})
      VALUES (NULL, 'admin.instance_backup_restored', ?${sourced.length ? ", 'job'" : ''})`, [JSON.stringify({ backup: header.backup_id, file: path.basename(file) })]);

    await clearInstallationState(connection, { id: header.backup_id, fileName: path.basename(file), size: (await fs.promises.stat(file)).size, sha256: checked.sha256 });
    if (owner) for (const root of roots) await chownTree(root.dir, owner);

    const tables: Record<string, number> = {};
    for (const name of await tableNames(connection)) {
      const [[row]] = await connection.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM ${connection.escapeId(name)}`);
      tables[name] = Number(row.count);
    }
    const missing = Object.keys(manifest.database.tables).filter(name => !(name in tables));
    if (missing.length) throw new Error(`The restored database lacks ${missing.length} tables of the backup (${missing.slice(0, 5).join(', ')}).`);
    print(`Restored ${Object.keys(tables).length} tables and ${manifest.files.count - checked.changed.size} files.`);
    print('Mail accounts are paused: each person reconnects theirs, and nothing the old server still had to do at a provider is replayed.');
    if (ring) print('The old installation\'s ENCRYPTION_KEY is kept in the database, sealed with this one\'s: stored passwords and keys stay readable.');
    else if (!checked.keys) print('This backup does not carry its keys: start UniHub with the old installation\'s ENCRYPTION_KEY.');
    return { verified: true as const, restored: true, manifest, tables };
  } catch (error) {
    if (wrote) {
      print('The restore failed; removing what it wrote...');
      await dropTables(connection).catch(() => {});
      for (const root of roots) await emptyRoot(root.dir).catch(() => {});
    }
    throw error;
  } finally {
    await connection.end().catch(() => {});
  }
}

export { restoreInstanceBackup, holdsFiles };
export type { RestoreOptions };
