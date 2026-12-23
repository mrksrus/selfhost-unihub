import type { GoogleRegistration } from '../contracts/google';
import type { BaseRegistration, FailureKind, OAuthFailure } from './oauth-providers';

import net from 'node:net';
import { providerEngine } from './oauth-providers';
import { s } from '../i18n';

// Google as the sign-in provider of Gmail and Google Workspace mailboxes
// (oauth-providers.ts): its addresses, scopes, error reading and wording.
// One access token serves mail (IMAP and SMTP) and calendars (Google's
// CalDAV, and Google's Calendar API to create a calendar and set its colour);
// the token never goes to any other host.

type StoredRegistration = BaseRegistration;

// Every address of Google in one place. UNIHUB_GOOGLE_ENDPOINTS (JSON)
// points them at a made-up Google for the end-to-end tests only.
const ENDPOINTS = { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
  caldav: 'https://apidata.googleusercontent.com', calendarApi: 'https://www.googleapis.com/calendar/v3', imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 587, ...testEndpoints() };
const MAIL_SCOPE = 'https://mail.google.com/', CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

function testEndpoints(): Partial<{ authorize: string; token: string; caldav: string; calendarApi: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }> {
  try { return JSON.parse(process.env.UNIHUB_GOOGLE_ENDPOINTS || '{}'); } catch { return {}; }
}
const self = () => module.exports as typeof import('./google-oauth');

/** Every request to Google's sign-in; tests replace it on the module object. */
async function googleFetch(url: string, init: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(30000);
  return fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

const failure = (kind: FailureKind, code: string | null = null) => engine.failure(kind, code);

// Only Google's error name is kept; its description may name the person.
function classify(status: number, body: Record<string, unknown>): OAuthFailure {
  const error = typeof body.error === 'string' ? body.error.slice(0, 64) : '';
  if (status >= 500 || status === 429 || !error) return failure('unreachable', error || null);
  if (['invalid_client', 'deleted_client', 'unauthorized_client'].includes(error)) return failure('wrong_secret', error);
  if (error === 'invalid_grant') return failure('grant', error);
  // An organisation's administrator restricted the app: signing in again fails at Google until it is allowed.
  if (error === 'admin_policy_enforced') return failure('consent', error);
  if (error === 'access_denied') return failure('cancelled', error);
  return failure('refused', error);
}

// Google treats the dots of a Gmail address as absent, and googlemail.com as gmail.com.
function gmailAddress(address: string) {
  const [local, domain] = address.toLowerCase().split('@');
  return ['gmail.com', 'googlemail.com'].includes(domain) ? `${local.replace(/\./g, '')}@gmail.com` : address.toLowerCase();
}

const engine = providerEngine<StoredRegistration, 'mail'>({
  id: 'google', label: 'Google', product: 'Google sign-in', logTag: 'GOOGLE',
  registrationKey: 'google_registration', cookiePrefix: 'google-sign-in', notSetUpCode: 'GOOGLE_NOT_SET_UP',
  mail: ENDPOINTS,
  // One token for every granted scope; Google renews it without a scope and keeps the refresh token.
  scopes: { mail: '' },
  tokenUrl: () => ENDPOINTS.token,
  authorizeUrl: () => ENDPOINTS.authorize,
  // Offline access gives a refresh token, the consent prompt one at every sign-in.
  authorizeParams: { scope: `openid email ${MAIL_SCOPE} ${CALENDAR_SCOPE}`, access_type: 'offline', prompt: 'consent' },
  codeParams: {},
  loginHint: true,
  signedInNames: claims => claims.email_verified === true || claims.email_verified === 'true' ? [claims.email] : [],
  unnamed: s('Google has not verified this address yet. Verify it in your Google account, then sign in again.'),
  granted(scope) {
    const scopes = scope.split(/\s+/);
    if (!scopes.includes(MAIL_SCOPE)) {
      throw Object.assign(new Error(s('Google did not give UniHub access to mail. Sign in again and leave the mail permission ticked.')), { kind: 'refused', code: 'mail_scope' });
    }
    return { calendar: scopes.includes(CALENDAR_SCOPE) };
  },
  sameAddress: (stored, signedIn) => gmailAddress(stored) === gmailAddress(signedIn),
  hosts: { imap: [ENDPOINTS.imapHost, 'imap.googlemail.com'], smtp: [ENDPOINTS.smtpHost, 'smtp.googlemail.com'] },
  signedInLogin: true,
  refusalAtSignIn: true,
  classify,
  messages: {
    grant: s('Google ended the sign-in of this mailbox. Sign in again.'),
    wrong_secret: s('Google refused the client ID or secret of the registration. An administrator has to enter them again in Server settings.'),
    secret_expired: s('Google refused the client secret of the registration.'),
    unknown_application: s('Google does not know this client ID.'),
    consent: s("Your organisation's Google administrator has to allow UniHub first."),
    cancelled: s('Sign-in was cancelled.'),
    unreachable: s('Google could not be reached. Try again later.'),
    not_set_up: s('Google sign-in is not set up on this server.'),
    refused: s('Google refused the sign-in.'),
  },
  refusedNotice: s('Google refused the client ID or secret. Mailboxes wait until they are entered again.'),
  notice: { title: s('Google sign-in'), url: '/admin/google' },
  fetch: (url, init) => self().googleFetch(url, init),
});
const { loadRegistration, saveRegistration, connectedAccounts, redirectUri, accessToken } = engine;

function publicRegistration(registration: StoredRegistration): GoogleRegistration {
  const { secret, changed_by: _by, ...rest } = registration;
  return { ...rest, has_secret: !!secret };
}

/** Google accepts HTTPS under a domain name (no IP address, a name with a dot), and http on localhost. */
function usableOrigin(value: unknown): value is string {
  try {
    const url = new URL(String(value)), host = url.hostname.replace(/^\[|\]$/g, '');
    return url.origin === value && (url.protocol === 'https:' ? !net.isIP(host) && host.includes('.') : url.protocol === 'http:' && host === 'localhost');
  } catch { return false; }
}

/** Whether an address is at Google's CalDAV, the only place a Google token goes besides mail and the Calendar API. */
function atGoogleCalDav(url: unknown) {
  try { return new URL(String(url)).origin === ENDPOINTS.caldav; } catch { return false; }
}

/** Whether an address is under Google's Calendar API. */
function atGoogleCalendarApi(url: unknown) {
  try {
    const target = new URL(String(url)), api = new URL(ENDPOINTS.calendarApi);
    return target.origin === api.origin && target.pathname.startsWith(`${api.pathname}/`) && !target.username && !target.password;
  } catch { return false; }
}

export {
  ENDPOINTS, googleFetch, loadRegistration, saveRegistration, connectedAccounts, publicRegistration, redirectUri, usableOrigin,
  classify, accessToken, atGoogleCalDav, atGoogleCalendarApi, engine,
};
export type { StoredRegistration };
