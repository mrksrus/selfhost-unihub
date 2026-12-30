import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
process.env.ENCRYPTION_KEY ||= 'activity-test-encryption-key';
process.env.TRUSTED_MAIL_HOSTS = '127.0.0.1';
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

const APP = 'Mozilla/5.0 (Linux; Android 16) UniHubAndroid/0.41.0 (41000) UniHubBridge/9';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 UniHubIOS/0.44.0 (12) UniHubBridge/1';
const json = (value: unknown) => typeof value === 'string' ? JSON.parse(value) : value;
// Content that must never reach the Activity log or the app log, whatever the flow.
const PLANTED = {
  contact: 'Planted-Contact-Quokka', subject: 'Planted-Subject-Narwhal', title: 'Planted-Event-Axolotl',
  signature: 'Planted-Signature-Pangolin', password: 'Planted-Password-Okapi-77',
};

// The Activity log through the request handler: off writes nothing; the
// switch is a policy of everyone only, and people are told; entries hold ids,
// from/to and sources, never content; settings entries name keys, values only
// of on/off, choice and number settings; the three views keep to their
// readers, with the current names of calendars they name; the mass-change
// rule; and Admin › Logs: the app log at Debug holds none of the planted
// content, also from a provider's error, and a day is read and downloaded by
// administrators only.
test('activity log and app log: recording, views, the switch and never content', { skip: !process.env.MYSQL_TEST_HOST, timeout: 600000 }, async t => {
  const logDir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'unihub-activity-logs-'));
  process.env.LOG_DIR = logDir;
  const { startFileLog, stopFileLog, setRequestOrigin, withRequestId, debugOn } = require('../dist/src/log') as typeof import('../src/log');
  startFileLog(logDir);
  t.after(() => { stopFileLog(); fs.rmSync(logDir, { recursive: true, force: true }); delete process.env.LOG_DIR; });
  const pool = await withTestDatabase(t);
  const { ids, clients, password, groups, api } = await seedPeople(t, pool);
  const { admin, manager: alex, member: blair, stranger: casey, revoked: drew } = clients;
  const mail = require('../dist/src/services/mail') as FixtureValue;
  const saved = { testImapConnection: mail.testImapConnection, validateMailHostPolicy: mail.validateMailHostPolicy };
  t.after(() => Object.assign(mail, saved));
  mail.testImapConnection = async () => ({ success: true });
  mail.validateMailHostPolicy = async () => ({});
  const call = async (client: FixtureValue, method: string, url: string, body?: unknown, status = 200, headers?: Record<string, string>) => {
    const reply = await client.request(method, url, body, headers);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body)}`);
    return reply.body;
  };
  const rows = async () => (await pool.query<RowDataPacket[]>('SELECT * FROM activity_log ORDER BY created_at, id'))[0].map(row => ({ ...row, details: json(row.details), item_ids: json(row.item_ids) }) as FixtureValue);
  const last = async () => (await rows()).at(-1);

  // Debug on, so the app log holds as much as it ever does.
  await call(admin, 'PUT', '/api/admin/logs/settings', { level: 'debug' });
  assert.equal(debugOn(), true);
  await call(blair, 'PUT', '/api/admin/logs/settings', { level: 'normal' }, 403);

  // Off (the default): nothing is written.
  await call(blair, 'POST', '/api/contacts', { name: { given: PLANTED.contact } });
  assert.equal((await rows()).length, 0);

  // A group cannot set it; for everyone it moves the rules people are told about.
  await call(admin, 'PUT', `/api/admin/groups/${groups.support}/policies`, { values: { 'logs.activity': 'on' }, current_password: password }, 400);
  const before = (await call(blair, 'GET', '/api/policies/effective')).revision;
  await call(admin, 'PUT', '/api/admin/policies', { values: { 'logs.activity': 'on' }, current_password: password });
  const told = await call(blair, 'GET', '/api/policies/effective');
  assert.ok(told.revision > before && told.acknowledged_revision < told.revision);
  assert.ok(told.rules.includes('Your administrator keeps a record of your actions.'));
  assert.equal((await call(blair, 'GET', '/api/start')).security.activity, true);

  // A contact: created, by Blair, from the web; from the apps it says android or ios.
  const contact = (await call(blair, 'POST', '/api/contacts', { name: { given: PLANTED.contact } })).contact;
  let entry = await last();
  assert.deepEqual([entry.module, entry.action, entry.item_type, entry.item_id, entry.owner_id, entry.actor_id, entry.source], ['contacts', 'created', 'contact', contact.id, ids.member, ids.member, 'web']);
  assert.ok(entry.ip_address && entry.request_id && entry.device_id);
  await call(blair, 'POST', '/api/contacts', { name: { given: PLANTED.contact } }, 200, { 'user-agent': APP });
  assert.equal((await last()).source, 'android');
  await call(blair, 'POST', '/api/contacts', { name: { given: PLANTED.contact } }, 200, { 'user-agent': IPHONE });
  assert.equal((await last()).source, 'ios');

  // Settings: one entry for a save of several keys; values only of on/off, choice and number settings.
  await call(blair, 'PUT', '/api/settings/values', { values: { mail_threaded_view: true, week_start: 'sunday', snooze_choices: ['1d'] } });
  entry = await last();
  assert.deepEqual([entry.module, entry.action, entry.item_type, entry.item_id], ['settings', 'changed', 'user', null]);
  assert.deepEqual(entry.details, { keys: ['mail_threaded_view', 'week_start', 'snooze_choices'], values: { mail_threaded_view: [false, true], week_start: ['monday', 'sunday'] } });

  // Mail: a password and a signature are keys only; a bulk move is one entry with its folders; Trash is binned.
  const account = crypto.randomUUID();
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
    VALUES (?, ?, 'blair@mail.example.test', 'custom', 'blair', 'imap.mail.example.test', 'smtp.mail.example.test', ?)`, [account, ids.member, encrypt('old-password')]);
  await call(blair, 'PUT', `/api/mail/accounts/${account}`, { encrypted_password: PLANTED.password });
  entry = await last();
  assert.deepEqual([entry.item_type, entry.item_id, entry.details], ['mail_account_connection', account, { keys: ['password'] }]);
  await call(blair, 'PUT', `/api/mail/accounts/${account}/signature`, { html: `<p>${PLANTED.signature}</p>`, text: PLANTED.signature });
  assert.deepEqual((await last()).details, { keys: ['signature'] });
  const emails = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()].sort();
  for (const id of emails) {
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, subject, from_address, from_name, to_addresses, folder, received_at)
      VALUES (?, ?, ?, ?, 'sender@example.test', 'Sender', '[]', 'inbox', UTC_TIMESTAMP())`, [id, ids.member, account, PLANTED.subject]);
  }
  await call(blair, 'POST', '/api/mail/emails/bulk-move', { email_ids: emails, folder: 'archive' });
  entry = await last();
  assert.deepEqual([entry.module, entry.action, entry.item_count, entry.item_ids, entry.from_ref, entry.to_ref], ['mail', 'moved', 3, emails, 'inbox', 'archive']);
  await call(blair, 'POST', '/api/mail/emails/bulk-delete', { email_ids: emails.slice(0, 1) });
  entry = await last();
  assert.deepEqual([entry.action, entry.item_id, entry.from_ref, entry.to_ref], ['binned', emails[0], 'archive', 'trash']);
  // A send the mail server refuses with words that repeat the subject.
  await pool.execute("UPDATE mail_accounts SET smtp_host = '127.0.0.1' WHERE id = ?", [account]);
  const smtp = t.mock.method(require('nodemailer'), 'createTransport', () => ({ sendMail: async () => {
    throw Object.assign(new Error(`552 5.3.4 Message "${PLANTED.subject}" refused`), { code: 'EMESSAGE', responseCode: 552 });
  } }));
  const refused = await blair.request('POST', '/api/mail/send', { account_id: account, to: 'reader@example.test', subject: PLANTED.subject, body: '<p>Hello</p>', isHtml: true });
  smtp.mock.restore();
  assert.ok(refused.status >= 400 && smtp.mock.callCount() === 1, `send: ${refused.status}`);

  // A shared calendar: Alex's event there carries the calendar, which its managers read.
  const calendar = (await call(admin, 'POST', '/api/calendar/shared-calendars', { name: 'Support rota', group_id: groups.support })).calendar ?? null;
  const calendarId = calendar?.id ?? String((await pool.query<RowDataPacket[]>("SELECT id FROM calendar_calendars WHERE name = 'Support rota'"))[0][0].id);
  const event = (await call(alex, 'POST', '/api/calendar/events', { title: PLANTED.title, start_time: '2026-12-21T09:00:00.000Z', end_time: '2026-12-21T10:00:00.000Z', calendar_id: calendarId })).event;
  entry = await last();
  assert.deepEqual([entry.module, entry.action, entry.item_type, entry.item_id, entry.resource_kind, entry.resource_id, entry.actor_id], ['calendar', 'created', 'event', event.id, 'calendar', calendarId, ids.manager]);
  const task = (await call(alex, 'POST', '/api/calendar/events', { title: PLANTED.title, is_todo_only: true })).event;
  const noted = await last();
  assert.deepEqual([noted.action, noted.item_type, noted.item_id], ['created', 'task', task.id], 'a new task is a task, not an event');
  const resource = `/api/activity/resources/calendar/${calendarId}`;
  const managed = await call(alex, 'GET', resource);
  assert.ok(managed.entries.some((row: FixtureValue) => row.item_id === event.id && row.actor.id === ids.manager));
  assert.ok(managed.entries.every((row: FixtureValue) => !('ip_address' in row) && !('device_id' in row)), 'colleagues do not see addresses');
  for (const [who, client] of [['member with contribute', blair], ['stranger', casey], ['revoked manager', drew]] as const) {
    const reply = await client.request('GET', resource);
    assert.ok([403, 404].includes(reply.status), `${who}: ${reply.status}`);
  }
  assert.equal((await call(admin, 'GET', resource)).entries.length > 0, true);
  // A person's own level reads as the level, not as the form it is stored in.
  await call(admin, 'PUT', `/api/calendar/calendars/${calendarId}/shares`, { principal: { kind: 'user', id: ids.member }, permission: 'read' });
  entry = await last();
  assert.deepEqual([entry.action, entry.from_ref, entry.to_ref], ['shared', null, 'read']);

  // A move between calendars names them; the lists show their current names.
  const localAccount = (await call(blair, 'GET', '/api/calendar/calendars')).calendars[0].account_id;
  const home = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: localAccount, name: 'Home' })).calendar;
  const work = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: localAccount, name: 'Work' })).calendar;
  const shifted = (await call(blair, 'POST', '/api/calendar/events', { title: PLANTED.title, start_time: '2026-12-22T09:00:00.000Z', end_time: '2026-12-22T10:00:00.000Z', calendar_id: home.id })).event;
  await call(blair, 'PUT', `/api/calendar/events/${shifted.id}`, { calendar_id: work.id });
  await call(blair, 'PUT', `/api/calendar/calendars/${work.id}`, { name: 'Work, renamed' });
  const movedEvent = (await call(blair, 'GET', `/api/activity?item=${shifted.id}`)).entries.find((row: FixtureValue) => row.action === 'moved');
  assert.deepEqual([movedEvent.from_ref, movedEvent.to_ref, movedEvent.from_label, movedEvent.to_label], [home.id, work.id, 'Home', 'Work, renamed']);
  // A manager's view of the target names only that calendar: the other end may be one they cannot see.
  const managedMove = (await call(blair, 'GET', `/api/activity/resources/calendar/${work.id}`)).entries.find((row: FixtureValue) => row.action === 'moved');
  assert.deepEqual([managedMove.from_label, managedMove.to_label], [null, 'Work, renamed']);

  // Own view: what Blair did and what was done to Blair's data; Casey sees none of it.
  const own = await call(blair, 'GET', '/api/activity');
  assert.equal(own.on, true);
  // What the page tells the person: who switched the log on, and how long entries and their addresses are kept.
  assert.deepEqual([own.notice.turned_on_by, typeof own.notice.turned_on_at, own.notice.retention_days, own.notice.ip_retention_days], ['Ada Admin', 'string', 90, 90]);
  assert.ok(own.entries.length >= 6 && own.entries.every((row: FixtureValue) => row.actor?.id === ids.member || row.owner?.id === ids.member));
  assert.deepEqual((await call(casey, 'GET', '/api/activity')).entries, []);
  // "Why did my email move": the id inside a bulk entry finds it.
  const moved = await call(blair, 'GET', `/api/activity?item=${emails[2]}`);
  assert.deepEqual(moved.entries.map((row: FixtureValue) => [row.action, row.to_ref]), [['moved', 'archive']]);
  // Everything, with addresses, for the security log's readers only.
  const all = await call(admin, 'GET', `/api/admin/activity?user=${ids.member}&module=mail`);
  assert.ok(all.entries.length === 2 && all.entries.every((row: FixtureValue) => row.module === 'mail' && 'ip_address' in row));
  await call(alex, 'GET', '/api/admin/activity', undefined, 403);
  await call(admin, 'GET', '/api/admin/activity?source=bogus', undefined, 400);

  // A worker names its source: inside a request it still takes nothing from the person's click.
  const { recordActivity } = require('../dist/src/services/activity') as typeof import('../src/services/activity');
  await withRequestId('activity-test-request', async () => {
    setRequestOrigin({ userId: ids.member, ip: '203.0.113.5', deviceId: null, userAgent: null, source: 'web' });
    await recordActivity({ module: 'mail', action: 'deleted', itemType: 'email', ownerId: ids.member, itemIds: emails, source: 'sync' });
  });
  entry = await last();
  assert.deepEqual([entry.source, entry.actor_id, entry.ip_address, entry.request_id, entry.owner_id], ['sync', null, null, null, ids.member]);

  // Mass changes: 500 items one person binned in ten minutes is one finding, however often the pass runs, and while it is open a burst that goes on into the next hour refreshes it.
  await pool.execute(`INSERT INTO activity_log (owner_id, actor_id, source, module, action, item_type, item_count) VALUES (?, ?, 'web', 'mail', 'binned', 'email', 498), (?, ?, 'android', 'contacts', 'binned', 'contact', 1),
    (?, ?, 'ios', 'contacts', 'binned', 'contact', 1)`, [ids.stranger, ids.stranger, ids.stranger, ids.stranger, ids.stranger, ids.stranger]);
  const { runSecurityRules } = require('../dist/src/services/security-rules') as typeof import('../src/services/security-rules');
  await runSecurityRules();
  await runSecurityRules();
  const [mass] = await pool.query<RowDataPacket[]>("SELECT user_id, hits FROM security_findings WHERE rule = 'mass'");
  assert.deepEqual(mass.map(row => [row.user_id, Number(row.hits)]), [[ids.stranger, 500]]);
  const later = new Date(Date.now() + 65 * 60000);
  await pool.execute(`INSERT INTO activity_log (created_at, owner_id, actor_id, source, module, action, item_type, item_count) VALUES (?, ?, ?, 'web', 'mail', 'binned', 'email', 600)`,
    [later, ids.stranger, ids.stranger]);
  await runSecurityRules(new Date(later.getTime() + 60000));
  const [burst] = await pool.query<RowDataPacket[]>("SELECT user_id, hits FROM security_findings WHERE rule = 'mass'");
  assert.deepEqual(burst.map(row => [row.user_id, Number(row.hits)]), [[ids.stranger, 600]]);
  // A sync's or a job's changes are not a person's.
  assert.ok(!mass.some(row => row.user_id === ids.member));

  // Off again: nothing new, the old entries stay readable until they age out.
  await call(admin, 'PUT', '/api/admin/policies', { values: { 'logs.activity': 'off' }, current_password: password });
  const count = (await rows()).length;
  await call(blair, 'POST', '/api/contacts', { name: { given: 'After' } });
  assert.equal((await rows()).length, count);
  const after = await call(blair, 'GET', '/api/activity');
  assert.equal(after.on, false);
  assert.ok(after.entries.length >= 6);

  // Never content: none of the planted strings in the Activity log, the security log or the app log.
  const today = new Date().toISOString().slice(0, 10);
  const file = fs.readFileSync(path.join(logDir, `unihub-${today}.log`), 'utf8');
  const [stored] = await pool.query<RowDataPacket[]>(`SELECT CONCAT_WS('|', item_type, item_id, item_ids, from_ref, to_ref, details) AS text FROM activity_log
    UNION ALL SELECT CONCAT_WS('|', action, details, user_agent) FROM audit_log`);
  for (const planted of Object.values(PLANTED)) {
    assert.ok(!stored.some(row => String(row.text).toLowerCase().includes(planted.toLowerCase())), `${planted} in a log table`);
    assert.ok(!file.toLowerCase().includes(planted.toLowerCase()), `${planted} in the app log`);
  }
  assert.ok(file.split('\n').some(line => line.includes('"level":"debug"') && line.includes('"route":"POST /api/contacts"')), 'Debug wrote request lines');
  // The refused send is found by its provider and person, with the server's code.
  const failed = file.split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(line => line.provider === 'smtp' && line.level === 'warn');
  assert.ok(failed.some(line => line.code === 'EMESSAGE' && line.account_id === account && line.user_id === ids.member && line.section === 'mail'), JSON.stringify(failed));

  // The viewer and the download: administrators only; a day is only one the directory lists.
  const summary = await call(admin, 'GET', '/api/admin/logs');
  assert.ok(summary.days.some((day: FixtureValue) => day.day === today) && summary.settings.level === 'debug' && summary.activity === false);
  const page = await call(admin, 'GET', `/api/admin/logs/app?from=${today}&to=${today}&level=warn&provider=smtp&user=${ids.member}`);
  assert.ok(page.lines.length > 0 && page.lines.every((line: FixtureValue) => line.provider === 'smtp' && line.user_id === ids.member) && page.next === null);
  for (const day of ['../../etc/passwd', `${today}/../x`]) await call(admin, 'GET', `/api/admin/logs/app?from=${encodeURIComponent(day)}`, undefined, 400);
  assert.deepEqual((await call(admin, 'GET', '/api/admin/logs/app?from=2001-01-01&to=2001-01-02')).lines, []);
  await call(blair, 'GET', `/api/admin/logs/app?from=${today}`, undefined, 403);
  await call(blair, 'POST', '/api/files/tickets', { kind: 'app-log', id: today }, 403);
  await call(admin, 'POST', '/api/files/tickets', { kind: 'app-log', id: '..%2F..' }, 400);
  const ticket = await call(admin, 'POST', '/api/files/tickets', { kind: 'app-log', id: today });
  const download = await fetch(`${api.origin}${ticket.url}`);
  assert.equal(download.status, 200);
  // The whole day as it was when the ticket was used, though the file grows meanwhile.
  assert.ok((await download.text()).split('\n').filter(Boolean).every(line => JSON.parse(line).time));
  assert.equal((await fetch(`${api.origin}${ticket.url}`)).status, 410, 'single use');
  const [[downloaded]] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'logs.downloaded'");
  assert.deepEqual([downloaded.actor_id, json(downloaded.details)], [ids.admin, { day: today }]);

  // Debug ends 24 hours after it was switched on.
  const { saveLogSettings } = require('../dist/src/services/app-log') as typeof import('../src/services/app-log');
  await saveLogSettings(ids.admin, { level: 'debug' }, null, new Date(Date.now() - 25 * 3600000));
  assert.equal(debugOn(), false);
  assert.equal((await call(admin, 'GET', '/api/admin/logs')).settings.level, 'normal');
});
