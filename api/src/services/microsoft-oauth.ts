import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import type { MicrosoftAudience, MicrosoftRegistration, MicrosoftTestResult } from '../contracts/microsoft';

import crypto from 'node:crypto';
import { db } from '../state';
import { decrypt, encrypt } from '../security/encryption';
import { log } from '../log';

// Sign-in at Microsoft (Entra ID) for Microsoft 365 mailboxes: the app
// registration an administrator stores in system_settings, the token
// requests, and the access tokens kept in memory. A mail account with
// provider 'microsoft' stores its refresh token where other accounts store
// their password (encrypted_password); access tokens are never stored.

type MicrosoftService = 'mail' | 'graph';
interface StoredRegistration {
  client_id: string; tenant_id: string; audience: MicrosoftAudience; redirect_origin: string;
  secret: string | null; secret_expires_on: string | null; changed_at: string; changed_by: string | null; refused_since: string | null;
}
interface TokenAccount { id: string; user_id: string; encrypted_password: string | null }
interface TokenAnswer { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number }
type FailureKind = 'grant' | 'wrong_secret' | 'secret_expired' | 'unknown_application' | 'consent' | 'cancelled' | 'unreachable' | 'not_set_up' | 'refused';
type MicrosoftFailure = Error & { kind: FailureKind; code: string | null; authenticationFailed?: boolean };

