import crypto from 'crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { AiLevel, EffectivePolicy, PolicyKey } from '../contracts/policies';

import { db } from '../state';
import { badRequest, forbidden, notFound } from '../http/errors';
import { log, requestOrigin } from '../log';
import { can } from '../security/permissions';
import { recordAudit } from './audit';
import { recordBounded } from './security-events';
import { enqueueAiConnection } from './notifications';
import { policyForEveryone, resolvePolicies } from './settings';
import { getUserModules } from './module-settings';
import { withTransaction } from './transactions';
import { msg, s, tr, type Lang } from '../i18n';
import { userLanguage } from '../i18n/language';

// AI access over MCP: UniHub is its own OAuth 2.1 authorisation server for
// the AI clients a person connects (/api/mcp is the protected resource).
// Clients register themselves (RFC 7591, public clients only); the person
// approves on the consent page with their password and second factor; the
// code is exchanged with PKCE S256 for an opaque access token (1 hour) and a
// rotating refresh token. Only hashes are stored. Every call checks again the
// connection, the person, the installation's switch and the policies, so a
// change applies at the next call. Chat is never reachable.

type AiModule = 'mail' | 'contacts' | 'calendar' | 'recordings';
type ConnectionKind = 'personal' | 'admin';
type Levels = Partial<Record<AiModule, AiLevel>>;

const AI_MODULES: readonly AiModule[] = ['mail', 'contacts', 'calendar', 'recordings'];
// Every sentence a person or an agent sees, whole (no sentence is put together from parts).
const SENTENCES: Record<AiModule, Record<'off' | 'offByAdmin' | 'offInSettings' | 'adminNone' | 'adminNoneTell' | 'adminRead' | 'adminReadTell' | 'noRead' | 'noReadTell' | 'noChange' | 'noChangeTell' | 'aboveLimit', string>> = {
  mail: {
    off: 'Mail is turned off for this person.',
    offByAdmin: 'Your administrator turned Mail off in your UniHub, so I cannot use it.',
    offInSettings: 'Mail is turned off in your UniHub (Settings › Pages and modules), so I cannot use it.',
    adminNone: 'Your administrator allows AI clients no access to Mail.',
    adminNoneTell: 'Your UniHub administrator does not allow me to use your mail.',
    adminRead: 'Your administrator allows AI clients only to read Mail.',
    adminReadTell: 'Your UniHub administrator allows me only to read your mail, not to change anything there.',
    noRead: 'This connection is not allowed to read Mail.',
    noReadTell: 'My connection to UniHub does not allow me to read your mail. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    noChange: 'This connection is not allowed to change Mail.',
    noChangeTell: 'My connection to UniHub does not allow me to change your mail. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    aboveLimit: s('You chose more for Mail than your administrator allows. Choose a level the page offers.'),
  },
  contacts: {
    off: 'Contacts is turned off for this person.',
    offByAdmin: 'Your administrator turned Contacts off in your UniHub, so I cannot use it.',
    offInSettings: 'Contacts is turned off in your UniHub (Settings › Pages and modules), so I cannot use it.',
    adminNone: 'Your administrator allows AI clients no access to Contacts.',
    adminNoneTell: 'Your UniHub administrator does not allow me to use your contacts.',
    adminRead: 'Your administrator allows AI clients only to read Contacts.',
    adminReadTell: 'Your UniHub administrator allows me only to read your contacts, not to change anything there.',
    noRead: 'This connection is not allowed to read Contacts.',
    noReadTell: 'My connection to UniHub does not allow me to read your contacts. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    noChange: 'This connection is not allowed to change Contacts.',
    noChangeTell: 'My connection to UniHub does not allow me to change your contacts. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    aboveLimit: s('You chose more for Contacts than your administrator allows. Choose a level the page offers.'),
  },
  calendar: {
    off: 'Calendar and ToDo is turned off for this person.',
    offByAdmin: 'Your administrator turned Calendar and ToDo off in your UniHub, so I cannot use it.',
    offInSettings: 'Calendar and ToDo is turned off in your UniHub (Settings › Pages and modules), so I cannot use it.',
    adminNone: 'Your administrator allows AI clients no access to Calendar and ToDo.',
    adminNoneTell: 'Your UniHub administrator does not allow me to use your Calendar and ToDo.',
    adminRead: 'Your administrator allows AI clients only to read Calendar and ToDo.',
    adminReadTell: 'Your UniHub administrator allows me only to read your Calendar and ToDo, not to change anything there.',
    noRead: 'This connection is not allowed to read Calendar and ToDo.',
    noReadTell: 'My connection to UniHub does not allow me to read your Calendar and ToDo. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    noChange: 'This connection is not allowed to change Calendar and ToDo.',
    noChangeTell: 'My connection to UniHub does not allow me to change your Calendar and ToDo. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    aboveLimit: s('You chose more for Calendar and ToDo than your administrator allows. Choose a level the page offers.'),
  },
  recordings: {
    off: 'Recordings is turned off for this person.',
    offByAdmin: 'Your administrator turned Recordings off in your UniHub, so I cannot use it.',
    offInSettings: 'Recordings is turned off in your UniHub (Settings › Pages and modules), so I cannot use it.',
    adminNone: 'Your administrator allows AI clients no access to Recordings.',
    adminNoneTell: 'Your UniHub administrator does not allow me to use your recordings.',
    adminRead: 'Your administrator allows AI clients only to read Recordings.',
    adminReadTell: 'Your UniHub administrator allows me only to read your recordings, not to change anything there.',
    noRead: 'This connection is not allowed to read Recordings.',
    noReadTell: 'My connection to UniHub does not allow me to read your recordings. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    noChange: 'This connection is not allowed to change Recordings.',
    noChangeTell: 'My connection to UniHub does not allow me to change your recordings. You can allow it in UniHub under Settings › AI access, with Change on this connection.',
    aboveLimit: s('You chose more for Recordings than your administrator allows. Choose a level the page offers.'),
  },
};
const LEVELS: readonly AiLevel[] = ['off', 'read', 'read_write'];
const rank = (level: AiLevel) => LEVELS.indexOf(level);
const lower = (a: AiLevel, b: AiLevel) => (rank(a) <= rank(b) ? a : b);
const LIFETIMES = [7, 30, 90, 180] as const;

