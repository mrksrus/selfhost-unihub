import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { recordLegacyFiles } from './legacy-personal-backups';

// Upgrade step 41: personal backups go, "Export my data" comes. No file is
// deleted: what the old job rows name is recorded first
// (legacy_personal_backups) for the administrator's clean-up. The restore
// jobs and archive keys go; data_export_jobs loses its rows and the backup
// columns and gains the export's; the five backup policies go, and when an
// administrator had set one, the rules change once for everyone.
// DDL commits on its own: each part is checked or harmless to run again.

type Executor = Pick<PoolConnection, 'execute' | 'query'>;
const BACKUP_POLICIES = ['backup.create', 'backup.restore', 'backup.delete', 'backup.download_mail', 'backup.server_retention_days'];

async function hasTable(connection: Executor, table: string) {
  const [rows] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
  return rows.length > 0;
}
async function hasColumn(connection: Executor, table: string, column: string) {
  const [rows] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, column]);
  return rows.length > 0;
}

async function removePersonalBackups(connection: Executor) {
  await connection.execute(`CREATE TABLE IF NOT EXISTS legacy_personal_backups (
    path_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    path TEXT NOT NULL,
    kind VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const oldExports = await hasColumn(connection, 'data_export_jobs', 'backup_uuid');
  const restores = await hasTable(connection, 'backup_restore_jobs');
  await recordLegacyFiles(connection, [...oldExports ? ['data_export_jobs' as const] : [], ...restores ? ['backup_restore_jobs' as const] : []]);
  await connection.execute('DROP TABLE IF EXISTS backup_archive_keys, backup_restore_jobs');
  if (oldExports) await connection.execute('DELETE FROM data_export_jobs');
  await connection.execute(`ALTER TABLE data_export_jobs
    DROP INDEX IF EXISTS idx_data_export_jobs_user_backup, DROP INDEX IF EXISTS idx_data_export_jobs_keep_until,
    DROP COLUMN IF EXISTS scope, DROP COLUMN IF EXISTS content_type, DROP COLUMN IF EXISTS encryption_enabled, DROP COLUMN IF EXISTS backup_uuid,
    DROP COLUMN IF EXISTS mail_account_id, DROP COLUMN IF EXISTS keep_until, DROP COLUMN IF EXISTS include_download_mail, DROP COLUMN IF EXISTS contents,
    ADD COLUMN IF NOT EXISTS password_ciphertext TEXT NULL, ADD COLUMN IF NOT EXISTS password_revealed_at DATETIME NULL,
    ADD COLUMN IF NOT EXISTS expires_at DATETIME NULL, ADD COLUMN IF NOT EXISTS provider_copies TINYINT(1) NOT NULL DEFAULT 0,
    ADD KEY IF NOT EXISTS idx_data_export_jobs_expires (expires_at)`);
  const [removed] = await connection.query<ResultSetHeader>('DELETE FROM setting_policies WHERE setting_key IN (?)', [BACKUP_POLICIES.map(key => `policy.${key}`)]);
  if (removed.affectedRows) {
    await connection.execute("INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES ('policy_revision', '0')");
    await connection.execute("UPDATE system_settings SET setting_value = CAST(setting_value AS UNSIGNED) + 1 WHERE setting_key = 'policy_revision'");
  }
}

async function verifyPersonalBackupsRemoved(connection: Executor) {
  for (const table of ['backup_archive_keys', 'backup_restore_jobs']) if (await hasTable(connection, table)) throw new Error(`Upgrade 41 left ${table}`);
}

export { removePersonalBackups, verifyPersonalBackupsRemoved };
