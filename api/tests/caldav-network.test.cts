import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { EventEmitter } = (require('node:events') as typeof import('node:events'));
const { PassThrough } = (require('node:stream') as typeof import('node:stream'));
const https: FixtureValue = (require('node:https') as typeof import('node:https'));
const dns = (require('node:dns') as typeof import('node:dns')).promises;
const { davRequest, MAX_DAV_RESPONSE_BYTES } = require('../dist/src/security/caldav-transport') as typeof import('../src/security/caldav-transport');
const { discoverCalDavCalendars, validateDavUrlPolicy, fetchIcsFeed, getTagContent, createCalendar, setCalendarColor, MAX_ICS_FEED_BYTES } = require('../dist/src/services/caldav') as typeof import('../src/services/caldav');

const origin = 'https://calendar.example';
const credentials = { username: 'fixture-user', password: 'fixture-secret' };
const publicAddress = '93.184.216.34';

function installDavFixture(t: import('node:test').TestContext, responses: FixtureValue) {
  const calls: FixtureValue[] = [];
  t.mock.method(dns, 'lookup', async () => [{ address: publicAddress, family: 4 }]);
  t.mock.method(https, 'request', (options: FixtureValue, onResponse: FixtureValue) => {
    const request: FixtureValue = new EventEmitter();
    request.destroy = () => {};
    request.end = (body: FixtureValue) => {
      calls.push({ ...options, body });
      const fixture = responses[calls.length - 1];
      assert.ok(fixture, `Unexpected outgoing request ${calls.length}`);
      queueMicrotask(() => {
        const response: FixtureValue = new PassThrough();
        response.statusCode = fixture.status || 207;
        response.headers = fixture.headers || {};
        onResponse(response);
        if (!response.destroyed) {
          for (const chunk of fixture.chunks || [Buffer.from(fixture.text || '')]) response.write(chunk);
          response.end();
        }
      });
    };
    return request;
  });
  return calls;
}

test('CalDAV follows legitimate same-origin HTTPS redirects with checked IP, Host and TLS name', async t => {
  const calls = installDavFixture(t, [
    { status: 302, headers: { location: '/dav/' } }, { text: '<ok />' },
  ]);
  const result = await davRequest(`${origin}/.well-known/caldav`, { ...credentials, body: '<propfind />' });
  assert.equal(result.url, `${origin}/dav/`);
  assert.equal(result.text, '<ok />');
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.hostname, publicAddress);
    assert.equal(call.servername, 'calendar.example');
    assert.equal(call.headers.Host, 'calendar.example');
    assert.equal(call.rejectUnauthorized, true);
    assert.equal(call.agent, false);
    assert.equal(call.method, 'PROPFIND');
    assert.equal(call.body, '<propfind />');
    assert.ok(call.signal);
  }
});

test('CalDAV refuses private/mapped initial endpoints and HTTP before creating a request', async t => {
  const calls = installDavFixture(t, []);
  for (const url of ['http://calendar.example/', 'https://127.0.0.1/', 'https://[::ffff:7f00:1]/']) {
    await assert.rejects(davRequest(url, credentials), /HTTPS|non-public/);
    assert.equal((await validateDavUrlPolicy(url)).status, 400);
  }
  assert.equal(calls.length, 0);
});

test('CalDAV does not forward credentials across redirects, including private and downgraded targets', async t => {
  for (const destination of ['https://attacker.example/', 'https://127.0.0.1/', 'http://calendar.example/']) {
    const calls = installDavFixture(t, [{ status: 307, headers: { location: destination } }]);
    await assert.rejects(davRequest(`${origin}/start`, credentials), /different server origin|HTTPS/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers.Host, 'calendar.example');
    t.mock.restoreAll();
  }
});

test('a sign-in\'s token is sent as Bearer inside its scope, never across a redirect, and never answered with Digest', async t => {
  let asked = 0;
  const bearer = async () => `token-${++asked}`;
  const calls = installDavFixture(t, [{ status: 302, headers: { location: '/dav/' } }, { text: '<ok />' }]);
  await davRequest(`${origin}/start`, { bearer, credentialOrigin: origin, body: '<propfind />' });
  assert.deepEqual(calls.map(call => call.headers.Authorization), ['Bearer token-1', 'Bearer token-1']);
  t.mock.restoreAll();

  const away = installDavFixture(t, [{ status: 307, headers: { location: 'https://attacker.example/' } }]);
  await assert.rejects(davRequest(`${origin}/start`, { bearer, credentialOrigin: origin }), /different server origin/);
  assert.equal(away.length, 1);
  await assert.rejects(davRequest('https://attacker.example/', { bearer, credentialOrigin: origin }), /different server origin/);
  assert.equal(away.length, 1, 'an address outside the scope is refused before the token is read');
  t.mock.restoreAll();

  const digest = installDavFixture(t, [{ status: 401, headers: { 'www-authenticate': 'Digest realm="dav", nonce="n1", qop="auth"' } }]);
  await assert.rejects(davRequest(`${origin}/start`, { bearer, credentialOrigin: origin }), (error: FixtureValue) => error.status === 401);
  assert.deepEqual(digest.map(call => call.headers.Authorization), ['Bearer token-3']);
});

