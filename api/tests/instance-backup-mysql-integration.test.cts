import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test,
// and the MariaDB client tools (mariadb-dump, mariadb): on PATH, in
// UNIHUB_MARIADB_BIN_DIR, or in scripts/local-db.sh's tarball.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
const net = require('node:net') as typeof import('node:net');

// The stored-file roots are read when the services load: point them at a
// scratch tree first (made by the test, so a skipped run leaves nothing).
// The dump connects like the app, through MYSQL_*.
const scratch = path.join(os.tmpdir(), `unihub-instance-backup-${crypto.randomUUID()}`);
const uploads = path.join(scratch, 'uploads');
const rootDirs = {
  attachments: path.join(uploads, 'attachments'), 'mail-raw': path.join(uploads, 'mail-raw'), recordings: path.join(uploads, 'recordings'),
  'contact-photos': path.join(uploads, 'contact-photos'), backups: path.join(uploads, 'backups'), chat: path.join(uploads, 'chat'),
};
Object.assign(process.env, {
  MAIL_ATTACHMENT_UPLOAD_ROOT: rootDirs.attachments, MAIL_RAW_STORAGE_ROOT: rootDirs['mail-raw'], RECORDINGS_ROOT: rootDirs.recordings,
  CONTACT_PHOTOS_ROOT: rootDirs['contact-photos'], BACKUP_ARCHIVES_ROOT: rootDirs.backups, CHAT_FILES_ROOT: rootDirs.chat, UPLOAD_SPOOL_ROOT: path.join(uploads, 'spool'),
  CONTACT_IMPORTS_ROOT: path.join(uploads, 'contacts', 'imports'),
});
if (process.env.MYSQL_TEST_HOST) {
  Object.assign(process.env, { MYSQL_HOST: process.env.MYSQL_TEST_HOST, MYSQL_PORT: process.env.MYSQL_TEST_PORT || '3306',
    MYSQL_DATABASE: process.env.MYSQL_TEST_DATABASE, MYSQL_USER: process.env.MYSQL_TEST_USER, MYSQL_PASSWORD: process.env.MYSQL_TEST_PASSWORD });
}
if (!process.env.UNIHUB_MARIADB_BIN_DIR && spawnSync('mariadb-dump', ['--version']).status !== 0) {
  const tarball = path.join(process.env.UNIHUB_DB_HOME || path.join(os.homedir(), '.local/opt/mariadb-11.8'), 'bin');
  if (fs.existsSync(path.join(tarball, 'mariadb-dump'))) process.env.UNIHUB_MARIADB_BIN_DIR = tarball;
}
const { withTestDatabase, startTestApi } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;

const sha = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
type RunOptions = Partial<Parameters<typeof import('../src/services/instance-backup').runInstanceBackup>[0]>;
const write = (file: string, content: string | Buffer) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); return file; };

