import { X509Certificate } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { SmimeAdminResponse, SmimeCertificatesResponse, SmimeImportInput, SmimeImportResponse, SmimeRecipientsResponse, SmimeRemoveResponse } from '../contracts/smime';

import { defineRoutes } from '../http/route';
import { badRequest } from '../http/errors';
import { opensslStatus } from '../security/openssl';
import { confirmPassword } from '../security/reauthentication';
import { recordAuditAfter } from '../services/audit';
import { accountCertificates, adminRemove, allCertificates, importFiles, installOwn, mailServers, recipientCertificates, removeOwn, setMailServers } from '../services/smime-certificates';
import { unlockAccount } from '../services/smime-open';
import { changeIssuers, fingerprintOf, loadIssuers, nameOf } from '../services/smime-trust';

// S/MIME certificates: a person's own for their mail accounts, and the
// administrator's page (Server › S/MIME certificates): the import matched by
// login, removal in bulk, the organisation's mail servers and the trusted issuers, each with the administrator's
// password and an activity-log entry; and whom a member can encrypt to. Keys and passwords are never answered.
// A new key opens the account's locked mail in the background.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Body = Record<string, unknown> | null;

// A fresh object each time: the request handler removes `status` from the answer it sends.
const unavailable = () => ({ error: 'OpenSSL is not available on this server.', code: 'SMIME_UNAVAILABLE', status: 503 });
const MAX_FILES = 50;
const MAX_ISSUERS = 50;
const MAX_IDS = 500;
const text = (value: unknown, max = 1024) => typeof value === 'string' && value.length <= max ? value : null;
const ids = (value: unknown) => Array.isArray(value) && value.length <= MAX_IDS && value.every(id => text(id, 64) !== null) ? value as string[] : null;
/** Host names as the mail accounts carry them, lower case, at most 50; one with a port or a trailing dot would never match. */
function hostList(value: unknown) {
  if (!Array.isArray(value) || value.length > 50) return null;
  const hosts = value.map(host => typeof host === 'string' ? host.trim().toLowerCase() : '');
  return hosts.every(host => /^[a-z0-9.:-]{1,253}$/.test(host) && !host.endsWith('.') && host.split(':').length !== 2) ? [...new Set(hosts)] : null;
}

const person = { auth: 'user', module: 'mail' } as const;
const manage = { auth: 'admin', permission: 'users.manage', module: null } as const;
const settings = { auth: 'admin', permission: 'server.settings', module: null, restoreSection: null } as const;

function importInput(body: Body): SmimeImportInput | null {
  const files = Array.isArray(body?.files) ? body.files as Record<string, unknown>[] : null;
  if (!files?.length || files.length > MAX_FILES || text(body?.password) === null) return null;
  const valid = files.every(file => file && text(file.name, 255) !== null && text(file.data_base64, 128 * 1024) !== null && (file.password === undefined || text(file.password) !== null)
    && (file.install_anyway === undefined || ids(file.install_anyway) !== null));
  return valid ? { current_password: '', password: body!.password as string, sign_by_default: body?.sign_by_default !== false, install_expired: body?.install_expired === true,
    files: files.map(file => ({ name: file.name as string, data_base64: file.data_base64 as string, ...(file.password === undefined ? {} : { password: file.password as string }),
      ...(file.install_anyway === undefined ? {} : { install_anyway: file.install_anyway as string[] }) })) } : null;
}

function issuerCertificate(value: unknown) {
  const input = text(value, 64 * 1024);
  try {
    const cert = input && new X509Certificate(input.includes('-----BEGIN') ? input : Buffer.from(input, 'base64'));
    return cert && cert.ca ? cert : null;
  } catch { return null; }
}

