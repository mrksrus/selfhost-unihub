'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installMicrosoftFake, registerFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// The access tokens of a Microsoft mailbox on the disposable database with a
// made-up Microsoft: one refresh for everyone asking, the stored refresh
// token replaced at most once a day and never over a newer sign-in, and what
// each failure does to the account: a gone grant pauses it for "sign in
// again", a wrong secret or an outage leaves it as it is.
test('a Microsoft mailbox\'s tokens: one refresh at a time, "sign in again" only when Microsoft ended the grant', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const userId = people.ids.member;
  const oauth = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const { encrypt, decrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const ms = installMicrosoftFake(oauth);
  t.after(ms.restore);
  await registerFake(oauth);
  // A notification channel of the person's session, so a notification is recorded.
  const [[session]] = await pool.query<FixtureValue[]>('SELECT id FROM sessions WHERE user_id = ?', [userId]);
  await pool.execute(`INSERT INTO push_subscriptions (id, user_id, session_id, endpoint, endpoint_hash, p256dh, auth)
    VALUES (UUID(), ?, ?, 'https://push.example.test/1', SHA2('push-1', 256), 'p256dh', 'auth')`, [userId, session.id]);

  const row = async (id: string) => (await pool.query<FixtureValue[]>('SELECT * FROM mail_accounts WHERE id = ?', [id]))[0][0];
  const mailbox = async (name: string) => {
    const id = crypto.randomUUID();
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
      VALUES (?, ?, ?, 'microsoft', ?, 'outlook.office365.com', 'smtp.office365.com', ?)`, [id, userId, name, name, encrypt(ms.grant(name))]);
    return row(id);
  };
  const refreshes = () => ms.requests.filter(form => form.grant_type === 'refresh_token').length;
  // Holds Microsoft's answers until the returned function is called.
  const holdMicrosoft = () => { let release!: () => void; ms.hold = new Promise<void>(resolve => { release = resolve; }); return () => { ms.hold = null; release(); }; };
  const notices = async (id: string) => Number((await pool.query<FixtureValue[]>("SELECT COUNT(*) AS n FROM notification_events WHERE kind = 'mail-sign-in' AND source_id = ?", [id]))[0][0].n);

  await t.test('everyone asking at once gets one refresh; the token is kept until it ends', async () => {
    const pat = await mailbox('pat@contoso.example.test');
    const release = holdMicrosoft();
    const askers = Array.from({ length: 5 }, () => oauth.accessToken(pat, 'mail'));
    await new Promise(resolve => setImmediate(resolve));
    release();
    const tokens = await Promise.all(askers);
    assert.equal(new Set(tokens).size, 1);
    assert.equal(refreshes(), 1);
    assert.equal(ms.requests.at(-1)!.scope, 'offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send');
    const stored = await row(pat.id);
    assert.notEqual(decrypt(stored.encrypted_password), decrypt(pat.encrypted_password), 'the new refresh token is kept');
    assert.equal(await oauth.accessToken(stored, 'mail'), tokens[0]);
    assert.equal(refreshes(), 1);
    // Calendars get a token of their own from the same refresh token; the stored one is not replaced twice in a day.
    assert.notEqual(await oauth.accessToken(stored, 'graph'), tokens[0]);
    assert.equal((await row(pat.id)).encrypted_password, stored.encrypted_password);
  });

  await t.test('a sign-in while a refresh runs keeps its own refresh token', async () => {
    const quinn = await mailbox('quinn@contoso.example.test');
    const release = holdMicrosoft();
    const asking = oauth.accessToken(quinn, 'mail');
    const newer = encrypt(ms.grant('quinn@contoso.example.test'));
    await pool.execute('UPDATE mail_accounts SET encrypted_password = ? WHERE id = ?', [newer, quinn.id]);
    release();
    await asking;
    assert.equal((await row(quinn.id)).encrypted_password, newer);
  });

  await t.test('a grant Microsoft ended pauses the account once, keeps its mail and tells the person once', async () => {
    const rory = await mailbox('rory@contoso.example.test');
    await pool.execute("INSERT INTO mail_account_settings (mail_account_id, user_id, setting_key, setting_value) VALUES (?, ?, 'notify_detail', 'none')", [rory.id, userId]);
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, from_address, to_addresses, subject) VALUES (UUID(), ?, ?, 'a@example.test', '[]', 'Kept')`, [userId, rory.id]);
    ms.revoke('rory@contoso.example.test');
    const failures = await Promise.all([oauth.accessToken(rory, 'mail'), oauth.accessToken(rory, 'graph'), oauth.accessToken(rory, 'mail')]
      .map((asking: Promise<string>) => asking.then(() => null, (error: FixtureValue) => error)));
    assert.ok(failures.every(error => error?.authenticationFailed === true && error.kind === 'grant'));
    const paused = await row(rory.id);
    assert.deepEqual([paused.is_active, paused.encrypted_password, paused.disconnected_at], [0, null, null]);
    assert.equal(await notices(rory.id), 1);
    const [[notice]] = await pool.query<FixtureValue[]>("SELECT payload FROM notification_events WHERE kind = 'mail-sign-in' AND source_id = ?", [rory.id]);
    assert.equal(notice.payload.title, 'A mail account needs attention', 'no address at the account\'s lowest detail level');
    await assert.rejects(oauth.accessToken(rory, 'mail'));
    assert.equal(await notices(rory.id), 1, 'the same failure again tells nobody');
    assert.equal(Number((await pool.query<FixtureValue[]>('SELECT COUNT(*) AS n FROM emails WHERE mail_account_id = ?', [rory.id]))[0][0].n), 1);

    // A sign-in between the refresh and its refusal wins: the account stays connected.
    const sam = await mailbox('sam@contoso.example.test');
    ms.revoke('sam@contoso.example.test');
    const release = holdMicrosoft();
    const asking = oauth.accessToken(sam, 'mail');
    const newer = encrypt(ms.grant('sam@contoso.example.test'));
    await pool.execute('UPDATE mail_accounts SET encrypted_password = ? WHERE id = ?', [newer, sam.id]);
    release();
    await assert.rejects(asking);
    assert.deepEqual([(await row(sam.id)).is_active, (await row(sam.id)).encrypted_password], [1, newer]);
    assert.equal(await notices(sam.id), 0);
  });

  await t.test('a wrong secret or an outage touches no account; a wrong secret marks the registration until it works', async () => {
    const tess = await mailbox('tess@contoso.example.test');
    await registerFake(oauth, { secret: encrypt('not-the-secret') });
    await assert.rejects(oauth.accessToken(tess, 'mail'), (error: FixtureValue) => error.kind === 'wrong_secret' && !error.authenticationFailed);
    assert.ok((await oauth.loadRegistration()).refused_since);
    for (const outage of ['unreachable', { status: 503, body: {} }, { status: 429, body: { error: 'temporarily_unavailable' } }]) {
      ms.outage = outage as FixtureValue;
      await assert.rejects(oauth.accessToken(tess, 'mail'), (error: FixtureValue) => error.kind === 'unreachable');
    }
    // Calendars the organisation did not approve leave the mailbox working.
    ms.outage = { status: 400, body: { error: 'invalid_grant', error_codes: [65001] } };
    await assert.rejects(oauth.accessToken(tess, 'graph'), (error: FixtureValue) => error.kind === 'consent' && !error.authenticationFailed);
    ms.outage = null;
    assert.deepEqual([(await row(tess.id)).is_active, (await row(tess.id)).encrypted_password], [1, tess.encrypted_password]);
    await registerFake(oauth, { refused_since: new Date().toISOString() });
    assert.match(await oauth.accessToken(tess, 'mail'), /^at-/);
    assert.equal((await oauth.loadRegistration()).refused_since, null);
  });
});