test('CalDAV resolves every redirect hop and blocks DNS rebinding before the next connection', async t => {
  const calls = installDavFixture(t, [{ status: 302, headers: { location: '/next' } }]);
  let lookups = 0;
  t.mock.method(dns, 'lookup', async () => [{ address: ++lookups === 1 ? publicAddress : '192.168.1.1', family: 4 }]);
  await assert.rejects(davRequest(`${origin}/start`, credentials), /non-public/);
  assert.equal(lookups, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hostname, publicAddress);
});

test('CalDAV limits redirect loops and response bytes (headers and streamed bodies)', async t => {
  let calls = installDavFixture(t, Array.from({ length: 6 }, () => ({ status: 302, headers: { location: '/loop' } })));
  await assert.rejects(davRequest(`${origin}/loop`, credentials), /redirect limit/);
  assert.equal(calls.length, 6);
  t.mock.restoreAll();
  calls = installDavFixture(t, [{ headers: { 'content-length': MAX_DAV_RESPONSE_BYTES + 1 } }]);
  await assert.rejects(davRequest(`${origin}/large`, credentials), /16 MiB/);
  assert.equal(calls.length, 1);
  t.mock.restoreAll();
  installDavFixture(t, [{ chunks: [Buffer.alloc(MAX_DAV_RESPONSE_BYTES), Buffer.from('x')] }]);
  await assert.rejects(davRequest(`${origin}/large`, credentials), /16 MiB/);
});

test('a calendar subscription has its own, smaller byte budget', async t => {
  const feed = (size: number) => [Buffer.from('BEGIN:VCALENDAR\r\n'), Buffer.alloc(size - 17, 'x')];
  installDavFixture(t, [{ status: 200, chunks: feed(MAX_ICS_FEED_BYTES + 1) }]);
  await assert.rejects(fetchIcsFeed({ url: `${origin}/feed.ics` }), (error: FixtureValue) => error.code === 'ICS_TOO_LARGE' && error.status === 422);
  t.mock.restoreAll();
  installDavFixture(t, [{ status: 200, chunks: feed(MAX_ICS_FEED_BYTES) }]);
  assert.equal((await fetchIcsFeed({ url: `${origin}/feed.ics` }) as FixtureValue).text.length, MAX_ICS_FEED_BYTES);
});

test('discovery never sends credentials to a server named by an untrusted principal/home/calendar href', async t => {
  for (const responses of [
    [{ text: '<current-user-principal><href>https://attacker.example/principal</href></current-user-principal>' }],
    [{ text: '<calendar-home-set><href>https://attacker.example/home</href></calendar-home-set>' }],
    [{ text: '<calendar-home-set><href>/home</href></calendar-home-set>' },
      { text: '<response><href>https://attacker.example/calendar</href><resourcetype><calendar /></resourcetype></response>' }],
  ] as const) {
    const calls = installDavFixture(t, responses);
    await assert.rejects(discoverCalDavCalendars({ discoveryUrl: `${origin}/discovery`, ...credentials }), /different server origin/);
    assert.equal(calls.length, responses.length);
    assert.ok(calls.every(call => call.headers.Host === 'calendar.example'));
    t.mock.restoreAll();
  }
});

test('same-origin principal, home and calendar discovery continues to work', async t => {
  const calls = installDavFixture(t, [
    { text: '<current-user-principal><href>/principal</href></current-user-principal>' },
    { text: '<calendar-home-set><href>/home/</href></calendar-home-set>' },
    { text: '<response><href>/home/personal/</href><displayname>Personal</displayname><resourcetype><calendar /></resourcetype></response>' },
  ]);
  const result = await discoverCalDavCalendars({ discoveryUrl: `${origin}/discovery`, ...credentials });
  assert.equal(result.baseUrl, `${origin}/home/`);
  assert.equal(result.calendars[0].url, `${origin}/home/personal/`);
  assert.equal(result.calendars[0].displayName, 'Personal');
  assert.deepEqual(calls.map(call => call.path), ['/discovery', '/principal', '/home/']);
});

