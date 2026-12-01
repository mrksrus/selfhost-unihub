'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installMicrosoftFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// The Microsoft 365 app registration on the Server page, through the real
// request handler on the disposable database, with a made-up Microsoft: who
// may change it, the password, the secret never shown or recorded, the
// address Microsoft sends people back to, another client ID only with the
// count of mailboxes that must sign in again, and the Test's answers.
test('the Microsoft 365 registration: administrators only, with their password, its secret never shown', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => { lines.push(line); }));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { admin, member } = people.clients;
  const oauth = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const ms = installMicrosoftFake(oauth);
  t.after(ms.restore);
  const own = `https://${new URL(people.api.origin).host}`;
  const registration = { client_id: ms.clientId, tenant_id: 'contoso.example.test', audience: 'organisation', redirect_origin: own,
    secret: ms.secret, secret_expires_on: '2028-06-30', current_password: people.password };
  const put = (body: Record<string, unknown>) => admin.request('PUT', '/api/admin/microsoft', { ...registration, ...body });
  const check = async () => (await admin.request('POST', '/api/admin/microsoft/test')).body.result;

  assert.equal((await member.request('GET', '/api/admin/microsoft')).status, 403);
  assert.equal((await member.request('PUT', '/api/admin/microsoft', registration)).status, 403);
  assert.deepEqual((await admin.request('GET', '/api/admin/microsoft')).body, { registration: null, redirect_uri: null, origins: [own], accounts: 0 });
  assert.equal(await check(), 'not_set_up');

  assert.equal((await put({ current_password: undefined })).body.code, 'ADMIN_PASSWORD_REQUIRED');
  assert.equal((await put({ current_password: 'not-the-password' })).body.code, 'ADMIN_PASSWORD_INCORRECT');
  for (const address of [own.replace('https:', 'http:'), 'https://elsewhere.example.test', `${own}/`]) {
    assert.equal((await put({ redirect_origin: address })).body.code, 'MICROSOFT_ORIGIN_REFUSED', address);
  }
  assert.equal((await put({ secret: '' })).status, 400, 'the first save needs the secret');

  const saved = await put({});
  assert.equal(saved.status, 200, String(saved.body.error));
  const [[stored]] = await pool.query<FixtureValue[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'microsoft_registration'");
  assert.ok(!stored.setting_value.includes(ms.secret), 'stored encrypted');
  const shown = (await admin.request('GET', '/api/admin/microsoft')).body as FixtureValue;
  assert.equal(shown.redirect_uri, `${own}/api/oauth/microsoft/callback`);
  assert.equal(shown.registration.has_secret, true);
  assert.equal(shown.registration.secret_expires_on, '2028-06-30');
  assert.equal(await check(), 'ok');
  // A save without the secret keeps it.
  assert.equal((await put({ secret: '', audience: 'organisations' })).status, 200);
  assert.equal(await check(), 'ok');

  // Each answer of the Test.
  assert.equal((await put({ secret: 'not-the-secret' })).status, 200);
  assert.equal(await check(), 'wrong_secret');
  assert.ok(((await admin.request('GET', '/api/admin/microsoft')).body as FixtureValue).registration.refused_since);
  assert.equal((await put({})).status, 200);
  assert.equal(((await admin.request('GET', '/api/admin/microsoft')).body as FixtureValue).registration.refused_since, null, 'a new secret clears the refusal');
  ms.outage = { status: 401, body: { error: 'invalid_client', error_codes: [7000222] } };
  assert.equal(await check(), 'secret_expired');
  ms.outage = 'unreachable';
  assert.equal(await check(), 'unreachable');
  ms.outage = null;
  const otherClient = '00000000-0000-4000-8000-0000000000ff';
  assert.equal((await put({ client_id: otherClient })).status, 200, 'no mailbox uses it yet');
  assert.equal(await check(), 'unknown_application');

  // Another client ID, or removing it, while a mailbox signs in through it: confirmed with their count.
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, encrypted_password)
    VALUES (?, ?, 'pat@contoso.example.test', 'microsoft', 'pat@contoso.example.test', 'stored')`, [crypto.randomUUID(), people.ids.member]);
  const unconfirmed = await put({});
  assert.deepEqual([unconfirmed.status, unconfirmed.body.code, unconfirmed.body.accounts], [409, 'MICROSOFT_ACCOUNTS_CONFIRM', 1]);
  assert.equal((await put({ confirm_accounts: 1 })).status, 200);
  assert.equal((await admin.request('DELETE', '/api/admin/microsoft', { current_password: people.password })).body.code, 'MICROSOFT_ACCOUNTS_CONFIRM');
  assert.equal((await admin.request('DELETE', '/api/admin/microsoft', { current_password: people.password, confirm_accounts: 1 })).status, 200);
  assert.equal((await admin.request('GET', '/api/admin/microsoft')).body.registration, null);

  // The secret is nowhere but encrypted in the stored registration while it existed: no answer, no activity entry, no log line.
  const [entries] = await pool.query<FixtureValue[]>("SELECT action, details FROM audit_log WHERE action LIKE 'admin.microsoft_registration_%'");
  assert.deepEqual([...new Set(entries.map(entry => entry.action))].sort(), ['admin.microsoft_registration_changed', 'admin.microsoft_registration_removed']);
  for (const text of [JSON.stringify(shown), JSON.stringify(entries), lines.join('\n')]) {
    assert.ok(!text.includes(ms.secret) && !text.includes('not-the-secret'), text.slice(0, 200));
  }
});
