import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { MicrosoftAudience, MicrosoftAvailability, MicrosoftRegistrationResponse, MicrosoftTestResponse, MicrosoftTestResult } from '../contracts/microsoft';

import { ALLOWED_ORIGINS } from '../config';
import { defineRoutes } from '../http/route';
import { confirmPassword } from '../security/reauthentication';
import { encrypt } from '../security/encryption';
import { recordAuditAfter } from '../services/audit';
import { connectedAccounts, loadRegistration, publicRegistration, redirectUri, saveRegistration, testRegistration, usableOrigin } from '../services/microsoft-oauth';
import type { StoredRegistration } from '../services/microsoft-oauth';
import { finishSignIn, goToMicrosoft, signInStatus, startSignIn } from '../services/microsoft-flow';
import { msg, s, tr } from '../i18n';
import { requestLanguage } from '../i18n/language';

// Microsoft 365: the app registration on the Server page (server.settings),
// and a person's sign-in that connects a mailbox (services/microsoft-flow.ts).
// The secret is write-only; saving or removing the registration asks for the
// administrator's password and is recorded in the activity log without it.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Body = Record<string, unknown> | null;

const AUDIENCES: readonly MicrosoftAudience[] = ['organisation', 'organisations', 'any'];
const TEST_MESSAGES: Record<MicrosoftTestResult, string> = {
  ok: s('Microsoft accepted the client ID, secret and tenant ID.'),
  wrong_secret: s('Microsoft refused the client secret. Copy its Value (not its ID) again.'),
  secret_expired: s('The client secret has expired. Create a new one at Microsoft and enter it here.'),
  unknown_application: s('Microsoft does not know this application in this directory. Check the client ID and tenant ID.'),
  unreachable: s('Microsoft could not be reached. Try again later.'),
  not_set_up: s('Save the registration first.'),
};

// The addresses Microsoft may send people back to: the server's allowed origins, or its own host when none are set.
function redirectOrigins(req: Request) {
  const host = String(req.headers.host || '');
  return (ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : [`https://${host}`, `http://${host}`]).filter(usableOrigin);
}
// Another client ID, or none, makes every connected mailbox sign in again: the administrator confirms their count.
async function accountsConfirmed(body: Body) {
  const accounts = await connectedAccounts();
  return !accounts || body?.confirm_accounts === accounts ? null
    : { error: msg`${accounts} connected mailboxes will have to sign in again. Confirm to continue.`, code: 'MICROSOFT_ACCOUNTS_CONFIRM', accounts, status: 409 };
}
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const admin = { auth: 'admin', permission: 'server.settings', module: null } as const;

export = defineRoutes({
  'GET /api/admin/microsoft': { ...admin, handler: async (req: Request) => {
    const registration = await loadRegistration();
    return { registration: registration && publicRegistration(registration), redirect_uri: registration && redirectUri(registration),
      origins: redirectOrigins(req), accounts: await connectedAccounts() } satisfies MicrosoftRegistrationResponse;
  } },

  'PUT /api/admin/microsoft': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const stored = await loadRegistration();
    const [clientId, tenantId, origin, secret, expires] = ['client_id', 'tenant_id', 'redirect_origin', 'secret', 'secret_expires_on'].map(field => text(body?.[field]));
    const audience = body?.audience as MicrosoftAudience;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) return { error: 'Enter the Application (client) ID from Microsoft.', status: 400 };
    if (!/^[a-z0-9][a-z0-9.-]{0,252}$/i.test(tenantId)) return { error: 'Enter the Directory (tenant) ID from Microsoft.', status: 400 };
    if (!AUDIENCES.includes(audience)) return { error: 'Choose who may sign in.', status: 400 };
    if (!redirectOrigins(req).includes(origin)) {
      return { error: 'UniHub has to be opened over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) to sign in at Microsoft.', code: 'MICROSOFT_ORIGIN_REFUSED', status: 400 };
    }
    if (secret.length > 1024 || (!secret && !stored?.secret)) return { error: 'Enter the client secret (its Value) from Microsoft.', status: 400 };
    if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || Number.isNaN(Date.parse(expires)))) return { error: 'Enter the expiry date as shown at Microsoft.', status: 400 };
    if (stored && stored.client_id !== clientId) {
      const unconfirmed = await accountsConfirmed(body);
      if (unconfirmed) return unconfirmed;
    }
    const registration: StoredRegistration = { client_id: clientId, tenant_id: tenantId, audience, redirect_origin: origin,
      secret: secret ? encrypt(secret) : stored!.secret, secret_expires_on: expires || null, changed_at: new Date().toISOString(), changed_by: userId,
      refused_since: secret || stored?.client_id !== clientId ? null : stored?.refused_since ?? null };
    await saveRegistration(registration);
    await recordAuditAfter({ action: 'admin.microsoft_registration_changed', actorId: userId, req,
      details: { client_id: clientId, tenant_id: tenantId, audience, secret_changed: !!secret } });
    return { registration: publicRegistration(registration), redirect_uri: redirectUri(registration) };
  } },

  'DELETE /api/admin/microsoft': { ...admin, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Body, res: ServerResponse) => {
    const refused = await confirmPassword(userId, body?.current_password, res);
    if (refused) return refused;
    const unconfirmed = await accountsConfirmed(body);
    if (unconfirmed) return unconfirmed;
    await saveRegistration(null);
    await recordAuditAfter({ action: 'admin.microsoft_registration_removed', actorId: userId, req });
    return { removed: true };
  } },

  'POST /api/admin/microsoft/test': { ...admin, body: { kind: 'none' }, handler: async (req: Request) => {
    const result = await testRegistration();
    return { result, message: tr(await requestLanguage(req), TEST_MESSAGES[result]) } satisfies MicrosoftTestResponse;
  } },

  'GET /api/mail/oauth/microsoft': { auth: 'user', module: 'mail', handler: async () => {
    return { available: !!(await loadRegistration())?.secret } satisfies MicrosoftAvailability;
  } },
  'POST /api/mail/oauth/microsoft': { auth: 'user', module: 'mail', body: { limit: 4096 }, handler: async (req: Request, userId: string, body: unknown) => {
    return startSignIn(req, userId, body);
  } },
  'GET /api/mail/oauth/microsoft/:flow': { auth: 'user', module: 'mail', handler: async (req: Request, userId: string) => {
    return { ...signInStatus(userId, req.params.flow, await requestLanguage(req)) };
  } },

  // Navigations of the browser that signs in, the phone's browser too: no
  // UniHub session needed (the pending sign-in holds it), no CSRF token.
  'GET /api/oauth/microsoft/go': { auth: 'public', module: null, handler: async (req: Request, userId: string | null, _body: unknown, res: ServerResponse) => {
    return goToMicrosoft(req, userId, res, false);
  } },
  'POST /api/oauth/microsoft/go': { auth: 'public', module: null, csrf: 'none', body: { kind: 'none' },
    handler: async (req: Request, userId: string | null, _body: unknown, res: ServerResponse) => goToMicrosoft(req, userId, res, true) },
  'GET /api/oauth/microsoft/callback': { auth: 'public', module: null, handler: async (req: Request, _userId: string | null, _body: unknown, res: ServerResponse) => {
    return finishSignIn(req, res);
  } },
});
