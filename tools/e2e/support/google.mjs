import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { adminApi, microsoft as provider, routeMicrosoft, stack } from './microsoft.mjs';

// Helpers for tests on the stack's made-up Google (support/google-fake.mjs,
// README "Google"). Run directly (`stack.sh google-check`) it checks the
// refusals of the made-up Google and of its CalDAV front, and a whole sign-in
// through the stack's API with a mail login and a calendar on the token.

/** The registration a test stores on the Server page (client ID and secret). */
export const googleApp = async () => (await provider('GET', '/e2e/google/app')).body;
/** Lets the test browser open the made-up Google, which shares the made-up Microsoft's address: a field "Email", buttons "Sign in" and "Cancel". */
export const routeGoogle = routeMicrosoft;
/** Signs `address` in on Google's page of `authorizeUrl` (or declines); returns the address the browser goes back to. */
export async function signInAtGoogle(authorizeUrl, address, { cancel = false } = {}) {
  const answer = await provider('POST', authorizeUrl, new URLSearchParams({ login: address, answer: cancel ? 'cancel' : 'accept' }).toString());
  assert.equal(answer.status, 302, `the made-up Google's sign-in answered ${answer.status} ${answer.text}`);
  return answer.headers.location;
}
/** Ends every grant and token of `address`, as removing UniHub's access in the Google account does. */
export const revokeGoogle = async (address) => { await provider('POST', '/e2e/google/revoke', { name: address }); };
/** The scopes (space-separated) `address` grants at its next consent, as unticking a permission does; null grants all again. */
export const grantGoogleScopes = async (address, scope) => { await provider('POST', '/e2e/google/scope', { name: address, scope }); };
/** Switches the made-up Google's Calendar API off (true) or on, as the administrator's Google Cloud project has it. */
export const googleCalendarApiOff = async (off) => { await provider('POST', '/e2e/google/calendar-api', { off }); };

