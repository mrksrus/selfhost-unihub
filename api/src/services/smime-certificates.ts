import crypto, { X509Certificate } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest } from '../types';
import type { SmimeAccountOutcome, SmimeAccountState, SmimeCertificate, SmimeImportInput, SmimeImportResult } from '../contracts/smime';
import { db } from '../state';
import { badRequest, conflict, forbidden, notFound } from '../http/errors';
import { decrypt, encrypt } from '../security/encryption';
import { runOpenssl } from '../security/openssl';
import { recordAuditAfter } from './audit';
import { assertMayChangePerson } from './admin-path';
import { updateSettings } from './settings';
import { fingerprintOf, issuerKnown, nameOf, pemBlocks, trustList } from './smime-trust';

// S/MIME certificates of a mail account, with their private keys stored only
// as encrypt() output (like mail passwords). Every query carries the owner.
// A person installs their own .p12 for an address of their account; the
// administrator's import attaches each file to every account whose login
// (username) it names. Nothing here returns, logs or records a key or a password.

const P12_LIMIT = 64 * 1024;
const EXPIRING_MS = 30 * 24 * 3600 * 1000;

type ReadFailure = 'wrong_password' | 'not_a_certificate_file' | 'no_key' | 'too_large';
interface Bundle { cert: X509Certificate; keyPem: string; chain: string[]; addresses: string[] }

function addressesOf(cert: X509Certificate) {
  const alt = (cert.subjectAltName || '').split(', ').filter(entry => entry.startsWith('email:')).map(entry => entry.slice(6));
  const subject = [...cert.subject.matchAll(/^emailAddress=(.*)$/gm)].map(match => match[1]);
  return [...new Set([...alt, ...subject].map(address => address.replace(/^"|"$/g, '').trim().toLowerCase()).filter(address => address.includes('@')))];
}

/** The person's certificate (the one matching the key), its key and the rest of the file as its chain. */
async function readP12(file: Buffer, password: string): Promise<Bundle | ReadFailure> {
  if (file.length > P12_LIMIT) return 'too_large';
  let result = null;
  // Files from macOS Keychain and older Windows use RC2 or 3DES, which only -legacy reads.
  for (const legacy of [[], ['-legacy']]) {
    result = await runOpenssl({ args: () => ['pkcs12', '-noenc', '-passin', 'fd:3', ...legacy], input: file, password, timeoutMs: 20_000, maxOutput: 1024 * 1024 });
    if (result.outcome === 'ok' || result.code === null) break;
  }
  if (result!.outcome !== 'ok') return result!.code !== null && /invalid password|mac verify/i.test(result!.stderr) ? 'wrong_password' : 'not_a_certificate_file';
  const text = result!.stdout.toString('utf8');
  const certs = pemBlocks(text).flatMap(pem => { try { return [new X509Certificate(pem)]; } catch { return []; } });
  for (const keyPem of text.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/g) || []) {
    const key = crypto.createPrivateKey(keyPem);
    const cert = certs.find(candidate => candidate.checkPrivateKey(key));
    if (cert) return { cert, keyPem: String(key.export({ type: 'pkcs8', format: 'pem' })), chain: certs.filter(other => other !== cert).map(other => other.toString()), addresses: addressesOf(cert) };
  }
  return 'no_key';
}

/** What the certificate may be used for, as OpenSSL's S/MIME purposes answer with it as its own anchor. */
async function purposesOf(cert: X509Certificate) {
  const can = async (purpose: string) => (await runOpenssl({ files: { cert: cert.toString() }, timeoutMs: 10_000,
    args: file => ['verify', '-purpose', purpose, '-partial_chain', '-no_check_time', '-no-CApath', '-no-CAstore', '-CAfile', file('cert'), file('cert')] })).outcome === 'ok';
  return { can_sign: await can('smimesign'), can_encrypt: await can('smimeencrypt') };
}

