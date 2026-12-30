import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

// What a shared calendar reaches beyond its page, through the real request
// handler and the notification worker: each person's own reminders ring
// only for them; change notifications go only to who switched them on and
// never to whoever made the change; a person whose share ends gets neither
// a queued notification nor a due reminder; offline copies and search hold
// exactly the calendars the person reaches, free/busy as "Busy" without
// tasks; each person keeps their own order of a shared list.
test('shared calendars beyond the page: reminders, change notifications, revocation, offline, search and order', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, groups, clients } = await seedPeople(t, pool);
  const { manager: alex, member: blair, stranger: casey } = clients;
  type Client = typeof alex;
  const notifications = require('../dist/src/services/notifications') as typeof import('../src/services/notifications');
  const webPush = require('./helpers/web-push.cts') as { sendNotification: unknown };
  const original = webPush.sendNotification;
  const pushed: { endpoint: string; payload: FixtureValue }[] = [];
  webPush.sendNotification = async (subscription: FixtureValue, body: string) => { pushed.push({ endpoint: subscription.endpoint, payload: JSON.parse(body) }); return { statusCode: 201 }; };
  t.after(() => { webPush.sendNotification = original; });
  const call = async (client: Client, method: string, url: string, body?: unknown, status = 200): Promise<FixtureValue> => {
    const reply = await client.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const rows = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const share = (calendarId: string, permission: string | null) => call(blair, 'PUT', `/api/calendar/calendars/${calendarId}/shares`, { principal: { kind: 'user', id: ids.manager }, permission });
  const pass = async () => { for (;;) { if (!('skipped' in await notifications.processNotificationJobs())) return; await new Promise(resolve => setTimeout(resolve, 50)); } };
  const sentTo = (endpoint: string, kind: string) => pushed.filter(item => item.endpoint === endpoint && item.payload.kind === kind).map(item => item.payload);
  const endpoints: Record<string, string> = {};
  for (const [name, client] of [['alex', alex], ['blair', blair], ['casey', casey]] as const) {
    endpoints[name] = `https://fcm.googleapis.com/fcm/send/shared-calendar-${name}`;
    const ecdh = crypto.createECDH('prime256v1');
    await call(client, 'POST', '/api/notifications/subscription', { subscription: { endpoint: endpoints[name], keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
  }

  const account = (await call(blair, 'GET', '/api/calendar/calendars')).calendars[0].account_id;
  const team = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Team' })).calendar;
  const busy = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Doctor' })).calendar;
  const unshared = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Diary' })).calendar;
  const soon = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();
  const add = (calendarId: string, title: string, extra: Record<string, unknown> = {}) => call(blair, 'POST', '/api/calendar/events',
    { title, start_time: soon(5), end_time: soon(65), calendar_id: calendarId, ...extra }).then(answer => answer.event);
  const standup = await add(team.id, 'Planning standup', { reminders: [10] });
  await add(busy.id, 'Planning appointment');
  await add(busy.id, 'Planning paperwork', { is_todo_only: true });
  await add(unshared.id, 'Planning diary');
  await share(team.id, 'read');
  await share(busy.id, 'freebusy');

  // ── Reminders are each person's: Blair has the event's, Alex his own, nobody else any ──
  await call(alex, 'PUT', `/api/calendar/events/${standup.id}`, { reminders: [10] });
  // Started in a second's last 20 ms, the pass queues the reminders in the next second and still sends them.
  while (Date.now() % 1000 < 980) await new Promise(resolve => setImmediate(resolve));
  await pass();
  assert.equal(sentTo(endpoints.blair, 'reminder').length, 1, 'the owner has the event\'s reminder');
  assert.deepEqual(sentTo(endpoints.alex, 'reminder').map(payload => payload.title), ['Planning standup'], 'Alex his own');
  assert.deepEqual(sentTo(endpoints.casey, 'reminder'), []);
  // A reminder of a person whose share ended is not sent.
  const review = await add(team.id, 'Planning review');
  await call(alex, 'PUT', `/api/calendar/events/${review.id}`, { reminders: [10] });
  await share(team.id, null);
  await pass();
  assert.ok(!sentTo(endpoints.alex, 'reminder').some(payload => payload.eventId === review.id), 'not after the share ended');
  assert.deepEqual(await rows('SELECT user_id FROM calendar_reminders WHERE event_id = ?', [review.id]).then(found => found.map(row => row.user_id)), [ids.manager],
    'nothing is deleted at revocation');

  // ── Change notifications: only who switched them on, never the actor, one per event in ten minutes ──
  await share(team.id, 'edit');
  await call(alex, 'PUT', `/api/calendar/events/${standup.id}`, { title: 'Planning standup 1' });
  assert.equal((await rows("SELECT COUNT(*) AS n FROM notification_events WHERE kind = 'calendar-change'"))[0].n, 0, 'off by default');
  await call(blair, 'PUT', `/api/calendar/calendars/${team.id}/view`, { notify_changes: true });
  await call(alex, 'PUT', `/api/calendar/calendars/${team.id}/view`, { notify_changes: true });
  await call(alex, 'PUT', `/api/calendar/events/${standup.id}`, { title: 'Planning standup 2' });
  await call(alex, 'POST', `/api/calendar/events/${standup.id}/subtasks`, { title: 'Agenda' });
  await pass();
  assert.deepEqual(sentTo(endpoints.blair, 'calendar-change').map(payload => payload.body), ['Alex Manager changed Planning standup 2'], 'once, with the name and title');
  assert.deepEqual(sentTo(endpoints.alex, 'calendar-change'), [], 'never to the actor');
  // At the detail none: no name, no title.
  await call(blair, 'PUT', '/api/settings/values', { values: { reminder_notification_detail: 'none' } });
  await call(alex, 'POST', '/api/calendar/events', { title: 'Planning retro', start_time: soon(120), end_time: soon(180), calendar_id: team.id });
  await pass();
  assert.deepEqual(sentTo(endpoints.blair, 'calendar-change').slice(1).map(payload => [payload.title, payload.body]), [['A shared calendar changed', '']]);
  assert.deepEqual(pushed.filter(item => ['calendar', 'todo'].includes(item.payload.kind)), [], 'nobody is told of an event or task they made themselves');
  // A queued notice to a person whose share ends is not sent.
  await call(blair, 'PUT', `/api/calendar/events/${standup.id}`, { title: 'Planning standup 3' });
  assert.equal((await rows("SELECT COUNT(*) AS n FROM notification_events WHERE kind = 'calendar-change' AND user_id = ?", [ids.manager]))[0].n, 1, 'queued for Alex');
  await share(team.id, null);
  await pass();
  assert.deepEqual(sentTo(endpoints.alex, 'calendar-change'), [], 'not sent after the share ended');
  assert.deepEqual((await rows(`SELECT d.status FROM notification_deliveries d JOIN notification_events e ON e.id = d.event_id
    WHERE e.kind = 'calendar-change' AND e.user_id = ?`, [ids.manager])).map(row => row.status), ['cancelled']);

  // ── Offline and search: exactly the calendars Alex reaches; free/busy as "Busy" without tasks ──
  await share(team.id, 'read');
  const { snapshot } = await call(alex, 'GET', '/api/offline/snapshot');
  const shown = (calendarId: string) => snapshot.events.filter((event: FixtureValue) => event.calendar_id === calendarId).map((event: FixtureValue) => event.title).sort();
  assert.deepEqual([shown(team.id), shown(busy.id), shown(unshared.id)],
    [['Planning retro', 'Planning review', 'Planning standup 3'], ['Busy'], []]);
  assert.deepEqual(snapshot.calendars.filter((calendar: FixtureValue) => calendar.user_id === ids.member).map((calendar: FixtureValue) => [calendar.name, calendar.permission, calendar.auto_todo_enabled]).sort(),
    [['Doctor', 'freebusy', false], ['Team', 'read', true]]);
  const online = new Map((await call(alex, 'GET', '/api/calendar/calendars')).calendars.map((calendar: FixtureValue) => [calendar.id, calendar.takes_assignees]));
  assert.deepEqual(snapshot.calendars.map((calendar: FixtureValue) => [calendar.name, calendar.takes_assignees]),
    snapshot.calendars.map((calendar: FixtureValue) => [calendar.name, online.get(calendar.id)]), 'the board takes assignees offline as online');
  const found = (await call(alex, 'GET', '/api/search?q=Planning')).results.map((result: FixtureValue) => result.title).sort();
  assert.deepEqual(found, ['Planning retro', 'Planning review', 'Planning standup 3'], 'search leaves free/busy and unshared calendars out');
  // A result opens its item: a task in ToDo, also with a date; an event, and a cancelled task ToDo does not list, in Calendar.
  const rota = (await call(alex, 'POST', '/api/calendar/shared-calendars', { name: 'Rota', group_id: groups.support, group_tasks: true })).calendar;
  const errand = (calendarId: string, title: string, extra: Record<string, unknown> = {}) => add(calendarId, `Errand ${title}`, { reminders: null, ...extra });
  const errands = { event: await errand(unshared.id, 'event'), undated: await errand(unshared.id, 'undated', { is_todo_only: true }), started: await errand(unshared.id, 'started'), cancelled: await errand(unshared.id, 'cancelled'), rota: await errand(rota.id, 'rota') };
  await call(blair, 'PUT', `/api/calendar/events/${errands.started.id}/todo-status`, { todo_status: 'in_progress' });
  await call(blair, 'PUT', `/api/calendar/events/${errands.cancelled.id}/todo-status`, { todo_status: 'cancelled' });
  const results = new Map<string, FixtureValue>((await call(blair, 'GET', '/api/search?q=Errand')).results.map((result: FixtureValue) => [result.entity_id, result]));
  assert.deepEqual(Object.entries(errands).map(([name, item]) => [name, results.get(item.id).type, results.get(item.id).href]), [
    ['event', 'calendar', `/calendar?event=${errands.event.id}`], ['undated', 'todo', `/todo?task=${errands.undated.id}`], ['started', 'todo', `/todo?task=${errands.started.id}`],
    ['cancelled', 'todo', `/calendar?event=${errands.cancelled.id}`], ['rota', 'todo', `/todo?task=${errands.rota.id}`]]);
  for (const item of Object.values(errands)) await call(blair, 'DELETE', `/api/calendar/events/${item.id}`);
  const todo = (await call(alex, 'GET', '/api/calendar/events?include_todos=true&respect_auto_todo=true')).events;
  assert.ok(!todo.some((event: FixtureValue) => event.calendar_id === busy.id), 'ToDo shows no task of a free/busy calendar');
  await share(busy.id, null);
  const later = (await call(alex, 'GET', '/api/offline/snapshot')).snapshot;
  assert.ok(!later.events.some((event: FixtureValue) => event.calendar_id === busy.id) && !later.calendars.some((calendar: FixtureValue) => calendar.id === busy.id), 'gone from the next copy');

  // ── Each person keeps their own order of a shared list ──
  const tasks = (await call(alex, 'GET', '/api/calendar/events?include_todos=true&respect_auto_todo=true')).events
    .filter((event: FixtureValue) => event.calendar_id === team.id).sort((a: FixtureValue, b: FixtureValue) => a.sort_rank - b.sort_rank);
  const [top, , last] = tasks;
  await call(alex, 'PUT', `/api/calendar/events/${last.id}/position`, { before: top.id, after: null });
  const ordered = async (client: Client) => (await call(client, 'GET', '/api/calendar/events?include_todos=true&respect_auto_todo=true')).events
    .filter((event: FixtureValue) => event.calendar_id === team.id).sort((a: FixtureValue, b: FixtureValue) => a.sort_rank - b.sort_rank).map((event: FixtureValue) => event.id);
  assert.equal((await ordered(alex))[0], last.id, 'Alex placed it first');
  assert.equal((await ordered(blair))[0], top.id, 'Blair\'s order is her own');

  // ── The reminder scan: finished whoever has Calendar off, and each change touches only its own reminders ──
  const drew = clients.revoked;
  const from = (client: Client, title: string, minutes: number, extra: Record<string, unknown> = {}) => call(client, 'POST', '/api/calendar/events',
    { title, start_time: soon(minutes), end_time: soon(minutes + 60), reminders: [10], ...extra }).then(answer => answer.event);
  const day = 24 * 60;
  const [untouched, hidden] = [await from(blair, 'Untouched', day, { calendar_id: team.id }), await from(blair, 'Hidden', day, { calendar_id: unshared.id })];
  const [own, paused, late, early] = [await from(blair, 'Own', day, { calendar_id: team.id }), await from(casey, 'Paused', day), await from(drew, 'Late', 5), await from(drew, 'Early', day)];
  await pool.query('UPDATE notification_config SET last_reminder_scan_at = NOW() - INTERVAL 1 HOUR');
  await call(casey, 'PUT', '/api/modules', { modules: { calendar: { enabled: false } } });
  await pass();
  assert.equal((await rows('SELECT last_reminder_scan_at > NOW() - INTERVAL 30 MINUTE AS recorded FROM notification_config'))[0].recorded, 1, 'recorded while Casey has Calendar off');
  // An event nobody touches is not read again: its reminder, taken away here, stays away.
  await pool.query('DELETE FROM notification_reminders WHERE event_id = ?', [untouched.id]);
  await pool.query('UPDATE calendar_events SET updated_at = updated_at - INTERVAL 1 HOUR WHERE id IN (?)', [[untouched.id, hidden.id, own.id, paused.id, late.id, early.id]]);
  const scheduled = async (id: string) => (await rows('SELECT user_id, minutes FROM notification_reminders WHERE event_id = ? ORDER BY minutes', [id])).map(row => [row.user_id, row.minutes]);
  await share(unshared.id, 'read');
  await call(blair, 'PUT', `/api/calendar/calendars/${unshared.id}`, { is_visible: false });
  await call(alex, 'PUT', `/api/calendar/calendars/${unshared.id}/view`, { is_visible: false });
  await call(alex, 'PUT', `/api/calendar/events/${own.id}`, { reminders: [20] });
  endpoints.drew = 'https://fcm.googleapis.com/fcm/send/shared-calendar-drew';
  const drewKeys = crypto.createECDH('prime256v1');
  await call(drew, 'POST', '/api/notifications/subscription', { subscription: { endpoint: endpoints.drew, keys: { p256dh: drewKeys.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
  await pass();
  assert.deepEqual(await scheduled(untouched.id), [], 'an eye, a new device and another event\'s reminder leave it alone');
  assert.deepEqual(await scheduled(own.id), [[ids.member, 10], [ids.manager, 20]]);
  assert.deepEqual(sentTo(endpoints.drew, 'reminder'), [], 'a reminder already past when the device registered is not sent late');
  assert.deepEqual(await scheduled(early.id), [[ids.revoked, 10]], 'one made before the first device is there for it');
  // Moved so that they are due: the hidden calendar's stays silent, and the next one comes once it is shown again.
  const move = (client: Client, event: FixtureValue, minutes: number) => call(client, 'PUT', `/api/calendar/events/${event.id}`, { start_time: soon(minutes), end_time: soon(minutes + 60) });
  const reminded = (name: string, event: FixtureValue) => sentTo(endpoints[name], 'reminder').filter(payload => payload.eventId === event.id).length;
  await call(blair, 'PUT', '/api/settings/values', { values: { reminder_notification_detail: 'full' } });
  await move(blair, hidden, 5);
  await move(drew, early, 5);
  await pass();
  assert.deepEqual([reminded('blair', hidden), reminded('drew', early)], [0, 1]);
  await call(blair, 'PUT', `/api/calendar/calendars/${unshared.id}`, { is_visible: true });
  await call(alex, 'PUT', `/api/calendar/calendars/${unshared.id}/view`, { is_visible: true });
  await move(blair, hidden, 7);
  await move(blair, own, 5);
  await pass();
  assert.deepEqual([reminded('blair', hidden), reminded('blair', own), reminded('alex', own)], [1, 1, 1]);
  // A week ahead: the day and the time on Blair's clock, in her language.
  await pool.query("UPDATE users SET timezone = 'Pacific/Auckland' WHERE id = ?", [ids.member]);
  await call(blair, 'PUT', '/api/settings/values', { values: { language: 'de' } });
  const week = await from(blair, 'Week ahead', 7 * day - 1, { calendar_id: team.id, reminders: [7 * day] });
  await pass();
  const inAuckland = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Pacific/Auckland', ...options }).format(new Date(week.start_time));
  assert.deepEqual(sentTo(endpoints.blair, 'reminder').filter(payload => payload.eventId === week.id).map(payload => payload.body),
    [`Termin beginnt am ${inAuckland({ weekday: 'long', day: 'numeric', month: 'long' })} um ${inAuckland({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`]);
  // Casey's: nothing while Calendar is off, all of it after switching it on.
  await pool.query('UPDATE calendar_events SET start_time = ?, end_time = ? WHERE id = ?', [new Date(Date.now() + 300000), new Date(Date.now() + 3900000), paused.id]);
  await pass();
  assert.equal(reminded('casey', paused), 0);
  await call(casey, 'PUT', '/api/modules', { modules: { calendar: { enabled: true } } });
  await pass();
  assert.equal(reminded('casey', paused), 1);
  // Back from the bin, alone, as a whole series or with its calendar: its reminders too, though the event was last written long ago.
  const trip = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Trip' })).calendar;
  const alone = await from(blair, 'Back alone', day, { calendar_id: team.id });
  const repeating = await from(blair, 'Back repeating', day, { calendar_id: team.id, repeat: { freq: 'DAILY', count: 3 }, time_zone: 'Europe/Berlin' });
  await from(blair, 'Back with Trip', day, { calendar_id: trip.id });
  const planned = async () => (await rows("SELECT e.title, COUNT(*) AS n FROM notification_reminders r JOIN calendar_events e ON e.id = r.event_id WHERE e.title LIKE 'Back %' GROUP BY e.title ORDER BY e.title")).map(row => [row.title, Number(row.n)]);
  await pass();
  await pool.query("UPDATE calendar_events SET updated_at = updated_at - INTERVAL 1 HOUR WHERE title LIKE 'Back %'");
  for (const path of [`events/${alone.id}`, `events/${repeating.id}?scope=series`, `calendars/${trip.id}`]) await call(blair, 'DELETE', `/api/calendar/${path}`);
  assert.deepEqual(await planned(), []);
  const binned = (await call(blair, 'GET', '/api/bin?module=calendar')).items;
  for (const title of ['Back alone', 'Back repeating', 'Trip']) await call(blair, 'POST', `/api/bin/${binned.find((entry: FixtureValue) => entry.title === title).id}/restore`, {});
  await pass();
  assert.deepEqual(await planned(), [['Back alone', 1], ['Back repeating', 3], ['Back with Trip', 1]]);

  // Back after its reminder was due: before its start in words that hold now, once it has begun not at all.
  for (const [title, starts] of [['Late back', 4.4], ['Begun', -3]] as const) {
    const event = await from(blair, title, 30, { calendar_id: team.id });
    const binId = (await call(blair, 'DELETE', `/api/calendar/events/${event.id}`)).bin_item_ids[0];
    await pool.query("UPDATE bin_items SET payload = JSON_SET(payload, '$.event.start_time', ?) WHERE id = ?", [soon(starts), binId]);
    await call(blair, 'POST', `/api/bin/${binId}/restore`, {});
  }
  await pass();
  assert.deepEqual(sentTo(endpoints.blair, 'reminder').filter(payload => ['Late back', 'Begun'].includes(payload.title)).map(payload => [payload.title, payload.body]), [['Late back', 'Termin beginnt in 4 Minuten']]);

  // ── The bin keeps each person's own reminders and brings them back, whoever deleted or restored, to those who still read the calendar ──
  await share(team.id, 'edit');
  // Drew is in no group of Blair's, so an administrator's share is written as its row.
  await pool.execute("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission) VALUES (UUID(), 'calendar', ?, 'user', ?, 'only:read')", [team.id, ids.revoked]);
  const remindersOf = async (client: Client, id: string) => (await call(client, 'GET', `/api/calendar/events/${id}`)).event.reminders;
  const remove = async (client: Client, id: string, scope = '') => (await call(client, 'DELETE', `/api/calendar/events/${id}${scope}`)).bin_item_ids[0];
  const restore = async (client: Client, binId: string) => {
    const answer = await call(client, 'POST', `/api/bin/${binId}/restore`, {});
    assert.ok(!JSON.stringify(answer).includes('reminders'), 'nobody is told of another\'s reminders');
    return answer.restored[0].item_id;
  };
  await call(alex, 'PUT', `/api/calendar/events/${alone.id}`, { reminders: [20] });
  await call(drew, 'PUT', `/api/calendar/events/${alone.id}`, { reminders: [30] });
  assert.equal(await restore(blair, await remove(alex, alone.id)), alone.id);
  assert.deepEqual([await remindersOf(blair, alone.id), await remindersOf(alex, alone.id), await remindersOf(drew, alone.id)], [[10], [20], [30]]);
  await pass();
  assert.deepEqual(await scheduled(alone.id), [[ids.member, 10], [ids.manager, 20], [ids.revoked, 30]]);
  // Drew no longer reads the calendar when it comes back: the bin does not bring back theirs.
  const gone = await remove(blair, alone.id);
  await call(blair, 'PUT', `/api/calendar/calendars/${team.id}/shares`, { principal: { kind: 'user', id: ids.revoked }, permission: null });
  assert.equal(await restore(alex, gone), alone.id);
  assert.deepEqual((await rows('SELECT user_id FROM calendar_reminders WHERE event_id = ?', [alone.id])).map(row => row.user_id), [ids.manager]);
  // A series: Alex's for all dates and for the second one, back with the whole series and with a date alone.
  const dates = async () => (await rows("SELECT id FROM calendar_events WHERE title = 'Back repeating' ORDER BY start_time")).map(row => String(row.id));
  const [one, two, three] = await dates();
  await call(alex, 'PUT', `/api/calendar/events/${one}`, { reminders: [40], scope: 'series' });
  await call(alex, 'PUT', `/api/calendar/events/${two}`, { reminders: [50] });
  await restore(alex, await remove(blair, one, '?scope=series'));
  assert.deepEqual([await dates(), await remindersOf(alex, one), await remindersOf(alex, two), await remindersOf(alex, three), await remindersOf(blair, two)], [[one, two, three], [40], [50], [40], [10]]);
  for (const [date, minutes] of [[two, 50], [three, 40]] as const) {
    assert.equal(await restore(blair, await remove(alex, date)), date);
    assert.deepEqual([await remindersOf(alex, date), await remindersOf(blair, date)], [[minutes], [10]], 'one date alone');
  }
  // The repeat is taken off: Alex's reminders for all dates stay with the one that stays, and so does their place in the schedule.
  await call(blair, 'PUT', `/api/calendar/events/${one}`, { repeat: null });
  assert.deepEqual([await dates(), await remindersOf(alex, one), await remindersOf(blair, one)], [[one, two, three], [40], [10]]);
  await pass();
  assert.deepEqual((await scheduled(one)).map(entry => entry[1]), [10, 40]);
  // In a group's calendar every reminder is someone's own.
  const shift = await from(blair, 'Shift', day, { calendar_id: rota.id });
  await call(alex, 'PUT', `/api/calendar/events/${shift.id}`, { reminders: [60] });
  await restore(alex, await remove(blair, shift.id));
  assert.deepEqual([await remindersOf(blair, shift.id), await remindersOf(alex, shift.id)], [[10], [60]]);
});
