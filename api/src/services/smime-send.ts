import MailComposer from 'nodemailer/lib/mail-composer';
import addressparser from 'nodemailer/lib/addressparser';
import type Mail from 'nodemailer/lib/mailer';
import { ApiError, badRequest } from '../http/errors';
import { KEY_PATH, opensslStatus, runOpenssl } from '../security/openssl';
import { currentCertificate, recipientCertificates } from './smime-certificates';
import { msg } from '../i18n';

// A signed message is clear-signed (multipart/signed, SHA-256): built once by
// nodemailer, its Content-* headers and body signed by OpenSSL, the other
// headers put back in front. The Bcc line never reaches the message: Bcc
// recipients are in the envelope only. A request to sign never ends in an
// unsigned send: without a usable certificate or tool it is refused. An
// encrypted message is signed first, then encrypted (AES-256-CBC, read by
// every S/MIME program) to every To and Cc recipient and to the sender, so the
// provider's copy in Sent can be read; Bcc would show in the recipient list,
// so it is refused.

// UniHub's own words for a failure in which nothing was sent (errors.ts keeps a 502's message when exposed).
const notSigned = (code: string, message: string) => Object.assign(new ApiError(502, code, message), { expose: true });

const addressesIn = (value: Mail.Options['to']) => addressparser(([] as unknown[]).concat(value ?? []).join(', '), { flatten: true }).map(entry => entry.address.toLowerCase());

/** The certificates to encrypt to, the sender's own last; refused, naming them, when anyone has none. */
async function encryptionCertificates(userId: string, accountId: string, mail: Mail.Options) {
  if (addressesIn(mail.bcc).length) throw badRequest('SMIME_BCC', 'Encrypted mail cannot have Bcc recipients. Send it to them separately.');
  const found = await recipientCertificates([...new Set([...addressesIn(mail.to), ...addressesIn(mail.cc)])]);
  const own = await currentCertificate(userId, accountId, 'can_encrypt');
  const missing = [...found].filter(([, entry]) => !entry.certificate).map(([address]) => address).concat(own ? [] : [String((mail.from as Mail.Address).address).toLowerCase()]);
  if (missing.length) throw badRequest('SMIME_NO_RECIPIENT_CERTIFICATE', msg`No certificate to encrypt to for ${missing.join(', ')}.`, { addresses: missing });
  return [...new Set([...[...found.values()].map(entry => entry.certificate!), own!.certificate])];
}

async function signedMessage(userId: string, accountId: string, mail: Mail.Options, encrypt = false) {
  const certificate = await currentCertificate(userId, accountId);
  if (!certificate) throw badRequest('SMIME_NO_CERTIFICATE', 'This account has no valid certificate to sign with.');
  const recipients = encrypt ? await encryptionCertificates(userId, accountId, mail) : [];
  if (!(await opensslStatus()).available) throw notSigned('SMIME_UNAVAILABLE', 'OpenSSL is not available on this server, so the message was not signed or sent.');
  const compiled = new MailComposer(mail).compile();
  const built = await compiled.build();
  const end = built.indexOf('\r\n\r\n');
  const outer: string[] = [], inner: string[] = [];
  // nodemailer writes 7-bit headers; a folded header continues on lines that start with white space.
  for (const header of built.subarray(0, end).toString('latin1').split(/\r\n(?![ \t])/)) {
    const name = header.slice(0, header.indexOf(':')).trim().toLowerCase();
    if (name.startsWith('content-')) inner.push(header);
    else if (name !== 'mime-version' && name !== 'bcc') outer.push(header);
  }
  const part = Buffer.concat([Buffer.from(`${inner.join('\r\n')}\r\n`, 'latin1'), built.subarray(end + 2)]);
  const signed = await runOpenssl({ input: part, key: certificate.key, maxOutput: part.length + 1024 * 1024,
    files: { signer: certificate.certificate, ...(certificate.chain ? { chain: certificate.chain } : {}) },
    args: file => ['cms', '-sign', '-md', 'sha256', '-inkey', KEY_PATH, '-signer', file('signer'), ...(certificate.chain ? ['-certfile', file('chain')] : []), '-crlfeol'] });
  if (signed.outcome !== 'ok') throw notSigned('SMIME_SIGN_FAILED', 'The message could not be signed, so it was not sent.');
  // OpenSSL ends the signature's base64 lines with a bare LF; the signed part is CRLF already.
  let body = signed.stdout.toString('latin1').replace(/\r?\n/g, '\r\n');
  if (encrypt) {
    const files = Object.fromEntries(recipients.map((pem, index) => [`recipient${index}`, pem]));
    const encrypted = await runOpenssl({ input: Buffer.from(body, 'latin1'), files, maxOutput: body.length * 2 + 1024 * 1024,
      args: file => ['cms', '-encrypt', '-aes-256-cbc', '-crlfeol', ...recipients.map((_, index) => file(`recipient${index}`))] });
    if (encrypted.outcome !== 'ok') throw notSigned('SMIME_ENCRYPT_FAILED', 'The message could not be encrypted, so it was not sent.');
    body = encrypted.stdout.toString('latin1').replace(/\r?\n/g, '\r\n');
  }
  return { raw: Buffer.from(`${outer.join('\r\n')}\r\n${body}`, 'latin1'), envelope: compiled.getEnvelope(), messageId: compiled.messageId() };
}

/** The S/MIME part of a send or draft request; encrypting always signs. */
function smimeRequest(value: unknown) {
  if (value === undefined || value === null) return { sign: false, encrypt: false };
  if (typeof value !== 'object') throw badRequest('SMIME_INVALID', 'smime must be an object');
  const request = value as { sign?: unknown; encrypt?: unknown };
  return { sign: request.sign === true || request.encrypt === true, encrypt: request.encrypt === true };
}

export { signedMessage, smimeRequest };
