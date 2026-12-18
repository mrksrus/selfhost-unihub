import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installCalDavFake, insertCalDavAccount, eventIcs, BASE, HOME, WORK, SHARED } = require('./helpers/caldav-fake.cts');

// The calendars of Blair's CalDAV account through the real request handler,
// with an in-memory calendar server: the server's list, a calendar taken out
// (its events and what UniHub added go, after a question naming the number)
// and back in, a calendar created at the server, a colour written through to
// the server and taken from it, and kept as Blair's own where the server
// refuses; and who may do none of it.
test('calendars of an account: in and out, created at the server, colours both ways, and the route rules', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const { ids, clients } = await seedPeople(t, pool);
  const { member: blair, stranger: casey } = clients;
  const userId = ids.member;
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const caldav = require('../dist/src/services/caldav') as FixtureValue;
  const stubbed = ['listCalendars', 'listCalendarObjects', 'fetchCalendarObjects', 'resourceGone', 'getCalendarObject', 'putCalendarObject', 'deleteCalendarObject', 'createCalendar', 'setCalendarColor'];
  const originals = Object.fromEntries(stubbed.map(name => [name, caldav[name]]));
  t.after(() => Object.assign(caldav, originals));
  const server = installCalDavFake(caldav);
  // The fake's two calendars, the ones created at it, and the colours it keeps.
  const created: { href: string; displayName: string; color: string | null }[] = [];
  const colors = new Map<string, string>();
  const listed = caldav.listCalendars;
  caldav.listCalendars = async (args: FixtureValue) => [...await listed(args), ...created.map(item => ({ ...item, url: `${BASE}${item.href}`, ctag: '1', readOnly: false }))]
    .map(item => ({ ...item, color: colors.get(item.href) ?? item.color ?? null }));
  caldav.createCalendar = async ({ homeUrl, name, color }: FixtureValue) => {
    const href = `${new URL(homeUrl).pathname}${crypto.randomUUID()}/`;
    created.push({ href, displayName: name, color });
    return { url: `${BASE}${href}`, href };
  };
  // A read-only calendar's colour is refused, as a server refuses a write there.
  caldav.setCalendarColor = async ({ calendarUrl, color }: FixtureValue) => {
    const href = new URL(calendarUrl).pathname;
    if (href === SHARED) return false;
    colors.set(href, color);
    return true;
  };

  const call = async (client: FixtureValue, method: string, url: string, body?: unknown, status = 200): Promise<FixtureValue> => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const refused = async (client: FixtureValue, method: string, url: string, body?: unknown) => {
    const reply = await client.request(method, url, body);
    return [reply.status, reply.body.code ?? null];
  };
  const query = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const accountId = crypto.randomUUID();
  await insertCalDavAccount(pool, encrypt, userId, accountId);
  const list = `/api/calendar/accounts/${accountId}/calendars`;
  const sync = async () => (await call(blair, 'POST', `/api/calendar/accounts/${accountId}/sync`, {})).result;
  const own = async (id: string) => (await call(blair, 'GET', '/api/calendar/calendars')).calendars.find((item: FixtureValue) => item.id === id);
  const calendarAt = async (href: string) => (await query('SELECT * FROM calendar_calendars WHERE account_id = ? AND external_id = ?', [accountId, href]))[0];
  const start = Date.now() + 2 * 86400000;
  for (const [index, title] of ['Planning', 'Review', 'Lunch'].entries()) server.store(`${WORK}${title.toLowerCase()}.ics`, eventIcs(`${title}@example.test`, title, start + index * 3600000));
  assert.equal((await sync()).ok, true);

  await t.test('the server\'s list, and who reaches it', async () => {
    const answer = await call(blair, 'GET', list);
    const work = await calendarAt(WORK);
    assert.deepEqual([answer.kind, answer.create_refusal], ['caldav', null]);
    assert.deepEqual(answer.calendars.map((item: FixtureValue) => [item.external_id, item.name, item.read_only, item.in_unihub, !!item.calendar_id]),
      [[WORK, 'Work', false, true, true], [SHARED, 'Shared', true, true, true]]);
    assert.equal(answer.calendars[0].calendar_id, work.id);
    // Someone else's account, and someone else's calendar, are not found.
    assert.deepEqual(await refused(casey, 'GET', list), [404, 'CALENDAR_ACCOUNT_NOT_FOUND']);
    assert.deepEqual(await refused(casey, 'PUT', list, { external_id: WORK, in_unihub: false }), [404, 'CALENDAR_ACCOUNT_NOT_FOUND']);
    assert.deepEqual(await refused(casey, 'POST', '/api/calendar/calendars', { account_id: accountId, name: 'Mine' }), [404, null]);
    assert.deepEqual(await refused(casey, 'PUT', `/api/calendar/calendars/${work.id}`, { color: '#112233' }), [404, null]);
    assert.equal(colors.size, 0, 'nothing reached the server');
    // A subscription is one calendar.
    const feed = crypto.randomUUID();
    await pool.execute(`INSERT INTO calendar_accounts (id, user_id, provider, display_name, encrypted_password, is_active) VALUES (?, ?, 'ics', 'Holidays', ?, TRUE)`,
      [feed, userId, encrypt('https://feed.example.test/holidays.ics')]);
    assert.deepEqual(await refused(blair, 'PUT', `/api/calendar/accounts/${feed}/calendars`, { external_id: 'ics', in_unihub: false }), [400, 'CALENDAR_SUBSCRIPTION']);
    assert.deepEqual(await refused(blair, 'POST', '/api/calendar/calendars', { account_id: feed, name: 'More' }), [400, 'CALENDAR_CREATE_REFUSED']);
    assert.equal((await call(blair, 'GET', `/api/calendar/accounts/${feed}/calendars`)).create_refusal, 'A subscription is one calendar.');
    await pool.execute('DELETE FROM calendar_accounts WHERE id = ?', [feed]);
    // Calendar off, and a restore of the calendar section, refuse every route before it acts.
    await call(blair, 'PUT', '/api/modules', { modules: { calendar: { enabled: false } } });
    for (const [method, url, body] of [['GET', list], ['PUT', list, { external_id: WORK, in_unihub: false }]] as const) {
      assert.deepEqual(await refused(blair, method, url, body), [403, 'MODULE_DISABLED'], `${method} ${url}`);
    }
    await call(blair, 'PUT', '/api/modules', { modules: { calendar: { enabled: true } } });
    const restore = crypto.randomUUID();
    await pool.execute("INSERT INTO backup_restore_jobs (id, user_id, status, requested_sections) VALUES (?, ?, 'running', ?)", [restore, userId, JSON.stringify(['calendar'])]);
    for (const [method, url, body] of [['PUT', list, { external_id: WORK, in_unihub: false }], ['POST', '/api/calendar/calendars', { account_id: accountId, name: 'Garden' }],
      ['PUT', `/api/calendar/calendars/${work.id}`, { color: '#112233' }]] as const) {
      assert.deepEqual(await refused(blair, method, url, body), [409, 'RESTORE_IN_PROGRESS'], `${method} ${url}`);
    }
    await pool.execute('DELETE FROM backup_restore_jobs WHERE id = ?', [restore]);
    assert.deepEqual([created.length, colors.size, (await calendarAt(WORK)).id], [0, 0, work.id]);
  });

  await t.test('a calendar taken out loses its events and what UniHub added, after a question with the number; switched on it comes back', async () => {
    const work = await calendarAt(WORK);
    const events = await query('SELECT id, title FROM calendar_events WHERE calendar_id = ? ORDER BY title', [work.id]);
    const [lunch, planning, third] = events;
    await call(blair, 'PUT', `/api/calendar/events/${planning.id}/todo-status`, { todo_status: 'done' });
    await call(blair, 'POST', `/api/calendar/events/${lunch.id}/subtasks`, { title: 'Book a table' });
    await pool.execute("INSERT INTO calendar_event_attendees (user_id, event_id, email, response_status) VALUES (?, ?, 'sam@example.com', 'accepted')", [userId, third.id]);
    const ask = await blair.request('PUT', list, { external_id: WORK, in_unihub: false });
    assert.deepEqual([ask.status, ask.body.code, ask.body.details], [409, 'CALENDAR_OUT_CONFIRM', { events: 3, additions: 3 }]);
    assert.deepEqual(await refused(blair, 'PUT', list, { external_id: WORK, in_unihub: false, confirm: 1 }), [409, 'CALENDAR_OUT_CONFIRM'], 'only the number asked about');
    assert.ok(await calendarAt(WORK), 'nothing removed before the answer');
    assert.deepEqual(await call(blair, 'PUT', list, { external_id: WORK, in_unihub: false, confirm: 3 }), { in_unihub: false, removed_events: 3 });
    assert.equal(await calendarAt(WORK), undefined);
    assert.deepEqual([(await query('SELECT id FROM calendar_events WHERE id IN (?, ?, ?)', events.map(row => row.id))).length,
      (await query('SELECT id FROM calendar_event_subtasks WHERE event_id = ?', [lunch.id])).length], [0, 0]);
    const [{ provider_config: config }] = await query('SELECT provider_config FROM calendar_accounts WHERE id = ?', [accountId]);
    assert.deepEqual((typeof config === 'string' ? JSON.parse(config) : config).leftOut, [WORK]);
    assert.equal(server.remote.objects.size, 3, 'nothing is deleted at the server');
    // A sync leaves it out; the list says so.
    assert.equal((await sync()).ok, true);
    assert.equal(await calendarAt(WORK), undefined);
    assert.deepEqual((await call(blair, 'GET', list)).calendars.map((item: FixtureValue) => [item.external_id, item.in_unihub, item.calendar_id]).find((item: FixtureValue[]) => item[0] === WORK),
      [WORK, false, null]);
    // Back in: with the next sync, its events without what UniHub had added.
    assert.deepEqual(await call(blair, 'PUT', list, { external_id: WORK, in_unihub: true }), { in_unihub: true, removed_events: 0 });
    await sync();
    const back = await calendarAt(WORK);
    assert.deepEqual((await query('SELECT title, todo_status FROM calendar_events WHERE calendar_id = ? ORDER BY title', [back.id])).map(row => [row.title, row.todo_status]),
      [['Lunch', null], ['Planning', null], ['Review', null]]);
    // Nothing of UniHub's own on them: out at once.
    assert.deepEqual(await call(blair, 'PUT', list, { external_id: WORK, in_unihub: false }), { in_unihub: false, removed_events: 3 });
    await call(blair, 'PUT', list, { external_id: WORK, in_unihub: true });
    await sync();
  });

  await t.test('a calendar created at the server is in UniHub at once; colours both ways; a refused one is Blair\'s own', async () => {
    const garden = { account_id: accountId, name: 'Garden club', color: '#a855f7' };
    const made = (await blair.request('POST', '/api/calendar/calendars', garden, { 'Idempotency-Key': 'garden-1' })).body.calendar as FixtureValue;
    // A repeat whose first answer was lost gets the same calendar, not a second one at the server.
    const again = await blair.request('POST', '/api/calendar/calendars', garden, { 'Idempotency-Key': 'garden-1' });
    assert.deepEqual([again.status, (again.body.calendar as FixtureValue)?.id], [200, made.id]);
    assert.deepEqual([created.length, created[0].displayName, created[0].color], [1, 'Garden club', '#a855f7']);
    assert.ok(created[0].href.startsWith(HOME), 'in the account\'s calendar home');
    assert.deepEqual([made.external_id, made.name, made.color], [created[0].href, 'Garden club', '#a855f7']);

    // Written to the server first, then here; a change at the server arrives with the sync.
    const work = await calendarAt(WORK);
    await call(blair, 'PUT', `/api/calendar/calendars/${work.id}`, { color: '#22C55E' });
    assert.equal(colors.get(WORK), '#22c55e');
    const green = await own(work.id);
    assert.deepEqual([green.color, green.color_kept, green.own_color, green.color_choices], ['#22c55e', 'provider', false, null]);
    colors.set(WORK, '#ef4444');
    await sync();
    assert.equal((await own(work.id)).color, '#ef4444');
    const [event] = (await call(blair, 'GET', `/api/calendar/events?calendar_ids=${work.id}`)).events;
    assert.equal(event.color, '#ef4444', 'its events follow');

    // Refused at the server: Blair's own, which no sync takes; then the server's again.
    const shared = await calendarAt(SHARED);
    await call(blair, 'PUT', `/api/calendar/calendars/${shared.id}`, { color: '#0ea5e9' });
    colors.set(SHARED, '#64748b');
    await sync();
    const kept = await own(shared.id);
    assert.deepEqual([kept.color, kept.color_kept, kept.own_color], ['#0ea5e9', 'unihub', true]);
    await call(blair, 'PUT', `/api/calendar/calendars/${shared.id}`, { color: null });
    const server2 = await own(shared.id);
    assert.deepEqual([server2.color, server2.color_kept, server2.own_color], ['#64748b', 'provider', false]);
    assert.deepEqual(await refused(blair, 'PUT', `/api/calendar/calendars/${work.id}`, { color: 'green' }), [400, 'CALENDAR_COLOR_INVALID']);
  });
});
