import type { FixtureValue, RouteTable } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');

// This file runs in its own test process against an empty disposable _test DB.
// ensureSchema needs synthetic first-run bootstrap inputs before config is loaded.
process.env.BOOTSTRAP_ADMIN_EMAIL = 'offline-fixture-admin@example.test';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'synthetic-offline-fixture-admin-2026';
process.env.JWT_SECRET ||= 'disposable-database-test-only-secret';

const crypto = (require('node:crypto') as typeof import('node:crypto'));
const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
const { createOfflineSnapshot } = require('../dist/src/services/offline') as typeof import('../src/services/offline');
const { getDb, setDb } = require('../dist/src/state') as typeof import('../src/state');
const { startTestApi } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const mailRoutes = require('../dist/src/routes/mail') as RouteTable<typeof import('../src/routes/mail')>;

test('MySQL offline queries match application schema, include every contact and refresh deletions', { skip: !process.env.MYSQL_TEST_HOST }, async (t) => {
  const connection = await mysql.createConnection({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER || 'unihub_test', password: process.env.MYSQL_TEST_PASSWORD || 'test-db-password',
    database: process.env.MYSQL_TEST_DATABASE || 'unihub_test', timezone: '+00:00' });
  const previous = getDb();
  const pool = mysql.createPool({ host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
    user: process.env.MYSQL_TEST_USER || 'unihub_test', password: process.env.MYSQL_TEST_PASSWORD || 'test-db-password',
    database: process.env.MYSQL_TEST_DATABASE || 'unihub_test', timezone: '+00:00', connectionLimit: 3 });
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
  // The production folder view joins accounts and writebacks more than once.
  // MySQL cannot reopen a TEMPORARY table in those nested reads, so use the
  // actual numbered schema migrations in this empty, serial, disposable DB.
  setDb(pool);
  await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();
  const userId = crypto.randomUUID(), otherUser = crypto.randomUUID(), accountId = crypto.randomUUID();
  await connection.execute<ResultSetHeader>("INSERT INTO users (id, email, password_hash) VALUES (?, 'offline@example.test', 'synthetic-hash'), (?, 'offline-other@example.test', 'synthetic-hash')", [userId, otherUser]);
  const contactIds = Array.from({ length: 2105 }, () => crypto.randomUUID());
  for (let index = 0; index < contactIds.length; index += 200) {
    const ids = contactIds.slice(index, index + 200);
    await connection.execute<ResultSetHeader>(`INSERT INTO contacts (id, user_id, uid, uid_hash, first_name, notes) VALUES ${ids.map(() => '(?, ?, ?, SHA2(?, 256), ?, ?)').join(',')}`,
      ids.flatMap((id, row) => [id, userId, `urn:uuid:${id}`, `urn:uuid:${id}`, `Contact ${index + row}`, 'Complete notes']));
  }
  // Values beyond the 3+3 of older releases travel with the contact; the first three hold the old apps' places.
  await connection.execute<ResultSetHeader>(`INSERT INTO contact_values (id, contact_id, user_id, kind, position, label, value, value_key, legacy_slot) VALUES
    (UUID(), ?, ?, 'email', 0, 'work', 'first@example.test', 'first@example.test', 1), (UUID(), ?, ?, 'email', 1, '', 'second@example.test', 'second@example.test', 2),
    (UUID(), ?, ?, 'email', 2, '', 'third@example.test', 'third@example.test', 3), (UUID(), ?, ?, 'email', 3, 'home', 'fourth@example.test', 'fourth@example.test', NULL)`,
  Array(4).fill([contactIds[0], userId]).flat());
  const otherContact = crypto.randomUUID();
  await connection.execute<ResultSetHeader>('INSERT INTO contacts (id, user_id, uid, uid_hash, first_name) VALUES (?, ?, ?, SHA2(?, 256), ?)', [otherContact, otherUser, `urn:uuid:${otherContact}`, `urn:uuid:${otherContact}`, 'Other user']);
  await connection.execute<ResultSetHeader>("INSERT INTO contact_values (id, contact_id, user_id, kind, position, value, value_key) VALUES (UUID(), ?, ?, 'email', 0, 'other@example.test', 'other@example.test')", [otherContact, otherUser]);
  const calendarAccount = crypto.randomUUID(), calendarId = crypto.randomUUID(), eventId = crypto.randomUUID();
  await connection.execute<ResultSetHeader>('INSERT INTO calendar_accounts (id, user_id, provider, display_name, encrypted_password) VALUES (?, ?, ?, ?, ?)', [calendarAccount, userId, 'caldav', 'Private calendar', 'secret-calendar']);
  await connection.execute<ResultSetHeader>('INSERT INTO calendar_calendars (id, user_id, account_id, name) VALUES (?, ?, ?, ?)', [calendarId, userId, calendarAccount, 'Calendar']);
  const localAccount = crypto.randomUUID(), localList = crypto.randomUUID();
  await connection.execute<ResultSetHeader>("INSERT INTO calendar_accounts (id, user_id, provider, display_name) VALUES (?, ?, 'local', 'UniHub')", [localAccount, userId]);
  await connection.execute<ResultSetHeader>('INSERT INTO calendar_calendars (id, user_id, account_id, name) VALUES (?, ?, ?, ?)', [localList, userId, localAccount, 'Team']);
  await connection.execute<ResultSetHeader>('INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time, reminders, assignee_id, assigned_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [eventId, userId, calendarId, 'Event', '2026-09-06 10:00:00', '2026-09-06 11:00:00', '[0,15]', userId, userId]);
  await connection.execute<ResultSetHeader>("INSERT INTO calendar_event_subtasks (id, event_id, user_id, title, in_progress, due_date, assignee_id, assigned_by) VALUES (?, ?, ?, ?, 1, '2026-09-05', ?, ?)", [crypto.randomUUID(), eventId, userId, 'Subtask', userId, userId]);
  await connection.execute<ResultSetHeader>('INSERT INTO calendar_event_attendees (id, event_id, user_id, email) VALUES (?, ?, ?, ?)', [crypto.randomUUID(), eventId, userId, 'attendee@example.test']);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_accounts (id, user_id, email_address, provider, encrypted_password) VALUES (?, ?, ?, ?, ?)', [accountId, userId, 'me@example.test', 'custom', 'secret-mail']);
  const receivingId = crypto.randomUUID(), linkedFolder = crypto.randomUUID(), sourceFolder = crypto.randomUUID(), ruleId = crypto.randomUUID();
  await connection.execute<ResultSetHeader>('INSERT INTO mail_accounts (id, user_id, email_address, provider) VALUES (?, ?, ?, ?)', [receivingId, userId, 'receiving@example.test', 'custom']);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_folders (id, user_id, slug, display_name, is_system) VALUES (?, ?, ?, ?, FALSE)', [linkedFolder, userId, 'linked', 'Linked']);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_folders (id, user_id, slug, display_name, is_system, mail_account_id) VALUES (?, ?, ?, ?, FALSE, ?)', [sourceFolder, userId, 'source-only', 'Source only', accountId]);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_folder_remote_boxes (folder_id, mail_account_id, remote_name) VALUES (?, ?, ?)', [linkedFolder, receivingId, 'Linked']);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_folder_reconciliations (mail_account_id, user_id, inventory, previous_mappings) VALUES (?, ?, ?, ?)', [receivingId, userId, '["INBOX","Linked"]', '[]']);
  await connection.execute<ResultSetHeader>('INSERT INTO mail_sender_rules (id, user_id, mail_account_id, match_type, match_value, target_folder) VALUES (?, ?, ?, ?, ?, ?)', [ruleId, userId, receivingId, 'email', 'sender@example.test', 'source-only']);
  const emailIds = Array.from({ length: 101 }, () => crypto.randomUUID());
  for (let index = 0; index < emailIds.length; index++) await connection.execute<ResultSetHeader>(
    'INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, body_text, body_html, raw_storage_path, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [emailIds[index], userId, accountId, 'sender@example.test', '["me@example.test"]', 'x'.repeat(1000), '<p>Full HTML</p>', '/private/raw.eml', new Date(1700000000000 + index * 1000)]);
  await connection.execute<ResultSetHeader>('INSERT INTO email_attachments (id, email_id, user_id, filename, content_type, size_bytes, storage_path) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), emailIds[100], userId, 'file.txt', 'text/plain', 1234, '/private/file.txt']);
  await connection.execute<ResultSetHeader>('UPDATE emails SET filing_account_id = ?, source_folder = ?, imap_uid = 41, imap_uidvalidity = 12 WHERE id = ?', [receivingId, 'Provider/Original', emailIds[100]]);
  await connection.execute<ResultSetHeader>('UPDATE emails SET filing_account_id = ?, is_legacy = TRUE WHERE id = ?', [receivingId, emailIds[99]]);
  const borrowed: FixtureValue = { release() {} };
  for (const method of ['execute', 'query', 'beginTransaction', 'commit', 'rollback'] as const) borrowed[method] = connection[method].bind(connection);
  setDb({ execute: connection.execute.bind(connection), async getConnection() { return borrowed; } } as FixtureValue);
  const snapshot = await createOfflineSnapshot(userId);
  assert.equal(snapshot.contacts.length, 2105);
  const withValues = snapshot.contacts.find((row: FixtureValue) => row.id === contactIds[0]) as FixtureValue;
  assert.deepEqual(withValues.emails.map((email: FixtureValue) => [email.value, email.label]), [['first@example.test', 'work'], ['second@example.test', ''], ['third@example.test', ''], ['fourth@example.test', 'home']]);
  assert.deepEqual([withValues.email, withValues.email2, withValues.email3], ['first@example.test', 'second@example.test', 'third@example.test'], 'the 3+3 projection for the offline search');
  assert.equal(withValues.photo, null);
  assert.doesNotMatch(JSON.stringify(snapshot.contacts), /other@example\.test|Other user/);
  assert.equal(snapshot.events.length, 1);
  assert.equal(snapshot.events[0].subtasks.length, 1);
  const [subtask] = snapshot.events[0].subtasks as FixtureValue[];
  assert.deepEqual([(snapshot.events[0] as FixtureValue).assignee?.id, subtask.state, subtask.due_date, subtask.assignee?.id], [userId, 'in_progress', '2026-09-05', userId], 'state, due day and assignee travel offline');
  assert.equal(snapshot.events[0].attendees.length, 1);
  assert.deepEqual([localList, calendarId].map(id => (snapshot.calendars.find((row: FixtureValue) => row.id === id) as FixtureValue).takes_assignees), [true, false], 'a UniHub list takes assignees offline, a synced one not');
  assert.equal(snapshot.emails.length, 100);
  assert.equal((snapshot.emails[0] as FixtureValue).body_text.length, 1000);
  assert.equal(snapshot.emails[0].attachments[0].size_bytes, 1234);
  assert.doesNotMatch(JSON.stringify(snapshot), /secret-calendar|secret-mail|\/private\//);
  assert.equal(snapshot.bytes, Buffer.byteLength(JSON.stringify(snapshot)));
  assert.equal(snapshot.emails[0].source_mail_account_id, accountId);
  assert.equal(snapshot.emails[0].mail_account_id, receivingId);
  assert.equal(snapshot.emails[1].is_legacy, true);
  assert.deepEqual(snapshot.folders.find((row) => row.slug === 'linked')!.connected_account_ids, [receivingId]);
  assert.equal((snapshot.folders.find((row) => row.slug === 'source-only')! as FixtureValue).mail_account_id, accountId);

  const request = (url: string) => ({ url, headers: { host: 'localhost' } });
  const list = await mailRoutes['GET /api/mail/emails'](request('/api/mail/emails?account_id=' + receivingId) as FixtureValue, userId);
  assert.equal(list.pagination!.total, 1);
  const detail = await mailRoutes['GET /api/mail/emails/:id'](request('/api/mail/emails/' + emailIds[100]) as FixtureValue, userId);
  for (const email of [list.emails![0], detail.email]) {
    assert.equal(email!.mail_account_id, receivingId); assert.equal(email!.source_mail_account_id, accountId);
    assert.equal((email! as FixtureValue).source_folder, undefined); assert.equal((email! as FixtureValue).imap_uid, undefined); assert.equal((email! as FixtureValue).imap_uidvalidity, undefined);
  }
  const backfill = (mode: FixtureValue) => mailRoutes['POST /api/mail/sender-rules/backfill']({} as FixtureValue, userId, { account_id: receivingId, mode });
  const rejected = await backfill('apply');
  assert.equal(rejected.scanned, 1); assert.equal(rejected.applied, 0);
  await connection.execute<ResultSetHeader>('UPDATE mail_sender_rules SET target_folder = ? WHERE id = ?', ['linked', ruleId]);
  const applied = await backfill('apply');
  assert.equal(applied.scanned, 1); assert.equal(applied.applied, 1);
  const [[filed]] = await connection.execute<RowDataPacket[]>('SELECT * FROM emails WHERE id = ?', [emailIds[100]]);
  assert.equal(filed.folder, 'linked'); assert.equal(filed.mail_account_id, accountId);
  assert.equal(filed.filing_account_id, receivingId); assert.equal(filed.source_folder, 'Provider/Original'); assert.equal(filed.imap_uid, 41); assert.equal(filed.imap_uidvalidity, 12);
  const folders = await mailRoutes['GET /api/mail/folders'](request('/api/mail/folders?account_id=' + receivingId) as FixtureValue, userId);
  assert.equal(folders.folders!.find((row) => row.slug === 'linked')!.total_count, 1);
  assert.equal(folders.folders!.some((row) => row.slug === 'source-only'), false);
  // Simulate another completed move after scanning, before the backfill write transaction.
  await connection.execute<ResultSetHeader>('UPDATE emails SET folder = ? WHERE id = ?', ['inbox', emailIds[100]]);
  borrowed.beginTransaction = async () => {
    await connection.execute<ResultSetHeader>('UPDATE emails SET filing_account_id = ? WHERE id = ?', [accountId, emailIds[100]]);
    await connection.beginTransaction();
  };
  const raced = await backfill('apply');
  assert.equal(raced.matched, 1); assert.equal(raced.applied, 0);
  borrowed.beginTransaction = connection.beginTransaction.bind(connection);
  await connection.execute<ResultSetHeader>('DELETE FROM contacts WHERE id = ? AND user_id = ?', [contactIds[0], userId]);
  const refreshed = await createOfflineSnapshot(userId);
  assert.equal(refreshed.contacts.length, 2104);
  assert.ok(!refreshed.contacts.some((row: FixtureValue) => row.id === contactIds[0]));

  // Bulk contact changes touch only the caller's contacts and only the allowed fields.
  const contactRoutes = require('../dist/src/routes/contacts') as typeof import('../src/routes/contacts');
  const bulk = async (contact: FixtureValue): Promise<FixtureValue> => contactRoutes['POST /api/contacts/bulk-update'].handler({} as FixtureValue, userId, { ids: [contactIds[1], contactIds[2], otherContact], contact });
  assert.equal((await bulk({ company: ' Example Ltd ', job_title: null })).updated, 2);
  assert.equal((await bulk({ notes: 'Not allowed' })).status, 400);
  const [companies] = await connection.execute<RowDataPacket[]>('SELECT id, company, notes FROM contacts WHERE id IN (?, ?, ?)', [contactIds[1], contactIds[2], otherContact]);
  assert.deepEqual(companies.map(row => [row.id, row.company, row.notes]).sort(), [
    [contactIds[1], 'Example Ltd', 'Complete notes'], [contactIds[2], 'Example Ltd', 'Complete notes'], [otherContact, null, null]].sort());

  // Cc and Bcc of a draft are stored in the real columns and come back in the email detail.
  const created = await mailRoutes['POST /api/mail/drafts']({} as FixtureValue, userId, {
    account_id: accountId, to: '', cc: 'Copy <copy@example.test>', bcc: 'hidden@example.test', subject: 'Cc only', body: '<p>Hi</p>' });
  const draftDetail = await mailRoutes['GET /api/mail/emails/:id'](request('/api/mail/emails/' + (created.draft as FixtureValue).id) as FixtureValue, userId);
  assert.deepEqual([draftDetail.email!.cc_addresses, draftDetail.email!.bcc_addresses], [['Copy <copy@example.test>'], ['hidden@example.test']]);

  // Through the request handler: the copy the page holds is answered 304 without a body; a change gives a new hash.
  setDb(pool);
  const password = 'offline-fixture-password-2026';
  await connection.execute<ResultSetHeader>('UPDATE users SET password_hash = ?, email_verified = TRUE WHERE id = ?', [await (require('bcryptjs') as typeof import('bcryptjs')).hash(password, 4), userId]);
  const page = (await startTestApi(t)).client();
  assert.equal((await page.request('POST', '/api/auth/signin', { email: 'offline@example.test', password })).status, 200);
  const first = await page.request('GET', '/api/offline/snapshot');
  assert.equal(first.status, 200);
  assert.match(String(first.headers.etag), /^"[A-Za-z0-9_-]{43}"$/);
  assert.equal(first.body.__etag, undefined);
  const unchanged = await page.request('GET', '/api/offline/snapshot', undefined, { 'if-none-match': String(first.headers.etag) });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.bytes.length, 0);
  assert.equal((await page.request('GET', '/api/offline/snapshot', undefined, { 'if-none-match': '"another-copy"' })).status, 200);
  await connection.execute<ResultSetHeader>('DELETE FROM contacts WHERE id = ? AND user_id = ?', [contactIds[1], userId]);
  const changed = await page.request('GET', '/api/offline/snapshot', undefined, { 'if-none-match': String(first.headers.etag) });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.etag, first.headers.etag);
  // Forbidden copies are refused as before, whatever the page holds.
  await connection.execute<ResultSetHeader>("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.offline.copies', 'forbidden', 0)");
  const refused = await page.request('GET', '/api/offline/snapshot', undefined, { 'if-none-match': String(changed.headers.etag) });
  assert.equal(refused.status, 403);
  assert.equal(refused.headers.etag, undefined);
});
