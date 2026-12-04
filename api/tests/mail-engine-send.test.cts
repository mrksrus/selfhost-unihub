import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs = (require('node:fs/promises') as typeof import('node:fs/promises'));
const path = (require('node:path') as typeof import('node:path'));
const os = (require('node:os') as typeof import('node:os'));

async function temporaryAttachmentRoot(t: import('node:test').TestContext) {
  const previous = process.env.MAIL_ATTACHMENT_UPLOAD_ROOT;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-send-'));
  process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.MAIL_ATTACHMENT_UPLOAD_ROOT; else process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = previous;
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

// `smtp` sends through the real nodemailer to a loopback peer with that port
// and confirmed certificate instead of a stub. `microsoft` makes the account
// one that signs in at Microsoft, with that access token. `smime` is the
// account's signing certificate ({ certificate, chain, key }).
function mailFixture(t: import('node:test').TestContext, { active = 1, disconnected = null, failCopy = false, displayName = null, smtp = null, microsoft = null, smime = null }: FixtureValue = {}) {
  const state = require.resolve('../dist/src/state');
  const nodemailer = require.resolve('nodemailer');
  const encryption = require.resolve('../dist/src/security/encryption');
  const network = require.resolve('../dist/src/security/outbound-network');
  const settings = require.resolve('../dist/src/services/module-settings');
  const mailPath = require.resolve('../dist/src/services/mail');
  // The Sent copy commits through services/transactions (via mail-engine/repository),
  // which keeps the db it was loaded with; both must reload with this fixture's state stub.
  const repository = require.resolve('../dist/src/services/mail-engine/repository');
  const transactionHelper = require.resolve('../dist/src/services/transactions');
  const oauth = require.resolve('../dist/src/services/microsoft-oauth');
  const smimeModules = ['smime-certificates', 'smime-send'].map(name => require.resolve(`../dist/src/services/${name}`));
  const paths = [state, nodemailer, encryption, network, settings, mailPath, repository, transactionHelper, oauth, ...smimeModules];
  const original = new Map(paths.map(p => [p, require.cache[p]]));
  delete require.cache[repository]; delete require.cache[transactionHelper];
  for (const p of smimeModules) delete require.cache[p];
  let sends = 0, inserts = 0, delivered: FixtureValue = null, sentCopy: FixtureValue = null;
  const attachmentRows: FixtureValue[] = [], transactions: string[] = [];
  // The Sent copy commits through a pool connection; attachment rows are only
  // visible when the same transaction committed.
  const execute = async (sql: string, params: FixtureValue[]) => {
    if (sql.includes('FROM mail_accounts')) return [[account].filter(row => row.id === params[0] && row.user_id === params[1])];
    if (sql.includes('FROM smime_certificates')) return [smime && params[0] === account.user_id && params[1] === account.id ? [{ certificate: smime.certificate, chain: smime.chain, encrypted_key: 'smime-key' }] : []];
    if (sql.includes('INSERT INTO emails')) {
      inserts++; if (failCopy) throw Error('storage offline');
      sentCopy = { message_id: params[3], from_address: params[5], from_name: params[6], cc: params[8], bcc: params[9], has_attachments: params[12], smime_signature: params[19] };
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO email_attachments')) {
      attachmentRows.push({ id: params[0], email_id: params[1], user_id: params[2], filename: params[3], content_type: params[4], storage_path: params[6] });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM email_attachments')) return [attachmentRows.filter(row => row.id === params[0] && row.user_id === params[1])];
    return [[]];
  };
  const db = { execute, async getConnection() {
    return { execute, async beginTransaction() { transactions.push('begin'); }, async commit() { transactions.push('commit'); },
      async rollback() { transactions.push('rollback'); }, release() {} };
  } };
  const account = { id: 'account-1', user_id: 'user-1', email_address: 'sender@example.test', display_name: displayName,
    imap_host: 'imap.example.test', smtp_host: 'smtp.example.test', smtp_port: smtp?.port ?? 587, encrypted_password: 'vault-ciphertext', provider: microsoft ? 'microsoft' : 'custom',
    is_active: active, disconnected_at: disconnected, allow_self_signed: smtp ? 1 : 0, trusted_smtp_fingerprint256: smtp?.fingerprint256 ?? null };
  const stubs = [
    [state, { db }],
    ...(smtp ? [] : [[nodemailer, { createTransport: () => ({ async sendMail(message: FixtureValue) { sends++; delivered = message; return { messageId: '<delivered@example.test>' }; } }) }]]),
    [encryption, { decrypt: (value: string) => value === 'smime-key' ? smime.key : 'test-placeholder' }],
    [network, { normalizeNetworkHost: (x: FixtureValue) => x, isTrustedMailHost: () => true, isPublicNetworkAddress: () => true,
      resolveNetworkHost: async () => [], resolveMailConnectionTarget: async () => ({ address: '127.0.0.1', hostname: smtp ? 'mail.example.test' : 'smtp.example.test' }) }],
    [settings, { isModuleEnabled: async () => true, isModuleBackgroundEnabled: async () => true }],
    [oauth, { accessToken: async () => microsoft, engine: { provider: { label: 'Microsoft', hosts: { imap: ['imap.example.test'], smtp: ['smtp.example.test'] } } } }],
  ];
  for (const [p, exports] of stubs) require.cache[(p as FixtureValue)] = { id: p, filename: p, loaded: true, exports } as NodeJS.Module;
  // A test with two fixtures restores the first one's stub as the "original"
  // of the second; the real transport must not inherit a stub.
  if (smtp) delete require.cache[nodemailer];
  t.after(require('./helpers/mail-service-modules.cts').evictMailServiceModules());
  t.after(require('./helpers/mail-service-modules.cts').evictMailRouteModules());
  const { sendEmail } = require(mailPath) as typeof import('../src/services/mail');
  const routes = require('../dist/src/routes/mail-messages') as typeof import('../src/routes/mail-messages');
  t.after(() => { for (const [p, entry] of original) { if (entry) require.cache[p] = entry; else delete require.cache[p]; } });
  return { send: (recipients: FixtureValue = {}, userId = account.user_id) => sendEmail({ userId, accountId: account.id }, { to: 'receiver@example.test', subject: 'Fixture', body: 'hello', ...recipients }),
    download: (attachmentId: string, userId = account.user_id) => (routes['GET /api/mail/attachments/:id'] as FixtureValue)({ url: `/api/mail/attachments/${attachmentId}` }, userId),
    get sends() { return sends; }, get inserts() { return inserts; }, get delivered() { return delivered; }, get sentCopy() { return sentCopy; },
    get attachmentRows() { return attachmentRows; }, get transactions() { return transactions; } };
}

test('inactive, disconnected and other users\' accounts cannot dispatch SMTP', async t => {
  const inactive = mailFixture(t, { active: '0' });
  await assert.rejects(inactive.send(), /inactive or disconnected/);
  assert.equal(inactive.sends, 0);
  const foreign = mailFixture(t);
  await assert.rejects(foreign.send({}, 'user-2'), /Account not found/);
  assert.equal(foreign.sends, 0);
});
test('SMTP success plus local Sent-copy failure is not reported as overall send failure', async t => {
  const root = await temporaryAttachmentRoot(t);
  const h = mailFixture(t, { failCopy: true });
  const result = await h.send({ attachments: [{ filename: 'notes.txt', contentType: 'text/plain', dataBase64: Buffer.from('kept').toString('base64') }] });
  assert.equal(h.sends, 1);
  assert.equal(h.inserts, 1);
  assert.equal(result.sent, true);
  assert.equal(result.success, true);
  assert.equal(result.sent_copy_state, 'failed');
  assert.equal(result.messageId, '<delivered@example.test>');
  assert.match(result.message!, /Do not resend/);
  assert.deepEqual(h.transactions, ['begin', 'rollback'], 'The attachment rows roll back with the email row');
  assert.deepEqual(await fs.readdir(path.join(root, 'user-1')), [], 'Staged files are discarded with the failed copy');
});
test('the Sent copy stores its attachments under the configured root and the download route streams them', async t => {
  const root = await temporaryAttachmentRoot(t);
  const h = mailFixture(t);
  const content = Buffer.from('%PDF-1.4 synthetic');
  const result = await h.send({ attachments: [{ filename: 'invoice.pdf', contentType: 'application/pdf', dataBase64: content.toString('base64') }] });
  assert.equal(result.sent_copy_state, 'confirmed');
  assert.deepEqual(h.transactions, ['begin', 'commit']);
  assert.equal(h.sentCopy.has_attachments, 1);
  assert.equal(h.attachmentRows.length, 1);
  const row = h.attachmentRows[0];
  assert.equal(row.email_id, result.sent_copy_id);
  assert.ok(row.storage_path.startsWith(path.join(root, 'user-1') + path.sep), `stored inside the owner's directory of the root: ${row.storage_path}`);
  assert.equal((await fs.stat(row.storage_path)).mode & 0o777, 0o600);
  const response = await h.download(row.id);
  assert.equal(response.__streamPath, row.storage_path);
  assert.equal(response.__contentType, 'application/pdf');
  assert.equal(response.__contentLength, content.length);
  assert.deepEqual(await fs.readFile(response.__streamPath), content);
  assert.equal((await h.download(row.id, 'other-user')).status, 404, 'Another account never sees the file');
});
test('successful local Sent copy is separately confirmed and keeps Cc and Bcc with their names', async t => {
  const h = mailFixture(t);
  const result = await h.send({ cc: '"Doe, Jane" <copy@example.test>, other@example.test', bcc: 'hidden@example.test' });
  assert.equal(h.sends, 1);
  assert.deepEqual(h.delivered.cc, ['"Doe, Jane" <copy@example.test>', 'other@example.test']);
  assert.deepEqual(h.delivered.bcc, ['hidden@example.test']);
  const MailComposer = require('nodemailer/lib/mail-composer');
  const mime = String(await new MailComposer(h.delivered).compile().build());
  assert.match(mime, /^Cc: "Doe, Jane" <copy@example.test>, other@example.test$/m);
  assert.doesNotMatch(mime, /^Bcc:/m);
  assert.deepEqual(JSON.parse(h.sentCopy.cc), ['"Doe, Jane" <copy@example.test>', 'other@example.test']);
  assert.deepEqual(JSON.parse(h.sentCopy.bcc), ['hidden@example.test']);
  assert.equal(result.sent_copy_state, 'confirmed');
  assert.match(result.sent_copy_id!, /^[0-9a-f-]{36}$/i);
});
test('a display name containing an address does not change the sender address', async t => {
  const h = mailFixture(t, { displayName: 'Jane <evil@example.net> Doe' });
  await h.send();
  assert.equal(h.sends, 1);
  assert.deepEqual(h.delivered.from, { name: 'Jane <evil@example.net> Doe', address: 'sender@example.test' });
  const MailComposer = require('nodemailer/lib/mail-composer');
  const compiled = new MailComposer(h.delivered).compile();
  assert.deepEqual(compiled.getEnvelope().from, 'sender@example.test');
  const mime = String(await compiled.build());
  assert.match(mime, /^From: "Jane <evil@example.net> Doe" <sender@example.test>$/m);
  assert.equal(h.sentCopy.from_address, 'sender@example.test');
  assert.equal(h.sentCopy.from_name, 'Jane <evil@example.net> Doe');
});

const { trySelfSigned, listen, smtpPeer } = require('./helpers/mail-peers.cts') as import('./helpers/mail-peers.cts').MailPeerHelpers;
const peerCert = trySelfSigned('mail.example.test');

test('a connection lost after the message was handed over is an unknown outcome; a refusal is an ordinary failure', { skip: !peerCert && 'openssl unavailable' }, async t => {
  const outcome = async (behaviour: FixtureValue) => {
    const commands: string[] = [];
    const peer = await listen(smtpPeer(peerCert, commands, behaviour));
    t.after(peer.close);
    const h = mailFixture(t, { smtp: { port: peer.port, fingerprint256: peerCert!.fingerprint256 } });
    const error = await h.send().then(() => null, (failure: FixtureValue) => failure);
    return { error, commands, inserts: h.inserts };
  };

  const accepted = await outcome({ afterData: 'accept' });
  assert.equal(accepted.error, null, 'the peer accepts a normal send');
  assert.equal(accepted.inserts, 1);

  // The body and its final dot reached the server, then the connection ended:
  // the server may have queued it, so this must not invite a second send.
  const dropped = await outcome({ afterData: 'drop' });
  assert.deepEqual(dropped.commands.slice(-2), ['DATA', '.']);
  assert.equal(dropped.error?.code, 'SEND_OUTCOME_UNKNOWN');
  assert.equal(dropped.error?.status, 409);
  assert.equal(dropped.inserts, 0, 'no Sent copy for a message that may not exist');

  // A server that answers and refuses the message, or a recipient before
  // DATA, proves nothing was sent: an ordinary failure, the key is released.
  // With PIPELINING, DATA goes out with the envelope, before the refusal arrives.
  for (const behaviour of [{ afterData: 'refuse' }, { refuseRecipients: true }, { refuseRecipients: true, pipelining: true }, { afterData: 'refuse', pipelining: true }]) {
    const refused = await outcome(behaviour);
    assert.ok(refused.error, JSON.stringify(behaviour));
    assert.notEqual(refused.error.code, 'SEND_OUTCOME_UNKNOWN', JSON.stringify(behaviour));
  }
});

test('a reply carries In-Reply-To and References on the wire (B-10)', { skip: !peerCert && 'openssl unavailable' }, async t => {
  const commands: string[] = [], messages: string[] = [];
  const peer = await listen(smtpPeer(peerCert, commands, { messages }));
  t.after(peer.close);
  const h = mailFixture(t, { smtp: { port: peer.port, fingerprint256: peerCert!.fingerprint256 } });
  await h.send({ subject: 'Re: Quote', inReplyTo: '<quote-1@example.test>' });
  await h.send({ subject: 'New topic' });
  assert.match(messages[0], /^In-Reply-To: <quote-1@example.test>$/m);
  assert.match(messages[0], /^References: <quote-1@example.test>$/m);
  assert.doesNotMatch(messages[1], /^(In-Reply-To|References):/m, 'a new message answers nothing');
});

test('a Microsoft mailbox sends with XOAUTH2 and its token; a refused sign-in names the setting to tick', { skip: !peerCert && 'openssl unavailable' }, async t => {
  const send = async (token: string) => {
    const commands: string[] = [];
    const peer = await listen(smtpPeer(peerCert, commands, { token: 'at-wire' }));
    t.after(peer.close);
    const h = mailFixture(t, { smtp: { port: peer.port, fingerprint256: peerCert!.fingerprint256 }, microsoft: token });
    return { error: await h.send().then(() => null, (failure: FixtureValue) => failure), commands, inserts: h.inserts };
  };
  const accepted = await send('at-wire');
  assert.equal(accepted.error, null);
  assert.ok(accepted.commands.includes('XOAUTH2-OK'));
  assert.equal(accepted.inserts, 1);
  const refused = await send('at-other');
  assert.ok(refused.commands.includes('XOAUTH2-REFUSED'));
  assert.equal(refused.error?.code, 'SMTP_SIGN_IN_REFUSED');
  assert.match(refused.error?.message, /Authenticated SMTP/);
  assert.equal(refused.inserts, 0);
});

test('a signed message verifies on the wire, keeps Bcc to the envelope and is never sent unsigned', { skip: !peerCert && 'openssl unavailable' }, async t => {
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
  const { smimeIssuer } = require('./helpers/smime-files.cts') as import('./helpers/smime-files.cts').SmimeFilesHelpers;
  const { readP12 } = require('../dist/src/services/smime-certificates') as typeof import('../src/services/smime-certificates');
  const issuer = smimeIssuer(t);
  const bundle = await readP12(issuer.person('sender@example.test'), 'secret');
  assert.ok(typeof bundle !== 'string');
  const smime = { certificate: bundle.cert.toString(), chain: bundle.chain.join(''), key: bundle.keyPem };
  const commands: string[] = [], messages: string[] = [];
  const peer = await listen(smtpPeer(peerCert, commands, { messages }));
  t.after(peer.close);
  await temporaryAttachmentRoot(t);
  const h = mailFixture(t, { smtp: { port: peer.port, fingerprint256: peerCert!.fingerprint256 }, smime });
  const result = await h.send({ cc: 'copy@example.test', bcc: 'hidden@example.test', smime: { sign: true },
    attachments: [{ filename: 'notes.txt', contentType: 'text/plain', dataBase64: Buffer.from('attached').toString('base64') }] });
  const wire = messages[0];
  assert.match(wire, /^Content-Type: multipart\/signed; protocol="application\/pkcs7-signature"; micalg="sha-256"/m);
  assert.doesNotMatch(wire, /^Bcc:/im, 'no Bcc line in the message');
  assert.equal(commands.filter(verb => verb === 'RCPT').length, 3, 'the Bcc recipient is in the envelope');
  // OpenSSL verifies it against the made-up CA, and what it verified is the first part as sent.
  const file = path.join(issuer.dir, 'wire.eml'), ca = path.join(issuer.dir, 'ca.pem');
  await fs.writeFile(file, wire, 'latin1');
  const verified = execFileSync('openssl', ['cms', '-verify', '-CAfile', ca, '-purpose', 'smimesign', '-in', file], { stdio: ['ignore', 'pipe', 'pipe'] }).toString('latin1');
  const boundary = /boundary="([^"]+)"/.exec(wire)![1];
  const start = wire.indexOf(`--${boundary}\r\n`) + boundary.length + 4;
  const firstPart = wire.slice(start, wire.indexOf(`\r\n--${boundary}`, start));
  assert.equal(verified, firstPart);
  assert.match(firstPart, /^Content-Type: multipart\/mixed/);
  assert.match(firstPart, /notes\.txt/);
  const messageId = /^Message-ID: (<[^>]+>)$/m.exec(wire)![1];
  assert.deepEqual([h.sentCopy.message_id, result.messageId, h.sentCopy.smime_signature], [messageId, messageId, 'sent'], 'the Sent copy is marked and keeps the id that was sent');

  // No certificate that can sign: refused before any connection, never sent unsigned.
  const none: string[] = [];
  const quiet = await listen(smtpPeer(peerCert, none));
  t.after(quiet.close);
  const unsigned = mailFixture(t, { smtp: { port: quiet.port, fingerprint256: peerCert!.fingerprint256 } });
  await assert.rejects(unsigned.send({ smime: { sign: true } }), (error: FixtureValue) => error.status === 400 && error.code === 'SMIME_NO_CERTIFICATE');
  assert.deepEqual([none.length, unsigned.inserts], [0, 0]);
});