const REGISTRATION_KEY = 'microsoft_registration';
// Every address of Microsoft in one place. UNIHUB_MICROSOFT_ENDPOINTS (JSON)
// points them at a made-up Microsoft for the end-to-end tests only.
const ENDPOINTS = { login: 'https://login.microsoftonline.com', graph: 'https://graph.microsoft.com',
  imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp.office365.com', smtpPort: 587, ...testEndpoints() };
const SCOPES: Record<MicrosoftService, string> = {
  mail: 'offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send',
  graph: 'offline_access https://graph.microsoft.com/Calendars.ReadWrite https://graph.microsoft.com/Calendars.ReadWrite.Shared',
};
// One consent for both services; the code is redeemed for mail, Graph comes from the refresh token.
const SIGN_IN_SCOPES = `openid profile ${SCOPES.mail} ${SCOPES.graph.replace('offline_access ', '')}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const EARLY_MS = 2 * 60 * 1000;

function testEndpoints(): Partial<{ login: string; graph: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }> {
  try { return JSON.parse(process.env.UNIHUB_MICROSOFT_ENDPOINTS || '{}'); } catch { return {}; }
}
const self = () => module.exports as typeof import('./microsoft-oauth');

/** Every request to Microsoft; tests replace it on the module object. */
async function microsoftFetch(url: string, init: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(30000);
  return fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

function failure(kind: FailureKind, code: string | null = null): MicrosoftFailure {
  const messages: Record<FailureKind, string> = {
    grant: 'Microsoft ended the sign-in of this mailbox. Sign in again.',
    wrong_secret: 'Microsoft refused the client secret of the app registration. An administrator has to enter a new one in Server settings.',
    secret_expired: 'The client secret of the app registration has expired.',
    unknown_application: 'Microsoft does not know this application or directory.',
    consent: "Your organisation's Microsoft administrator has to approve UniHub first.",
    cancelled: 'Sign-in was cancelled.',
    unreachable: 'Microsoft could not be reached. Try again later.',
    not_set_up: 'Microsoft sign-in is not set up on this server.',
    refused: 'Microsoft refused the sign-in.',
  };
  return Object.assign(new Error(messages[kind]), { kind, code, ...(kind === 'grant' ? { authenticationFailed: true } : {}) });
}

// Microsoft's error descriptions name people and addresses: only the error and its AADSTS number are kept.
function classify(status: number, body: Record<string, unknown>): MicrosoftFailure {
  const error = typeof body.error === 'string' ? body.error : '';
  const numbers = [...(Array.isArray(body.error_codes) ? body.error_codes.map(Number) : []),
    ...[...String(body.error_description || '').matchAll(/AADSTS(\d+)/g)].map(match => Number(match[1]))];
  const code = numbers.length ? `AADSTS${numbers[0]}` : error || null;
  if (status >= 500 || status === 429 || !error) return failure('unreachable', code);
  if (numbers.includes(7000222)) return failure('secret_expired', code);
  if (numbers.includes(7000215) || error === 'invalid_client') return failure('wrong_secret', code);
  if (numbers.includes(65001) || numbers.includes(90094) || error === 'consent_required') return failure('consent', code);
  if (numbers.includes(65004) || error === 'access_denied') return failure('cancelled', code);
  if (error === 'invalid_grant' || error === 'interaction_required') return failure('grant', code);
  if (error === 'unauthorized_client' || numbers.includes(700016) || numbers.includes(90002)) return failure('unknown_application', code);
  return failure('refused', code);
}

// ── The registration ──────────────────────────────────────────────

async function loadRegistration(executor: SqlExecutor = db): Promise<StoredRegistration | null> {
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [REGISTRATION_KEY]);
  return rows.length ? JSON.parse(String(rows[0].setting_value)) as StoredRegistration : null;
}
async function saveRegistration(registration: StoredRegistration | null, executor: SqlExecutor = db) {
  if (!registration) { await executor.execute('DELETE FROM system_settings WHERE setting_key = ?', [REGISTRATION_KEY]); return; }
  await executor.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
    [REGISTRATION_KEY, JSON.stringify(registration)]);
}
// A background change (the refusal mark) applies only to the registration as it was read.
async function updateRegistration(read: StoredRegistration, change: Partial<StoredRegistration>) {
  await db.execute('UPDATE system_settings SET setting_value = ? WHERE setting_key = ? AND setting_value = ?',
    [JSON.stringify({ ...read, ...change }), REGISTRATION_KEY, JSON.stringify(read)]);
}
function publicRegistration(registration: StoredRegistration): MicrosoftRegistration {
  const { secret, changed_by: _by, ...rest } = registration;
  return { ...rest, has_secret: !!secret };
}
/** Mail accounts that sign in through the registration. */
async function connectedAccounts() {
  const [[row]] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) AS total FROM mail_accounts WHERE provider = 'microsoft' AND disconnected_at IS NULL");
  return Number(row.total);
}
const redirectUri = (registration: Pick<StoredRegistration, 'redirect_origin'>) => `${registration.redirect_origin}/api/oauth/microsoft/callback`;
const tenantSegment = (registration: StoredRegistration) =>
  registration.audience === 'organisation' ? encodeURIComponent(registration.tenant_id) : registration.audience === 'organisations' ? 'organizations' : 'common';

/** Microsoft accepts only HTTPS redirect addresses, and http on localhost. */
function usableOrigin(value: unknown): value is string {
  try {
    const url = new URL(String(value));
    return url.origin === value && (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'));
  } catch { return false; }
}

// ── Requests to Microsoft ─────────────────────────────────────────

async function tokenRequest(registration: StoredRegistration, params: Record<string, string>, tenant = tenantSegment(registration)): Promise<TokenAnswer> {
  if (!registration.secret) throw failure('not_set_up');
  let response: Response;
  try {
    response = await self().microsoftFetch(`${ENDPOINTS.login}/${tenant}/oauth2/v2.0/token`, { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: registration.client_id, client_secret: decrypt(registration.secret)!, ...params }).toString() });
  } catch { throw failure('unreachable'); }
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (response.ok && typeof body.access_token === 'string') return body as unknown as TokenAnswer;
  throw classify(response.status, body);
}

/** The address a person is sent to; the answer comes back to the registration's callback. */
function authorizeUrl(registration: StoredRegistration, state: string, verifier: string) {
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return `${ENDPOINTS.login}/${tenantSegment(registration)}/oauth2/v2.0/authorize?${new URLSearchParams({ client_id: registration.client_id,
    response_type: 'code', redirect_uri: redirectUri(registration), response_mode: 'query', scope: SIGN_IN_SCOPES, state,
    code_challenge: challenge, code_challenge_method: 'S256' })}`;
}

/** Redeems the code of the callback: the tokens and the signed-in name from the ID token Microsoft sent itself. */
async function redeemCode(registration: StoredRegistration, code: string, verifier: string) {
  const answer = await tokenRequest(registration, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(registration),
    code_verifier: verifier, scope: `openid profile ${SCOPES.mail}` });
  await registrationAccepted(registration);
  let claims: Record<string, unknown> = {};
  try { claims = JSON.parse(Buffer.from(String(answer.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { /* no name */ }
  const name = [claims.preferred_username, claims.email, claims.upn].find(value => typeof value === 'string' && /^[^\s@<>]+@[^\s@<>]+$/.test(value) && value.length <= 255);
  if (!answer.refresh_token || !name) throw failure('refused');
  return { name: String(name), displayName: typeof claims.name === 'string' ? claims.name.slice(0, 255) : null,
    refreshToken: answer.refresh_token, accessToken: answer.access_token };
}

/** The administrator's Test: an app token for the stored client ID, secret and tenant, no person involved. */
async function testRegistration(): Promise<MicrosoftTestResult> {
  const registration = await loadRegistration();
  if (!registration?.secret) return 'not_set_up';
  try {
    await tokenRequest(registration, { grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' }, encodeURIComponent(registration.tenant_id));
  } catch (error) {
    const kind = (error as MicrosoftFailure).kind;
    if (kind === 'wrong_secret' || kind === 'secret_expired') await registrationRefused(registration);
    return kind === 'wrong_secret' || kind === 'secret_expired' || kind === 'unreachable' ? kind : 'unknown_application';
  }
  await registrationAccepted(registration);
  return 'ok';
}

let refusalNoticeAt = 0;
// Tokens stay valid for the same client ID, so no account is touched: everything resumes once the secret is replaced.
async function registrationRefused(registration: StoredRegistration) {
  if (!registration.refused_since) await updateRegistration(registration, { refused_since: new Date().toISOString() });
  if (Date.now() - refusalNoticeAt < DAY_MS) return;
  refusalNoticeAt = Date.now();
  await (require('./notifications') as typeof import('./notifications')).enqueueRegistrationNotice(`refused:${new Date().toISOString().slice(0, 10)}`,
    'Microsoft refused the client secret. Mailboxes wait until a new secret is entered.').catch(error => log.warn('MICROSOFT', 'Could not send the registration notice', undefined, error));
}
async function registrationAccepted(registration: StoredRegistration) {
  if (registration.refused_since) await updateRegistration(registration, { refused_since: null });
}

/** The hourly check of the secret's expiry: administrators are told 30 and 7 days before and on the day. */
async function checkSecretExpiry(executor: SqlExecutor = db) {
  const expires = (await loadRegistration(executor))?.secret_expires_on;
  if (!expires) return;
  const days = Math.round((Date.parse(`${expires}T00:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / DAY_MS);
  if (![30, 7, 0].includes(days)) return;
  await (require('./notifications') as typeof import('./notifications')).enqueueRegistrationNotice(`expiry:${expires}:${days}`,
    days ? `The Microsoft 365 client secret expires in ${days} days.` : 'The Microsoft 365 client secret expires today.');
}

