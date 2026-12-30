import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installSqlHooks, deadlock } = require('./helpers/sql-hooks.cts');

// A calendar's change of owner through the real request handler with the
// shared people: Blair offers her calendar to Alex, who declines and then
// accepts; Alex as manager of Support hands over at once only a calendar
// Support reads; administrators hand over and archive (an administrator's
// calendar only the installation owner); and the deprovision choices
// before Deactivate and Delete, each one call of the administrator's route;
// and who deletes their own account leaves what they share to the organisation.
test('calendar ownership: offers, a manager\'s hand-over, the administrator\'s hand-over and archive, deprovision', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const hooks = installSqlHooks(pool as FixtureValue);
  const { ids, groups, clients, api, password } = await seedPeople(t, pool);
  const { admin: ada, manager: alex, member: blair, stranger: casey } = clients;
  type Client = typeof alex;
  const call = async (client: Client, method: string, url: string, body?: unknown, status = 200): Promise<FixtureValue> => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const refused = async (client: Client, method: string, url: string, body?: unknown) => {
    const reply = await client.request(method, url, body);
    return [reply.status, reply.body.code ?? null];
  };
  const rows = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const row = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0];
  const owners = async (calendarId: string) => [...new Set((await rows(`SELECT user_id FROM calendar_calendars WHERE id = ?
    UNION ALL SELECT user_id FROM calendar_events WHERE calendar_id = ?
    UNION ALL SELECT s.user_id FROM calendar_event_subtasks s JOIN calendar_events e ON e.id = s.event_id WHERE e.calendar_id = ?
    UNION ALL SELECT user_id FROM bin_items WHERE calendar_id = ?`, [calendarId, calendarId, calendarId, calendarId])).map(found => found.user_id))];
  const grants = async (calendarId: string) => (await rows("SELECT principal_id, permission FROM grants WHERE resource_kind = 'calendar' AND resource_id = ? ORDER BY permission, principal_id",
    [calendarId])).map(found => [found.principal_id, found.permission]).sort((a, b) => `${a[1]}${a[0]}`.localeCompare(`${b[1]}${b[0]}`));
  const notices = async (userId: string) => (await rows("SELECT payload FROM notification_events WHERE kind = 'calendar-ownership' AND user_id = ? ORDER BY created_at",
    [userId])).map(found => { const payload = typeof found.payload === 'string' ? JSON.parse(found.payload) : found.payload; return `${payload.title}: ${payload.body}`; });
  const ev = (id: string, rest = '') => `/api/calendar/events/${id}${rest}`;
  const hand = (id: string) => `/api/calendar/calendars/${id}/hand-over`;
  const adminHand = (id: string) => `/api/admin/calendars/${id}/hand-over`;

  // A second administrator, who is not the installation owner.
  const ariId = crypto.randomUUID();
  await pool.execute("INSERT INTO users (id, email, password_hash, full_name, role, email_verified) SELECT ?, 'ari.admin@example.test', password_hash, 'Ari Admin', 'admin', TRUE FROM users WHERE id = ?",
    [ariId, ids.member]);
  const signIn = async (email: string) => {
    const client = api.client();
    await call(client, 'POST', '/api/auth/signin', { email, password, device: { key: crypto.randomBytes(32).toString('base64url'), kind: 'web' } });
    return client;
  };
  const ari = await signIn('ari.admin@example.test');
  for (const [name, client] of [['alex', alex], ['blair', blair]] as const) {
    const ecdh = crypto.createECDH('prime256v1');
    await call(client, 'POST', '/api/notifications/subscription', { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/ownership-${name}`,
      keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
  }

  const accountOf = async (client: Client) => (await call(client, 'GET', '/api/calendar/calendars')).calendars[0].account_id;
  const blairAccount = await accountOf(blair);
  const blairDefault = (await call(blair, 'GET', '/api/calendar/calendars')).calendars[0].id;
  const alexAccount = await accountOf(alex);
  const newCalendar = async (client: Client, account: string, name: string, shares: [FixtureValue, string][] = []) => {
    const created = (await call(client, 'POST', '/api/calendar/calendars', { account_id: account, name })).calendar;
    for (const [principal, permission] of shares) await call(client, 'PUT', `/api/calendar/calendars/${created.id}/shares`, { principal, permission });
    const event = (await call(client, 'POST', '/api/calendar/events', { title: `${name} meeting`, start_time: '2031-05-06T09:00:00Z', end_time: '2031-05-06T10:00:00Z',
      calendar_id: created.id, reminders: [15] })).event;
    await call(client, 'POST', ev(event.id, '/subtasks'), { title: `${name} point` });
    const old = (await call(client, 'POST', '/api/calendar/events', { title: `${name} old`, is_todo_only: true, calendar_id: created.id })).event;
    await call(client, 'DELETE', ev(old.id));
    return { id: String(created.id), event: String(event.id) };
  };
  const support = { kind: 'group', id: groups.support };
  const alexPrincipal = { kind: 'user', id: ids.manager };

  // ── Blair offers her calendar to Alex: declined and withdrawn change nothing, accepted moves every row ──
  const team = await newCalendar(blair, blairAccount, 'Team', [[support, 'read'], [alexPrincipal, 'edit']]);
  await call(blair, 'PUT', `/api/settings/values/calendars/${team.id}`, { values: { notify_enabled: false } });
  await call(alex, 'PUT', ev(team.event), { reminders: [5] });
  assert.deepEqual(await refused(blair, 'POST', hand(team.id), { to: ids.stranger }), [403, 'SHARE_OUT_OF_REACH']);
  assert.deepEqual(await refused(blair, 'POST', hand(team.id), { to: ids.revoked }), [403, 'SHARE_OUT_OF_REACH']);
  assert.deepEqual(await refused(blair, 'POST', hand(team.id), { to: ids.member }), [400, 'OFFER_INVALID']);
  assert.deepEqual(await refused(casey, 'POST', hand(team.id), { to: ids.stranger }), [404, 'CALENDAR_NOT_FOUND']);
  const offered = (await call(blair, 'POST', hand(team.id), { to: ids.manager })).offer;
  assert.deepEqual([offered.to.id, offered.by.id], [ids.manager, ids.member]);
  assert.deepEqual((await call(alex, 'GET', '/api/calendar/calendars')).calendars.find((found: FixtureValue) => found.id === team.id).offer.to.id, ids.manager);
  assert.deepEqual(await notices(ids.manager), ['Calendar offered to you: Blair Member offers you Team']);
  assert.deepEqual(await refused(blair, 'POST', hand(team.id), { to: ids.admin }), [409, 'OFFER_PENDING']);
  assert.deepEqual(await refused(casey, 'POST', `${hand(team.id)}/accept`), [404, 'OFFER_NOT_FOUND']);
  assert.deepEqual(await refused(casey, 'DELETE', hand(team.id)), [404, 'OFFER_NOT_FOUND']);
  assert.deepEqual(await call(alex, 'DELETE', hand(team.id)), { withdrawn: true }, 'Alex declines');
  await call(blair, 'POST', hand(team.id), { to: ids.manager });
  await call(blair, 'DELETE', hand(team.id));
  assert.deepEqual(await refused(alex, 'POST', `${hand(team.id)}/accept`), [404, 'OFFER_NOT_FOUND'], 'a withdrawn offer cannot be accepted');
  assert.deepEqual([await owners(team.id), (await row('SELECT offer_to FROM calendar_calendars WHERE id = ?', [team.id])).offer_to], [[ids.member], null]);

  // An offer of a calendar no share reaches: the recipient's list carries it for the offer alone.
  const solo = await newCalendar(blair, blairAccount, 'Solo');
  const listedFor = async (client: Client) => (await call(client, 'GET', '/api/calendar/calendars')).calendars.find((found: FixtureValue) => found.id === solo.id);
  await call(blair, 'POST', hand(solo.id), { to: ids.manager });
  const offeredSolo = await listedFor(alex);
  assert.deepEqual([offeredSolo.name, offeredSolo.permission, offeredSolo.offer.to.id, offeredSolo.offer.by.id], ['Solo', 'freebusy', ids.manager, ids.member]);
  assert.deepEqual([(await alex.request('GET', ev(solo.event))).status, (await call(alex, 'GET', '/api/calendar/events')).events.some((found: FixtureValue) => found.calendar_id === solo.id),
    await listedFor(casey)], [404, false, undefined], 'its events stay unread, and nobody else lists it');
  await call(alex, 'DELETE', hand(solo.id));
  assert.equal(await listedFor(alex), undefined, 'declined: gone from his list');

  const tomorrow = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1, 9));
  const daily = (await call(blair, 'POST', '/api/calendar/events', { title: 'Daily', start_time: tomorrow.toISOString(), end_time: new Date(tomorrow.getTime() + 1800000).toISOString(),
    calendar_id: team.id, reminders: [30], repeat: { freq: 'DAILY', count: 2 }, time_zone: 'UTC' })).event;
  await call(blair, 'POST', hand(team.id), { to: ids.manager });
  assert.deepEqual(await call(alex, 'POST', `${hand(team.id)}/accept`), { calendar_id: team.id });
  // The series' dates made after the hand-over carry Blair's reminders too.
  await call(alex, 'PUT', ev(daily.id), { repeat: { freq: 'DAILY', count: 4 }, time_zone: 'UTC' });
  const dailyDates = (await call(blair, 'GET', `/api/calendar/events?calendar_ids=${team.id}&range_start=2000-01-01T00:00:00Z&range_end=2100-01-01T00:00:00Z`)).events
    .filter((found: FixtureValue) => found.title === 'Daily');
  assert.deepEqual(dailyDates.map((found: FixtureValue) => found.reminders), [[30], [30], [30], [30]]);
  assert.deepEqual(await owners(team.id), [ids.manager], 'the calendar, its events, points and bin items are Alex\'s');
  assert.equal((await row('SELECT account_id FROM calendar_calendars WHERE id = ?', [team.id])).account_id, alexAccount);
  assert.deepEqual((await rows('SELECT user_id FROM calendar_settings WHERE calendar_id = ?', [team.id])).map(found => found.user_id), [ids.manager]);
  assert.deepEqual(await grants(team.id), [[ids.member, 'edit'], [groups.support, 'read']], 'Blair keeps edit, Support keeps read, Alex\'s share went');
  assert.deepEqual([(await call(blair, 'GET', ev(team.event))).event.reminders, (await call(alex, 'GET', ev(team.event))).event.reminders], [[15], [5]],
    'both keep their reminders');
  assert.deepEqual(await notices(ids.member), ['Calendar handed over: Team now belongs to Alex Manager']);
  assert.equal((await call(blair, 'PUT', ev(team.event), { title: 'Team meeting 2031' })).event.title, 'Team meeting 2031', 'Blair edits');

  // ── Alex as manager of Support hands over at once only a calendar Support reads, never an administrator's ──
  const rota = await newCalendar(blair, blairAccount, 'Rota', [[support, 'read']]);
  const direct = await newCalendar(blair, blairAccount, 'Direct', [[alexPrincipal, 'read']]);
  const busy = await newCalendar(blair, blairAccount, 'Busy', [[support, 'freebusy']]);
  const ariAccount = await accountOf(ari);
  const ariCalendar = await newCalendar(ari, ariAccount, 'Ari', [[support, 'edit']]);
  for (const id of [direct.id, busy.id, ariCalendar.id]) assert.deepEqual(await refused(alex, 'POST', hand(id), { to: ids.manager, now: true }), [403, 'CALENDAR_FORBIDDEN']);
  assert.deepEqual(await refused(alex, 'POST', hand(blairDefault), { to: ids.manager, now: true }),
    [404, 'CALENDAR_NOT_FOUND'], 'a calendar not shared with him');
  assert.deepEqual(await refused(alex, 'POST', hand(rota.id), { to: ids.stranger, now: true }), [403, 'CALENDAR_FORBIDDEN'], 'only to a member of Support');
  // Two events of Blair's lie in the bin meanwhile, one of them repeating.
  const toBin = async (title: string, body: object, scope = '') => (await call(blair, 'DELETE', ev((await call(blair, 'POST', '/api/calendar/events', { title, start_time: tomorrow.toISOString(),
    end_time: new Date(tomorrow.getTime() + 1800000).toISOString(), calendar_id: rota.id, ...body })).event.id, scope))).bin_item_ids[0];
  const [oneInBin, seriesInBin] = [await toBin('Binned once', { reminders: [20] }), await toBin('Binned daily', { reminders: [30], repeat: { freq: 'DAILY', count: 2 }, time_zone: 'UTC' }, '?scope=series')];
  assert.deepEqual(await call(alex, 'POST', hand(rota.id), { to: ids.manager, now: true }), { offer: null });
  // Back from the bin, their reminders are still Blair's, also on dates made later, and Alex, the owner now, has none of them.
  const [once, first] = [await call(alex, 'POST', `/api/bin/${oneInBin}/restore`, {}), await call(blair, 'POST', `/api/bin/${seriesInBin}/restore`, {})].map(answer => answer.restored[0].item_id);
  await call(alex, 'PUT', ev(first), { repeat: { freq: 'DAILY', count: 3 }, time_zone: 'UTC' });
  const remindersFor = async (client: Client, id: string) => (await call(client, 'GET', ev(id))).event.reminders ?? [];
  const daysOf = (await rows("SELECT id FROM calendar_events WHERE title = 'Binned daily' ORDER BY start_time")).map(found => String(found.id));
  for (const [id, minutes] of [[once, 20], ...daysOf.map(id => [id, 30])] as [string, number][]) assert.deepEqual([await remindersFor(blair, id), await remindersFor(alex, id)], [[minutes], []]);
  assert.equal(daysOf.length, 3);
  assert.deepEqual([await owners(rota.id), await grants(rota.id)], [[ids.manager], [[ids.member, 'edit'], [groups.support, 'read']]]);
  assert.ok(await row("SELECT 1 FROM audit_log WHERE action = 'calendar.handed_over' AND actor_id = ? AND target_user_id = ?", [ids.manager, ids.member]));
  assert.ok((await notices(ids.member)).includes('Calendar handed over: Rota now belongs to Alex Manager'));

  // ── Administrators: the password, the list, an administrator's calendar only for the owner ──
  assert.equal((await casey.request('POST', adminHand(team.id), { to: 'organisation', current_password: password })).status, 403);
  assert.deepEqual(await refused(ari, 'POST', adminHand(team.id), { to: 'organisation' }), [400, 'ADMIN_PASSWORD_REQUIRED']);
  assert.deepEqual(await refused(ari, 'POST', adminHand(blairDefault), { to: 'organisation', current_password: password }),
    [404, 'CALENDAR_NOT_FOUND'], 'an unshared calendar is not on the list');
  const adaAccount = await accountOf(ada);
  const adaCalendar = await newCalendar(ada, adaAccount, 'Ada', [[support, 'read']]);
  assert.deepEqual(await refused(ari, 'PUT', `/api/admin/calendars/${adaCalendar.id}/archive`, { archived: true, current_password: password }), [403, 'ADMINS_OWNER_ONLY']);
  assert.ok((await call(ada, 'PUT', `/api/admin/calendars/${ariCalendar.id}/archive`, { archived: true, current_password: password })).calendar.archived_at);
  await call(ada, 'PUT', `/api/admin/calendars/${ariCalendar.id}/archive`, { archived: false, current_password: password });

  // ── An archived calendar: every write refused, the owner's too; reads go on ──
  const archived = (await call(ari, 'PUT', `/api/admin/calendars/${team.id}/archive`, { archived: true, current_password: password })).calendar;
  assert.ok(archived.archived_at);
  assert.ok((await notices(ids.manager)).includes('Calendar archived: Team is read-only now'));
  const alexDefault = (await call(alex, 'GET', '/api/calendar/calendars')).calendars.find((found: FixtureValue) => found.user_id === ids.manager && found.id !== team.id && found.id !== rota.id).id;
  const alexOwn = (await call(alex, 'POST', '/api/calendar/events', { title: 'Own', start_time: '2031-05-07T09:00:00Z', end_time: '2031-05-07T10:00:00Z', calendar_id: alexDefault })).event;
  // With a second account, the one holding the archived calendar is not his last.
  const spare = (await call(alex, 'POST', '/api/calendar/accounts', { provider: 'local', display_name: 'Spare' })).account.id;
  for (const [client, method, url, body] of [
    [alex, 'PUT', ev(team.event), { title: 'Archived' }], [blair, 'PUT', ev(team.event), { title: 'Archived' }], [alex, 'POST', ev(team.event, '/subtasks'), { title: 'Archived' }],
    [alex, 'DELETE', ev(team.event)], [alex, 'PUT', `/api/calendar/calendars/${team.id}/shares`, { principal: { kind: 'user', id: ids.member }, permission: null }],
    [alex, 'POST', hand(team.id), { to: ids.member }], [alex, 'PUT', ev(team.event, '/rsvp'), { response_status: 'accepted', email: 'alex@example.test' }],
    [alex, 'PUT', ev(team.event), { calendar_id: alexDefault }], [alex, 'POST', ev(team.event, '/move'), { calendar_id: alexDefault }],
    [alex, 'POST', ev(alexOwn.id, '/move'), { calendar_id: team.id }], [alex, 'DELETE', `/api/calendar/calendars/${team.id}`],
    [alex, 'DELETE', `/api/calendar/accounts/${alexAccount}`], [alex, 'POST', '/api/settings/clear-calendar'],
    [alex, 'PUT', `/api/calendar/calendars/${team.id}`, { name: 'Team', is_visible: false }],
  ] as const) {
    assert.deepEqual(await refused(client, method, url, body), [403, 'CALENDAR_FORBIDDEN'], `archived: ${method} ${url}`);
  }
  assert.equal((await call(blair, 'GET', ev(team.event))).event.title, 'Team meeting 2031', 'reads go on');
  assert.equal((await call(alex, 'PUT', `/api/calendar/calendars/${team.id}`, { name: 'Team', color: '#0f766e' })).calendar.color, '#0f766e', 'the owner still names and colours it');
  assert.equal((await call(alex, 'GET', ev(alexOwn.id))).event.calendar_id, alexDefault);
  // The last calendar of an account stays: the refusal names deleting the account only where that is possible (Casey has one local account).
  const spareCalendar = (await call(alex, 'POST', '/api/calendar/calendars', { account_id: spare, name: 'Spare' })).calendar;
  for (const own of (await call(alex, 'GET', '/api/calendar/calendars')).calendars.filter((item: FixtureValue) => item.account_id === spare && item.id !== spareCalendar.id)) await call(alex, 'DELETE', `/api/calendar/calendars/${own.id}`);
  const [caseys] = (await call(casey, 'GET', '/api/calendar/calendars')).calendars.filter((item: FixtureValue) => item.user_id === ids.stranger);
  const lastOne = async (client: Client, id: string) => (await client.request('DELETE', `/api/calendar/calendars/${id}`)).body.error;
  assert.deepEqual([await lastOne(alex, spareCalendar.id), await lastOne(casey, caseys.id)],
    ['Cannot delete the last calendar in this account. Delete the account instead.', 'Your last UniHub calendar cannot be deleted. Untick it to hide it.']);
  await call(alex, 'DELETE', `/api/calendar/accounts/${spare}`);
  await call(ari, 'PUT', `/api/admin/calendars/${team.id}/archive`, { archived: false, current_password: password });
  await call(alex, 'PUT', ev(team.event), { title: 'Team meeting' });
  assert.deepEqual((await rows("SELECT action FROM audit_log WHERE action IN ('admin.calendar_archived', 'admin.calendar_unarchived') ORDER BY action")).map(found => found.action),
    ['admin.calendar_archived', 'admin.calendar_archived', 'admin.calendar_unarchived', 'admin.calendar_unarchived']);

  // ── An administrator hands over at once: to the organisation, then to a person ──
  await call(ari, 'POST', adminHand(rota.id), { to: 'organisation', current_password: password });
  assert.deepEqual([await owners(rota.id), await rows('SELECT 1 FROM calendar_settings WHERE calendar_id = ?', [rota.id])], [[null], []]);
  assert.deepEqual(await grants(rota.id), [[ids.manager, 'edit'], [ids.member, 'edit']].sort((a, b) => a[0].localeCompare(b[0])).concat([[groups.support, 'read']]), 'Alex keeps edit');
  assert.ok((await notices(ids.manager)).includes('Calendar handed over: Rota now belongs to the organisation'));
  assert.deepEqual(await refused(ari, 'POST', adminHand(rota.id), { to: 'organisation', current_password: password }), [400, 'OFFER_INVALID']);
  assert.equal((await call(ari, 'POST', adminHand(rota.id), { to: ids.member, current_password: password })).calendar.owner.id, ids.member);
  assert.deepEqual([await owners(rota.id), (await row('SELECT account_id FROM calendar_calendars WHERE id = ?', [rota.id])).account_id], [[ids.member], blairAccount]);

  // ── A Default calendar moves into an account that has its own Default ──
  await call(blair, 'PUT', `/api/calendar/calendars/${blairDefault}/shares`, { principal: alexPrincipal, permission: 'read' });
  await call(blair, 'POST', hand(blairDefault), { to: ids.manager });
  await call(alex, 'POST', `${hand(blairDefault)}/accept`);
  assert.deepEqual(await owners(blairDefault), [ids.manager]);

  // ── The last calendar goes: the account it leaves gets one new Default, also when a page asks for everything at once ──
  const { id: caseyDefault, account_id: caseyAccount } = (await call(casey, 'GET', '/api/calendar/calendars')).calendars.find((found: FixtureValue) => found.user_id === ids.stranger);
  await pool.execute("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission) VALUES (UUID(), 'calendar', ?, 'user', ?, 'read')", [caseyDefault, ids.manager]);
  await call(ari, 'POST', adminHand(caseyDefault), { to: ids.manager, current_password: password });
  await Promise.all(['accounts', 'calendars', 'events', 'calendars', 'accounts'].map(part => call(casey, 'GET', `/api/calendar/${part}`)));
  assert.deepEqual((await rows('SELECT id FROM calendar_accounts WHERE user_id = ?', [ids.stranger])).map(found => found.id), [caseyAccount]);
  assert.deepEqual((await rows('SELECT name, account_id FROM calendar_calendars WHERE user_id = ?', [ids.stranger])).map(found => [found.name, found.account_id]), [['Default', caseyAccount]]);

  // ── Deprovision before Deactivate: leave it, a colleague, the organisation, the bin ──
  const leave = await newCalendar(blair, blairAccount, 'Leave', [[support, 'read']]);
  const colleague = await newCalendar(blair, blairAccount, 'Colleague', [[support, 'read']]);
  const organisation = await newCalendar(blair, blairAccount, 'Organisation', [[support, 'read']]);
  const binned = await newCalendar(blair, blairAccount, 'Binned', [[support, 'read']]);
  const listed = (await call(ari, 'GET', `/api/admin/users/${ids.member}/accounts`)).shared_calendars;
  assert.deepEqual(listed.map((found: FixtureValue) => found.name).sort(), ['Binned', 'Busy', 'Colleague', 'Direct', 'Leave', 'Organisation', 'Rota']);
  assert.deepEqual([listed.find((found: FixtureValue) => found.id === leave.id).share_count, listed.find((found: FixtureValue) => found.id === leave.id).event_count], [1, 1]);
  await call(blair, 'POST', hand(leave.id), { to: ids.manager });
  await call(ari, 'POST', adminHand(colleague.id), { to: ids.manager, current_password: password });
  await call(ari, 'POST', adminHand(organisation.id), { to: 'organisation', current_password: password });
  assert.deepEqual(await call(ari, 'POST', adminHand(binned.id), { to: 'bin', current_password: password }), { calendar: null });
  await call(ari, 'PUT', `/api/admin/users/${ids.member}/activate`, { is_active: false, current_password: password });
  assert.deepEqual([await owners(leave.id), (await row('SELECT offer_to FROM calendar_calendars WHERE id = ?', [leave.id])).offer_to], [[ids.member], null],
    'left as it is; the offer is withdrawn');
  assert.ok((await call(alex, 'GET', '/api/calendar/events')).events.some((found: FixtureValue) => found.id === leave.event), 'Support still reads it');
  assert.deepEqual([await owners(colleague.id), await owners(organisation.id)], [[ids.manager], [null]]);
  assert.deepEqual([await row('SELECT 1 FROM calendar_calendars WHERE id = ?', [binned.id]), await grants(binned.id)], [undefined, []]);
  assert.deepEqual((await rows("SELECT item_type FROM bin_items WHERE user_id = ? AND (item_id = ? OR item_id = ?) ORDER BY item_type", [ids.member, binned.id, binned.event]))
    .map(found => found.item_type), ['calendar', 'event'], 'the calendar and its events in Blair\'s bin');
  assert.deepEqual(await refused(ari, 'POST', adminHand(organisation.id), { to: ids.member, current_password: password }), [400, 'OFFER_INVALID'], 'not to an inactive person');
  assert.deepEqual(await audits(), [['admin.calendar_binned', ids.member], ['admin.calendar_handed_over', ids.member]]);

  // ── Deprovision before Delete: a colleague, the organisation, the bin (nothing sent) ──
  await call(ari, 'PUT', `/api/admin/users/${ids.member}/activate`, { is_active: true });
  const back = await signIn('blair@example.test');
  const toColleague = await newCalendar(back, blairAccount, 'To colleague', [[support, 'read']]);
  const toOrganisation = await newCalendar(back, blairAccount, 'To organisation', [[support, 'read']]);
  const goes = await newCalendar(back, blairAccount, 'Goes', [[support, 'read']]);
  await call(ari, 'POST', adminHand(toColleague.id), { to: ids.manager, current_password: password });
  await call(ari, 'POST', adminHand(toOrganisation.id), { to: 'organisation', current_password: password });
  await call(ari, 'DELETE', `/api/admin/users/${ids.member}`, { current_password: password });
  assert.deepEqual([await owners(toColleague.id), await owners(toOrganisation.id), await owners(organisation.id)], [[ids.manager], [null], [null]],
    'the colleague\'s and the organisation calendars stay whole');
  assert.ok((await call(alex, 'GET', '/api/calendar/events')).events.some((found: FixtureValue) => found.id === toOrganisation.event));
  for (const gone of [goes.id, leave.id]) assert.deepEqual([await row('SELECT 1 FROM calendar_calendars WHERE id = ?', [gone]), await grants(gone)], [undefined, []]);

  // ── Ari deletes their own account: what is shared by then stays with the others, the rest goes ──
  const late = await newCalendar(ari, ariAccount, 'Shared late');
  const unshared = await newCalendar(ari, ariAccount, 'Not shared');
  const caldavAccount = crypto.randomUUID(), caldavCalendar = crypto.randomUUID();
  await pool.execute("INSERT INTO calendar_accounts (id, user_id, provider, account_email) VALUES (?, ?, 'caldav', 'ari@provider.example')", [caldavAccount, ariId]);
  await pool.execute("INSERT INTO calendar_calendars (id, user_id, account_id, name) VALUES (?, ?, ?, 'At the provider')", [caldavCalendar, ariId, caldavAccount]);
  const counts = async () => Object.fromEntries((await call(ari, 'GET', '/api/calendar/calendars')).calendars.filter((found: FixtureValue) => found.user_id === ariId)
    .map((found: FixtureValue) => [found.id, found.own_shares]));
  const shownToAri = await counts();
  assert.deepEqual([ariCalendar.id, late.id, unshared.id, caldavCalendar].map(id => shownToAri[id]), [1, 0, 0, 0]);
  // A share given after the dialog listed them.
  await call(ari, 'PUT', `/api/calendar/calendars/${late.id}/shares`, { principal: { kind: 'user', id: ids.stranger }, permission: 'read' });
  // Alex's changes reach the calendar just as it is handed over: none is lost behind a success or told as deleted.
  const more = (await call(ari, 'POST', '/api/calendar/events', { title: 'Second', start_time: '2031-05-06T09:00:00Z', end_time: '2031-05-06T10:00:00Z', calendar_id: ariCalendar.id })).event.id;
  let handedOver!: () => void;
  const gate = new Promise<void>(resolve => { handedOver = resolve; });
  const waiting = [0, 1, 2].map(() => new Promise<void>(reached => hooks.once({ match: /FROM calendar_calendars WHERE id = \? LOCK IN SHARE MODE/, before: () => { reached(); return gate; } })));
  const overlapping = Promise.all([refused(alex, 'PUT', ev(ariCalendar.event), { title: 'Changed' }), refused(alex, 'POST', ev(ariCalendar.event, '/subtasks'), { title: 'Added' }),
    refused(alex, 'DELETE', ev(more))]);
  await Promise.all(waiting);
  await call(ari, 'DELETE', '/api/settings/account', { current_password: password });
  handedOver();
  assert.deepEqual(await overlapping, Array(3).fill([409, 'CALENDAR_EVENT_CHANGED']));
  assert.equal((await call(alex, 'PUT', ev(ariCalendar.event), { title: 'Changed' })).event.title, 'Changed', 'tried again, it is saved');
  // A new event that loses a deadlock against the deletion is written again, once.
  hooks.once({ match: /INSERT INTO calendar_events/, before: () => { throw deadlock(); } });
  await call(alex, 'POST', '/api/calendar/events', { title: 'Third', start_time: '2031-05-06T09:00:00Z', end_time: '2031-05-06T10:00:00Z', calendar_id: ariCalendar.id });
  assert.equal((await rows("SELECT id FROM calendar_events WHERE calendar_id = ? AND title = 'Third'", [ariCalendar.id])).length, 1);
  assert.deepEqual([await owners(ariCalendar.id), await owners(late.id)], [[null], [null]]);
  assert.deepEqual([await grants(ariCalendar.id), await grants(late.id)], [[[groups.support, 'edit']], [[ids.stranger, 'only:read']]]);
  assert.ok((await call(casey, 'GET', '/api/calendar/events')).events.some((found: FixtureValue) => found.id === late.event), 'Casey still reads it');
  for (const gone of [unshared.id, caldavCalendar]) assert.equal(await row('SELECT 1 FROM calendar_calendars WHERE id = ?', [gone]), undefined);
  assert.deepEqual((await rows("SELECT details FROM audit_log WHERE action = 'calendar.handed_over' AND actor_id = ?", [ariId]))
    .map(found => (typeof found.details === 'string' ? JSON.parse(found.details) : found.details).to), ['organisation', 'organisation']);

  async function audits() {
    return (await rows("SELECT action, target_user_id FROM audit_log WHERE action IN ('admin.calendar_binned', 'admin.calendar_handed_over') AND target_user_id = ? GROUP BY action, target_user_id ORDER BY action",
      [ids.member])).map(found => [found.action, found.target_user_id]);
  }
});
