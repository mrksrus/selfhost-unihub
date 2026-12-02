import { X509Certificate } from 'node:crypto';
import type { ParsedMail } from 'mailparser';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SmimeDetail, SmimeSignatureState } from '../contracts/smime';
import { db } from '../state';
import { log } from '../log';
import { opensslStatus, runOpenssl } from '../security/openssl';
import { addressesOf, purposesOf } from './smime-certificates';
import { fingerprintOf, nameOf, pemBlocks, trustList } from './smime-trust';
import { isSectionRestoreActive } from './restore-locks';

// S/MIME of a received message. Only a whole message is handled (its own
// top-level type); a signed or encrypted part inside another message stays an
// attachment. For a signature that holds, what is stored and shown is the
// content OpenSSL returned as verified, never the outer parse. Nothing here
// throws: a failure is `unchecked`, and the import goes on.

interface SmimeColumns { smime_signature: string | null; smime_encryption: string | null; smime_detail: string | null }
type Content = Pick<ParsedMail, 'text' | 'html' | 'attachments'>;
/** `content` replaces the message's body and attachments when set. */
interface Opened { columns: SmimeColumns; content: Content | null }

const NONE: SmimeColumns = { smime_signature: null, smime_encryption: null, smime_detail: null };
const SIGNATURE_TYPE = /^application\/(x-)?pkcs7-signature$/i;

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

