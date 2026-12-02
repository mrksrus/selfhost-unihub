'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installGoogleFake, registerGoogle, MAIL, CALENDAR } = require('./helpers/google-fake.cts') as import('./helpers/google-fake.cts').GoogleFakeHelpers;
const { browser } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// Google's rules of the shared sign-in, through the real request handler on
// the disposable database with a made-up Google and the IMAP login test
// replaced: what the request asks for, what was granted, the verified
// address, the dots of a Gmail address, converting a Gmail password account
// in place, and that no request body makes or alters a Google account. The
// bindings (cookie, state, session) are the shared engine's, proven by
// Microsoft's file.
test('a mailbox is connected by signing in at Google, by Google\'s rules', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => { lines.push(line); }));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { member: blair } = people.clients;
  const oauth = require('../dist/src/services/google-oauth') as FixtureValue;
  const { decrypt, encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const google = installGoogleFake(oauth);
  t.after(google.restore);
  const mail = require('../dist/src/services/mail') as FixtureValue;
  const saved = { testImapConnection: mail.testImapConnection, validateMailHostPolicy: mail.validateMailHostPolicy, scheduleMailAccountSync: mail.scheduleMailAccountSync };
  t.after(() => Object.assign(mail, saved));
  const logins: FixtureValue[] = [];
  mail.testImapConnection = async (account: FixtureValue) => { logins.push(account); return { success: true }; };
  mail.validateMailHostPolicy = async () => ({});
  mail.scheduleMailAccountSync = async () => ({ skipped: true });

  const NAME = 'pat.example@gmail.com';
  const accounts = async () => (await pool.query<FixtureValue[]>("SELECT * FROM mail_accounts WHERE user_id = ? ORDER BY created_at, email_address", [people.ids.member]))[0];
  const start = async (body: Record<string, unknown> = {}) => {
    const reply = await blair.request('POST', '/api/mail/oauth/google', body);
    assert.equal(reply.status, 200, String(reply.body.error));
    return reply.body as { flow: string; url: string };
  };
  const status = async (flow: string) => (await blair.request('GET', `/api/mail/oauth/google/${flow}`)).body;
  // The person's own browser goes on to Google, which approves `name` as `approval` says and sends it back.
  const signIn = async (started: { url: string }, name = NAME, approval: Parameters<typeof google.approve>[2] = {}) => {
    const via = browser(people.api.origin, blair);
    const go = await via('GET', started.url);
    assert.equal(go.status, 302, go.html);
    return { location: go.location!, back: await via('GET', google.approve(go.location!, name, approval)) };
  };

  assert.deepEqual((await blair.request('GET', '/api/mail/oauth/google')).body, { available: false });
  assert.equal((await blair.request('POST', '/api/mail/oauth/google', {})).body.code, 'GOOGLE_NOT_SET_UP');
  await registerGoogle(oauth);

  await t.test('the request asks for offline access, consent, mail and calendars; stored once IMAP accepted the token', async () => {
    const started = await start({ sync_mode: 'download' });
    const { location, back } = await signIn(started);
    const asked = new URL(location);
    assert.equal(`${asked.origin}${asked.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.deepEqual(['access_type', 'prompt', 'scope', 'code_challenge_method', 'login_hint'].map(name => asked.searchParams.get(name)),
      ['offline', 'consent', `openid email ${MAIL} ${CALENDAR}`, 'S256', null]);
    assert.equal(back.location, '/mail');
    const [account] = await accounts();
    assert.deepEqual([account.provider, account.username, account.email_address, account.imap_host, account.imap_port, account.smtp_host, account.smtp_port],
      ['google', NAME, NAME, 'imap.gmail.com', 993, 'smtp.gmail.com', 587]);
    assert.match(decrypt(account.encrypted_password)!, /^1\/\/g-/);
    assert.equal(google.holder(logins.at(-1).access_token), NAME);
    assert.deepEqual(await status(started.flow), { state: 'connected', account_id: account.id, calendar: true });
    assert.deepEqual(google.requests.at(-1)!.form.grant_type, 'authorization_code');
  });

  await t.test('without the calendar permission the mailbox connects and says so; without mail, or an unverified address, nothing is stored', async () => {
    const noCalendar = await start();
    await signIn(noCalendar, 'quinn@example.test', { scope: `openid email ${MAIL}` });
    assert.equal((await status(noCalendar.flow)).calendar, false);
    assert.equal((await accounts()).length, 2);

    const noMail = await start();
    await signIn(noMail, 'rory@example.test', { scope: `openid email ${CALENDAR}` });
    assert.deepEqual(await status(noMail.flow), { state: 'failed', code: 'refused',
      error: 'Google did not give UniHub access to mail. Sign in again and leave the mail permission ticked.' });
    const unverified = await start();
    await signIn(unverified, 'sam@example.test', { verified: false });
    assert.deepEqual(await status(unverified.flow), { state: 'failed', code: 'refused', error: 'Google has not verified this address yet. Verify it in your Google account, then sign in again.' });
    const restricted = await start();
    await signIn(restricted, NAME, { error: 'admin_policy_enforced' });
    assert.deepEqual(await status(restricted.flow), { state: 'failed', code: 'admin_consent_required', error: 'Your organisation\'s Google administrator has to allow UniHub first.' });
    assert.equal((await accounts()).length, 2);
  });

  await t.test('signing in again: another person refused, the same Gmail address with other dots accepted, named to Google beforehand', async () => {
    const [account] = await accounts();
    await pool.execute('UPDATE mail_accounts SET is_active = FALSE, encrypted_password = NULL WHERE id = ?', [account.id]);
    const wrong = await start({ account_id: account.id });
    const { location } = await signIn(wrong, 'patexample@googlemail.co.uk');
    assert.equal(new URL(location).searchParams.get('login_hint'), NAME);
    assert.equal((await status(wrong.flow)).code, 'wrong_account');
    const again = await start({ account_id: account.id });
    await signIn(again, 'P.a.t.Example@googlemail.com');
    assert.deepEqual(await status(again.flow), { state: 'connected', account_id: account.id, calendar: true });
    const [resumed] = await accounts();
    assert.deepEqual([resumed.is_active, resumed.username, resumed.email_address], [1, 'P.a.t.Example@googlemail.com', NAME]);
  });

  await t.test('a Gmail account with an app password is converted in place and keeps its mail; an Outlook one is not Google\'s', async () => {
    const id = crypto.randomUUID(), address = 'Tess.Example@gmail.com';
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, ?, 'gmail', ?, 'imap.gmail.com', 'smtp.gmail.com', ?)`, [id, people.ids.member, address, address, encrypt('app-password')]);
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, subject, remote_gmail_msgid)
      VALUES (UUID(), ?, ?, 'a@example.test', '[]', 'Kept', '1781234567890')`, [people.ids.member, id]);
    const converting = await start({ account_id: id });
    await signIn(converting, 'tessexample@gmail.com');
    assert.deepEqual(await status(converting.flow), { state: 'connected', account_id: id, calendar: true });
    const converted = (await accounts()).find(row => row.id === id);
    assert.deepEqual([converted.provider, converted.username, converted.email_address, converted.imap_host], ['google', 'tessexample@gmail.com', address, 'imap.gmail.com']);
    assert.equal(google.holder(logins.at(-1).access_token), 'tessexample@gmail.com');
    const [kept] = (await pool.query<FixtureValue[]>('SELECT remote_gmail_msgid FROM emails WHERE mail_account_id = ?', [id]))[0];
    assert.equal(kept.remote_gmail_msgid, '1781234567890');

    const outlook = crypto.randomUUID();
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, 'pat@contoso.example.test', 'microsoft', 'pat@contoso.example.test', 'outlook.office365.com', 'smtp.office365.com', 'stored')`, [outlook, people.ids.member]);
    assert.equal((await blair.request('POST', '/api/mail/oauth/google', { account_id: outlook })).status, 400);
    // A Google account whose servers came from elsewhere (a restored archive) never gets a token for them.
    const { mailLogin } = require('../dist/src/services/mail-host-policy') as typeof import('../src/services/mail-host-policy');
    const tokenRequests = google.requests.length;
    for (const [imap, smtp] of [['imap.mail.example.test', 'smtp.gmail.com'], ['imap.gmail.com', 'smtp.mail.example.test']]) {
      const foreign = crypto.randomUUID();
      await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password, is_active)
        VALUES (?, ?, ?, 'google', ?, ?, ?, 'stored', FALSE)`, [foreign, people.ids.member, `${foreign}@gmail.com`, `${foreign}@gmail.com`, imap, smtp]);
      assert.equal((await blair.request('POST', '/api/mail/oauth/google', { account_id: foreign })).body.error, 'This account is not a Google mailbox.');
      const [[row]] = await pool.query<FixtureValue[]>('SELECT * FROM mail_accounts WHERE id = ?', [foreign]);
      await assert.rejects(mailLogin({ ...row, access_token: 'at-held' }), { status: 400, code: 'MAIL_SERVERS_NOT_PROVIDER' });
    }
    assert.equal(google.requests.length, tokenRequests);
  });

  await t.test('the account routes can neither make a Google account nor change its login', async () => {
    const made = await blair.request('POST', '/api/mail/accounts', { email_address: 'sam@gmail.com', provider: ' Google', encrypted_password: 'x',
      imap_host: 'imap.gmail.com', smtp_host: 'smtp.gmail.com' });
    assert.equal(made.body.code, 'GOOGLE_SIGN_IN_REQUIRED');
    const [account] = await accounts();
    for (const change of [{ encrypted_password: 'x' }, { imap_host: 'imap.example.test' }, { username: 'sam@gmail.com' }, { is_active: true }]) {
      const refused = (await blair.request('PUT', `/api/mail/accounts/${account.id}`, change)).body;
      assert.deepEqual([refused.code, refused.error], ['GOOGLE_SIGN_IN_REQUIRED', 'This mailbox signs in with Google. Use Sign in with Google instead.'], JSON.stringify(change));
    }
    assert.equal((await accounts())[0].encrypted_password, account.encrypted_password);
  });

  await t.test('a refused client secret at a sign-in marks the registration and tells administrators', async () => {
    const [[session]] = await pool.query<FixtureValue[]>('SELECT id FROM sessions WHERE user_id = ?', [people.ids.admin]);
    await pool.execute(`INSERT INTO push_subscriptions (id, user_id, session_id, endpoint, endpoint_hash, p256dh, auth)
      VALUES (UUID(), ?, ?, 'https://push.example.test/admin', SHA2('push-admin', 256), 'p256dh', 'auth')`, [people.ids.admin, session.id]);
    await registerGoogle(oauth, { secret: encrypt('not-the-secret') });
    const started = await start();
    await signIn(started, 'uma@example.test');
    assert.equal((await status(started.flow)).code, 'refused');
    assert.ok((await oauth.loadRegistration()).refused_since);
    const [notices] = await pool.query<FixtureValue[]>("SELECT payload FROM notification_events WHERE kind = 'provider-registration' AND user_id = ?", [people.ids.admin]);
    assert.equal(notices.length, 1);
    assert.match(notices[0].payload.dedupeKey, /^provider-registration:refused:google:/);
    assert.deepEqual([notices[0].payload.title, notices[0].payload.url], ['Google sign-in', '/admin/google']);
  });

  // No answer, log line or stored notice carries a token or the secret.
  const tokens = google.requests.flatMap(request => [request.form.code, request.form.refresh_token, request.form.client_secret]).filter(Boolean);
  for (const token of tokens) assert.ok(!lines.join('\n').includes(token));
});