async function store(bundle: Bundle, account: { id: string; user_id: string }, source: 'admin' | 'person', installedBy: string): Promise<SmimeAccountOutcome> {
  const { can_sign, can_encrypt } = await purposesOf(bundle.cert);
  try {
    await db.execute(`INSERT INTO smime_certificates (id, user_id, mail_account_id, fingerprint256, certificate, chain, encrypted_key,
        not_before, not_after, can_sign, can_encrypt, source, installed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), account.user_id, account.id, fingerprintOf(bundle.cert), bundle.cert.toString(), bundle.chain.join('') || null, encrypt(bundle.keyPem),
      bundle.cert.validFromDate, bundle.cert.validToDate, can_sign ? 1 : 0, can_encrypt ? 1 : 0, source, installedBy]);
    return 'installed';
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return 'already_installed';
    throw error;
  }
}

// One .p12 at a time per person: reading one costs a child process and up to 20 seconds.
const reading = new Set<string>();
async function oneAtATime<T>(userId: string, work: () => Promise<T>): Promise<T> {
  if (reading.has(userId)) throw conflict('SMIME_BUSY', 'A certificate file is being read. Try again when it is done.');
  reading.add(userId);
  try { return await work(); } finally { reading.delete(userId); }
}

const CERTIFICATE_COLUMNS = 'c.id, c.user_id, c.mail_account_id, c.fingerprint256, c.certificate, c.chain, c.not_before, c.not_after, c.can_sign, c.can_encrypt, c.source, c.created_at';
const iso = (value: unknown) => new Date(value as string).toISOString();

/** The answer for one row, field by field: never the key. */
function toCertificate(row: RowDataPacket, anchors: readonly X509Certificate[]): SmimeCertificate {
  const cert = new X509Certificate(String(row.certificate));
  const chain = pemBlocks(String(row.chain ?? '')).map(pem => new X509Certificate(pem));
  const notAfter = new Date(row.not_after).getTime();
  return {
    id: row.id, mail_account_id: row.mail_account_id, fingerprint256: row.fingerprint256, addresses: addressesOf(cert),
    subject: nameOf(cert.subject), issuer: nameOf(cert.issuer), not_before: iso(row.not_before), not_after: iso(row.not_after),
    expiry: notAfter <= Date.now() ? 'expired' : notAfter - Date.now() < EXPIRING_MS ? 'expiring' : 'valid',
    can_sign: !!Number(row.can_sign), can_encrypt: !!Number(row.can_encrypt), source: row.source === 'admin' ? 'admin' : 'person',
    issuer_trusted: issuerKnown(cert, chain, anchors), created_at: iso(row.created_at),
  };
}

async function accountOf(userId: string, accountId: string) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id, user_id, email_address FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, userId]);
  if (!rows.length) throw notFound('MAIL_ACCOUNT_NOT_FOUND', 'Mail account not found');
  return rows[0] as { id: string; user_id: string; email_address: string };
}

async function accountCertificates(userId: string, accountId: string) {
  await accountOf(userId, accountId);
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT ${CERTIFICATE_COLUMNS} FROM smime_certificates c WHERE c.user_id = ? AND c.mail_account_id = ? ORDER BY c.not_after DESC, c.id`, [userId, accountId]);
  const { anchors } = await trustList();
  return rows.map(row => toCertificate(row, anchors));
}

const READ_REFUSALS: Record<ReadFailure | 'expired' | 'address', string> = {
  wrong_password: 'The password does not open this file.',
  not_a_certificate_file: 'This is not a .p12 or .pfx file.',
  no_key: 'The file holds no private key for its certificate.',
  too_large: 'The file is larger than 64 kB.',
  expired: 'This certificate has expired.',
  address: 'The certificate does not name this account\'s address.',
};

/** A person's own .p12 for their own account; it must name the account's address. */
async function installOwn(userId: string, accountId: string, file: Buffer, password: string, req: AuthRequest) {
  const account = await accountOf(userId, accountId);
  return oneAtATime(userId, async () => {
    const bundle = await readP12(file, password);
    if (typeof bundle === 'string') return { error: READ_REFUSALS[bundle], code: `SMIME_${bundle.toUpperCase()}`, status: 400 };
    if (bundle.cert.validToDate.getTime() <= Date.now()) return { error: READ_REFUSALS.expired, code: 'SMIME_EXPIRED', status: 400 };
    if (!bundle.addresses.includes(account.email_address.toLowerCase())) return { error: READ_REFUSALS.address, code: 'SMIME_ADDRESS_MISMATCH', status: 400 };
    if (await store(bundle, account, 'person', userId) === 'already_installed') return { error: 'This certificate is already installed.', code: 'SMIME_ALREADY_INSTALLED', status: 409 };
    await recordAuditAfter({ action: 'mail.smime_certificate_installed', actorId: userId, targetUserId: userId, req,
      details: { mail_account_id: accountId, fingerprint256: fingerprintOf(bundle.cert) } });
    return { certificates: await accountCertificates(userId, accountId) };
  });
}

/** A person removes what they installed; what an administrator installed, an administrator removes. */
async function removeOwn(userId: string, accountId: string, certificateId: string, req: AuthRequest) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT source, fingerprint256 FROM smime_certificates WHERE id = ? AND user_id = ? AND mail_account_id = ?', [certificateId, userId, accountId]);
  if (!rows.length) throw notFound('SMIME_CERTIFICATE_NOT_FOUND', 'Certificate not found');
  if (rows[0].source !== 'person') throw forbidden('SMIME_ADMIN_INSTALLED', 'An administrator installed this certificate; an administrator removes it.');
  await db.execute('DELETE FROM smime_certificates WHERE id = ? AND user_id = ?', [certificateId, userId]);
  await recordAuditAfter({ action: 'mail.smime_certificate_removed', actorId: userId, targetUserId: userId, req,
    details: { mail_account_id: accountId, fingerprint256: rows[0].fingerprint256 } });
}

