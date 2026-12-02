import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Helpers for tests on the stack's made-up Microsoft (support/microsoft-fake.mjs,
// README "Microsoft 365"). Run directly (`stack.sh microsoft-check`) it checks
// the made-up Microsoft's refusals and a whole sign-in through the stack's API.

export const stack = Object.fromEntries(execFileSync(new URL('../stack.sh', import.meta.url).pathname, ['env'], { encoding: 'utf8' })
  .trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
export const microsoftOrigin = stack.UNIHUB_E2E_MICROSOFT;
const ca = readFileSync(stack.UNIHUB_E2E_CA);

/** A request to the made-up Microsoft (it has the test CA's certificate): an object body goes as JSON. */
export function microsoft(method, path, body, headers = {}) {
  const data = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
  const type = typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json';
  return new Promise((resolve, reject) => {
    https.request(new URL(path, microsoftOrigin), { method, ca, headers: { ...(data ? { 'content-type': type } : {}), ...headers } }, async (res) => {
      const text = Buffer.concat(await Array.fromAsync(res)).toString('utf8');
      let json = null;
      try { json = JSON.parse(text); } catch { /* a page */ }
      resolve({ status: res.statusCode, headers: res.headers, text, body: json });
    }).on('error', reject).end(data);
  });
}

/** Signs `address` in on Microsoft's page of `authorizeUrl` (or declines); returns the address the browser goes back to. */
export async function signInAtMicrosoft(authorizeUrl, address, { cancel = false } = {}) {
  const answer = await microsoft('POST', authorizeUrl, new URLSearchParams({ login: address, answer: cancel ? 'cancel' : 'accept' }).toString());
  assert.equal(answer.status, 302, `the made-up Microsoft's sign-in answered ${answer.status} ${answer.text}`);
  return answer.headers.location;
}

/**
 * Lets the test browser open the made-up Microsoft, whose certificate it does
 * not trust: its requests are answered from Node. The page then has a field
 * "Email" and the buttons "Sign in" and "Cancel".
 */
export async function routeMicrosoft(browser) {
  await browser.route(new RegExp(`^${microsoftOrigin.replace(/\./g, '\\.')}/`), async (route) => {
    const { method, url, headers, postData } = route.request;
    const answer = await microsoft(method, url, postData, { 'content-type': headers['content-type'] ?? '' });
    await route.fulfill({ status: answer.status, headers: Object.fromEntries(Object.entries(answer.headers).map(([name, value]) => [name, String(value)])), body: answer.text });
  });
}

/** The app registration a test stores on the Server page (client ID and secret). */
export const microsoftApp = async () => (await microsoft('GET', '/e2e/app')).body;
/** Ends every grant and token of `address`, as "Sign out everywhere" at Microsoft does. */
export const revokeMicrosoft = async (address) => { await microsoft('POST', '/e2e/revoke', { name: address }); };
/** A calendar in Graph; `canEdit: false` is one shared to read only. Returns its id. */
export const graphCalendar = async (name, { canEdit = true } = {}) => (await microsoft('POST', '/e2e/calendar', { name, canEdit })).body.id;
/**
 * An event in a Graph calendar, an hour long from `start` (ISO): `fields` are
 * Graph's (`subject`, `isAllDay`, `end`...); a meeting has
 * `{ attendees: [{ emailAddress: { address } }], isOrganizer: false }`.
 * `dates` (ISO starts) make it a series with those dates.
 */
export const graphEvent = async (calendarId, start, fields = {}, dates) => (await microsoft('POST', '/e2e/event', { calendarId, start, fields, dates })).body;
/** Every Graph calendar with its events, as Microsoft holds them now. */
export const graphCalendars = async () => (await microsoft('GET', '/e2e/calendars')).body;

/** The stack's API as the administrator, for the self-checks: answers the JSON of a request that succeeded. */
export async function adminApi() {
  const signin = await fetch(`${stack.UNIHUB_E2E_URL}/api/auth/signin`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'local-dev-admin-password' }) });
  const session = { cookie: signin.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; '), csrf: (await signin.json()).csrfToken };
  return async (method, path, body) => {
    const res = await fetch(`${stack.UNIHUB_E2E_URL}${path}`, { method, body: body && JSON.stringify(body),
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf, ...(body ? { 'content-type': 'application/json' } : {}) } });
    const data = await res.json();
    assert.ok(res.ok, `${method} ${path}: ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
}

async function selfCheck() {
  const id = crypto.randomBytes(4).toString('hex');
  const address = `check-${id}@contoso.example.test`;
  const app = await microsoftApp();
  const token = (form) => microsoft('POST', '/contoso.example.test/oauth2/v2.0/token',
    new URLSearchParams({ client_id: app.client_id, client_secret: app.secret, ...form }).toString());
  const verifier = crypto.randomBytes(32).toString('base64url'), redirect = 'http://localhost/api/oauth/microsoft/callback';
  const code = async () => new URL(await signInAtMicrosoft(`/contoso.example.test/oauth2/v2.0/authorize?${new URLSearchParams({ client_id: app.client_id,
    redirect_uri: redirect, state: id, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url') })}`, address)).searchParams.get('code');
  const redeem = async (form) => token({ grant_type: 'authorization_code', code: await code(), redirect_uri: redirect, code_verifier: verifier, ...form });
  assert.equal((await redeem({ code_verifier: 'wrong' })).status, 400, 'a wrong verifier is refused');
  assert.equal((await redeem({ redirect_uri: 'http://localhost/elsewhere' })).status, 400, 'a wrong redirect address is refused');
  const used = { grant_type: 'authorization_code', code: await code(), redirect_uri: redirect, code_verifier: verifier };
  const first = await token(used);
  assert.equal(first.status, 200, first.text);
  assert.equal((await token(used)).status, 400, 'a used code is refused');
  await revokeMicrosoft(address);
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: first.body.refresh_token })).status, 400, 'a revoked grant is refused');
  assert.equal((await microsoft('GET', '/v1.0/me/calendars', undefined, { authorization: `Bearer ${first.body.access_token}` })).status, 401, 'a revoked token is refused');
  console.log('microsoft-check: the made-up Microsoft refuses a wrong verifier, a wrong redirect address, a used code and a revoked grant');

  // Through the stack: the administrator registers the app, a person signs in from a browser without the session.
  const api = await adminApi();
  const password = 'local-dev-admin-password';
  const origin = (await api('GET', '/api/admin/microsoft')).origins.find((value) => value.startsWith('http://localhost'));
  await api('PUT', '/api/admin/microsoft', { current_password: password, client_id: app.client_id, tenant_id: 'contoso.example.test',
    audience: 'organisation', redirect_origin: origin, secret: app.secret });
  const subject = `Check ${id}`, start = new Date(Date.now() + 86400000).toISOString();
  await graphEvent(await graphCalendar(subject), start, { subject });

  const { flow, url } = await api('POST', '/api/mail/oauth/microsoft', {});
  assert.match(await (await fetch(url)).text(), /Connect a Microsoft mailbox/, 'a browser without the session is shown whose account it is');
  const going = await fetch(url, { method: 'POST' });
  const cookie = going.headers.getSetCookie()[0].split(';')[0];
  const authorize = /href="([^"]+)"/.exec(await going.text())[1].replaceAll('&#38;', '&');
  const callback = await fetch(await signInAtMicrosoft(authorize, address), { headers: { cookie }, redirect: 'manual' });
  assert.match(await callback.text(), /Microsoft mailbox connected/);
  const result = await api('GET', `/api/mail/oauth/microsoft/${flow}`);
  assert.equal(result.state, 'connected', JSON.stringify(result));
  console.log('microsoft-check: a mailbox connected through the sign-in, its IMAP login taken by GreenMail');

  await api('PUT', `/api/mail/accounts/${result.account_id}/calendar`, { enabled: true });
  const range = `range_start=${encodeURIComponent(new Date().toISOString())}&range_end=${encodeURIComponent(new Date(Date.now() + 2 * 86400000).toISOString())}`;
  for (let tries = 0; !JSON.stringify(await api('GET', `/api/calendar/events?${range}`)).includes(subject); tries++) {
    assert.ok(tries < 60, 'the Graph event did not reach the calendar within a minute');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log('microsoft-check: the Graph calendar event read through the API');

  await api('DELETE', `/api/mail/accounts/${result.account_id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(address)}`);
  await api('DELETE', '/api/admin/microsoft', { current_password: password });
  console.log('microsoft-check: passed');
}

if (import.meta.main) await selfCheck();
