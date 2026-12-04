import { X509Certificate } from 'node:crypto';
import type { ParsedMail } from 'mailparser';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SmimeDetail, SmimeSignatureState } from '../contracts/smime';
import { db } from '../state';
import { log } from '../log';
import { KEY_PATH, opensslStatus, runOpenssl } from '../security/openssl';
import { addressesOf, decryptionKeys, purposesOf } from './smime-certificates';
import { fingerprintOf, nameOf, pemBlocks, trustList } from './smime-trust';
import { isSectionRestoreActive } from './restore-locks';
import { publishMailChanged } from './realtime';

// S/MIME of a received message. Only a whole message is handled (its own
// top-level type); a signed or encrypted part inside another message stays an
// attachment. For a signature that holds, what is stored and shown is the
// content OpenSSL returned as verified, never the outer parse. An encrypted
// message is decrypted with the account's keys and stored readable; one level
// down, a signature inside it is checked. Nothing here throws: a failure is
// `unchecked` (or `locked`), and the import goes on.

interface SmimeColumns { smime_signature: string | null; smime_encryption: string | null; smime_detail: string | null }
type Content = Pick<ParsedMail, 'text' | 'html' | 'attachments'>;
interface Account { userId: string; accountId: string }
/** `content` replaces the message's body and attachments when set. */
interface Opened { columns: SmimeColumns; content: Content | null }
// Every key present, even an absent text: nothing of the outer, unsigned parse or its headers may survive the spread over it.
const only = ({ text, html, attachments }: ParsedMail): Content => ({ text, html, attachments });

const NONE: SmimeColumns = { smime_signature: null, smime_encryption: null, smime_detail: null };
const LOCKED: Opened = { columns: { ...NONE, smime_encryption: 'locked' }, content: null };
// The DER of a CMS AuthEnvelopedData (AES-GCM) starts with this content type: its ciphertext cannot be changed unnoticed.
const AUTH_ENVELOPED = Buffer.from('060b2a864886f70d0109100117', 'hex');
const SIGNATURE_TYPE = /^application\/(x-)?pkcs7-signature$/i;
const withoutSignature = (parsed: ParsedMail): Content => ({ text: parsed.text, html: parsed.html, attachments: parsed.attachments.filter(attachment => !SIGNATURE_TYPE.test(attachment.contentType)) });

function kindOf(parsed: ParsedMail) {
  const header = parsed.headers.get('content-type') as { value?: string; params?: Record<string, string> } | undefined;
  const type = String(header?.value || '').toLowerCase();
  if (type === 'multipart/signed') return SIGNATURE_TYPE.test(header?.params?.protocol || '') ? 'signed' : null;
  if (/^application\/(x-)?pkcs7-mime$/.test(type)) return /^signed-data$/i.test(header?.params?.['smime-type'] || '') ? 'opaque' : 'encrypted';
  return null;
}

const signed = (state: SmimeSignatureState, detail: Omit<SmimeDetail, 'v'> = {}): SmimeColumns =>
  ({ ...NONE, smime_signature: state, smime_detail: JSON.stringify({ v: 1, ...detail }) });

function smimeDetail(text: unknown): SmimeDetail | null {
  try { return typeof text === 'string' ? JSON.parse(text) as SmimeDetail : null; } catch { return null; }
}

/** The message's one From address, in lower case; null for none, several or a group. */
function fromAddress(parsed: ParsedMail) {
  const from = parsed.from?.value || [];
  return from.length === 1 && !from[0].group && from[0].address ? from[0].address.toLowerCase() : null;
}

/**
 * The trusted run checks the signature against the content and the signer
 * against the trust list at the arrival time; when it fails, a run without
 * the trust list tells a broken signature (exit 4) from an unknown or
 * out-of-date signer.
 */
