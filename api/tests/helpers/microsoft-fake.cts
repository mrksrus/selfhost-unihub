import type { FixtureValue } from './test-types.cts';
const crypto = require('node:crypto') as typeof import('node:crypto');

// A made-up Microsoft identity platform in place of the real one, for the
// real-database tests: the token endpoint with codes (PKCE and the redirect
// address checked, each code once), refresh tokens that rotate while the old
// ones stay valid (as Microsoft's do), revocation, app tokens, and the named
// errors; and Graph's calendars with events, series dates and change keys
// (`graph`). Replaces microsoftFetch on the given microsoft-oauth module.
const CLIENT_ID = '00000000-0000-4000-8000-00000000c1d0';
const SECRET = 'made-up-client-secret';

function installMicrosoftFake(oauth: FixtureValue) {
  const original = oauth.microsoftFetch;
  const codes = new Map<string, { challenge: string; redirectUri: string; name: string }>();
  const graph = graphFake();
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
    graph: graph.state,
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
    const graphCall = new URL(url).pathname.startsWith('/v1.0/');
    const form = Object.fromEntries(new URLSearchParams(String(init.body)));
    if (!graphCall) fake.requests.push(form);
    if (fake.hold) await fake.hold;
    if (fake.outage === 'unreachable') throw new TypeError('fetch failed');
    if (fake.outage) return reply(fake.outage.status, fake.outage.body);
    if (graphCall) return graph.route(new URL(url), init);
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

interface FakeEvent extends Record<string, unknown> {
  id: string; changeKey: string; type: string; start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string };
  instances?: FakeEvent[]; transactionId?: string; singleValueExtendedProperties?: { id: string; value: string }[]; originalStart?: string;
}

