import type { ServerResponse } from 'node:http';
import type { RowDataPacket } from 'mysql2/promise';
import type { ApiError, RouteRequest, RouteResponse } from '../types';
import type { SignInFailure, SignInRequest, SignInStatus } from '../contracts/sign-in';
import type { BaseRegistration, OAuthFailure, ProviderEngine } from './oauth-providers';

import crypto from 'node:crypto';
import { db } from '../state';
import { appendSetCookie, getAuthTokenFromRequest, parseCookies } from '../auth';
import { COOKIE_SECURE } from '../config';
import { liveSessionId } from './sessions';
import { assertAllowed } from './settings';
import { log } from '../log';
import { Msg, msg, s, tr, trMaybe, type Lang } from '../i18n';
import { requestLanguage } from '../i18n/language';

// A person's sign-in at a provider that connects a mailbox, or signs one in
// again. Pending sign-ins live in memory for ten minutes (a restart means
// trying again), each provider's apart. The provider's answer is bound to the
// person's session by `state`, and to the browser that went on to the
// provider by a cookie: a browser without the person's session first shows
// which UniHub account the mailbox is connected to.

interface Pending {
  flow: string; userId: string; sessionId: string; verifier: string; state: string | null; key: string | null; cookieHash: string | null;
  body: SignInRequest; accountId: string | null; hint: string | null; viaSession: boolean; expires: number; result: SignInStatus | null;
}

const TEN_MINUTES = 10 * 60 * 1000;
const BODY_FIELDS = ['display_name', 'sync_mode', 'delete_emails_on_server', 'confirm_address', 'sync_window_days', 'trash_window_days',
  'try_calendar_sync', 'time_zone'] as const;

const random = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const same = (stored: string | null, given: string) => {
  const [a, b] = [Buffer.from(stored ?? ''), Buffer.from(given)];
  return !!stored && a.length === b.length && crypto.timingSafeEqual(a, b);
};
const escape = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
function page(lang: Lang, title: string | Msg, text: string | Msg, form = '', head = ''): RouteResponse {
  return { __html: `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">${head}
<title>UniHub</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">
<h1 style="font-size:1.25rem">${escape(tr(lang, title))}</h1><p>${escape(tr(lang, text))}</p>${form}</body></html>` };
}

const FAILURES: Partial<Record<OAuthFailure['kind'], SignInFailure>> = { consent: 'admin_consent_required', cancelled: 'cancelled' };

