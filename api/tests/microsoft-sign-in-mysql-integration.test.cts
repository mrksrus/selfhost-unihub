'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople, PEOPLE } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installMicrosoftFake, registerFake, browser } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// The sign-in at Microsoft through the real request handler on the
// disposable database, with a made-up Microsoft and the IMAP login test
// replaced (the token on the wire is mail-imap-client.test.cts): what binds
// Microsoft's answer to the person and their browser, and that an account is
// stored only after IMAP accepted the token.
test('a mailbox is connected by signing in at Microsoft, only for the person and browser that started it', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { member: blair, stranger: casey, admin } = people.clients;
  const origin = people.api.origin;
  const oauth = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const { decrypt, encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const ms = installMicrosoftFake(oauth);
  t.after(ms.restore);
  const mail = require('../dist/src/services/mail') as FixtureValue;
  const saved = { testImapConnection: mail.testImapConnection, validateMailHostPolicy: mail.validateMailHostPolicy, scheduleMailAccountSync: mail.scheduleMailAccountSync };
  t.after(() => Object.assign(mail, saved));
  const logins: FixtureValue[] = [];
  let imapAccepts = true;
  mail.testImapConnection = async (account: FixtureValue) => {
    logins.push(account);
    return imapAccepts ? { success: true } : { success: false, error: 'Microsoft refused IMAP for this mailbox.' };
  };
  mail.validateMailHostPolicy = async () => ({});
  mail.scheduleMailAccountSync = async () => ({ skipped: true });

  const NAME = 'pat@contoso.example.test';
  const accounts = async () => (await pool.query<FixtureValue[]>('SELECT * FROM mail_accounts WHERE user_id = ? ORDER BY email_address', [people.ids.member]))[0];
  const start = async (body: Record<string, unknown> = {}, client = blair) => {
    const reply = await client.request('POST', '/api/mail/oauth/microsoft', body);
    assert.equal(reply.status, 200, String(reply.body.error));
    return reply.body as { flow: string; url: string };
  };
  const status = async (flow: string) => (await blair.request('GET', `/api/mail/oauth/microsoft/${flow}`)).body;
  // The browser goes on to Microsoft, which approves `name` (or answers `error`) and sends it back.
  const toMicrosoft = async (started: { url: string }, via = browser(origin, blair)) => {
    const go = await via('GET', started.url);
    assert.equal(go.status, 302, go.html);
    return { via, location: go.location! };
  };
  const signIn = async (started: { url: string }, name = NAME, error?: { error: string; error_description: string }) => {
    const { via, location } = await toMicrosoft(started);
    return via('GET', ms.approve(location, name, error));
  };

  // Without a registration nobody is offered the sign-in.
  assert.deepEqual((await blair.request('GET', '/api/mail/oauth/microsoft')).body, { available: false });
  assert.equal((await blair.request('POST', '/api/mail/oauth/microsoft', {})).body.code, 'MICROSOFT_NOT_SET_UP');
  await registerFake(oauth);
  assert.deepEqual((await blair.request('GET', '/api/mail/oauth/microsoft')).body, { available: true });

  await t.test('starting needs the session, the CSRF token and accounts.add', async () => {
    const post = (headers: Record<string, string>) => fetch(`${origin}/api/mail/oauth/microsoft`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
    assert.equal((await post({})).status, 401);
    assert.equal((await post({ cookie: blair.cookie() })).status, 403);
    const rules = (value: string) => admin.request('PUT', '/api/admin/policies', { values: { 'accounts.add': value }, current_password: people.password });
    assert.equal((await rules('forbidden')).status, 200);
    assert.equal((await blair.request('POST', '/api/mail/oauth/microsoft', {})).body.code, 'POLICY_FORBIDS');
    assert.equal((await rules('allowed')).status, 200);
  });

  await t.test('in the person\'s own browser: on to Microsoft, back to Mail, stored once IMAP accepted the token', async () => {
    const started = await start({ sync_mode: 'download' });
    const { via, location } = await toMicrosoft(started);
    assert.match(location, /^https:\/\/login\.microsoftonline\.com\/contoso\.example\.test\/oauth2\/v2\.0\/authorize\?/);
    assert.equal(new URL(location).searchParams.get('code_challenge_method'), 'S256');
    assert.equal((await accounts()).length, 0);
    const callback = ms.approve(location, NAME);
    const back = await via('GET', callback);
    assert.equal(back.location, '/mail');
    const [account] = await accounts();
    assert.deepEqual([account.provider, account.username, account.email_address, account.imap_host, account.smtp_host, account.sync_mode],
      ['microsoft', NAME, NAME, 'outlook.office365.com', 'smtp.office365.com', 'download']);
    assert.match(decrypt(account.encrypted_password)!, /^rt-/);
    assert.deepEqual([logins.at(-1).provider, logins.at(-1).username], ['microsoft', NAME]);
    assert.match(logins.at(-1).access_token, /^at-/);
    assert.deepEqual(await status(started.flow), { state: 'connected', account_id: account.id });
    // The answer works once.
    assert.match((await via('GET', callback)).html, /expired/);
    assert.equal((await accounts()).length, 1);
  });

  await t.test('a token IMAP refuses stores nothing', async () => {
    imapAccepts = false;
    const started = await start();
    await signIn(started, 'quinn@contoso.example.test');
    imapAccepts = true;
    assert.deepEqual(await status(started.flow), { state: 'failed', code: 'refused', error: 'Microsoft refused IMAP for this mailbox.' });
    assert.equal((await accounts()).length, 1);
  });

  await t.test('each binding refuses: no cookie, a foreign state, ten minutes, an ended session, another person\'s browser', async () => {
    const elsewhere = await start();
    const { location } = await toMicrosoft(elsewhere);
    assert.match((await browser(origin)('GET', ms.approve(location, NAME))).html, /did not come back to the browser/);
    assert.equal((await status(elsewhere.flow)).code, 'refused');

    assert.match((await browser(origin)('GET', `/api/oauth/microsoft/callback?code=x&state=${crypto.randomBytes(32).toString('base64url')}`)).html, /expired/);

    const late = await start();
    assert.match((await browser(origin)('GET', `/api/oauth/microsoft/callback?code=x&state=${'%C3%A9'.repeat(43)}`)).html, /expired/);
    const lateTrip = await toMicrosoft(late);
    const now = Date.now;
    Date.now = () => now() + 11 * 60 * 1000;
    try { assert.match((await lateTrip.via('GET', ms.approve(lateTrip.location, NAME))).html, /expired/); } finally { Date.now = now; }
    assert.equal((await status(late.flow)).code, 'expired');

    const second = people.api.client();
    assert.equal((await second.request('POST', '/api/auth/signin', { email: PEOPLE.member.email, password: people.password,
      device: { key: crypto.randomBytes(32).toString('base64url'), kind: 'web' } })).status, 200);
    const ended = await start({}, second);
    const endedTrip = await toMicrosoft(ended, browser(origin, second));
    assert.equal((await second.request('POST', '/api/auth/signout', {})).status, 200);
    await endedTrip.via('GET', ms.approve(endedTrip.location, NAME));
    assert.equal((await status(ended.flow)).code, 'expired');

    const foreign = await start();
    const caseys = await browser(origin, casey)('GET', foreign.url);
    assert.equal(caseys.location, null);
    assert.match(caseys.html, /Another UniHub account/);
    assert.equal((await accounts()).length, 1);
  });

  await t.test('in the phone\'s browser the page names the UniHub account before Microsoft', async () => {
    const started = await start();
    const phone = browser(origin);
    const page = await phone('GET', started.url);
    assert.equal(page.location, null);
    assert.ok(page.html.includes(PEOPLE.member.name) && page.html.includes(PEOPLE.member.email), page.html);
    const go = await phone('POST', started.url);
    const to = /http-equiv="refresh" content="0;url=(https:[^"]+)"/.exec(go.html)?.[1]?.replaceAll('&#38;', '&');
    assert.ok(go.status === 200 && to && go.html.includes(`href="${to.replaceAll('&', '&#38;')}"`), go.html);
    assert.match((await phone('GET', ms.approve(to, 'quinn@contoso.example.test'))).html, /connected/);
    assert.equal((await status(started.flow)).state, 'connected');
    // The link was used.
    assert.match((await phone('GET', started.url)).html, /expired/);
  });

  await t.test('Mail switched off meanwhile stores nothing; consent and a declined sign-in give their reasons', async () => {
    const before = (await accounts()).length;
    const started = await start();
    assert.equal((await blair.request('PUT', '/api/modules', { modules: { mail: { enabled: false } } })).status, 200);
    await signIn(started, 'rory@contoso.example.test');
    assert.equal((await blair.request('PUT', '/api/modules', { modules: { mail: { enabled: true } } })).status, 200);
    assert.equal((await status(started.flow)).state, 'failed');
    assert.equal((await accounts()).length, before);

    const consent = await start();
    await signIn(consent, NAME, { error: 'consent_required', error_description: 'AADSTS65001: The user or administrator has not consented.' });
    assert.equal((await status(consent.flow)).code, 'admin_consent_required');
    const declined = await start();
    // The page a cancelled sign-in ends on is all the installed app shows: it leads back.
    assert.match((await signIn(declined, NAME, { error: 'access_denied', error_description: 'AADSTS65004: User declined to consent.' })).html, /<a href="\/mail">Back to UniHub<\/a>/);
    assert.deepEqual(await status(declined.flow), { state: 'failed', code: 'cancelled', error: 'Sign-in was cancelled.' });
  });

  await t.test('signing in again: as someone else refused, as the mailbox it resumes the same account', async () => {
    const [account] = await accounts();
    await pool.execute('UPDATE mail_accounts SET is_active = FALSE, encrypted_password = NULL WHERE id = ?', [account.id]);
    const wrong = await start({ account_id: account.id });
    await signIn(wrong, 'other@contoso.example.test');
    assert.equal((await status(wrong.flow)).code, 'wrong_account');
    assert.equal((await accounts())[0].encrypted_password, null);
    const again = await start({ account_id: account.id });
    await signIn(again, NAME.toUpperCase());
    assert.deepEqual(await status(again.flow), { state: 'connected', account_id: account.id });
    const [resumed] = await accounts();
    assert.equal(resumed.is_active, 1);
    assert.match(decrypt(resumed.encrypted_password)!, /^rt-/);
  });

  await t.test('the account routes can neither make a Microsoft account nor change its login', async () => {
    const made = await blair.request('POST', '/api/mail/accounts', { email_address: 'sam@contoso.example.test', provider: 'Microsoft', encrypted_password: 'x',
      imap_host: 'outlook.office365.com', smtp_host: 'smtp.office365.com' });
    assert.equal(made.body.code, 'MICROSOFT_SIGN_IN_REQUIRED');
    const [account] = await accounts();
    for (const change of [{ encrypted_password: 'x' }, { imap_host: 'imap.example.test' }, { username: 'sam@contoso.example.test' }, { is_active: true }]) {
      assert.equal((await blair.request('PUT', `/api/mail/accounts/${account.id}`, change)).body.code, 'MICROSOFT_SIGN_IN_REQUIRED', JSON.stringify(change));
    }
    assert.equal((await blair.request('PUT', `/api/mail/accounts/${account.id}`, { display_name: 'Pat' })).status, 200);
    assert.equal((await accounts())[0].encrypted_password, account.encrypted_password);
  });

  await t.test('the token goes only to Microsoft\'s servers: an Outlook account sending elsewhere is told which address to correct', async () => {
    const outlook = crypto.randomUUID(), password = encrypt('app-password');
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, 'sam@contoso.example.test', 'outlook', 'sam@contoso.example.test', 'outlook.office365.com', 'smtp.mail.example.test', ?)`, [outlook, people.ids.member, password]);
    const refused = await blair.request('POST', '/api/mail/oauth/microsoft', { account_id: outlook });
    assert.deepEqual([refused.status, refused.body.error], [400, 'Set this account\'s outgoing (SMTP) server to smtp.office365.com first, then sign in with Microsoft.']);
    const [[kept]] = await pool.query<FixtureValue[]>('SELECT provider, encrypted_password FROM mail_accounts WHERE id = ?', [outlook]);
    assert.deepEqual([kept.provider, kept.encrypted_password], ['outlook', password]);

    // A Microsoft account with another server (converted before this check, or restored) gets no token there, held or renewed.
    const { mailLogin, buildImapConnectionConfig } = require('../dist/src/services/mail-host-policy') as typeof import('../src/services/mail-host-policy');
    const converted = { id: crypto.randomUUID(), user_id: people.ids.member, email_address: 'rory@contoso.example.test', provider: 'microsoft',
      imap_host: 'outlook.office365.com', smtp_host: 'smtp.mail.example.test', encrypted_password: encrypt(ms.grant('rory@contoso.example.test')) };
    const tokenRequests = ms.requests.length;
    for (const login of [() => mailLogin(converted), () => mailLogin({ ...converted, access_token: 'at-held' }), () => buildImapConnectionConfig(converted)]) {
      await assert.rejects(login(), { status: 400, code: 'MAIL_SERVERS_NOT_PROVIDER', message: 'This mailbox\'s servers are not Microsoft\'s. Remove it and add it again with Sign in with Microsoft.' });
    }
    assert.equal(ms.requests.length, tokenRequests);
  });
});
