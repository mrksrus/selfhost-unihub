import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { GoogleAvailability, GoogleRegistrationResponse } from '../contracts/google';

import { ALLOWED_ORIGINS } from '../config';
import { defineRoutes } from '../http/route';
import { confirmPassword } from '../security/reauthentication';
import { encrypt } from '../security/encryption';
import { recordAuditAfter } from '../services/audit';
import { connectedAccounts, engine, loadRegistration, publicRegistration, redirectUri, saveRegistration, usableOrigin } from '../services/google-oauth';
import type { StoredRegistration } from '../services/google-oauth';
import { signInFlow } from '../services/oauth-flow';
import { msg } from '../i18n';
import { requestLanguage } from '../i18n/language';

// Google: the OAuth client on the Server page (server.settings), and a
// person's sign-in that connects a mailbox (services/oauth-flow.ts). The
// secret is write-only; saving or removing the registration asks for the
// administrator's password and is recorded in the activity log without it.
// There is no Test: Google has no request that proves a secret without a person.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Body = Record<string, unknown> | null;

const { startSignIn, signInStatus, goToProvider, finishSignIn } = signInFlow(engine);

// The addresses Google may send people back to: the server's allowed origins, or its own host when none are set.
function redirectOrigins(req: Request) {
  const host = String(req.headers.host || '');
  return (ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : [`https://${host}`, `http://${host}`]).filter(usableOrigin);
}
// Another client ID, or none, makes every connected mailbox sign in again: the administrator confirms their count.
async function accountsConfirmed(body: Body) {
  const accounts = await connectedAccounts();
  return !accounts || body?.confirm_accounts === accounts ? null
    : { error: msg`${accounts} connected mailboxes will have to sign in again. Confirm to continue.`, code: 'GOOGLE_ACCOUNTS_CONFIRM', accounts, status: 409 };
}
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const admin = { auth: 'admin', permission: 'server.settings', module: null } as const;

export = defineRoutes({
  'GET /api/admin/google': { ...admin, handler: async (req: Request) => {
    const registration = await loadRegistration();
    return { registration: registration && publicRegistration(registration), redirect_uri: registration && redirectUri(registration),
      origins: redirectOrigins(req), accounts: await connectedAccounts() } satisfies GoogleRegistrationResponse;
  } },

  'PUT /api/admin/google': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const stored = await loadRegistration();
    const [clientId, origin, secret] = ['client_id', 'redirect_origin', 'secret'].map(field => text(body?.[field]));
    if (!/^[\w.-]{1,200}\.apps\.googleusercontent\.com$/.test(clientId)) return { error: 'Enter the Client ID from Google (it ends in .apps.googleusercontent.com).', status: 400 };
    if (!redirectOrigins(req).includes(origin)) {
      return { error: 'Google accepts only an HTTPS address under a domain name, not an IP address or a name without a dot. Open UniHub at such an address, one of its allowed addresses (ALLOWED_ORIGINS).',
        code: 'GOOGLE_ORIGIN_REFUSED', status: 400 };
    }
    if (secret.length > 1024 || (!secret && !stored?.secret)) return { error: 'Enter the client secret from Google.', status: 400 };
    if (stored && stored.client_id !== clientId) {
      const unconfirmed = await accountsConfirmed(body);
      if (unconfirmed) return unconfirmed;
    }
    const registration: StoredRegistration = { client_id: clientId, redirect_origin: origin, secret: secret ? encrypt(secret) : stored!.secret,
      changed_at: new Date().toISOString(), changed_by: userId, refused_since: secret || stored?.client_id !== clientId ? null : stored?.refused_since ?? null };
    await saveRegistration(registration);
    await recordAuditAfter({ action: 'admin.google_registration_changed', actorId: userId, req, details: { client_id: clientId, secret_changed: !!secret } });
    return { registration: publicRegistration(registration), redirect_uri: redirectUri(registration) };
  } },

  'DELETE /api/admin/google': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const unconfirmed = await accountsConfirmed(body);
    if (unconfirmed) return unconfirmed;
    await saveRegistration(null);
    await recordAuditAfter({ action: 'admin.google_registration_removed', actorId: userId, req });
    return { removed: true };
  } },

  'GET /api/mail/oauth/google': { auth: 'user', module: 'mail', handler: async () => {
    return { available: !!(await loadRegistration())?.secret } satisfies GoogleAvailability;
  } },
  'POST /api/mail/oauth/google': { auth: 'user', module: 'mail', body: { limit: 4096 }, handler: async (req: Request, userId: string, body: unknown) => {
    return startSignIn(req, userId, body);
  } },
  'GET /api/mail/oauth/google/:flow': { auth: 'user', module: 'mail', handler: async (req: Request, userId: string) => {
    return { ...signInStatus(userId, req.params.flow, await requestLanguage(req)) };
  } },

  // Navigations of the browser that signs in, the phone's browser too: no
  // UniHub session needed (the pending sign-in holds it), no CSRF token.
  'GET /api/oauth/google/go': { auth: 'public', module: null, handler: async (req: Request, userId: string | null, _body: unknown, res: ServerResponse) => {
    return goToProvider(req, userId, res, false);
  } },
  'POST /api/oauth/google/go': { auth: 'public', module: null, csrf: 'none', body: { kind: 'none' },
    handler: async (req: Request, userId: string | null, _body: unknown, res: ServerResponse) => goToProvider(req, userId, res, true) },
  'GET /api/oauth/google/callback': { auth: 'public', module: null, handler: async (req: Request, _userId: string | null, _body: unknown, res: ServerResponse) => {
    return finishSignIn(req, res);
  } },
});
