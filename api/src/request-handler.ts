import type { OutgoingHttpHeaders } from 'node:http';
import type { Socket } from 'node:net';
import type { RouteRequest } from './types';
import type { UpgradeRequest } from './http/websocket';
import type { RouteSpec, RouteTable, UploadBody } from './http/route';

import crypto from 'crypto';
import fs from 'fs';
import { ServerResponse } from 'node:http';
import path from 'path';
import routes = require('./routes');
import { verifyToken, validateCsrfToken, refreshSessionCookies, hasPermission } from './auth';
import { getClientIP } from './security/client-ip';
import {
  parseBody,
  parseRawBodyToFile,
  uploadSpoolRoot,
  sweepStaleSpoolOnce,
  getAllowedOriginForRequest,
  isRequestBodyTooLarge,
} from './http/request';
import { parseSingleByteRange, fileValidators, rangeAllowed } from './http/range';
import { clientError } from './http/errors';
import { debugOn, log, newRequestId, setRequestOrigin, withRequestId } from './log';
import { recordBounded } from './services/security-events';
import { noteRequest, timeRequest } from './http/server-timing';
import { compileRouteMatcher } from './http/route-matcher';
import { DEFAULT_BODY_LIMIT, routePolicies } from './http/route';
import { getUserModules, isModuleEnabled } from './services/module-settings';
import { assertAllowed, resolvePolicy, withRequestPolicies } from './services/settings';
import { appLockRefusal, deviceFromUserAgent } from './services/devices';
import { twoFactorRequirement } from './services/sign-in-policies';
import { buildContentDisposition } from './http/content-disposition';
import { restoreInProgress } from './services/instance-restore-here';
import { Msg, msg, tr } from './i18n';
import { requestLanguage, withRequestLanguage } from './i18n/language';

// Every route is a spec (http/route.ts); the boundary reads policy from it and
// nothing else. Bodies are untrusted at dispatch; each route keeps its validation.
const routeTable = routes as RouteTable;

// Compiled once from the route table: every key with a :param segment becomes a
// segment matcher, so adding a route needs no change here.
const matchRoute = compileRouteMatcher(Object.keys(routeTable));

// The routes the compliance gates leave open (http/route.ts gates);
// 'background-sync' ones to the Android app's own contacts sync only, which
// sends the header on every request.
function gatesExempt(spec: RouteSpec, req: RouteRequest) {
  return spec.gates === 'exempt' || (spec.gates === 'background-sync' && req.headers['x-background-sync'] === '1');
}

