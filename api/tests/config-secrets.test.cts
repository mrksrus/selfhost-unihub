const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');

const config = require('../dist/src/config') as typeof import('../src/config');

// F10: every secret as a file or a variable, and an instance backup key of its own.
function scratch(t: import('node:test').TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-secrets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return (name: string, content: string) => { const file = path.join(dir, name); fs.writeFileSync(file, content, { mode: 0o600 }); return file; };
}

test('a secret comes from NAME_FILE before NAME; both set and different is refused without showing either', t => {
  const file = scratch(t);
  const value = 'synthetic-secret-' + crypto.randomBytes(8).toString('hex');
  assert.equal(config.readSecret('JWT_SECRET', {}), undefined);
  assert.equal(config.readSecret('JWT_SECRET', { JWT_SECRET: value }), value);
  // One trailing line break is how files are written; it is not part of the secret.
  assert.equal(config.readSecret('JWT_SECRET', { JWT_SECRET_FILE: file('jwt', `${value}\n`) }), value);
  assert.equal(config.readSecret('JWT_SECRET', { JWT_SECRET_FILE: file('crlf', `${value}\r\n`) }), value);
  assert.equal(config.readSecret('JWT_SECRET', { JWT_SECRET_FILE: file('same', value), JWT_SECRET: value }), value);

  const refusals: [NodeJS.ProcessEnv, RegExp][] = [
    [{ JWT_SECRET_FILE: file('other', value), JWT_SECRET: `${value}-other` }, /JWT_SECRET and JWT_SECRET_FILE are both set and differ/],
    [{ JWT_SECRET_FILE: path.join(os.tmpdir(), `missing-${crypto.randomUUID()}`) }, /JWT_SECRET_FILE \(.+\) does not exist/],
    [{ JWT_SECRET_FILE: file('empty', '\n') }, /JWT_SECRET_FILE \(.+\) is empty/],
    [{ JWT_SECRET_FILE: os.tmpdir() }, /is not a file/],
  ];
  for (const [env, message] of refusals) {
    assert.throws(() => config.readSecret('JWT_SECRET', env), (error: Error) => {
      assert.ok(error instanceof config.SecretConfigError);
      assert.match(error.message, message);
      assert.equal(error.message.includes(value), false, 'no value in the message');
      return true;
    });
  }
});

// The instance backup leaves out stored files with the bytes of any secret
// file the process has read: by size and hash, so the bytes are never kept.
test('a secret file read by the process is remembered by size and hash, also after it is replaced', t => {
  const file = scratch(t);
  const first = file('generation', `synthetic-generation-${crypto.randomBytes(8).toString('hex')}\n`);
  const bytes = fs.readFileSync(first);
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  process.env.UNIHUB_REMEMBERED_SECRET_FILE = first;
  t.after(() => { delete process.env.UNIHUB_REMEMBERED_SECRET_FILE; });
  assert.equal(config.secretGenerationNames(bytes.length, hash), null);
  assert.ok(config.readSecret('UNIHUB_REMEMBERED_SECRET'));
  fs.writeFileSync(first, 'synthetic-next-generation');
  assert.equal(config.mayBeSecretGeneration(bytes.length), true);
  assert.deepEqual(config.secretGenerationNames(bytes.length, hash), ['UNIHUB_REMEMBERED_SECRET_FILE'], 'the file as read, line break included');
  // A reading for another environment (a check, a test) is not this process's secret.
  const other = fs.readFileSync(file('other', 'synthetic-other-environment'));
  config.readSecret('UNIHUB_OTHER_SECRET', { UNIHUB_OTHER_SECRET_FILE: path.join(path.dirname(first), 'other') });
  assert.equal(config.secretGenerationNames(other.length, crypto.createHash('sha256').update(other).digest('hex')), null);
});

