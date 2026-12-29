import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

// Repeating events in Blair's own calendar, through the real request
// handler: a weekly series across a daylight-saving change, one date and
// every date changed (ids, ticks and points kept), its time moved, its rule
// changed and a date deleted (both to the bin, back as single events), each
// person's reminders per series and per date, Alex as editor, contributor,
// reader and free/busy holder; a daily series extended once a day and
// deleted and restored as a whole.
test('repeating local events: dates in place, one or all, the bin, levels, reminders and extension', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, clients } = await seedPeople(t, pool);
  const { manager: alex, member: blair } = clients;
  type Client = typeof alex;
  const notifications = require('../dist/src/services/notifications') as typeof import('../src/services/notifications');
  const series = require('../dist/src/services/calendar-series') as typeof import('../src/services/calendar-series');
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
  const share = (calendarId: string, permission: string | null) => call(blair, 'PUT', `/api/calendar/calendars/${calendarId}/shares`, { principal: { kind: 'user', id: ids.manager }, permission });
  const ev = (id: string, rest = '') => `/api/calendar/events/${id}${rest}`;
  const pass = async () => { for (;;) { if (!('skipped' in await notifications.processNotificationJobs())) return; await new Promise(resolve => setTimeout(resolve, 50)); } };

  const account = (await call(blair, 'GET', '/api/calendar/calendars')).calendars[0].account_id;
  const team = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Team' })).calendar;
  // Each person's view of the team calendar's events, in date order.
  const listOf = async (client: Client) => (await call(client, 'GET', `/api/calendar/events?calendar_ids=${team.id}&range_start=2000-01-01T00:00:00Z&range_end=2100-01-01T00:00:00Z`)).events as FixtureValue[];
  const datesOf = async (seriesId: string) => (await listOf(blair)).filter(event => event.series_key === seriesId);

  // The Monday before the next March change to summer time in Berlin.
  const year = new Date().getUTCFullYear() + 1;
  const change = 31 - new Date(Date.UTC(year, 2, 31)).getUTCDay();
  const at = (day: number, hour: number) => new Date(Date.UTC(year, 2, day, hour)).toISOString();
  const monday = change - 6;

  // ── A weekly series keeps 09:00 in Berlin across the change, the same instants for everyone ──
  const created = (await call(blair, 'POST', '/api/calendar/events', { title: 'Weekly sync', start_time: at(monday, 8), end_time: at(monday, 9), calendar_id: team.id,
    reminders: [15], repeat: { freq: 'WEEKLY', by_day: ['MO'], count: 4 }, time_zone: 'Europe/Berlin' })).event;
  const seriesId = created.series_key;
  assert.deepEqual([created.repeat, created.time_zone], [{ freq: 'WEEKLY', by_day: ['MO'], count: 4 }, 'Europe/Berlin']);
  assert.match(created.recurrence, /^FREQ=WEEKLY;/);
  let dates = await datesOf(seriesId);
  const [d1, d2, d3, d4] = dates.map(date => date.id as string);
  assert.equal(d1, created.id, 'the event is the first date');
  assert.deepEqual(dates.map(date => date.start_time), [at(monday, 8), at(monday + 7, 7), at(monday + 14, 7), at(monday + 21, 7)]);
  assert.deepEqual(dates.map(date => date.reminders), [[15], [15], [15], [15]], 'the series\' reminder on every date');
  await share(team.id, 'read');
  assert.deepEqual((await listOf(alex)).map(date => date.start_time), dates.map(date => date.start_time), 'a reader sees the same instants');
  assert.match((await rows('SELECT ics FROM calendar_series WHERE id = ?', [seriesId]))[0].ics, /DTSTART;TZID=Europe\/Berlin:\d{8}T090000/);

  // ── Each person's reminders: Alex's for the series, his own for one date wins; Blair keeps the event's ──
  await call(alex, 'PUT', ev(d1), { reminders: [10], scope: 'series' });
  await call(alex, 'PUT', ev(d3), { reminders: [30] });
  assert.deepEqual((await listOf(alex)).map(date => date.reminders), [[10], [10], [30], [10]]);
  assert.deepEqual((await datesOf(seriesId)).map(date => date.reminders), [[15], [15], [15], [15]]);
  // The scheduler queues each person's own: Blair's push device makes her dates its business too.
  const ecdh = crypto.createECDH('prime256v1');
  await call(blair, 'POST', '/api/notifications/subscription', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/series-blair',
    keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
  await pass();
  const queued = await rows('SELECT event_id, user_id, minutes FROM notification_reminders WHERE event_id IN (?, ?, ?, ?) ORDER BY user_id, event_id', [d1, d2, d3, d4]);
  const by = (person: string) => Object.fromEntries(queued.filter(item => item.user_id === person).map(item => [item.event_id, item.minutes]));
  assert.deepEqual(by(ids.manager), { [d1]: 10, [d2]: 10, [d3]: 30, [d4]: 10 });
  assert.deepEqual(by(ids.member), { [d1]: 15, [d2]: 15, [d3]: 15, [d4]: 15 });

  // ── A free/busy holder sees each date as Busy, without its rule ──
  await share(team.id, 'freebusy');
  assert.deepEqual((await listOf(alex)).map(date => [date.title, date.start_time]), dates.map(date => ['Busy', date.start_time]));
  const busy = (await call(alex, 'GET', ev(d2))).event;
  assert.deepEqual([busy.title, busy.repeat, busy.recurrence], ['Busy', undefined, null]);

  // ── One date: its exception and its row; the other dates and its points stay ──
  const point = (await call(blair, 'POST', ev(d2, '/subtasks'), { title: 'Agenda' })).subtask;
  await call(blair, 'PUT', ev(d2), { title: 'Sync with guests', scope: 'occurrence' });
  dates = await datesOf(seriesId);
  assert.deepEqual(dates.map(date => [date.id, date.title, date.start_time]),
    [[d1, 'Weekly sync', at(monday, 8)], [d2, 'Sync with guests', at(monday + 7, 7)], [d3, 'Weekly sync', at(monday + 14, 7)], [d4, 'Weekly sync', at(monday + 21, 7)]]);
  assert.deepEqual(dates[1].subtasks.map((item: FixtureValue) => item.id), [point.id]);
  assert.match((await rows('SELECT ics FROM calendar_series WHERE id = ?', [seriesId]))[0].ics, /RECURRENCE-ID;TZID=Europe\/Berlin:\d{8}T090000/);
  assert.deepEqual(await refused(blair, 'PUT', ev(d2), { title: 'X', scope: 'all' }), [400, 'SERIES_SCOPE_INVALID']);

  // ── Every date: same ids, the tick and the points kept; a changed date keeps its own title ──
  await call(blair, 'PUT', ev(d3, '/todo-status'), { todo_status: 'done' });
  await call(blair, 'PUT', ev(d1), { title: 'Team sync', scope: 'series' });
  dates = await datesOf(seriesId);
  assert.deepEqual(dates.map(date => [date.id, date.title, date.todo_status, date.subtasks.length]),
    [[d1, 'Team sync', null, 0], [d2, 'Sync with guests', null, 1], [d3, 'Team sync', 'done', 0], [d4, 'Team sync', null, 0]]);

  // ── The series an hour later: every date moves with its key, keeping its id, tick and points ──
  await call(blair, 'PUT', ev(d1), { start_time: at(monday, 9), end_time: at(monday, 10), scope: 'series' });
  dates = await datesOf(seriesId);
  assert.deepEqual(dates.map(date => [date.id, date.start_time, date.todo_status, date.subtasks.length]),
    [[d1, at(monday, 9), null, 0], [d2, at(monday + 7, 7), null, 1], [d3, at(monday + 14, 8), 'done', 0], [d4, at(monday + 21, 8), null, 0]],
    'a date changed on its own keeps its own time');

  // ── Levels: an editor changes every date (the rows stay Blair's); a contributor adds a point to one date; a reader neither ──
  await share(team.id, 'edit');
  await call(alex, 'PUT', ev(d4), { location: 'Room 4', scope: 'series' });
  assert.deepEqual((await rows('SELECT DISTINCT user_id, location FROM calendar_events WHERE series_id = ? AND id <> ?', [seriesId, d2])).map(row => [row.user_id, row.location]), [[ids.member, 'Room 4']]);
  await share(team.id, 'contribute');
  await call(alex, 'POST', ev(d1, '/subtasks'), { title: 'My point' });
  assert.deepEqual((await datesOf(seriesId)).map(date => date.subtasks.length), [1, 1, 0, 0]);
  for (const [method, url, body] of [['PUT', ev(d1), { title: 'Mine', scope: 'series' }], ['PUT', ev(d1), { repeat: { freq: 'DAILY' } }], ['DELETE', `${ev(d1)}?scope=series`]] as const) {
    assert.deepEqual(await refused(alex, method, url, body), [403, 'CALENDAR_FORBIDDEN'], `contribute: ${method} ${url}`);
  }
  await share(team.id, 'read');
  assert.deepEqual(await refused(alex, 'POST', ev(d1, '/subtasks'), { title: 'Late' }), [403, 'CALENDAR_FORBIDDEN']);
  assert.deepEqual(await refused(alex, 'PUT', ev(d1), { title: 'Mine', scope: 'series' }), [403, 'CALENDAR_FORBIDDEN']);
  assert.deepEqual(await refused(blair, 'PUT', ev(d1), { repeat: { freq: 'HOURLY' } }), [400, 'RRULE_UNSUPPORTED']);
  const other = (await call(blair, 'GET', '/api/calendar/calendars')).calendars.find((calendar: FixtureValue) => calendar.id !== team.id && calendar.user_id === ids.member);
  assert.deepEqual(await refused(blair, 'PUT', ev(d2), { calendar_id: other.id }), [409, 'SERIES_MOVE_REFUSED']);
  assert.deepEqual(await refused(blair, 'POST', ev(d2, '/move'), { calendar_id: other.id }), [409, 'SERIES_MOVE_REFUSED'], 'nor one date to another list');

  // ── A date moved in ToDo keeps its time through a change to every date ──
  await call(blair, 'PUT', ev(d2, '/todo-status'), { todo_status: 'time_moved', start_time: at(monday + 8, 7) });
  await call(blair, 'PUT', ev(d1), { location: 'Room 5', scope: 'series' });
  const movedDate = (await call(blair, 'GET', ev(d2))).event;
  assert.deepEqual([movedDate.start_time, movedDate.end_time, movedDate.todo_status], [at(monday + 8, 7), at(monday + 8, 8), 'time_moved']);

  // ── The rule changed: the ticked date goes to the bin, the empty one is removed; back as a single event ──
  await call(blair, 'PUT', ev(d1), { repeat: { freq: 'WEEKLY', by_day: ['MO'], count: 2 } });
  assert.deepEqual((await datesOf(seriesId)).map(date => date.id), [d1, d2]);
  assert.deepEqual((await rows('SELECT id FROM calendar_events WHERE id IN (?, ?)', [d3, d4])), []);
  const [ticked] = await rows("SELECT id, calendar_id FROM bin_items WHERE item_id = ? AND user_id = ?", [d3, ids.member]);
  assert.equal(ticked.calendar_id, team.id);
  assert.equal((await rows('SELECT id FROM bin_items WHERE item_id = ?', [d4])).length, 0);
  await call(blair, 'POST', `/api/bin/${ticked.id}/restore`, {});
  const back = (await call(blair, 'GET', ev(d3))).event;
  assert.deepEqual([back.series_key, back.todo_status, back.title, back.repeat], [null, 'done', 'Team sync', undefined]);

  // ── One date deleted: an EXDATE and the row in the bin ──
  const deleted = await call(blair, 'DELETE', ev(d2));
  assert.equal(deleted.bin_item_ids.length, 1);
  assert.deepEqual((await datesOf(seriesId)).map(date => date.id), [d1]);
  assert.match((await rows('SELECT ics FROM calendar_series WHERE id = ?', [seriesId]))[0].ics, /EXDATE;TZID=Europe\/Berlin:\d{8}T100000/);

  // The deleted date comes back as a single event with its point.
  await call(blair, 'POST', `/api/bin/${deleted.bin_item_ids[0]}/restore`, {});
  const single = (await call(blair, 'GET', ev(d2))).event;
  assert.deepEqual([single.series_key, single.subtasks.map((item: FixtureValue) => item.title)], [null, ['Agenda']]);

  // ── A daily series fills the window; the daily extension only adds ──
  const today = new Date(); today.setUTCHours(6, 0, 0, 0);
  const daily = (await call(blair, 'POST', '/api/calendar/events', { title: 'Stand-up', start_time: today.toISOString(), end_time: new Date(today.getTime() + 900000).toISOString(),
    calendar_id: team.id, repeat: { freq: 'DAILY' }, time_zone: 'UTC' })).event;
  const count = async () => Number((await rows('SELECT COUNT(*) AS n FROM calendar_events WHERE series_id = ?', [daily.series_key]))[0].n);
  const full = await count();
  assert.ok(full >= 730 && full <= 732, `a daily series holds the next two years (${full})`);
  const [last] = await rows('SELECT id FROM calendar_events WHERE series_id = ? ORDER BY start_time DESC LIMIT 1', [daily.series_key]);
  await pool.execute('DELETE FROM calendar_events WHERE id = ?', [last.id]);
  await pool.execute("UPDATE calendar_events SET title = 'Kept as it is' WHERE id = ?", [daily.id]);
  await pool.execute('INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time, series_id, recurrence_id, uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), ids.member, team.id, 'Off the rule', '2000-01-01 06:30:00', '2000-01-01 07:00:00', daily.series_key, '20000101T063000Z', crypto.randomUUID()]);
  await pool.execute('UPDATE calendar_calendars SET remote_expanded_on = NULL WHERE id = ?', [team.id]);
  assert.equal(await series.extendSeries(), 1, 'the date that came into the window');
  assert.equal(await series.extendSeries(), 0, 'once a day');
  await pool.execute('UPDATE calendar_calendars SET remote_expanded_on = UTC_DATE() - INTERVAL 1 DAY WHERE id = ?', [team.id]);
  assert.equal(await series.extendSeries(), 0, 'nothing new');
  assert.equal(await count(), full + 1);
  assert.equal((await call(blair, 'GET', ev(daily.id))).event.title, 'Kept as it is');

  // ── Every date deleted: one bin item, restored as the series with its ids ──
  const before = (await rows('SELECT id, recurrence_id FROM calendar_events WHERE series_id = ? ORDER BY id', [daily.series_key])).map(row => [row.id, row.recurrence_id]);
  const whole = await call(blair, 'DELETE', `${ev(daily.id)}?scope=series`);
  assert.equal(whole.bin_item_ids.length, 1);
  const [size] = await rows('SELECT LENGTH(payload) AS bytes FROM bin_items WHERE id = ?', [whole.bin_item_ids[0]]);
  t.diagnostic(`a deleted daily series of ${before.length} dates is one bin item of ${size.bytes} bytes`);
  assert.deepEqual([await count(), (await rows('SELECT id FROM calendar_series WHERE id = ?', [daily.series_key])).length], [0, 0]);
  await call(blair, 'POST', `/api/bin/${whole.bin_item_ids[0]}/restore`, {});
  assert.deepEqual((await rows('SELECT id, recurrence_id FROM calendar_events WHERE series_id = ? ORDER BY id', [daily.series_key])).map(row => [row.id, row.recurrence_id]), before);
  assert.equal((await call(blair, 'GET', ev(daily.id))).event.repeat.freq, 'DAILY');

  // ── The calendar deleted with its series and restored: the series is back with its dates ──
  const gone = await call(blair, 'DELETE', `/api/calendar/calendars/${team.id}`);
  assert.equal(gone.deleted_events, before.length + 3, 'the daily dates, the weekly one and the two single dates');
  const [calendarItem] = await rows("SELECT id FROM bin_items WHERE user_id = ? AND item_type = 'calendar' AND item_id = ?", [ids.member, team.id]);
  await call(blair, 'POST', `/api/bin/${calendarItem.id}/restore`, {});
  assert.deepEqual((await rows('SELECT id, recurrence_id FROM calendar_events WHERE series_id = ? ORDER BY id', [daily.series_key])).map(row => [row.id, row.recurrence_id]), before);
  assert.deepEqual((await datesOf(seriesId)).map(date => date.id), [d1]);

  // ── Saturdays moved to Sundays from a date after the clock change: the date before it keeps its id, tick and hour ──
  const weekend = (await call(blair, 'POST', '/api/calendar/events', { title: 'Weekend duty', start_time: at(change - 1, 8), end_time: at(change - 1, 9), calendar_id: team.id,
    repeat: { freq: 'WEEKLY', by_day: ['SA'], count: 3 }, time_zone: 'Europe/Berlin' })).event;
  const [w1, w2, w3] = (await datesOf(weekend.series_key)).map(date => date.id);
  await call(blair, 'PUT', ev(w1, '/todo-status'), { todo_status: 'done' });
  await call(blair, 'PUT', ev(w2), { start_time: at(change + 7, 7), end_time: at(change + 7, 8), repeat: { freq: 'WEEKLY', by_day: ['SU'], count: 3 } });
  assert.deepEqual((await datesOf(weekend.series_key)).map(date => [date.id, date.start_time, date.todo_status]),
    [[w1, at(change, 7), 'done'], [w2, at(change + 7, 7), null], [w3, at(change + 14, 7), null]], '09:00 in Berlin on each Sunday');
  // Back to Saturdays: a removed date stays removed.
  await call(blair, 'DELETE', ev(w1));
  await call(blair, 'PUT', ev(w2), { start_time: at(change + 6, 7), end_time: at(change + 6, 8), repeat: { freq: 'WEEKLY', by_day: ['SA'], count: 3 } });
  assert.deepEqual((await datesOf(weekend.series_key)).map(date => [date.id, date.start_time]), [[w2, at(change + 6, 7)], [w3, at(change + 13, 7)]]);

  // ── "Does not repeat" with another calendar: the date moves there as a single event ──
  const standup = (await call(blair, 'POST', '/api/calendar/events', { title: 'Stand-up', start_time: at(monday + 2, 8), end_time: at(monday + 2, 9), calendar_id: team.id,
    repeat: { freq: 'DAILY', count: 3 }, time_zone: 'UTC' })).event;
  await call(blair, 'PUT', ev(standup.id), { repeat: null, calendar_id: other.id });
  const unrepeated = (await call(blair, 'GET', ev(standup.id))).event;
  assert.deepEqual([unrepeated.calendar_id, unrepeated.series_key, (await datesOf(standup.series_key)).length], [other.id, null, 0]);

  // ── All-day events have the same dates for everyone: Blair writes them in Berlin, Alex reads and edits them in New York ──
  await pool.query("UPDATE users SET timezone = CASE id WHEN ? THEN 'Europe/Berlin' WHEN ? THEN 'America/New_York' END WHERE id IN (?, ?)", [ids.member, ids.manager, ids.member, ids.manager]);
  const family = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Family' })).calendar;
  const level = (permission: string) => call(blair, 'PUT', `/api/calendar/calendars/${family.id}/shares`, { principal: { kind: 'user', id: ids.manager }, permission });
  await level('edit');
  // The day of May, whole, on the clock of Berlin or of New York.
  const days = (first: number, last: number, offset: number, month = 4) => ({ all_day: true, start_time: new Date(Date.UTC(year, month, first, offset)).toISOString(), end_time: new Date(Date.UTC(year, month, last + 1, offset) - 60000).toISOString() });
  const [berlin, newYork] = [-2, 4];
  const make = async (title: string, body: object) => (await call(blair, 'POST', '/api/calendar/events', { title, calendar_id: family.id, ...body })).event;
  const birthday = await make('Birthday', { ...days(10, 10, berlin), repeat: { freq: 'MONTHLY', count: 3 } });
  const holiday = await make('Holiday', days(10, 10, berlin));
  const fair = await make('Fair', days(10, 12, berlin));
  const may = (day: number, month = 5) => `${year}-0${month}-${String(day).padStart(2, '0')}`;
  const datesSeen = async (client: Client, id: string) => { const { event } = await call(client, 'GET', ev(id)); return [event.start_date, event.end_date]; };
  for (const client of [blair, alex]) {
    assert.deepEqual([await datesSeen(client, birthday.id), await datesSeen(client, holiday.id), await datesSeen(client, fair.id)], [[may(10), may(10)], [may(10), may(10)], [may(10), may(12)]]);
  }
  await level('freebusy');
  const [seen] = (await call(alex, 'GET', `/api/calendar/events?calendar_ids=${family.id}`)).events.filter((event: FixtureValue) => event.id === fair.id);
  assert.deepEqual([seen.title, seen.start_date, seen.end_date, 'all_day_zone' in seen], ['Busy', may(10), may(12), false]);
  await level('edit');
  // Alex saves it with the times he was given, then on another day of his own.
  await call(alex, 'PUT', ev(holiday.id), { title: 'Bank holiday', all_day: true, start_time: holiday.start_time, end_time: holiday.end_time });
  assert.deepEqual(await datesSeen(blair, holiday.id), [may(10), may(10)]);
  await call(alex, 'PUT', ev(holiday.id), days(12, 13, newYork));
  assert.deepEqual([await datesSeen(blair, holiday.id), await datesSeen(alex, holiday.id)], [[may(12), may(13)], [may(12), may(13)]]);
  await call(alex, 'PUT', ev(holiday.id), { repeat: { freq: 'YEARLY' } });
  assert.deepEqual(await datesSeen(blair, holiday.id), [may(12), may(13)], 'a rule added keeps its dates');
  // One date of Blair's series, then all of them, moved by Alex; the series stays in Berlin.
  await call(alex, 'PUT', ev(birthday.id), days(11, 11, newYork));
  await call(blair, 'PUT', ev(birthday.id), { title: 'Birthday Jo', scope: 'series' });
  assert.deepEqual(await datesSeen(alex, birthday.id), [may(11), may(11)], 'one date moved, one day long');
  const [, june, july] = (await rows('SELECT id FROM calendar_events WHERE series_id = ? ORDER BY start_time', [birthday.series_key])).map(row => row.id);
  await call(alex, 'PUT', ev(june), { ...days(9, 9, newYork, 5), scope: 'series' });
  const zones = (await rows('SELECT DISTINCT all_day_zone FROM calendar_events WHERE series_id = ?', [birthday.series_key])).map(row => row.all_day_zone);
  assert.deepEqual([await datesSeen(blair, birthday.id), await datesSeen(blair, june), await datesSeen(blair, july), zones], [[may(11), may(11)], [may(9, 6), may(9, 6)], [may(9, 7), may(9, 7)], ['Europe/Berlin']]);
  // A zone the dates were not written in, as the upgrade can give (the owner's of that day) and an Undo by Alex sends, counts as none:
  // no wrong date is shown, and a date renamed meanwhile keeps its day in the series.
  await pool.query("UPDATE calendar_events SET all_day_zone = 'America/New_York' WHERE series_id = ?", [birthday.series_key]);
  assert.deepEqual(await datesSeen(blair, july), [undefined, undefined]);
  await call(blair, 'PUT', ev(july), { title: 'Birthday Kim' });
  const [{ ics: renamed }] = await rows('SELECT ics FROM calendar_series WHERE id = ?', [birthday.series_key]);
  assert.match(String(renamed).split('BEGIN:VEVENT').find(part => part.includes('Birthday Kim'))!, new RegExp(`DTSTART;VALUE=DATE:${year}0709\\s[^]*DTEND;VALUE=DATE:${year}0710\\s`));
  await call(blair, 'PUT', ev(july), { title: 'Birthday Jo', scope: 'series' });
  assert.deepEqual(await datesSeen(alex, july), [may(9, 7), may(9, 7)], 'known again once the series is written');
  await call(alex, 'PUT', ev(holiday.id), days(10, 10, berlin));
  assert.deepEqual(await datesSeen(blair, holiday.id), [undefined, undefined]);
  // Two days moved by a start alone onto the weekend the clocks go forward in Berlin, and back by an end alone: two days still.
  await call(blair, 'PUT', ev(fair.id), days(10, 11, berlin));
  await call(blair, 'PUT', ev(fair.id, '/todo-status'), { todo_status: 'time_moved', start_time: at(change - 1, -1) });
  assert.deepEqual(await datesSeen(blair, fair.id), [at(change - 1, 0).slice(0, 10), at(change, 0).slice(0, 10)]);
  await call(blair, 'PUT', ev(fair.id, '/todo-status'), { todo_status: 'time_moved', end_time: days(10, 11, berlin).end_time });
  assert.deepEqual(await datesSeen(blair, fair.id), [may(10), may(11)]);
  // Without a known zone there are no dates, as before; a timed event has none either.
  await pool.query('UPDATE users SET timezone = NULL WHERE id = ?', [ids.member]);
  const [unknown, sent] = [await make('Zone unknown', days(10, 10, berlin)), await make('Zone sent', { ...days(10, 10, berlin), time_zone: 'Europe/Berlin' })];
  await call(blair, 'PUT', ev(fair.id), { all_day: false });
  assert.deepEqual([await datesSeen(alex, unknown.id), await datesSeen(alex, sent.id), await datesSeen(alex, fair.id)], [[undefined, undefined], [may(10), may(10)], [undefined, undefined]]);
});