function signInFlow<R extends BaseRegistration, S extends string>(oauth: ProviderEngine<R, S>) {
  const { id, label, product, logTag, cookiePrefix, notSetUpCode, mail, hosts } = oauth.provider;
  const host = (value: unknown) => String(value || '').trim().toLowerCase();
  const provides = (account: RowDataPacket) => hosts ? hosts.imap.includes(host(account.imap_host)) && hosts.smtp.includes(host(account.smtp_host))
    : account.provider === id || host(account.imap_host) === mail.imapHost;
  // A password account at the provider's IMAP host with another SMTP host is told which address to correct first.
  const notProvided = (account: RowDataPacket) => account.provider !== id && hosts?.imap.includes(host(account.imap_host))
    ? msg`Set this account's outgoing (SMTP) server to ${mail.smtpHost} first, then sign in with ${label}.` : msg`This account is not a ${label} mailbox.`;
  const sameAddress = oauth.provider.sameAddress ?? ((stored: string, signedIn: string) => stored.toLowerCase() === signedIn.toLowerCase());
  const COOKIE_PATH = `/api/oauth/${id}`;
  const pending = new Map<string, Pending>();
  const cookieName = (flow: string) => `${cookiePrefix}-${flow}`;
  function live(find: (entry: Pending) => boolean) {
    for (const [flow, entry] of pending) if (entry.expires <= Date.now()) pending.delete(flow);
    return [...pending.values()].find(find) ?? null;
  }

  /** POST /api/mail/oauth/<id>: a pending sign-in and the address the browser opens. */
  async function startSignIn(req: RouteRequest, userId: string, input: unknown): Promise<RouteResponse> {
    const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const registration = await oauth.loadRegistration();
    if (!registration?.secret) {
      return { error: msg`${label} sign-in is not set up on this server. Your administrator has to set up ${new Msg(product, [])} first.`, code: notSetUpCode, status: 409 };
    }
    live(() => false);
    if ([...pending.values()].filter(entry => entry.userId === userId && !entry.result).length >= 5) {
      return { error: 'Too many sign-ins are waiting. Try again in a few minutes.', status: 429 };
    }
    let accountId: string | null = null, hint: string | null = null;
    if (body.account_id !== undefined) {
      const [[account]] = await db.execute<RowDataPacket[]>('SELECT id, provider, imap_host, smtp_host, email_address FROM mail_accounts WHERE id = ? AND user_id = ?', [String(body.account_id), userId]);
      if (!account) return { error: 'Account not found', status: 404 };
      if (!provides(account)) return { error: notProvided(account), status: 400 };
      accountId = String(account.id);
      hint = String(account.email_address);
    } else {
      await assertAllowed(userId, 'accounts.add');
    }
    const sessionId = await liveSessionId(userId, getAuthTokenFromRequest(req));
    if (!sessionId) return { error: 'Sign in to UniHub again first.', status: 403 };
    const flow = random(16), key = random();
    pending.set(flow, { flow, userId, sessionId, verifier: random(), state: random(), key, cookieHash: null, accountId, hint, viaSession: false,
      body: Object.fromEntries(BODY_FIELDS.filter(field => body[field] !== undefined).map(field => [field, body[field]])) as SignInRequest,
      expires: Date.now() + TEN_MINUTES, result: null });
    return { flow, url: `${registration.redirect_origin}${COOKIE_PATH}/go?${new URLSearchParams({ flow, key })}` };
  }

  /** GET /api/mail/oauth/<id>/:flow: the result for the page that started it. */
  function signInStatus(userId: string, flow: string, lang: Lang = 'en'): SignInStatus {
    const entry = live(candidate => candidate.flow === flow && candidate.userId === userId);
    const status: SignInStatus = entry ? entry.result ?? { state: 'waiting' } : { state: 'failed', code: 'expired', error: s('The sign-in expired. Start it again.') };
    // The result is kept in English; the page that asks reads it in its language.
    return status.state === 'failed' && status.error ? { ...status, error: trMaybe(lang, status.error)! } : status;
  }

  /**
   * GET and POST /api/oauth/<id>/go: with the person's own session in this
   * browser, or after the page that names their UniHub account was confirmed,
   * on to the provider. The link works once.
   */
  async function goToProvider(req: RouteRequest, userId: string | null, res: ServerResponse, confirmed: boolean): Promise<RouteResponse> {
    const url = new URL(req.url || '/', 'http://unihub.invalid');
    const flow = url.searchParams.get('flow') || '', key = url.searchParams.get('key') || '';
    const entry = live(candidate => candidate.flow === flow && same(candidate.key, key));
    const lang = await requestLanguage(req);
    if (!entry) return page(lang, s('This link has expired'), s('It was already used, or more than ten minutes have passed. Start again from UniHub.'));
    if (userId && userId !== entry.userId) return page(lang, s('Another UniHub account is signed in here'), s('This sign-in was started from a different UniHub account. Start it from your own account.'));
    if (!userId && !confirmed) {
      const [[person]] = await db.execute<RowDataPacket[]>('SELECT full_name, email FROM users WHERE id = ?', [entry.userId]);
      return page(lang, msg`Connect a ${label} mailbox`, msg`You are connecting a ${label} mailbox to the UniHub account ${person?.full_name || ''} (${person?.email || ''}) on this server. Continue only if you started this yourself.`,
        `<form method="post" action="${COOKIE_PATH}/go?${escape(new URLSearchParams({ flow, key }).toString())}"><button type="submit">${escape(tr(lang, msg`Continue to ${label}`))}</button></form>`);
    }
    const registration = await oauth.loadRegistration();
    if (!registration?.secret) return page(lang, msg`${label} sign-in is not set up`, msg`Your administrator has to set up ${new Msg(product, [])} on this server first.`);
    const cookie = random();
    Object.assign(entry, { key: null, viaSession: !!userId, cookieHash: digest(cookie) });
    appendSetCookie(res, `${cookieName(entry.flow)}=${cookie}; HttpOnly; ${COOKIE_SECURE ? 'Secure; ' : ''}SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=600`);
    const to = oauth.authorizeUrl(registration, entry.state!, entry.verifier, entry.hint);
    if (!confirmed) return { __redirect: to };
    // The page's form-action policy also holds the redirect after a form POST; a navigation from a page is not held.
    return page(lang, msg`Going on to ${label}`, msg`If ${label} does not open, use the link below.`, `<p><a href="${escape(to)}">${escape(tr(lang, msg`Continue to ${label}`))}</a></p>`,
      `<meta http-equiv="refresh" content="0;url=${escape(to)}">`);
  }

  /** GET /api/oauth/<id>/callback: the provider's answer; the account is stored only after IMAP accepted the token. */
  async function finishSignIn(req: RouteRequest, res: ServerResponse): Promise<RouteResponse> {
    const url = new URL(req.url || '/', 'http://unihub.invalid');
    const entry = live(candidate => same(candidate.state, url.searchParams.get('state') || ''));
    const lang = await requestLanguage(req);
    if (!entry) return page(lang, s('This sign-in has expired'), s('It was already finished, or more than ten minutes have passed. Start again from UniHub.'));
    entry.state = null;
    const cookie = parseCookies(req)[cookieName(entry.flow)] || '';
    appendSetCookie(res, `${cookieName(entry.flow)}=; HttpOnly; ${COOKIE_SECURE ? 'Secure; ' : ''}SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=0`);
    const fail = (code: SignInFailure, error: string | Msg) => {
      entry.result = { state: 'failed', code, error: String(error) };
      entry.expires = Date.now() + TEN_MINUTES;
      // In the browser or installed app the sign-in started in, the page is all there is: it needs its way back.
      return page(lang, msg`${label} mailbox not connected`, msg`${error instanceof Msg ? error : new Msg(error, [])} Go back to UniHub.`,
        entry.viaSession ? `<p><a href="/mail">${escape(tr(lang, 'Back to UniHub'))}</a></p>` : '');
    };
    if (!entry.cookieHash || !same(entry.cookieHash, digest(cookie))) return fail('refused', 'The sign-in did not come back to the browser it was started in.');
    const [sessions] = await db.execute<RowDataPacket[]>(`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE`, [entry.sessionId, entry.userId]);
    if (!sessions.length) return fail('expired', 'The UniHub session that started the sign-in has ended.');

    let signedIn: Awaited<ReturnType<typeof oauth.redeemCode>>;
    try {
      const registration = await oauth.loadRegistration();
      if (!registration) throw Object.assign(new Error(oauth.provider.messages.not_set_up), { kind: 'not_set_up' });
      if (url.searchParams.get('error')) throw oauth.provider.classify(400, { error: url.searchParams.get('error'), error_description: url.searchParams.get('error_description') });
      signedIn = await oauth.redeemCode(registration, url.searchParams.get('code') || '', entry.verifier);
    } catch (error) {
      log.warn(logTag, `A sign-in at ${label} failed`, { code: (error as OAuthFailure).code ?? (error as OAuthFailure).kind ?? 'error' });
      return fail(FAILURES[(error as OAuthFailure).kind] ?? 'refused', (error as Error).message);
    }

    let result: Record<string, unknown>;
    try {
      const changes = require('./mail-account-changes') as typeof import('./mail-account-changes');
      const login = { accessToken: signedIn.accessToken, provider: id };
      if (entry.accountId) {
        const [[account]] = await db.execute<RowDataPacket[]>('SELECT username, email_address, provider, imap_host, smtp_host FROM mail_accounts WHERE id = ? AND user_id = ?', [entry.accountId, entry.userId]);
        if (!account) return fail('refused', 'The mail account was removed in the meantime.');
        if (!provides(account)) return fail('refused', notProvided(account));
        if (![account.username, account.email_address].some(name => sameAddress(String(name || ''), signedIn.name))) {
          return fail('wrong_account', msg`You signed in at ${label} as ${signedIn.name}, not as the owner of this mailbox.`);
        }
        result = await changes.updateMailAccount(entry.userId, entry.accountId, { is_active: true, encrypted_password: signedIn.refreshToken,
          ...(oauth.provider.signedInLogin ? { username: signedIn.name } : {}) }, {}, login);
      } else {
        result = await changes.createMailAccount(entry.userId, { ...entry.body, display_name: entry.body.display_name || signedIn.displayName || undefined,
          provider: id, email_address: signedIn.name, username: signedIn.name, encrypted_password: signedIn.refreshToken,
          imap_host: mail.imapHost, imap_port: mail.imapPort, smtp_host: mail.smtpHost, smtp_port: mail.smtpPort }, {}, login);
      }
    } catch (error) {
      result = { error: (error as ApiError).status && (error as ApiError).status! < 500 ? (error as ApiError & { msg?: Msg }).msg ?? (error as Error).message : s('The mail account could not be saved.') };
    }
    const account = result.account as { id?: string } | undefined;
    if (result.error || !account?.id) return fail('refused', result.error instanceof Msg ? result.error : String(result.error || 'The mail account could not be saved.'));
    entry.result = { state: 'connected', account_id: account.id, ...(signedIn.calendar === undefined ? {} : { calendar: signedIn.calendar }) };
    entry.expires = Date.now() + TEN_MINUTES;
    return entry.viaSession ? { __redirect: '/mail' } : page(lang, msg`${label} mailbox connected`, s('Go back to UniHub.'));
  }

  return { startSignIn, signInStatus, goToProvider, finishSignIn };
}

export { signInFlow };
