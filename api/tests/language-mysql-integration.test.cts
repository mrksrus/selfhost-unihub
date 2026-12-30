import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
// The synthetic SMTP peer listens on loopback, which only a trusted host may reach.
process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { trySelfSigned, listen, smtpPeer } = require('./helpers/mail-peers.cts') as import('./helpers/mail-peers.cts').MailPeerHelpers;

// The server's language rule through the real request handler: refusals,
// pushes, mails and stored worker texts in the reader's language (their own
// choice; with 'auto' the page's, kept as the one last seen; else the
// installation's default), and the administrator's default.
test('the server answers, notifies and mails in each person\'s language', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const webPush = require('./helpers/web-push.cts');
  const originalSend = webPush.sendNotification;
  webPush.sendNotification = async () => ({ statusCode: 201 });
  t.after(() => { webPush.sendNotification = originalSend; });
  const pool = await withTestDatabase(t);
  const { clients, ids, password, api } = await seedPeople(t, pool);
  const { admin, manager: alex, member: blair, stranger: casey, revoked: drew } = clients;
  type Client = typeof blair;
  const lang = (language: string) => ({ 'accept-language': language });
  // A refusal with a value in it: "Invalid value for week_start".
  const refused = async (client: Client, headers: Record<string, string> = {}) => {
    const reply = await client.request('PUT', '/api/settings/values', { values: { week_start: 'never' } }, headers);
    assert.equal(reply.status, 400);
    assert.equal(reply.body.code, 'SETTING_INVALID', 'the code stays for programs');
    return reply.body.error;
  };
  const choose = async (client: Client, language: string) => assert.equal((await client.request('PUT', '/api/settings/values', { values: { language } })).status, 200);
  const seen = async (userId: string) => (await pool.query<RowDataPacket[]>("SELECT setting_value FROM user_settings WHERE user_id = ? AND setting_key = 'language_seen'", [userId]))[0][0]?.setting_value ?? null;
  const GERMAN = 'Ungültiger Wert für week_start', ENGLISH = 'Invalid value for week_start';

  await t.test('a refusal is in the person\'s own language, whatever the page sends', async () => {
    await choose(blair, 'de');
    await choose(alex, 'en');
    assert.equal(await refused(blair), GERMAN);
    assert.equal(await refused(blair, lang('en')), GERMAN, 'an own choice beats the page');
    assert.equal(await refused(alex, lang('de')), ENGLISH);
    const shape = await blair.request('PUT', '/api/settings/values', {});
    assert.deepEqual([shape.status, shape.body.error], [400, 'Erwartet { values: { ... } }']);
    // A field a refusal names is in the person's language too.
    const date = await blair.request('POST', '/api/contacts', { name: { given: 'A' }, birthday: '2023-02-29' });
    assert.deepEqual([date.status, date.body.error], [400, 'Geburtstag ist kein echtes Datum']);
    assert.equal(await seen(ids.member), null, 'an own choice keeps no device language');
    const signin = await api.client().request('POST', '/api/auth/signin', { email: 'blair@example.test', password, device: { key: crypto.randomBytes(32).toString('base64url'), kind: 'web' } });
    assert.equal(signin.body.language, 'de', 'a sign-in tells the page the person\'s own language');
  });

  await t.test('the names UniHub gives read in the reader\'s language; a name a person typed never does', async () => {
    // blair reads German and alex English (above).
    const shown = async (client: Client) => {
      const calendars = ((await client.request('GET', '/api/calendar/calendars')).body.calendars as FixtureValue[]).map(calendar => [calendar.name, calendar.account_display_name]);
      const [account] = (await client.request('GET', '/api/calendar/accounts')).body.accounts as FixtureValue[];
      return { calendars, account: account.display_name, book: ((await client.request('GET', '/api/address-books')).body.books as FixtureValue[])[0].name, accountId: account.id };
    };
    const german = await shown(blair);
    assert.deepEqual([german.calendars, german.account, german.book], [[['Standard', 'Lokaler Kalender']], 'Lokaler Kalender', 'Firma']);
    const english = await shown(alex);
    assert.deepEqual([english.calendars, english.account, english.book], [[['Default', 'Local Calendar']], 'Local Calendar', 'Company']);
    // A second calendar the person calls "Default" is their own word.
    assert.equal((await blair.request('POST', '/api/calendar/calendars', { account_id: german.accountId, name: 'Default' })).status, 200);
    assert.deepEqual((await shown(blair)).calendars.map(([name]: string[]) => name).sort(), ['Default', 'Standard']);
    const [stored] = await pool.query<RowDataPacket[]>('SELECT name FROM calendar_calendars WHERE user_id = ?', [ids.member]);
    assert.deepEqual(stored.map(row => row.name), ['Default', 'Default'], 'nothing stored changes');

    // Back from the bin and handed over, UniHub's calendar still reads in each reader's language; the person's own "Default" never does.
    const mine = async (client: Client) => ((await client.request('GET', '/api/calendar/calendars')).body.calendars as FixtureValue[]).map(calendar => [calendar.id, calendar.name]);
    const [builtIn] = (await mine(blair)).find(([, name]) => name === 'Standard')!;
    assert.equal((await blair.request('DELETE', `/api/calendar/calendars/${builtIn}`)).status, 200);
    const binned = ((await blair.request('GET', '/api/bin')).body.items as FixtureValue[]).find(item => item.item_type === 'calendar');
    assert.equal(binned.title, 'Standard');
    assert.equal((await blair.request('POST', `/api/bin/${binned.id}/restore`, {})).status, 200);
    assert.deepEqual((await mine(blair)).map(([, name]) => name).sort(), ['Default', 'Standard']);
    assert.equal((await blair.request('POST', `/api/calendar/calendars/${builtIn}/hand-over`, { to: ids.manager })).status, 200);
    assert.equal((await alex.request('POST', `/api/calendar/calendars/${builtIn}/hand-over/accept`)).status, 200);
    assert.deepEqual([(await mine(alex)).find(([id]) => id === builtIn)?.[1], (await mine(blair)).find(([id]) => id === builtIn)?.[1]], ['Default', 'Standard']);
  });

  await t.test('with "auto" the page\'s language applies and is kept as the one last seen; without one the last seen applies', async () => {
    assert.equal(await refused(casey, lang('de')), GERMAN);
    assert.equal(await seen(ids.stranger), 'de');
    assert.equal(await refused(casey), GERMAN, 'no page language: the last seen');
    assert.equal(await refused(casey, lang('de-AT')), GERMAN, 'only exactly en or de counts as the page\'s');
    const start = await casey.request('GET', '/api/start', undefined, lang('en'));
    assert.equal(start.status, 200);
    assert.equal(await seen(ids.stranger), 'en', 'the start answer keeps it too');
    assert.equal(await refused(casey), ENGLISH);
  });

  await t.test('signed out: the page\'s language, else the installation\'s default; nothing else of the header counts', async () => {
    const out = api.client();
    const unauthorized = async (headers: Record<string, string> = {}) => (await out.request('GET', '/api/start', undefined, headers)).body.error;
    assert.equal(await unauthorized(), 'Unauthorized');
    assert.equal(await unauthorized(lang('de')), 'Nicht angemeldet');
    assert.equal(await unauthorized(lang('de;q=0.9')), 'Nicht angemeldet');
    assert.equal((await out.request('GET', '/api/auth/signup-mode')).body.language, 'en');

    // Only an administrator with the server's settings sets the default; it is a security entry and no rule.
    const [[revision]] = await pool.query<RowDataPacket[]>("SELECT COALESCE(MAX(setting_value), '0') AS value FROM system_settings WHERE setting_key = 'policy_revision'");
    assert.equal((await blair.request('PUT', '/api/admin/settings/language', { language: 'de' })).status, 403);
    assert.equal((await admin.request('PUT', '/api/admin/settings/language', { language: 'fr' })).body.code, 'LANGUAGE_INVALID');
    assert.deepEqual((await admin.request('PUT', '/api/admin/settings/language', { language: 'de' })).body, { language: 'de' });
    assert.deepEqual((await admin.request('GET', '/api/admin/settings/language')).body, { language: 'de' });
    const [entries] = await pool.query<RowDataPacket[]>("SELECT actor_id, details FROM audit_log WHERE action = 'admin.default_language_changed'");
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actor_id, ids.admin);
    const [[after]] = await pool.query<RowDataPacket[]>("SELECT COALESCE(MAX(setting_value), '0') AS value FROM system_settings WHERE setting_key = 'policy_revision'");
    assert.equal(after.value, revision.value, 'no rules notice');
    const effective = (await blair.request('GET', '/api/policies/effective')).body as FixtureValue;
    assert.equal(effective.acknowledged_revision, effective.revision, 'no rules notice is due');

    assert.equal((await out.request('GET', '/api/auth/signup-mode')).body.language, 'de');
    assert.equal((await blair.request('GET', '/api/start')).body.default_language, 'de', 'a device that stays signed in learns it too');
    assert.equal(await unauthorized(), 'Nicht angemeldet');
    for (const header of ['fr', 'xx-garbage', 'de<script>', 'en de']) assert.equal(await unauthorized(lang(header)), 'Nicht angemeldet', header);
    assert.equal(await unauthorized(lang('en')), 'Unauthorized');
  });

  await t.test('without an own choice or a device seen, a person follows the installation\'s default', async () => {
    assert.equal(await refused(drew), GERMAN);
    assert.equal((await admin.request('PUT', '/api/admin/settings/language', { language: 'en' })).status, 200);
    assert.equal(await refused(drew), ENGLISH);
    await choose(drew, 'de');
    assert.equal(await refused(drew), GERMAN, 'an own choice beats the default');
  });

  await t.test('a stored worker sentence reads in each reader\'s language and stays English in its row', async () => {
    const sentence = 'The calendar server could not complete the request (503).';
    for (const userId of [ids.member, ids.manager]) {
      await pool.execute("INSERT INTO calendar_accounts (id, user_id, provider, display_name, sync_status, sync_error) VALUES (?, ?, 'caldav', 'Work', 'error', ?)", [crypto.randomUUID(), userId, sentence]);
    }
    const errorOf = async (client: Client) => ((await client.request('GET', '/api/calendar/accounts')).body.accounts as FixtureValue[]).find(account => account.display_name === 'Work').sync_error;
    assert.equal(await errorOf(blair), 'Der Kalenderserver konnte die Anfrage nicht abschließen (503).');
    assert.equal(await errorOf(alex), sentence);
    const [rows] = await pool.query<RowDataPacket[]>("SELECT sync_error FROM calendar_accounts WHERE display_name = 'Work'");
    assert.deepEqual(rows.map(row => row.sync_error), [sentence, sentence]);
  });

  await t.test('a notification is in the recipient\'s language at every level, the device\'s last seen language for "auto"', async () => {
    const notifications = require('../dist/src/services/notifications') as typeof import('../src/services/notifications');
    const { db } = require('../dist/src/state') as typeof import('../src/state');
    const endpoints = new Map<Client, string>();
    for (const [client, name] of [[blair, 'blair'], [alex, 'alex'], [casey, 'casey']] as const) {
      const ecdh = crypto.createECDH('prime256v1');
      const endpoint = `https://fcm.googleapis.com/fcm/send/language-${name}`;
      endpoints.set(client, endpoint);
      const subscribed = await client.request('POST', '/api/notifications/subscription', { subscription: { endpoint, keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
      assert.equal(subscribed.status, 200, JSON.stringify(subscribed.body));
    }
    const stored = async (userId: string, kind: string, sourceId: string | null = null) => {
      const [[event]] = await pool.query<RowDataPacket[]>('SELECT payload FROM notification_events WHERE user_id = ? AND kind = ? AND source_id <=> ?', [userId, kind, sourceId]);
      const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
      return [payload.title, payload.body];
    };
    // A kind with a fixed text.
    for (const client of [blair, alex]) assert.equal((await client.request('POST', '/api/notifications/test', { endpoint: endpoints.get(client) })).status, 200);
    assert.equal((await stored(ids.member, 'test'))[0], 'UniHub-Benachrichtigungen funktionieren');
    assert.equal((await stored(ids.manager, 'test'))[0], 'UniHub notifications are working');

    // A kind rendered from its source, at the full level and at the level without content.
    const event = (userId: string) => ({ id: crypto.randomUUID(), user_id: userId, calendar_id: null, title: 'Team lunch', start_time: new Date(), todo_status: 'none', is_visible: 1, is_todo_only: 0 });
    const announce = async (userId: string) => {
      const source = event(userId);
      await notifications.enqueueFromSource({ kind: 'calendar', userId, sourceId: source.id, dedupeKey: `calendar:${source.id}`, url: '/calendar', source }, db);
      return stored(userId, 'calendar', source.id);
    };
    assert.deepEqual(await announce(ids.member), ['Neuer Termin', 'Team lunch'], 'a name people gave stays as it is');
    assert.deepEqual(await announce(ids.manager), ['New Calendar Event', 'Team lunch']);
    assert.equal((await blair.request('PUT', '/api/settings/values', { values: { reminder_notification_detail: 'none' } })).status, 200);
    assert.deepEqual(await announce(ids.member), ['Neuer Termin', '']);

    // "auto": the language a device of the person last used.
    await casey.request('GET', '/api/start', undefined, lang('de'));
    assert.deepEqual(await announce(ids.stranger), ['Neuer Termin', 'Team lunch']);
  });

  await t.test('the reset mail goes in the person\'s language', async () => {
    const cert = trySelfSigned('localhost');
    if (!cert) { t.skip('openssl unavailable'); return; }
    const messages: string[] = [];
    const peer = await listen(smtpPeer(cert, [], { implicit: true, messages }));
    t.after(() => peer.close());
    const own = `https://${new URL(api.origin).host}`;
    const saved = await admin.request('PUT', '/api/admin/server-mail', { host: 'localhost', port: peer.port, security: 'tls', username: 'mailer', password: 'smtp-fixture-secret',
      from_address: 'unihub@example.test', from_name: 'Example Org', public_origin: own, current_password: password, trusted_fingerprint256: cert.fingerprint256 });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await admin.request('PUT', '/api/admin/policies', { values: { 'auth.password_reset_email': 'allowed' }, current_password: password })).status, 200);
    // Casey chose nothing; their device last used German.
    assert.equal((await api.client().request('POST', '/api/auth/password-reset/request', { email: 'casey@example.test' })).status, 200);
    for (let waited = 0; !messages.length; waited += 50) {
      if (waited > 10000) assert.fail('no mail arrived');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.match(messages[0], /^Subject: =\?UTF-8\?Q\?Setze_dein_UniHub-Passwort_zur=C3=BCck\?=|^Subject: Setze dein UniHub-Passwort zurück/m);
  });
});
