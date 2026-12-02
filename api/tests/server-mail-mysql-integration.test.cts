import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
// The synthetic SMTP peer listens on loopback, which only a trusted host may reach.
process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const http = require('node:http') as typeof import('node:http');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { trySelfSigned, listen, smtpPeer } = require('./helpers/mail-peers.cts') as import('./helpers/mail-peers.cts').MailPeerHelpers;

// Server mail, invitations by mail and the password reset, through the real
// request handler on the disposable database and a real SMTP peer over TLS.
test('server mail: settings, invitations and the password reset by mail', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => { lines.push(line); }));
  const pool = await withTestDatabase(t);
  const cert = trySelfSigned('localhost');
  if (!cert) { t.skip('openssl unavailable'); return; }
  const people = await seedPeople(t, pool);
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const { admin, member: blair, stranger: casey } = people.clients;
  const { password, ids, groups, api } = people;
  const own = `https://${new URL(api.origin).host}`;
  const { fingerprint256 } = cert;

  const messages: string[] = [], commands: string[] = [];
  const good = await listen(smtpPeer(cert, commands, { implicit: true, messages }));
  const refusing = await listen(smtpPeer(cert, [], { implicit: true, refuseRecipients: true }));
  t.after(() => Promise.all([good.close(), refusing.close()]));

  const settings = { host: 'localhost', port: good.port, security: 'tls', username: 'mailer', password: 'smtp-fixture-secret',
    from_address: 'unihub@example.test', from_name: 'Example Org', public_origin: own, current_password: password };
  const put = (body: Record<string, unknown>) => admin.request('PUT', '/api/admin/server-mail', { ...settings, ...body });
  const sendTest = async () => (await admin.request('POST', '/api/admin/server-mail/test')).body as FixtureValue;
  const decoded = (raw: string) => raw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  // The next mail the peer received, and to whom.
  let seen = 0;
  async function nextMail() {
    for (let waited = 0; messages.length <= seen; waited += 50) {
      if (waited > 10000) assert.fail('no mail arrived');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const text = decoded(messages[seen++]);
    return { to: /^To: (.*)$/m.exec(text)?.[1]?.trim(), text };
  }
  const linkIn = (text: string, page: string) => new RegExp(`${own.replace(/[.:/]/g, '\\$&')}/${page}#([A-Za-z0-9_-]{43})`).exec(text)?.[1];

  await t.test('settings: administrators only, with their password, the password never shown, a public address from the allowed ones', async () => {
    assert.equal((await blair.request('GET', '/api/admin/server-mail')).status, 403);
    assert.equal((await blair.request('PUT', '/api/admin/server-mail', settings)).status, 403);
    // An administrator who is not the owner cannot point reset links at a server they control.
    await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [ids.member]);
    assert.equal((await blair.request('PUT', '/api/admin/server-mail', settings)).status, 403);
    assert.equal((await blair.request('DELETE', '/api/admin/server-mail', { current_password: password })).status, 403);
    await pool.execute("UPDATE users SET role = 'user' WHERE id = ?", [ids.member]);
    assert.deepEqual((await admin.request('GET', '/api/admin/server-mail')).body, { settings: null, origins: [own] });
    assert.equal((await sendTest()).kind, 'not_set_up');
    assert.equal((await put({ current_password: undefined })).body.code, 'ADMIN_PASSWORD_REQUIRED');
    assert.equal((await put({ current_password: 'not-the-password' })).body.code, 'ADMIN_PASSWORD_INCORRECT');
    for (const origin of ['https://elsewhere.example.test', own.replace('https:', 'http:')]) {
      assert.equal((await put({ public_origin: origin })).body.code, 'SERVER_MAIL_ORIGIN_REFUSED', origin);
    }
    assert.equal((await put({ security: 'none' })).status, 400, 'no unencrypted connection');
    assert.equal((await put({ from_name: 'Example\r\nBcc: someone@example.test' })).status, 400, 'no line break in the From line');
    assert.equal((await put({ password: '' })).status, 400, 'a user name needs a password');

    assert.equal((await put({})).status, 200);
    const [[stored]] = await pool.query<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'server_mail'");
    assert.ok(!String(stored.setting_value).includes(settings.password), 'stored encrypted');
    // A certificate that does not verify is shown, then confirmed.
    const untrusted = await sendTest();
    assert.deepEqual([untrusted.sent, untrusted.kind, untrusted.certificate?.fingerprint256], [false, 'tls_untrusted', fingerprint256]);
    assert.equal(((await admin.request('GET', '/api/admin/server-mail')).body as FixtureValue).settings.last_failure.reason, 'tls_untrusted');
    assert.equal((await put({ password: '', trusted_fingerprint256: fingerprint256 })).status, 200, 'an empty password keeps the stored one');
    assert.deepEqual(await sendTest(), { sent: true });
    const mail = await nextMail();
    assert.equal(mail.to, 'ada.admin@example.test');
    assert.ok(commands.includes('AUTH'));
    const shown = (await admin.request('GET', '/api/admin/server-mail')).body as FixtureValue;
    assert.deepEqual([shown.settings.has_password, shown.settings.password_unreadable, shown.settings.last_failure, 'password' in shown.settings], [true, false, null, false]);
    assert.equal((await put({ password: '', port: 1, trusted_fingerprint256: fingerprint256 })).status, 200);
    assert.equal((await sendTest()).kind, 'unreachable');
    assert.equal((await put({ password: '', trusted_fingerprint256: fingerprint256 })).status, 200);

    const [entries] = await pool.query<RowDataPacket[]>("SELECT action, details FROM audit_log WHERE action LIKE 'admin.server_mail_%'");
    assert.deepEqual([...new Set(entries.map(entry => entry.action))], ['admin.server_mail_changed']);
    for (const text of [JSON.stringify(shown), JSON.stringify(entries), lines.join('\n')]) assert.ok(!text.includes(settings.password), text.slice(0, 200));
  });

  let erinToken = '';
  await t.test('invitations: the mail goes to the stored address with the note and a link on the stored public address', async () => {
    const add = (body: Record<string, unknown>) => admin.request('POST', '/api/admin/users', { role: 'user', current_password: password, ...body });
    assert.equal((await add({ email: 'x@example.test', note: 'Hello' })).body.code, 'NOTE_INVALID', 'a note only with the mail');
    assert.equal((await add({ email: 'x@example.test', send_mail: true, note: 'x'.repeat(1001) })).body.code, 'NOTE_INVALID');
    const erin = await add({ email: 'erin@example.test', full_name: 'Erin Example', send_mail: true, note: 'Welcome to the team.' });
    assert.equal(erin.status, 200, String(erin.body.error));
    assert.deepEqual(erin.body.mail, { sent: true });
    const mail = await nextMail();
    erinToken = linkIn(mail.text, 'invite')!;
    assert.equal(mail.to, 'erin@example.test');
    assert.match(mail.text, /Subject: Your UniHub account at Example Org/);
    assert.match(mail.text, /Ada Admin has set up a UniHub account for you at Example Org\.[\s\S]*Welcome to the team\./);
    assert.equal(erinToken, (erin.body.setup_link as FixtureValue).url.split('#')[1], 'the mailed link is the setup link, on the stored address');
    assert.equal((await api.client().request('POST', '/api/auth/invite/check', { token: erinToken })).status, 200);
    assert.equal((await add({ email: 'gil@example.test', send_mail: true, password: 'a-first-password-long-enough' })).body.mail, null, 'no link, no mail');

    // A failed send keeps the person and the new link, and says why.
    assert.equal((await put({ password: '', port: refusing.port, trusted_fingerprint256: fingerprint256 })).status, 200);
    const erinId = (erin.body.user as FixtureValue).id;
    const renewed = await admin.request('POST', `/api/admin/users/${erinId}/setup-link`, { current_password: password, send_mail: true });
    assert.deepEqual([renewed.status, (renewed.body.mail as FixtureValue).sent, (renewed.body.mail as FixtureValue).kind], [200, false, 'refused']);
    erinToken = (renewed.body.setup_link as FixtureValue).url.split('#')[1];
    assert.equal((await api.client().request('POST', '/api/auth/invite/check', { token: erinToken })).status, 200);
    // Without server mail: the link only.
    assert.equal((await admin.request('DELETE', '/api/admin/server-mail', { current_password: password })).status, 200);
    const hal = await add({ email: 'hal@example.test', send_mail: true });
    assert.deepEqual([hal.status, !!hal.body.setup_link, hal.body.mail], [200, true, null]);
    const [mailed] = await pool.query<RowDataPacket[]>("SELECT JSON_VALUE(details, '$.sent') AS sent FROM audit_log WHERE action = 'admin.invitation_mailed'");
    assert.deepEqual(mailed.map(row => String(row.sent)).sort(), ['0', '1']);
    assert.equal((await put({ trusted_fingerprint256: fingerprint256 })).status, 200);
  });

  await t.test('password reset: one answer for everyone, a link only for whom it is for, once, and no session', async () => {
    const reset = (path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) => api.client().request('POST', `/api/auth/password-reset/${path}`, body, headers);
    const ask = async (email: string) => {
      const reply = await reset('request', { email });
      assert.deepEqual([reply.status, reply.body], [200, { ok: true }], email);
    };
    const offered = async () => (await api.client().request('GET', '/api/auth/signup-mode')).body.password_reset;
    const policies = (values: Record<string, unknown>, path = '/api/admin/policies') => admin.request('PUT', path, { values, current_password: password });

    // Off by default: the same answer and no mail.
    assert.equal(await offered(), false);
    await ask('blair@example.test');
    assert.equal((await policies({ 'auth.password_reset_email': 'allowed' })).status, 200);
    assert.equal(await offered(), true);
    assert.equal((await policies({ 'auth.password_reset_email': 'forbidden' }, `/api/admin/groups/${groups.finance}/policies`)).status, 200);
    await pool.execute('UPDATE users SET is_active = FALSE WHERE id = ?', [ids.revoked]);
    // An unknown address, a deactivated person, one not yet set up, one a group rule excludes (Alex, in Finance).
    for (const email of ['nobody@example.test', 'drew@example.test', 'erin@example.test', 'alex@example.test']) await ask(email);
    // Forged Host headers do not reach the mailed link (a foreign Origin is refused at the boundary).
    const forged = await new Promise<number>((resolve, reject) => {
      const request = http.request(`${api.origin}/api/auth/password-reset/request`, { method: 'POST',
        headers: { host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test', 'content-type': 'application/json' } }, reply => { reply.resume(); resolve(reply.statusCode!); });
      request.on('error', reject).end(JSON.stringify({ email: 'casey@example.test' }));
    });
    assert.equal(forged, 200);
    const mail = await nextMail();
    assert.equal(mail.to, 'casey@example.test', 'nobody else got a mail');
    assert.match(mail.text, /Subject: Reset your UniHub password/);
    const token = linkIn(mail.text, 'reset-password')!;
    assert.ok(token, mail.text);
    assert.equal((await api.client().request('POST', '/api/auth/invite/check', { token: erinToken })).status, 200, 'a setup link is not touched');

    // A reset link is no setup link and the other way round.
    assert.equal((await api.client().request('POST', '/api/auth/invite/check', { token })).body.code, 'INVITE_INVALID');
    assert.equal((await reset('check', { token: erinToken })).body.code, 'RESET_INVALID');
    assert.deepEqual((await reset('check', { token })).body, { email: 'casey@example.test', minimum: 12 });
    assert.equal((await reset('complete', { token, password: 'too-short' })).body.code, 'PASSWORD_TOO_SHORT');
    const done = await reset('complete', { token, password: 'casey-new-password-1' });
    assert.deepEqual([done.status, done.body, done.headers['set-cookie']], [200, { ok: true }, undefined]);
    assert.equal((await casey.request('GET', '/api/auth/me')).status, 401, 'every session ended');
    assert.equal((await reset('complete', { token, password: 'casey-new-password-2' })).body.code, 'RESET_INVALID', 'once');
    assert.equal((await api.client().request('POST', '/api/auth/signin', { email: 'casey@example.test', password })).status, 401);
    assert.equal((await api.client().request('POST', '/api/auth/signin', { email: 'casey@example.test', password: 'casey-new-password-1' })).status, 200);
    assert.match((await nextMail()).text, /password of your UniHub account at Example Org was changed/);

    // Switched off while a link is out, and an expired link.
    await ask('casey@example.test');
    const offToken = linkIn((await nextMail()).text, 'reset-password')!;
    assert.equal((await policies({ 'auth.password_reset_email': 'forbidden' })).status, 200);
    assert.equal((await reset('complete', { token: offToken, password: 'casey-new-password-3' })).body.code, 'RESET_INVALID');
    assert.equal((await policies({ 'auth.password_reset_email': 'allowed' })).status, 200);
    await ask('casey@example.test');
    const expiring = linkIn((await nextMail()).text, 'reset-password')!;
    await pool.execute('UPDATE invites SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE user_id = ?', [ids.stranger]);
    assert.equal((await reset('complete', { token: expiring, password: 'casey-new-password-3' })).body.code, 'RESET_INVALID');
    // The fourth request of the hour: the same answer, no mail (the next mail is Blair's).
    await ask('casey@example.test');
    // The tenth request from this address; the eleventh is refused, whatever the address.
    await ask('blair@example.test');
    const first = linkIn((await nextMail()).text, 'reset-password')!;
    const over = await reset('request', { email: 'nobody@example.test' });
    assert.deepEqual([over.status, !!over.headers['retry-after']], [429, true]);
    await pool.execute("DELETE FROM login_attempts WHERE scope = 'resetIp'");

    // A replaced link, the person's own minimum, two completions at once.
    assert.equal((await admin.request('PUT', `/api/admin/groups/${groups.support}/policies`, { values: { 'auth.password_min_length': 20 }, current_password: password })).status, 200);
    await ask('blair@example.test');
    const second = (await nextMail());
    assert.equal(second.to, 'blair@example.test');
    const replacing = linkIn(second.text, 'reset-password')!;
    assert.equal((await reset('check', { token: first })).body.code, 'RESET_INVALID');
    assert.equal(((await reset('check', { token: replacing })).body as FixtureValue).minimum, 20);
    assert.equal((await reset('complete', { token: replacing, password: 'sixteen-chars-ok' })).body.code, 'PASSWORD_TOO_SHORT');
    const both = await Promise.all([1, 2].map(() => reset('complete', { token: replacing, password: 'blair-new-password-twenty' })));
    assert.deepEqual(both.map(reply => reply.status).sort(), [200, 404]);
    await nextMail();

    // A link asked before another password change stops working: the administrator's reset, the person's own change.
    await ask('blair@example.test');
    const beforeAdmin = linkIn((await nextMail()).text, 'reset-password')!;
    assert.equal((await admin.request('PUT', `/api/admin/users/${ids.member}/password`, { new_password: 'blair-set-by-the-admin-1', current_password: password })).status, 200);
    assert.equal((await reset('check', { token: beforeAdmin })).body.code, 'RESET_INVALID');
    await ask('ada.admin@example.test');
    const beforeOwn = linkIn((await nextMail()).text, 'reset-password')!;
    assert.equal((await admin.request('PUT', '/api/auth/password', { current_password: password, new_password: 'ada-changed-it-herself' })).status, 200);
    assert.equal((await reset('check', { token: beforeOwn })).body.code, 'RESET_INVALID');

    // The owner too, and the second factor is still asked at sign-in.
    await pool.execute('UPDATE users SET two_factor_enabled = TRUE, encrypted_two_factor_secret = ? WHERE id = ?', [encrypt('JBSWY3DPEHPK3PXP'), ids.admin]);
    await ask('ada.admin@example.test');
    const adaToken = linkIn((await nextMail()).text, 'reset-password')!;
    assert.equal((await reset('complete', { token: adaToken, password: 'ada-reset-by-mail-1' })).status, 200);
    const signin = await api.client().request('POST', '/api/auth/signin', { email: 'ada.admin@example.test', password: 'ada-reset-by-mail-1' });
    assert.deepEqual([signin.status, signin.body.requires2fa, signin.headers['set-cookie']], [200, true, undefined]);

    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(messages.length, seen + 1, 'only the last password-changed mail is unread');
    const [audit] = await pool.query<RowDataPacket[]>("SELECT action, COUNT(*) AS n FROM audit_log WHERE action LIKE 'auth.password_reset_%' GROUP BY action ORDER BY action");
    assert.deepEqual(audit.map(row => [row.action, Number(row.n)]), [['auth.password_reset_completed', 3], ['auth.password_reset_requested', 8]]);
  });
});