/**
 * The administrator's import: each file attaches to every mail account whose login it names, because the
 * mail server checked that login; an account whose free-text address alone matches waits for "Install anyway".
 */
async function importFiles(adminId: string, input: SmimeImportInput, req: AuthRequest): Promise<SmimeImportResult[]> {
  return oneAtATime(adminId, async () => {
    const { anchors } = await trustList();
    const results: SmimeImportResult[] = [];
    for (const file of input.files) {
      const result: SmimeImportResult = { name: file.name, outcome: 'no_account', addresses: [], accounts: [], issuer: null, issuer_trusted: null, not_after: null };
      results.push(result);
      const bundle = await readP12(Buffer.from(file.data_base64, 'base64'), file.password ?? input.password);
      if (typeof bundle === 'string') { result.outcome = bundle; continue; }
      const chain = bundle.chain.map(pem => new X509Certificate(pem));
      Object.assign(result, { addresses: bundle.addresses, issuer: nameOf(bundle.cert.issuer), issuer_trusted: issuerKnown(bundle.cert, chain, anchors), not_after: bundle.cert.validToDate.toISOString() });
      if (bundle.cert.validToDate.getTime() <= Date.now()) { result.outcome = 'expired'; continue; }
      if (!bundle.addresses.length) continue;
      const [accounts] = await db.query<RowDataPacket[]>(`SELECT a.id, a.user_id, a.email_address, a.username, u.full_name FROM mail_accounts a JOIN users u ON u.id = a.user_id
        WHERE LOWER(a.username) IN (?) OR LOWER(a.email_address) IN (?) ORDER BY a.email_address, a.id`, [bundle.addresses, bundle.addresses]);
      if (input.install_anyway?.some(id => !accounts.some(account => account.id === id))) {
        throw badRequest('SMIME_ADDRESS_MISMATCH', 'The certificate does not name the address of every chosen account.');
      }
      for (const account of accounts) {
        const confirmed = bundle.addresses.includes(String(account.username ?? '').toLowerCase());
        let outcome: SmimeAccountOutcome = 'address_not_confirmed';
        if (confirmed || input.install_anyway?.includes(account.id)) {
          try {
            await assertMayChangePerson(account.user_id, adminId);
            outcome = await store(bundle, account as { id: string; user_id: string }, 'admin', adminId);
          } catch (error) {
            if ((error as { code?: string }).code !== 'ADMINS_OWNER_ONLY') throw error;
            outcome = 'owner_only';
          }
        }
        result.accounts.push({ mail_account_id: account.id, user_id: account.user_id, full_name: account.full_name ?? null, email_address: account.email_address, outcome });
        if (outcome !== 'installed') continue;
        if (input.sign_by_default) await updateSettings('mail_account', account.user_id, account.id, { values: { smime_sign: true } });
        await recordAuditAfter({ action: 'admin.smime_import', actorId: adminId, targetUserId: account.user_id, req,
          details: { mail_account_id: account.id, email_address: account.email_address, fingerprint256: fingerprintOf(bundle.cert), ...(confirmed ? {} : { address_not_confirmed: true }) } });
      }
      const outcomes = result.accounts.map(account => account.outcome);
      result.outcome = (['installed', 'already_installed', 'address_not_confirmed', 'owner_only'] as const).find(outcome => outcomes.includes(outcome)) ?? 'no_account';
    }
    const counts: Record<string, number> = { files: results.length };
    for (const result of results) counts[result.outcome] = (counts[result.outcome] ?? 0) + 1;
    await recordAuditAfter({ action: 'admin.smime_import', actorId: adminId, req, details: counts });
    return results;
  });
}

