import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RowDataPacket } from 'mysql2/promise';
import type { AuthCredentialSource, AuthRequest } from './types';

import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { db } from './state';
import {
  JWT_SECRET,
  AUTH_COOKIE_NAME,
  COOKIE_SECURE,
} from './config';
import { getClientIP } from './security/client-ip';
import { consumeAuthAttempt as consumeBudget } from './security/login-limits';
import { log } from './log';
import { ApiError } from './http/errors';
import { can } from './security/permissions';
import type { Permission } from './security/permissions';
import { endSession, findSession, renewSession } from './services/sessions';
import { sessionOutlived } from './services/sign-in-policies';


// Password hashing
async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

// Of a random password nobody has, made like hashPassword's.
const NO_PASSWORD = '$2b$12$kTovpS2jpLWfs6msoEOVb.YqQCeaTbmsdDH/na6JaYuUU0Xg4h/qW';
// An empty hash is no such person, or one who has no password yet (added by an
// administrator, setup link not used): nothing matches it, after the same work.
async function verifyPassword(password: string, hash: string) {
  return await bcrypt.compare(password, hash || NO_PASSWORD) && !!hash;
}

// Generate CSRF token
function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

// Generate JWT token
function generateToken(userId: string) {
  return jwt.sign(
    { userId, sub: userId },
    JWT_SECRET!,
    { expiresIn: '21d', jwtid: crypto.randomUUID() }
  );
}

const SESSION_DAYS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;
// Sessions slide: use extends them, at most once a day, so an installed app
// that is opened now and then (and its push subscription) stays signed in.
const SESSION_RENEW_AFTER_MS = DAY_MS;

function getSessionExpiry(now = new Date()) {
  const expiresAt = new Date(now);
  expiresAt.setDate(expiresAt.getDate() + SESSION_DAYS);
  return expiresAt;
}

function sessionNeedsRenewal(expiresAt: string | number | Date, now = new Date()) {
  return getSessionExpiry(now).getTime() - new Date(expiresAt).getTime() >= SESSION_RENEW_AFTER_MS;
}

// A spent budget of a sign-in path is a security entry, once per window.
async function consumeAuthAttempt(scope: Parameters<typeof consumeBudget>[0], identity: unknown) {
  const retryAfter = await consumeBudget(scope, identity);
  if (retryAfter) await (require('./services/security-events') as typeof import('./services/security-events')).recordLimitHit(scope, String(identity), retryAfter);
  return retryAfter;
}

// CSRF token validation. `policy` is the matched route's csrf declaration
// (http/route.ts): 'none' for the routes that issue the token (sign-in,
// sign-up), 'background-header' where the service worker may send
// X-Background-Sync: 1 instead of the token (it cannot read the CSRF cookie;
// cross-origin callers cannot send the custom header without a rejected CORS
// preflight), 'token' otherwise.
type CsrfPolicy = 'token' | 'background-header' | 'none';
function validateCsrfToken(req: AuthRequest, policy: CsrfPolicy = 'token') {
  // Skip CSRF for GET, HEAD, OPTIONS requests
  const method = req.method!.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return true;
  }
  if (policy === 'none') return true;
  if (policy === 'background-header' && req.headers['x-background-sync'] === '1') return true;

  // A request that proved its session with an Authorization header and carries
  // no auth cookie cannot be a cross-site forgery: browsers never add that
  // header on their own, and cross-origin script cannot add it without a
  // preflight that refuses foreign origins. Native app clients write this way.
  // When an auth cookie is present as well, the cookie could have carried the
  // request, so the token check stays.
  if (req.authCredential === 'bearer' && !parseCookies(req)[AUTH_COOKIE_NAME]) {
    return true;
  }

  // Get CSRF token from cookie and header
  const cookieToken = req.headers.cookie
    ?.split(';')
    .find(c => c.trim().startsWith('csrf-token='))
    ?.split('=')[1];
  const headerToken = req.headers['x-csrf-token'];

  // Both must be present and match; compared in constant time.
  if (!cookieToken || typeof headerToken !== 'string' || !headerToken) return false;
  const expected = Buffer.from(cookieToken);
  const presented = Buffer.from(headerToken);
  return expected.length === presented.length && crypto.timingSafeEqual(expected, presented);
}

