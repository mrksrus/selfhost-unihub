import type { FixtureValue } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = (require('node:crypto') as typeof import('node:crypto'));

function quoteIdentifier(value: FixtureValue) {
  assert.match(value, /^[A-Za-z0-9_]+$/);
  return '`' + value + '`';
}

test('production schema startup is repeatable, preserves encrypted VAPID keys and cascades revoked devices', {
  skip: !process.env.MYSQL_TEST_HOST || process.env.MYSQL_TEST_SCHEMA_SMOKE !== '1',
  timeout: 120000,
}, async (t) => {
  assert.match(process.env.MYSQL_TEST_DATABASE || '', /_test$/, 'Use a dedicated database ending in _test');
  delete process.env.DATABASE_URL;
  for (const name of ['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD']) {
    if (process.env['MYSQL_TEST_' + name]) process.env['MYSQL_' + name] = process.env['MYSQL_TEST_' + name];
  }
  process.env.JWT_SECRET = 'ci-test-jwt-secret-for-schema-smoke';
  process.env.ENCRYPTION_KEY = 'ci-test-encryption-key-for-schema-smoke';
  process.env.BOOTSTRAP_ADMIN_EMAIL = 'ci-admin@example.test';
  process.env.BOOTSTRAP_ADMIN_PASSWORD = 'ci-bootstrap-password-2026';
  const { initDatabase } = require('../dist/src/services/database') as typeof import('../src/services/database');
  const { db, getDb, setDb } = require('../dist/src/state') as typeof import('../src/state');
  const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
  const cleanupConnection = await mysql.createConnection({
    host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    database: process.env.MYSQL_TEST_DATABASE, user: process.env.MYSQL_TEST_USER,
    password: process.env.MYSQL_TEST_PASSWORD, timezone: '+00:00',
  });
  let ownsDatabase = false;
  t.after(async () => {
    try {
      if (getDb()) { await getDb()!.end(); setDb(null); }
      if (ownsDatabase) {
        await cleanupConnection.execute('SET FOREIGN_KEY_CHECKS = 0');
        try {
          const [tables] = await cleanupConnection.query<RowDataPacket[]>('SHOW TABLES');
          for (const row of tables) await cleanupConnection.execute('DROP TABLE ' + quoteIdentifier(Object.values(row)[0]));
        } finally { await cleanupConnection.execute('SET FOREIGN_KEY_CHECKS = 1'); }
        const [remaining] = await cleanupConnection.query<RowDataPacket[]>('SHOW TABLES');
        assert.equal(remaining.length, 0, 'Fresh-install fixture must leave an empty database');
      }
    } finally { await cleanupConnection.end(); }
  });
  const [existingTables] = await cleanupConnection.query<RowDataPacket[]>('SHOW TABLES');
  assert.equal(existingTables.length, 0, 'Fresh-install fixture requires an empty dedicated test database');
  ownsDatabase = true;
  // A first start refuses a bootstrap address the sign-in page would refuse,
  // before writing anything; once there are users, the variable is not used.
  const startWith = (email: string, env: NodeJS.ProcessEnv = {}) => require('node:child_process').spawnSync(process.execPath, ['-e',
    `require(${JSON.stringify(require.resolve('../dist/src/services/database'))}).initDatabase().then(() => process.exit(0), error => { console.error(error.message); process.exit(1); })`],
  { env: { ...process.env, BOOTSTRAP_ADMIN_EMAIL: email, ...env }, encoding: 'utf8' });
  const refused = startWith('admin');
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /BOOTSTRAP_ADMIN_EMAIL "admin" is not an email address/);
  // Short keys: a typed password is refused on a new installation.
  const shortJwt = startWith(process.env.BOOTSTRAP_ADMIN_EMAIL!, { JWT_SECRET: 'Acme-2026-not-placeholder' });
  assert.equal(shortJwt.status, 1, shortJwt.stderr);
  assert.match(shortJwt.stderr, /JWT_SECRET is shorter than 32 characters/);
  const shortKeys = startWith(process.env.BOOTSTRAP_ADMIN_EMAIL!, { ENCRYPTION_KEY: 'Acme-2026-not-placeholder', BACKUP_MASTER_KEY: 'Acme-backup-2026' });
  assert.equal(shortKeys.status, 1, shortKeys.stderr);
  assert.match(shortKeys.stderr, /ENCRYPTION_KEY and BACKUP_MASTER_KEY are shorter than 32 characters. Nothing was set up/);
  assert.equal((await cleanupConnection.query<RowDataPacket[]>('SHOW TABLES'))[0].length, 0, 'A refused first start writes nothing');
  // A first setup that crashed after creating the tables, before recording its
  // history, is finished by the next start without duplicating anything.
  const { BASELINE } = require('../dist/src/services/database-baseline') as typeof import('../src/services/database-baseline');
  await BASELINE.up(cleanupConnection as FixtureValue);
  await BASELINE.up(cleanupConnection as FixtureValue);
  await initDatabase();
  const [[setup]] = await db.query<RowDataPacket[]>(`SELECT (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM calendar_accounts WHERE provider = 'local') AS local_accounts,
      (SELECT COUNT(*) FROM calendar_calendars) AS calendars`);
  assert.deepEqual([setup.users, setup.local_accounts, setup.calendars].map(Number), [1, 1, 1]);
  const kept = startWith('admin');
  assert.equal(kept.status, 0, kept.stderr);
  // An existing installation keeps starting with a short data key, which stored passwords and backups depend on, and is warned.
  const warned = startWith('admin', { ENCRYPTION_KEY: 'Acme-2026-not-placeholder' });
  assert.equal(warned.status, 0, warned.stderr);
  assert.match(warned.stderr, /ENCRYPTION_KEY is shorter than 32 characters and could be guessed/);
  const longKeys = startWith('admin', { JWT_SECRET: 'x'.repeat(32), BACKUP_MASTER_KEY: 'y'.repeat(32) });
  assert.equal(longKeys.status, 0, longKeys.stderr);
  assert.doesNotMatch(longKeys.stderr, /shorter than/);
  const [settings] = await db.query<RowDataPacket[]>('SELECT setting_key, setting_value FROM system_settings ORDER BY setting_key');
  assert.deepEqual(settings.map((row) => [row.setting_key, row.setting_value]), [['first_run', 'open'], ['policy_defaults', 'personal-backups-off'], ['signup_mode', 'disabled'], ['signup_secure_default_applied', 'true']],
    'a new installation starts with the current defaults, its first run open and no rules notice');
  // One from before personal backups were off by default shows everyone the rules notice, once.
  await db.execute("DELETE FROM system_settings WHERE setting_key = 'policy_defaults'");
  for (let start = 0; start < 2; start++) { await getDb()!.end(); await initDatabase(); }
  const [[moved]] = await db.query<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'policy_revision'");
  assert.equal(moved?.setting_value, '1', 'the rules revision moved once');
  await db.execute("DELETE FROM system_settings WHERE setting_key = 'policy_revision'");
  const [progress] = await db.query<RowDataPacket[]>('SELECT source_table, last_id, processed FROM mail_engine_migration_progress ORDER BY source_table');
  assert.deepEqual(progress.map((row) => [row.source_table, row.last_id, Number(row.processed)]), [['emails', '', 0], ['mail_writebacks', '', 0]]);
  let notifications = require('../dist/src/services/notifications') as typeof import('../src/services/notifications');
  await (require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory')).verifyDatabaseInventory(db);
  await db.execute('ALTER TABLE emails ADD COLUMN recovery_inventory_probe TEXT NULL');
  try {
    await assert.rejects((require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory')).verifyDatabaseInventory(db), /Unclassified field emails.recovery_inventory_probe/);
  } finally {
    await db.execute('ALTER TABLE emails DROP COLUMN recovery_inventory_probe');
  }
  const [upgradeHistory] = await db.execute<RowDataPacket[]>('SELECT id, name, completed_at FROM schema_migrations ORDER BY id');
  assert.deepEqual(upgradeHistory.map((row) => [row.id, row.name]), [
    [1, 'verified-0.10.5-baseline'], [2, 'sent-draft-read-repair'],
    [3, 'mail-server-follow-mode'], [4, 'notes-with-revisions-and-attachments'],
    [5, 'explicit-mail-writebacks'], [6, 'mail-engine-additive-storage'],
    [7, 'mail-engine-resumable-backfill'], [8, 'mail-engine-manual-refresh-intent'],
    [9, 'calendar-color-default'], [10, 'mail-sync-policy'], [11, 'remove-notes-module'], [12, 'calendar-sync'],
    [13, 'calendar-mail-link-marker'], [14, 'calendar-linked-login'], [15, 'notification-tables-and-mail-indexes'], [16, 'event-source-email'], [17, 'android-notification-devices'],
    [18, 'session-token-hashes'],
    [19, 'audit-log'], [20, 'settings-and-mail-essentials'], [21, 'file-tickets'],
    [22, 'contacts-vcard-model'], [23, 'contacts-drop-legacy-columns'], [24, 'task-order-and-moves'], [25, 'backup-store-and-safety'],
    [26, 'devices-and-app-lock'], [27, 'organisation'], [28, 'organisation-owner'], [29, 'shared-contacts'], [30, 'shared-calendars'], [31, 'chat'], [32, 'chat-groups'], [33, 'chat-device-approval'], [34, 'chat-calls'], [35, 'chat-call-members'], [36, 'team-tasks'], [37, 'smime'], [38, 'totp-last-step'], [39, 'chat-post-quantum'], [40, 'security-logs'],
  ]);
  const [policyColumns] = await db.execute<RowDataPacket[]>(`SELECT COLUMN_NAME AS name, COLUMN_DEFAULT AS dflt, IS_NULLABLE AS nullable
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_accounts'
      AND COLUMN_NAME IN ('sync_window_days','trash_window_days','sync_policy_confirmed_at') ORDER BY COLUMN_NAME`);
  // MariaDB reports a missing default on a nullable column as the text NULL.
  assert.deepEqual(policyColumns.map((row) => [row.name, row.dflt == null || row.dflt === 'NULL' ? null : String(row.dflt), row.nullable]), [
    ['sync_policy_confirmed_at', null, 'YES'], ['sync_window_days', null, 'YES'], ['trash_window_days', '30', 'YES'],
  ], 'Upgraded accounts keep every window open and the destructive Sync policy unconfirmed');
  const [[owner]] = await db.execute<RowDataPacket[]>('SELECT id FROM users LIMIT 1');
  const sentId = crypto.randomUUID();
  const sentAccountId = crypto.randomUUID();
  await db.execute<ResultSetHeader>("INSERT INTO mail_accounts (id, user_id, email_address, provider, is_active) VALUES (?, ?, 'sent-repair@example.test', 'imap', FALSE)", [sentAccountId, owner.id]);
  // A completed historical repair must not rewrite later user state on restart.
  await db.execute<ResultSetHeader>('INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, folder, is_read) VALUES (?, ?, ?, ?, ?, ?, FALSE)', [sentId, owner.id, sentAccountId, 'sent-repair@example.test', '[]', 'sent']);
  const before = await notifications.getVapidKeys();
  const [[stored]] = await db.execute<RowDataPacket[]>('SELECT encrypted_private_key FROM notification_config WHERE id = 1');
  assert.notEqual(stored.encrypted_private_key, before.privateKey);
  assert.ok(stored.encrypted_private_key.length > before.privateKey.length);
  const [columns] = await db.execute<RowDataPacket[]>("SHOW COLUMNS FROM emails WHERE Field = 'import_complete'");
  assert.equal(columns.length, 1);
  assert.equal(String(columns[0].Default), '0');

  // Close the pool and discard the transport's key cache to exercise database-backed recovery.
  await getDb()!.end();
  await initDatabase();
  for (const name of ['notifications', 'notification-transports']) delete require.cache[require.resolve(`../dist/src/services/${name}`)];
  notifications = require('../dist/src/services/notifications') as typeof import('../src/services/notifications');
  assert.deepEqual(await notifications.getVapidKeys(), before);
  await (require('../dist/src/services/data-inventory') as typeof import('../src/services/data-inventory')).verifyDatabaseInventory(db);
  const [restartedHistory] = await db.execute<RowDataPacket[]>('SELECT id, name, completed_at FROM schema_migrations ORDER BY id');
  assert.deepEqual(restartedHistory, upgradeHistory, 'Completed migrations are unchanged after restart');
  const [[sent]] = await db.execute<RowDataPacket[]>('SELECT is_read FROM emails WHERE id = ?', [sentId]);
  assert.equal(sent.is_read, 0, 'Completed sent/draft repair must not run again');
  await db.execute<ResultSetHeader>('DELETE FROM mail_accounts WHERE id = ?', [sentAccountId]);
  await notifications.processNotificationJobs();

  const [[user]] = await db.execute<RowDataPacket[]>('SELECT id FROM users WHERE email = ?', ['ci-admin@example.test']);
  const sessionId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/schema-smoke-' + subscriptionId;
  await db.execute<ResultSetHeader>('INSERT INTO sessions (id, user_id, token, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))', [sessionId, user.id, crypto.randomUUID()]);
  await db.execute<ResultSetHeader>('INSERT INTO push_subscriptions (id, user_id, session_id, endpoint, endpoint_hash, p256dh, auth) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [subscriptionId, user.id, sessionId, endpoint, crypto.createHash('sha256').update(endpoint).digest('hex'), 'test-key', 'test-auth']);
  const queued = await notifications.enqueueTestNotification(user.id, endpoint);
  assert.equal(queued.queued, true);
  const [[beforeDelete]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM notification_deliveries WHERE subscription_id = ?', [subscriptionId]);
  assert.equal(beforeDelete.total, 1);
  await db.execute<ResultSetHeader>('DELETE FROM sessions WHERE id = ?', [sessionId]);
  const [[devices]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM push_subscriptions WHERE id = ?', [subscriptionId]);
  const [[deliveries]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM notification_deliveries WHERE subscription_id = ?', [subscriptionId]);
  assert.equal(devices.total, 0);
  assert.equal(deliveries.total, 0);
  await db.execute<ResultSetHeader>('DELETE FROM notification_events WHERE user_id = ? AND kind = ?', [user.id, 'test']);

  // A session signed in before upgrade step 18 stored its token as it was.
  const { findSession, sessionKey } = require('../dist/src/services/sessions') as typeof import('../src/services/sessions');
  const legacyToken = 'header.legacy-session-payload.signature';
  const hashedToken = 'header.hashed-session-payload.signature';
  await db.execute<ResultSetHeader>('INSERT INTO sessions (user_id, token, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR)), (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))',
    [user.id, legacyToken, user.id, sessionKey(hashedToken)]);

  // Replay the steps after the 0.16.0 baseline, as after a crash before they
  // were recorded: each must detect its completed work.
  await db.execute<ResultSetHeader>('DELETE FROM schema_migrations WHERE id >= 12');
  await getDb()!.end();
  await initDatabase();
  const [history] = await db.execute<RowDataPacket[]>('SELECT id FROM schema_migrations ORDER BY id');
  assert.deepEqual(history.map((row) => row.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
  // Both stay signed in; the table holds only hashes, and a hash is not hashed twice.
  assert.equal((await findSession(legacyToken))?.user_id, user.id);
  assert.equal((await findSession(hashedToken))?.user_id, user.id);
  const [storedTokens] = await db.execute<RowDataPacket[]>('SELECT token FROM sessions WHERE user_id = ? ORDER BY token', [user.id]);
  assert.deepEqual(storedTokens.map(row => row.token), [sessionKey(legacyToken), sessionKey(hashedToken)].sort());
  await db.execute<ResultSetHeader>('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  const [[calendarSync]] = await db.execute<RowDataPacket[]>('SELECT name FROM schema_migrations WHERE id = 12');
  assert.equal(calendarSync.name, 'calendar-sync');

  // A database with data whose history is gone is never set up again.
  const [recorded] = await db.execute<RowDataPacket[]>('SELECT id, name FROM schema_migrations ORDER BY id');
  await db.execute<ResultSetHeader>('DELETE FROM schema_migrations');
  await getDb()!.end();
  await assert.rejects(initDatabase(), /no upgrade history/);
  for (const row of recorded) await db.execute<ResultSetHeader>('INSERT INTO schema_migrations (id, name) VALUES (?, ?)', [row.id, row.name]);
  await getDb()!.end();
  await initDatabase();

  await t.test('backup suspension releases stale restore locks without deleting archives', async () => {
    const [[{ id: userId }]] = await db.execute<RowDataPacket[]>('SELECT id FROM users LIMIT 1');
    const pendingId = crypto.randomUUID();
    const readyId = crypto.randomUUID();
    await db.execute<ResultSetHeader>(`INSERT INTO data_export_jobs (id, user_id, status, file_path) VALUES (?, ?, 'ready', '/retained/archive.zip')`, [readyId, userId]);
    await db.execute<ResultSetHeader>(`INSERT INTO backup_restore_jobs (id, user_id, status, archive_path, requested_sections) VALUES (?, ?, 'running', '/retained/import.zip', '["mail"]')`, [pendingId, userId]);
    const { suspendPendingBackupJobs } = require('../dist/src/services/backup-availability') as typeof import('../src/services/backup-availability');
    await suspendPendingBackupJobs(db);
    await suspendPendingBackupJobs(db);
    const [[pending]] = await db.execute<RowDataPacket[]>('SELECT status, archive_path FROM backup_restore_jobs WHERE id = ?', [pendingId]);
    assert.deepEqual(pending, { status: 'failed', archive_path: '/retained/import.zip' });
    const [[ready]] = await db.execute<RowDataPacket[]>('SELECT status, file_path FROM data_export_jobs WHERE id = ?', [readyId]);
    assert.deepEqual(ready, { status: 'ready', file_path: '/retained/archive.zip' });
    assert.equal((await (require('../dist/src/services/restore-locks') as typeof import('../src/services/restore-locks')).getActiveRestoreSections(userId)).size, 0);
  });
});
