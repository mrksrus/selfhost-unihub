import https from 'node:https';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { startFronts } from './xoauth2-front.mjs';
import { startGoogle } from './google-fake.mjs';

// The e2e stack's made-up Microsoft (README "Microsoft 365"), started by
// stack.sh: the sign-in page, the token endpoint and Graph's calendars over
// HTTPS with the test CA's certificate, and the IMAP and SMTP fronts that let
// GreenMail take its tokens. The token endpoint and Graph are the API tests'
// fake (api/tests/helpers/microsoft-fake.cts), so both refuse alike: a wrong
// verifier or redirect address, a used code, a revoked grant. One Graph
// mailbox serves everyone who signs in. /e2e/* are the tests' own controls.
// The made-up Google (google-fake.mjs) shares this address and process.

const env = process.env;
const host = env.UNIHUB_E2E_PROVIDER_HOST;
const caDir = dirname(env.UNIHUB_E2E_CA);
const [key, cert, ca] = ['server.key', 'server.pem', 'ca.pem'].map((file) => readFileSync(`${caDir}/${file}`));
const { installMicrosoftFake } = createRequire(import.meta.url)('../../../api/tests/helpers/microsoft-fake.cts');
const transport = {};
const fake = installMicrosoftFake(transport);
const google = startGoogle({ env, host, key, cert, ca });
const tokens = new Map(); // access token -> the name it was issued to; revoking a grant removes its tokens

const escape = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const signInPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in to your account</title></head>
<body><h1>Sign in (made-up Microsoft)</h1><form method="post">
<label>Email <input name="login" type="email" required></label>
<button name="answer" value="accept">Sign in</button> <button name="answer" value="cancel" formnovalidate>Cancel</button>
</form></body></html>`;

const controls = {
  'GET /e2e/app': () => ({ client_id: fake.clientId, secret: fake.secret }),
  'POST /e2e/revoke': ({ name }) => {
    fake.revoke(name);
    for (const [token, owner] of tokens) if (owner === name) tokens.delete(token);
    return {};
  },
  'POST /e2e/calendar': ({ name, canEdit = true }) => ({ id: fake.graph.calendar(name, { canEdit }) }),
  'POST /e2e/event': ({ calendarId, start, fields = {}, dates }) => fake.graph.event(calendarId, Date.parse(start), fields, dates?.map(Date.parse)),
  'GET /e2e/calendars': () => [...fake.graph.calendars.values()].map(({ events, ...calendar }) => ({ ...calendar, events: [...events.values()] })),
};

async function signIn(url, form) {
  if (url.searchParams.get('client_id') !== fake.clientId) return [400, 'AADSTS700016: Application not found in the directory.'];
  if (form.get('answer') === 'cancel') {
    return [302, fake.approve(url.href, '', { error: 'access_denied', error_description: 'AADSTS65004: User declined to consent.' })];
  }
  const login = form.get('login') || '';
  // Whoever signs in has a mailbox: GreenMail makes it (one that exists answers an error, which is fine).
  await fetch(`${env.UNIHUB_E2E_GREENMAIL_API}/api/user`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: login, login, password: env.UNIHUB_E2E_PROVIDER_PASSWORD }) });
  return [302, fake.approve(url.href, login)];
}

https.createServer({ key, cert }, async (req, res) => {
  const url = new URL(req.url, `https://${host}`);
  const body = Buffer.concat(await Array.fromAsync(req)).toString('utf8');
  const send = (status, text, headers = {}) => res.writeHead(status, headers).end(text);
  try {
    const fromGoogle = await google(req.method, url, body, req.headers);
    if (fromGoogle) return send(...fromGoogle);
    const control = controls[`${req.method} ${url.pathname}`];
    if (control) return send(200, JSON.stringify(await control(body ? JSON.parse(body) : {}) ?? null), { 'content-type': 'application/json' });
    if (url.pathname.endsWith('/oauth2/v2.0/authorize')) {
      if (req.method !== 'POST') return send(200, signInPage, { 'content-type': 'text/html; charset=utf-8' });
      const [status, answer] = await signIn(url, new URLSearchParams(body));
      // The fake answers with the callback's path; the browser goes back to the redirect address.
      return status === 302 ? send(302, '', { location: new URL(answer, url.searchParams.get('redirect_uri')).href }) : send(status, escape(answer));
    }
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
    if (url.pathname.startsWith('/v1.0/') && !tokens.has(bearer)) return send(401, '{"error":{"code":"InvalidAuthenticationToken"}}');
    const answer = await transport.microsoftFetch(url.href, { method: req.method, headers: req.headers, body: body || undefined });
    let text = await answer.text();
    if (answer.ok && url.pathname.endsWith('/oauth2/v2.0/token')) {
      const issued = JSON.parse(text);
      if (issued.id_token) tokens.set(issued.access_token, JSON.parse(Buffer.from(issued.id_token.split('.')[1], 'base64url')).preferred_username);
      // UniHub keeps a token until two minutes before it ends: this one is asked for again within seconds, so a revoked grant shows at once.
      text = JSON.stringify({ ...issued, expires_in: 125 });
    }
    send(answer.status, answer.status === 204 ? undefined : text, { 'content-type': answer.headers.get('content-type') || 'application/json' });
  } catch (error) {
    send(500, String(error));
  }
}).listen(Number(new URL(env.UNIHUB_E2E_MICROSOFT).port || 443), host);

startFronts({ host, imapPort: Number(env.UNIHUB_E2E_MICROSOFT_IMAP_PORT), smtpPort: Number(env.UNIHUB_E2E_MICROSOFT_SMTP_PORT),
  imapsPort: Number(env.UNIHUB_E2E_IMAPS_PORT), smtpsPort: Number(env.UNIHUB_E2E_SMTPS_PORT), key, cert, ca,
  password: env.UNIHUB_E2E_PROVIDER_PASSWORD, check: (name, token) => tokens.get(token)?.toLowerCase() === name.toLowerCase() });
