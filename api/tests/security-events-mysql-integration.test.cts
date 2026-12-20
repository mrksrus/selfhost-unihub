import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
// The test server is on loopback, which the resolver trusts: X-Forwarded-For names the visitor.
process.env.TRUST_PROXY_HEADERS = 'true';
process.env.ENCRYPTION_KEY ||= 'security-events-test-encryption-key';
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople, PEOPLE } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

const key = () => crypto.randomBytes(32).toString('base64url');
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0';
const APP = 'Mozilla/5.0 (Linux; Android 16) UniHubAndroid/0.41.0 (41000) UniHubBridge/9';
const from = (ip: string, agent = FIREFOX) => ({ 'x-forwarded-for': ip, 'user-agent': agent });
const json = (value: unknown) => typeof value === 'string' ? JSON.parse(value) : value;

// What the request boundary and the sign-in paths record: the
// sign-in with its device and network tags, failures (an unknown address
// only as a keyed hash), a spent budget once, refused requests, and nothing
// for an expired session; public routes write at most 30 entries per
// address in 15 minutes. Trusted proxies saved in Admin change the resolved
// address at once; old addresses are erased after the administrator's period.
test('security events: sign-ins and failures are recorded with origin and bounds; proxies and erasure', { skip: !process.env.MYSQL_TEST_HOST, timeout: 600000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => lines.push(line)));
  const pool = await withTestDatabase(t);
  const { ids, clients, password, api } = await seedPeople(t, pool);
  const entries = async (action: string) => (await pool.query<RowDataPacket[]>(`SELECT id, actor_id, target_user_id, ip_address, device_id, user_agent, source, details
    FROM audit_log WHERE action = ? ORDER BY created_at, id`, [action]))[0].map(row => ({ ...row, details: json(row.details) }) as FixtureValue);
  const signIn = (client: FixtureValue, email: string, ip: string, device = key(), pass = password, agent = FIREFOX) =>
    client.request('POST', '/api/auth/signin', { email, password: pass, device: { key: device, kind: 'web' } }, from(ip, agent));

  // A sign-in names its device, user agent and source, and whether the device and the network are new.
  const browser = api.client();
  const browserKey = key();
  assert.equal((await signIn(browser, PEOPLE.member.email, '203.0.113.7', browserKey)).status, 200);
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '203.0.113.8', browserKey)).status, 200);
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '198.51.100.4', browserKey)).status, 200);
  const blair = (await entries('auth.signin')).filter(row => row.target_user_id === ids.member);
  assert.deepEqual(blair.map(row => [row.ip_address, row.details.new_device, row.details.new_network]),
    [['127.0.0.1', true, true], ['203.0.113.7', true, true], ['203.0.113.8', false, false], ['198.51.100.4', false, true]]);
  assert.equal(new Set(blair.slice(1).map(row => row.device_id)).size, 1, 'one device for one key');
  assert.deepEqual([blair[1].source, blair[1].user_agent], ['web', FIREFOX]);
  const [networks] = await pool.query<RowDataPacket[]>('SELECT network, sign_ins FROM sign_in_networks WHERE user_id = ? ORDER BY network', [ids.member]);
  assert.deepEqual(networks.map(row => [row.network, row.sign_ins]), [['127.0.0.0/24', 1], ['198.51.100.0/24', 1], ['203.0.113.0/24', 2]]);
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '203.0.113.9', key(), password, APP)).status, 200);
  assert.equal((await entries('auth.signin')).at(-1)!.source, 'android');
  // The events list filters by where a request came from, and rejects what is no source.
  const fromApp = await clients.admin.request('GET', '/api/admin/audit?source=android');
  assert.deepEqual([fromApp.status, (fromApp.body.entries as FixtureValue[]).map(entry => [entry.action, entry.source, entry.label])], [200, [['auth.signin', 'android', null]]]);
  assert.equal((await clients.admin.request('GET', '/api/admin/audit?source=Not%20one')).status, 400);

  // An unknown address is kept as its keyed hash, never as typed: it may be a password in the wrong field.
  const typed = 'Typed-Secret-Not-An-Address@example.test';
  assert.equal((await signIn(api.client(), typed, '192.0.2.20')).status, 401);
  const [unknown] = (await entries('auth.signin_failed')).filter(row => row.ip_address === '192.0.2.20');
  const { identityHash } = require('../dist/src/security/login-limits') as typeof import('../src/security/login-limits');
  assert.deepEqual([unknown.target_user_id, unknown.details], [null, { unknown: true, email_hash: identityHash(typed.toLowerCase()) }]);
  const [[everywhere]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM audit_log WHERE LOWER(CONCAT_WS(\'|\', details, user_agent, ip_address)) LIKE ?', [`%${typed.toLowerCase()}%`]);
  assert.equal(Number(everywhere.n), 0);
  assert.ok(!lines.some(line => line.toLowerCase().includes(typed.toLowerCase())), 'nor in the log');

  // A wrong second factor.
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const erin = crypto.randomUUID();
  const [[hash]] = await pool.query<RowDataPacket[]>('SELECT password_hash FROM users WHERE id = ?', [ids.member]);
  await pool.execute("INSERT INTO users (id, email, password_hash, role, is_active, two_factor_enabled, encrypted_two_factor_secret) VALUES (?, 'erin@example.test', ?, 'user', TRUE, TRUE, ?)",
    [erin, hash.password_hash, encrypt('JBSWY3DPEHPK3PXP')]);
  const second = api.client();
  const challenge = (await signIn(second, 'erin@example.test', '192.0.2.30')).body.challengeToken;
  const wrongCode = await second.request('POST', '/api/auth/2fa/login', { challenge_token: challenge, code: '000000' }, from('192.0.2.30'));
  assert.equal(wrongCode.status, 401);
  assert.deepEqual((await entries('auth.two_factor_failed')).map(row => [row.target_user_id, row.ip_address]), [[erin, '192.0.2.30']]);

  // A spent budget is one entry per window, on the account.
  const guesses = [];
  for (let index = 0; index < 12; index++) guesses.push((await signIn(api.client(), PEOPLE.stranger.email, '192.0.2.40', key(), 'wrong-password')).status);
  // The fixture's own sign-in took the first of the account's ten attempts.
  assert.deepEqual(guesses, [...Array(9).fill(401), 429, 429, 429]);
  assert.deepEqual((await entries('auth.limit_hit')).map(row => [row.target_user_id, row.details.scope]), [[ids.stranger, 'password']]);

  // Refused requests: a missing CSRF token, an administrator's route.
  const raw = await fetch(`${api.origin}/api/contacts`, { method: 'POST', headers: { cookie: clients.member.cookie(), 'content-type': 'application/json', ...from('192.0.2.50') }, body: '{}' });
  assert.equal(raw.status, 403);
  assert.equal((await clients.member.request('GET', '/api/admin/security', undefined, from('192.0.2.50'))).status, 403);
  assert.deepEqual((await entries('request.csrf_refused')).map(row => [row.actor_id, row.details.route, row.ip_address]), [[ids.member, 'POST /api/contacts', '192.0.2.50']]);
  assert.deepEqual((await entries('request.admin_refused')).map(row => [row.actor_id, row.details.route]), [[ids.member, 'GET /api/admin/security']]);

  // An expired session writes nothing.
  const [[before]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM audit_log');
  await pool.execute('UPDATE sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE user_id = ?', [ids.revoked]);
  assert.equal((await clients.revoked.request('GET', '/api/auth/sessions')).status, 401);
  const [[after]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM audit_log');
  assert.equal(Number(after.n), Number(before.n));

  // A public route writes at most 30 entries per address in 15 minutes.
  for (let index = 0; index < 35; index++) assert.equal((await signIn(api.client(), `nobody-${index}@example.test`, '192.0.2.99')).status, 401);
  const [[capped]] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM audit_log WHERE ip_address = '192.0.2.99'");
  assert.equal(Number(capped.n), 30);

  // Trusted proxies: an outer proxy that is not trusted is what UniHub sees; saving it in Admin trusts it at once.
  const admin = clients.admin;
  const behind = { 'x-forwarded-for': '203.0.113.50, 10.20.0.5' };
  const summary = async (query = '') => (await admin.request('GET', `/api/admin/security${query}`, undefined, behind)).body as FixtureValue;
  const seen = await summary('?proxies=10.20.0.0/24');
  assert.deepEqual([seen.proxies.resolved, seen.proxies.hops, seen.proxies.saved, seen.proxies.preview],
    ['10.20.0.5', [{ address: '203.0.113.50', trusted: false }, { address: '10.20.0.5', trusted: false }], null, '203.0.113.50']);
  const save = (body: FixtureValue) => admin.request('PUT', '/api/admin/security/trusted-proxies', body);
  assert.equal((await save({ proxies: ['10.20.0.0/24'] })).body.code, 'ADMIN_PASSWORD_REQUIRED');
  assert.equal((await save({ proxies: ['10.0.0.0/7'], current_password: password })).body.code, 'TRUSTED_PROXIES_INVALID');
  assert.equal((await save({ proxies: ['2001:db8::/31'], current_password: password })).body.code, 'TRUSTED_PROXIES_INVALID');
  assert.equal((await save({ proxies: ['proxy.example.test'], current_password: password })).body.code, 'TRUSTED_PROXIES_INVALID');
  assert.equal((await clients.member.request('PUT', '/api/admin/security/trusted-proxies', { proxies: ['10.20.0.0/24'], current_password: password })).status, 403);
  const saved = await save({ proxies: ['10.20.0.0/24'], current_password: password });
  assert.equal(saved.status, 200);
  // Loopback (the image's own Nginx) stays trusted, so the chain is followed to the visitor.
  assert.deepEqual([(await summary()).proxies.resolved, (await summary()).proxies.saved], ['203.0.113.50', ['10.20.0.0/24']]);
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '203.0.113.50, 10.20.0.5')).status, 200);
  assert.equal((await entries('auth.signin')).at(-1)!.ip_address, '203.0.113.50', 'sign-ins see the visitor too');
  assert.equal((await save({ proxies: null, current_password: password })).status, 200);
  assert.equal((await summary()).proxies.resolved, '10.20.0.5', 'back to the installation\'s value');
  assert.deepEqual((await entries('security.trusted_proxies_changed')).map(row => [row.actor_id, row.details.proxies]), [[ids.admin, '10.20.0.0/24'], [ids.admin, null]]);

  // Erasure: past the period the address, user agent and hashed address go, the entry stays.
  const settings = require('../dist/src/services/security-settings') as typeof import('../src/services/security-settings');
  await pool.execute('UPDATE audit_log SET created_at = UTC_TIMESTAMP() - INTERVAL 100 DAY WHERE id = ? OR id = ?', [unknown.id, blair[1].id]);
  await pool.execute("UPDATE sign_in_networks SET last_seen_at = UTC_TIMESTAMP() - INTERVAL 100 DAY WHERE network = '198.51.100.0/24'");
  await pool.execute(`INSERT INTO activity_log (owner_id, actor_id, source, ip_address, device_id, module, action, item_type, created_at)
    VALUES (?, ?, 'web', '203.0.113.7', ?, 'mail', 'moved', 'email', UTC_TIMESTAMP() - INTERVAL 100 DAY)`, [ids.member, ids.member, blair[1].device_id]);
  const oldFinding = 'f0000000-0000-4000-8000-000000000001';
  await pool.execute(`INSERT INTO security_findings (id, rule, dedupe_key, network, created_at) VALUES (?, 'attack.network', 'attack.network:203.0.113.0/24:old', '203.0.113.0/24', UTC_TIMESTAMP() - INTERVAL 100 DAY),
    (UUID(), 'attack.network', 'older', NULL, UTC_TIMESTAMP() - INTERVAL 400 DAY)`, [oldFinding]);
  assert.ok(await settings.eraseOldAddresses() > 0);
  const [[erasedUnknown]] = await pool.query<RowDataPacket[]>('SELECT ip_address, user_agent, details FROM audit_log WHERE id = ?', [unknown.id]);
  assert.deepEqual([erasedUnknown.ip_address, erasedUnknown.user_agent, json(erasedUnknown.details)], [null, null, { unknown: true }]);
  const [[erasedSignIn]] = await pool.query<RowDataPacket[]>('SELECT ip_address, user_agent, device_id FROM audit_log WHERE id = ?', [blair[1].id]);
  assert.deepEqual([erasedSignIn.ip_address, erasedSignIn.user_agent, erasedSignIn.device_id], [null, null, blair[1].device_id]);
  const [[activity]] = await pool.query<RowDataPacket[]>('SELECT ip_address, device_id FROM activity_log');
  assert.deepEqual([activity.ip_address, activity.device_id], [null, null]);
  const [findings] = await pool.query<RowDataPacket[]>("SELECT id, dedupe_key, network FROM security_findings WHERE id = ? OR dedupe_key = 'older'", [oldFinding]);
  assert.deepEqual(findings.map(row => [row.dedupe_key, row.network]), [[`attack.network:${oldFinding}`, null]],
    'a finding is kept a year, its network (also inside its key) for the period');
  const [left] = await pool.query<RowDataPacket[]>('SELECT network FROM sign_in_networks WHERE user_id = ? ORDER BY network', [ids.member]);
  assert.ok(!left.some(row => row.network === '198.51.100.0/24'), 'a network not seen for the period goes');
  const [[recent]] = await pool.query<RowDataPacket[]>('SELECT ip_address FROM audit_log WHERE id = ?', [blair[2].id]);
  assert.equal(recent.ip_address, '203.0.113.8', 'newer entries keep theirs');
  // A shorter period erases more at the next run.
  await pool.execute('UPDATE audit_log SET created_at = UTC_TIMESTAMP() - INTERVAL 40 DAY WHERE id = ?', [blair[2].id]);
  assert.equal((await admin.request('PUT', '/api/admin/security/settings', { ip_retention_days: 45 })).body.code, 'SECURITY_SETTINGS_INVALID');
  assert.equal((await admin.request('PUT', '/api/admin/security/settings', { ip_retention_days: 30 })).status, 200);
  await settings.eraseOldAddresses();
  const [[shorter]] = await pool.query<RowDataPacket[]>('SELECT ip_address FROM audit_log WHERE id = ?', [blair[2].id]);
  assert.equal(shorter.ip_address, null);
  assert.deepEqual((await entries('security.settings_changed')).map(row => row.details.changed), ['ip_retention_days']);
});