async function verify(raw: Buffer, arrivedAt: Date) {
  const { pem, version } = await trustList();
  const maxOutput = raw.length + 1024 * 1024;
  const outputs = ['signer', 'certs'];
  const trusted = await runOpenssl({ input: raw, maxOutput, outputs, files: { trust: pem },
    args: file => ['cms', '-verify', '-CAfile', file('trust'), '-no-CApath', '-no-CAstore', '-purpose', 'smimesign', '-partial_chain',
      '-attime', String(Math.floor(arrivedAt.getTime() / 1000)), '-signer', file('signer'), '-certsout', file('certs')] });
  const result = trusted.outcome === 'ok' ? trusted : await runOpenssl({ input: raw, maxOutput, outputs,
    args: file => ['cms', '-verify', '-noverify', '-signer', file('signer'), '-certsout', file('certs')] });
  const certs = (name: string) => pemBlocks(result.outputs[name]?.toString('utf8') || '').map(block => new X509Certificate(block));
  return { outcome: result.outcome, trusted: trusted.outcome === 'ok', content: result.stdout, signer: certs('signer')[0], certs: certs('certs'), version };
}

/** A correspondent's certificates that name their From address and can encrypt, from a valid signature: shared by the organisation. */
async function collect(address: string, certs: X509Certificate[]) {
  for (const cert of certs) {
    if (!addressesOf(cert).includes(address)) continue;
    const fingerprint = fingerprintOf(cert);
    const [seen] = await db.execute<ResultSetHeader>('UPDATE smime_peer_certificates SET last_seen_at = UTC_TIMESTAMP() WHERE email = ? AND fingerprint256 = ?', [address, fingerprint]);
    if (seen.affectedRows || !(await purposesOf(cert)).can_encrypt) continue;
    const chain = certs.filter(other => other !== cert && other.ca).map(other => other.toString()).join('') || null;
    await db.execute('INSERT IGNORE INTO smime_peer_certificates (email, fingerprint256, certificate, chain, not_before, not_after) VALUES (?, ?, ?, ?, ?, ?)',
      [address, fingerprint, cert.toString(), chain, cert.validFromDate, cert.validToDate]);
  }
}

/** A signed message's state and the content to store: the verified content when the signature holds. */
async function checkSignature(raw: Buffer, parsed: ParsedMail, kind: 'signed' | 'opaque', from: string | null, arrivedAt: Date): Promise<Opened> {
  // The detached signature is not listed as an attachment in any state.
  let content: Content | null = kind === 'signed' ? withoutSignature(parsed) : null;
  if (!(await opensslStatus()).available) return { columns: signed('unchecked'), content };
  const { parseMessage } = require('./mail-engine/content') as typeof import('./mail-engine/content');
  const checked = await verify(raw, arrivedAt);
  if (checked.outcome === 'refused') {
    // An opaque message's text is inside the signature: unpacked without checking, shown under "invalid".
    const unpacked = kind === 'opaque' ? await runOpenssl({ input: raw, maxOutput: raw.length + 1024 * 1024, args: () => ['cms', '-verify', '-noverify', '-nosigs'] }) : null;
    if (unpacked?.outcome === 'ok') content = only(await parseMessage(unpacked.stdout));
    return { columns: signed('invalid'), content };
  }
  if (checked.outcome !== 'ok' || !checked.signer) return { columns: signed('unchecked'), content };
  content = only(await parseMessage(checked.content));
  const { signer } = checked;
  const addresses = addressesOf(signer), at = arrivedAt.getTime();
  const reason = !from || !addresses.includes(from) ? 'address_mismatch' as const
    : at < signer.validFromDate.getTime() ? 'not_yet_valid' as const : at > signer.validToDate.getTime() ? 'expired' as const
      : checked.trusted ? null : 'issuer_unknown' as const;
  // A failure to collect does not change what the signature is.
  if (!reason) await collect(from!, checked.certs).catch(error => log.warn('SMIME', 'a certificate could not be collected', { code: (error as NodeJS.ErrnoException)?.code || 'Error' }));
  return { content, columns: signed(reason ? 'unverified' : 'valid', { ...(reason ? { reason } : {}), trust: checked.version,
    signer: { email: from && addresses.includes(from) ? from : addresses[0] ?? null, name: nameOf(signer.subject), issuer: nameOf(signer.issuer),
      fingerprint256: fingerprintOf(signer), not_after: signer.validToDate.toISOString() } }) };
}

/**
 * Decrypts with each key of the account, newest first: a replaced or expired certificate still opens
 * the mail encrypted to it. The message is read once into DER, so the cipher seen here is the one decrypted.
 */
