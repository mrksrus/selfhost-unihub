import crypto, { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { SmimeIssuer } from '../contracts/smime';
import { db } from '../state';
import { withTransaction } from './transactions';

// Which certificate issuers the server believes: the system's bundle (the
// roots browsers use) followed by the issuers an administrator added on the
// Server page. No revocation lists and no OCSP: either would make the server
// call addresses named inside a stranger's certificate.

const SYSTEM_BUNDLE = '/etc/ssl/certs/ca-certificates.crt';
const ISSUERS_KEY = 'smime_trusted_issuers';
const PEM_BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

interface StoredIssuer extends SmimeIssuer { certificate: string; added_by: string | null }

const pemBlocks = (text: string) => text.match(PEM_BLOCK) || [];
const fingerprintOf = (cert: X509Certificate) => cert.fingerprint256.replace(/:/g, '').toLowerCase();
/** A certificate's CN, or its whole subject when it has none. */
function nameOf(dn: string) {
  return /^CN=(.*)$/m.exec(dn)?.[1] ?? dn.replace(/\n/g, ', ');
}

async function loadIssuers(executor: SqlExecutor = db, lock = false): Promise<StoredIssuer[]> {
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT setting_value FROM system_settings WHERE setting_key = ?${lock ? ' FOR UPDATE' : ''}`, [ISSUERS_KEY]);
  return rows.length ? JSON.parse(String(rows[0].setting_value)) as StoredIssuer[] : [];
}
/** Changes the list under its row lock, so two administrators' changes do not undo each other. */
async function changeIssuers(change: (issuers: StoredIssuer[]) => StoredIssuer[]) {
  await withTransaction(async cx => {
    await cx.execute("INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, '[]')", [ISSUERS_KEY]);
    const issuers = change(await loadIssuers(cx, true));
    await cx.execute('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?', [JSON.stringify(issuers), ISSUERS_KEY]);
  });
}

const systemBundle = (() => {
  let text: string | null = null;
  return () => text ??= (() => { try { return fs.readFileSync(SYSTEM_BUNDLE, 'utf8'); } catch { return ''; } })();
})();

let parsed: { version: string; anchors: X509Certificate[] } | null = null;
/**
 * The trust file OpenSSL gets as -CAfile and its version (stored with every
 * check, so a message is checked again when the list changes), with the
 * anchors parsed for the pages.
 */
async function trustList(executor: SqlExecutor = db) {
  const pem = [systemBundle(), ...(await loadIssuers(executor)).map(issuer => issuer.certificate)].join('\n');
  const version = crypto.createHash('sha256').update(pem).digest('hex').slice(0, 16);
  if (parsed?.version !== version) parsed = { version, anchors: pemBlocks(pem).flatMap(block => { try { return [new X509Certificate(block)]; } catch { return []; } }) };
  return { pem, version, anchors: parsed.anchors };
}

/**
 * Whether a certificate chains to the trust list through the certificates it
 * came with. It decides what the pages say and whose certificate mail is
 * encrypted to; a message's signature is checked by OpenSSL.
 */
function issuerKnown(cert: X509Certificate, chain: readonly X509Certificate[], anchors: readonly X509Certificate[]) {
  let current = cert;
  for (let depth = 0; depth < 8; depth++) {
    if (anchors.some(anchor => anchor.fingerprint256 === current.fingerprint256 && depth > 0)) return true;
    if (anchors.some(anchor => current.checkIssued(anchor) && current.verify(anchor.publicKey))) return true;
    const next = chain.find(candidate => candidate.fingerprint256 !== current.fingerprint256 && current.checkIssued(candidate) && current.verify(candidate.publicKey));
    if (!next) return false;
    current = next;
  }
  return false;
}

export { changeIssuers, fingerprintOf, issuerKnown, loadIssuers, nameOf, pemBlocks, trustList };
export type { StoredIssuer };
