import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { ServerMailResponse, ServerMailSecurity, ServerMailTestResponse } from '../contracts/server-mail';

import { ALLOWED_ORIGINS } from '../config';
import { hasPermission } from '../auth';
import { defineRoutes } from '../http/route';
import { confirmPassword } from '../security/reauthentication';
import { encrypt } from '../security/encryption';
import { normalizeFingerprint } from '../security/mail-certificates';
import { normalizeNetworkHost } from '../security/outbound-network';
import { recordAuditAfter } from '../services/audit';
import { loadServerMail, publicServerMail, saveServerMail, sendTestMail } from '../services/server-mail';
import { trMaybe } from '../i18n';
import { requestLanguage } from '../i18n/language';
import type { StoredServerMail } from '../services/server-mail';

// Server mail on the Server page (server.settings). Saving or removing is the
// owner's: whoever controls the transport reads every reset link, the owner's
// too. The password is write-only; a change asks for the password and is
// recorded in the activity log without it.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Body = Record<string, unknown> | null;

// The public address mailed links use: one of the server's allowed origins,
// or its own host when none are set; never read from a later request.
function publicOrigins(req: Request) {
  const host = String(req.headers.host || '');
  return (ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : [`https://${host}`, `http://${host}`]).filter(value => {
    try {
      const url = new URL(value);
      return url.origin === value && (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'));
    } catch { return false; }
  });
}
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const admin = { auth: 'admin', permission: 'server.settings', module: null } as const;
const ownerOnly = () => ({ error: 'Only the owner can set up or remove server mail; nothing was changed.', code: 'ADMINS_MANAGE_REQUIRED', status: 403 });

export = defineRoutes({
  'GET /api/admin/server-mail': { ...admin, handler: async (req: Request) => {
    const settings = await loadServerMail();
    return { settings: settings && publicServerMail(settings), origins: publicOrigins(req) } satisfies ServerMailResponse;
  } },

  'PUT /api/admin/server-mail': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    if (!await hasPermission(userId, 'admins.manage')) return ownerOnly();
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const stored = await loadServerMail();
    const [username, password, fromAddress, fromName, origin] = ['username', 'password', 'from_address', 'from_name', 'public_origin'].map(field => text(body?.[field]));
    const host = normalizeNetworkHost(body?.host);
    const port = Number(body?.port);
    const security = body?.security as ServerMailSecurity;
    const fingerprint = body?.trusted_fingerprint256 == null || body.trusted_fingerprint256 === '' ? null : normalizeFingerprint(body.trusted_fingerprint256);
    if (!host) return { error: 'Enter the mail server\'s host name.', status: 400 };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: 'Enter a port from 1 to 65535.', status: 400 };
    if (security !== 'tls' && security !== 'starttls') return { error: 'Choose TLS or STARTTLS.', status: 400 };
    if (username.length > 255 || password.length > 1024) return { error: 'The user name or password is too long.', status: 400 };
    if (username && !password && !stored?.password) return { error: 'Enter the password for this user name.', status: 400 };
    if (fromAddress.length > 254 || !/^[^\s@<>",;]+@[^\s@<>",;]+$/.test(fromAddress)) return { error: 'Enter the sender address.', status: 400 };
    // eslint-disable-next-line no-control-regex
    if (!fromName || fromName.length > 80 || /[\x00-\x1f\x7f]/.test(fromName)) return { error: 'Enter the sender name: at most 80 characters on one line.', status: 400 };
    if (!publicOrigins(req).includes(origin)) return { error: 'Choose one of the server\'s allowed addresses (ALLOWED_ORIGINS).', code: 'SERVER_MAIL_ORIGIN_REFUSED', status: 400 };
    if (body?.trusted_fingerprint256 && !fingerprint) return { error: 'The confirmed certificate is not a SHA-256 fingerprint.', status: 400 };
    const settings: StoredServerMail = { host, port, security, username: username || null,
      // A relay without a user name has no password; an empty password keeps the stored one.
      password: !username ? null : password ? encrypt(password) : stored?.password ?? null,
      from_address: fromAddress, from_name: fromName, public_origin: origin, trusted_fingerprint256: fingerprint,
      changed_at: new Date().toISOString(), changed_by: userId, last_failure: null };
    await saveServerMail(settings);
    await recordAuditAfter({ action: 'admin.server_mail_changed', actorId: userId, req,
      details: { host, port, security, sender: fromAddress, password_changed: !!settings.password && !!password } });
    return { settings: publicServerMail(settings), origins: publicOrigins(req) } satisfies ServerMailResponse;
  } },

  'DELETE /api/admin/server-mail': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    if (!await hasPermission(userId, 'admins.manage')) return ownerOnly();
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    await saveServerMail(null);
    await recordAuditAfter({ action: 'admin.server_mail_removed', actorId: userId, req });
    return { removed: true };
  } },

  // A fixed text to the administrator's own account address, never a typed one.
  'POST /api/admin/server-mail/test': { ...admin, body: { kind: 'none' }, handler: async (req: Request, userId: string) => {
    const result = await sendTestMail(userId);
    return (result.sent ? result : { ...result, message: trMaybe(await requestLanguage(req), result.message)! }) satisfies ServerMailTestResponse;
  } },
});
