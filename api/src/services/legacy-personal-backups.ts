// The personal backups of releases before 0.42 and their restore staging,
// in the backup root (BACKUP_ARCHIVES_ROOT, default /app/uploads/backups):
//   <root>/<user>/<job>.zip, .zip.partial, .unihub-backup   archives (data_export_jobs)
//   <root>/restores/<user>/<job>.zip or .unihub-backup        uploaded archives (backup_restore_jobs)
//   <root>/restores/work/<job>/                               a restore's work folder
//   <root>/imports/<uuid>.zip                                 uploads being received
// The upgrade (personal-backups-migration.ts) deletes no file: it records the
// files its job rows name that exist (legacy_personal_backups) before it drops
// those rows. An administrator's "Remove old personal backups" then removes
// only those, and the spooled uploads by their exact name: each must lie
// inside a root after links are resolved and be a regular file (a work folder:
// a folder in restores/work), never a link. Emptied folders go with a
// non-recursive rmdir. Whatever else is there is counted and left; a removal
// that fails is counted, kept on the list and never stops the rest.
import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';
import type { PersonalBackupsRemoveResponse, PersonalBackupsStatus } from '../contracts/export';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../state';
import { log } from '../log';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';
import { assertCaller } from './caller-proof';

const DEFAULT_ROOT = '/app/uploads/backups';
const root = () => path.resolve(process.env.BACKUP_ARCHIVES_ROOT || DEFAULT_ROOT);
// Up to 0.28 uploads went to /app/uploads/backups/restores whatever the root was.
const roots = () => [...new Set([root(), DEFAULT_ROOT])];
const SPOOLED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/i;
const LEFTOVERS_KEY = 'legacy_backup_leftovers';

interface Candidate { path: string; kind: 'file' | 'folder' }
const inside = (child: string, parent: string) => child.startsWith(`${parent}${path.sep}`);

/** What the job rows of one table name, as files that exist now. */
async function candidatesOf(connection: SqlExecutor, table: 'data_export_jobs' | 'backup_restore_jobs') {
  const [rows] = await connection.query<RowDataPacket[]>(table === 'data_export_jobs'
    ? 'SELECT id, user_id, file_path AS named FROM data_export_jobs' : 'SELECT id, user_id, archive_path AS named FROM backup_restore_jobs');
  const found: Candidate[] = [];
  for (const row of rows) {
    const id = String(row.id);
    const named: Candidate[] = row.named ? [{ path: path.resolve(String(row.named)), kind: 'file' }] : [];
    if (table === 'data_export_jobs') {
      // The names every release gave an archive, also while it was written.
      for (const at of roots()) for (const ending of ['.zip', '.zip.partial', '.unihub-backup']) named.push({ path: path.join(at, String(row.user_id), `${id}${ending}`), kind: 'file' });
    } else {
      for (const at of roots()) named.push({ path: path.join(at, 'restores', 'work', id), kind: 'folder' });
    }
    for (const candidate of named) if (await fs.promises.lstat(candidate.path).then(() => true, () => false)) found.push(candidate);
  }
  return found;
}

/** The upgrade's part: records what the rows of the personal backup tables still there name, before they go. */
async function recordLegacyFiles(connection: SqlExecutor, tables: readonly ('data_export_jobs' | 'backup_restore_jobs')[]) {
  for (const table of tables) {
    for (const candidate of await candidatesOf(connection, table)) {
      await connection.execute('INSERT IGNORE INTO legacy_personal_backups (path_hash, path, kind) VALUES (?, ?, ?)',
        [crypto.createHash('sha256').update(candidate.path).digest('hex'), candidate.path, candidate.kind]);
    }
  }
}

/** After a restore of the whole installation: the recorded files are the old server's, so those not on this one go from the list, and what its last removal left. */
async function forgetMissingLegacyFiles(connection: SqlExecutor) {
  const [rows] = await connection.query<RowDataPacket[]>('SELECT path_hash, path FROM legacy_personal_backups');
  for (const row of rows) {
    if (!fs.existsSync(String(row.path))) await connection.execute('DELETE FROM legacy_personal_backups WHERE path_hash = ?', [row.path_hash]);
  }
  await connection.execute('DELETE FROM system_settings WHERE setting_key = ?', [LEFTOVERS_KEY]);
}