function appendSetCookie(res: ServerResponse, cookieValue: string) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieValue]);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
    return;
  }
  res.setHeader('Set-Cookie', [existing as string, cookieValue]);
}

function parseCookies(req: Pick<IncomingMessage, 'headers'>): Record<string, string> {
  const rawCookieHeader = req.headers.cookie || '';
  if (!rawCookieHeader) return {};
  return rawCookieHeader.split(';').reduce<Record<string, string>>((acc, part) => {
    const [rawKey, ...rawValue] = part.trim().split('=');
    if (!rawKey) return acc;
    const joinedValue = rawValue.join('=');
    acc[rawKey] = decodeURIComponent(joinedValue || '');
    return acc;
  }, {});
}

// The bearer header wins over the cookie when both are sent.
function getAuthCredential(req: Pick<IncomingMessage, 'headers'>): { token: string; source: AuthCredentialSource } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return { token: authHeader.slice(7), source: 'bearer' };
  }
  const cookies = parseCookies(req);
  return cookies[AUTH_COOKIE_NAME] ? { token: cookies[AUTH_COOKIE_NAME], source: 'cookie' } : null;
}

function getAuthTokenFromRequest(req: Pick<IncomingMessage, 'headers'>) {
  return getAuthCredential(req)?.token || null;
}

// Set CSRF token cookie
function setCsrfCookie(res: ServerResponse, token: string) {
  const expires = new Date();
  expires.setDate(expires.getDate() + SESSION_DAYS); // Match session expiry
  const secureFlag = COOKIE_SECURE ? 'Secure;' : '';
  appendSetCookie(res, `csrf-token=${token}; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Expires=${expires.toUTCString()}`);
}

