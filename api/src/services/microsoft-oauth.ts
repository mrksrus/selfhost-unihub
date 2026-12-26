import type { SqlExecutor } from '../types';
import type { MicrosoftAudience, MicrosoftRegistration, MicrosoftTestResult } from '../contracts/microsoft';
import type { FailureKind, OAuthFailure } from './oauth-providers';

import { db } from '../state';
import { msg, s } from '../i18n';
import { providerEngine } from './oauth-providers';

// Microsoft (Entra ID) as the sign-in provider of Microsoft 365 mailboxes
// (oauth-providers.ts): its addresses, scopes, tenant, error reading and
// wording, and what only Microsoft has: the Test and the secret's expiry.

type MicrosoftService = 'mail' | 'graph';
interface StoredRegistration {
  client_id: string; tenant_id: string; audience: MicrosoftAudience; redirect_origin: string;
  secret: string | null; secret_expires_on: string | null; changed_at: string; changed_by: string | null; refused_since: string | null;
}
type MicrosoftFailure = OAuthFailure;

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

function testEndpoints(): Partial<{ login: string; graph: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }> {
  try { return JSON.parse(process.env.UNIHUB_MICROSOFT_ENDPOINTS || '{}'); } catch { return {}; }
}
const self = () => module.exports as typeof import('./microsoft-oauth');

/** Every request to Microsoft; tests replace it on the module object. */
async function microsoftFetch(url: string, init: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(30000);
  return fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

const failure = (kind: FailureKind, code: string | null = null) => engine.failure(kind, code);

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

const tenantSegment = (registration: StoredRegistration) =>
  registration.audience === 'organisation' ? encodeURIComponent(registration.tenant_id) : registration.audience === 'organisations' ? 'organizations' : 'common';

const engine = providerEngine<StoredRegistration, MicrosoftService>({
  id: 'microsoft', label: 'Microsoft', product: 'Microsoft 365', logTag: 'MICROSOFT',
  registrationKey: 'microsoft_registration', cookiePrefix: 'ms-sign-in', notSetUpCode: 'MICROSOFT_NOT_SET_UP',
  // Every renewal hands out a new refresh token, which lives 90 days from its issue; the old one stays valid.
  mail: ENDPOINTS, scopes: SCOPES, hosts: { imap: [ENDPOINTS.imapHost], smtp: [ENDPOINTS.smtpHost] },
  tokenUrl: registration => `${ENDPOINTS.login}/${tenantSegment(registration)}/oauth2/v2.0/token`,
  authorizeUrl: registration => `${ENDPOINTS.login}/${tenantSegment(registration)}/oauth2/v2.0/authorize`,
  authorizeParams: { response_mode: 'query', scope: SIGN_IN_SCOPES },
  codeParams: { scope: `openid profile ${SCOPES.mail}` },
  signedInNames: claims => [claims.preferred_username, claims.email, claims.upn],
  classify,
  messages: {
    grant: s('Microsoft ended the sign-in of this mailbox. Sign in again.'),
    wrong_secret: s('Microsoft refused the client secret of the app registration. An administrator has to enter a new one in Server settings.'),
    secret_expired: s('The client secret of the app registration has expired.'),
    unknown_application: s('Microsoft does not know this application or directory.'),
    consent: s("Your organisation's Microsoft administrator has to approve UniHub first."),
    cancelled: s('Sign-in was cancelled.'),
    unreachable: s('Microsoft could not be reached. Try again later.'),
    not_set_up: s('Microsoft sign-in is not set up on this server.'),
    refused: s('Microsoft refused the sign-in.'),
  },
  refusedNotice: s('Microsoft refused the client secret. Mailboxes wait until a new secret is entered.'),
  notice: { title: s('Microsoft 365 sign-in'), url: '/admin/microsoft' },
  fetch: (url, init) => self().microsoftFetch(url, init),
});
const { loadRegistration, saveRegistration, connectedAccounts, redirectUri, authorizeUrl, redeemCode, accessToken } = engine;

function publicRegistration(registration: StoredRegistration): MicrosoftRegistration {
  const { secret, changed_by: _by, ...rest } = registration;
  return { ...rest, has_secret: !!secret };
}

/** Microsoft accepts only HTTPS redirect addresses, and http on localhost. */
function usableOrigin(value: unknown): value is string {
  try {
    const url = new URL(String(value));
    return url.origin === value && (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'));
  } catch { return false; }
}

/** The administrator's Test: an app token for the stored client ID, secret and tenant, no person involved. */
async function testRegistration(): Promise<MicrosoftTestResult> {
  const registration = await loadRegistration();
  if (!registration?.secret) return 'not_set_up';
  try {
    await engine.tokenRequest(registration, { grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' },
      `${ENDPOINTS.login}/${encodeURIComponent(registration.tenant_id)}/oauth2/v2.0/token`);
  } catch (error) {
    const kind = (error as MicrosoftFailure).kind;
    if (kind === 'wrong_secret' || kind === 'secret_expired') await engine.registrationRefused(registration);
    return kind === 'wrong_secret' || kind === 'secret_expired' || kind === 'unreachable' ? kind : 'unknown_application';
  }
  await engine.registrationAccepted(registration);
  return 'ok';
}

/** The hourly check of the secret's expiry: administrators are told 30 and 7 days before and on the day. */
async function checkSecretExpiry(executor: SqlExecutor = db) {
  const expires = (await loadRegistration(executor))?.secret_expires_on;
  if (!expires) return;
  const days = Math.round((Date.parse(`${expires}T00:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / DAY_MS);
  if (![30, 7, 0].includes(days)) return;
  await (require('./notifications') as typeof import('./notifications')).enqueueRegistrationNotice(`expiry:${expires}:${days}`,
    days ? msg`The Microsoft 365 client secret expires in ${days} days.` : s('The Microsoft 365 client secret expires today.'), engine.provider.notice);
}

export {
  ENDPOINTS, microsoftFetch, loadRegistration, saveRegistration, connectedAccounts, publicRegistration, redirectUri, usableOrigin,
  classify, authorizeUrl, redeemCode, testRegistration, checkSecretExpiry, accessToken, engine,
};
export type { StoredRegistration, MicrosoftFailure, MicrosoftService };