async function selfCheck() {
  const id = crypto.randomBytes(4).toString('hex');
  const address = `check-${id}@google.example.test`;
  const app = await googleApp();
  const token = (form) => provider('POST', '/google/token', new URLSearchParams({ client_id: app.client_id, client_secret: app.secret, ...form }).toString());
  const verifier = crypto.randomBytes(32).toString('base64url'), redirect = 'http://localhost/api/oauth/google/callback';
  const authorize = (clientId = app.client_id) => `/google/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirect, state: id,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url') })}`;
  const code = async () => new URL(await signInAtGoogle(authorize(), address)).searchParams.get('code');
  const redeem = async (form) => token({ grant_type: 'authorization_code', code: await code(), redirect_uri: redirect, code_verifier: verifier, ...form });
  const principal = `${stack.UNIHUB_E2E_GOOGLE_CALDAV}/caldav/v2/${encodeURIComponent(address)}/user`;
  const caldav = (accessToken) => fetch(principal, { method: 'PROPFIND', headers: { authorization: `Bearer ${accessToken}`, depth: '0' } });

  assert.equal((await provider('POST', authorize('other.apps.googleusercontent.com'), 'login=x%40example.test')).status, 401, 'an unknown client is refused');
  assert.equal((await redeem({ code_verifier: 'wrong' })).status, 400, 'a wrong verifier is refused');
  assert.equal((await redeem({ redirect_uri: 'http://localhost/elsewhere' })).status, 400, 'a wrong redirect address is refused');
  assert.equal((await redeem({ client_secret: 'wrong' })).body?.error, 'invalid_client', 'a wrong secret is refused');
  await grantGoogleScopes(address, 'openid email https://mail.google.com/');
  assert.equal((await redeem({})).body.scope, 'openid email https://mail.google.com/', 'the scopes a test set are granted');
  await grantGoogleScopes(address, null);
  const used = { grant_type: 'authorization_code', code: await code(), redirect_uri: redirect, code_verifier: verifier };
  const first = await token(used);
  assert.equal(first.status, 200, first.text);
  assert.equal((await token(used)).status, 400, 'a used code is refused');
  const renewed = await token({ grant_type: 'refresh_token', refresh_token: first.body.refresh_token });
  assert.ok(renewed.body.access_token && !renewed.body.refresh_token, 'a renewal answers no new refresh token');
  assert.equal((await caldav(renewed.body.access_token)).status, 207, 'the CalDAV front takes a live token');
  assert.equal((await caldav('ya29.wrong')).status, 401, 'the CalDAV front refuses a wrong token');
  await revokeGoogle(address);
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: first.body.refresh_token })).body?.error, 'invalid_grant', 'a revoked grant is refused');
  assert.equal((await caldav(renewed.body.access_token)).status, 401, 'the CalDAV front refuses a revoked token');
  console.log('google-check: the made-up Google and its CalDAV front refuse what Google refuses');

  // Through the stack: the administrator registers the client, a person signs in from a browser without the session.
  const api = await adminApi();
  const password = 'local-dev-admin-password';
  const stored = await api('GET', '/api/admin/google');
  await api('PUT', '/api/admin/google', { current_password: password, client_id: app.client_id, secret: app.secret,
    redirect_origin: stored.origins.find((value) => value.startsWith('http://localhost')), confirm_accounts: stored.accounts });
  const { flow, url } = await api('POST', '/api/mail/oauth/google', {});
  assert.match(await (await fetch(url)).text(), /Connect a Google mailbox/, 'a browser without the session is shown whose account it is');
  const going = await fetch(url, { method: 'POST' });
  const cookie = going.headers.getSetCookie()[0].split(';')[0];
  const authorizeUrl = /href="([^"]+)"/.exec(await going.text())[1].replaceAll('&#38;', '&');
  const callback = await fetch(await signInAtGoogle(authorizeUrl, address), { headers: { cookie }, redirect: 'manual' });
  assert.match(await callback.text(), /Google mailbox connected/);
  const result = await api('GET', `/api/mail/oauth/google/${flow}`);
  assert.ok(result.state === 'connected' && result.calendar === true, JSON.stringify(result));
  console.log('google-check: a mailbox connected through the sign-in, its IMAP login taken by the front with the token');

  const subject = `Check ${id}`, at = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const event = await fetch(`${stack.UNIHUB_E2E_CALDAV_URL}${address}/calendar/${id}.ics`, { method: 'PUT', body: ['BEGIN:VCALENDAR', 'VERSION:2.0',
    'PRODID:-//e2e//EN', 'BEGIN:VEVENT', `UID:${id}`, `DTSTAMP:${at(Date.now())}`, `DTSTART:${at(Date.now() + 86400000)}`,
    `DTEND:${at(Date.now() + 90000000)}`, `SUMMARY:${subject}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'),
  headers: { authorization: `Basic ${Buffer.from(`${address}:${stack.UNIHUB_E2E_PROVIDER_PASSWORD}`).toString('base64')}`, 'content-type': 'text/calendar' } });
  assert.ok(event.ok, `an event at Radicale: ${event.status}`);
  await api('PUT', `/api/mail/accounts/${result.account_id}/calendar`, { enabled: true });
  const range = `range_start=${encodeURIComponent(new Date().toISOString())}&range_end=${encodeURIComponent(new Date(Date.now() + 2 * 86400000).toISOString())}`;
  for (let tries = 0; !JSON.stringify(await api('GET', `/api/calendar/events?${range}`)).includes(subject); tries++) {
    assert.ok(tries < 60, 'the CalDAV event did not reach the calendar within a minute');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log('google-check: the calendar listed and its event read through the CalDAV front with the token');

  await api('DELETE', `/api/mail/accounts/${result.account_id}?purge=true&disconnect=true&confirm_purge=${encodeURIComponent(address)}`);
  await api('DELETE', '/api/admin/google', { current_password: password });
  console.log('google-check: passed');
}

if (import.meta.main) await selfCheck();