// A secret path that turns into a FIFO (or a device) must not hang the
// process in a blocking open: it is refused as not a file. In a child, so a
// hang ends at its timeout instead of stopping this test run.
test('a backup run refuses a FIFO at a secret path at once instead of hanging', t => {
  const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-fifo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fifo = path.join(dir, 'key');
  if (spawnSync('mkfifo', [fifo]).status !== 0) return t.skip('mkfifo is not available');
  const service = path.join(__dirname, '..', 'dist', 'src', 'services', 'instance-backup.js');
  const child = spawnSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(service)}).sampleSecretFiles().unreadable))`], {
    env: { ...process.env, UNIHUB_FIFO_SECRET_FILE: fifo }, timeout: 10_000, encoding: 'utf8',
  });
  assert.equal(child.signal, null, 'the sample returned instead of hanging');
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), [`UNIHUB_FIFO_SECRET_FILE (${fifo})`]);
});

// Startup reads a secret file the same bounded, nonblocking way: a FIFO is
// refused at once, and a file that grows past the bound after its size was
// looked up is refused rather than read to its end.
test('a secret file that is a FIFO, or grows past the bound while it is read, is refused at startup', t => {
  const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unihub-startup-secret-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fifo = path.join(dir, 'fifo');
  if (spawnSync('mkfifo', [fifo]).status === 0) {
    const configModule = path.join(__dirname, '..', 'dist', 'src', 'config.js');
    const child = spawnSync(process.execPath, ['-e', `try { require(${JSON.stringify(configModule)}).readSecret('JWT_SECRET', { JWT_SECRET_FILE: ${JSON.stringify(fifo)} }); } catch (error) { process.stdout.write(error.message); }`], {
      timeout: 10_000, encoding: 'utf8',
    });
    assert.equal(child.signal, null, 'the read returned instead of hanging');
    assert.match(child.stdout, /JWT_SECRET_FILE \(.+\) is not a file/);
  }
  // The file is small when its size is looked up and large when it is read.
  const grown = path.join(dir, 'grown');
  fs.writeFileSync(grown, Buffer.alloc(128 * 1024, 'g'));
  const fstatSync = fs.fstatSync;
  fs.fstatSync = ((descriptor: number, ...rest: unknown[]) => {
    const stat = (fstatSync as (...args: unknown[]) => import('node:fs').Stats)(descriptor, ...rest);
    return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { size: 16 });
  }) as typeof fs.fstatSync;
  process.env.UNIHUB_GROWN_SECRET_FILE = grown;
  try {
    assert.throws(() => config.readSecret('UNIHUB_GROWN_SECRET'), /UNIHUB_GROWN_SECRET_FILE \(.+\) is larger than a secret can be/);
  } finally {
    fs.fstatSync = fstatSync;
    delete process.env.UNIHUB_GROWN_SECRET_FILE;
  }
  assert.equal(config.mayBeSecretGeneration(128 * 1024), false, 'nothing past the bound is remembered');
});

test('the database password and URL may be files, for the API and the readiness wait alike', t => {
  const file = scratch(t);
  const { getDatabaseConfig } = require('../dist/src/services/database-config') as typeof import('../src/services/database-config');
  const base = { MYSQL_HOST: 'db.example.test', MYSQL_DATABASE: 'unihub', MYSQL_USER: 'unihub' };
  assert.equal(getDatabaseConfig({ ...base, MYSQL_PASSWORD_FILE: file('db', 'synthetic-db-password\n') })?.password, 'synthetic-db-password');
  assert.equal(getDatabaseConfig({ DATABASE_URL_FILE: file('url', 'mysql://u:p%40ss@db.example.test:3307/unihub\n') })?.password, 'p@ss');
  assert.throws(() => getDatabaseConfig({ ...base, MYSQL_PASSWORD: 'a', MYSQL_PASSWORD_FILE: file('db2', 'b') }), /both set and differ/);
});

test('the instance backup is off without a destination and a key, and refuses a key that is short or another secret', t => {
  const file = scratch(t);
  const others = { JWT_SECRET: 'synthetic-jwt', ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'), ENCRYPTION_KEY_PREVIOUS: '', BACKUP_MASTER_KEY: '' };
  const key = crypto.randomBytes(48);
  const parse = (env: NodeJS.ProcessEnv) => config.parseInstanceBackupConfig(env, others);

  const off = parse({});
  // Unset: the folder in /app/uploads, and the key the server makes.
  assert.deepEqual([off.dir, off.dirSource, off.key, off.errors], [config.INSTANCE_BACKUP_DEFAULT_DIR, 'default', null, []]);
  // The instance backup schedule's defaults stay one named pair.
  assert.deepEqual([off.timeUtc, off.keep], [config.INSTANCE_BACKUP_DEFAULT_TIME_UTC, config.INSTANCE_BACKUP_DEFAULT_KEEP]);
  assert.deepEqual([parse({ INSTANCE_BACKUP_DIR: '/backup/instance' }).dirSource, parse({ INSTANCE_BACKUP_DIR: '/backup/instance' }).key], ['environment', null]);

  const on = parse({ INSTANCE_BACKUP_DIR: '/backup/instance/', INSTANCE_BACKUP_KEY_FILE: file('key', `${key.toString('base64')}\n`), INSTANCE_BACKUP_TIME: '01:05', INSTANCE_BACKUP_KEEP: '30' });
  assert.deepEqual([on.dir, on.errors, on.timeUtc, on.keep], ['/backup/instance', [], '01:05', 30]);
  assert.ok(on.key!.equals(key));
  assert.ok(parse({ INSTANCE_BACKUP_KEY: key.toString('hex') }).key!.equals(key), 'hex works too');
  assert.ok(parse({ INSTANCE_BACKUP_KEY: key.toString('base64url') }).key!.equals(key), 'base64url works too');

  const refused: [NodeJS.ProcessEnv, RegExp][] = [
    [{ INSTANCE_BACKUP_KEY: crypto.randomBytes(16).toString('base64') }, /at least 32 random bytes/],
    [{ INSTANCE_BACKUP_KEY: 'correct horse battery staple, a passphrase' }, /at least 32 random bytes/],
    [{ INSTANCE_BACKUP_KEY: others.ENCRYPTION_KEY }, /its own key, not the value of ENCRYPTION_KEY/],
    // The same bytes written another way are the same key.
    [{ INSTANCE_BACKUP_KEY: Buffer.from(others.ENCRYPTION_KEY, 'hex').toString('base64') }, /not the value of ENCRYPTION_KEY/],
    [{ INSTANCE_BACKUP_KEY: 'a', INSTANCE_BACKUP_KEY_FILE: file('both', 'b') }, /both set and differ/],
    [{ INSTANCE_BACKUP_DIR: 'backup' }, /absolute path/],
    [{ INSTANCE_BACKUP_TIME: '3:30' }, /HH:MM/],
    [{ INSTANCE_BACKUP_TIME: '24:00' }, /HH:MM/],
    [{ INSTANCE_BACKUP_KEEP: '0' }, /from 1 to/],
    [{ INSTANCE_BACKUP_KEEP: '7 days' }, /from 1 to/],
  ];
  for (const [env, message] of refused) {
    const parsed = parse(env);
    assert.match(parsed.errors.join('\n'), message, JSON.stringify(Object.keys(env)));
    assert.equal(parsed.key, null);
    const value = String(env.INSTANCE_BACKUP_KEY || '');
    if (value.length > 8) assert.equal(parsed.errors.join('\n').includes(value), false, 'no value in the message');
  }
  assert.equal(parse({ INSTANCE_BACKUP_KEEP: '0' }).keep, config.INSTANCE_BACKUP_DEFAULT_KEEP);

  // Another secret's text, written as a key in any encoding, is that secret.
  const texts = { JWT_SECRET: `synthetic-jwt-${crypto.randomBytes(24).toString('hex')}`, ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
    ENCRYPTION_KEY_PREVIOUS: `synthetic previous key ${crypto.randomBytes(16).toString('hex')}`, BACKUP_MASTER_KEY: crypto.randomBytes(40).toString('hex') };
  for (const [name, text] of Object.entries(texts)) {
    const bytes = Buffer.from(text, 'utf8');
    const decoded = config.decodeKeyText(text);
    const encodings = [text, ` ${text}\n`, bytes.toString('base64'), bytes.toString('base64url'), bytes.toString('hex'),
      ...(decoded && decoded.length >= 32 ? [decoded.toString('base64'), decoded.toString('hex'), decoded.toString('base64url')] : [])];
    for (const encoding of encodings) {
      const parsed = config.parseInstanceBackupConfig({ INSTANCE_BACKUP_KEY: encoding }, texts);
      assert.equal(parsed.key, null, `${name} as ${encoding.slice(0, 12)}... is refused`);
      // A text that is no key at all fails as too short; every key encoding names the secret it repeats.
      if (config.decodeKeyText(encoding)) assert.match(parsed.errors.join('\n'), new RegExp(`its own key, not the value of (.* or )?${name}\\b`), `${name} as ${encoding.slice(0, 12)}...`);
    }
  }
  assert.deepEqual(config.parseInstanceBackupConfig({ INSTANCE_BACKUP_KEY: crypto.randomBytes(32).toString('base64') }, texts).errors, []);

  // A secret's text can be read several ways (a hex text is valid base64 as well):
  // the instance key must match none of them, written in any encoding.
  const forms = (bytes: Buffer) => [bytes.toString('hex'), bytes.toString('base64'), bytes.toString('base64url')];
  for (const name of ['JWT_SECRET', 'ENCRYPTION_KEY', 'ENCRYPTION_KEY_PREVIOUS', 'BACKUP_MASTER_KEY']) {
    for (const secret of [crypto.randomBytes(32).toString('hex'), crypto.randomBytes(36).toString('base64'), crypto.randomBytes(36).toString('base64url'),
      `synthetic text secret ${crypto.randomBytes(12).toString('hex')}`]) {
      const others = { JWT_SECRET: '', ENCRYPTION_KEY: '', ENCRYPTION_KEY_PREVIOUS: '', BACKUP_MASTER_KEY: '', [name]: secret };
      for (const reading of config.keyReadings(secret).filter(bytes => bytes.length >= 32)) {
        for (const written of forms(reading)) {
          const parsed = config.parseInstanceBackupConfig({ INSTANCE_BACKUP_KEY: written }, others);
          assert.equal(parsed.key, null, `${name} ${secret.slice(0, 10)}... read ${reading.length} bytes, written ${written.slice(0, 10)}...`);
          assert.match(parsed.errors.join('\n'), new RegExp(`not the value of ${name}\\b`));
        }
      }
    }
  }
  // The reviews' cases, spelled out rather than taken from keyReadings: the
  // base64 reading of a 64-digit hex secret, and of a text mixing + and _
  // (which decodeKeyText accepts), written as hex, for each secret.
  for (const secret of [crypto.randomBytes(32).toString('hex'), '+_AA'.repeat(16)]) {
    for (const name of ['JWT_SECRET', 'ENCRYPTION_KEY', 'ENCRYPTION_KEY_PREVIOUS', 'BACKUP_MASTER_KEY']) {
      const others = { JWT_SECRET: '', ENCRYPTION_KEY: '', ENCRYPTION_KEY_PREVIOUS: '', BACKUP_MASTER_KEY: '', [name]: secret };
      const parsed = config.parseInstanceBackupConfig({ INSTANCE_BACKUP_KEY: Buffer.from(secret, 'base64').toString('hex') }, others);
      assert.equal(parsed.key, null, `${name} ${secret.slice(0, 8)}...: hex of its base64 reading`);
      assert.match(parsed.errors.join('\n'), new RegExp(`not the value of ${name}\\b`));
    }
  }
  // Whatever decodeKeyText accepts as a key, keyReadings reads the same way.
  for (const text of ['+_AA'.repeat(16), '-/Zz'.repeat(12), crypto.randomBytes(36).toString('base64url'), crypto.randomBytes(32).toString('hex').toUpperCase(), ' QUJD\n']) {
    const decoded = config.decodeKeyText(text)!;
    assert.ok(decoded && config.keyReadings(text).some(reading => reading.equals(decoded)), `${text.slice(0, 8)}... reads as it decodes`);
  }
  assert.throws(() => config.assertConfiguration(['INSTANCE_BACKUP_DIR must be its own volume']), /Configuration refused:\n- INSTANCE_BACKUP_DIR/);
});

test('the instance backup destination is refused inside the stored files, and the schedule catches up a missed day', () => {
  const backup = require('../dist/src/services/instance-backup') as typeof import('../src/services/instance-backup');
  const settings = (dir: string) => ({ dir, dirSource: 'environment' as const, key: crypto.randomBytes(32), timeUtc: '03:30', keep: 14, errors: [] });
  // The default folder is the one place inside /app/uploads.
  assert.deepEqual(backup.instanceBackupSetupErrors(settings('/app/uploads/instance-backups')), []);
  assert.match(backup.instanceBackupSetupErrors(settings('/app/uploads/elsewhere')).join(), /outside \/app\/uploads/);
  assert.match(backup.instanceBackupSetupErrors(settings('/app')).join(), /outside \/app\/uploads/);
  assert.deepEqual(backup.instanceBackupSetupErrors(settings('/backup/instance')), []);

  const at = (iso: string) => new Date(iso);
  assert.equal(backup.latestSlot(at('2026-11-01T03:29:59Z'), '03:30').toISOString(), '2026-10-31T03:30:00.000Z');
  assert.equal(backup.latestSlot(at('2026-11-01T03:30:00Z'), '03:30').toISOString(), '2026-11-01T03:30:00.000Z');
  assert.equal(backup.nextRun(at('2026-11-01T10:00:00Z'), '03:30').toISOString(), '2026-11-02T03:30:00.000Z');
  assert.equal(backup.nextRun(at('2026-11-01T01:00:00Z'), '03:30').toISOString(), '2026-11-01T03:30:00.000Z');

  // Only the app's own work in progress is left out, by the names its writers give it.
  const id = () => crypto.randomUUID();
  const left = (root: string, relative: string, directory = false) => backup.leftOut(root, relative.split('/'), directory);
  for (const [root, relative, directory] of [
    ['backups', 'imports', true], ['backups', 'restores', true], ['recordings', '.tmp', true],
    ['backups', `user/${id()}.zip.partial`], ['recordings', `user/memo.mp3.${id()}.tmp.mp3`],
    ['recordings', `user/restores/job/memo.mp3.${id()}.tmp.mp3`], ['mail-raw', `user/${id()}-${id()}.eml.part`],
    ['contact-photos', `user/.${'a'.repeat(64)}.jpg.${id()}.tmp`],
  ] as [string, string, boolean?][]) assert.ok(left(root, relative, directory), `${root}/${relative} is work in progress`);
  for (const [root, relative, directory] of [
    // A person's names are data, whatever they end in.
    ['attachments', `user/${id()}-${id()}-report.tmp`], ['attachments', `user/${id()}-${id()}-draft.partial`],
    ['attachments', `user/${id()}-${id()}-notes.tmp.txt`], ['attachments', `user/${id()}.eml.part`],
    ['backups', 'user/report.zip.partial'], ['backups', `user/${id()}.unihub-backup`], ['recordings', 'user/memo.webm'],
    ['recordings', 'user/memo.tmp.mp3'], ['contact-photos', `user/${'a'.repeat(64)}.jpg`],
    ['mail-raw', `user/restores/job/${id()}-${id()}.eml.part`],
    // A finished account restore's files, and same-named directories deeper down.
    ['attachments', 'user/restores', true], ['mail-raw', 'user/restores', true], ['recordings', 'user/.tmp', true],
    ['backups', 'user/restores', true], ['attachments', 'imports', true],
  ] as [string, string, boolean?][]) assert.equal(left(root, relative, directory), false, `${root}/${relative} is stored data`);
});

test('allowed origins are read as the browser sends them', () => {
  assert.deepEqual(
    config.readAllowedOrigins(' https://Hub.Example.com/ , https://hub.example.com:443/unihub,https://10.0.0.5:8443,http://nas.local:80, https://[FD00::1]:8443/ ,not a url,,'),
    ['https://hub.example.com', 'https://hub.example.com', 'https://10.0.0.5:8443', 'http://nas.local', 'https://[fd00::1]:8443', 'not a url'],
  );
  assert.deepEqual(config.readAllowedOrigins(undefined), []);
});