const ACCESS_SECONDS = 3600;
const CODE_MS = 60_000;
// A refresh token stays good this long after it was rotated (a lost answer, two processes of one client); later it is a replay.
const REFRESH_GRACE_SECONDS = 60;
const ACCESS_PREFIX = 'uh_at_';
const REFRESH_PREFIX = 'uh_rt_';

const hashOf = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const newSecret = () => crypto.randomBytes(32).toString('base64url');
const oauthError = (error: string, description: string, status = 400) => ({ error, error_description: description, status });

// --- The installation's switch and its public address -------------------------------

async function storedOrigin(executor: SqlExecutor = db): Promise<string | null> {
  const [[row]] = await executor.execute<RowDataPacket[]>("SELECT setting_value FROM system_settings WHERE setting_key = 'ai_access_origin'");
  return row ? String(row.setting_value) : null;
}

/** The address AI clients use while AI access is on; null while it is off. */
async function aiOrigin(executor: SqlExecutor = db): Promise<string | null> {
  if ((await policyForEveryone('ai.access', executor)).everyone.value !== 'on') return null;
  return storedOrigin(executor);
}

/** The OAuth and metadata endpoints answer as if they did not exist while AI access is off. */
async function requireOrigin(): Promise<string> {
  const origin = await aiOrigin();
  if (!origin) throw notFound('AI_ACCESS_OFF', 'AI access is not available on this server.'); // i18n-skip: only AI clients call these endpoints
  return origin;
}