export = defineRoutes({
  'GET /api/mail/accounts/:id/certificates': { ...person, handler: async (req: Request, userId: string) => {
    return { certificates: await accountCertificates(userId, req.params.id) } satisfies SmimeCertificatesResponse;
  } },

  'POST /api/mail/accounts/:id/certificates': { ...person, restoreSection: 'mail', body: { limit: 128 * 1024 }, handler: async (req: Request, userId: string, body: Body) => {
    const file = text(body?.file_base64, 96 * 1024), password = text(body?.password);
    if (file === null || password === null) throw badRequest('SMIME_FILE_REQUIRED', 'Choose a .p12 file and enter its password.');
    if (!(await opensslStatus()).available) return unavailable();
    const installed = await installOwn(userId, req.params.id, Buffer.from(file, 'base64'), password, req);
    if ('outcome' in installed) void unlockAccount(userId, req.params.id);
    return installed;
  } },

  'DELETE /api/mail/accounts/:id/certificates/:certificateId': { ...person, restoreSection: 'mail', handler: async (req: Request, userId: string) => {
    await removeOwn(userId, req.params.id, req.params.certificateId, req);
    return { certificates: await accountCertificates(userId, req.params.id) } satisfies SmimeCertificatesResponse;
  } },

  'GET /api/admin/smime': { ...manage, handler: async () => {
    const tool = await opensslStatus();
    const issuers = (await loadIssuers()).map(({ fingerprint256, subject, not_after, added_at }) => ({ fingerprint256, subject, not_after, added_at }));
    return { ...tool, ...await allCertificates(), mail_servers: await mailServers(), issuers } satisfies SmimeAdminResponse;
  } },

  'POST /api/admin/smime/import': { ...manage, restoreSection: null, body: { limit: 6 * 1024 * 1024 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const input = importInput(body);
    if (!input) throw badRequest('SMIME_IMPORT_INVALID', `Choose 1 to ${MAX_FILES} .p12 files and enter their password.`);
    if (!(await opensslStatus()).available) return unavailable();
    const results = await importFiles(userId, input, req);
    for (const account of results.flatMap(result => result.accounts)) {
      if (account.outcome === 'installed' || account.outcome === 'renewed') void unlockAccount(account.user_id, account.mail_account_id);
    }
    return { results } satisfies SmimeImportResponse;
  } },

  'POST /api/mail/smime/recipients': { ...person, restoreSection: null, body: { limit: 64 * 1024 }, handler: async (_req: Request, _userId: string, body: Body) => {
    const asked = Array.isArray(body?.addresses) && body.addresses.length <= 100 && body.addresses.every(address => text(address, 320) !== null) ? body.addresses as string[] : null;
    if (!asked) throw badRequest('SMIME_RECIPIENTS_INVALID', 'Send up to 100 addresses.');
    const found = await recipientCertificates([...new Set(asked.map(address => address.trim().toLowerCase()).filter(Boolean))]);
    return { recipients: [...found].map(([address, { state }]) => ({ address, state })) } satisfies SmimeRecipientsResponse;
  } },

  'DELETE /api/admin/smime/certificates': { ...manage, restoreSection: null, body: { limit: 64 * 1024 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const chosen = ids(body?.ids);
    if (!chosen?.length) throw badRequest('SMIME_REMOVE_INVALID', `Choose 1 to ${MAX_IDS} certificates.`);
    return { ...await adminRemove(userId, chosen, req) } satisfies SmimeRemoveResponse;
  } },

  'PUT /api/admin/smime/mail-servers': { ...settings, body: { limit: 16 * 1024 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const servers = hostList(body?.mail_servers);
    if (!servers) throw badRequest('SMIME_MAIL_SERVERS_INVALID', 'Enter up to 50 mail server host names, such as mail.example.org, without a port or a dot at the end.');
    await setMailServers(servers);
    await recordAuditAfter({ action: 'admin.smime_mail_servers_changed', actorId: userId, req, details: { mail_servers: servers.join(', ') } });
    return { mail_servers: servers };
  } },

  'POST /api/admin/smime/issuers': { ...settings, body: { limit: 96 * 1024 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const cert = issuerCertificate(body?.certificate);
    if (!cert) throw badRequest('SMIME_NOT_AN_ISSUER', 'This is not the certificate of an issuer (a CA certificate).');
    const fingerprint256 = fingerprintOf(cert);
    let full = false;
    await changeIssuers(issuers => {
      if (issuers.some(issuer => issuer.fingerprint256 === fingerprint256)) return issuers;
      full = issuers.length >= MAX_ISSUERS;
      return full ? issuers : [...issuers, { fingerprint256, subject: nameOf(cert.subject), not_after: cert.validToDate.toISOString(), added_at: new Date().toISOString(), added_by: userId, certificate: cert.toString() }];
    });
    if (full) throw badRequest('SMIME_TOO_MANY_ISSUERS', `At most ${MAX_ISSUERS} issuers can be trusted.`);
    await recordAuditAfter({ action: 'admin.smime_issuer_added', actorId: userId, req, details: { fingerprint256 } });
    return { fingerprint256 };
  } },

  'DELETE /api/admin/smime/issuers/:fingerprint': { ...settings, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    let found = false;
    await changeIssuers(issuers => {
      const kept = issuers.filter(issuer => issuer.fingerprint256 !== req.params.fingerprint);
      found = kept.length < issuers.length;
      return kept;
    });
    if (!found) return { error: 'This issuer is not trusted.', code: 'SMIME_ISSUER_NOT_FOUND', status: 404 };
    await recordAuditAfter({ action: 'admin.smime_issuer_removed', actorId: userId, req, details: { fingerprint256: req.params.fingerprint } });
    return { removed: true };
  } },
});