async function adminRemove(adminId: string, certificateId: string, req: AuthRequest) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT user_id, mail_account_id, fingerprint256 FROM smime_certificates WHERE id = ?', [certificateId]);
  if (!rows.length) throw notFound('SMIME_CERTIFICATE_NOT_FOUND', 'Certificate not found');
  await assertMayChangePerson(rows[0].user_id, adminId);
  await db.execute('DELETE FROM smime_certificates WHERE id = ? AND user_id = ?', [certificateId, rows[0].user_id]);
  await recordAuditAfter({ action: 'admin.smime_certificate_removed', actorId: adminId, targetUserId: rows[0].user_id, req,
    details: { mail_account_id: rows[0].mail_account_id, fingerprint256: rows[0].fingerprint256 } });
}

/** Every installed certificate with its person and account, for the Server page. */
async function allCertificates() {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT ${CERTIFICATE_COLUMNS}, u.full_name, a.email_address FROM smime_certificates c
    JOIN users u ON u.id = c.user_id JOIN mail_accounts a ON a.id = c.mail_account_id AND a.user_id = c.user_id ORDER BY c.not_after, c.id`);
  const { anchors } = await trustList();
  const certificates = rows.map(row => ({ ...toCertificate(row, anchors), user_id: String(row.user_id), full_name: row.full_name ?? null, email_address: String(row.email_address) }));
  // The issuers the trust list does not know, with the issuer's certificate when a file carried it, for "Trust this issuer".
  const unknown = new Map<string, string | null>();
  for (const row of rows) {
    const cert = new X509Certificate(String(row.certificate));
    const chain = pemBlocks(String(row.chain ?? '')).map(pem => new X509Certificate(pem));
    if (issuerKnown(cert, chain, anchors)) continue;
    const issuer = chain.find(candidate => cert.checkIssued(candidate));
    if (!unknown.get(cert.issuer)) unknown.set(cert.issuer, issuer?.toString() ?? null);
  }
  return { certificates, unknown_issuers: [...unknown].map(([subject, certificate]) => ({ subject: nameOf(subject), certificate })) };
}

/** Per mail account of the person: whether it can sign or encrypt now, and until when it signs. */
async function accountStates(userId: string): Promise<Map<string, SmimeAccountState>> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT mail_account_id,
      MAX(can_sign = 1 AND not_before <= UTC_TIMESTAMP() AND not_after > UTC_TIMESTAMP()) AS can_sign,
      MAX(can_encrypt = 1 AND not_before <= UTC_TIMESTAMP() AND not_after > UTC_TIMESTAMP()) AS can_encrypt,
      MAX(CASE WHEN can_sign = 1 AND not_before <= UTC_TIMESTAMP() THEN not_after END) AS expires_at
    FROM smime_certificates WHERE user_id = ? GROUP BY mail_account_id`, [userId]);
  return new Map(rows.map(row => [String(row.mail_account_id), { can_sign: !!Number(row.can_sign), can_encrypt: !!Number(row.can_encrypt), expires_at: row.expires_at ? iso(row.expires_at) : null }]));
}

/** The certificate that signs for an account: can sign, in date, the latest expiry. */
async function signingCertificate(userId: string, accountId: string) {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT certificate, chain, encrypted_key FROM smime_certificates
    WHERE user_id = ? AND mail_account_id = ? AND can_sign = 1 AND not_before <= UTC_TIMESTAMP() AND not_after > UTC_TIMESTAMP()
    ORDER BY not_after DESC, id LIMIT 1`, [userId, accountId]);
  const key = rows.length ? decrypt(String(rows[0].encrypted_key)) : null;
  return key ? { certificate: String(rows[0].certificate), chain: rows[0].chain ? String(rows[0].chain) : null, key } : null;
}

export { accountCertificates, accountStates, addressesOf, adminRemove, allCertificates, importFiles, installOwn, purposesOf, readP12, removeOwn, signingCertificate };
