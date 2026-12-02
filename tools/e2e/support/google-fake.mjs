import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startFronts } from './xoauth2-front.mjs';
import { startBearerFront } from './bearer-front.mjs';

// The e2e stack's made-up Google (README "Google"), served by the provider
// fake's process (microsoft-fake.mjs): the sign-in page and the token endpoint
// under /google/, IMAP and SMTP fronts that let GreenMail take its tokens, and
// a CalDAV front that lets Radicale take them. The token endpoint is the API
// tests' fake (api/tests/helpers/google-fake.cts), so it refuses alike: a wrong
// verifier or redirect address, a used code, a revoked grant, a wrong secret.
// Whoever signs in gets a GreenMail mailbox and a Radicale calendar of that address.

const escape = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const signInPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in - Google Accounts</title></head>
<body><h1>Sign in (made-up Google)</h1><form method="post">
<label>Email <input name="login" type="email" required></label>
<button name="answer" value="accept">Sign in</button> <button name="answer" value="cancel" formnovalidate>Cancel</button>
</form></body></html>`;

/** Starts the fronts; returns the handler of the HTTPS requests, null for one that is not Google's. */
export function startGoogle({ env, host, key, cert, ca }) {
  const { installGoogleFake } = createRequire(import.meta.url)('../../../api/tests/helpers/google-fake.cts');
  const transport = {};
  const fake = installGoogleFake(transport);
  const tokens = new Map(); // access token -> the address it was issued to; revoking a grant removes its tokens
  const scopes = new Map(); // address -> the scopes its next consent grants
  const password = env.UNIHUB_E2E_PROVIDER_PASSWORD, users = `${env.UNIHUB_E2E_STATE}/radicale/users`;

  // Google has a mailbox and a calendar for everyone; an address that exists already answers an error, which is fine.
  async function account(login) {
    await fetch(`${env.UNIHUB_E2E_GREENMAIL_API}/api/user`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: login, login, password }) });
    if (!readFileSync(users, 'utf8').split('\n').includes(`${login}:${password}`)) appendFileSync(users, `${login}:${password}\n`);
    await fetch(`${env.UNIHUB_E2E_CALDAV_URL}${login}/calendar/`, { method: 'MKCALENDAR',
      headers: { authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`, 'content-type': 'application/xml' },
      body: '<?xml version="1.0"?><C:mkcalendar xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:set><D:prop><D:displayname>Calendar</D:displayname>'
        + '<C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set></D:prop></D:set></C:mkcalendar>' });
  }

  async function signIn(url, form) {
    if (url.searchParams.get('client_id') !== fake.clientId) return [401, 'Error 401: invalid_client. The OAuth client was not found.'];
    if (form.get('answer') === 'cancel') return [302, fake.approve(url.href, '', { error: 'access_denied' })];
    const login = form.get('login') || '';
    if (!/^[^\s:@]+@[^\s:@]+$/.test(login)) return [400, 'Enter an email address.'];
    await account(login);
    return [302, fake.approve(url.href, login, scopes.has(login) ? { scope: scopes.get(login) } : {})];
  }

  const controls = {
    'GET /e2e/google/app': () => ({ client_id: fake.clientId, secret: fake.secret }),
    'POST /e2e/google/revoke': ({ name }) => {
      fake.revoke(name);
      for (const [token, owner] of tokens) if (owner === name) tokens.delete(token);
      return {};
    },
    'POST /e2e/google/scope': ({ name, scope }) => { if (scope) scopes.set(name, scope); else scopes.delete(name); return {}; },
  };

  startFronts({ host, imapPort: Number(env.UNIHUB_E2E_GOOGLE_IMAP_PORT), smtpPort: Number(env.UNIHUB_E2E_GOOGLE_SMTP_PORT),
    imapsPort: Number(env.UNIHUB_E2E_IMAPS_PORT), smtpsPort: Number(env.UNIHUB_E2E_SMTPS_PORT), key, cert, ca,
    password, check: (name, token) => tokens.get(token)?.toLowerCase() === name.toLowerCase() });
  startBearerFront({ host, port: Number(new URL(env.UNIHUB_E2E_GOOGLE_CALDAV).port), key, cert, ca,
    target: env.UNIHUB_E2E_CALDAV_URL, password, holder: (token) => tokens.get(token) });

  return async (method, url, body) => {
    const json = { 'content-type': 'application/json' };
    const control = controls[`${method} ${url.pathname}`];
    if (control) return [200, JSON.stringify(control(body ? JSON.parse(body) : {})), json];
    if (url.pathname === '/google/auth') {
      if (method !== 'POST') return [200, signInPage, { 'content-type': 'text/html; charset=utf-8' }];
      const [status, answer] = await signIn(url, new URLSearchParams(body));
      // The fake answers with the callback's path; the browser goes back to the redirect address.
      return status === 302 ? [302, '', { location: new URL(answer, url.searchParams.get('redirect_uri')).href }] : [status, escape(answer)];
    }
    if (url.pathname !== '/google/token') return null;
    const answer = await transport.googleFetch('https://oauth2.googleapis.com/token', { method, body });
    let issued = await answer.json();
    if (answer.ok) {
      tokens.set(issued.access_token, fake.holder(issued.access_token));
      // UniHub keeps a token until two minutes before it ends: this one is asked for again within seconds, so a revoked grant shows at once.
      issued = { ...issued, expires_in: 125 };
    }
    return [answer.status, JSON.stringify(issued), json];
  };
}