const spooled = async () => {
  const folder = path.join(root(), 'imports');
  const names = await fs.promises.readdir(folder).catch(() => [] as string[]);
  return names.filter(name => SPOOLED.test(name)).map(name => path.join(folder, name));
};

/** Files and links under a folder, without following a link: what was left. */
async function countFiles(folder: string): Promise<number> {
  const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
  let count = 0;
  for (const entry of entries) count += entry.isDirectory() ? await countFiles(path.join(folder, entry.name)) : 1;
  return count;
}

async function personalBackupsStatus(executor: SqlExecutor = db): Promise<PersonalBackupsStatus> {
  const [[recorded]] = await executor.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM legacy_personal_backups');
  const [left] = await executor.query<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [LEFTOVERS_KEY]);
  return { files: Number(recorded.count) + (await spooled()).length, left: left.length ? Number(left[0].setting_value) : null };
}

/**
 * One recorded path, removed when it is still what was recorded: inside a
 * root once links are resolved, a regular file or a work folder, not a link.
 * 'gone' and 'refused' are final; 'failed' may be tried again.
 */
async function removeOne(candidate: Candidate): Promise<'removed' | 'gone' | 'refused' | 'failed'> {
  const target = path.resolve(candidate.path);
  const at = roots().find(dir => inside(target, dir));
  if (!at) return 'refused';
  let stat: fs.Stats;
  try { stat = await fs.promises.lstat(target); } catch { return 'gone'; }
  if (stat.isSymbolicLink()) return 'refused';
  try {
    const [real, realRoot] = await Promise.all([fs.promises.realpath(target), fs.promises.realpath(at)]);
    if (!inside(real, realRoot)) return 'refused';
    if (candidate.kind === 'file') {
      if (!stat.isFile()) return 'refused';
      await fs.promises.unlink(real);
    } else {
      if (!stat.isDirectory() || path.dirname(real) !== path.join(realRoot, 'restores', 'work')) return 'refused';
      // The job's own folder: rm does not follow a link inside it.
      await fs.promises.rm(real, { recursive: true });
    }
    return 'removed';
  } catch (error) {
    log.warn('BACKUP', 'An old personal backup file could not be removed', { path: target }, error);
    return 'failed';
  }
}

/**
 * POST /api/admin/personal-backups/remove, after the route checked the
 * administrator's password. Returns the counts, which the audit entry holds.
 */
async function removeLegacyPersonalBackups(adminId: string, req: AuthRequest | null): Promise<PersonalBackupsRemoveResponse> {
  const counts = { removed: 0, gone: 0, refused: 0, failed: 0, left: 0 };
  // Still an administrator with this password, signed in: nothing is removed otherwise.
  await withTransaction(connection => assertCaller(connection));
  const [rows] = await db.query<(RowDataPacket & Candidate & { path_hash: string })[]>('SELECT path_hash, path, kind FROM legacy_personal_backups');
  for (const row of rows) {
    const outcome = await removeOne(row);
    counts[outcome] += 1;
    if (outcome !== 'failed') await db.execute('DELETE FROM legacy_personal_backups WHERE path_hash = ?', [row.path_hash]);
  }
  for (const file of await spooled()) counts[await removeOne({ path: file, kind: 'file' })] += 1;
  // Emptied folders, deepest first; one that is not empty stays.
  const folders = new Set<string>();
  for (const at of roots()) {
    for (const row of rows) {
      const parent = path.dirname(path.resolve(row.path));
      if (inside(parent, at) && parent !== path.join(at, 'restores', 'work')) folders.add(parent);
    }
    for (const name of ['restores/work', 'imports', 'restores']) folders.add(path.join(at, name));
  }
  for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
    const stat = await fs.promises.lstat(folder).catch(() => null);
    if (stat?.isDirectory()) await fs.promises.rmdir(folder).catch(() => {});
  }
  for (const at of roots()) counts.left += await countFiles(at);
  await withTransaction(async connection => {
    await connection.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [LEFTOVERS_KEY, String(counts.left)]);
    await recordAudit({ action: 'admin.personal_backups_removed', actorId: adminId, req, details: counts }, connection);
  });
  return counts;
}

export { recordLegacyFiles, forgetMissingLegacyFiles, removeLegacyPersonalBackups, personalBackupsStatus };
