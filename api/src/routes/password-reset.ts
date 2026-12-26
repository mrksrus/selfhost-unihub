import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { PasswordResetCheckResponse } from '../contracts/server-mail';

import { consumeAuthAttempt, getClientIP, hashPassword } from '../auth';
import { defineRoutes } from '../http/route';
import { assertPasswordLength } from '../services/invites';
import { checkResetLink, completePasswordReset, requestPasswordReset, resetPersonOf } from '../services/password-reset';
import { msg } from '../i18n';

// Password reset by mail (services/password-reset.ts): public, no session,
// no CSRF token. The token travels in the body, never in the address.
type Request = RouteRequest & { url: string; params: Record<string, string> };
type Input = { email?: unknown; token?: unknown; password?: unknown } | null;

async function overBudget(res: ServerResponse, scope: Parameters<typeof consumeAuthAttempt>[0], identity: string) {
  const retryAfter = await consumeAuthAttempt(scope, identity);
  if (!retryAfter) return null;
  res.setHeader('Retry-After', String(retryAfter));
  return { error: msg`Too many attempts. Try again in ${retryAfter} seconds.`, status: 429 };
}
const ipOf = (req: Request) => getClientIP(req as Parameters<typeof getClientIP>[0]);
const route = { auth: 'public', module: null, csrf: 'none' } as const;

export = defineRoutes({
  // One answer for every address; the work starts after it is sent.
  'POST /api/auth/password-reset/request': { ...route, body: { limit: 1024 }, handler: async (req: Request, _userId: string | null, body: Input, res: ServerResponse) => {
    const limited = await overBudget(res, 'ip', ipOf(req)) ?? await overBudget(res, 'resetIp', ipOf(req));
    if (limited) return limited;
    const email = body?.email;
    if (typeof email !== 'string' || email.length > 255) return { error: 'Enter your email address.', status: 400 };
    requestPasswordReset(email.trim(), req, res);
    return { ok: true };
  } },

  'POST /api/auth/password-reset/check': { ...route, body: { limit: 1024 }, handler: async (req: Request, _userId: string | null, body: Input, res: ServerResponse) => {
    const limited = await overBudget(res, 'ip', ipOf(req));
    if (limited) return limited;
    return { ...await checkResetLink(body?.token) } satisfies PasswordResetCheckResponse;
  } },

  // Sets the password and signs nobody in: the person signs in afterwards.
  'POST /api/auth/password-reset/complete': { ...route, body: { limit: 4096 }, handler: async (req: Request, _userId: string | null, body: Input, res: ServerResponse) => {
    const limited = await overBudget(res, 'ip', ipOf(req));
    if (limited) return limited;
    const password = body?.password;
    if (typeof password !== 'string' || !password.length || password.length > 1024) return { error: 'Password is required', status: 400 };
    // Early answers before the slow hash; the transaction checks both again.
    await assertPasswordLength(await resetPersonOf(body?.token), password);
    await completePasswordReset({ token: body?.token, password, passwordHash: await hashPassword(password) }, req);
    return { ok: true };
  } },
});
