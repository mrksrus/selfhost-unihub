'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installGoogleFake } = require('./helpers/google-fake.cts') as import('./helpers/google-fake.cts').GoogleFakeHelpers;
const { registerFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// Google's OAuth client on the Server page, through the real request handler
// on the disposable database: who may change it, the password, the secret
// never shown or recorded, the address Google sends people back to (HTTPS
// under a domain name), another client ID only with the count of mailboxes
// that must sign in again; and Microsoft's registration untouched beside it.
test('the Google registration: administrators only, with their password, its secret never shown, Microsoft\'s beside it untouched', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => { lines.push(line); }));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { admin, member } = people.clients;
  const oauth = require('../dist/src/services/google-oauth') as FixtureValue;
  const google = installGoogleFake(oauth);
  t.after(google.restore);
  // The server's allowed addresses: only the first is one Google accepts.
  const { ALLOWED_ORIGINS } = require('../dist/src/config') as { ALLOWED_ORIGINS: string[] };
  const own = 'https://unihub.example.test';
  const before = ALLOWED_ORIGINS.splice(0, Infinity, own, 'http://unihub.example.test', 'https://192.0.2.10', 'https://nas');
  t.after(() => { ALLOWED_ORIGINS.splice(0, Infinity, ...before); });
  const microsoft = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  await registerFake(microsoft);
  const microsoftBefore = await microsoft.loadRegistration();

  const registration = { client_id: google.clientId, redirect_origin: own, secret: google.secret, current_password: people.password };
  const put = (body: Record<string, unknown>) => admin.request('PUT', '/api/admin/google', { ...registration, ...body });

  assert.equal((await member.request('GET', '/api/admin/google')).status, 403);
  assert.equal((await member.request('PUT', '/api/admin/google', registration)).status, 403);
  assert.deepEqual((await admin.request('GET', '/api/admin/google')).body, { registration: null, redirect_uri: null, origins: [own], accounts: 0 });
  assert.equal((await put({ current_password: undefined })).body.code, 'ADMIN_PASSWORD_REQUIRED');
  assert.equal((await put({ current_password: 'not-the-password' })).body.code, 'ADMIN_PASSWORD_INCORRECT');
  assert.equal((await put({ client_id: '00000000-0000-4000-8000-00000000c1d0' })).status, 400);
  for (const address of ['http://unihub.example.test', 'https://192.0.2.10', 'https://nas', 'https://elsewhere.example.test', `${own}/`]) {
    assert.equal((await put({ redirect_origin: address })).body.code, 'GOOGLE_ORIGIN_REFUSED', address);
  }
  assert.equal((await put({ secret: '' })).status, 400, 'the first save needs the secret');

  const saved = await put({});
  assert.equal(saved.status, 200, String(saved.body.error));
  const [[stored]] = await pool.query<FixtureValue[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'google_registration'");
  assert.ok(!stored.setting_value.includes(google.secret), 'stored encrypted');
  const shown = (await admin.request('GET', '/api/admin/google')).body as FixtureValue;
  assert.equal(shown.redirect_uri, `${own}/api/oauth/google/callback`);
  assert.deepEqual([shown.registration.client_id, shown.registration.has_secret, shown.registration.refused_since], [google.clientId, true, null]);
  assert.equal((await put({ secret: '' })).status, 200, 'a save without the secret keeps it');
  assert.equal(JSON.parse((await pool.query<FixtureValue[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'google_registration'"))[0][0].setting_value).secret,
    JSON.parse(stored.setting_value).secret);
  assert.deepEqual((await member.request('GET', '/api/mail/oauth/google')).body, { available: true });

  // Another client ID, or removing it, while a mailbox signs in through it: confirmed with their count. Microsoft's mailboxes do not count.
  for (const provider of ['google', 'microsoft']) {
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, encrypted_password) VALUES (?, ?, ?, ?, ?, 'stored')`,
      [crypto.randomUUID(), people.ids.member, `pat.${provider}@example.test`, provider, `pat.${provider}@example.test`]);
  }
  const other = '987654321098-other.apps.googleusercontent.com';
  const unconfirmed = await put({ client_id: other });
  assert.deepEqual([unconfirmed.status, unconfirmed.body.code, unconfirmed.body.accounts], [409, 'GOOGLE_ACCOUNTS_CONFIRM', 1]);
  assert.equal((await put({ client_id: other, confirm_accounts: 1 })).status, 200);
  assert.equal((await admin.request('DELETE', '/api/admin/google', { current_password: people.password })).body.code, 'GOOGLE_ACCOUNTS_CONFIRM');
  assert.equal((await admin.request('DELETE', '/api/admin/google', { current_password: people.password, confirm_accounts: 1 })).status, 200);
  assert.equal((await admin.request('GET', '/api/admin/google')).body.registration, null);
  assert.deepEqual(await microsoft.loadRegistration(), microsoftBefore);
  assert.equal((await admin.request('GET', '/api/admin/microsoft')).body.accounts, 1);

  // The secret is nowhere but encrypted in the stored registration while it existed: no answer, no activity entry, no log line.
  const [entries] = await pool.query<FixtureValue[]>("SELECT action, details FROM audit_log WHERE action LIKE 'admin.google_registration_%'");
  assert.deepEqual([...new Set(entries.map(entry => entry.action))].sort(), ['admin.google_registration_changed', 'admin.google_registration_removed']);
  for (const text of [JSON.stringify(shown), JSON.stringify(entries), lines.join('\n')]) assert.ok(!text.includes(google.secret), text.slice(0, 200));
  assert.equal(google.requests.length, 0, 'saving asks nothing of Google');
});