async function decrypt(raw: Buffer, userId: string, accountId: string) {
  const der = await runOpenssl({ input: raw, maxOutput: raw.length, args: () => ['cms', '-cmsout', '-outform', 'DER'] });
  if (der.outcome !== 'ok') return null;
  const start = 2 + (der.stdout[1] & 0x80 ? der.stdout[1] & 0x7f : 0);
  for (const { certificate, key } of await decryptionKeys(userId, accountId)) {
    // -recip names the certificate, so a key that does not fit fails instead of decrypting with a random one; never -debug_decrypt.
    const opened = await runOpenssl({ input: der.stdout, key, files: { recip: certificate }, maxOutput: raw.length + 1024 * 1024,
      args: file => ['cms', '-decrypt', '-inform', 'DER', '-recip', file('recip'), '-inkey', KEY_PATH] });
    // Exit 0 only: a decryption that fails writes output before it does.
    if (opened.outcome === 'ok') return { content: opened.stdout, authenticated: der.stdout.subarray(start, start + AUTH_ENVELOPED.length).equals(AUTH_ENVELOPED) };
  }
  return null;
}

/** An encrypted message opened with the account's keys; `locked` when none fits. */
async function openEncrypted(raw: Buffer, parsed: ParsedMail, arrivedAt: Date, account: Account): Promise<Opened> {
  if (!(await opensslStatus()).available) return LOCKED;
  const opened = await decrypt(raw, account.userId, account.accountId);
  if (!opened) return LOCKED;
  const inner = await (require('./mail-engine/content') as typeof import('./mail-engine/content')).parseMessage(opened.content);
  const kind = kindOf(inner);
  // One level: a signature inside is checked against the outer From; anything encrypted again stays as it is.
  const checked = kind === 'signed' || kind === 'opaque' ? await checkSignature(opened.content, inner, kind, fromAddress(parsed), arrivedAt) : null;
  const state = checked?.columns.smime_signature ?? null;
  const integrity = state === 'valid' || state === 'unverified' ? 'signed' : opened.authenticated ? 'authenticated' : 'none';
  return { content: checked?.content ?? only(inner), columns: { smime_signature: state, smime_encryption: 'decrypted',
    smime_detail: JSON.stringify({ ...(smimeDetail(checked?.columns.smime_detail) ?? { v: 1 }), integrity }) } };
}