function clearCsrfCookie(res: ServerResponse) {
  const secureFlag = COOKIE_SECURE ? 'Secure;' : '';
  appendSetCookie(res, `csrf-token=; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
}

function setAuthCookie(res: ServerResponse, token: string) {
  const expires = new Date();
  expires.setDate(expires.getDate() + SESSION_DAYS); // Match session expiry
  const secureFlag = COOKIE_SECURE ? 'Secure;' : '';
  appendSetCookie(res, `${AUTH_COOKIE_NAME}=${token}; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Expires=${expires.toUTCString()}`);
}

function clearAuthCookie(res: ServerResponse) {
  const secureFlag = COOKIE_SECURE ? 'Secure;' : '';
  appendSetCookie(res, `${AUTH_COOKIE_NAME}=; HttpOnly; ${secureFlag} SameSite=Strict; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
}

// The CSRF cookie this browser already holds, if it has the form the server
// issues (generateCsrfToken). Read like validateCsrfToken reads it: the first
// csrf-token cookie, undecoded.
function getCsrfCookie(req: Pick<IncomingMessage, 'headers'>) {
  const token = req.headers.cookie
    ?.split(';')
    .find(c => c.trim().startsWith('csrf-token='))
    ?.split('=')[1];
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// Re-send both cookies with a fresh expiry after verifyToken renewed the session.
function refreshSessionCookies(req: AuthRequest, res: ServerResponse) {
  if (!req.sessionRenewed) return;
  const cookies = parseCookies(req);
  if (cookies[AUTH_COOKIE_NAME] !== req.sessionRenewed) return;
  setAuthCookie(res, req.sessionRenewed);
  const csrfToken = getCsrfCookie(req);
  if (csrfToken) setCsrfCookie(res, csrfToken);
}

// JWT verification + session check. The session row is the authority on
// expiry (idle, and the person's longest session since sign-in); the JWT
// signature still has to match. With `renew`, a session last
// renewed more than a day ago is extended and req.sessionRenewed is set.
// On success req.authCredential names the credential that was accepted and
// req.sessionDeviceId the session's device.
async function verifyToken(req: AuthRequest, { renew = false } = {}) {
  const credential = getAuthCredential(req);
  if (!credential) return null;
  const { token } = credential;
  let decoded: jwt.JwtPayload & { userId?: string };
  try {
    decoded = jwt.verify(token, JWT_SECRET!, { ignoreExpiration: true }) as jwt.JwtPayload & { userId?: string };
  } catch {
    return null;
  }

  try {
    // Add retry logic for database queries
    let retries = 3;
    while (retries > 0) {
      try {
        const session = await findSession(token);
        if (!session) return null;
        if (new Date(session.expires_at) < new Date()) return null;
        if (!session.is_active) return null;
        // auth.session_max_days: a session older than the person's limit since
        // its sign-in ends at this use, on top of the idle expiry above.
        if (await sessionOutlived(String(session.user_id), session.created_at)) {
          await endSession(token);
          return null;
        }
        if (renew && sessionNeedsRenewal(session.expires_at)) {
          try {
            await renewSession(token, getSessionExpiry());
            req.sessionRenewed = token;
          } catch (renewError) {
            log.error('AUTH', 'Session renewal failed', undefined, { code: (renewError as NodeJS.ErrnoException).code || (renewError as Error).name });
          }
        }

        // A request through the boundary is a use of the session's device (F5).
        if (renew && session.device_id) {
          try {
            await (require('./services/devices') as typeof import('./services/devices')).touchDevice(String(session.device_id));
          } catch (touchError) {
            log.error('AUTH', 'Recording the device\'s last use failed', undefined, { code: (touchError as NodeJS.ErrnoException).code || (touchError as Error).name });
          }
        }

        req.authCredential = credential.source;
        req.sessionDeviceId = session.device_id ? String(session.device_id) : null;
        req.twoFactor = { enabled: !!Number(session.two_factor_enabled),
          requiredSince: session.two_factor_required_since === null ? null : new Date(session.two_factor_required_since) };
        return session.user_id || decoded.userId || decoded.sub;
      } catch (dbError) {
        retries--;
        if (retries === 0) {
          log.error('AUTH', 'Database error in verifyToken', undefined, { error: (dbError as Error).message });
          // A session that could not be checked has not ended: 503, never the 401 that makes a page delete its data.
          throw Object.assign(new ApiError(503, 'SESSION_CHECK_FAILED', 'UniHub cannot check your sign-in right now. Try again in a moment.'), { expose: true });
        }
        // Wait a bit before retrying
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    return null;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    log.error('AUTH', 'Error in verifyToken', undefined, { error: (error as Error).message });
    return null;
  }
}

// Whether the user's role grants `permission` (security/permissions.ts).
async function hasPermission(userId: string | null | undefined, permission: Permission) {
  if (!userId) return false;
  try {
    const [users] = await db.execute<(RowDataPacket & { role: string })[]>('SELECT role FROM users WHERE id = ?', [userId]);
    return users.length > 0 && can(users[0].role, permission);
  } catch {
    return false;
  }
}

export {
  hashPassword,
  verifyPassword,
  generateCsrfToken,
  generateToken,
  SESSION_DAYS,
  getSessionExpiry,
  sessionNeedsRenewal,
  refreshSessionCookies,
  getClientIP,
  consumeAuthAttempt,
  validateCsrfToken,
  appendSetCookie,
  parseCookies,
  getCsrfCookie,
  getAuthCredential,
  getAuthTokenFromRequest,
  setCsrfCookie,
  clearCsrfCookie,
  setAuthCookie,
  clearAuthCookie,
  verifyToken,
  hasPermission,
};
