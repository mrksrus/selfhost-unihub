'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installMicrosoftFake, registerFake, browser } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// Two providers on the shared sign-in engine never meet: a second made-up
// provider beside the made-up Microsoft has its own registration, pending
// sign-ins and token memory, and its failures leave Microsoft's mailboxes alone.
test('a second provider on the shared engine neither answers for Microsoft nor touches its mailboxes', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const blair = people.clients.member;
  const oauth = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const { providerEngine } = require('../dist/src/services/oauth-providers') as typeof import('../src/services/oauth-providers');
  const { signInFlow } = require('../dist/src/services/oauth-flow') as typeof import('../src/services/oauth-flow');
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const ms = installMicrosoftFake(oauth);
  t.after(ms.restore);
  await registerFake(oauth);

  const otherRequests: string[] = [];
  const other = providerEngine({ ...oauth.engine.provider, id: 'other', label: 'Other', registrationKey: 'other_registration', cookiePrefix: 'other-sign-in',
    fetch: async (url: string) => { otherRequests.push(url); return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }); } });
  const otherFlow = signInFlow(other);

  await t.test('a pending Microsoft sign-in does not answer at the other provider\'s callback', async () => {
    const started = (await blair.request('POST', '/api/mail/oauth/microsoft', {})).body as { flow: string; url: string };
    const via = browser(people.api.origin, blair);
    const state = new URL((await via('GET', started.url)).location!).searchParams.get('state')!;
    const answer = await otherFlow.finishSignIn({ url: `/api/oauth/other/callback?code=x&state=${state}`, headers: {} } as FixtureValue, {} as FixtureValue);
    assert.match(String((answer as { __html: string }).__html), /This sign-in has expired/);
    assert.equal(otherFlow.signInStatus(people.ids.member, started.flow).state, 'failed');
    assert.deepEqual((await blair.request('GET', `/api/mail/oauth/microsoft/${started.flow}`)).body, { state: 'waiting' });
  });

  await t.test('the other provider unset or refusing leaves a Microsoft mailbox signed in', async () => {
    const id = crypto.randomUUID(), name = 'pat@contoso.example.test';
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, ?, 'microsoft', ?, 'outlook.office365.com', 'smtp.office365.com', ?)`, [id, people.ids.member, name, name, encrypt(ms.grant(name))]);
    const row = async () => (await pool.query<FixtureValue[]>('SELECT * FROM mail_accounts WHERE id = ?', [id]))[0][0];
    const token = await oauth.accessToken(await row(), 'mail');
    const account = await row();
    assert.equal(await other.loadRegistration(), null);
    await assert.rejects(other.accessToken(account, 'mail'), { kind: 'not_set_up' });
    await other.saveRegistration({ ...(await oauth.loadRegistration()), refused_since: null });
    await assert.rejects(other.accessToken(account, 'mail'), { kind: 'grant' });
    assert.equal(otherRequests.length, 1);
    const after = await row();
    assert.deepEqual([after.is_active, after.encrypted_password], [1, account.encrypted_password]);
    assert.equal(await oauth.accessToken(account, 'mail'), token);
    assert.equal((await oauth.loadRegistration()).client_id, ms.clientId);
  });
});
