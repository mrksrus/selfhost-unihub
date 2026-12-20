import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';

import crypto from 'node:crypto';
import { db } from '../state';
import { decrypt, encrypt } from '../security/encryption';
import { log } from '../log';

// A provider a person signs in at to connect a mailbox: its description, and
// the engine every provider shares — the app registration an administrator
// stores in system_settings, the token requests, and the access tokens kept
// in memory. A mail account of the provider stores its refresh token where
// other accounts store their password (encrypted_password); access tokens are
// never stored. Every provider gets an engine of its own, so registrations,
// token memories, pending sign-ins and refusal notices of two providers never meet.

type FailureKind = 'grant' | 'wrong_secret' | 'secret_expired' | 'unknown_application' | 'consent' | 'cancelled' | 'unreachable' | 'not_set_up' | 'refused';
type OAuthFailure = Error & { kind: FailureKind; code: string | null; authenticationFailed?: boolean };
interface BaseRegistration { client_id: string; redirect_origin: string; secret: string | null; changed_at: string; changed_by: string | null; refused_since: string | null }
interface TokenAccount { id: string; user_id: string; encrypted_password: string | null }
interface TokenAnswer { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string }

interface OAuthProvider<R extends BaseRegistration, S extends string> {
  /** The accounts' mail_accounts.provider, and the segment of the sign-in's addresses (/api/oauth/<id>). */
  id: string;
  /** The provider's name in sentences, and what an administrator sets up. */
  label: string; product: string; logTag: string;
  registrationKey: string; cookiePrefix: string; notSetUpCode: string;
  mail: { imapHost: string; imapPort: number; smtpHost: string; smtpPort: number };
  /** The scope of each access token; one refresh token serves them all. An empty scope is not sent on renewal. */
  scopes: Record<S, string>;
  tokenUrl(registration: R): string;
  authorizeUrl(registration: R): string;
  /** What the authorisation and the code request add to the standard fields. */
  authorizeParams: Record<string, string>;
  codeParams: Record<string, string>;
  /** Signing an existing account in again names its address to the provider (login_hint). */
  loginHint?: boolean;
  /** The ID token's claims that may hold the signed-in address, in order. */
  signedInNames(claims: Record<string, unknown>): unknown[];
  /** The refusal of a sign-in whose ID token names no address, when the person can act on it; by default messages.refused. */
  unnamed?: string;
  /** An error answer of the provider as a failure; only what names nobody is kept. */
  classify(status: number, body: Record<string, unknown>): OAuthFailure;
  /** What was granted, from the token answer's scope: throws when mail was not; `calendar` false when calendars were not. */
  granted?(scope: string): { calendar: boolean };
  /** Whether the signed-in address is that of the account signed in again; by default ignoring case. */
  sameAddress?(stored: string, signedIn: string): boolean;
  /**
   * The only IMAP and SMTP hosts an account signed in again or converted may have, so the token goes to no
   * other host (a restored row, a password account). Without them: the provider's accounts, and password
   * accounts at mail.imapHost.
   */
  hosts?: { imap: string[]; smtp: string[] };
  /** Signing in again makes the signed-in address the account's login name. */
  signedInLogin?: boolean;
  /** Without a Test for administrators, a refused secret is first seen at a person's sign-in, and marked there. */
  refusalAtSignIn?: boolean;
  messages: Record<FailureKind, string>;
  /** The notice to administrators: its text, title and the settings page it opens. */
  refusedNotice: string;
  notice: { title: string; url: string };
  fetch(url: string, init: RequestInit): Promise<Response>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const EARLY_MS = 2 * 60 * 1000;

function providerEngine<R extends BaseRegistration, S extends string>(provider: OAuthProvider<R, S>) {
  const REGISTRATION_KEY = provider.registrationKey;

  function failure(kind: FailureKind, code: string | null = null): OAuthFailure {
    return Object.assign(new Error(provider.messages[kind]), { kind, code, ...(kind === 'grant' ? { authenticationFailed: true } : {}) });
  }

  // ── The registration ──────────────────────────────────────────────

  async function loadRegistration(executor: SqlExecutor = db): Promise<R | null> {
    const [rows] = await executor.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [REGISTRATION_KEY]);
    return rows.length ? JSON.parse(String(rows[0].setting_value)) as R : null;
  }
  async function saveRegistration(registration: R | null, executor: SqlExecutor = db) {
    if (!registration) { await executor.execute('DELETE FROM system_settings WHERE setting_key = ?', [REGISTRATION_KEY]); return; }
    await executor.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      [REGISTRATION_KEY, JSON.stringify(registration)]);
  }
  // A background change (the refusal mark) applies only to the registration as it was read.
  async function updateRegistration(read: R, change: Partial<R>) {
    await db.execute('UPDATE system_settings SET setting_value = ? WHERE setting_key = ? AND setting_value = ?',
      [JSON.stringify({ ...read, ...change }), REGISTRATION_KEY, JSON.stringify(read)]);
  }
  /** Mail accounts that sign in through the registration. */
  async function connectedAccounts() {
    const [[row]] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM mail_accounts WHERE provider = ? AND disconnected_at IS NULL', [provider.id]);
    return Number(row.total);
  }
  const redirectUri = (registration: Pick<R, 'redirect_origin'>) => `${registration.redirect_origin}/api/oauth/${provider.id}/callback`;

  // ── Requests to the provider ──────────────────────────────────────

  async function tokenRequest(registration: R, params: Record<string, string>, url = provider.tokenUrl(registration)): Promise<TokenAnswer> {
    if (!registration.secret) throw failure('not_set_up');
    let response: Response;
    try {
      response = await provider.fetch(url, { method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: registration.client_id, client_secret: decrypt(registration.secret)!, ...params }).toString() });
    } catch { throw failure('unreachable'); }
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.ok && typeof body.access_token === 'string') return body as unknown as TokenAnswer;
    throw provider.classify(response.status, body);
  }

  /** The address a person is sent to; the answer comes back to the registration's callback. */
  function authorizeUrl(registration: R, state: string, verifier: string, hint?: string | null) {
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    return `${provider.authorizeUrl(registration)}?${new URLSearchParams({ client_id: registration.client_id,
      response_type: 'code', redirect_uri: redirectUri(registration), ...provider.authorizeParams, state,
      code_challenge: challenge, code_challenge_method: 'S256', ...(provider.loginHint && hint ? { login_hint: hint } : {}) })}`;
  }

  /** Redeems the code of the callback: the tokens and the signed-in name from the ID token the provider sent itself. */
  async function redeemCode(registration: R, code: string, verifier: string) {
    const answer = await tokenRequest(registration, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(registration),
      code_verifier: verifier, ...provider.codeParams }).catch(async (error: OAuthFailure) => {
      if (provider.refusalAtSignIn && error.kind === 'wrong_secret') await registrationRefused(registration);
      throw error;
    });
    await registrationAccepted(registration);
    const granted = provider.granted?.(String(answer.scope ?? ''));
    let claims: Record<string, unknown> = {};
    try { claims = JSON.parse(Buffer.from(String(answer.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { /* no name */ }
    const name = provider.signedInNames(claims).find(value => typeof value === 'string' && /^[^\s@<>]+@[^\s@<>]+$/.test(value) && value.length <= 255);
    if (!name && provider.unnamed) throw Object.assign(failure('refused'), { message: provider.unnamed });
    if (!answer.refresh_token || !name) throw failure('refused');
    return { name: String(name), displayName: typeof claims.name === 'string' ? claims.name.slice(0, 255) : null,
      refreshToken: answer.refresh_token, accessToken: answer.access_token, calendar: granted?.calendar };
  }

  let refusalNoticeAt = 0;
  // Tokens stay valid for the same client ID, so no account is touched: everything resumes once the secret is replaced.
  async function registrationRefused(registration: R) {
    if (!registration.refused_since) await updateRegistration(registration, { refused_since: new Date().toISOString() } as Partial<R>);
    if (Date.now() - refusalNoticeAt < DAY_MS) return;
    refusalNoticeAt = Date.now();
    await (require('./notifications') as typeof import('./notifications')).enqueueRegistrationNotice(`refused:${provider.id}:${new Date().toISOString().slice(0, 10)}`,
      provider.refusedNotice, provider.notice).catch(error => log.warn(provider.logTag, 'Could not send the registration notice', undefined, error));
  }
  async function registrationAccepted(registration: R) {
    if (registration.refused_since) await updateRegistration(registration, { refused_since: null } as Partial<R>);
  }

  // ── Access tokens ─────────────────────────────────────────────────

  const tokens = new Map<string, { secret: string; token: string; until: number }>();
  const refreshing = new Map<string, { secret: string; promise: Promise<string> }>();
  const rotatedAt = new Map<string, number>();

  /**
   * A current access token of the account for the service, from memory or
   * refreshed: one refresh at a time per account and service. A grant the
   * provider ended pauses the account and throws with authenticationFailed;
   * any other failure throws and leaves the account as it is.
   */
  async function accessToken(account: TokenAccount, service: S): Promise<string> {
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

  async function refreshAccessToken(account: TokenAccount, service: S, key: string) {
    const registration = await loadRegistration();
    if (!registration?.secret) throw failure('not_set_up');
    let answer: TokenAnswer;
    try {
      answer = await tokenRequest(registration, { grant_type: 'refresh_token', refresh_token: decrypt(account.encrypted_password!)!,
        ...(provider.scopes[service] ? { scope: provider.scopes[service] } : {}) });
    } catch (error) {
      const kind = (error as OAuthFailure).kind;
      if (kind === 'wrong_secret' || kind === 'secret_expired') await registrationRefused(registration);
      // A consent withdrawn for the token the mailbox signs in with ('mail') ends the grant as well: the person
      // signs in again. One missing only for another token (Microsoft's calendars) leaves the mailbox working.
      if (kind !== 'grant' && !(kind === 'consent' && service === 'mail')) throw error;
      await pauseForSignIn(account);
      throw failure('grant', (error as OAuthFailure).code);
    }
    await registrationAccepted(registration);
    log.debug('OAUTH', 'Token refreshed', { account_id: account.id, service });
    let secret = account.encrypted_password!;
    // A provider that hands out a new refresh token on renewal (Microsoft, whose old one stays valid): the newest is kept once a day.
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
      WHERE id = ? AND user_id = ? AND provider = ? AND encrypted_password = ?`, [account.id, account.user_id, provider.id, account.encrypted_password]);
    if (!result.affectedRows) return;
    for (const service of Object.keys(provider.scopes)) tokens.delete(`${account.id}:${service}`);
    log.warn(provider.logTag, `${provider.label} ended the sign-in of a mail account; it waits to be signed in again`, { account_id: account.id });
    await (require('./calendar-sync') as typeof import('./calendar-sync')).stopLinkedCalendarWork(account.user_id, account.id)
      .catch((error: Error) => log.warn(provider.logTag, 'Could not stop linked calendar work', undefined, error));
    (require('./realtime') as typeof import('./realtime')).publishMailChanged(account.user_id, account.id, 'local');
    await (require('./notifications') as typeof import('./notifications')).enqueueMailSignIn(account.user_id, account.id, provider.label)
      .catch((error: Error) => log.warn(provider.logTag, 'Could not send the sign-in notice', undefined, error));
  }

  return {
    provider, failure, loadRegistration, saveRegistration, connectedAccounts, redirectUri, tokenRequest, authorizeUrl, redeemCode,
    registrationRefused, registrationAccepted, accessToken,
  };
}

type ProviderEngine<R extends BaseRegistration = BaseRegistration, S extends string = string> = ReturnType<typeof providerEngine<R, S>>;

// The providers whose mail accounts sign in; their login comes only from a sign-in, never from a request body.
const SIGN_IN_PROVIDERS: Record<string, string> = { microsoft: 'Microsoft', google: 'Google' };
/** The module of a signed-in mail account's provider, by its exact mail_accounts.provider; null for a password account. */
function signInModule(provider: unknown): { accessToken(account: TokenAccount, service: 'mail'): Promise<string>; engine: { provider: Pick<OAuthProvider<BaseRegistration, string>, 'label' | 'hosts'> } } | null {
  if (provider === 'microsoft') return require('./microsoft-oauth');
  return provider === 'google' ? require('./google-oauth') : null;
}

export { providerEngine, SIGN_IN_PROVIDERS, signInModule };
export type { OAuthProvider, OAuthFailure, FailureKind, BaseRegistration, ProviderEngine };
