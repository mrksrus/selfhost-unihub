import type { FixtureValue } from './test-types.cts';
const crypto = require('node:crypto') as typeof import('node:crypto');

// A made-up Microsoft identity platform in place of the real one, for the
// real-database tests: the token endpoint with codes (PKCE and the redirect
// address checked, each code once), refresh tokens that rotate while the old
// ones stay valid (as Microsoft's do), revocation, app tokens, and the named
// errors. Replaces microsoftFetch on the given microsoft-oauth module.
const CLIENT_ID = '00000000-0000-4000-8000-00000000c1d0';
const SECRET = 'made-up-client-secret';

function installMicrosoftFake(oauth: FixtureValue) {
  const original = oauth.microsoftFetch;
  const codes = new Map<string, { challenge: string; redirectUri: string; name: string }>();
  const grants = new Map<string, { name: string; revoked: boolean }>();
  let issued = 0;
  const fake = {
    clientId: CLIENT_ID, secret: SECRET,
    /** Every token request's form, in order. */
    requests: [] as Record<string, string>[],
    /** Set to answer every request with this status and body, or 'unreachable' to fail the connection. */
    outage: null as null | 'unreachable' | { status: number; body: Record<string, unknown> },
    /** Holds a request until it resolves; set before the request starts. */
    hold: null as null | Promise<unknown>,
    /** What Microsoft's sign-in page does for `name`: the callback path with a code, or with the error given. */
    approve(authorizeUrl: string, name: string, error?: { error: string; error_description: string }) {
      const url = new URL(authorizeUrl), params = url.searchParams;
      const callback = new URL(params.get('redirect_uri')!);
      if (error) return `${callback.pathname}?${new URLSearchParams({ ...error, state: params.get('state')! })}`;
      const code = crypto.randomBytes(16).toString('hex');
      codes.set(code, { challenge: params.get('code_challenge')!, redirectUri: params.get('redirect_uri')!, name });
      return `${callback.pathname}?${new URLSearchParams({ code, state: params.get('state')! })}`;
    },
    /** A refresh token for `name`, as a sign-in would have left. */
    grant(name: string) { return issue(name).refresh_token; },
    revoke(name: string) { for (const grant of grants.values()) if (grant.name === name) grant.revoked = true; },
    restore() { oauth.microsoftFetch = original; },
  };
  function issue(name: string) {
    const n = ++issued, refresh = `rt-${n}-${crypto.randomBytes(8).toString('hex')}`;
    grants.set(refresh, { name, revoked: false });
    const claims = Buffer.from(JSON.stringify({ preferred_username: name, name: `Person ${n}` })).toString('base64url');
    return { access_token: `at-${n}`, refresh_token: refresh, id_token: `e30.${claims}.sig`, expires_in: 3600 };
  }
  const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const refused = (error: string, code: number) => reply(400, { error, error_codes: [code], error_description: `AADSTS${code}: refused for someone@contoso.example.test. Trace ID: 0` });
  oauth.microsoftFetch = async (url: string, init: RequestInit) => {
    const form = Object.fromEntries(new URLSearchParams(String(init.body)));
    fake.requests.push(form);
    if (fake.hold) await fake.hold;
    if (fake.outage === 'unreachable') throw new TypeError('fetch failed');
    if (fake.outage) return reply(fake.outage.status, fake.outage.body);
    if (!new URL(url).pathname.endsWith('/oauth2/v2.0/token')) return reply(404, {});
    if (form.client_id !== CLIENT_ID) return reply(400, { error: 'unauthorized_client', error_codes: [700016] });
    if (form.client_secret !== SECRET) return reply(401, { error: 'invalid_client', error_codes: [7000215], error_description: 'AADSTS7000215: Invalid client secret provided.' });
    if (form.grant_type === 'client_credentials') return reply(200, { access_token: 'app-token', expires_in: 3599 });
    if (form.grant_type === 'authorization_code') {
      const code = codes.get(form.code);
      codes.delete(form.code);
      if (!code || code.redirectUri !== form.redirect_uri || crypto.createHash('sha256').update(form.code_verifier || '').digest('base64url') !== code.challenge) {
        return refused('invalid_grant', 70008);
      }
      return reply(200, issue(code.name));
    }
    const grant = grants.get(form.refresh_token);
    if (form.grant_type !== 'refresh_token' || !grant || grant.revoked) return refused('invalid_grant', 50173);
    return reply(200, issue(grant.name));
  };
  return fake;
}

/** Stores a registration of the fake's application, as an administrator's save does. */
async function registerFake(oauth: FixtureValue, extra: Record<string, unknown> = {}) {
  const { encrypt } = require('../../dist/src/security/encryption') as typeof import('../../src/security/encryption');
  await oauth.saveRegistration({ client_id: CLIENT_ID, tenant_id: 'contoso.example.test', audience: 'organisation', redirect_origin: 'https://unihub.example.test',
    secret: encrypt(SECRET), secret_expires_on: null, changed_at: new Date().toISOString(), changed_by: null, refused_since: null, ...extra });
}

/**
 * A browser on the test API that does not follow redirects: its own cookies,
 * plus the UniHub session of `client` when given (the browser it signed in).
 */
function browser(origin: string, client?: { cookie(): string }) {
  const jar = new Map<string, string>();
  return async (method: string, address: string) => {
    const url = new URL(address, origin);
    const cookie = [client?.cookie(), ...[...jar].map(([name, value]) => `${name}=${value}`)].filter(Boolean).join('; ');
    const response = await fetch(`${origin}${url.pathname}${url.search}`, { method, redirect: 'manual', headers: cookie ? { cookie } : {} });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';'), at = pair.indexOf('=');
      if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
    }
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };
}

export type MicrosoftFake = ReturnType<typeof installMicrosoftFake>;
export type MicrosoftFakeHelpers = { installMicrosoftFake: typeof installMicrosoftFake; registerFake: typeof registerFake; browser: typeof browser };
module.exports = { installMicrosoftFake, registerFake, browser };
