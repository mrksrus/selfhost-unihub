import type { Connection, ExecuteValues, RowDataPacket } from 'mysql2/promise';
import type { DatabaseConfig } from '../types';

import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import mysql from 'mysql2/promise';
import { LATEST_MIGRATION_ID } from './database';
import { fileRoots, spawnClient, INSTANCE_BACKUP_ROOTS } from './instance-backup';
import { readInstanceBackupHeader, scanInstanceBackup, type FileSink } from './instance-backup-format';
import { pauseMailRestore } from './backup-mail-engine';

// Restores an instance backup (instance-backup.ts) into an empty
// installation: the restore command (src/instance-restore.ts) runs it in the
// image, never the web. Two passes over the file:
//  1. read and check everything with the key, writing nothing
//  2. refuse a database with tables or file roots with files; then load the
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

interface RestoreOptions {
  file: string;
  key: Buffer;
  database: DatabaseConfig;
  /** Only pass 1. */
  verifyOnly?: boolean;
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

const inside = (child: string, parent: string) => {
  const relative = path.relative(parent, child);
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};

async function clearInstallationState(connection: Connection, run: { id: string; fileName: string; size: number; sha256: string }) {
  // A backup of 0.28 (upgrade step 25) has no devices yet; the next start's
  // upgrade adds the table, empty.
  const [devicesTable] = await connection.query<RowDataPacket[]>("SHOW TABLES LIKE 'devices'");
  // A backup from before 0.30 (upgrade step 27) has neither table.
  const [organisationTables] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('invites', 'login_attempts', 'sign_in_networks')");
  const present = new Set(organisationTables.map(row => String(row.name)));
  const statements: [string, ExecuteValues[]][] = [
    ['DELETE FROM sessions', []],
    // Devices with their settings (F5): every browser and app signs in again
    // and becomes a device of the restored installation.
    ...(devicesTable.length ? [['DELETE FROM devices', []] as [string, ExecuteValues[]]] : []),
    // Setup links are credentials and attempt budgets expire: the restored
    // installation starts without either; groups and their policies stay.
    ...(present.has('invites') ? [['DELETE FROM invites', []] as [string, ExecuteValues[]]] : []),
    ...(present.has('login_attempts') ? [['DELETE FROM login_attempts', []] as [string, ExecuteValues[]]] : []),
    // With the devices gone every sign-in is a new device: the networks go too
    // (a backup from before 0.41 has none), and the new-device rule waits a week.
    ...(present.has('sign_in_networks') ? [['DELETE FROM sign_in_networks', []] as [string, ExecuteValues[]]] : []),
    [`INSERT INTO system_settings (setting_key, setting_value) VALUES ('security_quiet_until', DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 7 DAY, '%Y-%m-%dT%H:%i:%sZ'))
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, []],
    ['DELETE FROM file_tickets', []],
    ['DELETE FROM two_factor_challenges', []],
    ['UPDATE mail_engine_accounts SET lease_owner = NULL, lease_until = NULL', []],
    ['UPDATE mail_engine_jobs SET lease_owner = NULL, lease_until = NULL', []],
    // Uploaded and staged restore archives are not in an instance backup.
    [`UPDATE backup_restore_jobs SET status = 'failed', phase = 'failed', archive_path = NULL, completed_at = UTC_TIMESTAMP(),
      error = 'This restore was interrupted by a restore of the whole installation; its archive was not part of that backup.'
      WHERE status NOT IN (${terminalRestoreStates.map(() => '?').join(', ')})`, terminalRestoreStates],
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
    // person (backup-mail-engine.ts): accounts paused until reconnected, engine
    // jobs paused, accepted moves, flags and deletions taken off the queue as
    // needing attention, so only a read-only check of the provider follows.
    const [owners] = await connection.query<RowDataPacket[]>('SELECT DISTINCT user_id FROM mail_accounts');
    for (const { user_id: userId } of owners) await pauseMailRestore(connection, String(userId));
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  }
}

async function restoreInstanceBackup({ file, key, database, verifyOnly = false, owner = null, print = () => {} }: RestoreOptions) {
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

  const roots = fileRoots();
  const connection = await connect(database);
  let wrote = false;
  try {
    if ((await tableNames(connection)).length) throw new Error(`The database ${database.database} is not empty. Restore into a new, empty database.`);
    for (const root of roots) {
      if (await holdsFiles(root.dir)) throw new Error(`${root.dir} holds files. Restore into an installation with empty storage.`);
    }

    print('Restoring the database and the files...');
    wrote = true;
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
    await scanInstanceBackup(file, key, INSTANCE_BACKUP_ROOTS, {
      skip: checked.changed,
      onDatabase: async buffer => {
        const { child, exited } = startLoad();
        if (!child.stdin!.write(buffer)) await Promise.race([once(child.stdin!, 'drain'), exited]);
      },
      onDatabaseEnd: finishLoad,
      onFile: async ({ root, path: relative }): Promise<FileSink> => {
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
    if (checked.header.backup_id !== manifest.backup_id) throw new Error('The file changed between the check and the restore.');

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
    return { verified: true as const, restored: true, manifest, tables };
  } catch (error) {
    if (wrote) {
      print('The restore failed; removing what it wrote...');
      await connection.query('SET FOREIGN_KEY_CHECKS = 0').catch(() => {});
      for (const name of await tableNames(connection).catch(() => [] as string[])) await connection.query(`DROP TABLE IF EXISTS ${connection.escapeId(name)}`).catch(() => {});
      for (const root of roots) await emptyRoot(root.dir).catch(() => {});
    }
    throw error;
  } finally {
    await connection.end().catch(() => {});
  }
}

export { restoreInstanceBackup };
export type { RestoreOptions };
