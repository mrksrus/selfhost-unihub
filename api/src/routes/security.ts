import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type {
  AcknowledgeFindingsResponse, NetworkLabelsResponse, NotMeResponse, ReviewFindingRequest, ReviewFindingResponse, SaveNetworkLabelResponse,
  SecurityFindingsResponse, SecuritySettingsValues, SecuritySummaryResponse, SignInNetworksResponse, SignInsResponse, TrustedProxiesView,
} from '../contracts/security';

import { defineRoutes } from '../http/route';
import { getAuthTokenFromRequest } from '../auth';
import { confirmPasswordHash } from '../security/reauthentication';
import { asCaller } from '../services/caller-proof';
import { getSecuritySettings, proxyView, saveSecuritySettings, saveTrustedProxies } from '../services/security-settings';
import { acknowledgeFindings, countOpen, endFinding, openSingleAddress, listFindings, listNetworks, listSignIns, markFine, reportSignIn } from '../services/security-findings';
import { listLabels, removeLabel, saveLabel } from '../services/network-labels';

// Admin › Security and a person's own sign-ins (contracts/security.ts).
// Reading is for whoever reads the security log; deciding on a person's
// device is people management; labels, switches and proxies are server settings.
type Request = RouteRequest & { url: string; params: Record<string, string> };
const admin = (permission: 'audit.read' | 'users.manage' | 'server.settings') => ({ auth: 'admin', permission, module: null, restoreSection: null } as const);

export = defineRoutes({
  'GET /api/admin/security': { ...admin('audit.read'), handler: async (req: Request) => {
    const { trusted_proxies, ...settings } = await getSecuritySettings();
    const proposed = new URL(req.url || '/', 'http://localhost').searchParams.get('proxies');
    const proxies: TrustedProxiesView = proxyView(req, proposed, trusted_proxies);
    return { settings, ...await countOpen(), proxies, single_address: await openSingleAddress() } satisfies SecuritySummaryResponse;
  } },

  'GET /api/admin/security/findings': { ...admin('audit.read'), handler: async () => ({ ...await listFindings() } satisfies SecurityFindingsResponse) },

  'POST /api/admin/security/findings/acknowledge': { ...admin('audit.read'), handler: async (req: Request, userId: string) =>
    ({ ...await acknowledgeFindings(userId, req) } satisfies AcknowledgeFindingsResponse) },

  // End it signs the named device out, so it asks for the password and runs as the confirmed administrator.
  'POST /api/admin/security/findings/:id/review': { ...admin('users.manage'), body: { limit: 4096 }, handler: async (req: Request, userId: string, body: ReviewFindingRequest | null, res: ServerResponse) => {
    if (body?.decision === 'fine') return { finding: await markFine(userId, req.params.id, req) } satisfies ReviewFindingResponse;
    if (body?.decision !== 'end') return { error: 'decision is fine or end', code: 'DECISION_INVALID', status: 400 };
    const confirmed = await confirmPasswordHash(userId, body.current_password, res);
    if ('refused' in confirmed) return confirmed.refused;
    const finding = await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'users.manage', passwordHash: confirmed.passwordHash },
      () => endFinding(userId, req.params.id, req));
    return { finding } satisfies ReviewFindingResponse;
  } },

  'GET /api/admin/security/networks': { ...admin('audit.read'), handler: async () => ({ networks: await listNetworks() } satisfies SignInNetworksResponse) },

  'GET /api/admin/security/labels': { ...admin('audit.read'), handler: async () => ({ labels: await listLabels() } satisfies NetworkLabelsResponse) },
  // The page reads a chosen file and sends its text (at most 2 MB, escaped in JSON).
  'PUT /api/admin/security/labels/:name': { ...admin('server.settings'), body: { limit: 5 * 1024 * 1024 }, handler: async (req: Request, userId: string, body: unknown) =>
    ({ ...await saveLabel(userId, req.params.name, body, req) } satisfies SaveNetworkLabelResponse) },
  'DELETE /api/admin/security/labels/:name': { ...admin('server.settings'), handler: async (req: Request, userId: string) =>
    removeLabel(userId, req.params.name, req) },

  'PUT /api/admin/security/settings': { ...admin('server.settings'), handler: async (req: Request, userId: string, body: unknown) =>
    ({ settings: await saveSecuritySettings(userId, body, req) } satisfies { settings: SecuritySettingsValues }) },

  // Trusting a proxy lets it name the visitor's address, so it asks for the password.
  'PUT /api/admin/security/trusted-proxies': { ...admin('server.settings'), body: { limit: 4096 }, handler: async (req: Request, userId: string, body: { proxies?: unknown; current_password?: unknown } | null, res: ServerResponse) => {
    const confirmed = await confirmPasswordHash(userId, body?.current_password, res);
    if ('refused' in confirmed) return confirmed.refused;
    const saved = await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'server.settings', passwordHash: confirmed.passwordHash },
      () => saveTrustedProxies(userId, body?.proxies ?? null, req));
    return { proxies: proxyView(req, null, saved) };
  } },

  // The person's own sign-ins; open like the sessions routes.
  'GET /api/auth/sign-ins': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) =>
    ({ entries: await listSignIns(userId, getAuthTokenFromRequest(req)) } satisfies SignInsResponse) },
  'POST /api/auth/sign-ins/:id/not-me': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) =>
    ({ ...await reportSignIn(userId, getAuthTokenFromRequest(req), req.params.id, req) } satisfies NotMeResponse) },
});
