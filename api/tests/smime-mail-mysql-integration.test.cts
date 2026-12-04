'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
// Requires an initially empty, disposable MariaDB database ending in _test.
// S/MIME in mail with made-up certificates: signed and encrypted mail arriving
// through the real engine import from a synthetic IMAP peer, checked again and
// unlocked when opened through the request handler, a draft's request to sign
// and encrypt, and an encrypted send through a loopback SMTP peer.
// The SMTP peer listens on loopback.
process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = require('node:fs/promises') as typeof import('node:fs/promises');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { imapPeer, listen, smtpPeer, trySelfSigned } = require('./helpers/mail-peers.cts') as import('./helpers/mail-peers.cts').MailPeerHelpers;
const { smimeIssuer } = require('./helpers/smime-files.cts') as import('./helpers/smime-files.cts').SmimeFilesHelpers;

test('S/MIME in mail: signatures checked and messages decrypted on arrival and on opening, the shown content is the verified one, encrypted sends', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'unihub-smime-mail-'));
  const previous = { raw: process.env.MAIL_RAW_STORAGE_ROOT, attachments: process.env.MAIL_ATTACHMENT_UPLOAD_ROOT };
  process.env.MAIL_RAW_STORAGE_ROOT = path.join(uploads, 'mail-raw');
  process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = path.join(uploads, 'attachments');
  t.after(async () => {
    for (const [name, value] of [['MAIL_RAW_STORAGE_ROOT', previous.raw], ['MAIL_ATTACHMENT_UPLOAD_ROOT', previous.attachments]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await fs.rm(uploads, { recursive: true, force: true });
  });
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const people = await seedPeople(t, pool);
  const { admin: ada, member: blair, stranger: casey } = people.clients;
  const { connectImap } = require('../dist/src/services/mail-imap-client') as typeof import('../src/services/mail-imap-client');
  const { guardImapConnection, closeImapConnection } = require('../dist/src/services/mail-imap-guard') as typeof import('../src/services/mail-imap-guard');
  const { scanMailboxSlice } = require('../dist/src/services/mail-engine/sync') as typeof import('../src/services/mail-engine/sync');
  const { processBodySlice } = require('../dist/src/services/mail-engine/content') as typeof import('../src/services/mail-engine/content');
  const { readP12 } = require('../dist/src/services/smime-certificates') as typeof import('../src/services/smime-certificates');
  const { runDueScheduledSends } = require('../dist/src/services/mail-scheduled-send') as typeof import('../src/services/mail-scheduled-send');

  // Made-up people and messages, signed with the openssl command.
  const issuer = smimeIssuer(t);
  const openssl = (args: string[], input?: Buffer) => execFileSync('openssl', args, { input, stdio: ['pipe', 'pipe', 'pipe'] });
  const signerFiles = async (p12: Buffer) => {
    const bundle = await readP12(p12, 'secret');
    assert.ok(typeof bundle !== 'string');
    const base = path.join(issuer.dir, crypto.randomUUID());
    await fs.writeFile(`${base}.crt`, bundle.cert.toString());
    await fs.writeFile(`${base}.key`, bundle.keyPem);
    return { cert: `${base}.crt`, key: `${base}.key`, bundle, p12 };
  };
  const dana = await signerFiles(issuer.person('dana@example.org'));
  const expired = await signerFiles(issuer.person('dana@example.org', { days: -1 }));
  // Blair's certificates: a renewal (the older one replaced), one installed later at opening, one installed in the background.
  const [blairOld, blairNew, blairLater, blairLast] = [await signerFiles(issuer.person('blair@example.org')), await signerFiles(issuer.person('blair@example.org')),
    await signerFiles(issuer.person('blair@example.org')), await signerFiles(issuer.person('blair@example.org'))];
  const crlf = (value: Buffer) => value.toString('latin1').replace(/\r?\n/g, '\r\n');
  const message = (subject: string, mime: string, from = 'Dana Reed <dana@example.org>') => Buffer.from(
    `From: ${from}\r\nTo: blair@example.org\r\nSubject: ${subject}\r\nMessage-ID: <${crypto.randomUUID()}@example.org>\r\n${mime}`, 'latin1');
  const part = (text: string) => Buffer.from(`Content-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`);
  const sign = (signer: { cert: string; key: string }, text: string, extra: string[] = []) =>
    crlf(openssl(['cms', '-sign', '-md', 'sha256', '-inkey', signer.key, '-signer', signer.cert, '-crlfeol', ...extra], part(text)));
  const seal = (cert: string, content: string | Buffer, cipher = '-aes-256-cbc') =>
    openssl(['cms', '-encrypt', cipher, '-outform', 'DER', cert], typeof content === 'string' ? Buffer.from(content, 'latin1') : content);
  const enveloped = (der: Buffer) => `Content-Type: application/pkcs7-mime; smime-type=enveloped-data; name="smime.p7m"\r\nContent-Transfer-Encoding: base64\r\n\r\n${
    der.toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`;
  // The last byte of the next-to-last block: the padding no longer holds, and OpenSSL fails after writing most of the text.
  const garbled = seal(blairNew.cert, part('Garbage check '.repeat(20)));
  garbled[garbled.length - 17] ^= 1;
  const signedMime = sign(dana, 'Signed words');
  // OpenSSL takes a boundary by prefix and mailparser exactly: this one reads "Evil words" to mailparser.
  const boundary = /boundary="([^"]+)"/.exec(signedMime)![1];
  const twoWays = signedMime.replace(`boundary="${boundary}"`, `boundary="${boundary.slice(0, -1)}"`)
    + `--${boundary.slice(0, -1)}\r\nContent-Type: text/plain\r\n\r\nEvil words\r\n--${boundary.slice(0, -1)}--\r\n`;
  // A signed attachment-only part, its closing delimiter extended so OpenSSL stops there and mailparser reads on into unsigned text.
  const invoice = crlf(openssl(['cms', '-sign', '-md', 'sha256', '-inkey', dana.key, '-signer', dana.cert, '-crlfeol'], Buffer.from(
    'Content-Type: application/pdf; name="invoice.pdf"\r\nContent-Disposition: attachment; filename="invoice.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n')));
  const invoiceBoundary = /boundary="([^"]+)"/.exec(invoice)![1];
  const appended = invoice.replace(`--${invoiceBoundary}--`, `--${invoiceBoundary}--x`)
    + `--${invoiceBoundary}\r\nContent-Type: text/plain\r\n\r\nPlease pay to IBAN XX00 EVIL\r\n--${invoiceBoundary}--\r\n`;
  const mail = {
    appended: message('Appended', appended),
    valid: message('Valid', signedMime),
    opaque: message('Opaque', sign(dana, 'Opaque words', ['-nodetach'])),
    expired: message('Expired', sign(expired, 'Old certificate')),
    otherAddress: message('Other address', signedMime, 'Boss <boss@example.org>'),
    changed: message('Changed', signedMime.replace('Signed words', 'Signed wordz')),
    nested: message('Nested', `MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="outer"\r\n\r\n--outer\r\nContent-Type: text/plain\r\n\r\nForwarded\r\n--outer\r\n${signedMime}\r\n--outer--\r\n`),
    twoWays: message('Two ways', twoWays),
    encrypted: message('Encrypted', crlf(openssl(['cms', '-encrypt', '-aes-256-cbc', '-crlfeol', dana.cert], part('Secret')))),
    oldKey: message('Old key', enveloped(seal(blairOld.cert, part('Old key words')))),
    signedSecret: message('Signed secret', enveloped(seal(blairNew.cert, sign(dana, 'Signed secret')))),
    gcm: message('GCM', enveloped(seal(blairNew.cert, part('GCM words'), '-aes-256-gcm'))),
    garbled: message('Garbled', enveloped(garbled)),
    laterKey: message('Later key', enveloped(seal(blairLater.cert, part('Later words')))),
    lastKey: message('Last key', enveloped(seal(blairLast.cert, part('Last words')))),
    nestedEncrypted: message('Nested encrypted', `MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="outer"\r\n\r\n--outer\r\nContent-Type: text/plain\r\n\r\nForwarded\r\n--outer\r\n${
      enveloped(seal(blairNew.cert, part('Inner secret')))}--outer--\r\n`),
    before: message('Before the upgrade', sign(dana, 'Old words')),
    plain: message('Plain', 'Content-Type: text/plain\r\n\r\nNo signature\r\n'),
  };

  // Blair's mailbox at the peer, imported by the engine.
  const peer = await imapPeer();
  const sessions: FixtureValue[] = [];
  t.after(async () => { for (const session of sessions) { try { closeImapConnection(session); } catch { /* closed */ } } await peer.close(); });
  const account = { id: crypto.randomUUID(), user_id: people.ids.member, sync_mode: 'sync' };
  await pool.execute("INSERT INTO mail_accounts (id, user_id, email_address, provider, sync_mode, is_active) VALUES (?, ?, 'blair@example.org', 'custom', 'sync', TRUE)",
    [account.id, account.user_id]);
  const install = (files: { p12: Buffer }, client = blair, accountId = account.id) =>
    client.request('POST', `/api/mail/accounts/${accountId}/certificates`, { file_base64: files.p12.toString('base64'), password: 'secret' });
  assert.deepEqual([(await install(blairOld)).body.outcome, (await install(blairNew)).body.outcome], ['installed', 'renewed']);
  for (const [subject, raw] of Object.entries(mail)) peer.arrive('blair', subject, [], 'INBOX', raw);
  const imap = guardImapConnection(await connectImap({ imap: { host: '127.0.0.1', port: peer.port, user: 'blair', password: 'fixture-only',
    tls: false, keepalive: false, connTimeout: 1000, authTimeout: 1000, socketTimeout: 30000 } }), { timeoutMs: 30000 });
  sessions.push(imap);
  const folder = { folderName: 'INBOX', dbFolderName: 'inbox' };
  const scan = await scanMailboxSlice({ db: pool, connection: imap, account, folder, stream: 'recent' });
  assert.equal((await processBodySlice({ db: pool, connection: imap, account, folder, mailboxId: scan.mailboxId })).processed, Object.keys(mail).length);
  const [rows] = await pool.execute<FixtureValue[]>('SELECT id, subject, body_text, smime_signature, smime_encryption, smime_detail FROM emails WHERE mail_account_id = ?', [account.id]);
  const stored = Object.fromEntries(rows.map(row => [row.subject, { ...row, detail: JSON.parse(row.smime_detail ?? 'null') }]));
  const attachments = async (subject: string) => (await pool.execute<FixtureValue[]>('SELECT filename FROM email_attachments WHERE email_id = ?', [stored[subject].id]))[0].map(row => row.filename);
  const peers = async () => (await pool.execute<FixtureValue[]>('SELECT email FROM smime_peer_certificates'))[0].map(row => row.email);

  // On arrival, before the administrator trusts the made-up CA.
  const state = (subject: string) => [stored[subject].smime_signature, stored[subject].detail?.reason, stored[subject].smime_encryption];
  assert.deepEqual(state('Valid'), ['unverified', 'issuer_unknown', null]);
  assert.deepEqual([stored.Valid.body_text, stored.Valid.detail.signer.email, stored.Valid.detail.signer.issuer], ['Signed words\n', 'dana@example.org', 'Example Test CA']);
  assert.deepEqual(await attachments('Valid'), [], 'the signature file is not an attachment');
  assert.deepEqual([...state('Opaque'), stored.Opaque.body_text], ['unverified', 'issuer_unknown', null, 'Opaque words\n'], 'the opaque form shows its verified text');
  assert.deepEqual(state('Expired'), ['unverified', 'expired', null]);
  assert.deepEqual(state('Other address'), ['unverified', 'address_mismatch', null]);
  assert.deepEqual(state('Changed'), ['invalid', undefined, null]);
  assert.deepEqual(state('Nested'), [null, undefined, null], 'a signed part inside another message gets nothing');
  assert.deepEqual(state('Two ways'), ['unchecked', undefined, null], 'what OpenSSL cannot read is never valid, and is stored');
  assert.deepEqual(state('Encrypted'), [null, undefined, 'locked']);
  // Decrypted with the account's keys, the replaced one too, and stored readable; a signature inside is checked.
  const sealed = (subject: string) => [stored[subject].smime_encryption, stored[subject].smime_signature, stored[subject].detail?.integrity, stored[subject].body_text];
  assert.deepEqual(sealed('Old key'), ['decrypted', null, 'none', 'Old key words\n']);
  assert.deepEqual(sealed('Signed secret'), ['decrypted', 'unverified', 'signed', 'Signed secret\n']);
  assert.equal(stored['Signed secret'].detail.signer.email, 'dana@example.org');
  assert.deepEqual(sealed('GCM'), ['decrypted', null, 'authenticated', 'GCM words\n']);
  assert.deepEqual(await attachments('Old key'), [], 'the encrypted original is not an attachment once opened');
  assert.deepEqual(sealed('Garbled'), ['locked', null, undefined, null], 'a failed decryption stores none of what OpenSSL wrote');
  assert.deepEqual(sealed('Later key'), ['locked', null, undefined, null]);
  assert.deepEqual(sealed('Nested encrypted'), [null, null, undefined, 'Forwarded'], 'an encrypted part inside another message is not decrypted');
  assert.deepEqual(state('Plain'), [null, undefined, null]);
  assert.deepEqual(await peers(), [], 'nothing is collected from a signature that is not valid');

  // The administrator trusts the CA: the same message opens as valid, and Dana's certificate is collected.
  const added = await ada.request('POST', '/api/admin/smime/issuers', { current_password: people.password, certificate: issuer.ca });
  assert.equal(added.status, 200, String(added.body.error));
  const open = async (subject: string, client = blair) => {
    const reply = await client.request('GET', `/api/mail/emails/${stored[subject].id}`);
    return { status: reply.status, body: reply.body as FixtureValue };
  };
  const valid = (await open('Valid')).body.email;
  assert.deepEqual([valid.smime_signature, valid.smime_detail.signer.email, valid.body_text, valid.attachments], ['valid', 'dana@example.org', 'Signed words\n', []]);
  assert.deepEqual(await peers(), ['dana@example.org']);
  const secret = (await open('Signed secret')).body.email;
  assert.deepEqual([secret.smime_signature, secret.smime_encryption, secret.smime_detail.integrity], ['valid', 'decrypted', 'signed'], 'checked again inside a decrypted message');
  const appendedText = [stored.Appended.body_text, (await open('Appended')).body.email.body_text].filter(text => String(text).includes('Please pay'));
  assert.deepEqual(appendedText, [], 'text after the signed part is never stored, at arrival or as valid');
  const other = (await open('Other address')).body.email;
  assert.deepEqual([other.smime_signature, other.smime_detail.reason, other.smime_detail.trust], ['unverified', 'address_mismatch', valid.smime_detail.trust]);
  assert.equal((await open('Plain')).body.email.smime_earlier_signed, true, 'unsigned mail from an address that signed before');
  assert.equal((await open('Valid')).body.email.smime_earlier_signed, false);
  // A re-check that cannot run (here an archive OpenSSL cannot read) keeps the earlier result.
  await pool.execute(`UPDATE emails e JOIN emails t ON t.id = ? SET e.raw_storage_path = t.raw_storage_path, e.raw_sha256 = t.raw_sha256,
    e.raw_bytes = t.raw_bytes, e.raw_format = t.raw_format, e.raw_verified = t.raw_verified WHERE e.id = ?`, [stored['Two ways'].id, stored.Expired.id]);
  const kept = (await open('Expired')).body.email;
  assert.deepEqual([kept.smime_signature, kept.smime_detail.reason], ['unverified', 'expired']);

  // Mail stored before S/MIME was checked: the outer parse and the signature file, no state.
  const p7s = path.join(uploads, 'attachments', people.ids.member, `${crypto.randomUUID()}.p7s`);
  await fs.mkdir(path.dirname(p7s), { recursive: true });
  await fs.writeFile(p7s, 'signature');
  await pool.execute("UPDATE emails SET body_text = 'outer view', smime_signature = NULL, smime_detail = NULL WHERE id = ?", [stored['Before the upgrade'].id]);
  await pool.execute("INSERT INTO email_attachments (email_id, user_id, filename, content_type, size_bytes, storage_path) VALUES (?, ?, 'smime.p7s', 'application/pkcs7-signature', 9, ?)",
    [stored['Before the upgrade'].id, people.ids.member, p7s]);
  assert.equal((await open('Before the upgrade', casey)).status, 404);
  const [[untouched]] = await pool.execute<FixtureValue[]>('SELECT smime_signature, smime_detail FROM emails WHERE id = ?', [stored['Before the upgrade'].id]);
  assert.deepEqual([untouched.smime_signature, untouched.smime_detail], [null, null], 'a stranger\'s request checks nothing');
  const before = (await open('Before the upgrade')).body.email;
  assert.deepEqual([before.smime_signature, before.body_text, before.attachments], ['valid', 'Old words\n', []]);
  await assert.rejects(fs.stat(p7s), 'the old signature file is removed');

  // A locked message opens once its account has the key: at opening, and in the background right after an install.
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  await pool.execute(`INSERT INTO smime_certificates (id, user_id, mail_account_id, fingerprint256, certificate, encrypted_key, not_before, not_after, can_sign, can_encrypt, source)
    VALUES (UUID(), ?, ?, SHA2(UUID(), 256), ?, ?, ?, ?, 1, 1, 'person')`,
  [account.user_id, account.id, blairLater.bundle.cert.toString(), encrypt(blairLater.bundle.keyPem), blairLater.bundle.cert.validFromDate, blairLater.bundle.cert.validToDate]);
  assert.deepEqual((await open('Garbled')).body.email.attachments, [], 'a locked message offers no ciphertext to download');
  const later = (await open('Later key')).body.email;
  assert.deepEqual([later.body_text, later.smime_encryption], ['Later words\n', 'decrypted']);
  assert.equal((await install(blairLast)).status, 200);
  const lastKey = async () => (await pool.execute<FixtureValue[]>('SELECT body_text FROM emails WHERE id = ?', [stored['Last key'].id]))[0][0].body_text;
  for (let tries = 0; tries < 100 && !(await lastKey()); tries++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(await lastKey(), 'Last words\n');

  // A draft keeps the request to sign and to encrypt; a scheduled send that cannot encrypt fails instead of going out unencrypted.
  const created = await blair.request('POST', '/api/mail/drafts', { account_id: account.id, to: 'reader@example.org', subject: 'Signed draft', body: '<p>Hi</p>', smime: { sign: true } });
  assert.equal(created.status, 200, String(created.body.error));
  const draft = async (sign: boolean) => ((await blair.request('PUT', `/api/mail/drafts/${draftId}`, { smime: { sign } })).body as FixtureValue).draft.smime_signature;
  const draftId = (created.body as FixtureValue).draft.id;
  assert.equal((created.body as FixtureValue).draft.smime_signature, 'requested');
  assert.equal(await draft(false), null);
  assert.equal(await draft(true), 'requested');
  const encrypted = ((await blair.request('PUT', `/api/mail/drafts/${draftId}`, { smime: { encrypt: true } })).body as FixtureValue).draft;
  assert.deepEqual([encrypted.smime_signature, encrypted.smime_encryption], ['requested', 'requested']);
  // A stored request to encrypt alone is not sent unencrypted either.
  await pool.execute('UPDATE emails SET smime_signature = NULL WHERE id = ?', [draftId]);
  const scheduled = await blair.request('POST', `/api/mail/drafts/${draftId}/schedule`, { send_at: new Date(Date.now() + 120_000).toISOString() });
  assert.equal(scheduled.status, 200, String(scheduled.body.error));
  await runDueScheduledSends(new Date(Date.now() + 300_000));
  const [[schedule]] = await pool.execute<FixtureValue[]>('SELECT status, last_error FROM mail_scheduled_sends WHERE email_id = ?', [draftId]);
  assert.deepEqual([schedule.status, schedule.last_error], ['failed', 'No certificate to encrypt to for reader@example.org.']);

  // Whom a member can encrypt to: a colleague's certificate, one collected from a valid signature, an expired one; nothing more is told.
  const casey12 = await signerFiles(issuer.person('casey@example.org'));
  const caseyAccount = crypto.randomUUID();
  await pool.execute("INSERT INTO mail_accounts (id, user_id, email_address, provider, is_active) VALUES (?, ?, 'casey@example.org', 'custom', TRUE)", [caseyAccount, people.ids.stranger]);
  assert.equal((await install(casey12, casey, caseyAccount)).status, 200);
  const old = await signerFiles(issuer.person('old@example.org', { days: -1 }));
  await pool.execute('INSERT INTO smime_peer_certificates (email, fingerprint256, certificate, not_before, not_after) VALUES (?, SHA2(UUID(), 256), ?, ?, ?)',
    ['old@example.org', old.bundle.cert.toString(), old.bundle.cert.validFromDate, old.bundle.cert.validToDate]);
  const lookup = async () => (await blair.request('POST', '/api/mail/smime/recipients', { addresses: ['Dana@Example.org', 'casey@example.org', 'old@example.org', 'nobody@example.org'] })).body as FixtureValue;
  assert.deepEqual(await lookup(), { recipients: [{ address: 'dana@example.org', state: 'ok' }, { address: 'casey@example.org', state: 'ok' },
    { address: 'old@example.org', state: 'expired' }, { address: 'nobody@example.org', state: 'none' }] });

  // An encrypted send: signed, then encrypted to every To and Cc recipient and to the sender; Bcc and a recipient without a certificate are refused before any connection.
  const smtpCert = trySelfSigned('localhost');
  assert.ok(smtpCert, 'openssl makes the SMTP peer\'s certificate');
  const commands: string[] = [], wire: string[] = [];
  const smtp = await listen(smtpPeer(smtpCert, commands, { messages: wire }));
  t.after(smtp.close);
  await pool.execute(`UPDATE mail_accounts SET smtp_host = 'localhost', smtp_port = ?, encrypted_password = ?, allow_self_signed = TRUE, trusted_smtp_fingerprint256 = ? WHERE id = ?`,
    [smtp.port, encrypt('synthetic-password'), smtpCert.fingerprint256, account.id]);
  const send = (fields: object) => blair.request('POST', '/api/mail/send', { account_id: account.id, subject: 'Sealed', body: 'Sealed words', smime: { encrypt: true }, ...fields });
  const refused = (reply: FixtureValue) => [reply.status, reply.body.code, reply.body.details?.addresses];
  assert.deepEqual(refused(await send({ to: 'dana@example.org', bcc: 'hidden@example.org' })), [400, 'SMIME_BCC', undefined]);
  assert.deepEqual(refused(await send({ to: 'dana@example.org, nobody@example.org' })), [400, 'SMIME_NO_RECIPIENT_CERTIFICATE', ['nobody@example.org']]);
  assert.equal(wire.length, 0);
  const sent = await send({ to: 'Dana Reed <dana@example.org>', cc: 'casey@example.org' });
  assert.equal(sent.status, 200, String(sent.body.error));
  assert.match(wire[0], /^Content-Type: application\/pkcs7-mime; smime-type=enveloped-data/m);
  assert.ok(!wire[0].includes('Sealed words'));
  const wireFile = path.join(issuer.dir, 'sealed.eml');
  await fs.writeFile(wireFile, wire[0], 'latin1');
  for (const reader of [dana, casey12, blairLast]) {
    const opened = openssl(['cms', '-decrypt', '-recip', reader.cert, '-inkey', reader.key, '-in', wireFile]).toString('latin1');
    assert.match(opened, /multipart\/signed[\s\S]*Sealed words/, reader.cert);
    // The signature inside still holds after encryption (openssl exits non-zero otherwise).
    openssl(['cms', '-verify', '-noverify'], Buffer.from(opened, 'latin1'));
  }
  const [[copy]] = await pool.execute<FixtureValue[]>("SELECT smime_signature, smime_encryption FROM emails WHERE mail_account_id = ? AND folder = 'sent'", [account.id]);
  assert.deepEqual([copy.smime_signature, copy.smime_encryption], ['sent', 'sent']);

  // A removed issuer's certificates are no longer encrypted to; the sender's own still is.
  assert.equal((await ada.request('DELETE', `/api/admin/smime/issuers/${added.body.fingerprint256}`, { current_password: people.password })).status, 200);
  assert.deepEqual((await lookup()).recipients.map((row: FixtureValue) => row.state), ['none', 'none', 'none', 'none']);
  assert.deepEqual(refused(await send({ to: 'dana@example.org' })), [400, 'SMIME_NO_RECIPIENT_CERTIFICATE', ['dana@example.org']]);
  assert.equal(wire.length, 1);
});