// Graph's calendars as the adapter uses them (calendar-graph.ts): times in
// UTC, ids that never change, a change key that changes with every change of
// an event or of one of its dates, 412 for a stale If-Match, 404 for what is gone;
// calendars created and coloured by Outlook's named colours, answered with a
// hexColor of Microsoft's own (HEX), 403 for one shared without edit rights.
const HEX: Record<string, string> = { lightBlue: '#4c8bf5', lightGreen: '#55b04f', lightTeal: '#3fc1b0', lightRed: '#e8484a' };
function graphFake() {
  let n = 0;
  const calendars = new Map<string, { id: string; name: string; canEdit: boolean; owner: { name: string; address: string }; color?: string; hexColor?: string; events: Map<string, FakeEvent> }>();
  const utc = (ms: number) => ({ dateTime: new Date(ms).toISOString().replace('Z', '0000'), timeZone: 'UTC' });
  const touch = (event: FakeEvent) => { event.changeKey = `ck-${++n}`; };
  const state = {
    calendars,
    /** Every Graph request: method, path with query, body and If-Match. */
    requests: [] as { method: string; path: string; body?: Record<string, unknown>; ifMatch: string | null }[],
    /** The next create is stored but its answer never arrives; a function runs just before that. */
    loseNextCreate: false as boolean | (() => void),
    refuseNextCreate: false,
    /** Events the listing leaves out while they can still be read. */
    unlisted: new Set<string>(),
    utc,
    touch,
    calendar(name: string, extra: Partial<{ canEdit: boolean; owner: { name: string; address: string } }> = {}) {
      const id = `cal-${++n}`;
      calendars.set(id, { id, name, canEdit: true, owner: { name: 'Pat', address: 'pat@contoso.example.test' }, ...extra, events: new Map() });
      return id;
    },
    /** A single event, or a series when `dates` are given (each date one hour long unless the event says otherwise). */
    event(calendarId: string, startMs: number, fields: Record<string, unknown> = {}, dates?: number[]) {
      const id = `ev-${++n}`, length = 3600000;
      const event: FakeEvent = { id, changeKey: `ck-${++n}`, type: dates ? 'seriesMaster' : 'singleInstance', subject: 'Event', isAllDay: false,
        start: utc(startMs), end: utc(startMs + length), attendees: [], isOrganizer: true, iCalUId: `ical-${id}`, ...fields };
      if (dates) event.instances = dates.map((ms, index) => ({ ...event, id: `${id}-${index}`, type: 'occurrence', start: utc(ms), end: utc(ms + length), originalStart: new Date(ms).toISOString(), instances: undefined }));
      calendars.get(calendarId)!.events.set(id, event);
      return event;
    },
  };
  const reply = (status: number, body: unknown) => status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const shown = ({ instances: _instances, transactionId: _transaction, ...event }: FakeEvent) => event;
  function find(calendar: { events: Map<string, FakeEvent> }, id: string) {
    for (const master of calendar.events.values()) {
      if (master.id === id) return { event: master, master };
      const instance = master.instances?.find(item => item.id === id);
      if (instance) return { event: instance, master };
    }
    return null;
  }
  async function route(url: URL, init: RequestInit) {
    const method = init.method || 'GET', headers = new Headers(init.headers), ifMatch = headers.get('if-match');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    state.requests.push({ method, path: `${url.pathname}${url.search}`, body, ifMatch });
    if (!/^Bearer at-\d+$/.test(headers.get('authorization') || '')) return reply(401, {});
    if (url.pathname === '/v1.0/me/calendar') {
      const [primary] = calendars.values();
      return reply(200, { id: primary.id, owner: primary.owner });
    }
    if (url.pathname === '/v1.0/me/calendar/calendarPermissions' && method === 'POST') return reply(201, body);
    if (method === 'POST' && /^\/v1\.0\/me\/events\/[^/]+\/(accept|tentativelyAccept|decline)$/.test(url.pathname)) {
      return new Response(null, { status: 202 });
    }
    if (!url.pathname.startsWith('/v1.0/me/calendars')) return reply(404, {});
    const [calendarId, segment, eventId, sub] = url.pathname.slice('/v1.0/me/calendars'.length).split('/').filter(Boolean).map(decodeURIComponent);
    if (!calendarId && method === 'POST') {
      const id = state.calendar(body.name);
      Object.assign(calendars.get(id)!, body.color ? { color: body.color, hexColor: HEX[body.color] ?? '' } : { hexColor: '' });
      return reply(201, { id, name: body.name });
    }
    if (!calendarId) return reply(200, { value: [...calendars.values()].map(({ events: _events, ...calendar }) => calendar) });
    const calendar = calendars.get(calendarId);
    if (!calendar) return reply(404, {});
    if (!segment && method === 'PATCH') {
      if (!calendar.canEdit) return reply(403, { error: { code: 'ErrorAccessDenied' } });
      Object.assign(calendar, { color: body.color, hexColor: HEX[body.color] ?? '' });
      return reply(200, { id: calendar.id, color: calendar.color, hexColor: calendar.hexColor });
    }
    if (!segment) return reply(200, { id: calendar.id, owner: calendar.owner, allowedOnlineMeetingProviders: ['teamsForBusiness'] });
    if (!eventId && method === 'POST') {
      if (!calendar.canEdit) return reply(403, {});
      if (state.refuseNextCreate) { state.refuseNextCreate = false; return reply(403, {}); }
      let event = [...calendar.events.values()].find(item => item.transactionId === body.transactionId);
      if (!event) calendar.events.set((event = { id: `ev-${++n}`, changeKey: `ck-${++n}`, type: 'singleInstance', iCalUId: `ical-${n}`, attendees: [], isOrganizer: true, ...body } as FakeEvent).id, event);
      if (state.loseNextCreate) { const lost = state.loseNextCreate; state.loseNextCreate = false; if (lost !== true) lost(); throw new TypeError('fetch failed'); }
      return reply(201, shown(event));
    }
    if (!eventId) {
      const uid = /ep\/value eq '((?:[^']|'')*)'/.exec(url.searchParams.get('$filter') || '')?.[1].replace(/''/g, "'");
      const events = [...calendar.events.values()].filter(event => uid === undefined ? !state.unlisted.has(event.id) : event.singleValueExtendedProperties?.some(property => property.value === uid));
      return reply(200, { value: events.map(event => ({ id: event.id, changeKey: event.changeKey, type: event.type })) });
    }
    const found = find(calendar, eventId);
    if (!found) return reply(404, {});
    const { event, master } = found;
    if (sub === 'instances') {
      const from = Date.parse(url.searchParams.get('startDateTime')!), to = Date.parse(url.searchParams.get('endDateTime')!);
      return reply(200, { value: (event.instances || []).filter(item => Date.parse(`${item.start.dateTime.slice(0, 19)}Z`) < to && Date.parse(`${item.end.dateTime.slice(0, 19)}Z`) > from).map(shown) });
    }
    if (method === 'GET') return reply(200, shown(event));
    if (ifMatch && ifMatch !== `W/"${event.changeKey}"`) return reply(412, {});
    if (method === 'PATCH') {
      Object.assign(event, body);
      if (event !== master) event.type = 'exception';
      touch(event); touch(master);
      return reply(200, shown(event));
    }
    if (method === 'DELETE') {
      if (event === master) calendar.events.delete(event.id);
      else { master.instances = master.instances!.filter(item => item !== event); touch(master); }
      return reply(204, null);
    }
    return reply(405, {});
  }
  return { state, route };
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