// ── Access tokens ─────────────────────────────────────────────────

const tokens = new Map<string, { secret: string; token: string; until: number }>();
const refreshing = new Map<string, { secret: string; promise: Promise<string> }>();
const rotatedAt = new Map<string, number>();

/**
 * A current access token of the account for the service, from memory or
 * refreshed: one refresh at a time per account and service. A grant
 * Microsoft ended pauses the account and throws with authenticationFailed;
 * any other failure throws and leaves the account as it is.
 */
async function accessToken(account: TokenAccount, service: MicrosoftService): Promise<string> {
  const secret = account.encrypted_password;
  if (!secret) throw failure('grant');
  const key = `${account.id}:${service}`;
  const cached = tokens.get(key);
  if (cached && cached.secret === secret && cached.until > Date.now()) return cached.token;
  const running = refreshing.get(key);
  if (running?.secret === secret) return running.promise;
  const promise = refreshAccessToken(account, service, key).finally(() => { if (refreshing.get(key)?.promise === promise) refreshing.delete(key); });
  refreshing.set(key, { secret, promise });
  return promise;
}

async function refreshAccessToken(account: TokenAccount, service: MicrosoftService, key: string) {
  const registration = await loadRegistration();
  if (!registration?.secret) throw failure('not_set_up');
  let answer: TokenAnswer;
  try {
    answer = await tokenRequest(registration, { grant_type: 'refresh_token', refresh_token: decrypt(account.encrypted_password!)!, scope: SCOPES[service] });
  } catch (error) {
    const kind = (error as MicrosoftFailure).kind;
    if (kind === 'wrong_secret' || kind === 'secret_expired') await registrationRefused(registration);
    // A consent withdrawn for mail ends the grant as well: the person signs in again. One missing
    // only for calendars (a permission the organisation did not approve) leaves the mailbox working.
    if (kind !== 'grant' && !(kind === 'consent' && service === 'mail')) throw error;
    await pauseForSignIn(account);
    throw failure('grant', (error as MicrosoftFailure).code);
  }
  await registrationAccepted(registration);
  let secret = account.encrypted_password!;
  // A refresh token lives 90 days from its issue and the old one stays valid; keeping the newest once a day is enough.
  if (answer.refresh_token && Date.now() - (rotatedAt.get(account.id) ?? 0) > DAY_MS) {
    rotatedAt.set(account.id, Date.now());
    const next = encrypt(answer.refresh_token);
    const [result] = await db.execute<ResultSetHeader>('UPDATE mail_accounts SET encrypted_password = ? WHERE id = ? AND encrypted_password = ?', [next, account.id, secret]);
    if (result.affectedRows) secret = next;
  }
  tokens.set(key, { secret, token: answer.access_token, until: Date.now() + Math.max(0, Number(answer.expires_in || 3600) * 1000 - EARLY_MS) });
  return answer.access_token;
}