/** The S/MIME state of a whole message and, for a signed or decrypted one, the content to store. */
async function openSmime(raw: Buffer, parsed: ParsedMail, arrivedAt: Date, account: Account): Promise<Opened> {
  const kind = kindOf(parsed);
  if (!kind) return { columns: NONE, content: null };
  try {
    return kind === 'encrypted' ? await openEncrypted(raw, parsed, arrivedAt, account) : await checkSignature(raw, parsed, kind, fromAddress(parsed), arrivedAt);
  } catch (error) {
    log.warn('SMIME', 'a message could not be checked', { code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
    return kind === 'encrypted' ? LOCKED : { columns: signed('unchecked'), content: kind === 'signed' ? withoutSignature(parsed) : null };
  }
}

// One check per message at a time: opening it twice does the work once.
const checking = new Set<string>();
/**
 * Checks a message again when it is opened: mail stored before S/MIME was
 * checked (a pkcs7 attachment and no state yet), a signature checked against
 * an earlier trust list, and a locked message whose account has a key now.
 * Failures leave the row as it is. True when the stored content was replaced.
 */
async function checkOnOpening(userId: string, emailId: string) {
  if (checking.has(emailId)) return false;
  checking.add(emailId);
  try {
    const [rows] = await db.execute<RowDataPacket[]>(`SELECT e.id, e.mail_account_id, e.smime_signature, e.smime_encryption, e.smime_detail,
        e.raw_storage_path, e.raw_sha256, e.raw_bytes, e.raw_format, e.raw_verified,
        COALESCE((SELECT MIN(o.internal_date) FROM mail_remote_occurrences o WHERE o.email_id = e.id AND o.user_id = e.user_id), e.created_at) AS arrived_at,
        EXISTS (SELECT 1 FROM email_attachments a WHERE a.email_id = e.id AND a.user_id = e.user_id
          AND (a.content_type LIKE '%pkcs7-signature' OR a.content_type LIKE '%pkcs7-mime')) AS has_pkcs7,
        EXISTS (SELECT 1 FROM smime_certificates c WHERE c.user_id = e.user_id AND c.mail_account_id = e.mail_account_id) AS has_key
      FROM emails e WHERE e.id = ? AND e.user_id = ? AND e.is_draft = FALSE`, [emailId, userId]);
    const row = rows[0];
    if (!row) return false;
    // Received mail only: the own Sent copies have no raw archive and no S/MIME state of their own to find.
    const neverChecked = row.smime_signature === null && row.smime_encryption === null && row.smime_detail === null && !!Number(row.has_pkcs7) && !!row.raw_storage_path;
    const trustChanged = ['valid', 'unverified'].includes(row.smime_signature) && smimeDetail(row.smime_detail)?.trust !== (await trustList()).version;
    const keyArrived = row.smime_encryption === 'locked' && !!Number(row.has_key) && !!row.raw_storage_path;
    if ((!neverChecked && !trustChanged && !keyArrived) || await isSectionRestoreActive(userId, 'mail')) return false;
    const content = require('./mail-engine/content') as typeof import('./mail-engine/content');
    const raw = await content.readVerifiedArchive(row as Parameters<typeof content.readVerifiedArchive>[0], { root: (require('./mail') as typeof import('./mail')).MAIL_RAW_STORAGE_ROOT, userId });
    // Written only if no other check changed the row meanwhile.
    const update = (columns: SmimeColumns) => db.execute(`UPDATE emails SET smime_signature = ?, smime_encryption = ?, smime_detail = ?
      WHERE id = ? AND user_id = ? AND smime_signature <=> ? AND smime_detail <=> ?`,
    [columns.smime_signature, columns.smime_encryption, columns.smime_detail, emailId, userId, row.smime_signature, row.smime_detail]);
    if (!raw) { if (neverChecked) await update(signed('unchecked')); return false; }
    const opened = await openSmime(raw, await content.parseMessage(raw), new Date(row.arrived_at), { userId, accountId: row.mail_account_id });
    if ((neverChecked || keyArrived) && opened.content) {
      return await (require('./mail-import') as typeof import('./mail-import')).replaceMessageContent({ userId, emailId, content: opened.content, columns: opened.columns });
    }
    // Not S/MIME after all (a signature file attached to an ordinary message): marked, so it is not read again.
    if (neverChecked) await update(opened.columns === NONE ? { ...NONE, smime_detail: JSON.stringify({ v: 1 }) } : opened.columns);
    // A check that could not run (the tool failed or timed out, or the key is gone) keeps what an earlier check found.
    else if (trustChanged && opened.columns.smime_signature && opened.columns.smime_signature !== 'unchecked') await update(opened.columns);
  } catch (error) {
    log.warn('SMIME', 'a message could not be checked again', { code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
  } finally {
    checking.delete(emailId);
  }
  return false;
}

// One run per account at a time; what a run leaves is opened when it is read.
const unlocking = new Set<string>();
/** After a key is installed: the account's locked messages, newest first, at most 500, one at a time, in this process. */
async function unlockAccount(userId: string, accountId: string) {
  if (unlocking.has(accountId)) return;
  unlocking.add(accountId);
  try {
    const [rows] = await db.execute<RowDataPacket[]>(`SELECT id FROM emails WHERE user_id = ? AND mail_account_id = ? AND smime_encryption = 'locked'
      AND is_draft = FALSE ORDER BY received_at DESC, id LIMIT 500`, [userId, accountId]);
    let opened = 0;
    for (const row of rows) if (await checkOnOpening(userId, row.id)) opened++;
    if (opened) publishMailChanged(userId, accountId, 'content');
  } catch (error) {
    log.warn('SMIME', 'locked messages could not be opened', { code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
  } finally {
    unlocking.delete(accountId);
  }
}

export { checkOnOpening, openSmime, smimeDetail, unlockAccount };
export type { SmimeColumns };