/** The S/MIME state of a whole message and, for a signed one, the content to store. */
async function openSmime(raw: Buffer, parsed: ParsedMail, arrivedAt: Date): Promise<Opened> {
  let content: Content | null = null;
  try {
    const kind = kindOf(parsed);
    if (!kind) return { columns: NONE, content: null };
    if (kind === 'encrypted') return { columns: { ...NONE, smime_encryption: 'locked' }, content: null };
    // The detached signature is not listed as an attachment in any state.
    if (kind === 'signed') content = { text: parsed.text, html: parsed.html, attachments: parsed.attachments.filter(attachment => !SIGNATURE_TYPE.test(attachment.contentType)) };
    if (!(await opensslStatus()).available) return { columns: signed('unchecked'), content };
    const { parseMessage } = require('./mail-engine/content') as typeof import('./mail-engine/content');
    const checked = await verify(raw, arrivedAt);
    if (checked.outcome === 'refused') {
      // An opaque message's text is inside the signature: unpacked without checking, shown under "invalid".
      const unpacked = kind === 'opaque' ? await runOpenssl({ input: raw, maxOutput: raw.length + 1024 * 1024, args: () => ['cms', '-verify', '-noverify', '-nosigs'] }) : null;
      if (unpacked?.outcome === 'ok') content = await parseMessage(unpacked.stdout);
      return { columns: signed('invalid'), content };
    }
    if (checked.outcome !== 'ok' || !checked.signer) return { columns: signed('unchecked'), content };
    content = await parseMessage(checked.content);
    const { signer } = checked;
    const from = fromAddress(parsed), addresses = addressesOf(signer), at = arrivedAt.getTime();
    const reason = !from || !addresses.includes(from) ? 'address_mismatch' as const
      : at < signer.validFromDate.getTime() ? 'not_yet_valid' as const : at > signer.validToDate.getTime() ? 'expired' as const
        : checked.trusted ? null : 'issuer_unknown' as const;
    // A failure to collect does not change what the signature is.
    if (!reason) await collect(from!, checked.certs).catch(error => log.warn('SMIME', 'a certificate could not be collected', { code: (error as NodeJS.ErrnoException)?.code || 'Error' }));
    return { content, columns: signed(reason ? 'unverified' : 'valid', { ...(reason ? { reason } : {}), trust: checked.version,
      signer: { email: from && addresses.includes(from) ? from : addresses[0] ?? null, name: nameOf(signer.subject), issuer: nameOf(signer.issuer),
        fingerprint256: fingerprintOf(signer), not_after: signer.validToDate.toISOString() } }) };
  } catch (error) {
    log.warn('SMIME', 'a message could not be checked', { code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
    return { columns: signed('unchecked'), content };
  }
}

// One check per message at a time: opening it twice does the work once.
const checking = new Set<string>();
/**
 * Checks a message again when it is opened: mail stored before S/MIME was
 * checked (a pkcs7 attachment and no state yet), and a signature checked
 * against an earlier trust list. Failures leave the row as it is.
 */
async function checkOnOpening(userId: string, emailId: string) {
  if (checking.has(emailId)) return;
  checking.add(emailId);
  try {
    const [rows] = await db.execute<RowDataPacket[]>(`SELECT e.id, e.mail_account_id, e.smime_signature, e.smime_encryption, e.smime_detail,
        e.raw_storage_path, e.raw_sha256, e.raw_bytes, e.raw_format, e.raw_verified,
        COALESCE((SELECT MIN(o.internal_date) FROM mail_remote_occurrences o WHERE o.email_id = e.id AND o.user_id = e.user_id), e.created_at) AS arrived_at,
        EXISTS (SELECT 1 FROM email_attachments a WHERE a.email_id = e.id AND a.user_id = e.user_id
          AND (a.content_type LIKE '%pkcs7-signature' OR a.content_type LIKE '%pkcs7-mime')) AS has_pkcs7
      FROM emails e WHERE e.id = ? AND e.user_id = ? AND e.is_draft = FALSE`, [emailId, userId]);
    const row = rows[0];
    if (!row) return;
    // Received mail only: the own Sent copies have no raw archive and no S/MIME state of their own to find.
    const neverChecked = row.smime_signature === null && row.smime_encryption === null && row.smime_detail === null && !!Number(row.has_pkcs7) && !!row.raw_storage_path;
    const trustChanged = ['valid', 'unverified'].includes(row.smime_signature) && smimeDetail(row.smime_detail)?.trust !== (await trustList()).version;
    if ((!neverChecked && !trustChanged) || await isSectionRestoreActive(userId, 'mail')) return;
    const content = require('./mail-engine/content') as typeof import('./mail-engine/content');
    const raw = await content.readVerifiedArchive(row as Parameters<typeof content.readVerifiedArchive>[0], { root: (require('./mail') as typeof import('./mail')).MAIL_RAW_STORAGE_ROOT, userId });
    // Written only if no other check changed the row meanwhile.
    const update = (columns: SmimeColumns) => db.execute(`UPDATE emails SET smime_signature = ?, smime_encryption = ?, smime_detail = ?
      WHERE id = ? AND user_id = ? AND smime_signature <=> ? AND smime_detail <=> ?`,
    [columns.smime_signature, columns.smime_encryption, columns.smime_detail, emailId, userId, row.smime_signature, row.smime_detail]);
    if (!raw) { if (neverChecked) await update(signed('unchecked')); return; }
    const opened = await openSmime(raw, await content.parseMessage(raw), new Date(row.arrived_at));
    if (!neverChecked) await update(opened.columns);
    else if (opened.content) await (require('./mail-import') as typeof import('./mail-import')).replaceMessageContent({ userId, emailId, content: opened.content, columns: opened.columns });
    // Not S/MIME after all (a signature file attached to an ordinary message): marked, so it is not read again.
    else await update(opened.columns === NONE ? { ...NONE, smime_detail: JSON.stringify({ v: 1 }) } : opened.columns);
  } catch (error) {
    log.warn('SMIME', 'a message could not be checked again', { code: (error as NodeJS.ErrnoException)?.code || (error as Error)?.name || 'Error' });
  } finally {
    checking.delete(emailId);
  }
}

/** The hint against a stripped signature: a certificate of this address was collected within 90 days. */
async function earlierSigned(address: string) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT 1 FROM smime_peer_certificates WHERE email = ? AND last_seen_at > UTC_TIMESTAMP() - INTERVAL 90 DAY LIMIT 1', [address.toLowerCase()]);
  return rows.length > 0;
}

export { checkOnOpening, earlierSigned, openSmime, smimeDetail };
export type { SmimeColumns };
