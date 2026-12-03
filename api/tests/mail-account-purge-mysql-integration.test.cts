import type { FixtureValue } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');

// This file runs in its own test process against an empty disposable _test DB.
// ensureSchema needs synthetic first-run bootstrap inputs before config is loaded.
process.env.BOOTSTRAP_ADMIN_EMAIL = 'purge-fixture-admin@example.test';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'synthetic-purge-fixture-admin-2026';
process.env.ENCRYPTION_KEY ||= 'mail-account-purge-mysql-test-key';

const crypto = (require('node:crypto') as typeof import('node:crypto'));
const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
const { getDb, setDb } = require('../dist/src/state') as typeof import('../src/state');

test('disconnect and delete removes the mail account, its mail and its linked calendar, and nothing of another user',
  { skip: !process.env.MYSQL_TEST_HOST }, async (t) => {
    const options = { host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
      user: process.env.MYSQL_TEST_USER || 'unihub_test', password: process.env.MYSQL_TEST_PASSWORD || 'test-db-password',
      database: process.env.MYSQL_TEST_DATABASE || 'unihub_test', timezone: '+00:00' };
    const connection = await mysql.createConnection(options);
    const pool = mysql.createPool({ ...options, connectionLimit: 4 });
    const previous = getDb();
    let ownsDatabase = false;
    t.after(async () => {
      setDb(previous);
      try {
        if (ownsDatabase) {
          await connection.execute('SET FOREIGN_KEY_CHECKS = 0');
          try {
            const [tables] = await connection.query<RowDataPacket[]>('SHOW TABLES');
            for (const row of tables) {
              const table = Object.values(row)[0];
              assert.match((table as string), /^[a-z_]+$/);
              await connection.execute(`DROP TABLE \`${table}\``);
            }
          } finally { await connection.execute('SET FOREIGN_KEY_CHECKS = 1'); }
        }
      } finally { await pool.end(); await connection.end(); }
    });
    assert.match(process.env.MYSQL_TEST_DATABASE || '', /_test$/, 'Use an empty disposable test database');
    const [existing] = await connection.query<RowDataPacket[]>('SHOW TABLES');
    assert.equal(existing.length, 0, 'Refusing to change a nonempty database');
    ownsDatabase = true;
    setDb(pool);
    await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();

    const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
    const lifecycle = require('../dist/src/services/mail-account-lifecycle') as typeof import('../src/services/mail-account-lifecycle');
    const { setUserModules } = require('../dist/src/services/module-settings') as typeof import('../src/services/module-settings');
    const calendarSync = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');

    // Each user has a connected mail account with two messages and a linked
    // calendar account holding one calendar with two events.
    const seed = async (name: FixtureValue, provider = 'caldav') => {
      const user = crypto.randomUUID(), mail = crypto.randomUUID(), calendarAccount = crypto.randomUUID(), calendar = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [user, `${name}@example.test`, 'synthetic-hash']);
      await connection.execute<ResultSetHeader>(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, encrypted_password, is_active)
        VALUES (?, ?, ?, 'custom', ?, 'imap.example.test', ?, TRUE)`, [mail, user, `${name}@example.test`, `${name}@example.test`, encrypt('synthetic-password')]);
      for (const subject of ['First', 'Second']) {
        await connection.execute<ResultSetHeader>(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, subject)
          VALUES (?, ?, ?, 'sender@example.test', '[]', ?)`, [crypto.randomUUID(), user, mail, subject]);
      }
      await connection.execute<ResultSetHeader>(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, base_url, mail_account_id, is_active)
        VALUES (?, ?, ?, ?, ?, ?, TRUE)`, [calendarAccount, user, provider, `${name}@example.test`, provider === 'ews' ? 'https://mail.example.test/EWS/Exchange.asmx' : null, mail]);
      await connection.execute<ResultSetHeader>('INSERT INTO calendar_calendars (id, user_id, account_id, name) VALUES (?, ?, ?, ?)', [calendar, user, calendarAccount, 'Work']);
      for (const title of ['Meeting', 'Review']) {
        await connection.execute<ResultSetHeader>(`INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time)
          VALUES (?, ?, ?, ?, '2026-10-05 09:00:00', '2026-10-05 10:00:00')`, [crypto.randomUUID(), user, calendar, title]);
      }
      return { user, mail, calendarAccount };
    };
    const owner = await seed('owner');
    const other = await seed('other');
    const paused = await seed('paused');
    const count = async (sql: string, params: FixtureValue) => Number((await connection.execute<RowDataPacket[]>(sql, params))[0][0].n);
    // The activity log (audit_log): who removed which account, committed with the change.
    const activity = async (user: string) => (await connection.execute<RowDataPacket[]>(
      'SELECT action, actor_id, target_user_id, details FROM audit_log WHERE target_user_id = ? ORDER BY created_at, action', [user]))[0]
      .map(row => ({ action: row.action, actor: row.actor_id, details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details }));

    const preview = await lifecycle.purgePreview(owner.user, owner.mail, undefined, { disconnecting: true });
    assert.deepEqual({ emails: preview.email_count, calendars: preview.calendar_accounts, events: preview.calendar_events, blocked: preview.blocked },
      { emails: 2, calendars: 1, events: 2, blocked: false });
    assert.equal((await lifecycle.purgePreview(owner.user, owner.mail)).blocked, true, 'a plain purge still needs a disconnected account');
    await assert.rejects(lifecycle.disconnectAndPurgeAccount(other.user, owner.mail, 'owner@example.test'), error => (error as FixtureValue).status === 404);

    // With Calendar off, its data is not changed through the mail route: the
    // delete is refused before anything happens, including the disconnect.
    await setUserModules(owner.user, { modules: { calendar: { enabled: false } } });
    assert.match((await lifecycle.purgePreview(owner.user, owner.mail, undefined, { disconnecting: true })).reason!, /Calendar is turned off/);
    await assert.rejects(lifecycle.disconnectAndPurgeAccount(owner.user, owner.mail, 'owner@example.test'), /Calendar is turned off/);
    assert.equal(await count('SELECT COUNT(*) AS n FROM mail_accounts WHERE user_id = ? AND is_active = TRUE', [owner.user]), 1);
    assert.deepEqual(await activity(owner.user), [], 'a refused removal leaves no entry');
    await setUserModules(owner.user, { modules: { calendar: { enabled: true } } });

    // A failing calendar delete rolls the whole purge back.
    await connection.execute(`CREATE TRIGGER purge_test_block BEFORE DELETE ON calendar_events FOR EACH ROW
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic calendar delete failure'`);
    await assert.rejects(lifecycle.disconnectAndPurgeAccount(owner.user, owner.mail, 'owner@example.test'), /synthetic calendar delete failure/);
    await connection.execute('DROP TRIGGER purge_test_block');
    assert.equal(await count('SELECT COUNT(*) AS n FROM mail_accounts WHERE user_id = ? AND disconnected_at IS NOT NULL', [owner.user]), 1,
      'The disconnect happened, the purge did not');
    assert.equal(await count('SELECT COUNT(*) AS n FROM emails WHERE user_id = ?', [owner.user]), 2);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [owner.user]), 2);
    const disconnected = { action: 'mail.account_disconnected', actor: owner.user, details: { mail_account: owner.mail } };
    assert.deepEqual(await activity(owner.user), [disconnected], 'the disconnect is recorded, the rolled-back purge is not');
    await lifecycle.disconnectAccount(owner.user, owner.mail);
    assert.deepEqual(await activity(owner.user), [disconnected], 'disconnecting again changes nothing and records nothing');

    // Retry of the now disconnected account: a plain purge removes everything.
    const result = await lifecycle.purgeAccount(owner.user, owner.mail, 'owner@example.test');
    assert.equal(result.purged, true);
    const purged = { action: 'mail.account_purged', actor: owner.user, details: { mail_account: owner.mail, messages: 2, calendar_events: 2 } };
    assert.deepEqual(await activity(owner.user), [disconnected, purged]);
    assert.ok(!JSON.stringify(await activity(owner.user)).includes('owner@example.test'), 'ids and counts, no address');
    assert.deepEqual(await activity(other.user), []);

    assert.equal(await count('SELECT COUNT(*) AS n FROM mail_accounts WHERE user_id = ?', [owner.user]), 0);
    assert.equal(await count('SELECT COUNT(*) AS n FROM emails WHERE user_id = ?', [owner.user]), 0);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_accounts WHERE user_id = ?', [owner.user]), 0);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [owner.user]), 0);

    assert.equal(await count('SELECT COUNT(*) AS n FROM mail_accounts WHERE user_id = ? AND is_active = TRUE', [other.user]), 1);

    // A restored calendar is not linked yet (backups keep only the mark): it is
    // counted, gated and deleted like a linked one. A calendar account added on
    // its own for the same address stays.
    const restored = await seed('restored');
    await connection.execute<ResultSetHeader>(`UPDATE calendar_accounts SET mail_account_id = NULL, provider_config = '{"mailLinked":true}' WHERE id = ?`, [restored.calendarAccount]);
    const standalone = crypto.randomUUID();
    await connection.execute<ResultSetHeader>(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, provider_config, is_active)
      VALUES (?, ?, 'caldav', 'restored@example.test', '{"server":{"url":"https://dav.example.test"}}', TRUE)`, [standalone, restored.user]);
    await setUserModules(restored.user, { modules: { calendar: { enabled: false } } });
    assert.match((await lifecycle.purgePreview(restored.user, restored.mail, undefined, { disconnecting: true })).reason!, /Calendar is turned off/);
    await setUserModules(restored.user, { modules: { calendar: { enabled: true } } });
    const restoredPreview = await lifecycle.purgePreview(restored.user, restored.mail, undefined, { disconnecting: true });
    assert.deepEqual([restoredPreview.calendar_accounts, restoredPreview.calendar_events, restoredPreview.blocked], [1, 2, false]);
    await lifecycle.disconnectAndPurgeAccount(restored.user, restored.mail, 'restored@example.test');
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_accounts WHERE id = ?', [restored.calendarAccount]), 0);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [restored.user]), 0);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_accounts WHERE id = ?', [standalone]), 1);

    // A linked calendar has no password of its own. Disconnecting mail leaves
    // the calendar row as it is; its sync then waits (noted as paused) until
    // the mail account is connected again, and a pause of its user is its own.
    const calendarRow = async (id: FixtureValue) => (await connection.execute<RowDataPacket[]>(
      'SELECT is_active, encrypted_password, sync_status, sync_error, mail_account_id FROM calendar_accounts WHERE id = ?', [id]))[0][0];
    await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET encrypted_password = NULL WHERE id IN (?, ?)', [paused.calendarAccount, other.calendarAccount]);
    await setUserModules(paused.user, { modules: { calendar: { enabled: false } } });
    await lifecycle.disconnectAccount(paused.user, paused.mail);
    await setUserModules(paused.user, { modules: { calendar: { enabled: true } } });
    const [[pausedRow]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [paused.calendarAccount]);
    assert.equal(Number(pausedRow.is_active), 1, 'Disconnecting mail does not switch the calendar off');
    await assert.rejects(calendarSync.resolveLogin(pausedRow as FixtureValue), { code: 'MAIL_ACCOUNT_DISCONNECTED' });
    assert.deepEqual(await calendarSync.syncCalendarAccount(paused.calendarAccount, { userId: paused.user }), { skipped: true, reason: 'mail-disconnected' });
    const waiting = await calendarRow(paused.calendarAccount);
    assert.deepEqual([Number(waiting.is_active), waiting.encrypted_password, waiting.sync_status, waiting.sync_error],
      [1, null, 'paused', calendarSync.MAIL_DISCONNECTED_MESSAGE]);
    const listed = async (userId: string) => {
      const routes = require('../dist/src/routes/calendar') as typeof import('../src/routes/calendar');
      const { accounts } = await routes['GET /api/calendar/accounts']({ url: '/api/calendar/accounts' } as FixtureValue, userId);
      return accounts!.filter((account) => account.provider === 'caldav').map((account) => [account.sync_status, account.sync_error]);
    };
    assert.deepEqual(await listed(paused.user), [['paused', calendarSync.MAIL_DISCONNECTED_MESSAGE]]);

    // An Exchange calendar waits the same way, and goes with its mail account.
    const exchange = await seed('exchange', 'ews');
    await lifecycle.disconnectAccount(exchange.user, exchange.mail);
    assert.deepEqual(await calendarSync.syncCalendarAccount(exchange.calendarAccount, { userId: exchange.user }), { skipped: true, reason: 'mail-disconnected' });
    assert.equal((await calendarRow(exchange.calendarAccount)).sync_status, 'paused');
    await lifecycle.purgeAccount(exchange.user, exchange.mail, 'exchange@example.test');
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_accounts WHERE user_id = ?', [exchange.user]), 0);

    // Reconnected (a new password): the calendar uses it right away, with no
    // copy written, and is listed as waiting for its next sync.
    await connection.execute<ResultSetHeader>('UPDATE mail_accounts SET is_active = TRUE, disconnected_at = NULL, encrypted_password = ? WHERE id = ?',
      [encrypt('new-synthetic-password'), paused.mail]);
    const login = await calendarSync.resolveLogin(pausedRow as FixtureValue);
    const [[mailLogin]] = await connection.execute<RowDataPacket[]>('SELECT encrypted_password FROM mail_accounts WHERE id = ?', [paused.mail]);
    assert.deepEqual(login, { username: 'paused@example.test', encryptedPassword: mailLogin.encrypted_password });
    assert.equal((await calendarRow(paused.calendarAccount)).encrypted_password, null);
    assert.deepEqual(await listed(paused.user), [['pending', null]]);

    // A pause of the user: a sync while the mail account is disconnected
    // does not overwrite it.
    await connection.execute<ResultSetHeader>("UPDATE calendar_accounts SET is_active = FALSE, sync_status = 'paused', sync_error = NULL WHERE id = ?", [other.calendarAccount]);
    await lifecycle.disconnectAccount(other.user, other.mail);
    assert.deepEqual(await calendarSync.syncCalendarAccount(other.calendarAccount, { userId: other.user }), { skipped: true, reason: 'inactive' });
    const userPause = await calendarRow(other.calendarAccount);
    assert.deepEqual([Number(userPause.is_active), userPause.sync_error], [0, null]);

    // A restored mail calendar (link not restored, no password of its own)
    // finds its mail account the first time it needs a login.
    await connection.execute<ResultSetHeader>(`UPDATE calendar_accounts SET mail_account_id = NULL, provider_config = '{"mailLinked":true}' WHERE id = ?`, [paused.calendarAccount]);
    const [[unlinked]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [paused.calendarAccount]);
    assert.deepEqual(await calendarSync.resolveLogin(unlinked as FixtureValue), login);
    assert.equal((await calendarRow(paused.calendarAccount)).mail_account_id, paused.mail);

    // That relink raced with connecting the calendar of a newly added mail
    // account: the one just connected stays its calendar, and the restored
    // one waits without using the mail login. Connected through the real
    // connect (its discovery answered here), which unlinks the others in the
    // transaction that writes it.
    // A restored subscription linked meanwhile too: unlinked, but not stopped.
    const subscription = crypto.randomUUID();
    await connection.execute<ResultSetHeader>(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, provider_config, is_active, mail_account_id)
      VALUES (?, ?, 'ics', 'paused@example.test', '{"mailLinked":true}', TRUE, ?)`, [subscription, paused.user, paused.mail]);
    const caldavService = require('../dist/src/services/caldav') as FixtureValue;
    const stopped: FixtureValue[] = [], stopWork = calendarSync.stopCalendarAccountWork;
    const find = caldavService.findCalDavServer, reconcile = calendarSync.reconcileCalendarList, inBackground = calendarSync.syncCalendarAccountInBackground;
    const url = 'https://connected-now.example.test/dav/';
    caldavService.findCalDavServer = async () => ({ server: { url, source: 'manual', label: 'Synthetic' }, discovery: { baseUrl: url, principalHref: '/principal/', calendars: [] }, credentialScope: { origin: 'https://connected-now.example.test' } });
    (calendarSync as FixtureValue).reconcileCalendarList = async () => [];
    (calendarSync as FixtureValue).syncCalendarAccountInBackground = () => undefined;
    calendarSync.stopCalendarAccountWork = (id, reason) => stopped.push([id, reason]);
    let connectedNow: string;
    try {
      connectedNow = (await (require('../dist/src/services/calendar-accounts') as typeof import('../src/services/calendar-accounts')).connectCalDavAccount(
        { userId: paused.user, emailAddress: 'paused@example.test', username: 'paused@example.test', password: 'synthetic-mail-password', mailAccountId: paused.mail },
        { actor: {}, policies: ['accounts.add'], mail: { id: paused.mail } })).account.id;
    } finally {
      calendarSync.stopCalendarAccountWork = stopWork;
      caldavService.findCalDavServer = find;
      (calendarSync as FixtureValue).reconcileCalendarList = reconcile;
      (calendarSync as FixtureValue).syncCalendarAccountInBackground = inBackground;
    }
    assert.equal((await calendarRow(connectedNow)).mail_account_id, paused.mail);
    assert.deepEqual(stopped, [[paused.calendarAccount, 'replaced']], 'Its running work, which read the mail login, stops');
    assert.equal((await calendarRow(subscription)).mail_account_id, null);
    await connection.execute<ResultSetHeader>('DELETE FROM calendar_accounts WHERE id = ?', [subscription]);
    const [[mailRow]] = await connection.execute<RowDataPacket[]>('SELECT id, email_address FROM mail_accounts WHERE id = ?', [paused.mail]);
    assert.equal((await (require('../dist/src/services/calendar-accounts') as typeof import('../src/services/calendar-accounts')).linkedCalendarAccount(paused.user, mailRow as FixtureValue))!.id, connectedNow);
    const [[orphan]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [paused.calendarAccount]);
    assert.equal(orphan.mail_account_id, null);
    await assert.rejects(calendarSync.resolveLogin(orphan as FixtureValue), { code: 'MAIL_CALENDAR_UNLINKED' });
    assert.equal((await calendarRow(paused.calendarAccount)).mail_account_id, null);

    // All mail accounts cleared: the calendar stays, unlinked, and waits; a
    // mail account with its address added again is found.
    await connection.execute<ResultSetHeader>('DELETE FROM calendar_accounts WHERE id = ?', [connectedNow]);
    // Written over by a 0.17.0 backup while linked: no mark, a server entry and
    // a copy of the mail password.
    await connection.execute<ResultSetHeader>(`UPDATE calendar_accounts SET mail_account_id = ?, provider_config = '{"server":{"url":"https://dav.example.test"}}',
      encrypted_password = ? WHERE id = ?`, [paused.mail, encrypt('old-copy'), paused.calendarAccount]);
    // Every message has its raw .eml and one an attachment, as after an
    // import; clearing removes the person's files as purging one account does
    // and leaves another person's.
    const fsp = require('node:fs/promises') as typeof import('node:fs/promises');
    const pathModule = require('node:path') as typeof import('node:path');
    const os = require('node:os') as typeof import('node:os');
    const storage = await fsp.mkdtemp(pathModule.join(os.tmpdir(), 'unihub-clear-mail-'));
    const roots = { raw: process.env.MAIL_RAW_STORAGE_ROOT, attachment: process.env.MAIL_ATTACHMENT_UPLOAD_ROOT };
    process.env.MAIL_RAW_STORAGE_ROOT = pathModule.join(storage, 'mail-raw');
    process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = pathModule.join(storage, 'attachments');
    t.after(async () => {
      if (roots.raw === undefined) delete process.env.MAIL_RAW_STORAGE_ROOT; else process.env.MAIL_RAW_STORAGE_ROOT = roots.raw;
      if (roots.attachment === undefined) delete process.env.MAIL_ATTACHMENT_UPLOAD_ROOT; else process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = roots.attachment;
      await fsp.rm(storage, { recursive: true, force: true });
    });
    const storeFiles = async (user: string) => {
      const [messages] = await connection.execute<RowDataPacket[]>('SELECT id FROM emails WHERE user_id = ? ORDER BY id', [user]);
      const files: string[] = [];
      for (const message of messages) {
        const raw = pathModule.join(process.env.MAIL_RAW_STORAGE_ROOT!, user, `${message.id}-${crypto.randomUUID()}.eml`);
        await fsp.mkdir(pathModule.dirname(raw), { recursive: true });
        await fsp.writeFile(raw, 'Subject: synthetic\r\n\r\nSynthetic body\r\n');
        await connection.execute('UPDATE emails SET raw_storage_path = ? WHERE id = ?', [raw, message.id]);
        files.push(raw);
      }
      const attachment = pathModule.join(process.env.MAIL_ATTACHMENT_UPLOAD_ROOT!, user, `${crypto.randomUUID()}.bin`);
      await fsp.mkdir(pathModule.dirname(attachment), { recursive: true });
      await fsp.writeFile(attachment, 'synthetic attachment');
      await connection.execute(`INSERT INTO email_attachments (id, user_id, email_id, filename, content_type, size_bytes, storage_path)
        VALUES (?, ?, ?, 'note.txt', 'text/plain', 20, ?)`, [crypto.randomUUID(), user, messages[0].id, attachment]);
      return [...files, attachment];
    };
    const exists = (file: string) => fsp.access(file).then(() => true, () => false);
    const clearedFiles = await storeFiles(paused.user);
    const keptFiles = await storeFiles(other.user);
    assert.equal(clearedFiles.length, 3);
    const settingsRoutes = require('../dist/src/routes/settings') as typeof import('../src/routes/settings');
    await settingsRoutes['POST /api/settings/clear-mail-accounts'].handler({} as FixtureValue, paused.user);
    assert.deepEqual(await Promise.all(clearedFiles.map(exists)), [false, false, false], 'The raw messages and the attachment are gone');
    assert.deepEqual(await Promise.all(keptFiles.map(exists)), [true, true, true], "Another person's files stay");
    const [[cleared]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [paused.calendarAccount]);
    assert.equal(cleared.mail_account_id, null);
    assert.equal(cleared.encrypted_password, null, 'The copy goes with the link');
    const clearedConfig = typeof cleared.provider_config === 'string' ? JSON.parse(cleared.provider_config) : cleared.provider_config;
    assert.equal(clearedConfig.mailLinked, true, 'It stays a mail calendar');
    await assert.rejects(calendarSync.resolveLogin(cleared as FixtureValue), { code: 'MAIL_CALENDAR_UNLINKED' });
    // A link left to a deleted mail account (before 0.18.2) goes when used.
    await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET mail_account_id = ? WHERE id = ?', [crypto.randomUUID(), paused.calendarAccount]);
    await assert.rejects(calendarSync.resolveLogin(cleared as FixtureValue), { code: 'MAIL_CALENDAR_UNLINKED' });
    assert.equal((await calendarRow(paused.calendarAccount)).mail_account_id, null);
    const again = crypto.randomUUID();
    await connection.execute<ResultSetHeader>(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, encrypted_password, is_active)
      VALUES (?, ?, 'paused@example.test', 'custom', 'paused@example.test', 'imap.example.test', ?, TRUE)`, [again, paused.user, encrypt('synthetic-password')]);
    const [[waitingAgain]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [paused.calendarAccount]);
    assert.equal((await calendarSync.resolveLogin(waitingAgain as FixtureValue)).username, 'paused@example.test');
    assert.equal((await calendarRow(paused.calendarAccount)).mail_account_id, again);
    assert.equal(await count('SELECT COUNT(*) AS n FROM emails WHERE user_id = ?', [other.user]), 2);
    assert.equal(await count('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [other.user]), 2);
  });
