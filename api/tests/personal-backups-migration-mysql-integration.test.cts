import type { RowDataPacket } from 'mysql2/promise';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');

// Upgrade 41 on a 0.41.1 database with personal backups: it deletes no file
// and records what the old job rows name; then the administrator's "Remove
// old personal backups" removes only those (and the upload spool), never
// through a link or outside its root, counts what it leaves, and is on the
// record. Real files in a temporary root, the real request handler, MariaDB.
const ROOT = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-legacy-backups-'));
const backups = path.join(ROOT, 'backups'), outside = path.join(ROOT, 'outside');
Object.assign(process.env, { BACKUP_ARCHIVES_ROOT: backups, DATA_EXPORT_ROOT: path.join(ROOT, 'exports') });
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

test('upgrade 41 keeps every old backup file and records it; the clean-up removes only those, inside its root', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 300000,
}, async t => {
  t.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
  const pool = await withTestDatabase(t, { migrate: false });
  const { runMigrations } = require('../dist/src/services/database-migrations') as typeof import('../src/services/database-migrations');
  const { MIGRATIONS } = require('../dist/src/services/database') as typeof import('../src/services/database');
  const { BASELINE } = require('../dist/src/services/database-baseline') as typeof import('../src/services/database-baseline');
  await runMigrations(pool, MIGRATIONS.filter(step => step.id <= 40), BASELINE);

  const id = () => crypto.randomUUID();
  const write = (file: string, bytes = 'synthetic backup bytes') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); return file; };
  const owner = id();
  await pool.execute("INSERT INTO users (id, email, password_hash) VALUES (?, 'old-backups@example.test', 'x')", [owner]);
  const [kept, linked, vanishing, elsewhere, restore] = [id(), id(), id(), id(), id()];
  const files = {
    archive: write(path.join(backups, owner, `${kept}.unihub-backup`)),
    partial: write(path.join(backups, owner, `${kept}.zip.partial`)),
    vanishing: write(path.join(backups, owner, `${vanishing}.zip`)),
    elsewhere: write(path.join(outside, 'named-outside.zip')),
    upload: write(path.join(backups, 'restores', owner, `${restore}.zip`)),
    work: write(path.join(backups, 'restores', 'work', restore, 'contacts.json')),
    spooled: write(path.join(backups, 'imports', `${id()}.zip`)),
    stray: write(path.join(backups, owner, 'notes.txt')),
    target: write(path.join(outside, 'secret.txt'), 'not a backup'),
  };
  const link = path.join(backups, owner, `${linked}.zip`);
  fs.symlinkSync(files.target, link);
  for (const [job, file] of [[kept, files.archive], [linked, null], [vanishing, null], [elsewhere, files.elsewhere]]) {
    await pool.execute("INSERT INTO data_export_jobs (id, user_id, status, file_path) VALUES (?, ?, 'ready', ?)", [job, owner, file]);
  }
  await pool.execute("INSERT INTO backup_restore_jobs (id, user_id, status, archive_path) VALUES (?, ?, 'completed', ?)", [restore, owner, files.upload]);
  await pool.execute("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.backup.create', 'allowed', 0), ('installation', '', 'policy.data.clear', 'forbidden', 0)");
  await pool.execute("INSERT INTO system_settings (setting_key, setting_value) VALUES ('policy_revision', '4') ON DUPLICATE KEY UPDATE setting_value = '4'");

  await runMigrations(pool, MIGRATIONS, BASELINE);
  for (const file of [...Object.values(files), link]) assert.ok(fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink(), `${file} is kept`);
  const recorded = async () => (await pool.query<RowDataPacket[]>('SELECT path, kind FROM legacy_personal_backups'))[0].map(row => [row.path, row.kind]).sort();
  assert.deepEqual(await recorded(), [
    [files.archive, 'file'], [files.partial, 'file'], [link, 'file'], [files.vanishing, 'file'], [files.upload, 'file'],
    [path.dirname(files.work), 'folder'], [files.elsewhere, 'file'],
  ].sort());
  const tables = (await pool.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'backup\\_%'"))[0];
  assert.deepEqual(tables, [], 'the restore jobs and archive keys are gone');
  assert.equal(Number((await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM data_export_jobs'))[0][0].n), 0);
  const columns = (await pool.query<RowDataPacket[]>("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'data_export_jobs'"))[0].map(row => row.name);
  assert.ok(['password_ciphertext', 'password_revealed_at', 'expires_at', 'provider_copies'].every(column => columns.includes(column)));
  assert.ok(!columns.includes('backup_uuid'));
  // The backup policies go, others stay, and the rules change once.
  assert.deepEqual((await pool.query<RowDataPacket[]>('SELECT setting_key FROM setting_policies'))[0].map(row => row.setting_key), ['policy.data.clear']);
  assert.equal((await pool.query<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'policy_revision'"))[0][0].setting_value, '5');

  // The administrator's clean-up, after a recorded file vanished on its own.
  fs.rmSync(files.vanishing);
  const { ids, clients, password } = await seedPeople(t, pool);
  const call = async (client: typeof clients.admin, method: string, url: string, body?: unknown, status = 200) => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body as FixtureValue;
  };
  assert.deepEqual(await call(clients.admin, 'GET', '/api/admin/personal-backups'), { files: 8, left: null });
  await call(clients.manager, 'GET', '/api/admin/personal-backups', undefined, 403);
  await call(clients.manager, 'POST', '/api/admin/personal-backups/remove', { current_password: password }, 403);
  await call(clients.admin, 'POST', '/api/admin/personal-backups/remove', { current_password: 'not-the-password' }, 403);
  assert.equal((await recorded()).length, 7, 'nothing removed without the password');

  const counts = await call(clients.admin, 'POST', '/api/admin/personal-backups/remove', { current_password: password });
  assert.deepEqual(counts, { removed: 5, gone: 1, refused: 2, failed: 0, left: 2 });
  for (const file of [files.archive, files.partial, files.upload, files.work, files.spooled]) assert.equal(fs.existsSync(file), false, `${file} removed`);
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'a link stays');
  assert.equal(fs.readFileSync(files.target, 'utf8'), 'not a backup', 'and what it points to is untouched');
  assert.ok(fs.existsSync(files.elsewhere), 'a file outside the root stays');
  assert.ok(fs.existsSync(files.stray), 'a file no row named stays');
  assert.deepEqual(fs.readdirSync(backups).sort(), [owner], 'emptied folders went');
  assert.deepEqual(await recorded(), []);
  const [[entry]] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'admin.personal_backups_removed'");
  assert.deepEqual([entry.actor_id, typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details], [ids.admin, counts]);

  // Again: nothing more to remove, the leftovers counted.
  assert.deepEqual(await call(clients.admin, 'POST', '/api/admin/personal-backups/remove', { current_password: password }), { removed: 0, gone: 0, refused: 0, failed: 0, left: 2 });
  assert.deepEqual(await call(clients.admin, 'GET', '/api/admin/personal-backups'), { files: 0, left: 2 });
});
