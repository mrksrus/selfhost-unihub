const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const routes = require('../dist/src/routes') as typeof import('../src/routes');
const { PUBLIC_ROUTE_KEYS, BACKGROUND_HEADER_CSRF_KEYS, APP_LOCK_EXEMPT_KEYS, APP_LOCK_MODULES_BY_ROUTE, POLICIES_BY_ROUTE, bodyLimitFor } = require('../dist/src/routes/legacy-spec') as typeof import('../src/routes/legacy-spec');
const { getModuleForPath } = require('../dist/src/services/module-catalog') as typeof import('../src/services/module-catalog');

// Route files converted to defineRoutes() declare their own policy; the rest
// derive it from the tables the boundary used before specs existed. This test
// pins the derivation to those lookups, applied to a concrete request path as
// the boundary applied them, and shrinks as files are converted.
// The restore mapping the backup catalog's WRITE_PATHS gave the derived files.
function oldRestoreSection(pathname: string) {
  for (const [section, prefix] of [['calendar', '/api/calendar'], ['mail', '/api/mail'], ['recordings', '/api/recordings']]) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) return section;
  }
  return null;
}
const NATIVE_ROUTE_FILES = ['calendar-tasks', 'notifications', 'admin', 'admin-instance-backup', 'auth', 'devices', 'settings', 'modules', 'start', 'system', 'offline', 'search', 'events', 'mail-essentials', 'mail-threads', 'files', 'backup',
  'contacts', 'contacts-transfer', 'contacts-photos', 'contacts-merge', 'address-books', 'directory', 'bin', 'policies', 'admin-people', 'groups', 'invites', 'calendar-shares', 'chat-devices', 'chat', 'chat-files', 'chat-calls', 'calendar-ownership', 'widgets', 'microsoft', 'google', 'server-mail', 'password-reset', 'smime'];
const nativeKeys = new Set(NATIVE_ROUTE_FILES.flatMap(name => Object.keys(require(`../dist/src/routes/${name}`))));

test('every derived route spec equals the policy the boundary looked up before specs existed', () => {
  const derived = Object.entries(routes).filter(([key]) => !nativeKeys.has(key));
  assert.ok(derived.length > 0, 'at least one route file still derives its policy');
  for (const [key, spec] of derived) {
    const [method, pattern] = key.split(' ');
    const pathname = pattern.replace(/:(\w+)/g, (_, name) => `sample-${name}`);
    const mutating = ['POST', 'PUT', 'DELETE'].includes(method);
    const expected = {
      auth: PUBLIC_ROUTE_KEYS.has(key) ? 'public' : 'user',
      module: getModuleForPath(pathname),
      restoreSection: mutating ? oldRestoreSection(pathname) : undefined,
      body: { limit: bodyLimitFor(key), kind: 'json' },
      ...(BACKGROUND_HEADER_CSRF_KEYS.has(key) ? { csrf: 'background-header' } : {}),
      // Declared since F13 (0.25 and 0.28), not derived from an older lookup.
      ...POLICIES_BY_ROUTE[key],
      // Declared since the app lock (0.29).
      ...(APP_LOCK_EXEMPT_KEYS.has(key) ? { gates: 'exempt' } : {}),
      ...(APP_LOCK_MODULES_BY_ROUTE[key] ? { appLockModules: APP_LOCK_MODULES_BY_ROUTE[key] } : {}),
    };
    const { handler, ...policy } = spec;
    assert.equal(typeof handler, 'function', key);
    assert.deepEqual(policy, expected, key);
  }
});

test('the derived public, background-header, app lock and policy sets name routes that exist', () => {
  for (const key of [...PUBLIC_ROUTE_KEYS, ...BACKGROUND_HEADER_CSRF_KEYS, ...APP_LOCK_EXEMPT_KEYS, ...Object.keys(APP_LOCK_MODULES_BY_ROUTE), ...Object.keys(POLICIES_BY_ROUTE)]) assert.ok(key in routes, `${key} is listed but has no route`);
});