const resourceOf = (origin: string) => `${origin}/api/mcp`;
const resourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource/api/mcp`;

/** RFC 9728. */
async function protectedResourceMetadata() {
  const origin = await requireOrigin();
  return { resource: resourceOf(origin), authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'UniHub' };
}

/** RFC 8414. The authorisation endpoint is the web app's consent page; no Client ID Metadata Documents. */
async function authorizationServerMetadata() {
  const origin = await requireOrigin();
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/ai/connect`,
    token_endpoint: `${origin}/api/ai/oauth/token`,
    registration_endpoint: `${origin}/api/ai/oauth/register`,
    revocation_endpoint: `${origin}/api/ai/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  };
}

/** The WWW-Authenticate header of a 401 at /api/mcp (MCP authorisation, RFC 9728 section 5.1). */
async function bearerChallenge(tokenPresented: boolean) {
  const origin = await aiOrigin().catch(() => null);
  const parts = [origin ? `resource_metadata="${resourceMetadataUrl(origin)}"` : null, tokenPresented ? 'error="invalid_token"' : null].filter(Boolean);
  return parts.length ? `Bearer ${parts.join(', ')}` : 'Bearer';
}

// --- Clients (RFC 7591) ---------------------------------------------------------------

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

function redirectAllowed(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 512) return false;
  try {
    const url = new URL(value);
    return !url.hash && !url.username && !url.password
      && (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)));
  } catch { return false; }
}

// Exact match, except the port of a loopback address (RFC 8252 section 7.3).
function redirectMatches(registered: string, requested: string) {
  if (registered === requested) return true;
  try {
    const [a, b] = [new URL(registered), new URL(requested)];
    if (a.protocol !== 'http:' || !LOOPBACK.has(a.hostname) || a.hostname !== b.hostname) return false;
    a.port = ''; b.port = '';
    return a.href === b.href;
  } catch { return false; }
}

/** POST /api/ai/oauth/register: a public client and its redirect addresses. */
async function registerClient(input: unknown) {
  await requireOrigin();
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(redirectAllowed)) {
    return oauthError('invalid_redirect_uri', 'Give one to five redirect_uris, each https or http on a loopback address, without a fragment.');
  }
  const grants = body.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.includes('authorization_code') || grants.some(grant => grant !== 'authorization_code' && grant !== 'refresh_token'))) {
    return oauthError('invalid_client_metadata', 'Only the authorization_code and refresh_token grants are offered.');
  }
  const responses = body.response_types;
  if (responses !== undefined && (!Array.isArray(responses) || responses.some(type => type !== 'code'))) return oauthError('invalid_client_metadata', 'Only the code response type is offered.');
  // The name stands inside sentences: a line break or a character that turns the writing direction would change what they say.
  const name = (typeof body.client_name === 'string' ? body.client_name : '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 100) || 'AI client';
  const id = crypto.randomUUID();
  // Old revoked or expired connections, then clients that never connected, go first.
  await db.execute('DELETE FROM ai_connections WHERE revoked_at < UTC_TIMESTAMP() - INTERVAL 30 DAY OR expires_at < UTC_TIMESTAMP() - INTERVAL 30 DAY');
  await db.execute(`DELETE FROM ai_clients WHERE created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY
    AND NOT EXISTS (SELECT 1 FROM ai_connections c WHERE c.client_id = ai_clients.id)`);
  const [[unused]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM ai_clients WHERE NOT EXISTS (SELECT 1 FROM ai_connections c WHERE c.client_id = ai_clients.id)');
  // Bounds the table when many addresses register and never connect.
  if (Number(unused.n) >= 10000) return oauthError('temporarily_unavailable', 'Too many AI clients are registered and unused; try again later.', 429);
  await db.execute('INSERT INTO ai_clients (id, name, redirect_uris) VALUES (?, ?, ?)', [id, name, JSON.stringify(uris)]);
  // Registered as a public client whatever authentication method it asked for (RFC 7591 section 3.2.1).
  return { status: 201, client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
}

// --- The consent page's request (the web app draws it) ---------------------------------

interface AuthorizeParams { response_type?: unknown; client_id?: unknown; redirect_uri?: unknown; code_challenge?: unknown; code_challenge_method?: unknown; state?: unknown; resource?: unknown; scope?: unknown }
interface ClientRow extends RowDataPacket { id: string; name: string; redirect_uris: string }
interface PersonRow extends RowDataPacket { role: string; is_active: number; two_factor_enabled: number }

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

async function liveCount(userId: string, executor: SqlExecutor) {
  const [[row]] = await executor.execute<RowDataPacket[]>('SELECT COUNT(*) AS live FROM ai_connections WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()', [userId]);
  return Number(row.live);
}

type Policies = { [K in PolicyKey]: EffectivePolicy<K> };

/** The most a connection may do in each module now: the administrator's levels, and off for a module the person cannot use. */
async function ceilings(userId: string, policies: Policies): Promise<Record<AiModule, AiLevel>> {
  const modules = await getUserModules(userId);
  return Object.fromEntries(AI_MODULES.map(module => [module, modules.find(entry => entry.id === module)?.enabled
    ? lower(policies['ai.level'].value, policies[`ai.${module}`].value) : 'off'])) as Record<AiModule, AiLevel>;
}

// Refused at the consent page, with a security entry (bounded per address: the page can be reloaded).
async function refuseConsent(userId: string, code: string, message: string, reason: string, back?: object) {
  await recordBounded({ action: 'ai.connection_refused', actorId: userId, targetUserId: userId, details: { reason } });
  return forbidden(code, message, back);
}

/**
 * GET /api/ai/authorize (signed in): checks the client's request as the
 * consent page received it and answers what the page shows and may offer.
 * Nothing is stored; the page keeps the request in its address (also
 * through a sign-in) and sends it back with the person's choices.
 * Once the client and its return address are known to belong together, a
 * refusal carries the address that answers the client as OAuth says; the page
 * offers it as a button and never follows it by itself (RFC 9700, 4.11).
 */
async function readAuthorizeRequest(userId: string, params: AuthorizeParams) {
  const origin = await aiOrigin();
  if (!origin) throw await refuseConsent(userId, 'AI_ACCESS_OFF', s('Your administrator has not turned AI access on.'), 'off');
  const clientId = text(params.client_id);
  const [[client]] = clientId ? await db.execute<ClientRow[]>('SELECT id, name, redirect_uris FROM ai_clients WHERE id = ?', [clientId]) : [[]];
  if (!client) throw badRequest('AI_CLIENT_UNKNOWN', 'This AI client is not registered here. Start connecting again from the AI app.');
  const registered = JSON.parse(client.redirect_uris) as string[];
  const asked = text(params.redirect_uri);
  const redirectUri = asked === undefined && registered.length === 1 ? registered[0] : asked;
  if (!redirectUri || !registered.some(uri => redirectMatches(uri, redirectUri))) {
    throw badRequest('AI_REDIRECT_MISMATCH', 'The AI app asked to return to an address it did not register. Start connecting again from the AI app.');
  }
  const state = text(params.state)?.slice(0, 1024);
  const back = (query: Record<string, string>) => {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries({ ...query, ...(state !== undefined ? { state } : {}), iss: origin })) url.searchParams.set(key, value);
    return url.href;
  };
  const answer = (error: string) => ({ return_url: back({ error }), redirect_host: new URL(redirectUri).host });
  const challenge = text(params.code_challenge);
  if (params.response_type !== 'code' || params.code_challenge_method !== 'S256' || !challenge || !/^[A-Za-z0-9._~-]{43,128}$/.test(challenge)) {
    throw badRequest('AI_REQUEST_INVALID', 'The AI app sent an incomplete request (it needs the code flow with PKCE S256). Update the AI app or start again.',
      answer(params.response_type !== 'code' ? 'unsupported_response_type' : 'invalid_request'));
  }
  const resource = text(params.resource);
  if (resource !== undefined && resource !== resourceOf(origin)) throw badRequest('AI_RESOURCE_UNKNOWN', 'The AI app asked for access to another server. Start connecting again from the AI app.', answer('invalid_target'));

  const [[person]] = await db.execute<PersonRow[]>('SELECT role, is_active, two_factor_enabled FROM users WHERE id = ?', [userId]);
  if (!Number(person?.two_factor_enabled)) throw await refuseConsent(userId, 'AI_TWO_FACTOR_REQUIRED', s('AI access needs two-factor authentication. Turn it on in Settings › Security, then connect again.'), 'two_factor', answer('access_denied'));
  const policies = await resolvePolicies(userId);
  const limit = policies['ai.connections_per_person'].value;
  if (await liveCount(userId, db) >= limit) {
    throw await refuseConsent(userId, 'AI_CONNECTION_LIMIT', s('You have as many AI connections as your administrator allows. Revoke one in Settings › AI access, then connect again.'), 'limit', answer('access_denied'));
  }
  const allowed = await ceilings(userId, policies);
  const adminAvailable = policies['ai.admin'].value === 'on' && can(person.role, 'server.settings');
  // A "No AI" group: nothing a connection could reach, so no connection.
  if (!adminAvailable && AI_MODULES.every(module => allowed[module] === 'off')) {
    throw await refuseConsent(userId, 'AI_ACCESS_OFF', s('Your administrator has not allowed AI access for you.'), 'off', answer('access_denied'));
  }
  const maxDays = policies['ai.connection_max_days'].value;
  const lifetimes = LIFETIMES.filter(days => days <= maxDays);
  return {
    client: { id: client.id, name: client.name, redirect_host: new URL(redirectUri).host },
    ceilings: allowed,
    lifetimes,
    default_days: lifetimes.includes(90) ? 90 : maxDays,
    admin_available: adminAvailable,
    deny_url: back({ error: 'access_denied' }),
    grant: { redirectUri, challenge, resource: resource ?? null, back },
  };
}

// shortcut: pending codes live in this process for 60 s (one API process); a second API replica would need them in the database.
interface PendingCode { userId: string; clientId: string; redirectUri: string; challenge: string; resource: string | null; kind: ConnectionKind; levels: Levels; days: number; deviceId: string | null; until: number; connectionId?: string; reused?: boolean }
const codes = new Map<string, PendingCode>();

function sweepCodes(now = Date.now()) {
  for (const [key, code] of codes) if (code.until <= now) codes.delete(key);
}

/**
 * POST /api/ai/authorize, after the route checked the password and the
 * second factor again: the person's choices within what readAuthorizeRequest
 * offered, as a single-use code for the AI client.
 */
async function approveAuthorizeRequest(userId: string, params: AuthorizeParams, choice: { kind?: unknown; levels?: unknown; days?: unknown }, deviceId: string | null = null) {
  const request = await readAuthorizeRequest(userId, params);
  const kind: ConnectionKind = choice.kind === 'admin' ? 'admin' : 'personal';
  if (choice.kind !== undefined && choice.kind !== 'admin' && choice.kind !== 'personal') throw badRequest('AI_REQUEST_INVALID', 'kind is personal or admin.');
  if (kind === 'admin' && !request.admin_available) throw forbidden('AI_ADMIN_UNAVAILABLE', 'Your administrator does not allow AI clients to use the administration tools, or you are not an administrator.');
  const days = Number(choice.days);
  if (!(request.lifetimes as readonly number[]).includes(days)) throw badRequest('AI_LIFETIME_INVALID', 'Choose one of the connection lifetimes the page offers.');
  const asked = (choice.levels && typeof choice.levels === 'object' ? choice.levels : {}) as Record<string, unknown>;
  const levels: Levels = {};
  if (kind === 'personal') {
    for (const [module, level] of Object.entries(asked)) {
      if (!AI_MODULES.includes(module as AiModule) || !LEVELS.includes(level as AiLevel)) throw badRequest('AI_LEVEL_INVALID', 'The request names a module or a level UniHub does not know.');
      if (rank(level as AiLevel) > rank(request.ceilings[module as AiModule])) {
        throw forbidden('AI_LEVEL_ABOVE_LIMIT', SENTENCES[module as AiModule].aboveLimit);
      }
      if (level !== 'off') levels[module as AiModule] = level as AiLevel;
    }
  }
  sweepCodes();
  if (codes.size >= 1000) throw forbidden('AI_BUSY', 'Too many connections are being made right now. Try again in a minute.');
  const code = newSecret();
  codes.set(hashOf(code), { userId, clientId: request.client.id, redirectUri: request.grant.redirectUri, challenge: request.grant.challenge, resource: request.grant.resource,
    kind, levels, days, deviceId, until: Date.now() + CODE_MS });
  return { redirect: request.grant.back({ code }) };
}

// --- The token endpoint ----------------------------------------------------------------

interface ConnectionRow extends RowDataPacket {
  id: string; user_id: string; client_id: string; kind: ConnectionKind; levels: string; expires_at: Date | string; revoked_at: Date | string | null;
  refresh_hash: string | null; previous_refresh_hash: string | null; previous_refresh_until: Date | string | null; name?: string;
}

const levelsText = (levels: Levels) => AI_MODULES.filter(module => levels[module]).map(module => `${module}:${levels[module]}`).join(',');
const parseLevels = (value: string): Levels => Object.fromEntries(value.split(',').filter(Boolean).map(pair => pair.split(':'))) as Levels;

/** New tokens on the connection, the old access token ending at once. `previous`: the refresh token now replaced, good for the grace. */
async function issueTokens(cx: SqlExecutor, connectionId: string, expiresAt: Date, previous: string | null) {
  const access = ACCESS_PREFIX + newSecret();
  const refresh = REFRESH_PREFIX + newSecret();
  const accessUntil = new Date(Math.min(Date.now() + ACCESS_SECONDS * 1000, expiresAt.getTime()));
  await cx.execute(`UPDATE ai_connections SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, previous_refresh_hash = ?,
    previous_refresh_until = IF(? IS NULL, NULL, UTC_TIMESTAMP() + INTERVAL ${REFRESH_GRACE_SECONDS} SECOND) WHERE id = ?`,
  [hashOf(access), accessUntil, hashOf(refresh), previous, previous, connectionId]);
  return { access_token: access, token_type: 'Bearer', expires_in: Math.max(1, Math.round((accessUntil.getTime() - Date.now()) / 1000)), refresh_token: refresh };
}

/** POST /api/ai/oauth/token (application/x-www-form-urlencoded): the code or a refresh token for tokens. */
async function exchangeToken(input: Record<string, unknown>) {
  const origin = await requireOrigin();
  const resource = text(input.resource);
  if (resource !== undefined && resource !== resourceOf(origin)) return oauthError('invalid_target', 'This server only issues tokens for its own AI access.');
  if (input.grant_type === 'authorization_code') return exchangeCode(input);
  if (input.grant_type === 'refresh_token') return refreshTokens(input);
  return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

async function exchangeCode(input: Record<string, unknown>) {
  const code = text(input.code);
  const key = code ? hashOf(code) : '';
  const pending = codes.get(key);
  if (!pending || pending.until <= Date.now()) return oauthError('invalid_grant', 'The code is unknown or has expired.');
  // A code works once; used again, the connection it made is revoked (OAuth 2.1 section 4.1.3).
  if (pending.connectionId) {
    pending.reused = true;
    codes.delete(key);
    await revokeConnections(db, { userId: pending.userId, id: pending.connectionId }, 'code_reused', null);
    return oauthError('invalid_grant', 'The code was already used.');
  }
  const verifier = text(input.code_verifier) ?? '';
  const redirect = text(input.redirect_uri);
  if (text(input.client_id) !== pending.clientId || (redirect !== undefined && redirect !== pending.redirectUri)
    || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || crypto.createHash('sha256').update(verifier).digest('base64url') !== pending.challenge) {
    codes.delete(key);
    return oauthError('invalid_grant', 'The code does not belong to this client, redirect address or code verifier.');
  }
  pending.connectionId = crypto.randomUUID();
  const connectionId = pending.connectionId;
  let clientName = '';
  const answer = await withTransaction(async cx => {
    // The person as now: still active, still with 2FA, still under the limit, AI access still on.
    const [[person]] = await cx.execute<PersonRow[]>('SELECT role, is_active, two_factor_enabled FROM users WHERE id = ? FOR UPDATE', [pending.userId]);
    const policies = await resolvePolicies(pending.userId, cx);
    if (!person || !Number(person.is_active) || !Number(person.two_factor_enabled) || policies['ai.access'].value !== 'on'
      || await liveCount(pending.userId, cx) >= policies['ai.connections_per_person'].value
      || (pending.kind === 'admin' && (policies['ai.admin'].value !== 'on' || !can(person.role, 'server.settings')))) {
      return oauthError('invalid_grant', 'The connection is no longer allowed; connect again.');
    }
    const expiresAt = new Date(Date.now() + Math.min(pending.days, policies['ai.connection_max_days'].value) * 86_400_000);
    await cx.execute('INSERT INTO ai_connections (id, user_id, client_id, kind, levels, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [connectionId, pending.userId, pending.clientId, pending.kind, levelsText(pending.levels), pending.redirectUri, expiresAt]);
    const tokens = await issueTokens(cx, connectionId, expiresAt, null);
    const [[client]] = await cx.execute<ClientRow[]>('SELECT name FROM ai_clients WHERE id = ?', [pending.clientId]);
    clientName = client?.name ?? '';
    await recordAudit({ action: 'ai.connection_made', actorId: pending.userId, targetUserId: pending.userId,
      details: { connection: connectionId, client: client?.name ?? null, kind: pending.kind, levels: levelsText(pending.levels) || null, days: pending.days } }, cx);
    return tokens;
  });
  // Used again while the connection was still being saved: there was nothing to revoke then, there is now.
  if (pending.reused) {
    await revokeConnections(db, { userId: pending.userId, id: connectionId }, 'code_reused', null);
    return oauthError('invalid_grant', 'The code was already used.');
  }
  // Not awaited: the notice neither delays the app's answer nor fails it.
  if ('access_token' in answer) {
    void enqueueAiConnection({ userId: pending.userId, connectionId, client: clientName, admin: pending.kind === 'admin', approvedOn: pending.deviceId })
      .catch(error => log.warn('AI', 'The notification about a new AI connection could not be queued', {}, error));
  }
  return answer;
}

async function refreshTokens(input: Record<string, unknown>) {
  const token = text(input.refresh_token);
  if (!token?.startsWith(REFRESH_PREFIX)) return oauthError('invalid_grant', 'The refresh token is unknown.');
  const presented = hashOf(token);
  return withTransaction(async cx => {
    const [[row]] = await cx.execute<ConnectionRow[]>(`SELECT id, user_id, client_id, expires_at, revoked_at, refresh_hash, previous_refresh_hash,
        previous_refresh_until > UTC_TIMESTAMP() AS in_grace FROM ai_connections WHERE refresh_hash = ? OR previous_refresh_hash = ? FOR UPDATE`, [presented, presented]);
    if (!row || row.revoked_at || new Date(row.expires_at) <= new Date() || text(input.client_id) !== row.client_id) return oauthError('invalid_grant', 'The refresh token is unknown, revoked or expired.');
    if (row.refresh_hash !== presented && !Number(row.in_grace)) {
      // A rotated token used again: someone else may hold it. The connection ends.
      await revokeConnections(cx, { userId: row.user_id, id: row.id }, 'refresh_reused', null);
      return oauthError('invalid_grant', 'The refresh token was already used; the connection was revoked for safety. Connect again.');
    }
    return issueTokens(cx, row.id, new Date(row.expires_at), row.refresh_hash);
  });
}

/** POST /api/ai/oauth/revoke (RFC 7009): either token ends its connection; unknown tokens answer the same. */
async function revokeToken(input: Record<string, unknown>) {
  await requireOrigin();
  const token = text(input.token);
  if (token) {
    const [[row]] = await db.execute<ConnectionRow[]>('SELECT id, user_id FROM ai_connections WHERE access_hash = ? OR refresh_hash = ?', [hashOf(token), hashOf(token)]);
    if (row) await revokeConnections(db, { userId: row.user_id, id: row.id }, 'client', null);
  }
  return {};
}

// --- Revocation -------------------------------------------------------------------------

/**
 * Ends the person's live connections (one, or one kind) with a security
 * entry. Called by the person, an administrator, a revoked token, and
 * wherever every session of the person ends (sessions.ts endUserSessions).
 */
async function revokeConnections(executor: SqlExecutor, { userId, id, kind }: { userId: string; id?: string; kind?: ConnectionKind }, reason: string, actorId: string | null) {
  const [result] = await executor.execute<ResultSetHeader>(`UPDATE ai_connections SET revoked_at = UTC_TIMESTAMP(), access_hash = NULL, refresh_hash = NULL, previous_refresh_hash = NULL
    WHERE user_id = ? AND revoked_at IS NULL${id ? ' AND id = ?' : ''}${kind ? ' AND kind = ?' : ''}`, [userId, ...(id ? [id] : []), ...(kind ? [kind] : [])]);
  if (result.affectedRows) {
    await recordAudit({ action: 'ai.connection_revoked', actorId, targetUserId: userId, details: { reason, count: result.affectedRows, ...(id ? { connection: id } : {}) } }, executor);
  }
  return result.affectedRows;
}

// --- The caller at /api/mcp ---------------------------------------------------------------

interface AiCaller { userId: string; connectionId: string; kind: ConnectionKind; levels: Levels }

/** The connection an access token at /api/mcp proves, or null (a 401). Session tokens and cookies never count here. */
async function aiCaller(authorization: string | undefined): Promise<AiCaller | null> {
  // The scheme is case-insensitive (RFC 7235 section 2.1).
  if (!authorization || !/^bearer /i.test(authorization)) return null;
  const token = authorization.slice(7).trim();
  if (!token.startsWith(ACCESS_PREFIX)) return null;
  const [[row]] = await db.execute<ConnectionRow[]>(`SELECT c.id, c.user_id, c.kind, c.levels FROM ai_connections c JOIN users u ON u.id = c.user_id
    WHERE c.access_hash = ? AND c.revoked_at IS NULL AND c.expires_at > UTC_TIMESTAMP() AND c.access_expires_at > UTC_TIMESTAMP()
      AND u.is_active = TRUE AND u.two_factor_enabled = TRUE`, [hashOf(token)]);
  if (!row) return null;
  return { userId: row.user_id, connectionId: row.id, kind: row.kind, levels: parseLevels(row.levels) };
}

/** After the boundary set the request's origin: the last use and address for the person's list, and one security entry per connection and hour (reads are not recorded). */
async function noteUse({ connectionId, userId }: AiCaller, ip: string | null) {
  await db.execute(`UPDATE ai_connections SET last_used_at = UTC_TIMESTAMP(), last_ip = ? WHERE id = ?
    AND (last_used_at IS NULL OR last_used_at <= UTC_TIMESTAMP() - INTERVAL 1 MINUTE OR NOT (last_ip <=> ?))`, [ip?.slice(0, 45) ?? null, connectionId, ip?.slice(0, 45) ?? null]);
  const [hour] = await db.execute<ResultSetHeader>(`UPDATE ai_connections SET use_recorded_at = UTC_TIMESTAMP() WHERE id = ?
    AND (use_recorded_at IS NULL OR use_recorded_at <= UTC_TIMESTAMP() - INTERVAL 1 HOUR)`, [connectionId]);
  if (hour.affectedRows) await recordAudit({ action: 'ai.token_used', actorId: userId, targetUserId: userId });
}

/** A tool's refusal: a stable code, the reason, where it is changed, and a sentence the agent can pass on. */
interface Refusal { code: string; reason: string; where: string; tell_person: string }

/**
 * Whether the connection may do `need` in `module` now: AI access on, a
 * personal connection, the module on for the person, and the lower of the
 * administrator's levels and the connection's own. Read fresh at each call.
 */
async function toolRefusal(caller: AiCaller, module: AiModule, need: 'read' | 'read_write'): Promise<Refusal | null> {
  const text = SENTENCES[module];
  const policies = await resolvePolicies(caller.userId);
  if (policies['ai.access'].value !== 'on') {
    return { code: 'AI_ACCESS_OFF', reason: 'AI access is turned off on this UniHub server.', where: 'your administrator',
      tell_person: 'Your UniHub administrator has turned AI access off, so I cannot reach your UniHub data right now.' };
  }
  if (caller.kind !== 'personal') {
    return { code: 'AI_WRONG_CONNECTION', reason: 'This is an administration connection; it reaches no personal data.', where: 'Settings › AI access',
      tell_person: 'This connection is for administration only. Connect me again as a personal connection to reach your own data.' };
  }
  const entry = (await getUserModules(caller.userId)).find(item => item.id === module);
  if (!entry?.enabled) {
    const byPolicy = !!entry?.policy;
    return { code: 'MODULE_OFF', reason: entry?.policy?.reason ?? text.off, where: byPolicy ? 'your administrator' : 'Settings › Pages and modules',
      tell_person: byPolicy ? text.offByAdmin : text.offInSettings };
  }
  const allowed = lower(policies['ai.level'].value, policies[`ai.${module}`].value);
  if (rank(allowed) < rank(need)) {
    return { code: 'AI_POLICY_LIMIT', reason: allowed === 'off' ? text.adminNone : text.adminRead, where: 'your administrator',
      tell_person: allowed === 'off' ? text.adminNoneTell : text.adminReadTell };
  }
  if (rank(caller.levels[module] ?? 'off') < rank(need)) {
    return { code: 'AI_CONNECTION_LIMIT', reason: need === 'read' ? text.noRead : text.noChange, where: 'Settings › AI access (Change on this connection)',
      tell_person: need === 'read' ? text.noReadTell : text.noChangeTell };
  }
  return null;
}

// --- What an AI connection sends -------------------------------------------------------------

/**
 * For a mail or an outside invitation sent in an AI connection's request
 * (the request's origin, never the client's word): null for a person's own
 * send, else the administrator's rule and the person's name for the notice.
 * A person sending a draft the AI made sends it from UniHub, without it.
 */
async function aiOutgoing(userId: string): Promise<{ mode: 'drafts' | 'notice' | 'unmarked'; name: string; lang: Lang } | null> {
  if (requestOrigin()?.source !== 'ai') return null;
  const mode = (await policyForEveryone('ai.outgoing')).everyone.value;
  const [[person]] = await db.execute<RowDataPacket[]>('SELECT full_name, email FROM users WHERE id = ?', [userId]);
  // The notice speaks for the sender, so it is in the sender's language, as UniHub's own mails are.
  const lang = await userLanguage(userId);
  return { mode, name: String(person?.full_name || person?.email || tr(lang, s('a UniHub user'))), lang };
}

const aiNotice = (name: string, lang: Lang) => tr(lang, msg`An AI assistant sent this message on behalf of ${name}.`);
const aiInvitationPrefix = (name: string, lang: Lang) => tr(lang, msg`[AI assistant for ${name}]`);
// i18n-skip: only an AI client's send reaches it, and the model reads it
const draftsOnly = () => forbidden('AI_DRAFTS_ONLY', 'Your administrator allows AI assistants only to prepare drafts. A person sends them from UniHub.');

// --- The person's connections, for Settings › AI access and the administrator ---------------

interface ListedRow extends RowDataPacket { id: string; name: string; kind: ConnectionKind; levels: string; redirect_uri: string; created_at: Date | string; expires_at: Date | string; last_used_at: Date | string | null }
const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

/** GET /api/ai/connections and the administrator's view of a person: the live connections, newest first. */
async function listConnections(userId: string) {
  const [rows] = await db.execute<ListedRow[]>(`SELECT c.id, k.name, c.kind, c.levels, c.redirect_uri, c.created_at, c.expires_at, c.last_used_at
    FROM ai_connections c JOIN ai_clients k ON k.id = c.client_id WHERE c.user_id = ? AND c.revoked_at IS NULL AND c.expires_at > UTC_TIMESTAMP()
    ORDER BY c.created_at DESC, c.id`, [userId]);
  return rows.map(row => ({ id: row.id, client_name: row.name, redirect_host: new URL(row.redirect_uri).host, kind: row.kind, levels: parseLevels(row.levels),
    created_at: iso(row.created_at), expires_at: iso(row.expires_at), last_used_at: iso(row.last_used_at) }));
}

/** The most the person's connections may do now, for the choices of Settings › AI access. */
const connectionCeilings = async (userId: string) => ceilings(userId, await resolvePolicies(userId));

/**
 * PUT /api/ai/connections/:id: other levels for the person's own live personal
 * connection. Only the modules named change, each lowered to what the
 * administrator allows now. More than the connection has is saved only once
 * the route confirmed the password and the second factor; unconfirmed it
 * answers `raises` and saves nothing. The tokens stay: each call reads the levels.
 */
async function changeConnectionLevels(userId: string, connectionId: string, input: unknown, confirmed: boolean) {
  const asked = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  for (const [module, level] of Object.entries(asked)) {
    if (!AI_MODULES.includes(module as AiModule) || !LEVELS.includes(level as AiLevel)) throw badRequest('AI_LEVEL_INVALID', 'The request names a module or a level UniHub does not know.');
  }
  const allowed = await connectionCeilings(userId);
  return withTransaction(async cx => {
    const [[row]] = await cx.execute<ConnectionRow[]>(`SELECT kind, levels FROM ai_connections
      WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE`, [connectionId, userId]);
    if (!row) throw notFound('AI_CONNECTION_NOT_FOUND', 'No such AI connection.');
    if (row.kind !== 'personal') throw badRequest('AI_WRONG_CONNECTION', 'An administration connection has no module levels to change.');
    const next = parseLevels(row.levels);
    let raises = false;
    for (const module of AI_MODULES) {
      if (!(module in asked)) continue;
      const level = lower(asked[module] as AiLevel, allowed[module]);
      raises ||= rank(level) > rank(next[module] ?? 'off');
      if (level === 'off') delete next[module]; else next[module] = level;
    }
    if (raises && !confirmed) return { raises: true as const };
    if (levelsText(next) !== row.levels) {
      await cx.execute('UPDATE ai_connections SET levels = ? WHERE id = ?', [levelsText(next), connectionId]);
      await recordAudit({ action: 'ai.connection_changed', actorId: userId, targetUserId: userId,
        details: { connection: connectionId, from: row.levels || null, to: levelsText(next) || null } }, cx);
    }
    return { levels: next };
  });
}

/**
 * In the transaction that saves one of the installation's two connection
 * rules: a shorter longest connection ends each live connection no later
 * than that long after it was made, and fewer connections per person revoke
 * each person's excess, the least recently used first.
 */
async function applyConnectionRule(cx: SqlExecutor, key: 'ai.connection_max_days' | 'ai.connections_per_person', value: number, actorId: string) {
  if (key === 'ai.connection_max_days') {
    const [over] = await cx.execute<RowDataPacket[]>(`SELECT id, user_id FROM ai_connections
      WHERE revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() AND created_at + INTERVAL ? DAY <= UTC_TIMESTAMP()`, [value]);
    for (const row of over) await revokeConnections(cx, { userId: String(row.user_id), id: String(row.id) }, 'lifetime_lowered', actorId);
    await cx.execute('UPDATE ai_connections SET expires_at = created_at + INTERVAL ? DAY WHERE revoked_at IS NULL AND expires_at > created_at + INTERVAL ? DAY', [value, value]);
    return;
  }
  const [excess] = await cx.execute<RowDataPacket[]>(`SELECT id, user_id FROM (
      SELECT id, user_id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY COALESCE(last_used_at, created_at) DESC, id) AS place
      FROM ai_connections WHERE revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()) ranked WHERE place > ?`, [value]);
  for (const row of excess) await revokeConnections(cx, { userId: String(row.user_id), id: String(row.id) }, 'limit_lowered', actorId);
}

/** DELETE /api/ai/connections/:id (the person) and the administrator's: 404 when the person has no such live connection. */
async function revokeConnection(userId: string, connectionId: string, actorId: string) {
  const revoked = await revokeConnections(db, { userId, id: connectionId }, actorId === userId ? 'person' : 'administrator', actorId);
  if (!revoked) throw notFound('AI_CONNECTION_NOT_FOUND', 'No such AI connection.');
  return { revoked: true };
}

export {
  AI_MODULES, aiCaller, aiInvitationPrefix, aiNotice, aiOrigin, aiOutgoing, applyConnectionRule, changeConnectionLevels, connectionCeilings, draftsOnly, noteUse, approveAuthorizeRequest,
  authorizationServerMetadata, bearerChallenge, exchangeToken, listConnections,
  protectedResourceMetadata, readAuthorizeRequest, registerClient, revokeConnection, revokeConnections, revokeToken, toolRefusal,
};
export type { AiCaller, AiModule, AuthorizeParams, Refusal };
