import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';

import { consumeAuthAttempt } from '../auth';
import { getClientIP } from '../security/client-ip';
import { defineRoutes } from '../http/route';
import { confirmPasswordHash, OWN_CODES } from '../security/reauthentication';
import { confirmSecondFactor } from '../services/two-factor';
import {
  approveAuthorizeRequest, authorizationServerMetadata, changeConnectionLevels, connectionCeilings, exchangeToken, listConnections, protectedResourceMetadata,
  readAuthorizeRequest, registerClient, revokeConnection, revokeToken,
} from '../services/ai-access';
import type { AuthorizeParams } from '../services/ai-access';
import { serveMcp } from '../services/mcp';
import { msg } from '../i18n';

// AI access over MCP (services/ai-access.ts): the OAuth metadata and
// endpoints the AI clients call, the consent page's API, the person's
// connections, and /api/mcp itself. The services decide.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Form = Record<string, unknown>;

const query = (req: Request) => Object.fromEntries(new URL(req.url, 'http://unihub.invalid').searchParams) as AuthorizeParams;
const notAllowed = async (_req: Request, _userId: string | null, _body: unknown, res: ServerResponse) => {
  res.setHeader('Allow', 'POST');
  // i18n-skip: an AI client reads it, not a person
  return { error: 'Use POST: UniHub answers each MCP request on its own, without streams or sessions.', status: 405 };
};
const resourceMetadata = async () => ({ ...await protectedResourceMetadata() });
const oauth = { auth: 'public', module: null, csrf: 'none' } as const;

// The consent's second factor: a code used a moment ago (to sign in) is told apart, so the page can ask for the next one.
async function secondFactorRefusal(userId: string, code: unknown) {
  if (typeof code !== 'string' || !code.trim()) return { error: 'Enter the code from your authenticator app.', code: 'TWO_FACTOR_CODE_MISSING', status: 400 };
  const result = await confirmSecondFactor(userId, code);
  if (result === 'used') return { error: 'This code was used a moment ago, perhaps to sign in. Wait for the next code from your authenticator app.', code: 'TWO_FACTOR_CODE_USED', status: 403 };
  return result === 'wrong' ? { error: 'The authentication code is not right.', code: 'TWO_FACTOR_INCORRECT', status: 403 } : null;
}

// The person again, before a connection is made or given more: the password and a fresh second factor, within the budget of guesses.
async function identityRefusal(userId: string, body: Form | null, res: ServerResponse) {
  const retryAfter = await consumeAuthAttempt('secondFactor', userId);
  if (retryAfter) {
    res.setHeader('Retry-After', String(retryAfter));
    return { error: msg`Too many attempts. Try again in ${retryAfter} seconds.`, status: 429 };
  }
  const confirmed = await confirmPasswordHash(userId, body?.current_password, res, OWN_CODES);
  return 'refused' in confirmed ? confirmed.refused : secondFactorRefusal(userId, body?.code);
}

export = defineRoutes({
  'GET /.well-known/oauth-protected-resource': { ...oauth, handler: resourceMetadata },
  'GET /.well-known/oauth-protected-resource/api/mcp': { ...oauth, handler: resourceMetadata },
  'GET /.well-known/oauth-authorization-server': { ...oauth, handler: async () => ({ ...await authorizationServerMetadata() }) },

  'POST /api/ai/oauth/register': { ...oauth, body: { limit: 8192 }, handler: async (req: Request, _userId: string | null, body: unknown, res: ServerResponse) => {
    const retryAfter = await consumeAuthAttempt('aiRegister', getClientIP(req));
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      return { error: 'slow_down', error_description: `Too many registrations. Try again in ${retryAfter} seconds.`, status: 429 };
    }
    return registerClient(body);
  } },
  'POST /api/ai/oauth/token': { ...oauth, body: { limit: 8192, kind: 'form' }, handler: async (_req: Request, _userId: string | null, body: unknown) => exchangeToken(body as Form) },
  'POST /api/ai/oauth/revoke': { ...oauth, body: { limit: 8192, kind: 'form' }, handler: async (_req: Request, _userId: string | null, body: unknown) => revokeToken(body as Form) },

  // The consent page (the web app's /ai/connect): what the AI client asks and what may be offered, then the person's answer.
  // Both also answer a browser without the app lock the person's rules require (gates): they show none of the person's data, and
  // readAuthorizeRequest refuses anyone without two-factor authentication itself.
  'GET /api/ai/authorize': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) => {
    const { grant: _grant, ...shown } = await readAuthorizeRequest(userId, query(req));
    return shown;
  } },
  'POST /api/ai/authorize': { auth: 'user', module: null, gates: 'exempt', body: { limit: 8192 }, handler: async (req: Request, userId: string, body: Form | null, res: ServerResponse) => {
    const params = (body?.request && typeof body.request === 'object' ? body.request : {}) as AuthorizeParams;
    await readAuthorizeRequest(userId, params);
    const refused = await identityRefusal(userId, body, res);
    if (refused) return refused;
    return approveAuthorizeRequest(userId, params, { kind: body?.kind, levels: body?.levels, days: body?.days }, req.sessionDeviceId);
  } },

  'GET /api/ai/connections': { auth: 'user', module: null, handler: async (_req: Request, userId: string) => ({ connections: await listConnections(userId), ceilings: await connectionCeilings(userId) }) },
  // Less is saved at once; more only with the password and a fresh code, as connecting asks.
  'PUT /api/ai/connections/:id': { auth: 'user', module: null, body: { limit: 2048 }, handler: async (req: Request, userId: string, body: Form | null, res: ServerResponse) => {
    const unconfirmed = await changeConnectionLevels(userId, req.params.id, body?.levels, false);
    if (!('raises' in unconfirmed)) return unconfirmed;
    if (!body?.current_password || !body.code) return { error: 'Giving a connection more access needs your password and an authentication code.', code: 'AI_CONFIRMATION_REQUIRED', status: 403 };
    const refused = await identityRefusal(userId, body, res);
    if (refused) return refused;
    return changeConnectionLevels(userId, req.params.id, body.levels, true);
  } },
  'DELETE /api/ai/connections/:id': { auth: 'user', module: null, handler: async (req: Request, userId: string) => revokeConnection(userId, req.params.id, userId) },

  // Plain JSON answers, one per request: the handler writes the SDK's answer itself.
  'POST /api/mcp': { auth: 'ai', module: null, response: 'stream', body: { limit: 1048576 },
    handler: async (req: Request, _userId: string, body: unknown, res: ServerResponse) => { await serveMcp(req, res, req.aiCaller!, body); return undefined; } },
  'GET /api/mcp': { auth: 'public', module: null, handler: notAllowed },
  'DELETE /api/mcp': { auth: 'public', module: null, handler: notAllowed },
});