test('the instance backup copies the installation, keeps only verified runs, refuses changed files and restores into an empty installation', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 900000,
}, async t => {
  fs.mkdirSync(scratch, { mode: 0o700 });
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const api = await startTestApi(t);
  const backup = require('../dist/src/services/instance-backup') as typeof import('../src/services/instance-backup');
  const format = require('../dist/src/services/instance-backup-format') as typeof import('../src/services/instance-backup-format');
  const { restoreInstanceBackup } = require('../dist/src/services/instance-restore') as typeof import('../src/services/instance-restore');
  const { getDatabaseConfig } = require('../dist/src/services/database-config') as typeof import('../src/services/database-config');
  const { main: restoreCommand } = require('../dist/src/instance-restore') as typeof import('../src/instance-restore');

  const destination = path.join(scratch, 'destination');
  fs.mkdirSync(destination);
  const key = crypto.randomBytes(32);
  // As Admin › Backups saves it, then saved again by a Windows editor.
  const keyFile = write(path.join(scratch, 'keys', 'instance.key'), `\uFEFFUniHub-Backup-Schlüssel\r\nFingerabdruck: 0123456789abcdef\r\nSchlüssel: ${key.toString('base64')}\r\n`);
  const settings = { dir: destination, dirSource: 'environment' as const, key, timeUtc: '03:30', keep: 2, errors: [] as string[] };

  // Three people: the admin, alex with data and files, blair.
  const password = 'synthetic-instance-backup-password';
  const passwordHash = await (require('bcryptjs') as typeof import('bcryptjs')).hash(password, 4);
  const users: Record<string, string> = {};
  for (const [name, role] of [['admin', 'admin'], ['alex', 'user'], ['blair', 'user']] as const) {
    users[name] = crypto.randomUUID();
    await pool.execute('INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)', [users[name], `${name}@example.test`, passwordHash, name, role]);
  }
  async function signIn(name: string) {
    const client = api.client();
    const reply = await client.request('POST', '/api/auth/signin', { email: `${name}@example.test`, password });
    assert.equal(reply.status, 200, String(reply.body.error));
    return client;
  }
  const admin = await signIn('admin'), alex = await signIn('alex');
  const contact = await alex.request('POST', '/api/contacts', { name: { given: 'Casey' }, emails: ['casey@example.test'] });
  assert.ok([200, 201].includes(contact.status), JSON.stringify(contact.body));
  // A contact photo through the real routes: its files are named by content and released after a commit.
  const sharp = require('sharp') as typeof import('sharp');
  const portrait = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#2050c0' } }).jpeg().toBuffer();
  const contactId = String((contact.body.contact as FixtureValue).id);
  const photoReply = await alex.request('PUT', `/api/contacts/${contactId}/photo`, portrait, { 'content-type': 'image/jpeg' });
  assert.equal(photoReply.status, 200, JSON.stringify(photoReply.body));
  const [[photoRow]] = await pool.query<RowDataPacket[]>('SELECT sha256, thumb_sha256 FROM contact_photos WHERE user_id = ?', [users.alex]);
  const photoFiles = [photoRow.sha256, photoRow.thumb_sha256].map(hash => path.join(rootDirs['contact-photos'], users.alex, `${hash}.jpg`));
  assert.ok(photoFiles.every(file => fs.existsSync(file)));

  // Provider work the installation had accepted: a move into Trash queued and
  // current with its engine job, provider deletion on with a deletion queued,
  // a scheduled send and one in progress, a calendar move half done.
  const mailAccount = crypto.randomUUID(), movedEmail = crypto.randomUUID(), move = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, sync_mode, is_active, delete_emails_on_server, sync_policy_confirmed_at)
    VALUES (?, ?, 'alex@example.test', 'custom', 'download', TRUE, TRUE, UTC_TIMESTAMP())`, [mailAccount, users.alex]);
  await (require('../dist/src/services/mail-folders') as typeof import('../src/services/mail-folders')).ensureDefaultMailFoldersForUser(users.alex, pool);
  await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder, remote_folder, remote_uid, remote_uidvalidity)
    VALUES (?, ?, ?, 'casey@example.test', '[]', 'inbox', 'INBOX', 7, 1)`, [movedEmail, users.alex, mailAccount]);
  await pool.execute(`INSERT INTO mail_writebacks (id, user_id, mail_account_id, email_id, action, target_value, base_value, target_folder, remote_folder,
      remote_uid, remote_uidvalidity, status, state, is_current, available_at)
    VALUES (?, ?, ?, ?, 'move', 'trash', 'inbox', 'trash', 'INBOX', 7, 1, 'pending', 'queued', TRUE, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 SECOND))`,
  [move, users.alex, mailAccount, movedEmail]);
  const engine = require('../dist/src/services/mail-engine/runtime') as typeof import('../src/services/mail-engine/runtime');
  await engine.enqueueJob({ userId: users.alex, accountId: mailAccount, operationId: move, kind: 'operation', priority: 0 }, pool);
  await pool.execute(`INSERT INTO mail_server_messages (user_id, mail_account_id, email_id, source_folder, imap_uid, imap_uidvalidity, delete_status)
    VALUES (?, ?, ?, 'INBOX', 7, 1, 'pending')`, [users.alex, mailAccount, movedEmail]);
  const sends: Record<string, string> = {};
  for (const status of ['scheduled', 'sending']) {
    const draft = crypto.randomUUID();
    sends[status] = draft;
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder, is_draft)
      VALUES (?, ?, ?, 'alex@example.test', '["casey@example.test"]', 'drafts', TRUE)`, [draft, users.alex, mailAccount]);
    await pool.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, status, client_key)
      VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY), ?, ?)`, [crypto.randomUUID(), users.alex, draft, mailAccount, status, `synthetic-${status}-${draft}`]);
  }
  await pool.execute(`INSERT INTO calendar_event_moves (id, user_id, target_uid, state, next_attempt_at) VALUES (?, ?, 'synthetic-move@example.test', 'removing', UTC_TIMESTAMP())`,
    [crypto.randomUUID(), users.alex]);
  // alex's browser as a device (0.29) with its app lock: it belongs to this
  // installation, so the dump carries it and the restore leaves none of it.
  const alexDevice = crypto.randomUUID();
  await pool.execute("INSERT INTO devices (id, user_id, kind, key_hash, lock_applied) VALUES (?, ?, 'web', REPEAT('d', 64), ?)",
    [alexDevice, users.alex, JSON.stringify({ scope: ['mail'], relock_after: '60', on_device_lock: true, method: 'pin' })]);
  await pool.execute('UPDATE sessions SET device_id = ? WHERE user_id = ?', [alexDevice, users.alex]);
  await pool.execute("INSERT INTO device_settings (device_id, user_id, setting_key, setting_value) VALUES (?, ?, 'app_lock_scope', '[\"mail\"]')", [alexDevice, users.alex]);
  // An AI client alex connected: a credential of this installation, cleared like the sessions.
  const aiClient = crypto.randomUUID();
  await pool.execute("INSERT INTO ai_clients (id, name, redirect_uris) VALUES (?, 'Synthetic agent', '[\"https://agent.example.test/cb\"]')", [aiClient]);
  await pool.execute(`INSERT INTO ai_connections (id, user_id, client_id, kind, levels, redirect_uri, expires_at, access_hash)
    VALUES (?, ?, ?, 'personal', 'mail:read', 'https://agent.example.test/cb', UTC_TIMESTAMP() + INTERVAL 30 DAY, REPEAT('a', 64))`, [crypto.randomUUID(), users.alex, aiClient]);

  const recordingPath = write(path.join(rootDirs.recordings, users.alex, 'memo.webm'), crypto.randomBytes(300_000));
  await pool.execute("INSERT INTO recordings (id, user_id, title, content_type, storage_path) VALUES (?, ?, 'Synthetic memo', 'audio/webm', ?)", [crypto.randomUUID(), users.alex, recordingPath]);
  const uuid = () => crypto.randomUUID();
  const included = [
    recordingPath,
    ...photoFiles,
    // Stored names keep what a person called the file: none of these is work in progress.
    write(path.join(rootDirs.attachments, users.alex, `${uuid()}-${uuid()}-report.tmp`), 'an attachment named report.tmp'),
    write(path.join(rootDirs.attachments, users.alex, `${uuid()}-${uuid()}-draft.partial`), 'an attachment named draft.partial'),
    write(path.join(rootDirs.attachments, users.alex, `${uuid()}-${uuid()}-notes.tmp.txt`), 'an attachment named notes.tmp.txt'),
    // What a finished account restore wrote stays in its restores directory.
    write(path.join(rootDirs['mail-raw'], users.alex, 'restores', uuid(), `${uuid()}-restored.eml`), 'Subject: Restored\r\n\r\n'),
    write(path.join(rootDirs['mail-raw'], users.alex, 'message-1.eml'), 'From: casey@example.test\r\nSubject: Synthetic\r\n\r\nHello\r\n'),
    write(path.join(rootDirs.attachments, users.alex, 'a'.repeat(150) + '-attachment.bin'), crypto.randomBytes(5000)),
    write(path.join(rootDirs['contact-photos'], users.alex, `${'c'.repeat(64)}.jpg`), crypto.randomBytes(2000)),
    // A chat file's ciphertext, under its conversation.
    write(path.join(rootDirs.chat, uuid(), uuid()), crypto.randomBytes(9000)),
    write(path.join(rootDirs['mail-raw'], users.blair, 'leaves-during-copy.eml'), 'Subject: Removed after the dump\r\n\r\n'),
  ];
  const removedDuringCopy = included[included.length - 1];
  // Work in progress, by the names the app's writers give it.
  const leftOut = [
    // Personal backup archives are not in an instance backup.
    write(path.join(rootDirs.backups, users.alex, `${crypto.randomUUID()}.unihub-backup`), crypto.randomBytes(70_000)),
    write(path.join(rootDirs.backups, 'imports', users.alex, 'upload.bin'), 'staged upload'),
    write(path.join(rootDirs.backups, 'restores', users.alex, `${uuid()}.unihub-backup`), 'uploaded restore archive'),
    write(path.join(rootDirs.backups, 'restores', 'work', uuid(), 'manifest.json'), '{}'),
    write(path.join(rootDirs.backups, users.alex, `${uuid()}.zip.partial`), 'partial export'),
    write(path.join(rootDirs.recordings, '.tmp', users.alex, `${uuid()}.part`), 'chunk'),
    write(path.join(rootDirs.recordings, users.alex, `memo.mp3.${uuid()}.tmp.mp3`), 'conversion in progress'),
    write(path.join(rootDirs['mail-raw'], users.alex, `${uuid()}-${uuid()}.eml.part`), 'raw message being written'),
    write(path.join(rootDirs['contact-photos'], users.alex, `.${'d'.repeat(64)}.jpg.${uuid()}.tmp`), 'photo being written'),
  ];
  // Deployment secrets misplaced among the stored files: a Compose .env and a
  // configured secret file reached through a hard link.
  const deploymentSecret = write(path.join(scratch, 'secrets', 'jwt'), 'synthetic-deployment-secret');
  process.env.UNIHUB_SYNTHETIC_SECRET_FILE = deploymentSecret;
  t.after(() => { delete process.env.UNIHUB_SYNTHETIC_SECRET_FILE; });
  leftOut.push(write(path.join(rootDirs.backups, '.env'), 'UNIHUB_JWT_SECRET=synthetic-env-value\n'));
  const linkedSecret = path.join(rootDirs.attachments, users.alex, 'linked-secret');
  fs.linkSync(deploymentSecret, linkedSecret);
  leftOut.push(linkedSecret);
  const hashes = new Map(included.map(file => [file, sha(file)]));

  await t.test('admin-only routes; the default folder is made for the API user and refused off a mount, INSTANCE_BACKUP_DIR only warned', async () => {
    assert.equal((await alex.request('GET', '/api/admin/instance-backup')).status, 403);
    assert.equal((await alex.request('POST', '/api/admin/instance-backup/run', {})).status, 403);
    assert.equal((await api.client().request('GET', '/api/admin/instance-backup')).status, 401);
    // mountinfo as the kernel writes it: a container with /app/uploads mounted, and one without.
    const line = (id: number, point: string) => `${id} 1 0:${id} / ${point.replace(/ /g, '\\040')} rw,relatime - ext4 /dev/sda${id} rw`;
    const mounted = [line(20, '/'), line(21, uploads), line(22, '/proc')].join('\n');
    assert.equal(backup.mountedAt(path.join(uploads, 'instance-backups'), mounted), uploads);
    assert.equal(backup.mountedAt('/srv/a b', [line(20, '/'), line(23, '/srv/a b')].join('\n')), '/srv/a b', 'escaped names');
    assert.equal(backup.mountedAt(path.join(uploads, 'instance-backups'), line(20, '/')), '/');

    const folder = path.join(uploads, 'instance-backups');
    const defaults = { ...settings, dir: folder, dirSource: 'default' as const };
    backup.useInstanceBackupConfig(defaults);
    try {
      backup.useMountinfo(line(20, '/'));
      await backup.recoverInterruptedInstanceBackups();
      assert.equal(fs.statSync(folder).mode & 0o777, 0o700, 'the folder is the API user\'s alone');
      const off = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      assert.deepEqual([off.enabled, off.destination, off.destination_source, off.destination_problem], [false, folder, 'default', 'not_mounted']);
      const refused = await admin.request('POST', '/api/admin/instance-backup/run', {});
      assert.deepEqual([refused.status, refused.body.code], [409, 'INSTANCE_BACKUP_OFF']);
      assert.match(String(refused.body.error), /not a mounted volume/);
      assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-15T12:00:00Z')), null, 'the schedule does not try');
      backup.useMountinfo(mounted);
      const on = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      assert.deepEqual([on.enabled, on.destination_problem, on.destination_warning], [true, null, null]);
      // INSTANCE_BACKUP_DIR inside the container's own layer: a warning, and backups run.
      backup.useInstanceBackupConfig(settings);
      backup.useMountinfo(line(20, '/'));
      const warned = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      assert.deepEqual([warned.enabled, warned.destination_problem, warned.destination_source], [true, null, 'environment']);
      assert.match(String(warned.destination_warning), /lost when the container is recreated/);
      // Only the default folder may be inside /app/uploads.
      const { INSTANCE_BACKUP_DEFAULT_DIR } = require('../dist/src/config') as typeof import('../src/config');
      assert.deepEqual(backup.instanceBackupSetupErrors({ ...defaults, dir: INSTANCE_BACKUP_DEFAULT_DIR }, {}), []);
      assert.match(backup.instanceBackupSetupErrors({ ...settings, dir: '/app/uploads/elsewhere' }, {}).join('\n'), /INSTANCE_BACKUP_DIR must be its own volume/);
      assert.match(backup.instanceBackupSetupErrors({ ...defaults, dir: path.join(rootDirs.attachments, 'instance-backups') }, {}).join('\n'), /A storage root/);
    } finally {
      backup.useMountinfo(undefined);
      backup.useInstanceBackupConfig(settings);
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  await t.test('startup refuses a secret file among the stored files, also through a link or an aliased path', () => {
    const inBackups = write(path.join(rootDirs.attachments, users.alex, 'instance.key'), key.toString('base64'));
    const viaLink = path.join(scratch, 'keys', 'alias.key');
    fs.symlinkSync(inBackups, viaLink);
    const aliasedUploads = path.join(scratch, 'uploads-alias');
    fs.symlinkSync(uploads, aliasedUploads);
    try {
      for (const file of [inBackups, viaLink, path.join(aliasedUploads, 'attachments', users.alex, 'instance.key')]) {
        assert.match(backup.instanceBackupSetupErrors(settings, { INSTANCE_BACKUP_KEY_FILE: file }).join('\n'), /INSTANCE_BACKUP_KEY_FILE .* is inside the stored files/, file);
      }
      assert.match(backup.instanceBackupSetupErrors(settings, { ENCRYPTION_KEY_FILE: inBackups }).join('\n'), /ENCRYPTION_KEY_FILE/);
      assert.match(backup.instanceBackupSetupErrors({ ...settings, dir: path.join(aliasedUploads, 'attachments') }, {}).join('\n'), /INSTANCE_BACKUP_DIR must be its own volume/);
      assert.deepEqual(backup.instanceBackupSetupErrors(settings, { INSTANCE_BACKUP_KEY_FILE: keyFile }), []);
    } finally {
      for (const file of [inBackups, viaLink, aliasedUploads]) fs.rmSync(file, { force: true });
    }
  });

  await t.test('a failed run removes its partial file and is never counted', async () => {
    const previous = process.env.UNIHUB_MARIADB_BIN_DIR;
    process.env.UNIHUB_MARIADB_BIN_DIR = path.join(scratch, 'no-client-here');
    try {
      const run = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin });
      assert.equal(run!.status, 'failed');
      assert.match(String(run!.error), /mariadb-dump was not found/);
      assert.equal(run!.file_name, null);
    } finally {
      if (previous === undefined) delete process.env.UNIHUB_MARIADB_BIN_DIR; else process.env.UNIHUB_MARIADB_BIN_DIR = previous;
    }
    assert.deepEqual(fs.readdirSync(destination), []);
    const status = await admin.request('GET', '/api/admin/instance-backup');
    assert.deepEqual([status.body.kept, status.body.last_success, (status.body.last_run as FixtureValue).status], [{ count: 0, bytes: 0, legacy: 0 }, null, 'failed']);
    // Never a success: a new installation has its first two days.
    assert.deepEqual([status.body.overdue, (await backup.getInstanceBackupStatus(new Date(Date.now() + 2.1 * 24 * 60 * 60 * 1000))).overdue], [false, true]);
  });

  await t.test('on the shared disk a first run keeps the installation\'s room: refused when the stored files do not fit, stopped when the disk fills meanwhile', async t2 => {
    // A 10 GiB disk (1 GiB kept free), a small database and 64 MiB of stored files.
    const folder = path.join(uploads, 'instance-backups');
    fs.mkdirSync(folder, { mode: 0o700 });
    const other = write(path.join(folder, 'notes.txt'), 'not the backup\'s');
    const large = path.join(rootDirs.recordings, users.alex, 'long-recording.webm');
    fs.writeFileSync(large, '');
    fs.truncateSync(large, 64 * 1024 * 1024);
    const reserve = 1024 ** 3, total = 10 * 1024 ** 3;
    const [[database]] = await pool.query<RowDataPacket[]>('SELECT SUM(DATA_LENGTH + INDEX_LENGTH) AS bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
    // The folder's free space: `budget` less what the run has written there; the lowest a run left is noted.
    let budget = 0, lowest = Infinity;
    const written = () => fs.readdirSync(folder).filter(name => name !== 'notes.txt').reduce((sum, name) => sum + fs.statSync(path.join(folder, name)).size, 0);
    const statfs = fs.promises.statfs;
    t2.mock.method(fs.promises, 'statfs', async (dir: string, options?: { bigint?: false }) => {
      const real = await statfs(dir, options);
      if (dir !== folder) return real;
      const free = budget - written();
      lowest = Math.min(lowest, free);
      return { ...real, bsize: 4096, blocks: total / 4096, bavail: Math.floor(free / 4096), bfree: Math.floor(free / 4096) };
    });
    const line = (id: number, point: string) => `${id} 1 0:${id} / ${point} rw,relatime - ext4 /dev/sda${id} rw`;
    backup.useInstanceBackupConfig({ ...settings, dir: folder, dirSource: 'default' });
    backup.useMountinfo([line(20, '/'), line(21, uploads)].join('\n'));
    const leftAlone = () => assert.deepEqual([fs.readdirSync(folder), fs.readFileSync(other, 'utf8')], [['notes.txt'], 'not the backup\'s'], 'no partial, no archive, the rest untouched');
    try {
      // Room for the database, not for the stored files.
      budget = reserve + 64 * 1024 * 1024 + Math.ceil(Number(database.bytes) * 1.1) + 16 * 1024 * 1024;
      const refused = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin });
      assert.equal(refused!.status, 'failed');
      assert.match(String(refused!.error), /Not enough free space in the backup folder: about \d+ MiB needed \(with room left for the installation\).*Nothing was written/);
      leftAlone();
      // Room enough at the start; after the dump something else fills the disk to 16 MiB above the reserve.
      budget = total - reserve;
      lowest = Infinity;
      const stopped = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { afterDump: async () => { budget = reserve + 16 * 1024 * 1024 + written(); } } });
      assert.equal(stopped!.status, 'failed');
      assert.match(String(stopped!.error), /stopped before using the room left for the installation/);
      assert.ok(lowest >= reserve, `the run wrote into the reserve: ${lowest - reserve} bytes`);
      leftAlone();
    } finally {
      backup.useMountinfo(undefined);
      backup.useInstanceBackupConfig(settings);
      fs.rmSync(folder, { recursive: true, force: true });
      fs.rmSync(large, { force: true });
    }
  });

  let later = '';
  let first: { file: string; manifest: import('../src/services/instance-backup-format').InstanceBackupManifest };
  await t.test('a run: dump and files, removals after the dump wait at the gate, verified before it counts', async () => {
    await new Promise(resolve => setTimeout(resolve, 1100));
    // What the copy finds after the dump, recorded in the hook and checked after the run.
    const during: Record<string, unknown> = {};
    const run = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { afterDump: async () => {
      // blair's message row went after the dump: the file must stay until the copy has ended.
      during.removal = await backup.fileRemovalGate.run(() => fs.promises.rm(removedDuringCopy));
      during.messageKept = fs.existsSync(removedDuringCopy);
      // alex removes the contact photo after the dump: the dump still has its row, so its files stay for the copy.
      during.photoDelete = (await alex.request('DELETE', `/api/contacts/${contactId}/photo`)).status;
      during.photoRows = Number((await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM contact_photos WHERE user_id = ?', [users.alex]))[0][0].count);
      during.photoFilesKept = photoFiles.map(file => fs.existsSync(file));
    } } });
    assert.equal(run!.status, 'succeeded', String(run!.error));
    assert.deepEqual(during, { removal: 'deferred', messageKept: true, photoDelete: 200, photoRows: 0, photoFilesKept: [true, true] }, 'removals after the dump wait at the gate');
    assert.equal(fs.existsSync(removedDuringCopy), false, 'the queued removal ran once the copy ended');
    assert.ok(photoFiles.every(file => !fs.existsSync(file)), 'the queued photo release checked the references again and removed them');
    assert.equal(run!.file_name, `unihub-instance-${run!.file_name!.slice(16, 32)}-${run!.app_version}-${run!.id}.uhib`, 'time, version and run id');
    assert.match(run!.file_name!, /^unihub-instance-\d{8}T\d{6}Z-/);
    assert.deepEqual(fs.readdirSync(destination), [run!.file_name]);
    const file = path.join(destination, run!.file_name!);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(sha(file), run!.sha256);
    assert.equal(Number(run!.size_bytes), fs.statSync(file).size);
    assert.equal(run!.key_fingerprint, format.keyFingerprint(key));
    // Nothing readable in the file: the dump's own words and a file's bytes stay encrypted.
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.includes('CREATE TABLE'), false);
    assert.equal(bytes.includes('casey@example.test'), false);
    const header = await format.readInstanceBackupHeader(file);
    assert.deepEqual([header.backup_id, header.key_fingerprint], [run!.id, format.keyFingerprint(key)]);

    const scanned: string[] = [];
    const { manifest } = await format.scanInstanceBackup(file, key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { scanned.push(path.join(uploads, entry.root, entry.path)); return null; } });
    assert.deepEqual(scanned.sort(), [...included].sort(), 'every stored file, none of the work in progress');
    assert.equal(manifest.files.count, included.length);
    assert.ok(manifest.database.tables.users >= 3);
    assert.equal(manifest.database.tables.contact_photos, 1, 'the dump came before the photo was removed');
    first = { file: path.join(scratch, 'first.uhib'), manifest };
    fs.copyFileSync(file, first.file);
  });

  await t.test('verification stops when the run is stopped', async () => {
    const controller = new AbortController();
    const stop = new Error('synthetic stop');
    let pieces = 0;
    await assert.rejects(format.scanInstanceBackup(first.file, key, backup.INSTANCE_BACKUP_ROOTS, {
      signal: controller.signal, onDatabase: () => { pieces++; controller.abort(stop); },
    }), error => error === stop);
    assert.equal(pieces, 1, 'nothing more was read after the stop');
    await assert.rejects(format.scanInstanceBackup(first.file, key, backup.INSTANCE_BACKUP_ROOTS, { signal: AbortSignal.abort(stop) }), error => error === stop);
  });

  await t.test('another key, a changed byte, a cut-off file and trailing bytes are refused', async () => {
    const roots = backup.INSTANCE_BACKUP_ROOTS;
    await assert.rejects(format.scanInstanceBackup(first.file, crypto.randomBytes(32), roots), /made with another key/);
    const bytes = fs.readFileSync(first.file);
    const changed = Buffer.from(bytes);
    changed[Math.floor(changed.length / 2)] ^= 0x01;
    write(path.join(scratch, 'changed.uhib'), changed);
    await assert.rejects(format.scanInstanceBackup(path.join(scratch, 'changed.uhib'), key, roots), /damaged or was changed|damaged/);
    write(path.join(scratch, 'cut.uhib'), bytes.subarray(0, bytes.length - 100));
    await assert.rejects(format.scanInstanceBackup(path.join(scratch, 'cut.uhib'), key, roots), /cut off|damaged/);
    write(path.join(scratch, 'longer.uhib'), Buffer.concat([bytes, Buffer.from('x')]));
    await assert.rejects(format.scanInstanceBackup(path.join(scratch, 'longer.uhib'), key, roots), /after its end/);
    assert.equal(await restoreCommand(['--file', path.join(scratch, 'changed.uhib'), '--key-file', keyFile, '--verify-only'], () => {}), 1);
    assert.equal(await restoreCommand(['--file', first.file, '--key-file', keyFile, '--verify-only'], () => {}), 0);
  });

  const backupFiles = () => fs.readdirSync(destination).filter(name => name.endsWith('.uhib')).sort();
  // The completion contract: once the status says nothing runs, the run's
  // row, the kept count and the files at the destination agree.
  async function finished() {
    for (let wait = 0; ; wait++) {
      const status = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      if (!status.running) {
        assert.notEqual(status.last_run?.status, 'running', 'not running, yet the last run still runs');
        assert.ok(status.kept.count <= status.keep, `${status.kept.count} kept, ${status.keep} to keep`);
        assert.equal(backupFiles().length, status.kept.count, 'files at the destination');
        return status;
      }
      assert.ok(wait < 600, 'the run finishes');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  await t.test('Back up now through the route; retention keeps the newest after each verified success', async () => {
    const names: string[] = [];
    for (let i = 0; i < 2; i++) {
      await new Promise(resolve => setTimeout(resolve, 1100));
      // No body, as the admin page sends it.
      const started = await admin.request('POST', '/api/admin/instance-backup/run');
      assert.equal(started.status, 202, JSON.stringify(started.body));
      assert.equal((started.body.run as FixtureValue).status, 'running');
      assert.equal((started.body.run as FixtureValue).actor_email, 'admin@example.test');
      const again = await admin.request('POST', '/api/admin/instance-backup/run', {});
      assert.deepEqual([again.status, again.body.code], [409, 'INSTANCE_BACKUP_RUNNING']);
      const status = await finished();
      assert.equal(status.last_run.status, 'succeeded', JSON.stringify(status.last_run));
      names.push(status.last_run.file_name);
    }
    const status = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
    assert.deepEqual([status.enabled, status.destination, status.keep, status.time_utc, status.kept.count], [true, destination, 2, '03:30', 2]);
    assert.equal(status.kept.bytes, names.reduce((sum, name) => sum + fs.statSync(path.join(destination, name)).size, 0));
    assert.deepEqual(fs.readdirSync(destination).sort(), [...names].sort(), 'the oldest succeeded file is gone');
    const [[oldest]] = await pool.query<RowDataPacket[]>("SELECT removed_at FROM instance_backups WHERE status = 'succeeded' ORDER BY started_at LIMIT 1");
    assert.ok(oldest.removed_at, 'its run is marked removed');
    assert.equal(Number((await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS count FROM audit_log WHERE action = 'admin.instance_backup_started'"))[0][0].count), 2);
    assert.match(status.restore_command, /instance-restore\.js --file/);
  });

  await t.test('the schedule and the count an administrator sets are picked up without a restart', async () => {
    const put = (body: Record<string, unknown>, status: number) => admin.request('PUT', '/api/admin/instance-backup/settings', body)
      .then(reply => { assert.equal(reply.status, status, JSON.stringify(reply.body)); return reply.body as FixtureValue; });
    assert.equal((await put({ time_utc: '11:00', keep: 1, current_password: 'wrong-password' }, 403)).code, 'ADMIN_PASSWORD_INCORRECT');
    assert.equal((await put({ time_utc: '25:00', keep: 1, current_password: password }, 400)).code, 'INSTANCE_BACKUP_TIME_INVALID');
    assert.equal((await put({ time_utc: '11:00', keep: 0, current_password: password }, 400)).code, 'INSTANCE_BACKUP_KEEP_INVALID');
    assert.equal((await alex.request('PUT', '/api/admin/instance-backup/settings', { time_utc: '11:00', keep: 1, current_password: password })).status, 403);
    const unchanged = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
    assert.deepEqual([unchanged.time_utc, unchanged.keep, unchanged.scheduled, unchanged.schedule_source, unchanged.schedule_defaults], ['03:30', 2, true, 'environment', { time_utc: '03:30', keep: 2 }]);

    // Days far from the real runs. At 02:00 on the 15th, the 03:30 run of the
    // day is not due yet, and the 14th had its scheduled run. The seeded
    // successes are of files long removed, before every real run.
    const seed = (started: string, finished: string | null = started, status = 'failed', trigger = 'schedule') => pool.execute(`INSERT INTO instance_backups
      (id, trigger_kind, status, app_version, migration_id, started_at, finished_at, removed_at) VALUES (UUID(), ?, ?, '0.0.0', 0, ?, ?, ?)`,
    [trigger, status, started, finished, status === 'succeeded' ? started : null]);
    await seed('2030-01-14 04:00:00', undefined, 'succeeded');
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-15T02:00:00Z')), null);
    const saved = await put({ time_utc: '01:00', keep: 1, scheduled: false, current_password: password }, 200);
    assert.deepEqual([saved.time_utc, saved.keep, saved.scheduled, saved.schedule_source, saved.next_run_at], ['01:00', 1, false, 'admin', null]);
    const [[entry]] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'admin.instance_backup_settings_changed'");
    assert.deepEqual([entry.actor_id, typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details],
      [users.admin, { from_time_utc: '03:30', time_utc: '01:00', from_keep: 2, keep: 1, from_scheduled: true, scheduled: false }]);
    // The daily run is on unless an administrator switched it off.
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-15T02:00:00Z')), null, 'switched off, nothing runs');
    assert.equal((await put({ time_utc: '01:00', keep: 1, scheduled: 'yes', current_password: password }, 400)).code, 'INSTANCE_BACKUP_SCHEDULED_INVALID');
    assert.equal((await put({ time_utc: '01:00', keep: 1, scheduled: true, current_password: password }, 200)).scheduled, true);
    // The same process, no new configuration: the 15th's 01:00 run is due now, and its success keeps one backup.
    const run = await backup.runDueInstanceBackup(new Date('2030-01-15T02:00:00Z'));
    assert.ok(run, 'the new time is due');
    assert.equal((run as FixtureValue).status, 'succeeded');
    assert.equal(Number((await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS count FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL"))[0][0].count), 1);
    assert.equal(fs.readdirSync(destination).length, 1);
    // That run, as started on the 15th (the real one started today). Moved
    // later the same day, the time waits for the 16th: one scheduled run a day.
    await seed('2030-01-15 01:05:00', undefined, 'succeeded');
    await put({ time_utc: '11:00', keep: 1, current_password: password }, 200);
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-15T12:00:00Z')), null, 'no second scheduled run on the 15th');
    assert.equal((await backup.getInstanceBackupStatus(new Date('2030-01-15T10:00:00Z'))).next_run_at, '2030-01-16T11:00:00.000Z');
    // A failed run is tried again an hour after it ended, three times at most; a run made by hand counts for nothing here.
    const next = async (now: string) => (await backup.getInstanceBackupStatus(new Date(now))).next_run_at;
    await seed('2030-01-16 11:00:00', '2030-01-16 11:20:00');
    await seed('2030-01-16 11:40:00', '2030-01-16 11:41:00', 'succeeded', 'manual');
    assert.equal(await next('2030-01-16T12:00:00Z'), '2030-01-16T12:20:00.000Z');
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-16T12:19:00Z')), null, 'not within the hour');
    assert.equal((await backup.runDueInstanceBackup(new Date('2030-01-16T12:20:00Z')))?.status, 'succeeded', 'tried again the same day');
    for (const [started, finished] of [['12:20:00', '12:21:00'], ['13:21:00', '13:22:00'], ['14:22:00', '14:23:00']]) await seed(`2030-01-16 ${started}`, `2030-01-16 ${finished}`);
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-16T18:00:00Z')), null, 'after the third retry the next day\'s time');
    assert.equal(await next('2030-01-16T18:00:00Z'), '2030-01-17T11:00:00.000Z');
    // A restart in the middle of the run: failed at the next start, and tried again.
    await seed('2030-01-17 11:00:00', null, 'running');
    assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-17T13:00:00Z')), null, 'never two at once');
    await backup.recoverInterruptedInstanceBackups();
    assert.equal((await backup.runDueInstanceBackup(new Date('2030-01-17T13:00:00Z')))?.status, 'succeeded', 'the interrupted run is made up for');
    // The bell's entry: more than two days after the last success, while the daily run is on.
    const overdue = async (now: Date) => (await backup.getInstanceBackupStatus(now)).overdue;
    const after = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    assert.deepEqual([await overdue(after(1.9)), await overdue(after(2.1))], [false, true]);
    await put({ time_utc: '11:00', keep: 1, scheduled: false, current_password: password }, 200);
    assert.equal(await overdue(after(2.1)), false, 'not while the daily backup is switched off');
    await put({ time_utc: '11:00', keep: 1, scheduled: true, current_password: password }, 200);
    await pool.execute("DELETE FROM system_settings WHERE setting_key IN ('instance_backup_time_utc', 'instance_backup_keep', 'instance_backup_scheduled')");
    await pool.execute("DELETE FROM instance_backups WHERE app_version = '0.0.0'");
    assert.equal(((await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue).keep, 2, 'the environment\'s again');
  });

  await t.test('a retry and a late start count for the day they belong to: one backup for each day, none left out', async t2 => {
    const time = async (time_utc: string) => assert.equal((await admin.request('PUT', '/api/admin/instance-backup/settings', { time_utc, keep: 1, current_password: password })).status, 200);
    const statfs = fs.promises.statfs;
    let full = false;
    t2.mock.method(fs.promises, 'statfs', async (dir: string) => ({ ...await statfs(dir), ...(full ? { bavail: 0 } : {}) }));
    // The schedule's tick at a moment of February 2030; the run it made is moved to that moment.
    const tick = async (now: string, outcome: 'fails' | 'succeeds' = 'succeeds') => {
      full = outcome === 'fails';
      const moment = new Date(`2030-02-${now}:00Z`);
      const run = await backup.runDueInstanceBackup(moment);
      if (!run) return null;
      await pool.execute('UPDATE instance_backups SET started_at = ?, finished_at = ? WHERE id = ?', [moment, moment, run.id]);
      return run.status;
    };
    const next = async (now: string) => (await backup.getInstanceBackupStatus(new Date(`2030-02-${now}:00Z`))).next_run_at;

    // Two failures in a row, the retries after midnight: the next day keeps its own backup.
    await time('23:30');
    assert.deepEqual([await tick('01T23:30', 'fails'), await tick('02T00:29'), await tick('02T00:30', 'fails'), await tick('02T01:30')], ['failed', null, 'failed', 'succeeded']);
    assert.equal(await next('02T12:00'), '2030-02-02T23:30:00.000Z');
    assert.deepEqual([await tick('02T12:00'), await tick('02T23:30'), await tick('02T23:45')], [null, 'succeeded', null]);
    // The time moved between a failure and its retry, to an earlier and to a later one.
    assert.equal(await tick('03T23:30', 'fails'), 'failed');
    await time('04:00');
    assert.deepEqual([await tick('04T00:30'), await tick('04T03:00'), await tick('04T04:00'), await tick('04T05:00')], ['succeeded', null, 'succeeded', null]);
    assert.equal(await tick('05T04:00', 'fails'), 'failed');
    await time('22:00');
    assert.deepEqual([await tick('05T05:00'), await next('05T12:00'), await tick('05T22:00'), await tick('06T22:00')], ['succeeded', '2030-02-06T22:00:00.000Z', null, 'succeeded']);
    // A server that was down at the time and starts after midnight.
    assert.deepEqual([await tick('08T00:10'), await tick('08T22:00')], ['succeeded', 'succeeded']);
    // The clock set back: by minutes no second backup, from a wrong year no waiting for it.
    assert.deepEqual([await tick('09T22:00'), await tick('09T21:50')], ['succeeded', null]);
    await pool.execute(`INSERT INTO instance_backups (id, trigger_kind, status, app_version, migration_id, started_at, finished_at, removed_at)
      VALUES (UUID(), 'schedule', 'succeeded', '0.0.0', 0, '2031-01-01', '2031-01-01', '2031-01-01')`);
    assert.equal(await tick('10T22:00'), 'succeeded');

    await pool.execute("DELETE FROM instance_backups WHERE app_version = '0.0.0'");
    await pool.execute("UPDATE instance_backups SET started_at = UTC_TIMESTAMP(), finished_at = UTC_TIMESTAMP() WHERE started_at > '2030-01-01'");
    await pool.execute("DELETE FROM system_settings WHERE setting_key IN ('instance_backup_time_utc', 'instance_backup_keep', 'instance_backup_scheduled', 'instance_backup_day')");
  });

  await t.test('the status is one snapshot, and a run is running until its retention has removed the old files', async () => {
    backup.useInstanceBackupConfig({ ...settings, keep: 1 });
    const holder = await pool.getConnection();
    try {
      // Hold the kept runs' rows: the next run's retention has to wait for them.
      await holder.beginTransaction();
      const [held] = await holder.query<RowDataPacket[]>("SELECT id FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL");
      assert.ok(held.length >= 1);
      await holder.query(`SELECT id FROM instance_backups WHERE id IN (${held.map(() => '?').join(', ')}) FOR UPDATE`, held.map(row => row.id));
      const started = await admin.request('POST', '/api/admin/instance-backup/run');
      assert.equal(started.status, 202, JSON.stringify(started.body));
      for (let wait = 0; ; wait++) {
        // The test user sees its own threads (INNODB_TRX needs PROCESS). A statement on
        // the runs executing for half a second is blocked by the holder: the run's retention.
        const [[waiting]] = await holder.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM information_schema.PROCESSLIST
          WHERE ID <> CONNECTION_ID() AND COMMAND <> 'Sleep' AND INFO LIKE '%instance_backups%' AND TIME_MS > 500`);
        if (Number(waiting.count) > 0) break;
        assert.ok(wait < 600, 'the run reaches its retention');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const during = (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      assert.deepEqual({ running: during.running, refused: (await admin.request('POST', '/api/admin/instance-backup/run')).body.code },
        { running: true, refused: 'INSTANCE_BACKUP_RUNNING' }, `while retention waits: ${JSON.stringify({ last: during.last_run?.status, kept: during.kept })}`);
      await holder.commit();
    } finally {
      await holder.rollback().catch(() => {});
      holder.release();
    }
    const after = await finished();
    assert.equal(after.last_run.status, 'succeeded');
    assert.deepEqual([after.kept.count, backupFiles()], [1, [after.last_run.file_name]]);
    backup.useInstanceBackupConfig(settings);
  });

  await t.test('a failed status read hands no connection back inside its read-only transaction', async () => {
    const state = require('../dist/src/state') as typeof import('../src/state');
    const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
    const shared = state.getDb()!;
    const single = mysql.createPool({ ...getDatabaseConfig()!, connectionLimit: 1, timezone: '+00:00' });
    // The first statement after the snapshot fails, as a statement timeout would.
    let failNext = true;
    const bound = (target: object, prop: string | symbol) => { const value = Reflect.get(target, prop); return typeof value === 'function' ? value.bind(target) : value; };
    state.setDb(new Proxy(single, { get: (pool, prop) => prop !== 'getConnection' ? bound(pool, prop) : async () => {
      const connection = await pool.getConnection();
      return new Proxy(connection, { get: (target, name) => name === 'execute' && failNext
        ? async () => { failNext = false; throw new Error('synthetic status failure'); }
        : bound(target, name) });
    } }));
    try {
      await assert.rejects(backup.getInstanceBackupStatus(), /synthetic status failure/);
      const next = await single.getConnection();
      try {
        const [[row]] = await next.query<RowDataPacket[]>('SELECT @@in_transaction AS open');
        assert.equal(Number(row.open), 0, 'the next user of the pool is outside any transaction');
      } finally { next.release(); }
    } finally {
      state.setDb(shared);
      await single.end();
    }
  });

  await t.test('a run whose new row cannot be read back frees its slot and is recorded as failed', async () => {
    const state = require('../dist/src/state') as typeof import('../src/state');
    const shared = state.getDb()!;
    // The insert goes through; the first read of the new row fails once.
    let failNext = true;
    state.setDb(new Proxy(shared, { get: (pool, prop) => {
      const value = Reflect.get(pool, prop);
      if (prop !== 'execute') return typeof value === 'function' ? value.bind(pool) : value;
      return async (sql: string, ...rest: unknown[]) => {
        if (failNext && /WHERE b\.id = \?/.test(sql)) {
          failNext = false;
          throw Object.assign(new Error('synthetic: connection reset'), { code: 'ECONNRESET' });
        }
        return (value as (...args: unknown[]) => unknown).call(pool, sql, ...rest);
      };
    } }));
    try {
      await assert.rejects(backup.startInstanceBackup({ trigger: 'manual', actorId: users.admin }), /connection reset/);
    } finally {
      state.setDb(shared);
    }
    const [[stranded]] = await pool.query<RowDataPacket[]>('SELECT status, error FROM instance_backups ORDER BY started_at DESC, id DESC LIMIT 1');
    assert.deepEqual([stranded.status, /could not start/.test(String(stranded.error))], ['failed', true]);
    assert.equal(((await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue).running, false);
    const next = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
    assert.equal(next.status, 'succeeded', String(next.error));
  });

  await t.test('each run writes a file of its own, never over another, and retention keeps the latest', async () => {
    backup.useInstanceBackupConfig({ ...settings, keep: 1 });
    try {
      // Back to back, also within one second.
      const a = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      const b = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.deepEqual([a.status, b.status], ['succeeded', 'succeeded'], String(a.error || b.error));
      assert.ok(a.file_name!.includes(a.id) && b.file_name!.includes(b.id) && a.file_name !== b.file_name, 'each name holds its run id');
      assert.ok(b.id > a.id, 'run ids follow the order of the runs');
      const [kept] = await pool.query<RowDataPacket[]>("SELECT id FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL");
      assert.deepEqual([kept.map(row => row.id), backupFiles()], [[b.id], [b.file_name]], 'the latest run and its file are kept');

      // A file already at the name is never replaced.
      let planted = '';
      const c = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { afterDump: async () => {
        const partial = fs.readdirSync(destination).find(name => name.endsWith('.partial'))!;
        planted = path.join(destination, partial.slice(0, -'.partial'.length));
        fs.writeFileSync(planted, 'synthetic file that is not this run');
      } } }))!;
      assert.equal(c.status, 'failed');
      assert.match(String(c.error), /already exists/);
      assert.equal(fs.readFileSync(planted, 'utf8'), 'synthetic file that is not this run');
      assert.deepEqual(fs.readdirSync(destination).filter(name => name.endsWith('.partial')), []);
      fs.rmSync(planted);
      assert.deepEqual(backupFiles(), [b.file_name]);

      // Runs finished in the same second: the later run stays.
      backup.useInstanceBackupConfig({ ...settings, keep: 3 });
      const d = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      const e = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.deepEqual([d.status, e.status], ['succeeded', 'succeeded']);
      await pool.query("UPDATE instance_backups SET started_at = '2030-01-01 00:00:00', finished_at = '2030-01-01 00:00:00' WHERE id IN (?, ?, ?)", [b.id, d.id, e.id]);
      assert.equal(await backup.applyRetention({ dir: destination, keep: 1 }), 2);
      const [latest] = await pool.query<RowDataPacket[]>("SELECT id FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL");
      assert.deepEqual([latest.map(row => row.id), backupFiles()], [[e.id], [e.file_name]]);

      // The clock was ahead when e finished and is set back, or a restart after
      // that gives later runs smaller ids: the run that counts last stays.
      await pool.query("UPDATE instance_backups SET finished_at = '2031-01-01 00:00:00', id = 'ffffffff-ffff-7fff-bfff-ffffffffffff' WHERE id = ?", [e.id]);
      backup.useInstanceBackupConfig({ ...settings, keep: 1 });
      const f = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(f.status, 'succeeded', String(f.error));
      const [newest] = await pool.query<RowDataPacket[]>("SELECT id FROM instance_backups WHERE status = 'succeeded' AND removed_at IS NULL");
      assert.deepEqual([newest.map(row => row.id), backupFiles()], [[f.id], [f.file_name]], 'the newest backup is kept');
      assert.equal(((await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue).last_success.id, f.id);
    } finally {
      backup.useInstanceBackupConfig(settings);
    }
  });

  await t.test('a run counts the chat copies under the old encryption; the administrator removes the backups that hold them, never the newest', async () => {
    const conversation = crypto.randomUUID(), message = crypto.randomUUID();
    await pool.execute("INSERT INTO chat_conversations (id, kind, direct_key, last_seq) VALUES (?, 'direct', ?, 1)", [conversation, [users.alex, users.blair].sort().join(':')]);
    await pool.execute("INSERT INTO chat_messages (id, conversation_id, seq, sender_user_id, kind, ciphertext) VALUES (?, ?, 1, ?, 'message', 'c3ludGhldGlj')", [message, conversation, users.alex]);
    await pool.execute("INSERT INTO chat_archive (user_id, message_id, sealed) VALUES (?, ?, 'c3ludGhldGlj')", [users.alex, message]);
    // What is kept now counts as made before the copies were counted.
    await pool.execute("UPDATE instance_backups SET legacy_chat_copies = NULL WHERE status = 'succeeded' AND removed_at IS NULL");
    backup.useInstanceBackupConfig({ ...settings, keep: 3 });
    try {
      const old = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      await pool.execute('UPDATE chat_archive SET format = 2 WHERE message_id = ?', [message]);
      const clean = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      const runs = ((await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue).runs as FixtureValue[];
      assert.deepEqual([old.id, clean.id].map(id => runs.find(run => run.id === id).legacy_chat_copies), [1, 0]);
      const status = async () => (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
      assert.equal((await status()).kept.legacy, 2, 'what the removal would take: all but the newest');
      const remove = (client: typeof admin, current_password: string) => client.request('POST', '/api/admin/instance-backup/remove-legacy', { current_password });
      assert.deepEqual(await remove(admin, 'wrong-password').then(reply => [reply.status, reply.body.code]), [403, 'ADMIN_PASSWORD_INCORRECT']);
      assert.equal((await remove(alex, password)).status, 403);
      assert.deepEqual(await remove(admin, password).then(reply => [reply.status, reply.body.removed]), [200, 2], 'the one from before and the one with an old copy');
      assert.deepEqual(backupFiles(), [clean.file_name]);
      const after = await status();
      assert.deepEqual([after.kept.legacy, ...[old.id, clean.id].map(id => after.runs.find((run: FixtureValue) => run.id === id).removed)], [0, true, false]);
      // The newest stays even when it holds old copies: nothing is newer.
      await pool.execute('UPDATE instance_backups SET legacy_chat_copies = 5 WHERE id = ?', [clean.id]);
      assert.deepEqual(await remove(admin, password).then(reply => [reply.status, reply.body.code]), [409, 'INSTANCE_BACKUP_NOTHING_TO_REMOVE']);
      assert.deepEqual(backupFiles(), [clean.file_name]);
      const [audit] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'admin.instance_backup_legacy_removed'");
      assert.deepEqual(audit.map(row => [row.actor_id, typeof row.details === 'string' ? JSON.parse(row.details) : row.details]), [[users.admin, { backups: 2 }]]);
    } finally {
      backup.useInstanceBackupConfig(settings);
      await pool.execute('DELETE FROM chat_conversations WHERE id = ?', [conversation]);
    }
  });

  await t.test('a destination without hard links publishes by a rename once the name is checked to be free', async () => {
    const link = fs.promises.link;
    let refused = 0;
    fs.promises.link = async () => { refused++; throw Object.assign(new Error('synthetic: operation not supported'), { code: 'EOPNOTSUPP' }); };
    try {
      const run = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(run.status, 'succeeded', String(run.error));
      assert.ok(refused > 0, 'the link was tried');
      assert.ok(backupFiles().includes(run.file_name!));
      assert.deepEqual(fs.readdirSync(destination).filter(name => name.endsWith('.partial')), []);
      assert.equal(sha(path.join(destination, run.file_name!)), run.sha256);

      let planted = '';
      const clash = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { afterDump: async () => {
        const partial = fs.readdirSync(destination).find(name => name.endsWith('.partial'))!;
        planted = write(path.join(destination, partial.slice(0, -'.partial'.length)), 'synthetic file that is not this run');
      } } }))!;
      assert.equal(clash.status, 'failed');
      assert.match(String(clash.error), /already exists/);
      assert.equal(fs.readFileSync(planted, 'utf8'), 'synthetic file that is not this run');
      fs.rmSync(planted);
    } finally {
      fs.promises.link = link;
    }
  });

  await t.test('a secret file read at the start stays out after it is replaced, and a run refuses when one cannot be checked', async () => {
    const config = require('../dist/src/config') as typeof import('../src/config');
    const loaded = write(path.join(scratch, 'secrets', 'loaded.key'), `synthetic-loaded-secret-${crypto.randomBytes(16).toString('hex')}`);
    process.env.UNIHUB_LOADED_SECRET_FILE = loaded;
    const link = path.join(rootDirs.attachments, users.alex, 'loaded-secret-link');
    try {
      assert.equal(config.readSecret('UNIHUB_LOADED_SECRET'), fs.readFileSync(loaded, 'utf8'));
      fs.linkSync(loaded, link);
      // Replaced atomically after it was read: what was read survives only as the link.
      write(`${loaded}.next`, 'synthetic-rotated-secret');
      fs.renameSync(`${loaded}.next`, loaded);
      const replaced = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(replaced.status, 'succeeded', String(replaced.error));
      const copied: string[] = [];
      await format.scanInstanceBackup(path.join(destination, replaced.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
      assert.equal(copied.includes(link), false, 'the file read at the start is left out');
      // Removed: the run cannot tell which file to leave out, so it does not run.
      fs.rmSync(loaded);
      const before = backupFiles();
      const refused = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(refused.status, 'failed');
      assert.match(String(refused.error), /UNIHUB_LOADED_SECRET_FILE .* cannot be checked now/);
      assert.deepEqual(backupFiles(), before);
    } finally {
      delete process.env.UNIHUB_LOADED_SECRET_FILE;
      fs.rmSync(link, { force: true });
    }
  });

  await t.test('a secret rotated during a run makes that run not count; the next one leaves the new file out', async () => {
    // A projected secret: key -> ..data/key, ..data -> a generation directory
    // replaced as a whole on rotation, and a hard link of the new generation
    // among the stored files (an aliased mount).
    const projected = path.join(scratch, 'projected');
    write(path.join(projected, 'gen-1', 'key'), `synthetic-generation-1-${crypto.randomBytes(16).toString('hex')}`);
    fs.symlinkSync('gen-1', path.join(projected, '..data'));
    fs.symlinkSync('..data/key', path.join(projected, 'key'));
    process.env.UNIHUB_ROTATING_SECRET_FILE = path.join(projected, 'key');
    const alias = path.join(rootDirs.attachments, users.alex, 'rotated-alias');
    try {
      const before = backupFiles();
      const rotated = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { afterDump: async () => {
        write(path.join(projected, 'gen-2', 'key'), `synthetic-generation-2-${crypto.randomBytes(16).toString('hex')}`);
        fs.linkSync(path.join(projected, 'gen-2', 'key'), alias);
        fs.symlinkSync('gen-2', path.join(projected, '..data.next'));
        fs.renameSync(path.join(projected, '..data.next'), path.join(projected, '..data'));
      } } }))!;
      assert.equal(rotated.status, 'failed');
      assert.match(String(rotated.error), /UNIHUB_ROTATING_SECRET_FILE .* changed during the run/);
      assert.deepEqual(backupFiles(), before, 'nothing published');

      const next = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(next.status, 'succeeded', String(next.error));
      const copied: string[] = [];
      await format.scanInstanceBackup(path.join(destination, next.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
      assert.equal(copied.includes(alias), false, 'the new generation is left out');
    } finally {
      delete process.env.UNIHUB_ROTATING_SECRET_FILE;
      fs.rmSync(alias, { force: true });
    }
  });

  await t.test('a secret generation one run left out stays out of every later run', async () => {
    // A projected secret read at startup as generation A, rotated to B before
    // a run (B has a hard link among the stored files), then to C between runs.
    const projected = path.join(scratch, 'projected-generations');
    const generation = (name: string) => write(path.join(projected, name, 'key'), `synthetic-${name}-${crypto.randomBytes(16).toString('hex')}`);
    const point = (name: string) => {
      fs.symlinkSync(name, path.join(projected, '..data.next'));
      fs.renameSync(path.join(projected, '..data.next'), path.join(projected, '..data'));
    };
    generation('gen-a');
    point('gen-a');
    fs.symlinkSync('..data/key', path.join(projected, 'key'));
    process.env.UNIHUB_GENERATION_SECRET_FILE = path.join(projected, 'key');
    const config = require('../dist/src/config') as typeof import('../src/config');
    const alias = path.join(rootDirs.attachments, users.alex, 'generation-b-alias');
    const copiedBy = async (run: { file_name: string | null }) => {
      const copied: string[] = [];
      await format.scanInstanceBackup(path.join(destination, run.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
      return copied;
    };
    try {
      assert.ok(config.readSecret('UNIHUB_GENERATION_SECRET'));
      fs.linkSync(generation('gen-b'), alias);
      point('gen-b');
      const first = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(first.status, 'succeeded', String(first.error));
      assert.equal((await copiedBy(first)).includes(alias), false, 'B is left out while it is the secret');
      generation('gen-c');
      point('gen-c');
      fs.rmSync(path.join(projected, 'gen-b'), { recursive: true });
      const second = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(second.status, 'succeeded', String(second.error));
      assert.equal((await copiedBy(second)).includes(alias), false, 'B stays out after the secret moved on');
      // A stored file that only shares a secret's size is copied, with its own bytes.
      const lookalike = write(path.join(rootDirs.attachments, users.alex, 'same-size'), 'x'.repeat(fs.statSync(alias).size));
      const third = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      const pieces: Buffer[] = [];
      await format.scanInstanceBackup(path.join(destination, third.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => (
        path.join(uploads, entry.root, entry.path) === lookalike ? { write: async (buffer: Buffer) => { pieces.push(Buffer.from(buffer)); }, end: async () => {} } : null) });
      assert.equal(Buffer.concat(pieces).toString(), fs.readFileSync(lookalike, 'utf8'));
      fs.rmSync(lookalike);
    } finally {
      delete process.env.UNIHUB_GENERATION_SECRET_FILE;
      fs.rmSync(alias, { force: true });
    }
  });

  await t.test('however a run ends, it remembers the secret as it ended, so its copy stays out of the next run', async () => {
    // A at the start, B (with a copy among the stored files) when the run
    // ends, C before the next run: the copy of B must stay out of that one.
    const secretFile = path.join(scratch, 'run-exits', 'key');
    process.env.UNIHUB_RUN_EXIT_SECRET_FILE = secretFile;
    const copy = path.join(rootDirs.attachments, users.alex, 'run-exit-copy');
    const config = require('../dist/src/config') as typeof import('../src/config');
    const link = fs.promises.link;
    let b = Buffer.alloc(0);
    const rotateToB = () => {
      b = Buffer.from(`synthetic-b-${crypto.randomBytes(16).toString('hex')}`);
      fs.writeFileSync(`${secretFile}.next`, b);
      fs.renameSync(`${secretFile}.next`, secretFile);
      write(copy, b);
    };
    // Each exit: how the run gets to B, and the status it ends with.
    const exits: [string, string, () => RunOptions][] = [
      ['the copy fails', 'failed', () => ({ hooks: { afterDump: async () => { rotateToB(); throw new Error('synthetic failure after the rotation'); } } })],
      ['publication fails', 'failed', () => {
        fs.promises.link = async () => { rotateToB(); throw Object.assign(new Error('synthetic: permission denied'), { code: 'EACCES' }); };
        return {};
      }],
      ['the run succeeds', 'succeeded', () => {
        fs.promises.link = async (...args: Parameters<typeof link>) => { rotateToB(); return link(...args); };
        return {};
      }],
    ];
    try {
      for (const [exit, status, arrange] of exits) {
        write(secretFile, `synthetic-a-${crypto.randomBytes(16).toString('hex')}`);
        let ended;
        try {
          ended = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, ...arrange() }))!;
        } finally {
          fs.promises.link = link;
        }
        assert.equal(ended.status, status, `${exit}: ${String(ended.error)}`);
        assert.ok(config.secretGenerationNames(b.length, crypto.createHash('sha256').update(b).digest('hex')), `${exit}: B is remembered`);
        write(secretFile, `synthetic-c-${crypto.randomBytes(16).toString('hex')}`);
        const next = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
        assert.equal(next.status, 'succeeded', `${exit}: ${String(next.error)}`);
        const copied: string[] = [];
        await format.scanInstanceBackup(path.join(destination, next.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
        assert.equal(copied.includes(copy), false, `${exit}: the copy of B is left out`);
        fs.rmSync(copy, { force: true });
      }
    } finally {
      fs.promises.link = link;
      delete process.env.UNIHUB_RUN_EXIT_SECRET_FILE;
      fs.rmSync(copy, { force: true });
    }
  });

  await t.test('a run remembers the secret as it is when its slot is freed, after its last database statement', async () => {
    // As above, with the rotation to B during one of the last statements a
    // start or a run waits for; B is configured when the call returns.
    const state = require('../dist/src/state') as typeof import('../src/state');
    const config = require('../dist/src/config') as typeof import('../src/config');
    const shared = state.getDb()!;
    const secretFile = path.join(scratch, 'last-statement', 'key');
    process.env.UNIHUB_LAST_STATEMENT_SECRET_FILE = secretFile;
    const copy = path.join(rootDirs.attachments, users.alex, 'last-statement-copy');
    let b = Buffer.alloc(0);
    const rotateToB = () => {
      b = Buffer.from(`synthetic-b-${crypto.randomBytes(16).toString('hex')}`);
      fs.writeFileSync(`${secretFile}.next`, b);
      fs.renameSync(`${secretFile}.next`, secretFile);
      write(copy, b);
    };
    // The statement to rotate during: its pattern, which match of it, and whether it then fails.
    let armed: { pattern: RegExp; nth: number; fail: boolean; act?: () => void } | null = null;
    let seen = 0;
    const during = async (sql: string) => {
      if (!armed || !armed.pattern.test(sql) || ++seen !== armed.nth) return;
      const { fail, act = rotateToB } = armed;
      armed = null;
      act();
      if (fail) throw Object.assign(new Error('synthetic: connection reset'), { code: 'ECONNRESET' });
    };
    const intercept = <T extends object>(target: T): T => new Proxy(target, { get: (object, prop) => {
      const value = Reflect.get(object, prop);
      if (typeof value !== 'function') return value;
      if (prop === 'execute') return async (sql: string, ...rest: unknown[]) => { await during(sql); return value.call(object, sql, ...rest); };
      if (prop === 'getConnection') return async () => intercept(await value.call(object));
      return value.bind(object);
    } });
    const finalRead = /WHERE b\.id = \?/;
    const exits: [string, { pattern: RegExp; nth: number; fail: boolean }, RunOptions, 'succeeded' | 'failed' | 'rejected' | null][] = [
      ['the final row read of a success', { pattern: finalRead, nth: 2, fail: false }, {}, 'succeeded'],
      ['the final row read of a failure', { pattern: finalRead, nth: 2, fail: false }, { hooks: { afterDump: async () => { throw new Error('synthetic copy failure'); } } }, 'failed'],
      ['a final row read that fails', { pattern: finalRead, nth: 2, fail: true }, {}, null],
      ['the success transaction', { pattern: /SET status = 'succeeded'/, nth: 1, fail: false }, {}, 'succeeded'],
      ['the failure recording', { pattern: /SET status = 'failed'/, nth: 1, fail: false }, { hooks: { afterDump: async () => { throw new Error('synthetic copy failure'); } } }, 'failed'],
      ['the record of a start that failed', { pattern: /SET status = 'failed'/, nth: 1, fail: false }, {}, 'rejected'],
    ];
    // Every exit is tried, each on its own: the failures are listed together.
    const failures: string[] = [];
    try {
      for (const [exit, statement, options, outcome] of exits) try {
        write(secretFile, `synthetic-a-${crypto.randomBytes(16).toString('hex')}`);
        seen = 0;
        armed = statement;
        let startFails = outcome === 'rejected';
        state.setDb(intercept(new Proxy(shared, { get: (pool, prop) => {
          const value = Reflect.get(pool, prop);
          if (prop !== 'execute' || !startFails) return typeof value === 'function' ? value.bind(pool) : value;
          // A start that fails: its first read of the new row is lost.
          return async (sql: string, ...rest: unknown[]) => {
            if (finalRead.test(sql)) { startFails = false; throw Object.assign(new Error('synthetic: connection reset'), { code: 'ECONNRESET' }); }
            return (value as (...args: unknown[]) => unknown).call(pool, sql, ...rest);
          };
        } })));
        try {
          if (outcome === 'rejected') {
            await assert.rejects(backup.startInstanceBackup({ trigger: 'manual', actorId: users.admin }), /connection reset/, exit);
          } else {
            const ended = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, ...options });
            assert.equal(ended?.status ?? null, outcome, `${exit}: ${String(ended?.error)}`);
          }
        } finally {
          state.setDb(shared);
          armed = null;
        }
        assert.ok(b.length && config.secretGenerationNames(b.length, crypto.createHash('sha256').update(b).digest('hex')), `${exit}: B is remembered`);
        write(secretFile, `synthetic-c-${crypto.randomBytes(16).toString('hex')}`);
        const next = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
        assert.equal(next.status, 'succeeded', `${exit}: ${String(next.error)}`);
        const copied: string[] = [];
        await format.scanInstanceBackup(path.join(destination, next.file_name!), key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
        assert.equal(copied.includes(copy), false, `${exit}: the copy of B is left out`);
      } catch (error) {
        failures.push((error as Error).message.split('\n')[0]);
      } finally {
        fs.rmSync(copy, { force: true });
        b = Buffer.alloc(0);
      }
      assert.deepEqual(failures, []);

      // Removed during the final row read: the run's outcome stands, and a
      // warning names the setting it could not read, never a value.
      const value = `synthetic-removed-${crypto.randomBytes(16).toString('hex')}`;
      write(secretFile, value);
      seen = 0;
      armed = { pattern: finalRead, nth: 2, fail: false, act: () => fs.rmSync(secretFile) };
      const warnings: string[] = [];
      const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
      const restoreLog = captureLog((level, line) => { if (level === 'warn') warnings.push(line); });
      state.setDb(intercept(shared));
      let removed;
      try {
        removed = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin });
      } finally {
        state.setDb(shared);
        restoreLog();
        armed = null;
      }
      assert.equal(removed?.status, 'succeeded', String(removed?.error));
      const warning = warnings.find(line => /Could not read secret files as the run ended/.test(line));
      assert.ok(warning, warnings.join('\n'));
      assert.match(warning, /UNIHUB_LAST_STATEMENT_SECRET_FILE/);
      assert.equal(warning.includes(value), false, 'no value in the log');
    } finally {
      state.setDb(shared);
      delete process.env.UNIHUB_LAST_STATEMENT_SECRET_FILE;
      fs.rmSync(copy, { force: true });
    }
  });

  await t.test('a secret file that grows past the bound after its size was checked is not taken as a secret', async () => {
    // The file is small when its size is looked up and large when it is read.
    const secretFile = write(path.join(scratch, 'growing', 'key'), Buffer.alloc(128 * 1024, 'g'));
    process.env.UNIHUB_GROWING_SECRET_FILE = secretFile;
    const config = require('../dist/src/config') as typeof import('../src/config');
    const statSync = fs.statSync;
    fs.statSync = ((target: import('node:fs').PathLike, ...rest: unknown[]) => {
      const stat = (statSync as (...args: unknown[]) => import('node:fs').Stats)(target, ...rest);
      return String(target) === secretFile ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { size: 16 }) : stat;
    }) as typeof fs.statSync;
    try {
      const run = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(run.status, 'failed');
      assert.match(String(run.error), /UNIHUB_GROWING_SECRET_FILE .* cannot be checked now/);
      assert.equal(config.mayBeSecretGeneration(128 * 1024), false, 'nothing past the bound is remembered');
    } finally {
      fs.statSync = statSync;
      delete process.env.UNIHUB_GROWING_SECRET_FILE;
    }
  });

  await t.test('the generated key: made once the first run is over, sealed, shown once with the password, replaced; an environment key wins', async () => {
    const keys = require('../dist/src/services/instance-backup-key') as typeof import('../src/services/instance-backup-key');
    const status = async () => (await admin.request('GET', '/api/admin/instance-backup')).body as FixtureValue;
    backup.useInstanceBackupConfig({ ...settings, key: null });
    try {
      const made = await status();
      assert.deepEqual([made.enabled, made.key_source, made.key_shown], [true, 'generated', false], 'the page asked before the start has loaded the key already has it');
      await backup.recoverInterruptedInstanceBackups();
      assert.equal((await status()).key_fingerprint, made.key_fingerprint, 'the start makes no second one');
      const [[sealed]] = await pool.query<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'instance_backup_key'");
      await keys.ensureInstanceKey();
      assert.equal((await status()).key_fingerprint, made.key_fingerprint, 'one key, also at the next start');

      const reveal = (client: typeof admin, current_password: string) => client.request('POST', '/api/admin/instance-backup/key/reveal', { current_password });
      assert.deepEqual(await reveal(admin, 'wrong-password').then(reply => [reply.status, reply.body.code]), [403, 'ADMIN_PASSWORD_INCORRECT']);
      assert.equal((await reveal(alex, password)).status, 403);
      const shown = await reveal(admin, password);
      assert.equal(shown.status, 200, JSON.stringify(shown.body));
      const text = String(shown.body.key);
      assert.equal(format.keyFingerprint(Buffer.from(text, 'base64')), made.key_fingerprint);
      assert.equal(String(sealed.setting_value).includes(text), false, 'stored sealed, never as text');
      assert.deepEqual(await reveal(admin, password).then(reply => [reply.status, reply.body.code]), [409, 'INSTANCE_BACKUP_KEY_SHOWN'], 'shown once');
      assert.equal((await status()).key_shown, true);

      const withOld = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
      assert.equal(withOld.status, 'succeeded', String(withOld.error));
      await format.scanInstanceBackup(path.join(destination, withOld.file_name!), Buffer.from(text, 'base64'), backup.INSTANCE_BACKUP_ROOTS);
      const replaced = await admin.request('POST', '/api/admin/instance-backup/key/replace', { current_password: password });
      assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
      assert.notEqual(replaced.body.key, text);
      const after = await status();
      assert.deepEqual([after.key_fingerprint, after.key_shown], [replaced.body.key_fingerprint, true]);
      assert.equal(after.runs.find((run: FixtureValue) => run.id === withOld.id).key_matches, false, 'an older backup needs its old key');
      const [audit] = await pool.query<RowDataPacket[]>("SELECT action, actor_id, details FROM audit_log WHERE action IN ('admin.instance_backup_key_shown', 'admin.instance_backup_key_replaced') ORDER BY action");
      assert.deepEqual(audit.map(row => [row.action, row.actor_id]), [['admin.instance_backup_key_replaced', users.admin], ['admin.instance_backup_key_shown', users.admin]]);
      assert.equal(JSON.stringify(audit).includes(text) || JSON.stringify(audit).includes(String(replaced.body.key)), false, 'no key in the security log');
    } finally {
      backup.useInstanceBackupConfig(settings);
    }
    // INSTANCE_BACKUP_KEY set: UniHub neither shows nor changes it.
    const environment = await admin.request('POST', '/api/admin/instance-backup/key/reveal', { current_password: password });
    assert.deepEqual([environment.status, environment.body.code], [409, 'INSTANCE_BACKUP_KEY_ENVIRONMENT']);
    assert.deepEqual(await status().then(body => [body.key_source, body.key_shown, body.key_fingerprint]), ['environment', true, format.keyFingerprint(key)]);
  });

  await t.test('a backup downloads after the password through its own ticket, with ranges, for administrators only', async () => {
    const run = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
    assert.equal(run.status, 'succeeded', String(run.error));
    const file = path.join(destination, run.file_name!);
    const download = (client: typeof admin, current_password: string, id = run.id) => client.request('POST', `/api/admin/instance-backup/runs/${id}/download`, { current_password });
    assert.deepEqual(await download(admin, 'wrong-password').then(reply => [reply.status, reply.body.code]), [403, 'ADMIN_PASSWORD_INCORRECT']);
    assert.equal((await download(alex, password)).status, 403);
    assert.equal((await download(admin, password, crypto.randomUUID())).status, 404);
    assert.deepEqual(await admin.request('POST', '/api/files/tickets', { kind: 'instance-backup', id: run.id }).then(reply => [reply.status, reply.body.code]), [400, 'TICKET_KIND_INVALID'],
      'only its own route issues the kind');
    const ticket = await download(admin, password);
    assert.equal(ticket.status, 200, JSON.stringify(ticket.body));
    assert.deepEqual([ticket.body.filename, ticket.body.size], [run.file_name, fs.statSync(file).size]);
    later = file;
    const [[entry]] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'admin.instance_backup_downloaded'");
    assert.deepEqual([entry.actor_id, typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details], [users.admin, { run: run.id, file: run.file_name, bytes: fs.statSync(file).size }]);
    const whole = await admin.request('GET', String(ticket.body.url));
    assert.equal(whole.status, 200);
    const part = await admin.request('GET', String(ticket.body.url), undefined, { range: 'bytes=0-15' });
    assert.equal(part.status, 206, 'a dropped download resumes');
    // An administrator who lost server.settings fetches nothing more with it.
    await pool.execute("UPDATE users SET role = 'user' WHERE id = ?", [users.admin]);
    try {
      assert.equal((await admin.request('GET', String(ticket.body.url))).status, 403);
    } finally {
      await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [users.admin]);
    }
  });

  await t.test('restore into an empty installation: refused while not empty, then the data, the files and no sessions', async () => {
    const database = getDatabaseConfig()!;
    await assert.rejects(restoreInstanceBackup({ file: first.file, key, database }), /is not empty/);
    // The empty installation: no tables, storage without files.
    const cx = await pool.getConnection();
    try {
      await cx.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const row of (await cx.query<RowDataPacket[]>('SHOW TABLES'))[0]) await cx.query('DROP TABLE ??', [Object.values(row)[0]]);
      await cx.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally { cx.release(); }
    write(path.join(rootDirs['mail-raw'], 'stray.eml'), 'not empty');
    await assert.rejects(restoreInstanceBackup({ file: first.file, key, database }), /holds files/);
    assert.equal((await pool.query<RowDataPacket[]>('SHOW TABLES'))[0].length, 0, 'a refusal writes nothing');
    fs.rmSync(uploads, { recursive: true, force: true });
    // Another backup under the same name once the first is checked: nothing of it stays.
    const swapped = path.join(scratch, 'swapped.uhib');
    fs.copyFileSync(first.file, swapped);
    await assert.rejects(restoreInstanceBackup({ file: swapped, key, database, print: line => { if (line.startsWith('Restoring ')) fs.copyFileSync(later, swapped); } }),
      /changed between the check and the restore/);
    assert.equal((await pool.query<RowDataPacket[]>('SHOW TABLES'))[0].length, 0);
    fs.rmSync(uploads, { recursive: true, force: true });

    const lines: string[] = [];
    assert.equal(await restoreCommand(['--file', first.file, '--key-file', keyFile], line => lines.push(line)), 0, lines.join('\n'));
    // Nothing the old server still had to do at a provider runs again (the account restore's policy).
    const [[account]] = await pool.query<RowDataPacket[]>('SELECT is_active, delete_emails_on_server, sync_policy_confirmed_at FROM mail_accounts WHERE id = ?', [mailAccount]);
    const [[operation]] = await pool.query<RowDataPacket[]>('SELECT state, status, is_current FROM mail_writebacks WHERE id = ?', [move]);
    const [jobs] = await pool.query<RowDataPacket[]>('SELECT state FROM mail_engine_jobs WHERE operation_id = ?', [move]);
    const [schedules] = await pool.query<RowDataPacket[]>('SELECT email_id, status FROM mail_scheduled_sends WHERE user_id = ? ORDER BY status', [users.alex]);
    const count = async (sql: string) => Number((await pool.query<RowDataPacket[]>(sql))[0][0].count);
    assert.deepEqual({
      account: [Number(account.is_active), Number(account.delete_emails_on_server), account.sync_policy_confirmed_at],
      move: [operation.state, operation.status, Number(operation.is_current)],
      jobs: jobs.map(job => job.state),
      claimed: !!await engine.claimDueJob({ workerId: 'restored-installation', accountId: mailAccount }, pool),
      // The scheduled draft is unscheduled; the started send is never tried again.
      sends: schedules.map(row => [row.email_id, row.status]),
      deletionsQueued: await count("SELECT COUNT(*) AS count FROM mail_server_messages WHERE delete_status = 'pending'"),
      calendarMoves: await count('SELECT COUNT(*) AS count FROM calendar_event_moves'),
    }, {
      account: [0, 0, null], move: ['needs_attention', 'conflict', 0], jobs: ['paused'], claimed: false,
      sends: [[sends.sending, 'unknown']], deletionsQueued: 0, calendarMoves: 0,
    });

    // Every table as the dump had it, but for the running life of the old installation.
    const retired: Record<string, number> = { sessions: 0, ai_connections: 0, ai_clients: 0, devices: 0, device_settings: 0, file_tickets: 0, two_factor_challenges: 0, calendar_event_moves: 0, invites: 0, login_attempts: 0, sign_in_networks: 0,
      // The week the new-device rule stays quiet.
      system_settings: first.manifest.database.tables.system_settings + 1,
      // Export and personal backup jobs: their files are not in the backup. The restore is an entry of the security log.
      data_export_jobs: 0, audit_log: first.manifest.database.tables.audit_log + 1,
      mail_scheduled_sends: first.manifest.database.tables.mail_scheduled_sends - 1, mail_server_messages: first.manifest.database.tables.mail_server_messages - 1 };
    for (const [table, count] of Object.entries(first.manifest.database.tables)) {
      const [[row]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM ${pool.escapeId(table)}`);
      assert.equal(Number(row.count), table in retired ? retired[table] : count, table);
    }
    assert.ok(first.manifest.database.tables.sessions > 0, 'the source had sessions to leave behind');
    assert.ok(first.manifest.database.tables.ai_connections > 0, 'and an AI connection');
    assert.ok(first.manifest.database.tables.devices > 0 && first.manifest.database.tables.device_settings > 0, 'and a device with its app lock');
    for (const file of included) assert.equal(sha(file), hashes.get(file), file);
    for (const file of leftOut) assert.equal(fs.existsSync(file), false, file);

    // The photo whose row the dump holds has its files.
    const [[restoredPhoto]] = await pool.query<RowDataPacket[]>('SELECT sha256, thumb_sha256 FROM contact_photos WHERE user_id = ?', [users.alex]);
    assert.deepEqual([restoredPhoto.sha256, restoredPhoto.thumb_sha256], [photoRow.sha256, photoRow.thumb_sha256]);
    assert.ok(photoFiles.every(file => fs.existsSync(file)), 'the restored photo row has its files');

    assert.match(lines.join('\n'), /Mail accounts are paused/);
    const [runs] = await pool.query<RowDataPacket[]>('SELECT status, file_name, completion_seq FROM instance_backups ORDER BY started_at');
    assert.deepEqual(runs.map(run => run.status), ['failed', 'failed', 'failed', 'succeeded'], 'the run that wrote the backup shows as succeeded');
    assert.deepEqual([runs[3].file_name, Number(runs[3].completion_seq)], ['first.uhib', 1], 'and counts after the runs before it');

    // The restored installation works: old sessions are gone, a sign-in works and alex's data is there.
    assert.equal((await alex.request('GET', '/api/contacts')).status, 401);
    const again = await signIn('alex');
    const contacts = await again.request('GET', '/api/contacts');
    assert.equal(contacts.status, 200);
    assert.match(JSON.stringify(contacts.body), /casey@example\.test/);
  });

  await t.test('a backup made while data changes between its snapshots restores without the Sync mail the providers hold, under another ENCRYPTION_KEY, with its bin', async t2 => {
    const { encrypt, deriveKey } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
    const admin2 = await signIn('admin'), alex2 = await signIn('alex');
    const id = () => crypto.randomUUID();
    const q = async (sql: string, values: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, values))[0];
    // Accounts: Sync; Download that keeps the provider's copies; Download that deletes them; one deleted while the backup runs.
    const account = { sync: id(), keeps: id(), deletes: mailAccount, gone: id() };
    for (const [key, mode, deletes] of [['sync', 'sync', false], ['keeps', 'download', false], ['gone', 'download', true]] as const) {
      await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, sync_mode, is_active, delete_emails_on_server, encrypted_password)
        VALUES (?, ?, ?, 'custom', ?, TRUE, ?, ?)`, [account[key], users.alex, `${key}@example.test`, mode, deletes, encrypt('synthetic-mail-password')]);
    }
    // The restore above turned provider deletion off until the person confirms it again; confirmed.
    await pool.execute('UPDATE mail_accounts SET encrypted_password = ?, delete_emails_on_server = TRUE WHERE id = ?', [encrypt('synthetic-mail-password'), account.deletes]);
    const mailbox: Record<string, string> = {};
    for (const key of ['sync', 'keeps', 'deletes'] as const) {
      mailbox[key] = id();
      await pool.execute("INSERT INTO mail_remote_mailboxes (id, user_id, mail_account_id, remote_name, uidvalidity, state) VALUES (?, ?, ?, 'INBOX', 1, 'active')", [mailbox[key], users.alex, account[key]]);
      await pool.execute("INSERT INTO mail_engine_cursors (mailbox_id, stream, user_id, mail_account_id, uidvalidity, covered_through) VALUES (?, 'recent', ?, ?, 1, 99)", [mailbox[key], users.alex, account[key]]);
    }
    let uid = 100;
    const message = async (key: keyof typeof account, fields: { draft?: boolean; missing?: boolean; present?: boolean; filed?: string; folder?: string; file?: boolean } = {}) => {
      const email = id();
      const raw = fields.file === false ? path.join(rootDirs['mail-raw'], users.alex, `${email}-absent.eml`) : write(path.join(rootDirs['mail-raw'], users.alex, `${email}.eml`), `Subject: ${email}\r\n\r\n`);
      await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder, is_draft, remote_missing, filing_account_id, raw_storage_path, content_state, import_complete)
        VALUES (?, ?, ?, 'casey@example.test', '[]', ?, ?, ?, ?, ?, 'complete', TRUE)`, [email, users.alex, account[key], fields.folder ?? 'inbox', !!fields.draft, !!fields.missing, fields.filed ?? null, raw]);
      await pool.execute('INSERT INTO email_attachments (id, email_id, user_id, filename, storage_path) VALUES (?, ?, ?, ?, ?)',
        [id(), email, users.alex, 'a.txt', write(path.join(rootDirs.attachments, users.alex, `${email}-a.txt`), email)]);
      if (fields.present !== false && mailbox[key]) await pool.execute("INSERT INTO mail_remote_occurrences (id, user_id, mail_account_id, mailbox_id, uidvalidity, uid, email_id, presence) VALUES (?, ?, ?, ?, 1, ?, ?, 'present')",
        [id(), users.alex, account[key], mailbox[key], uid++, email]);
      return email;
    };
    const mail = {
      syncCopy: await message('sync'), syncDraft: await message('sync', { draft: true }), syncMissing: await message('sync', { missing: true }),
      syncUnsettled: await message('sync'), syncFiled: await message('sync', { filed: account.deletes }), syncNoFile: await message('sync', { draft: true, file: false }),
      keepsCopy: await message('keeps'), keepsOnly: await message('keeps', { present: false }), deletesCopy: await message('deletes'),
      inOldFolder: await message('deletes', { folder: 'oldbox' }), gone: await message('gone'),
    };
    await pool.execute("INSERT INTO mail_folders (id, user_id, mail_account_id, slug, display_name, is_system, position) VALUES (?, ?, ?, 'oldbox', 'Old box', FALSE, 500)", [id(), users.alex, account.deletes]);
    await pool.execute(`INSERT INTO mail_writebacks (id, user_id, mail_account_id, email_id, action, target_value, base_value, target_folder, remote_folder,
        remote_uid, remote_uidvalidity, status, state, is_current, available_at)
      VALUES (?, ?, ?, ?, 'move', 'trash', 'inbox', 'trash', 'INBOX', 1, 1, 'pending', 'queued', TRUE, UTC_TIMESTAMP())`, [id(), users.alex, account.sync, mail.syncUnsettled]);
    const providerCopies = [mail.syncCopy];
    await pool.execute('UPDATE emails SET is_read = TRUE, is_starred = TRUE WHERE id = ?', [mail.keepsCopy]);
    // A Download account whose provider keeps its copies comes back whole: its messages in their folders, read/star state, occurrences and coverage.
    const downloadAccount = async () => [
      await q('SELECT id, folder, is_read, is_starred FROM emails WHERE mail_account_id = ? ORDER BY id', [account.keeps]),
      await q('SELECT email_id FROM mail_remote_occurrences WHERE mail_account_id = ? ORDER BY email_id', [account.keeps]),
      await q('SELECT mailbox_id, covered_through FROM mail_engine_cursors WHERE mail_account_id = ?', [account.keeps]),
    ];
    // A task and a contact in the bin before the backup (#340), and a generated key sealed with this installation's key.
    const task = await alex2.request('POST', '/api/calendar/events', { title: 'Synthetic binned task', is_todo_only: true });
    assert.ok([200, 201].includes(task.status), JSON.stringify(task.body));
    const taskId = String((task.body.event as FixtureValue).id);
    assert.equal((await alex2.request('DELETE', `/api/calendar/events/${taskId}`)).status, 200);
    const contactInGap = await alex2.request('POST', '/api/contacts', { name: { given: 'Dana' }, emails: ['dana@example.test'] });
    const generatedKey = crypto.randomBytes(32).toString('base64');
    await pool.execute("INSERT INTO system_settings (setting_key, setting_value) VALUES ('instance_backup_key', ?)", [encrypt(generatedKey)]);

    // "Include synced mail" on: everything, one snapshot; saved with the password, in the security log.
    const put = (include: boolean) => admin2.request('PUT', '/api/admin/instance-backup/settings', { time_utc: '03:30', keep: 14, include_synced_mail: include, current_password: password });
    assert.equal((await put(true)).body.include_synced_mail, true);
    const everything = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin }))!;
    assert.equal(everything.status, 'succeeded', String(everything.error));
    const whole = await format.scanInstanceBackup(path.join(destination, everything.file_name!), key, backup.INSTANCE_BACKUP_ROOTS);
    assert.deepEqual([whole.manifest.scope, whole.manifest.database.tables.emails], [{ synced_mail: true }, Number((await q('SELECT COUNT(*) AS n FROM emails'))[0].n)]);
    // created_at holds whole seconds, so the new entry is the one that was not there before.
    const logged = () => q("SELECT id, details FROM audit_log WHERE action = 'admin.instance_backup_settings_changed'");
    const earlier = (await logged()).map(entry => entry.id);
    assert.equal((await put(false)).body.include_synced_mail, false);
    const [switched] = (await logged()).filter(entry => !earlier.includes(entry.id));
    assert.equal((typeof switched.details === 'string' ? JSON.parse(switched.details) : switched.details).include_synced_mail, false);

    // The room a run asks for: 24 MiB of provider copies count only when they are in the backup.
    const copies: string[] = [];
    for (let n = 0; n < 24; n++) copies.push(await message('sync', { file: false }));
    await pool.query('UPDATE emails SET body_text = REPEAT(?, 1048576) WHERE id IN (?)', ['x', copies]);
    await pool.query('ANALYZE TABLE emails');
    const statfs = t2.mock.method(fs.promises, 'statfs', async () => ({ bsize: 4096, blocks: 4096, bavail: 0, bfree: 0 }));
    const needed = async (include: boolean) => {
      await put(include);
      const refused = await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin });
      return Number(/about (\d+) MiB needed/.exec(String(refused!.error))![1]);
    };
    const [withMail, without] = [await needed(true), await needed(false)];
    assert.ok(withMail - without >= 10, `${withMail} MiB with the synced mail, ${without} MiB without`);
    // The kept mail counts by its size: three of these messages hold 24 MiB.
    const heavy = [mail.keepsCopy, mail.keepsOnly, mail.deletesCopy];
    await pool.query('UPDATE emails SET body_html = REPEAT(?, 8388608) WHERE id IN (?)', ['x', heavy]);
    const withHeavy = await needed(false);
    assert.ok(withHeavy - without >= 24 && withHeavy - without < 40, `${withHeavy} MiB with 24 MiB of kept mail, ${without} MiB before`);
    await pool.query('UPDATE emails SET body_html = NULL WHERE id IN (?)', [heavy]);
    // The last backup's size counts while the choice is the one it was made with, also when the same choice is saved again; not one from before the choice changed.
    // Both times hold whole seconds: the backup is moved clearly before the change.
    await pool.execute('UPDATE instance_backups SET size_bytes = ?, started_at = started_at - INTERVAL 2 SECOND WHERE id = ?', [1024 ** 3, everything.id]);
    assert.equal(await needed(false), without, 'the larger backup held the synced mail');
    await pool.execute("UPDATE system_settings SET updated_at = ? WHERE setting_key = 'instance_backup_synced_mail'", [new Date(new Date(everything.started_at).getTime() - 60_000)]);
    assert.ok(await needed(false) > 1024, 'as large as the last one of the same choice');
    await pool.execute('UPDATE instance_backups SET size_bytes = ?, started_at = ? WHERE id = ?', [everything.size_bytes, new Date(everything.started_at), everything.id]);
    statfs.mock.restore();
    await pool.query('DELETE FROM emails WHERE id IN (?)', [copies]);

    // A draft with an attachment, saved again between the snapshots with another body and attachment.
    const attachment = (name: string) => ({ filename: name, contentType: 'text/plain', dataBase64: Buffer.from(`${name} bytes`).toString('base64') });
    const drafted = await alex2.request('POST', '/api/mail/drafts', { account_id: account.keeps, to: 'casey@example.test', subject: 'Synthetic draft',
      body: 'First revision', isHtml: false, attachments: [attachment('first.txt')] });
    assert.ok([200, 201].includes(drafted.status), JSON.stringify(drafted.body));
    const draftId = String((drafted.body.draft as FixtureValue).id);

    // The default backup, with changes in the gaps between its snapshots.
    const keptDownload = await downloadAccount();
    const late = id();
    const run = (await backup.runInstanceBackup({ trigger: 'manual', actorId: users.admin, hooks: { betweenDumps: async index => {
      if (index === 2) {
        // After the messages and their attachments: the draft's new revision is not in the file, and a new message's folder recovery row has no message there.
        const saved = await alex2.request('PUT', `/api/mail/drafts/${draftId}`, { body: 'Second revision', isHtml: false, existing_attachment_ids: [], attachments: [attachment('second.txt')] });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder) VALUES (?, ?, ?, 'casey@example.test', '[]', 'inbox')`, [late, users.alex, account.deletes]);
        await pool.execute(`INSERT INTO mail_folder_recovery_items (email_id, user_id, source_account_id, original_folder, target_folder, action)
          VALUES (?, ?, ?, 'inbox', 'trash', 'move')`, [late, users.alex, account.deletes]);
      }
      if (index !== 3) return;
      // After the mail, before every other table.
      await pool.execute("INSERT INTO mail_folders (id, user_id, mail_account_id, slug, display_name, is_system, position) VALUES (?, ?, ?, 'projects', 'Projects', FALSE, 510)", [id(), users.alex, account.keeps]);
      await pool.execute("UPDATE emails SET folder = 'projects' WHERE id = ?", [mail.keepsOnly]);
      await pool.execute("DELETE FROM mail_folders WHERE user_id = ? AND slug = 'oldbox'", [users.alex]);
      await pool.execute('DELETE FROM mail_accounts WHERE id = ?', [account.gone]);
      const fresh = id();
      await pool.execute("INSERT INTO mail_accounts (id, user_id, email_address, provider, sync_mode, is_active) VALUES (?, ?, 'fresh@example.test', 'custom', 'sync', TRUE)", [fresh, users.alex]);
      await pool.execute("INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder) VALUES (?, ?, ?, 'casey@example.test', '[]', 'inbox')", [id(), users.alex, fresh]);
      assert.equal((await alex2.request('DELETE', `/api/contacts/${(contactInGap.body.contact as FixtureValue).id}`)).status, 200);
      const linked = await alex2.request('POST', '/api/calendar/events', { title: 'Synthetic task from mail', is_todo_only: true, source_email_id: mail.deletesCopy });
      assert.ok([200, 201].includes(linked.status), JSON.stringify(linked.body));
    } } }))!;
    assert.equal(run.status, 'succeeded', String(run.error));
    const file = path.join(destination, run.file_name!);
    const copied: string[] = [];
    const scanned = await format.scanInstanceBackup(file, key, backup.INSTANCE_BACKUP_ROOTS, { onFile: entry => { copied.push(path.join(uploads, entry.root, entry.path)); return null; } });
    assert.deepEqual(scanned.manifest.scope, { synced_mail: false });
    assert.ok(scanned.keys?.includes(process.env.ENCRYPTION_KEY!), 'the key travels inside the file');
    assert.equal(JSON.stringify(scanned.manifest).includes(process.env.ENCRYPTION_KEY!), false, 'never in the manifest');
    for (const email of providerCopies) assert.equal(copied.some(entry => entry.includes(email)), false, 'a provider copy\'s files stay out');
    for (const email of [mail.keepsCopy, mail.keepsOnly, mail.syncDraft]) assert.ok(copied.some(entry => entry.includes(email)), `${email}: ${JSON.stringify(copied.filter(entry => entry.includes(users.alex)))}`);

    // Into an empty installation, by the command, under another ENCRYPTION_KEY.
    const cx = await pool.getConnection();
    try {
      await cx.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const row of (await cx.query<RowDataPacket[]>('SHOW TABLES'))[0]) await cx.query('DROP TABLE ??', [Object.values(row)[0]]);
      await cx.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally { cx.release(); }
    for (const root of Object.values(rootDirs)) fs.rmSync(root, { recursive: true, force: true });
    const otherKey = `synthetic-other-encryption-key-${crypto.randomBytes(8).toString('hex')}`;
    const restored = spawnSync(process.execPath, [path.join(__dirname, '../dist/src/instance-restore.js'), '--file', file, '--key-file', keyFile],
      { env: { ...process.env, ENCRYPTION_KEY: otherKey, ENCRYPTION_KEY_PREVIOUS: '' }, encoding: 'utf8', timeout: 600000 });
    assert.equal(restored.status, 0, `${restored.stdout}\n${restored.stderr}`);
    assert.match(restored.stdout, /sealed with this one's/);
    assert.doesNotMatch(restored.stdout, /Tasks made from a message/, 'the task\'s message is kept');

    // No row breaks a foreign key.
    const foreignKeys = await q(`SELECT k.TABLE_NAME AS child, k.COLUMN_NAME AS col, k.REFERENCED_TABLE_NAME AS parent, k.REFERENCED_COLUMN_NAME AS ref FROM information_schema.KEY_COLUMN_USAGE k
      WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL`);
    for (const fk of foreignKeys) {
      const [orphans] = await q(`SELECT COUNT(*) AS n FROM ${pool.escapeId(fk.child)} c WHERE c.${pool.escapeId(fk.col)} IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ${pool.escapeId(fk.parent)} p WHERE p.${pool.escapeId(fk.ref)} = c.${pool.escapeId(fk.col)})`);
      assert.equal(Number(orphans.n), 0, `${fk.child}.${fk.col} -> ${fk.parent}`);
    }
    const present = new Set((await q('SELECT id FROM emails')).map(row => String(row.id)));
    for (const email of providerCopies) assert.equal(present.has(email), false, 'provider copies are not restored');
    for (const name of ['syncDraft', 'syncMissing', 'syncUnsettled', 'syncFiled', 'syncNoFile', 'keepsCopy', 'keepsOnly', 'deletesCopy', 'inOldFolder'] as const) {
      assert.ok(present.has(mail[name]), `${name} is kept: ${restored.stdout}`);
    }
    assert.equal(present.has(mail.gone) || present.has(late), false, 'nothing of the deleted account, no message the file lacks');
    // The draft as one save left it: body and attachment of the same revision, with its file.
    const [draft] = await q('SELECT body_text FROM emails WHERE id = ?', [draftId]);
    const draftAttachments = await q('SELECT filename, storage_path FROM email_attachments WHERE email_id = ?', [draftId]);
    assert.deepEqual([draft?.body_text, draftAttachments.map(row => row.filename)], ['First revision', ['first.txt']]);
    assert.equal(fs.readFileSync(String(draftAttachments[0].storage_path), 'utf8'), 'first.txt bytes');
    assert.equal(Number((await q('SELECT COUNT(*) AS n FROM mail_accounts WHERE id = ?', [account.gone]))[0].n), 0);
    assert.equal(Number((await q(`SELECT COUNT(*) AS n FROM emails e WHERE NOT EXISTS (SELECT 1 FROM mail_folders f WHERE f.user_id = e.user_id AND f.slug = e.folder)`))[0].n), 0, 'every kept message is in a listed folder');
    // Coverage: the Sync account starts over; the Download accounts keep theirs.
    assert.deepEqual((await q('SELECT mail_account_id FROM mail_engine_cursors')).map(row => String(row.mail_account_id)).sort(), [account.deletes, account.keeps].sort());
    assert.deepEqual(await downloadAccount(), keptDownload, 'the Download account comes back whole');
    const [noFile] = await q('SELECT content_state, import_complete FROM emails WHERE id = ?', [mail.syncNoFile]);
    assert.deepEqual([noFile.content_state, Number(noFile.import_complete)], ['queued', 0], 'a kept message without its original is fetched again');
    assert.ok(fs.existsSync(path.join(rootDirs['mail-raw'], users.alex, `${mail.syncDraft}.eml`)));
    assert.equal(fs.existsSync(path.join(rootDirs['mail-raw'], users.alex, `${mail.syncCopy}.eml`)), false);
    const [[restoredEntry]] = await pool.query<RowDataPacket[]>("SELECT actor_id, source FROM audit_log WHERE action = 'admin.instance_backup_restored'");
    assert.deepEqual([restoredEntry.actor_id, restoredEntry.source], [null, 'job']);

    // The keys: the old ENCRYPTION_KEY rides in the ring, sealed with the new one, and opens what it sealed.
    const open = (secret: string, sealedText: string) => {
      const [, iv, tag, data] = sealedText.split(':');
      const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(iv, 'hex'));
      decipher.setAuthTag(Buffer.from(tag, 'hex'));
      return decipher.update(data, 'hex', 'utf8') + decipher.final('utf8');
    };
    const [ring] = await q("SELECT setting_value FROM system_settings WHERE setting_key = 'restored_encryption_keys'");
    const ringKeys = JSON.parse(open(otherKey, String(ring.setting_value))) as string[];
    assert.deepEqual(ringKeys, [process.env.ENCRYPTION_KEY]);
    const [stored] = await q('SELECT encrypted_password FROM mail_accounts WHERE id = ?', [account.deletes]);
    assert.equal(open(ringKeys[0], String(stored.encrypted_password)), 'synthetic-mail-password');
    const [instanceKeyRow] = await q("SELECT setting_value FROM system_settings WHERE setting_key = 'instance_backup_key'");
    assert.equal(open(ringKeys[0], String(instanceKeyRow.setting_value)), generatedKey);

    // #340: the task binned before the backup and the contact binned between its snapshots come back from the bin.
    const alex3 = await signIn('alex');
    const bin = await alex3.request('GET', '/api/bin');
    assert.equal(bin.status, 200);
    const items = (bin.body.items as FixtureValue[]);
    for (const title of ['Synthetic binned task', 'Dana']) {
      const item = items.find(entry => String(entry.title).includes(title));
      assert.ok(item, `${title} is in the bin: ${JSON.stringify(items.map(entry => entry.title))}`);
      const back = await alex3.request('POST', `/api/bin/${item.id}/restore`, {});
      assert.equal(back.status, 200, JSON.stringify(back.body));
    }
    assert.match(JSON.stringify((await alex3.request('GET', '/api/contacts')).body), /dana@example\.test/);
    assert.equal(Number((await q("SELECT COUNT(*) AS n FROM calendar_events WHERE title = 'Synthetic task from mail' AND source_email_id = ?", [mail.deletesCopy]))[0].n), 1);
  });
});

test('the first run: its owner restores a backup from the folder in place of the new installation, only while alone and without stored files', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 900000,
}, async t => {
  fs.mkdirSync(scratch, { recursive: true, mode: 0o700 });
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const api = await startTestApi(t);
  const backup = require('../dist/src/services/instance-backup') as typeof import('../src/services/instance-backup');
  const here = require('../dist/src/services/instance-restore-here') as typeof import('../src/services/instance-restore-here');
  const { restoreInstanceBackup } = require('../dist/src/services/instance-restore') as typeof import('../src/services/instance-restore');
  const { getDatabaseConfig } = require('../dist/src/services/database-config') as typeof import('../src/services/database-config');
  const destination = path.join(scratch, 'first-run-destination');
  fs.mkdirSync(destination, { recursive: true });
  const key = crypto.randomBytes(32);
  const settings = { dir: destination, dirSource: 'environment' as const, key, timeUtc: '03:30', keep: 14, errors: [] as string[] };
  backup.useInstanceBackupConfig(settings);

  // The installation a first start made: its bootstrap owner, alone.
  const owner = api.client();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD!;
  assert.equal((await owner.request('POST', '/api/auth/signin', { email: process.env.BOOTSTRAP_ADMIN_EMAIL, password })).status, 200);
  assert.equal((await owner.request('GET', '/api/start')).body.first_run, true);
  assert.equal(await backup.runDueInstanceBackup(new Date('2030-01-15T12:00:00Z')), null, 'no daily run during the first run');
  // What the old server had besides: a backup and an old personal backup file, neither of them on the new one.
  await pool.execute(`INSERT INTO instance_backups (id, trigger_kind, status, file_name, size_bytes, app_version, migration_id, started_at, finished_at, completion_seq)
    VALUES (UUID(), 'schedule', 'succeeded', 'unihub-instance-elsewhere.uhib', 4096, '0.0.0', 0, '2026-01-01 03:30:00', '2026-01-01 03:31:00', 1)`);
  await pool.execute("INSERT INTO legacy_personal_backups (path_hash, path, kind) VALUES (REPEAT('a', 64), ?, 'file')", [path.join(rootDirs.backups, 'elsewhere.zip')]);
  await pool.execute("INSERT INTO system_settings (setting_key, setting_value) VALUES ('legacy_backup_leftovers', '3')");
  const made = (await backup.runInstanceBackup({ trigger: 'manual', actorId: null }))!;
  assert.equal(made.status, 'succeeded', String(made.error));
  const status = await owner.request('GET', '/api/admin/instance-backup/restore');
  assert.equal(status.status, 200, JSON.stringify(status.body));
  assert.deepEqual((status.body.candidates as FixtureValue[]).map(entry => [entry.file_name, entry.restorable]), [[made.file_name, true]]);
  const restore = (body: Record<string, unknown>) => owner.request('POST', '/api/admin/instance-backup/restore', { file_name: made.file_name, key: key.toString('base64'), current_password: password, ...body });
  const code = (reply: { status: number; body: FixtureValue }) => [reply.status, reply.body.code];

  assert.deepEqual(code(await restore({ current_password: 'wrong-password' })), [403, 'ADMIN_PASSWORD_INCORRECT']);
  assert.deepEqual(code(await restore({ key: crypto.randomBytes(32).toString('base64') })), [400, 'INSTANCE_RESTORE_KEY_WRONG']);
  assert.deepEqual(code(await restore({ file_name: '../../etc/passwd' })), [400, 'INSTANCE_RESTORE_FILE_INVALID']);
  write(path.join(rootDirs.recordings, 'stray.webm'), 'a stored file');
  assert.deepEqual(code(await restore({})), [409, 'FIRST_RUN_OVER'], 'a stored file ends the first run');
  fs.rmSync(rootDirs.recordings, { recursive: true, force: true });

  // A second person ends the first run: the owner is refused, another administrator never gets in.
  const second = crypto.randomUUID();
  const hash = await (require('bcryptjs') as typeof import('bcryptjs')).hash(password, 4);
  await pool.execute("INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, 'second@example.test', ?, 'Second', 'admin')", [second, hash]);
  const other = api.client();
  assert.equal((await other.request('POST', '/api/auth/signin', { email: 'second@example.test', password })).status, 200);
  assert.equal((await other.request('GET', '/api/admin/instance-backup/restore')).status, 403, 'only the owner');
  assert.deepEqual(code(await restore({})), [409, 'FIRST_RUN_OVER']);
  assert.equal((await owner.request('GET', '/api/start')).body.first_run, undefined);
  // The restore itself checks again on its own connection before a table goes.
  await assert.rejects(restoreInstanceBackup({ file: path.join(destination, made.file_name!), key, database: getDatabaseConfig()!, replaceFresh: true }), /no longer new/);
  assert.equal(Number((await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM users'))[0][0].n), 2, 'nothing changed');
  await pool.execute('DELETE FROM users WHERE id = ?', [second]);
  await pool.execute("UPDATE system_settings SET setting_value = 'open' WHERE setting_key = 'first_run'");

  // "Start with an empty installation": the first run ends and the generated key is made.
  backup.useInstanceBackupConfig({ ...settings, key: null });
  const empty = await owner.request('POST', '/api/admin/instance-backup/first-run/done', {});
  assert.deepEqual([empty.status, empty.body.first_run, empty.body.key_source], [200, false, 'generated']);
  backup.useInstanceBackupConfig(settings);
  await pool.execute("UPDATE system_settings SET setting_value = 'open' WHERE setting_key = 'first_run'");

  // Two requests at once: one restore. It checks the whole file, replaces the installation and ends the process.
  let exited!: () => void;
  const ended = new Promise<void>(resolve => { exited = resolve; });
  here.afterRestore.exit = () => exited();
  const both = await Promise.all([restore({}), restore({})]);
  assert.deepEqual(both.map(reply => reply.status).sort(), [202, 409], JSON.stringify(both.map(reply => reply.body)));
  await ended;
  const outcome = JSON.parse(fs.readFileSync(path.join(destination, '.last-restore.json'), 'utf8'));
  assert.deepEqual([outcome.ok, outcome.file, outcome.error], [true, made.file_name, null]);
  assert.deepEqual(code(await owner.request('GET', '/api/start')), [503, 'RESTORE_IN_PROGRESS'], 'until the restart, only the health checks answer');
  const upgrade = await new Promise<string>(resolve => {
    const socket = net.connect(Number(new URL(api.origin).port), '127.0.0.1', () => socket.write(`GET /api/chat/calls/check HTTP/1.1\r\nhost: 127.0.0.1\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-key: ${crypto.randomBytes(16).toString('base64')}\r\nsec-websocket-version: 13\r\n\r\n`));
    socket.once('data', data => { resolve(data.toString().split('\r\n')[0]); socket.destroy(); });
    socket.on('error', error => resolve(String(error)));
  });
  assert.match(upgrade, / 503 /, 'a WebSocket too');
  assert.equal((await owner.request('GET', '/health')).status, 200);
  const [[firstRun]] = await pool.query<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'first_run'");
  assert.equal(firstRun.setting_value, 'done', 'the restored installation is past its first run');
  // Admin › Backups lists what is in this server's folder.
  const listed = await backup.getInstanceBackupStatus();
  assert.deepEqual([listed.kept.count, listed.runs.map(run => [run.file_name, run.downloadable])], [1, [[made.file_name, true], ['unihub-instance-elsewhere.uhib', false]]]);
  const { personalBackupsStatus } = require('../dist/src/services/legacy-personal-backups') as typeof import('../src/services/legacy-personal-backups');
  assert.deepEqual(await personalBackupsStatus(), { files: 0, left: null });
  assert.equal(Number((await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM instance_backups WHERE id = ? AND status = 'succeeded'", [made.id]))[0][0].n), 1);
});