// If-None-Match compares weakly (RFC 9110): W/"x" matches "x", and * matches any.
function etagMatches(header: string | undefined, etag: string) {
  if (!header) return false;
  return header.split(',').some(tag => { const value = tag.trim(); return value === '*' || value.replace(/^W\//, '') === etag; });
}

// Every JSON answer leaves here. A refusal's `error` and `details.reason` are
// put into the request's language (i18n/language.ts) before it is written;
// the log keeps the English, and `code` stays for programs.
async function inLanguage(req: RouteRequest, body: Record<string, unknown>) {
  const details = body.details as { reason?: unknown } | null | undefined;
  const text = (value: unknown): value is string | Msg => typeof value === 'string' || value instanceof Msg;
  if (!text(body.error) && !(details && typeof details === 'object' && text(details.reason))) return body;
  const lang = await requestLanguage(req);
  return {
    ...body,
    ...(text(body.error) ? { error: tr(lang, body.error) } : {}),
    ...(details && typeof details === 'object' && text(details.reason) ? { details: { ...details, reason: tr(lang, details.reason) } } : {}),
  };
}
async function sendJson(req: RouteRequest, res: ServerResponse, status: number, body: Record<string, unknown>, headers: OutgoingHttpHeaders = {}, done?: () => void) {
  const shown = status >= 400 ? await inLanguage(req, body) : body;
  if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(shown), done);
}

function requestUrl(req: RouteRequest) {
  const host = req.headers.host;
  try {
    if (typeof host !== 'string' || !host || /[\s/\\?#@]/.test(host)) throw new Error();
    new URL(`http://${host}`);
    if (typeof req.url !== 'string' || !req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) throw new Error();
    // Routing does not depend on the client's Host value.
    return new URL(req.url, 'http://unihub.invalid');
  } catch {
    throw Object.assign(new Error('Invalid request address'), { status: 400 });
  }
}

// Enclose parsing, routing and headers as well as the asynchronous route body.
// A malformed request must never become an unhandled rejected HTTP callback.
// Every request gets an id: the X-Request-Id response header, the body of a
// 500 (so a person can report it) and every log line written while it runs.
async function handleRequest(req: RouteRequest, res: ServerResponse) {
  const requestId = newRequestId();
  res.setHeader('X-Request-Id', requestId);
  const started = Date.now();
  return withRequestId(requestId, () => withRequestLanguage(req, () => timeRequest(req.method, res, async () => {
    try {
      await dispatchRequest(req, res);
    } catch (error) {
      const response = clientError(error, 'Internal Server Error');
      if (response.status === 500) log.error('HTTP', 'Request dispatch failed', error, { method: req.method });
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) { res.destroy(); return; }
      await sendJson(req, res, response.status, response.status >= 500 ? { ...response, requestId } : response, { 'Cache-Control': 'no-store' });
    } finally {
      // The route as declared, never the path or its query.
      if (debugOn()) {
        let route = 'unmatched';
        try { route = matchRoute(req.method!, requestUrl(req).pathname)?.key ?? route; } catch { /* unmatched */ }
        log.debug('HTTP', 'Request', { route, status: res.statusCode, ms: Date.now() - started });
      }
    }
  })));
}

// The server's 'upgrade' event: a WebSocket handshake goes through the same
// dispatch as every request, its answer written on the socket. Only a route
// with response 'upgrade' accepts it; any refusal closes the connection.
function handleUpgrade(req: UpgradeRequest, socket: Socket, head: Buffer) {
  socket.on('error', () => socket.destroy());
  const res = new ServerResponse(req);
  res.shouldKeepAlive = false;
  res.assignSocket(socket);
  res.once('finish', () => socket.destroySoon());
  req.upgrade = { socket, head };
  handleRequest(req, res).catch(() => socket.destroy());
}

interface Refusal { status: number; body: Record<string, unknown> }

// The gates after sign-in, CSRF and permission, in order, before the body is
// read and before any side effect: the first refusal answers the request.
async function gateRefusal(spec: RouteSpec, req: RouteRequest, routeKey: string, url: URL, userId: string | null): Promise<Refusal | null> {
  if (userId && spec.module) {
    // A module the person switched off, or one an administrator's policy
    // forbids them (0.30: with the policy and its reason in details).
    if (!await isModuleEnabled(userId, spec.module)) {
      const policy = (await getUserModules(userId)).find(entry => entry.id === spec.module)?.policy;
      return { status: 403, body: { error: policy?.reason ?? 'This module is disabled. Enable it in Settings.', code: 'MODULE_DISABLED', module: spec.module,
        ...(policy ? { details: { policy: policy.key, reason: policy.reason } } : {}) } };
    }
    // Phone contacts forbidden (0.30): the Android app's contacts sync is
    // told the module is off, and every app in the support window then
    // removes UniHub's contacts from the phone (it treats the listing as
    // gone); the same routes keep working for the page.
    if (spec.module === 'contacts' && req.headers['x-background-sync'] === '1') {
      const phoneSync = await resolvePolicy(userId, 'contacts.phone_sync');
      if (!phoneSync.allowed) {
        return { status: 403, body: { error: phoneSync.reason, code: 'MODULE_DISABLED', module: 'contacts', details: { policy: 'contacts.phone_sync', reason: phoneSync.reason } } };
      }
    }
  }

  // F13: a data-safety policy that forbids the person this route's action
  // refuses it with 403 POLICY_FORBIDS and its plain reason.
  const policies = routePolicies(spec, url.searchParams);
  if (userId && policies.length) await assertAllowed(userId, policies);

  // The app lock (0.29): a device short of the lock the person's policies
  // require is refused the locked parts with 403 APP_LOCK_REQUIRED and the
  // administrator's reason, administrators included on their own devices.
  // Exempt routes (http/route.ts gates) stay open; with no requirement
  // nothing changes.
  if (userId && spec.auth !== 'public' && !gatesExempt(spec, req)) {
    const modules = [spec.module, ...spec.appLockModules ?? []].filter((module): module is string => !!module);
    const refusal = await appLockRefusal(userId, req.sessionDeviceId ?? null, modules);
    if (refusal) {
      return { status: 403, body: {
        error: refusal.reason ?? 'Your administrator requires the app lock on this device.',
        code: 'APP_LOCK_REQUIRED',
        status: 403,
        details: refusal,
      } };
    }

    // Two-factor authentication required (0.30, auth.two_factor): a person
    // without it gets 7 days from the first time this gate (or a policy save)
    // finds the rule applying to them; after that every route that is not
    // exempt answers 403 TWO_FACTOR_REQUIRED, administrators included.
    const { refused } = await twoFactorRequirement(userId, req.twoFactor ?? null);
    if (refused) return { status: 403, body: { error: refused.reason, code: 'TWO_FACTOR_REQUIRED', status: 403, details: refused } };
  }
  return null;
}

// The checks before a route runs, in order: the session, CSRF, the
// permission, then the gates. Writes the refusal and answers null, or
// answers the signed-in person (null for a public route without one).
async function admit(spec: RouteSpec, req: RouteRequest, res: ServerResponse, routeKey: string, url: URL): Promise<{ userId: string | null } | null> {
  if (spec.auth === 'ai') return admitAi(req, res);
  const userId = (await verifyToken(req, { renew: true })) ?? null;
  if (userId) refreshSessionCookies(req, res);
  // Who and where from, for the security and activity entries of this request.
  const agent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
  setRequestOrigin({ userId, ip: getClientIP(req), deviceId: userId ? req.sessionDeviceId ?? null : null, userAgent: agent,
    source: deviceFromUserAgent(agent).kind === 'android' ? 'android' : 'web' });
  if (!userId && spec.auth !== 'public') {
    await sendJson(req, res, 401, { error: 'Unauthorized', status: 401 });
    return null;
  }

  // Validate CSRF token for authenticated state-changing requests
  if (userId && !validateCsrfToken(req, spec.csrf)) {
    await recordBounded({ action: 'request.csrf_refused', actorId: userId, targetUserId: userId, details: { route: routeKey } });
    await sendJson(req, res, 403, { error: 'CSRF token validation failed', status: 403 });
    return null;
  }

  if (spec.auth === 'admin' && !(await hasPermission(userId, spec.permission!))) {
    await recordBounded({ action: 'request.admin_refused', actorId: userId, targetUserId: userId, details: { route: routeKey } });
    await sendJson(req, res, 403, { error: 'Forbidden', status: 403 });
    return null;
  }

  const refusal = await gateRefusal(spec, req, routeKey, url, userId);
  if (refusal) {
    await sendJson(req, res, refusal.status, refusal.body);
    return null;
  }
  return { userId };
}

// An AI client at /api/mcp: its access token alone, never a session cookie or
// session token (both answer 401), and none of the session gates: the
// connection, the person, 2FA, AI access and the policies are checked per
// call (services/ai-access.ts). A session token is not an access token, and
// an access token is no session anywhere else.
async function admitAi(req: RouteRequest, res: ServerResponse): Promise<{ userId: string } | null> {
  const { aiCaller, bearerChallenge, noteUse } = require('./services/ai-access') as typeof import('./services/ai-access');
  const ip = getClientIP(req);
  const caller = await aiCaller(req.headers.authorization);
  const agent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
  setRequestOrigin({ userId: caller?.userId ?? null, ip, deviceId: null, userAgent: agent, source: 'ai', connectionId: caller?.connectionId ?? null });
  if (!caller) {
    res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': await bearerChallenge(!!req.headers.authorization) });
    res.end(JSON.stringify({ error: 'An AI access token is required', status: 401 })); // i18n-skip: an AI client reads it, not a person
    return null;
  }
  req.aiCaller = caller;
  await noteUse(caller, ip).catch(error => log.error('AI', 'Recording an AI connection\'s use failed', error));
  return { userId: caller.userId };
}

async function dispatchRequest(req: RouteRequest, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const url = requestUrl(req);
  // A path that matches no key keeps its own key and is a 404 below.
  const match = matchRoute(req.method!, url.pathname);
  const routeKey = match ? match.key : `${req.method} ${url.pathname}`;
  req.params = match ? match.params : {};
  noteRequest({ route: match ? match.key : null });

  // CORS headers
  const allowedOrigin = getAllowedOriginForRequest(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  // Every header the client sends: a browser drops a cross-origin request
  // whose preflight leaves one out, and mail changes then look lost.
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, Idempotency-Key, X-Background-Sync');

  // The first run's restore replaces the database (instance-restore-here.ts): only the health checks answer.
  if (restoreInProgress() && routeKey !== 'GET /health' && routeKey !== 'GET /api/version') {
    await sendJson(req, res, 503, { error: 'A backup is being restored; UniHub restarts when it is done.', code: 'RESTORE_IN_PROGRESS' }, { 'Retry-After': '30' });
    return;
  }

  if (req.method === 'OPTIONS') {
    if (req.headers.origin && !allowedOrigin) {
      await sendJson(req, res, 403, { error: 'Origin not allowed' });
      return;
    }
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.headers.origin && !allowedOrigin) {
    await sendJson(req, res, 403, { error: 'Origin not allowed' });
    return;
  }

  const spec = routeTable[routeKey];
  if (!spec) {
    await sendJson(req, res, 404, { error: 'Not Found' });
    return;
  }

  if ((req as UpgradeRequest).upgrade && spec.response !== 'upgrade') {
    await sendJson(req, res, 400, { error: 'This address does not take a WebSocket' });
    return;
  }

  let temporaryUploadPath: string | null = null;
  try {
    // Sign-in, CSRF, permission and the gates, with the person's rules read
    // once for all of them (settings.ts withRequestPolicies); null when one
    // of them answered. The route runs outside, with fresh reads.
    const admitted = await withRequestPolicies(() => admit(spec, req, res, routeKey, url));
    if (!admitted) return;
    const { userId } = admitted;
    noteRequest({ signedIn: !!userId && spec.auth !== 'public' });

    const maxBodySize = spec.body?.limit ?? DEFAULT_BODY_LIMIT;
    if (isRequestBodyTooLarge(req, maxBodySize)) {
      await sendJson(req, res, 413, { error: msg`Request body too large (max ${maxBodySize} bytes)` }, { Connection: 'close' });
      return;
    }

    let body: unknown;
    if (spec.body?.kind === 'none') {
      body = undefined;
    } else if (spec.body?.kind === 'upload') {
      const root = uploadSpoolRoot();
      await sweepStaleSpoolOnce(root);
      temporaryUploadPath = path.join(root, `${crypto.randomUUID()}.upload`);
      const spooled = await parseRawBodyToFile(req, temporaryUploadPath, maxBodySize);
      if (spooled && spooled.size === 0) {
        await sendJson(req, res, 400, { error: 'The upload is empty.', code: 'UPLOAD_EMPTY', status: 400 });
        return;
      }
      const rawType = req.headers['content-type'];
      const contentType = typeof rawType === 'string' ? rawType.trim() : '';
      body = spooled && ({ path: spooled.filePath, size: spooled.size, contentType,
        mediaType: contentType.split(';')[0].trim().toLowerCase() } satisfies UploadBody);
    } else {
      body = await parseBody(req, maxBodySize, { form: spec.body?.kind === 'form' });
    }

    if (body === null) {
      await sendJson(req, res, 413, { error: msg`Request body too large (max ${maxBodySize} bytes)` }, { Connection: 'close' }, () => req.destroy());
      return;
    }

    const result = spec.auth === 'public'
      ? await spec.handler(req, userId ?? null, body, res)
      : await spec.handler(req, userId!, body, res);

    // A streaming route (GET /api/events, the Android notification stream) has
    // written and owns the response, an upgrade route the socket; only a
    // refusal before that is serialized.
    if ((spec.response === 'stream' || spec.response === 'upgrade') && (result === undefined || res.headersSent)) return;
    if (!result) throw new Error('Route returned no response');

    if (result.__redirect) {
      res.writeHead(302, { Location: result.__redirect });
      res.end();
      return;
    }

    if (Object.prototype.hasOwnProperty.call(result, '__html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(result.__html);
      return;
    }

    // Raw response (used by vCard export and attachments)
    if (result.__raw) {
      const filename = result.__filename || 'download';
      const dispositionType = result.__disposition === 'inline' ? 'inline' : 'attachment';
      const contentDisposition = buildContentDisposition(dispositionType, filename);

      const headers: OutgoingHttpHeaders = { 'Cache-Control': 'no-cache', ...result.__headers };
      if (result.__etag) {
        headers.ETag = `"${result.__etag}"`;
        if (etagMatches(req.headers['if-none-match'], headers.ETag)) {
          res.writeHead(304, headers);
          res.end();
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': result.__contentType || 'application/octet-stream',
        'Content-Disposition': contentDisposition,
        ...headers,
      });
      res.end(result.__raw);
      return;
    }

    if (result.__streamPath) {
      const filename = result.__filename || 'download';
      const dispositionType = result.__disposition === 'inline' ? 'inline' : 'attachment';
      const contentDisposition = buildContentDisposition(dispositionType, filename);
      const contentLength = result.__contentLength === undefined || result.__contentLength === null
        ? null
        : Number(result.__contentLength);
      const ranges = result.__ranges !== false;
      const headers: OutgoingHttpHeaders = {
        'Content-Type': result.__contentType || 'application/octet-stream',
        'Content-Disposition': contentDisposition,
        'Cache-Control': 'no-cache',
        'Accept-Ranges': ranges ? 'bytes' : 'none',
        ...result.__headers,
      };
      const validators = ranges ? fileValidators(await fs.promises.stat(result.__streamPath).catch(() => null)) : null;
      if (validators) {
        headers.ETag = validators.etag;
        headers['Last-Modified'] = validators.lastModified;
      }

      let status = 200;
      let streamOptions: { start: number; end: number } | undefined;
      if (ranges && req.headers.range && Number.isSafeInteger(contentLength) && contentLength! > 0
        && rangeAllowed(req.headers['if-range'], validators)) {
        const range = parseSingleByteRange(req.headers.range, contentLength!);
        if (!range) {
          res.writeHead(416, {
            ...headers,
            'Content-Range': `bytes */${contentLength}`,
            'Content-Length': '0',
          });
          res.end();
          return;
        }
        status = 206;
        streamOptions = range;
        headers['Content-Range'] = `bytes ${range.start}-${range.end}/${contentLength}`;
        headers['Content-Length'] = String(range.end - range.start + 1);
      } else if (Number.isSafeInteger(contentLength) && contentLength! >= 0) {
        headers['Content-Length'] = String(contentLength);
      }
      res.writeHead(status, headers);
      // No further than the length announced: a file still being written (today's log) grows meanwhile.
      const stream = fs.createReadStream(result.__streamPath, streamOptions ?? (Number.isSafeInteger(contentLength) && contentLength! > 0 ? { start: 0, end: contentLength! - 1 } : undefined));
      stream.on('error', (error) => {
        log.error('HTTP', 'Stream response failed', error, { route: routeKey });
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
        }
        res.end();
      });
      res.once('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }

    const status = result.status || 200;
    delete result.status;

    // A JSON answer with __etag: 304 without a body when the page holds it already.
    if (result.__etag) {
      const etag = `"${result.__etag}"`;
      delete result.__etag;
      if (status === 200 && etagMatches(req.headers['if-none-match'], etag)) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.setHeader('ETag', etag);
    }
    await sendJson(req, res, status, status >= 500 ? { ...result, requestId: res.getHeader('X-Request-Id') } : result);
  } catch (error) {
    // Error contract (docs/ARCHITECTURE.md, Request Handling): a thrown error
    // with a 4xx status answers with it; anything else is a generic 500 whose
    // text stays in the log, with the route but never the request body.
    const response = clientError(error, 'Internal Server Error');
    if (response.status === 500) log.error('HTTP', 'Request failed', error, { route: routeKey });
    await sendJson(req, res, response.status, response.status >= 500 ? { ...response, requestId: res.getHeader('X-Request-Id') } : response);
  } finally {
    if (temporaryUploadPath) {
      await fs.promises.rm(temporaryUploadPath, { force: true }).catch(() => {});
    }
  }
}

export {
  handleRequest,
  handleUpgrade,
};