// "Sign in again": the paused state a restore leaves (inactive, not disconnected, no secret),
// only while the token that failed is still the stored one, so a sign-in in between wins.
async function pauseForSignIn(account: TokenAccount) {
  const [result] = await db.execute<ResultSetHeader>(`UPDATE mail_accounts SET is_active = FALSE, encrypted_password = NULL
    WHERE id = ? AND user_id = ? AND provider = 'microsoft' AND encrypted_password = ?`, [account.id, account.user_id, account.encrypted_password]);
  if (!result.affectedRows) return;
  for (const service of Object.keys(SCOPES)) tokens.delete(`${account.id}:${service}`);
  log.warn('MICROSOFT', 'Microsoft ended the sign-in of a mail account; it waits to be signed in again', { account: account.id });
  await (require('./calendar-sync') as typeof import('./calendar-sync')).stopLinkedCalendarWork(account.user_id, account.id)
    .catch((error: Error) => log.warn('MICROSOFT', 'Could not stop linked calendar work', undefined, error));
  (require('./realtime') as typeof import('./realtime')).publishMailChanged(account.user_id, account.id, 'local');
  await (require('./notifications') as typeof import('./notifications')).enqueueMailSignIn(account.user_id, account.id)
    .catch((error: Error) => log.warn('MICROSOFT', 'Could not send the sign-in notice', undefined, error));
}

export {
  ENDPOINTS, microsoftFetch, loadRegistration, saveRegistration, connectedAccounts, publicRegistration, redirectUri, usableOrigin,
  classify, authorizeUrl, redeemCode, testRegistration, checkSecretExpiry, accessToken,
};
export type { StoredRegistration, MicrosoftFailure, MicrosoftService };
