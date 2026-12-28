import type { RowDataPacket } from 'mysql2/promise';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');

// "Export my data" through the real request handler and MariaDB: what a
// person's export holds (their own mail, contacts, calendars and recordings;
// provider copies only when ticked; nothing others share with them), the
// data.export policy, the password answered once, another person's export
// as 404, the administrator's list and delete, expiry and user deletion.
const ROOT = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-data-export-'));
const dirs = { exports: path.join(ROOT, 'exports'), raw: path.join(ROOT, 'mail-raw'), attachments: path.join(ROOT, 'attachments'), recordings: path.join(ROOT, 'recordings') };
Object.assign(process.env, { DATA_EXPORT_ROOT: dirs.exports, MAIL_RAW_STORAGE_ROOT: dirs.raw, MAIL_ATTACHMENT_UPLOAD_ROOT: dirs.attachments, RECORDINGS_ROOT: dirs.recordings,
  BACKUP_ARCHIVES_ROOT: path.join(ROOT, 'backups') });
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { readZip } = require('./helpers/winzip-aes-reader.cts');

test('Export my data: own data only, provider copies when ticked, the policy, the password once, owner scope, expiry and deletion', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 300000,
}, async t => {
  t.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
  const pool = await withTestDatabase(t);
  const { ids, groups, clients, password } = await seedPeople(t, pool);
  const { manager: alex, member: blair, stranger: casey, admin } = clients;
  const id = () => crypto.randomUUID();
  const write = (file: string, bytes: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); return file; };
  const call = async (client: typeof alex, method: string, url: string, body?: unknown, status = 200) => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body as FixtureValue;
  };
  const count = async (sql: string, values: unknown[]) => Number((await pool.query<RowDataPacket[]>(sql, values))[0][0].n);

  // Alex's own data. Mail: a Download account's message with its original,
  // one without (written from what UniHub stored), and a Sync account's
  // message the provider holds as well.
  const [download, sync, mailbox] = [id(), id(), id()];
  await pool.execute("INSERT INTO mail_accounts (id, user_id, email_address, provider, sync_mode) VALUES (?, ?, 'kept@example.test', 'custom', 'download'), (?, ?, 'synced@example.test', 'custom', 'sync')",
    [download, ids.manager, sync, ids.manager]);
  await pool.execute("INSERT INTO mail_remote_mailboxes (id, user_id, mail_account_id, remote_name, uidvalidity, state) VALUES (?, ?, ?, 'INBOX', 1, 'active')", [mailbox, ids.manager, sync]);
  const message = async (account: string, subject: string, raw: string | null) => {
    const email = id();
    const file = raw === null ? null : write(path.join(dirs.raw, ids.manager, `${email}.eml`), raw);
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, subject, from_address, to_addresses, folder, body_text, raw_storage_path, received_at, content_state, import_complete)
      VALUES (?, ?, ?, ?, 'sender@example.test', '["alex@example.test"]', 'inbox', 'Stored body', ?, '2026-03-04 05:06:07', 'complete', TRUE)`, [email, ids.manager, account, subject, file]);
    return email;
  };
  await message(download, 'Original kept', 'Subject: Original kept\r\n\r\nThe original bytes\r\n');
  await message(download, 'Only stored', null);
  const copy = await message(sync, 'At the provider', 'Subject: At the provider\r\n\r\nProvider bytes\r\n');
  await pool.execute("INSERT INTO mail_remote_occurrences (id, user_id, mail_account_id, mailbox_id, uidvalidity, uid, email_id, presence) VALUES (?, ?, ?, ?, 1, 7, ?, 'present')",
    [id(), ids.manager, sync, mailbox, copy]);
  // Contacts: Alex's own, and one in a book the group shares with them.
  await call(alex, 'POST', '/api/contacts', { name: { given: 'Morgan', family: 'Own' }, emails: ['morgan@example.test'] });
  const book = id();
  await pool.execute("INSERT INTO address_books (id, name, description, created_by) VALUES (?, 'Support book', 'Synthetic', ?)", [book, ids.admin]);
  await pool.execute("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission, granted_by) VALUES (UUID(), 'address_book', ?, 'group', ?, 'edit', ?)", [book, groups.support, ids.admin]);
  const shared = id();
  await pool.execute("INSERT INTO contacts (id, address_book_id, uid, uid_hash, first_name, name_key) VALUES (?, ?, ?, SHA2(?, 256), 'Sharedperson', 'sharedperson')", [shared, book, `urn:uuid:${shared}`, `urn:uuid:${shared}`]);
  // Calendars: Alex's own list, a CalDAV calendar of theirs, and the group's calendar.
  const { calendarId: own } = await (require('../dist/src/services/calendar') as typeof import('../src/services/calendar')).ensureDefaultLocalCalendarForUser(ids.manager);
  const [davAccount, dav, team] = [id(), id(), id()];
  await pool.execute("INSERT INTO calendar_accounts (id, user_id, provider, account_email, is_active) VALUES (?, ?, 'caldav', 'dav@example.test', FALSE)", [davAccount, ids.manager]);
  await pool.execute("INSERT INTO calendar_calendars (id, user_id, account_id, name, external_id) VALUES (?, ?, ?, 'Provider calendar', 'https://dav.example.test/cal/')", [dav, ids.manager, davAccount]);
  await pool.execute("INSERT INTO calendar_calendars (id, group_id, name) VALUES (?, ?, 'Group calendar')", [team, groups.support]);
  await pool.execute("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission, granted_by) VALUES (UUID(), 'calendar', ?, 'group', ?, 'contribute', ?)", [team, groups.support, ids.admin]);
  for (const [calendar, owner, title] of [[own, ids.manager, 'Dentist'], [dav, ids.manager, 'Provider meeting'], [team, null, 'Group stand-up']]) {
    await pool.execute("INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time) VALUES (UUID(), ?, ?, ?, '2026-03-05 09:00:00', '2026-03-05 10:00:00')", [owner, calendar, title]);
  }
  // A weekly provider event as the sync stores it: a row per date with the series' UID and rule, the third date moved.
  const weekly = ['2026-03-03 09:00:00', '2026-03-10 09:00:00', '2026-03-19 14:00:00', '2026-03-24 09:00:00'];
  for (const start of weekly) {
    await pool.execute(`INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time, recurrence, uid)
      VALUES (UUID(), ?, ?, 'Weekly sync', ?, ? + INTERVAL 1 HOUR, 'FREQ=WEEKLY', 'weekly-sync@example.test')`, [ids.manager, dav, start, start]);
  }
  // A recording and its file.
  const recording = id();
  const audio = write(path.join(dirs.recordings, ids.manager, `${recording}.webm`), 'synthetic audio bytes');
  await pool.execute("INSERT INTO recordings (id, user_id, title, content_type, size_bytes, storage_path) VALUES (?, ?, 'Voice memo', 'audio/webm', 21, ?)", [recording, ids.manager, audio]);

  const finished = async (client: typeof alex, jobId: string) => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const { job } = await call(client, 'GET', `/api/export/jobs/${jobId}`);
      assert.notEqual(job.status, 'failed', job.error);
      if (job.status === 'ready') return job;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('the export never got ready');
  };
  const opened = (userId: string, jobId: string, secret: string) => {
    const [readme, inner] = readZip(fs.readFileSync(path.join(dirs.exports, userId, `${jobId}.zip`)), secret);
    assert.deepEqual([readme.name, inner.name, inner.encrypted], ['README.txt', 'unihub-export.zip', true]);
    return new Map<string, string>(readZip(inner.data).map((entry: { name: string; data: Buffer }) => [entry.name, entry.data.toString('utf8')]));
  };
  const sections = ['mail', 'contacts', 'calendar', 'recordings'];

  // What can be exported, provider copies off by default.
  const capabilities = await call(alex, 'GET', '/api/export');
  assert.deepEqual([capabilities.allowed, capabilities.provider_copies_default, capabilities.keep_days, capabilities.sections.map((section: { id: string }) => section.id)],
    [true, false, 7, sections]);
  assert.equal((await call(alex, 'POST', '/api/export/jobs', { sections: ['chat'] }, 400)).code, 'EXPORT_SECTIONS_INVALID');

  // Without provider copies.
  const first = (await call(alex, 'POST', '/api/export/jobs', { sections }, 202)).job;
  assert.equal(first.provider_copies, false);
  await finished(alex, first.id);
  // The password: once, to its owner only.
  assert.equal((await call(alex, 'POST', '/api/files/tickets', { kind: 'export-archive', id: first.id }, 409)).code, 'EXPORT_PASSWORD_UNSEEN');
  await call(casey, 'POST', `/api/export/jobs/${first.id}/password`, undefined, 404);
  const { password: secret } = await call(alex, 'POST', `/api/export/jobs/${first.id}/password`);
  assert.equal((await call(alex, 'POST', `/api/export/jobs/${first.id}/password`, undefined, 410)).code, 'EXPORT_PASSWORD_SHOWN');
  assert.equal(await count('SELECT COUNT(*) AS n FROM data_export_jobs WHERE id = ? AND password_ciphertext IS NULL', [first.id]), 1, 'the server keeps no copy');
  const files = opened(ids.manager, first.id, secret);
  const names = [...files.keys()];
  const mail = names.filter(name => name.startsWith('Mail/'));
  assert.equal(mail.length, 2, names.join('\n'));
  assert.ok(mail.every(name => /^Mail\/kept@example\.test\/inbox\/\d{5} 2026-03-04 .+\.eml$/i.test(name)), mail.join('\n'));
  assert.equal(files.get(mail.find(name => name.includes('Original kept'))!), 'Subject: Original kept\r\n\r\nThe original bytes\r\n', 'the stored original');
  assert.match(files.get(mail.find(name => name.includes('Only stored'))!)!, /Subject: Only stored[\s\S]*Stored body/, 'written from what UniHub stored');
  const vcf = files.get('Contacts/Contacts.vcf')!;
  assert.match(vcf, /BEGIN:VCARD[\s\S]*Morgan/);
  assert.doesNotMatch(vcf, /Sharedperson/, 'nothing of a shared book');
  const calendars = names.filter(name => name.startsWith('Calendars/'));
  assert.ok(calendars.every(name => name.endsWith('.ics')));
  const ics = calendars.map(name => files.get(name)).join('\n');
  assert.match(ics, /SUMMARY:Dentist/);
  assert.doesNotMatch(ics, /Group stand-up|Provider meeting/, 'no group calendar, and no provider calendar unticked');
  assert.equal(files.get('Recordings/Voice memo.webm'), 'synthetic audio bytes');
  assert.ok(!names.some(name => /^Chat/i.test(name)), 'no chats');
  assert.match(files.get('README.txt')!, /2 messages/);

  // With provider copies: the Sync account's message and the provider calendar too.
  const second = (await call(alex, 'POST', '/api/export/jobs', { sections: ['mail', 'calendar'], provider_copies: true }, 202)).job;
  await finished(alex, second.id);
  const withCopies = opened(ids.manager, second.id, (await call(alex, 'POST', `/api/export/jobs/${second.id}/password`)).password);
  assert.ok([...withCopies.keys()].some(name => name.startsWith('Mail/synced@example.test/') && withCopies.get(name) === 'Subject: At the provider\r\n\r\nProvider bytes\r\n'));
  const providerIcs = [...withCopies].filter(([name]) => name.startsWith('Calendars/')).map(([, text]) => text).join('\n');
  assert.match(providerIcs, /SUMMARY:Provider meeting/);
  // Each stored date of the weekly event once, as an event of its own: no UID twice, no rule to expand again.
  const ICAL = require('ical.js') as typeof import('ical.js').default;
  const vevents = [...withCopies].filter(([name]) => name.startsWith('Calendars/'))
    .flatMap(([, text]) => new ICAL.Component(ICAL.parse(text)).getAllSubcomponents('vevent'));
  const uids = vevents.map(event => String(event.getFirstPropertyValue('uid')));
  assert.equal(new Set(uids).size, uids.length, uids.join('\n'));
  const series = vevents.filter(event => event.getFirstPropertyValue('summary') === 'Weekly sync');
  assert.deepEqual(series.map(event => String(event.getFirstPropertyValue('dtstart'))).sort(), weekly.map(start => `${start.replace(' ', 'T')}Z`));
  assert.ok(series.every(event => !event.hasProperty('rrule') && !event.hasProperty('recurrence-id')));
  assert.doesNotMatch([...withCopies.values()].join('\n'), /Group stand-up/);

  // Another person's export is not there for anyone else.
  for (const [method, url] of [['GET', `/api/export/jobs/${first.id}`], ['DELETE', `/api/export/jobs/${first.id}`], ['POST', `/api/export/jobs/${first.id}/cancel`]]) {
    assert.equal((await call(casey, method, url, undefined, 404)).code, 'EXPORT_NOT_FOUND', `${method} ${url}`);
  }
  await call(casey, 'POST', '/api/files/tickets', { kind: 'export-archive', id: first.id }, 404);
  assert.deepEqual((await call(casey, 'GET', '/api/export/jobs')).jobs, []);

  // A forbidding policy refuses a new export; the made ones stay to download and delete.
  await pool.execute("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.data.export', 'forbidden', 0)");
  const refused = await call(alex, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 403);
  assert.deepEqual([refused.code, refused.details.policy, refused.error], ['POLICY_FORBIDS', 'data.export', 'Your administrator does not allow exporting your data.']);
  assert.deepEqual([(await call(alex, 'GET', '/api/export')).allowed, (await call(alex, 'GET', '/api/export')).reason], [false, 'Your administrator does not allow exporting your data.']);
  assert.equal((await call(alex, 'POST', '/api/files/tickets', { kind: 'export-archive', id: first.id })).content_type, 'application/zip');
  await call(alex, 'DELETE', `/api/export/jobs/${first.id}`);
  assert.equal(fs.existsSync(path.join(dirs.exports, ids.manager, `${first.id}.zip`)), false);
  await pool.execute("DELETE FROM setting_policies WHERE setting_key = 'policy.data.export'");

  // The administrator lists a person's exports and deletes one with their password, on the record.
  assert.deepEqual((await call(admin, 'GET', `/api/admin/users/${ids.manager}/exports`)).exports.map((job: { id: string }) => job.id), [second.id]);
  await call(alex, 'GET', `/api/admin/users/${ids.manager}/exports`, undefined, 403);
  await call(admin, 'DELETE', `/api/admin/users/${ids.manager}/exports/${second.id}`, { current_password: 'not-the-password' }, 403);
  await call(admin, 'DELETE', `/api/admin/users/${ids.manager}/exports/${second.id}`, { current_password: password });
  assert.equal(fs.existsSync(path.join(dirs.exports, ids.manager, `${second.id}.zip`)), false);
  const [[entry]] = await pool.query<RowDataPacket[]>("SELECT actor_id, target_user_id, details FROM audit_log WHERE action = 'admin.export_deleted'");
  assert.deepEqual([entry.actor_id, entry.target_user_id, typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details], [ids.admin, ids.manager, { export_job: second.id }]);

  // Seven days after it ended an export goes, row and file.
  const third = (await call(alex, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 202)).job;
  await finished(alex, third.id);
  const { removeExpiredExports } = require('../dist/src/services/export-jobs') as typeof import('../src/services/export-jobs');
  assert.equal(await removeExpiredExports(), 0, 'not before its time');
  assert.equal(await count('SELECT COUNT(*) AS n FROM data_export_jobs WHERE id = ? AND expires_at > UTC_TIMESTAMP() + INTERVAL 6 DAY', [third.id]), 1);
  await pool.execute('UPDATE data_export_jobs SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id = ?', [third.id]);
  assert.equal(await removeExpiredExports(), 1);
  assert.equal(await count('SELECT COUNT(*) AS n FROM data_export_jobs WHERE id = ?', [third.id]), 0);
  assert.equal(fs.existsSync(path.join(dirs.exports, ids.manager, `${third.id}.zip`)), false);

  // One export in progress per person.
  const busy = id();
  await pool.execute("INSERT INTO data_export_jobs (id, user_id, status, phase) VALUES (?, ?, 'running', 'collecting')", [busy, ids.member]);
  assert.equal((await call(blair, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 409)).code, 'EXPORT_IN_PROGRESS');
  await pool.execute('DELETE FROM data_export_jobs WHERE id = ?', [busy]);

  // Stop: an export that waits its turn ends at once; one being written ends when the writer notices, and leaves no file.
  const partial = (jobId: string) => path.join(dirs.exports, ids.manager, `${jobId}.zip.partial`);
  let release!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  const { rename } = fs.promises;
  const held = new Promise<void>(resolve => {
    t.mock.method(fs.promises, 'rename', async (from: string, to: string) => { resolve(); await released; return rename(from, to); });
  });
  const stopped = (await call(alex, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 202)).job;
  await held;
  assert.ok(fs.existsSync(partial(stopped.id)), 'the archive is written, not yet finished');
  const waiting = (await call(blair, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 202)).job;
  assert.equal((await call(blair, 'POST', `/api/export/jobs/${waiting.id}/cancel`, undefined, 202)).job.status, 'cancelled');
  assert.equal((await call(alex, 'POST', `/api/export/jobs/${stopped.id}/cancel`, undefined, 202)).job.status, 'cancelling');
  release();
  for (let attempt = 0; attempt < 100 && (await call(alex, 'GET', `/api/export/jobs/${stopped.id}`)).job.status === 'cancelling'; attempt++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal((await call(alex, 'GET', `/api/export/jobs/${stopped.id}`)).job.status, 'cancelled');
  assert.deepEqual(fs.readdirSync(path.join(dirs.exports, ids.manager)), []);
  t.mock.restoreAll();

  // The next start after a restart: the export being made is made again, one asked to stop has ended.
  const [interrupted, stopping] = [id(), id()];
  await pool.execute(`INSERT INTO data_export_jobs (id, user_id, status, phase, progress, requested_sections, cancel_requested)
    VALUES (?, ?, 'running', 'encrypting', 80, '["contacts"]', 0), (?, ?, 'cancelling', 'cancelling', 80, '["contacts"]', 1)`, [interrupted, ids.manager, stopping, ids.member]);
  write(partial(interrupted), 'half an archive');
  await (require('../dist/src/services/export-jobs') as typeof import('../src/services/export-jobs')).resumePendingDataExportJobs();
  await finished(alex, interrupted);
  assert.match(opened(ids.manager, interrupted, (await call(alex, 'POST', `/api/export/jobs/${interrupted}/password`)).password).get('Contacts/Contacts.vcf')!, /Morgan/);
  assert.equal(fs.existsSync(partial(interrupted)), false);
  assert.equal((await call(blair, 'GET', `/api/export/jobs/${stopping}`)).job.status, 'cancelled');

  // Deleting a person takes their exports with them.
  const blairs = (await call(blair, 'POST', '/api/export/jobs', { sections: ['contacts'] }, 202)).job;
  await finished(blair, blairs.id);
  assert.ok(fs.existsSync(path.join(dirs.exports, ids.member, `${blairs.id}.zip`)));
  await call(admin, 'DELETE', `/api/admin/users/${ids.member}`, { current_password: password });
  assert.equal(await count('SELECT COUNT(*) AS n FROM data_export_jobs WHERE user_id = ?', [ids.member]), 0);
  assert.equal(fs.existsSync(path.join(dirs.exports, ids.member)), false);
});