test('a calendar is made in the home with its name and colour; a server that refuses says so', async t => {
  const calls = installDavFixture(t, [{ status: 201 }, { status: 403 }]);
  const scope = { credentialScope: origin };
  const made = await createCalendar({ homeUrl: `${origin}/home`, name: 'Garden & <club>', color: '#a855f7', ...credentials, ...scope });
  assert.match(made.href, /^\/home\/[0-9a-f-]{36}\/$/);
  assert.equal(calls[0].method, 'MKCALENDAR');
  assert.match(calls[0].body, /<d:displayname>Garden &amp; &lt;club&gt;<\/d:displayname>.*<c:comp name="VEVENT"\/>.*<ic:calendar-color>#a855f7<\/ic:calendar-color>/s);
  await assert.rejects(createCalendar({ homeUrl: `${origin}/home/`, name: 'More', ...credentials, ...scope }), { status: 403, code: 'CALENDAR_CREATE_REFUSED' });
});

test('a colour is taken when the server answers success for it, refused otherwise', async t => {
  const propstat = (status: string) => `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/home/work/</d:href><d:propstat><d:prop><x:calendar-color xmlns:x="http://apple.com/ns/ical/"/></d:prop><d:status>HTTP/1.1 ${status}</d:status></d:propstat></d:response></d:multistatus>`;
  const calls = installDavFixture(t, [{ text: propstat('200 OK') }, { text: propstat('403 Forbidden') }, { status: 405 }]);
  const write = () => setCalendarColor({ calendarUrl: `${origin}/home/work/`, color: '#22c55e', ...credentials, credentialScope: origin });
  assert.deepEqual([await write(), await write(), await write()], [true, false, false]);
  assert.equal(calls[0].method, 'PROPPATCH');
  assert.match(calls[0].body, /<d:set><d:prop><ic:calendar-color>#22c55e<\/ic:calendar-color><\/d:prop><\/d:set>/);
});

test('an answer that opens tags without closing them is read at once; a normal answer as before', async t => {
  const wellFormed = '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/">'
    + '<d:response xmlns:x="urn:example"><d:href>/cal/work/</d:href>'
    + '<d:propstat><d:prop><d:displayname><![CDATA[Work & play]]></d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype>'
    + '<cs:getctag>ctag-1</cs:getctag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>'
    + '<d:propstat><d:prop><ic:calendar-color>#ff0000</ic:calendar-color></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>'
    + '</d:response></d:multistatus>';
  installDavFixture(t, [{ text: `<d:multistatus xmlns:d="DAV:">${'<d:response>'.repeat(256 * 1024 / 12)}` }, { text: wellFormed }]);
  const started = performance.now();
  await assert.rejects(discoverCalDavCalendars({ discoveryUrl: `${origin}/discovery`, ...credentials }), { code: 'CALDAV_NO_CALENDAR_HOME' });
  // Exchange reads its answer code from the whole answer with the same reader.
  assert.equal(getTagContent('<m:ResponseCode>'.repeat(256 * 1024 / 16), 'ResponseCode'), null);
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`);

  const result = await discoverCalDavCalendars({ discoveryUrl: `${origin}/cal/work/`, ...credentials });
  assert.deepEqual(result.calendars, [{ href: '/cal/work/', url: `${origin}/cal/work/`, displayName: 'Work & play', ctag: 'ctag-1', color: null, readOnly: false }]);
});

test('a stopped account signal aborts a CalDAV request before it is sent and while it waits', async t => {
  const stopped = new AbortController();
  stopped.abort();
  const calls = installDavFixture(t, []);
  await assert.rejects(davRequest(`${origin}/dav/`, { ...credentials, signal: stopped.signal }));
  assert.equal(calls.length, 0, 'Nothing is sent once the account work was stopped');

  // Like node:https, the request is torn down when its signal aborts.
  let destroyed = false;
  https.request.mock.mockImplementation((options: FixtureValue) => {
    const request: FixtureValue = new EventEmitter();
    request.destroy = (error: FixtureValue) => { destroyed = true; queueMicrotask(() => request.emit('error', error || new Error('destroyed'))); };
    request.end = () => {};
    options.signal.addEventListener('abort', () => request.destroy(new Error('The operation was aborted')), { once: true });
    return request;
  });
  const running = new AbortController();
  const pending = davRequest(`${origin}/dav/`, { ...credentials, signal: running.signal });
  await new Promise(resolve => setImmediate(resolve));
  running.abort();
  await assert.rejects(pending);
  assert.equal(destroyed, true, 'The open request is torn down');
});

test('a stopped account signal lets a sent CalDAV write finish but sends no further request', async t => {
  const calls = installDavFixture(t, []);
  let respond: FixtureValue;
  https.request.mock.mockImplementation((options: FixtureValue, onResponse: FixtureValue) => {
    const request: FixtureValue = new EventEmitter();
    request.destroy = () => { request.destroyed = true; };
    request.end = (body: FixtureValue) => {
      calls.push({ ...options, body });
      respond = () => {
        const response: FixtureValue = new PassThrough();
        response.statusCode = 201;
        response.headers = { etag: '"new"' };
        onResponse(response);
        response.end();
      };
    };
    options.signal.addEventListener('abort', () => request.destroy(), { once: true });
    return request;
  });
  const running = new AbortController();
  const options = { ...credentials, method: 'PUT', body: 'BEGIN:VCALENDAR', contentType: 'text/calendar', accept: '*/*', signal: running.signal };
  const pending = davRequest(`${origin}/dav/cal/event.ics`, options);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1, 'The write was sent');
  running.abort();
  assert.equal(calls[0].signal.aborted, false, 'The sent write is not torn down');
  respond();
  assert.equal((await pending).status, 201, "The server's answer is still read");
  await assert.rejects(davRequest(`${origin}/dav/cal/event.ics`, options));
  assert.equal(calls.length, 1, 'Nothing more is sent once the account work was stopped');
});
