import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { startEwsFake } = require('./helpers/ews-fake.cts') as import('./helpers/ews-fake.cts').EwsFakeHelpers;
const { installMicrosoftFake, registerFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;
const { installGoogleFake, registerGoogle } = require('./helpers/google-fake.cts') as import('./helpers/google-fake.cts').GoogleFakeHelpers;
const { installCalDavFake, insertCalDavAccount } = require('./helpers/caldav-fake.cts');

// Turning on the Exchange calendar of a mail account through the real request
// handler, with a made-up Exchange on a real HTTPS socket: where the mailbox's
// password goes, what is stored and when, the calendar list (own and
// colleagues'), a refused login, and that Exchange's trouble stays its own.
test('Exchange calendars: the address checked first, the password\'s reach, colleagues\' calendars, a refused login, independence', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const { ids, clients, password } = await seedPeople(t, pool);
  const blair = clients.member, userId = ids.member;
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const calendarSync = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');
  const { setUserModules } = require('../dist/src/services/module-settings') as typeof import('../src/services/module-settings');
  const ews = await startEwsFake();
  t.after(ews.close);
  const original = ews.password;

  const call = async (method: string, url: string, body?: unknown, status = 200, client = blair): Promise<FixtureValue> => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const query = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const mailbox = async (address: string, provider = 'exchange', secret = encrypt(ews.password)) => {
    const id = crypto.randomUUID();
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, ?, ?, ?, 'localhost', 'localhost', ?)`, [id, userId, address, provider, provider === 'exchange' ? ews.login : address, secret]);
    return id;
  };
  const accountOf = async (mailId: string) => (await query('SELECT * FROM calendar_accounts WHERE mail_account_id = ?', [mailId]))[0];
  const calendarsOf = async (accountId: string) => (await query('SELECT name, read_only FROM calendar_calendars WHERE account_id = ? ORDER BY name', [accountId]))
    .map(row => [row.name, row.read_only]);
  const turnOn = (mailId: string, body: Record<string, unknown>, status = 200) => call('PUT', `/api/mail/accounts/${mailId}/calendar`, { enabled: true, ...body }, status);
  const sync = async (accountId: string) => (await call('POST', `/api/calendar/accounts/${accountId}/sync`, {})).result;
  const mailId = await mailbox(ews.login);

  await t.test('the address is checked before anything is stored; only ews_url makes a calendar Exchange', async () => {
    for (const [fault, code] of [[{ fault: 'html' }, 'EWS_NOT_EXCHANGE'], [{ redirect: { location: 'https://login.example.test/', signedIn: false } }, 'EWS_REDIRECT'],
      [{ auth: 'bearer' }, 'EWS_OAUTH_ONLY']] as const) {
      Object.assign(ews, fault);
      assert.equal((await turnOn(mailId, { ews_url: ews.address }, 409)).code, code);
      Object.assign(ews, { fault: null, redirect: null, auth: 'ntlm' });
    }
    assert.equal((await query('SELECT id FROM calendar_accounts WHERE user_id = ? AND provider <> \'local\'', [userId])).length, 0, 'nothing stored');
    await turnOn(mailId, { ews_url: ews.address, caldav_url: ews.address }, 400);
    await turnOn(mailId, { shared: ['sam@exchange.example.test'] }, 400);
    const microsoftMail = await mailbox('pat@contoso.example.test', 'microsoft', encrypt('a-refresh-token'));
    ews.requests = [];
    await turnOn(microsoftMail, { ews_url: ews.address }, 400);
    assert.equal(ews.requests.length, 0);

    // A bare host and port gets Exchange's usual path; the folder in Deleted Items is left out.
    const on = (await turnOn(mailId, { ews_url: `localhost:${new URL(ews.origin).port}` })).calendar;
    assert.deepEqual([on.account.provider, on.account.base_url, on.account.provider_config.server.source], ['ews', ews.address, 'manual']);
    assert.deepEqual(await calendarsOf(on.account.id), [['Calendar', 0], ['Team', 0]]);
    assert.ok(ews.requests.every(request => request.auth !== 'refused'));
    assert.equal((await query('SELECT encrypted_password FROM calendar_accounts WHERE id = ?', [on.account.id]))[0].encrypted_password, null, 'no copy of the password');

    // Deleted in Outlook: in Deleted Items with its id, then gone; nothing else is removed.
    ews.folders.find(folder => folder.id === 'own-team')!.deleted = true;
    assert.equal((await sync(on.account.id)).ok, true);
    assert.deepEqual(await calendarsOf(on.account.id), [['Calendar', 0]]);
    ews.folders.find(folder => folder.id === 'own-team')!.deleted = false;
    await sync(on.account.id);
    assert.deepEqual(await calendarsOf(on.account.id), [['Calendar', 0], ['Team', 0]]);
  });

  await t.test('a colleague\'s calendar by address, read-only by its rights, refusals worded, removed again', async () => {
    const accountId = (await accountOf(mailId)).id;
    ews.colleagues.set('sam@exchange.example.test', { id: 'sam-calendar', name: 'Calendar', write: false });
    ews.colleagues.set('rory@exchange.example.test', { id: 'rory-calendar', name: 'Calendar', read: false, write: false });
    ews.colleagues.set('casey@exchange.example.test', 'ErrorAccessDenied');
    ews.colleagues.set('blair.alias@exchange.example.test', { id: 'own-calendar', name: 'Calendar' });
    await turnOn(mailId, { shared: ['Sam@Exchange.example.test'] });
    await sync(accountId);
    assert.deepEqual(await calendarsOf(accountId), [['Calendar', 0], ['Calendar (sam@exchange.example.test)', 1], ['Team', 0]]);
    assert.ok(ews.requests.some(request => request.body.includes('<t:EmailAddress>sam@exchange.example.test</t:EmailAddress>')));
    for (const [address, reason] of [['casey', 'has not shared a calendar with you'], ['rory', 'shares only free and busy times'], ['nobody', 'has no mailbox on this Exchange server'], ['blair.alias', 'is this mailbox\'s own calendar']]) {
      const refused = await turnOn(mailId, { shared: ['sam@exchange.example.test', `${address}@exchange.example.test`] }, 409);
      assert.deepEqual([refused.code, refused.error], ['EWS_SHARED_REFUSED', `${address}@exchange.example.test ${reason}.`]);
      assert.ok(!JSON.stringify(refused).includes('Refused for'), 'Exchange\'s own text is never passed on');
    }
    const { provider_config: config } = await accountOf(mailId);
    assert.deepEqual((typeof config === 'string' ? JSON.parse(config) : config).shared, [{ address: 'sam@exchange.example.test', id: 'sam-calendar' }]);
    assert.equal((await sync(accountId)).ok, true);
    assert.equal((await calendarsOf(accountId)).length, 3);
    // A second address of the same mailbox adds its calendar once.
    ews.colleagues.set('sam.lee@exchange.example.test', { id: 'sam-calendar', name: 'Calendar', write: false });
    await turnOn(mailId, { shared: ['sam@exchange.example.test', 'sam.lee@exchange.example.test'] });
    assert.equal((await sync(accountId)).ok, true);
    assert.equal((await calendarsOf(accountId)).length, 3);
    await turnOn(mailId, { shared: [] });
    assert.deepEqual(await calendarsOf(accountId), [['Calendar', 0], ['Team', 0]]);
    // A sync that listed Sam's calendar before Sam was removed does not add it back.
    const adapter = require('../dist/src/services/calendar-ews') as typeof import('../src/services/calendar-ews');
    const login = { ews: ews.address, username: ews.login, password: ews.password };
    const [account] = await query('SELECT * FROM calendar_accounts WHERE id = ?', [accountId]);
    await calendarSync.reconcileCalendarList(account as FixtureValue, await adapter.listCalendars(login, [{ address: 'sam@exchange.example.test', id: 'sam-calendar' }]), login);
    // Joins the sync the change started, so none is left running into the next case.
    assert.equal((await sync(accountId)).ok, true);
    assert.deepEqual(await calendarsOf(accountId), [['Calendar', 0], ['Team', 0]]);
  });

  await t.test('a wrong password: one sign-in, the message, six hours, nothing paused; a saved password syncs at once', async () => {
    const accountId = (await accountOf(mailId)).id;
    ews.password = 'changed-at-the-company';
    ews.requests = [];
    assert.equal((await sync(accountId)).ok, false);
    assert.deepEqual(ews.requests.map(request => request.auth), ['anonymous', 'negotiate', 'refused'], 'one sign-in, no second method');
    const [refused] = await query(`SELECT sync_status, sync_error, is_active, TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), next_sync_at) AS wait
      FROM calendar_accounts WHERE id = ?`, [accountId]);
    assert.deepEqual([refused.sync_status, refused.sync_error, refused.is_active], ['error', 'Exchange rejected the login. Update the password of the mail account.', 1]);
    assert.ok(Number(refused.wait) >= 6 * 60 - 2, `waits six hours, not ${refused.wait} minutes`);
    assert.equal((await query('SELECT is_active FROM mail_accounts WHERE id = ?', [mailId]))[0].is_active, 1);

    await pool.execute('UPDATE mail_accounts SET encrypted_password = ? WHERE id = ?', [encrypt('changed-at-the-company'), mailId]);
    await calendarSync.syncLinkedCalendars(userId, mailId);
    for (let i = 0; i < 100 && (await accountOf(mailId)).sync_status !== 'ok'; i += 1) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal((await accountOf(mailId)).sync_status, 'ok');

    ews.fault = 'expired';
    assert.equal((await sync(accountId)).ok, false);
    assert.equal((await accountOf(mailId)).sync_error, 'Your Exchange password has expired. Change it in Outlook on the web, then enter it in the mail account.');
    ews.fault = null;
    ews.password = original;
    await pool.execute('UPDATE mail_accounts SET encrypted_password = ? WHERE id = ?', [encrypt(original), mailId]);
  });

  await t.test('an Exchange calendar linked to a Microsoft or Google mailbox gets nothing and pauses', async () => {
    for (const [address, provider] of [['quinn@contoso.example.test', 'microsoft'], ['quinn@gmail.example.test', 'google']]) {
      const linked = await mailbox(address, provider, encrypt('a-refresh-token'));
      const accountId = crypto.randomUUID();
      await pool.execute(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, base_url, provider_config, is_active, mail_account_id)
        VALUES (?, ?, 'ews', ?, ?, '{"mailLinked":true}', TRUE, ?)`, [accountId, userId, address, ews.address, linked]);
      ews.requests = [];
      assert.deepEqual(await sync(accountId), { skipped: true, reason: 'mail-unlinked' });
      assert.equal((await query('SELECT sync_status FROM calendar_accounts WHERE id = ?', [accountId]))[0].sync_status, 'paused');
      assert.equal(ews.requests.length, 0, 'not even the question for the methods');
    }
  });

  await t.test('Calendar\'s gates and the policies on the mail route', async () => {
    const fresh = await mailbox('drew@exchange.example.test');
    ews.requests = [];
    await setUserModules(userId, { modules: { calendar: { enabled: false } } });
    assert.equal((await turnOn(fresh, { ews_url: ews.address }, 409)).code, 'CALENDAR_MODULE_DISABLED');
    await setUserModules(userId, { modules: { calendar: { enabled: true } } });
    const restoreId = crypto.randomUUID();
    await pool.execute("INSERT INTO backup_restore_jobs (id, user_id, status, requested_sections) VALUES (?, ?, 'running', '[\"calendar\"]')", [restoreId, userId]);
    assert.equal((await turnOn(fresh, { ews_url: ews.address }, 409)).code, 'CALENDAR_RESTORING');
    await pool.execute('DELETE FROM backup_restore_jobs WHERE id = ?', [restoreId]);
    assert.equal(ews.requests.length, 0);

    const setPolicies = (values: Record<string, unknown>) => call('PUT', '/api/admin/policies', { values, current_password: password }, 200, clients.admin);
    const forbids = (reply: FixtureValue, policy: string) => assert.deepEqual([reply.code, reply.details?.policy], ['POLICY_FORBIDS', policy]);
    await setPolicies({ 'accounts.add': 'forbidden' });
    forbids(await turnOn(fresh, { ews_url: ews.address }, 403), 'accounts.add');
    await setPolicies({ 'accounts.add': 'allowed', 'accounts.remove': 'forbidden' });
    const first = (await turnOn(fresh, { ews_url: ews.address })).calendar.account.id;
    forbids(await turnOn(fresh, { ews_url: `${ews.origin}/EWS/Exchange.asmx?second` }, 403), 'accounts.remove');
    await setPolicies({ 'accounts.remove': 'allowed' });
    const second = (await turnOn(fresh, { ews_url: `${ews.origin}/EWS/Exchange.asmx?second` })).calendar.account;
    assert.notEqual(second.id, first);
    assert.equal((await query('SELECT id FROM calendar_accounts WHERE id = ?', [first])).length, 0, 'the older calendar is replaced');
    assert.equal(ews.requests.length > 0, true);
  });

  await t.test('Exchange down or refusing changes nothing for Microsoft 365, Google and CalDAV of the same person', async () => {
    const ms = installMicrosoftFake(require('../dist/src/services/microsoft-oauth'));
    t.after(ms.restore);
    await registerFake(require('../dist/src/services/microsoft-oauth'));
    const googleOauth = require('../dist/src/services/google-oauth') as FixtureValue;
    const google = installGoogleFake(googleOauth);
    t.after(google.restore);
    await registerGoogle(googleOauth);
    const caldavService = require('../dist/src/services/caldav') as FixtureValue;
    const saved = Object.fromEntries(['listCalendars', 'listCalendarObjects', 'fetchCalendarObjects', 'resourceGone', 'getCalendarObject', 'putCalendarObject', 'deleteCalendarObject']
      .map(name => [name, caldavService[name]]));
    t.after(() => Object.assign(caldavService, saved));
    installCalDavFake(caldavService);

    const microsoftMail = await mailbox('blair@contoso.example.test', 'microsoft', encrypt(ms.grant('blair@contoso.example.test')));
    ms.graph.calendar('Calendar', { owner: { name: 'Blair', address: 'blair@contoso.example.test' } });
    const graphAccount = (await turnOn(microsoftMail, {})).calendar.account.id;
    const googleMail = await mailbox('blair@gmail.example.test', 'google', encrypt(google.grant('blair@gmail.example.test')));
    const googleAccount = crypto.randomUUID(), home = `${googleOauth.ENDPOINTS.caldav}/caldav/v2/blair%40gmail.example.test/user/`;
    await pool.execute(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, base_url, provider_config, is_active, mail_account_id)
      VALUES (?, ?, 'caldav', 'blair@gmail.example.test', ?, ?, TRUE, ?)`, [googleAccount, userId, home, JSON.stringify({ server: { url: home, source: 'google', label: 'Google' }, mailLinked: true }), googleMail]);
    const caldavAccount = crypto.randomUUID();
    await insertCalDavAccount(pool, encrypt, userId, caldavAccount);
    const exchangeAccount = (await accountOf(mailId)).id;

    for (const trouble of ['refusing', 'down']) {
      if (trouble === 'refusing') ews.auth = 'negotiate';
      else await ews.close();
      assert.equal((await sync(exchangeAccount)).ok, false, trouble);
      for (const accountId of [graphAccount, googleAccount, caldavAccount]) assert.equal((await sync(accountId)).ok, true, `${trouble}: ${accountId}`);
    }
    const states = await query('SELECT provider, sync_status FROM calendar_accounts WHERE id IN (?, ?, ?, ?) ORDER BY provider', [graphAccount, googleAccount, caldavAccount, exchangeAccount]);
    assert.deepEqual(states.map(row => [row.provider, row.sync_status]), [['caldav', 'ok'], ['caldav', 'ok'], ['ews', 'error'], ['graph', 'ok']]);
  });
});
