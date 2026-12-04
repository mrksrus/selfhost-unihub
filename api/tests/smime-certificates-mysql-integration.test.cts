'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { smimeIssuer } = require('./helpers/smime-files.cts') as import('./helpers/smime-files.cts').SmimeFilesHelpers;

// S/MIME certificates through the real request handler on the disposable
// database, with made-up certificates: a person's own, the administrator's
// import matched by login on the organisation's mail servers, renewal, removal in
// bulk, the trusted issuers, and that no key or password ever leaves in an
// answer, a log line or the activity log.
test('S/MIME certificates: own install, the import by login, renewal, bulk removal, issuers, never a key in an answer', async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  const lines: string[] = [];
  t.after(captureLog((_level, line) => { lines.push(line); }));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { admin: ada, manager: alex, member: blair, stranger: casey } = people.clients;
  const { ids, password } = people;
  // Alex is an administrator, not the owner.
  await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [ids.manager]);
  const account = async (userId: string, address: string, login = address, host = 'imap.example.org', signedIn = true) => {
    const id = crypto.randomUUID();
    await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, encrypted_password, imap_host, last_synced_at)
      VALUES (?, ?, ?, 'imap', ?, 'stored', ?, IF(?, UTC_TIMESTAMP(), NULL))`, [id, userId, address, login, host, signedIn]);
    return id;
  };
  const accounts = {
    blair: await account(ids.member, 'blair@example.org'), blairShared: await account(ids.member, 'shared@example.org'),
    caseyShared: await account(ids.stranger, 'Shared@Example.org'), ada: await account(ids.admin, 'ada@example.org'),
    revoked: await account(ids.revoked, 'gone@example.org'),
    // Casey typed another person's address over their own login.
    caseyTyped: await account(ids.stranger, 'gone@example.org', 'casey@example.net'),
    // A login on a server outside the organisation's, and one restored that has not signed in since.
    away: await account(ids.member, 'away@example.org', 'away@example.org', 'imap.other.example'),
    fresh: await account(ids.member, 'fresh@example.org', 'fresh@example.org', 'imap.example.org', false),
  };
  await pool.execute('UPDATE users SET is_active = 0 WHERE id = ?', [ids.revoked]);
  const issuer = smimeIssuer(t);
  const file = (addresses: string | string[], options = {}) => issuer.person(addresses, options).toString('base64');
  const answers: unknown[] = [];
  const call = async (client: typeof ada, method: string, path: string, body?: unknown) => {
    const reply = await client.request(method, path, body);
    answers.push(reply.body);
    return { status: reply.status, code: reply.body.code as string | undefined, body: reply.body as FixtureValue };
  };
  const own = (client: typeof ada, accountId: string, body: unknown) => call(client, 'POST', `/api/mail/accounts/${accountId}/certificates`, body);

  // Without the tool every refusal is a 503, not only the first.
  const blairFile = file('blair@example.org'), searchPath = process.env.PATH;
  process.env.PATH = '/nonexistent';
  for (const path of [`/api/mail/accounts/${accounts.blair}/certificates`, '/api/admin/smime/import']) {
    const client = path.startsWith('/api/admin') ? ada : blair;
    const reply = await call(client, 'POST', path, { current_password: password, password: 'secret', file_base64: blairFile, files: [{ name: 'a.p12', data_base64: blairFile }] });
    assert.deepEqual([reply.status, reply.code], [503, 'SMIME_UNAVAILABLE'], path);
  }
  process.env.PATH = searchPath;

  // A person's own .p12, for an address of their own account only.
  const installed = await own(blair, accounts.blair, { file_base64: file('blair@example.org'), password: 'secret' });
  assert.equal(installed.status, 200, installed.body.error);
  assert.equal(installed.body.outcome, 'installed');
  const [mine] = installed.body.certificates;
  assert.deepEqual([mine.addresses, mine.source, mine.can_sign, mine.can_encrypt, mine.expiry, mine.issuer, mine.issuer_trusted],
    [['blair@example.org'], 'person', true, true, 'valid', 'Example Test CA', false]);
  assert.deepEqual((await own(blair, accounts.blair, { file_base64: file('other@example.org'), password: 'secret' })).code, 'SMIME_ADDRESS_MISMATCH');
  assert.deepEqual((await own(blair, accounts.blair, { file_base64: file('blair@example.org'), password: 'wrong' })).code, 'SMIME_WRONG_PASSWORD');
  assert.deepEqual((await own(blair, accounts.blair, { file_base64: file('blair@example.org', { days: -1 }), password: 'secret' })).code, 'SMIME_EXPIRED');
  const signOnly = await own(blair, accounts.blairShared, { file_base64: file('shared@example.org', { signOnly: true }), password: 'secret' });
  assert.deepEqual([signOnly.body.certificates[0].can_sign, signOnly.body.certificates[0].can_encrypt], [true, false], 'a signing-only certificate');
  for (const [method, path] of [['GET', `/api/mail/accounts/${accounts.blair}/certificates`], ['POST', `/api/mail/accounts/${accounts.blair}/certificates`],
    ['DELETE', `/api/mail/accounts/${accounts.blair}/certificates/${mine.id}`]]) {
    assert.equal((await call(casey, method, path, method === 'POST' ? { file_base64: file('blair@example.org'), password: 'secret' } : undefined)).status, 404, `a stranger: ${method}`);
  }
  const listed = (await call(blair, 'GET', '/api/mail/accounts')).body.accounts as FixtureValue[];
  assert.deepEqual(listed.find(row => row.id === accounts.blair).smime, { can_sign: true, can_encrypt: true, expires_at: mine.not_after });
  assert.equal(listed.find(row => row.id === accounts.blairShared).smime.can_encrypt, false);
  // A later certificate for the same address renews: the older one stays, replaced.
  const renewed = await own(blair, accounts.blairShared, { file_base64: file('shared@example.org'), password: 'secret' });
  assert.deepEqual([renewed.body.outcome, renewed.body.certificates.map((row: FixtureValue) => [row.can_encrypt, row.replaced])], ['renewed', [[true, false], [false, true]]]);
  const { currentCertificate } = require('../dist/src/services/smime-certificates') as typeof import('../src/services/smime-certificates');
  const signing = await currentCertificate(ids.member, accounts.blair);
  assert.ok(new crypto.X509Certificate(signing!.certificate).checkPrivateKey(crypto.createPrivateKey(signing!.key)), 'the stored key signs for the account');
  assert.equal(await currentCertificate(ids.stranger, accounts.blair), null, 'only for its owner');
  const restoreId = crypto.randomUUID();
  await pool.execute("INSERT INTO backup_restore_jobs (id, user_id, status, requested_sections) VALUES (?, ?, 'running', ?)", [restoreId, ids.member, JSON.stringify(['mail'])]);
  assert.equal((await own(blair, accounts.blair, { file_base64: file('blair@example.org'), password: 'secret' })).code, 'RESTORE_IN_PROGRESS');
  await pool.execute("UPDATE backup_restore_jobs SET status = 'completed' WHERE id = ?", [restoreId]);

  // The administrator's import: every account whose login a file names.
  const importing = (client: typeof ada, files: unknown[], extra = {}) =>
    call(client, 'POST', '/api/admin/smime/import', { current_password: password, password: 'secret', files, sign_by_default: true, ...extra });
  assert.equal((await importing(blair, [{ name: 'a.p12', data_base64: file('blair@example.org') }])).status, 403);
  assert.equal((await importing(ada, [{ name: 'a.p12', data_base64: file('blair@example.org') }], { current_password: undefined })).code, 'ADMIN_PASSWORD_REQUIRED');
  const shared = file('shared@example.org'), other = file('ada@example.org', { password: 'other' }), gone = file('gone@example.org');
  const away = file('away@example.org'), fresh = file('fresh@example.org');
  const outcome = (results: FixtureValue[]) => results.map(result => [result.name, result.outcome, result.accounts.map((row: FixtureValue) => `${row.email_address.toLowerCase()}:${row.outcome}`).sort()]);
  // With no mail server listed, even a login match waits for the administrator.
  assert.deepEqual(outcome((await importing(ada, [{ name: 'shared.p12', data_base64: shared }])).body.results),
    [['shared.p12', 'address_not_confirmed', ['shared@example.org:address_not_confirmed', 'shared@example.org:address_not_confirmed']]]);
  const servers = (client: typeof ada, body: unknown) => call(client, 'PUT', '/api/admin/smime/mail-servers', body);
  assert.equal((await servers(blair, { current_password: password, mail_servers: ['imap.example.org'] })).status, 403);
  assert.equal((await servers(ada, { mail_servers: ['imap.example.org'] })).code, 'ADMIN_PASSWORD_REQUIRED');
  for (const host of ['not a host', 'imap.example.org:993', 'imap.example.org.']) assert.equal((await servers(ada, { current_password: password, mail_servers: [host] })).code, 'SMIME_MAIL_SERVERS_INVALID', host);
  assert.deepEqual((await servers(ada, { current_password: password, mail_servers: [' IMAP.Example.org', 'imap.example.org'] })).body.mail_servers, ['imap.example.org']);
  const imported = await importing(ada, [
    { name: 'shared.p12', data_base64: shared }, { name: 'nobody.p12', data_base64: file('nobody@example.org') },
    { name: 'old.p12', data_base64: file('ada@example.org', { days: -1 }) }, { name: 'other.p12', data_base64: other },
    { name: 'gone.p12', data_base64: gone }, { name: 'notes.txt', data_base64: Buffer.from('hello').toString('base64') },
    { name: 'away.p12', data_base64: away }, { name: 'fresh.p12', data_base64: fresh },
  ]);
  assert.equal(imported.status, 200, imported.body.error);
  assert.deepEqual(outcome(imported.body.results), [
    ['shared.p12', 'installed', ['shared@example.org:installed', 'shared@example.org:renewed']],
    ['nobody.p12', 'no_account', []], ['old.p12', 'expired', []], ['other.p12', 'wrong_password', []],
    ['gone.p12', 'installed', ['gone@example.org:address_not_confirmed', 'gone@example.org:installed']], ['notes.txt', 'not_a_certificate_file', []],
    ['away.p12', 'address_not_confirmed', ['away@example.org:address_not_confirmed']], ['fresh.p12', 'address_not_confirmed', ['fresh@example.org:address_not_confirmed']],
  ]);
  assert.deepEqual([imported.body.results[0].issuer, imported.body.results[0].issuer_trusted], ['Example Test CA', false]);
  const typed = imported.body.results[4].accounts.find((row: FixtureValue) => row.mail_account_id === accounts.caseyTyped);
  assert.deepEqual([typed.username, typed.imap_host, typed.full_name], ['casey@example.net', 'imap.example.org', 'Casey Stranger']);
  // A wrong password is tried again with the file's own; a second import of the same files installs nothing twice; a sign-in counts.
  await pool.execute('UPDATE mail_accounts SET last_synced_at = UTC_TIMESTAMP() WHERE id = ?', [accounts.fresh]);
  assert.deepEqual(outcome((await importing(ada, [{ name: 'other.p12', data_base64: other, password: 'other' }, { name: 'shared.p12', data_base64: shared }, { name: 'fresh.p12', data_base64: fresh }])).body.results),
    [['other.p12', 'installed', ['ada@example.org:installed']], ['shared.p12', 'already_installed', ['shared@example.org:already_installed', 'shared@example.org:already_installed']],
      ['fresh.p12', 'installed', ['fresh@example.org:installed']]]);
  // "Install anyway" for a selection across files: each chosen account the file names installs, one it does not name is refused alone, one that does not exist is answered as such.
  assert.deepEqual(outcome((await importing(ada, [{ name: 'gone.p12', data_base64: gone, install_anyway: [accounts.caseyTyped] },
    { name: 'away.p12', data_base64: away, install_anyway: [accounts.away, accounts.blair, 'no-such-account'] }])).body.results),
  [['gone.p12', 'installed', ['gone@example.org:already_installed', 'gone@example.org:installed']], ['away.p12', 'installed', [':not_found', 'away@example.org:installed', 'blair@example.org:address_not_named']]]);
  const [[setting]] = await pool.query<FixtureValue[]>("SELECT setting_value FROM mail_account_settings WHERE mail_account_id = ? AND setting_key = 'smime_sign'", [accounts.caseyShared]);
  assert.equal(JSON.parse(setting.setting_value), true, 'an account that gets a certificate from the administrator signs by default');
  // An administrator who is not the owner: the owner's account is the owner's; the file still installs for the others.
  const both = await importing(alex, [{ name: 'both.p12', data_base64: file(['ada@example.org', 'blair@example.org']) }]);
  assert.deepEqual(outcome(both.body.results), [['both.p12', 'renewed', ['ada@example.org:owner_only', 'blair@example.org:renewed']]]);

  // The Server page, and trusting the issuer.
  const page = (await call(ada, 'GET', '/api/admin/smime')).body;
  assert.equal(page.available, true);
  assert.match(page.version, /^OpenSSL \d/);
  assert.equal(page.certificates.length, 11);
  assert.deepEqual(page.mail_servers, ['imap.example.org']);
  // The renewed ones stay, replaced, and never sign.
  const onShared = page.certificates.filter((row: FixtureValue) => row.mail_account_id === accounts.blairShared);
  const current = onShared.find((row: FixtureValue) => !row.replaced);
  assert.deepEqual([onShared.length, current.source, (await currentCertificate(ids.member, accounts.blairShared))!.id], [3, 'admin', current.id]);
  assert.deepEqual(page.unknown_issuers.map((row: FixtureValue) => row.subject), ['Example Test CA']);
  const issuers = (body: unknown, client = ada) => call(client, 'POST', '/api/admin/smime/issuers', body);
  assert.equal((await issuers({ current_password: password, certificate: page.unknown_issuers[0].certificate }, blair)).status, 403);
  assert.equal((await issuers({ certificate: issuer.ca })).code, 'ADMIN_PASSWORD_REQUIRED');
  assert.equal((await issuers({ current_password: password, certificate: 'not a certificate' })).code, 'SMIME_NOT_AN_ISSUER');
  const leaf = (await pool.query<FixtureValue[]>('SELECT certificate FROM smime_certificates LIMIT 1'))[0][0].certificate;
  assert.equal((await issuers({ current_password: password, certificate: leaf })).code, 'SMIME_NOT_AN_ISSUER', 'a person\'s certificate is no issuer');
  const der = new crypto.X509Certificate(page.unknown_issuers[0].certificate).raw.toString('base64');
  const added = await issuers({ current_password: password, certificate: der });
  assert.equal(added.status, 200, added.body.error);
  const trusted = (await call(ada, 'GET', '/api/admin/smime')).body;
  assert.deepEqual([trusted.issuers.map((row: FixtureValue) => row.subject), trusted.unknown_issuers, trusted.certificates.every((row: FixtureValue) => row.issuer_trusted)],
    [['Example Test CA'], [], true]);
  const removeIssuer = () => call(ada, 'DELETE', `/api/admin/smime/issuers/${added.body.fingerprint256}`, { current_password: password });
  assert.equal((await removeIssuer()).status, 200);
  assert.equal((await removeIssuer()).status, 404);

  // Removing: a person what they installed, an administrator any, the owner's only the owner.
  const blairs = (await call(blair, 'GET', `/api/mail/accounts/${accounts.blair}/certificates`)).body.certificates as FixtureValue[];
  const byAdmin = blairs.find(row => row.source === 'admin');
  assert.equal((await call(blair, 'DELETE', `/api/mail/accounts/${accounts.blair}/certificates/${byAdmin.id}`)).code, 'SMIME_ADMIN_INSTALLED');
  assert.equal((await call(blair, 'DELETE', `/api/mail/accounts/${accounts.blair}/certificates/${mine.id}`)).status, 200);
  const adas = (await call(ada, 'GET', `/api/mail/accounts/${accounts.ada}/certificates`)).body.certificates as FixtureValue[];
  const adminRemove = (client: typeof ada, chosen: string[], body: object = { current_password: password }) => call(client, 'DELETE', '/api/admin/smime/certificates', { ...body, ids: chosen });
  assert.equal((await adminRemove(blair, [byAdmin.id])).status, 403);
  assert.equal((await adminRemove(ada, [byAdmin.id], {})).code, 'ADMIN_PASSWORD_REQUIRED');
  // In bulk, one outcome each; nothing takes over unannounced: each account names what signs for it now.
  const removed = await adminRemove(alex, [adas[0].id, byAdmin.id, current.id, 'missing']);
  assert.deepEqual(removed.body.results.map((row: FixtureValue) => row.outcome), ['owner_only', 'removed', 'removed', 'not_found']);
  const promoted = onShared.filter((row: FixtureValue) => row.replaced && row.can_encrypt)[0];
  assert.deepEqual(removed.body.accounts.map((row: FixtureValue) => [row.email_address, row.username, row.signing_certificate_id]),
    [['blair@example.org', 'blair@example.org', null], ['shared@example.org', 'shared@example.org', promoted.id]]);
  assert.equal((await adminRemove(ada, [adas[0].id])).body.results[0].outcome, 'removed');

  // No key or password in any answer, log line or activity-log entry; keys stored encrypted.
  const stored = (await pool.query<FixtureValue[]>('SELECT encrypted_key FROM smime_certificates'))[0];
  assert.ok(stored.every(row => row.encrypted_key.startsWith('v1:')));
  const [audit] = await pool.query<FixtureValue[]>("SELECT action, details FROM audit_log WHERE action LIKE '%smime%'");
  assert.deepEqual([...new Set(audit.map(row => row.action))].sort(), ['admin.smime_certificate_removed', 'admin.smime_import', 'admin.smime_issuer_added', 'admin.smime_issuer_removed',
    'admin.smime_mail_servers_changed', 'mail.smime_certificate_installed', 'mail.smime_certificate_removed']);
  assert.equal(audit.filter(row => row.action === 'admin.smime_certificate_removed').length, 3, 'one entry per removed certificate');
  for (const text of [JSON.stringify(answers), lines.join('\n'), JSON.stringify(audit)]) {
    for (const secret of ['PRIVATE KEY', 'encrypted_key', '"secret"', 'other"', shared.slice(100, 140)]) assert.ok(!text.includes(secret), secret);
  }

  // A later certificate that has since expired replaces nothing: the older one still signs and is not offered as "Replaced".
  const lapsed = await account(ids.member, 'lapsed@example.org');
  const older = (await own(blair, lapsed, { file_base64: file('lapsed@example.org'), password: 'secret' })).body.certificates[0];
  const later = (await own(blair, lapsed, { file_base64: file('lapsed@example.org'), password: 'secret' })).body.certificates.find((row: FixtureValue) => row.id !== older.id);
  await pool.execute('UPDATE smime_certificates SET not_before = UTC_TIMESTAMP() - INTERVAL 30 DAY WHERE id = ?', [older.id]);
  await pool.execute('UPDATE smime_certificates SET not_before = UTC_TIMESTAMP() - INTERVAL 10 DAY, not_after = UTC_TIMESTAMP() - INTERVAL 1 DAY WHERE id = ?', [later.id]);
  const lapsedList = (await call(blair, 'GET', `/api/mail/accounts/${lapsed}/certificates`)).body.certificates as FixtureValue[];
  assert.deepEqual([lapsedList.find(row => row.id === older.id).replaced, (await currentCertificate(ids.member, lapsed))!.id], [false, older.id]);

  // Removed with the account and with the person.
  await pool.execute('DELETE FROM mail_accounts WHERE id = ?', [accounts.caseyShared]);
  await pool.execute('DELETE FROM users WHERE id = ?', [ids.revoked]);
  const [left] = await pool.query<FixtureValue[]>('SELECT mail_account_id FROM smime_certificates WHERE mail_account_id IN (?)', [[accounts.caseyShared, accounts.revoked]]);
  assert.deepEqual(left, []);

  // An expired certificate installs only when asked for, to open older encrypted mail.
  assert.deepEqual(outcome((await importing(ada, [{ name: 'old.p12', data_base64: file('blair@example.org', { days: -1 }) }], { install_expired: true })).body.results),
    [['old.p12', 'installed', ['blair@example.org:installed']]]);
});
