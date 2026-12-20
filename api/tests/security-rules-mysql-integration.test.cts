import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
// The test server is on loopback, which the resolver trusts: X-Forwarded-For names the visitor.
process.env.TRUST_PROXY_HEADERS = 'true';
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople, PEOPLE } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

const key = () => crypto.randomBytes(32).toString('base64url');
const from = (ip: string) => ({ 'x-forwarded-for': ip, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0' });

// The rules pass over what the sign-in paths recorded, and the
// review: a member's new device is told to them, an administrator's to the
// administrators too; known networks, Allowed labels, the quiet days and the
// switches keep it quiet; a Flag label, attacks, a guessed password and
// sensitive changes on an administrator flag. A pass run twice makes one
// finding and one notice. Fine remembers the network, End it signs the
// device out with the password, Acknowledge clears the count for every
// administrator, and "That wasn't me" reaches only one's own sign-in.
test('security rules flag, tell and are reviewed', { skip: !process.env.MYSQL_TEST_HOST, timeout: 900000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const { ids, clients, password, api } = await seedPeople(t, pool);
  const { runSecurityRules } = require('../dist/src/services/security-rules') as typeof import('../src/services/security-rules');
  const admin = clients.admin;
  const signIn = (client: FixtureValue, email: string, ip: string, device = key(), pass = password) =>
    client.request('POST', '/api/auth/signin', { email, password: pass, device: { key: device, kind: 'web' } }, from(ip));
  const browser = async (email: string, ip: string) => {
    const client = api.client();
    assert.equal((await signIn(client, email, ip)).status, 200, `${email} signs in from ${ip}`);
    return client;
  };
  const findings = async () => (await pool.query<RowDataPacket[]>('SELECT id, rule, user_id, device_id, network, state, hits FROM security_findings ORDER BY created_at, dedupe_key'))[0];
  const rulesOf = async () => (await findings()).map(row => [row.rule, row.user_id, row.state]);
  const notices = async (kind: string) => (await pool.query<RowDataPacket[]>('SELECT user_id, payload FROM notification_events WHERE kind = ? ORDER BY created_at', [kind]))[0]
    .map(row => [row.user_id, (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload).body]);
  // Every person's devices can be reached, so notices are queued.
  await pool.execute(`INSERT INTO push_subscriptions (id, user_id, session_id, device_id, endpoint, endpoint_hash, p256dh, auth)
    SELECT UUID(), s.user_id, s.id, s.device_id, CONCAT('https://push.example.test/', s.id), SHA2(s.id, 256), 'synthetic', 'synthetic' FROM sessions s`);

  // Everyone's first sign-in (the fixture) is a first device: nothing is flagged.
  assert.equal(await runSecurityRules(), 0);

  // A member on a new device: flagged, told to them, not to the administrators; a second pass changes nothing.
  const blairNew = await browser(PEOPLE.member.email, '203.0.113.7');
  await runSecurityRules();
  await runSecurityRules();
  assert.deepEqual(await rulesOf(), [['new-device', ids.member, 'open']]);
  assert.deepEqual(await notices('new-sign-in'), [[ids.member, 'Firefox on Windows signed in. Was it you?']]);
  assert.deepEqual(await notices('security-finding'), []);
  // Recent sign-ins: the new device can be reported from her first one, not from itself.
  const signIns = (await clients.member.request('GET', '/api/auth/sign-ins')).body.entries as FixtureValue[];
  assert.deepEqual(signIns.map(entry => [entry.kind, entry.ip_address, entry.this_device, entry.new_device, entry.can_report]).sort(),
    [['signin', '127.0.0.1', true, true, false], ['signin', '203.0.113.7', false, true, true]]);
  const start = (await clients.member.request('GET', '/api/start')).body.security as FixtureValue;
  assert.deepEqual([start.new_sign_ins.count, start.findings], [1, null]);

  // Another new browser, then the same one from another network: a known device, listed, not flagged.
  const blairKey = key();
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '198.51.100.9', blairKey)).status, 200);
  await runSecurityRules();
  const second = (await findings()).length;
  assert.equal(second, 2);
  assert.equal((await signIn(api.client(), PEOPLE.member.email, '192.0.2.200', blairKey)).status, 200);
  await runSecurityRules();
  assert.equal((await findings()).length, second);
  // A new person's first sign-in is not flagged either.
  await pool.execute("INSERT INTO users (id, email, password_hash, full_name) SELECT UUID(), 'frank@example.test', password_hash, 'Frank New' FROM users WHERE id = ?", [ids.member]);
  await browser('frank@example.test', '198.51.100.40');
  await runSecurityRules();
  assert.equal((await findings()).length, second);

  // Fine remembers the network: Blair's next new device there is quiet.
  const blairFinding = (await findings()).find(row => row.network === '203.0.113.0/24')!;
  assert.equal((await clients.member.request('POST', `/api/admin/security/findings/${blairFinding.id}/review`, { decision: 'fine' })).status, 403);
  const fine: FixtureValue = await admin.request('POST', `/api/admin/security/findings/${blairFinding.id}/review`, { decision: 'fine' });
  assert.deepEqual([fine.body.finding.state, fine.body.finding.reviewed_by.id], ['fine', ids.admin]);
  assert.equal((await admin.request('POST', `/api/admin/security/findings/${blairFinding.id}/review`, { decision: 'fine' })).body.code, 'FINDING_REVIEWED');
  const [[known]] = await pool.query<RowDataPacket[]>("SELECT known, known_by FROM sign_in_networks WHERE user_id = ? AND network = '203.0.113.0/24'", [ids.member]);
  assert.deepEqual([Number(known.known), known.known_by], [1, ids.admin]);
  await browser(PEOPLE.member.email, '203.0.113.20');
  await runSecurityRules();
  assert.equal((await findings()).length, second);

  // An administrator's new device: the administrators are told as well.
  await browser(PEOPLE.admin.email, '198.51.100.30');
  await runSecurityRules();
  const adminFinding = (await findings()).find(row => row.user_id === ids.admin)!;
  assert.equal(adminFinding.rule, 'new-device');
  assert.deepEqual(await notices('security-finding'), [[ids.admin, 'Ada Admin']]);
  assert.ok((await notices('new-sign-in')).some(([user]) => user === ids.admin));

  // End it: the password, then that browser is signed out.
  const casey = await browser(PEOPLE.stranger.email, '192.0.2.77');
  await runSecurityRules();
  const caseyFinding = (await findings()).find(row => row.user_id === ids.stranger)!;
  const end = (body: FixtureValue) => admin.request('POST', `/api/admin/security/findings/${caseyFinding.id}/review`, body);
  assert.equal((await end({ decision: 'end' })).body.code, 'ADMIN_PASSWORD_REQUIRED');
  assert.equal((await casey.request('GET', '/api/auth/me')).status, 200);
  const ended: FixtureValue = await end({ decision: 'end', current_password: password });
  assert.deepEqual([ended.status, ended.body.finding.state], [200, 'ended']);
  assert.equal((await casey.request('GET', '/api/auth/me')).status, 401);
  assert.equal((await clients.stranger.request('GET', '/api/auth/me')).status, 200, 'the other devices stay');

  // Labels: Allowed is never flagged, Flag always is.
  const label = (name: string, body: FixtureValue) => admin.request('PUT', `/api/admin/security/labels/${encodeURIComponent(name)}`, body);
  assert.equal((await clients.member.request('PUT', '/api/admin/security/labels/Office', { mode: 'allowed', text: '100.64.9.0/24' })).status, 403);
  assert.deepEqual((await label('Office VPN', { mode: 'allowed', text: '# exits\n100.64.9.0/24\nnot an address' })).body.skipped_lines, [3]);
  assert.equal((await label('Bad hosting', { mode: 'flag', text: '198.18.0.0/24' })).status, 200);
  const seenBefore = new Set((await findings()).map(row => row.id));
  const before = seenBefore.size;
  await browser(PEOPLE.manager.email, '100.64.9.10');
  await runSecurityRules();
  assert.equal((await findings()).length, before, 'an Allowed network is quiet');
  assert.equal(((await clients.manager.request('GET', '/api/start')).body.security as FixtureValue).new_sign_ins.count, 0, 'the bell only counts what the person was told of');
  await browser(PEOPLE.revoked.email, '198.18.0.5');
  await runSecurityRules();
  assert.deepEqual((await findings()).filter(row => !seenBefore.has(row.id)).map(row => row.rule).sort(), ['label', 'new-device']);
  const listed = (await admin.request('GET', '/api/admin/security/networks')).body.networks as FixtureValue[];
  assert.deepEqual(listed.find(row => row.network === '198.18.0.0/24').label, { name: 'Bad hosting', mode: 'flag' });

  // Attacks: ten failures from one network in 15 minutes, not nine.
  const fail = (email: string, ip: string) => signIn(api.client(), email, ip, key(), 'wrong-password');
  for (let index = 0; index < 9; index++) await fail(`nobody-${index}@example.test`, `100.64.1.${index + 1}`);
  await runSecurityRules();
  assert.ok(!(await findings()).some(row => row.rule === 'attack.network'));
  await fail('nobody-9@example.test', '100.64.1.10');
  await runSecurityRules();
  assert.deepEqual((await findings()).filter(row => row.rule === 'attack.network').map(row => [row.network, row.hits]), [['100.64.1.0/24', 10]]);
  // One account from three networks, five failures: flagged; four are not.
  for (const ip of ['100.64.2.1', '100.64.3.1', '100.64.4.1', '100.64.2.2']) await fail(PEOPLE.manager.email, ip);
  await runSecurityRules();
  assert.ok(!(await findings()).some(row => row.rule === 'attack.account'));
  await fail(PEOPLE.manager.email, '100.64.3.2');
  await runSecurityRules();
  assert.deepEqual((await findings()).filter(row => row.rule === 'attack.account').map(row => row.user_id), [ids.manager]);
  // A new device right after five failures on the account: the password may have been guessed.
  // (Blair's own attempts so far would spend the account's budget; the budget is not under test here.)
  await pool.execute("DELETE FROM login_attempts WHERE scope = 'password'");
  for (let index = 0; index < 5; index++) await fail(PEOPLE.member.email, '100.64.5.1');
  await browser(PEOPLE.member.email, '100.64.6.1');
  await runSecurityRules();
  const guessed = (await findings()).filter(row => row.rule === 'guessed');
  assert.deepEqual(guessed.map(row => [row.user_id, row.hits]), [[ids.member, 5]]);
  assert.ok((await notices('security-finding')).some(([, body]) => body === 'Blair Member'), 'administrators are told');

  // A sensitive change on an administrator's account.
  assert.equal((await admin.request('PUT', `/api/admin/users/${ids.stranger}/role`, { role: 'admin', current_password: password })).status, 200);
  await runSecurityRules();
  assert.deepEqual((await findings()).filter(row => row.rule === 'admin-change').map(row => row.user_id), [ids.stranger]);

  // Acknowledge clears the count for every administrator; the findings stay open.
  const count = async (client: FixtureValue) => (await client.request('GET', '/api/start')).body.security.findings;
  assert.ok(await count(clients.stranger) > 0, 'Casey reads the security log now');
  assert.equal((await clients.member.request('POST', '/api/admin/security/findings/acknowledge')).status, 403);
  assert.ok((await admin.request('POST', '/api/admin/security/findings/acknowledge')).body.acknowledged as number > 0);
  assert.equal(await count(clients.stranger), 0);
  const review = (await admin.request('GET', '/api/admin/security/findings')).body as FixtureValue;
  assert.ok(review.open.length > 0 && review.open.every((finding: FixtureValue) => finding.acknowledged && finding.state === 'open'));

  // The switches: a rule off, then the checks off.
  assert.equal((await clients.member.request('PUT', '/api/admin/security/settings', { checks: false })).status, 403);
  assert.equal((await admin.request('PUT', '/api/admin/security/settings', { rules: { new_device: false } })).status, 200);
  const quiet = (await findings()).length;
  await browser('frank@example.test', '192.0.2.150');
  await runSecurityRules();
  assert.equal((await findings()).length, quiet);
  assert.equal((await admin.request('PUT', '/api/admin/security/settings', { rules: { new_device: true }, checks: false })).status, 200);
  assert.equal(await runSecurityRules(), 0);
  assert.equal((await admin.request('PUT', '/api/admin/security/settings', { checks: true })).status, 200);
  // The week after an instance restore, a new device is quiet.
  await pool.execute("INSERT INTO system_settings (setting_key, setting_value) VALUES ('security_quiet_until', DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 7 DAY, '%Y-%m-%dT%H:%i:%sZ'))");
  await browser('frank@example.test', '192.0.2.160');
  await runSecurityRules();
  assert.equal((await findings()).length, quiet);
  await pool.execute("DELETE FROM system_settings WHERE setting_key = 'security_quiet_until'");

  // Every sign-in from one address: the proxy warning instead of an attack.
  await pool.execute("UPDATE audit_log SET ip_address = '172.20.0.8' WHERE action = 'auth.signin'");
  for (let index = 0; index < 10; index++) await fail(`someone-${index}@example.test`, `100.64.7.${index + 1}`);
  await runSecurityRules();
  assert.ok(!(await findings()).some(row => row.network === '100.64.7.0/24'));
  assert.deepEqual((await findings()).filter(row => row.rule === 'single-address').map(row => row.network), ['172.20.0.8']);
  assert.equal((await admin.request('GET', '/api/admin/security')).body.single_address, '172.20.0.8');

  // That wasn't me: only on one's own sign-in, never this device; that device is signed out and the administrators see it.
  const own = (await blairNew.request('GET', '/api/auth/sign-ins')).body.entries as FixtureValue[];
  // Her first sign-in, the fixture's browser.
  const first = own.filter(entry => entry.kind === 'signin').at(-1)!;
  assert.equal(first.can_report, true);
  assert.equal((await clients.stranger.request('POST', `/api/auth/sign-ins/${first.id}/not-me`)).status, 404, "another person's sign-in is not found");
  const current = own.find(entry => entry.this_device)!;
  assert.equal((await blairNew.request('POST', `/api/auth/sign-ins/${current.id}/not-me`)).body.code, 'DEVICE_CURRENT');
  assert.deepEqual((await blairNew.request('POST', `/api/auth/sign-ins/${first.id}/not-me`)).body, { reported: true });
  assert.equal((await clients.member.request('GET', '/api/auth/me')).status, 401, 'that device is signed out');
  assert.equal((await blairNew.request('GET', '/api/auth/me')).status, 200);
  assert.deepEqual((await findings()).filter(row => row.rule === 'reported').map(row => [row.user_id, row.state]), [[ids.member, 'open']]);
});
