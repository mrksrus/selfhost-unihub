import type { FixtureValue } from './test-types.cts';
const crypto = require('node:crypto') as typeof import('node:crypto');

// A made-up Google sign-in in place of the real one, for the real-database
// tests: the token endpoint with codes (PKCE and the redirect address
// checked, each code once), refresh tokens that never rotate (Google hands
// out none on renewal), the granted scopes per sign-in, an ID token with the
// address and whether Google verified it, revocation, and Google's errors.
// Replaces googleFetch on the given google-oauth module.
const CLIENT_ID = '123456789012-madeup.apps.googleusercontent.com';
const SECRET = 'GOCSPX-made-up-client-secret';
const MAIL = 'https://mail.google.com/', CALENDAR = 'https://www.googleapis.com/auth/calendar';

interface Approval { scope?: string; verified?: boolean; error?: string }

function installGoogleFake(oauth: FixtureValue) {
  const original = oauth.googleFetch;
  const codes = new Map<string, { challenge: string; redirectUri: string; name: string; scope: string; verified: boolean }>();
  const grants = new Map<string, { name: string; scope: string; revoked: boolean }>();
  let issued = 0;
  const fake = {
    clientId: CLIENT_ID, secret: SECRET,
    /** Every token request: its address and form, in order. */
    requests: [] as { url: string; form: Record<string, string> }[],
    /** Set to answer every request with this status and body, or 'unreachable' to fail the connection. */
    outage: null as null | 'unreachable' | { status: number; body: Record<string, unknown> },
    /** What Google's consent page does for `name`: the callback path with a code, or with `error`. */
    approve(authorizeUrl: string, name: string, { scope = `openid email ${MAIL} ${CALENDAR}`, verified = true, error }: Approval = {}) {
      const params = new URL(authorizeUrl).searchParams, callback = new URL(params.get('redirect_uri')!);
      if (error) return `${callback.pathname}?${new URLSearchParams({ error, state: params.get('state')! })}`;
      const code = crypto.randomBytes(16).toString('hex');
      codes.set(code, { challenge: params.get('code_challenge')!, redirectUri: params.get('redirect_uri')!, name, scope, verified });
      return `${callback.pathname}?${new URLSearchParams({ code, scope, state: params.get('state')! })}`;
    },
    /** A refresh token for `name`, as a sign-in would have left. */
    grant(name: string, scope = `openid email ${MAIL} ${CALENDAR}`) { return issue(name, scope, true).refresh_token; },
    revoke(name: string) { for (const grant of grants.values()) if (grant.name === name) grant.revoked = true; },
    /** Whether `token` is a live access token Google issued, and for whom. */
    holder(token: string) { return tokens.get(token) ?? null; },
    restore() { oauth.googleFetch = original; },
  };
  const tokens = new Map<string, string>();
  function issue(name: string, scope: string, verified: boolean) {
    const n = ++issued, refresh = `1//g-${n}-${crypto.randomBytes(8).toString('hex')}`, access = `ya29.g-${n}`;
    grants.set(refresh, { name, scope, revoked: false });
    tokens.set(access, name);
    const claims = Buffer.from(JSON.stringify({ sub: String(n), email: name, email_verified: verified })).toString('base64url');
    return { access_token: access, refresh_token: refresh, id_token: `e30.${claims}.sig`, expires_in: 3599, scope, token_type: 'Bearer' };
  }
  const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  oauth.googleFetch = async (url: string, init: RequestInit) => {
    const form = Object.fromEntries(new URLSearchParams(String(init.body)));
    fake.requests.push({ url, form });
    if (fake.outage === 'unreachable') throw new TypeError('fetch failed');
    if (fake.outage) return reply(fake.outage.status, fake.outage.body);
    if (url !== 'https://oauth2.googleapis.com/token') return reply(404, {});
    if (form.client_id !== CLIENT_ID || form.client_secret !== SECRET) return reply(401, { error: 'invalid_client', error_description: 'Unauthorized' });
    if (form.grant_type === 'authorization_code') {
      const code = codes.get(form.code);
      codes.delete(form.code);
      if (!code || code.redirectUri !== form.redirect_uri || crypto.createHash('sha256').update(form.code_verifier || '').digest('base64url') !== code.challenge) {
        return reply(400, { error: 'invalid_grant', error_description: 'Bad Request' });
      }
      return reply(200, issue(code.name, code.scope, code.verified));
    }
    const grant = grants.get(form.refresh_token);
    if (form.grant_type !== 'refresh_token' || !grant || grant.revoked) return reply(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
    const { refresh_token: _none, id_token: _id, ...renewed } = issue(grant.name, grant.scope, true);
    return reply(200, renewed);
  };
  return fake;
}

/** Stores a registration of the fake's client, as an administrator's save does. */
async function registerGoogle(oauth: FixtureValue, extra: Record<string, unknown> = {}) {
  const { encrypt } = require('../../dist/src/security/encryption') as typeof import('../../src/security/encryption');
  await oauth.saveRegistration({ client_id: CLIENT_ID, redirect_origin: 'https://unihub.example.test', secret: encrypt(SECRET),
    changed_at: new Date().toISOString(), changed_by: null, refused_since: null, ...extra });
}

export type GoogleFake = ReturnType<typeof installGoogleFake>;
export type GoogleFakeHelpers = { installGoogleFake: typeof installGoogleFake; registerGoogle: typeof registerGoogle; MAIL: string; CALENDAR: string };
module.exports = { installGoogleFake, registerGoogle, MAIL, CALENDAR };
