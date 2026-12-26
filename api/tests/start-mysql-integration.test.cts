import type { FixtureValue } from './helpers/test-types.cts';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

// GET /api/start through the real request handler: each part equals what its
// own route answers for the same session, also for an administrator, under a
// required app lock and after a required two-factor grace ended; 401 without
// a session; the CSRF token is the browser's existing one; the view key is
// per person and device, also where offline copies are forbidden.
test('GET /api/start answers what the five start routes answer, for the session\'s person and device', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, clients, password, api } = await seedPeople(t, pool);
  const { admin, manager: alex, member: blair } = clients;
  type Client = typeof blair;
  const setPolicies = async (values: Record<string, unknown>) => {
    const saved = await admin.request('PUT', '/api/admin/policies', { values, current_password: password });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  };
  const get = async (client: Client, path: string) => {
    const reply = await client.request('GET', path);
    assert.equal(reply.status, 200, `${path}: ${JSON.stringify(reply.body)}`);
    return reply.body as FixtureValue;
  };
  // Last use moves with every request; the rest must be equal.
  const steady = (device: FixtureValue) => ({ ...device, device: { ...device.device, last_seen_at: undefined } });
  const sameAsRoutes = async (client: Client) => {
    const start = await get(client, '/api/start');
    const [me, modules, policies, settings, device] = await Promise.all(['/api/auth/me', '/api/modules', '/api/policies/effective', '/api/settings/values', '/api/devices/current'].map(path => get(client, path)));
    const { keyed, reported, ...current } = start.device;
    // The bell's security facts have no route of their own (security-rules-mysql-integration).
    const { security, ...parts } = start;
    assert.deepEqual(Object.keys(security).sort(), ['activity', 'findings', 'new_sign_ins']);
    assert.deepEqual({ ...parts, device: steady(current), view_key: undefined },
      { user: me.user, csrfToken: me.csrfToken, modules: modules.modules, pages: modules.pages, policies, settings: settings.settings, default_language: 'en', device: steady(device), view_key: undefined });
    assert.match(start.view_key, /^[A-Za-z0-9_-]{43}$/);
    return start;
  };

  await t.test('401 without a session', async () => {
    const reply = await api.client().request('GET', '/api/start');
    assert.equal(reply.status, 401);
    assert.equal(reply.body.view_key, undefined);
  });

  await t.test('a member and an administrator get their own parts, with the CSRF token they already hold', async () => {
    const phone = api.client();
    const signin = await phone.request('POST', '/api/auth/signin', { email: 'blair@example.test', password, device: { key: crypto.randomBytes(32).toString('base64url'), kind: 'web' } });
    const start = await sameAsRoutes(phone);
    assert.equal(start.csrfToken, signin.body.csrfToken, 'an open tab keeps its token');
    assert.equal(start.user.id, ids.member);
    const admins = await sameAsRoutes(admin);
    assert.equal(admins.user.id, ids.admin);
    assert.notEqual(admins.view_key, start.view_key);
  });

  await t.test('the view key differs by person and by device and stays the same on one device', async () => {
    const own = await get(blair, '/api/start'), again = await get(blair, '/api/start'), other = await get(alex, '/api/start');
    assert.equal(own.view_key, again.view_key);
    assert.notEqual(own.view_key, other.view_key);
    const laptop = api.client();
    await laptop.request('POST', '/api/auth/signin', { email: 'blair@example.test', password, device: { key: crypto.randomBytes(32).toString('base64url'), kind: 'web' } });
    const second = await get(laptop, '/api/start');
    assert.notEqual(second.device.device.id, own.device.device.id);
    assert.notEqual(second.view_key, own.view_key);
    // Forbidden offline copies do not withhold it: the kept view is not readable without the server.
    await setPolicies({ 'offline.copies': 'forbidden' });
    assert.equal((await get(blair, '/api/start')).view_key, own.view_key);
    await setPolicies({ 'offline.copies': 'allowed' });
  });

  await t.test('keyed and reported tell the page which start requests it can skip', async () => {
    const keyless = api.client();
    await keyless.request('POST', '/api/auth/signin', { email: 'alex@example.test', password });
    const before = (await get(keyless, '/api/start')).device;
    assert.deepEqual([before.keyed, before.reported], [false, null]);
    assert.equal((await keyless.request('POST', '/api/devices/current/key', { key: crypto.randomBytes(32).toString('base64url') })).status, 200);
    const report = { applied: { scope: ['mail', 'app'], relock_after: '60', on_device_lock: false, method: 'pin' },
      capabilities: { lock: 'pin', secure_window: false, recents_hidden: false, device_lock_signal: false } };
    assert.equal((await keyless.request('PUT', '/api/devices/current/lock', report)).status, 200);
    const after = (await get(keyless, '/api/start')).device;
    assert.equal(after.keyed, true);
    assert.deepEqual(after.reported, { ...report, applied: { ...report.applied, scope: ['app'] } }, 'as stored: the whole app stands alone');
  });

  await t.test('answered where a required app lock or an ended two-factor grace refuses the module routes', async () => {
    await setPolicies({ 'app_lock.required': ['app'] });
    assert.equal((await blair.request('GET', '/api/contacts')).body.code, 'APP_LOCK_REQUIRED');
    assert.equal((await sameAsRoutes(blair)).device.compliance.meets, false);
    // The administrator's own device is short of the lock too.
    await pool.execute("DELETE FROM setting_policies WHERE setting_key = 'policy.app_lock.required'");
    await setPolicies({ 'auth.two_factor': 'required' });
    await pool.execute('UPDATE users SET two_factor_required_since = UTC_TIMESTAMP() - INTERVAL 8 DAY WHERE id = ?', [ids.member]);
    assert.equal((await blair.request('GET', '/api/contacts')).body.code, 'TWO_FACTOR_REQUIRED');
    assert.equal((await sameAsRoutes(blair)).policies.two_factor.required, true);
  });
});
