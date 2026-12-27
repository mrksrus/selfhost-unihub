import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
process.env.TRUSTED_MAIL_HOSTS = 'localhost';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { startEwsFake } = require('./helpers/ews-fake.cts') as import('./helpers/ews-fake.cts').EwsFakeHelpers;

// An Exchange mailbox's calendars through the real request handler, with a
// made-up Exchange on a real HTTPS socket: what a sync brings and removes,
// what a write sends, and that nothing is ever sent for a meeting or into a
// read-only calendar, nor anything that could tell attendees.
test('Exchange calendars: sync by change key, removal only on "not found", series dates, writes, the bin and moves, meetings never changed', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const { ids, clients } = await seedPeople(t, pool);
  const blair = clients.member, userId = ids.member;
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const { zonedWallTimeToUtc } = require('../dist/src/services/calendar-ical') as typeof import('../src/services/calendar-ical');
  const calendarMove = require('../dist/src/services/calendar-move') as typeof import('../src/services/calendar-move');
  const ews = await startEwsFake();
  t.after(ews.close);

  const call = async (method: string, url: string, body?: unknown, status = 200): Promise<FixtureValue> => {
    const reply = await blair.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const query = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  // UniHub's rows of an Exchange event, by its id, earliest first.
  const rows = (href: string) => query(`SELECT e.* FROM calendar_events e JOIN calendar_event_external_refs r ON r.event_id = e.id
    JOIN calendar_remote_objects o ON o.id = r.remote_object_id WHERE o.href = ? ORDER BY e.start_time`, [href]);
  const writes = () => ews.requests.filter(request => ['CreateItem', 'UpdateItem', 'DeleteItem'].includes(request.operation!));
  const inFolder = (folder: string, subject: string) => ews.events.filter(event => event.folder === folder && event.subject === subject);
  const day = 86400000;
  const base = Math.floor(Date.now() / day) * day + 5 * day + 9 * 3600000;
  const zone = 'Pacific/Auckland';
  // Midnight of the UTC date of `ms` in the person's zone, far east of UTC.
  const midnight = (ms: number) => { const d = new Date(ms); return zonedWallTimeToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }, zone); };

  const mailId = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
    VALUES (?, ?, ?, 'exchange', ?, 'localhost', 'localhost', ?)`, [mailId, userId, ews.login, ews.login, encrypt(ews.password)]);
  ews.colleagues.set('sam@exchange.example.test', { id: 'sam-calendar', name: 'Calendar', write: false });
  const planning = ews.event('own-calendar', base, { subject: 'Planning', reminder: 15 });
  const holiday = ews.event('own-calendar', midnight(base + 2 * day), { subject: 'Holiday', allDay: true, end: midnight(base + 3 * day) });
  // A series whose first date was cancelled, its second changed, its third cancelled.
  const weekly = ews.event('own-calendar', base, { subject: 'Weekly' }, [base, base + 7 * day, base + 14 * day, base + 21 * day]);
  Object.assign(weekly.dates![1], { subject: 'Weekly (later)', body: 'Moved', start: base + 7 * day + 3600000, end: base + 7 * day + 7200000 });
  weekly.dates = [weekly.dates![1], weekly.dates![3]];
  const review = ews.event('own-calendar', base + 3600000, { subject: 'Review', body: 'Agenda', meeting: true, joinUrl: 'https://meet.example.test/join/1' });
  const dentist = ews.event('own-calendar', base + 4 * 3600000, { subject: 'Dentist' });
  const standup = ews.event('sam-calendar', base + 2 * 3600000, { subject: 'Standup' });

  const linked = (await call('PUT', `/api/mail/accounts/${mailId}/calendar`, { enabled: true, ews_url: ews.address, shared: ['sam@exchange.example.test'], time_zone: zone })).calendar;
  const accountId = linked.account.id;
  const sync = async (full = false) => (await call('POST', `/api/calendar/accounts/${accountId}/sync`, { full })).result;
  const calendarOf = async (externalId: string) => (await query('SELECT id FROM calendar_calendars WHERE external_id = ?', [externalId]))[0].id;
  await call('GET', '/api/calendar/calendars');
  const [{ id: list }] = await query("SELECT c.id FROM calendar_calendars c JOIN calendar_accounts a ON a.id = c.account_id WHERE c.user_id = ? AND a.provider = 'local'", [userId]);

  await t.test('the first sync: events, all-day in a zone far from UTC, a series with changed and cancelled dates, the reminder, a meeting', async () => {
    assert.equal((await sync()).ok, true);
    const [single] = await rows(planning.id);
    assert.deepEqual([single.title, single.reminders], ['Planning', [15]]);
    const [allDay] = await rows(holiday.id);
    assert.deepEqual([allDay.all_day, allDay.start_time.getTime(), allDay.all_day_zone], [1, midnight(base + 2 * day), zone], 'the day it is in Auckland');
    const dates = await rows(weekly.id);
    assert.deepEqual(dates.map(row => [row.title, row.description, row.start_time.getTime()]),
      [['Weekly (later)', 'Moved', base + 7 * day + 3600000], ['Weekly', null, base + 21 * day]], 'the cancelled first and third dates are not there');
    const [meeting] = await rows(review.id);
    assert.equal(meeting.description, 'Agenda\nhttps://meet.example.test/join/1');
    assert.equal((await call('GET', `/api/calendar/events/${meeting.id}`)).event.meeting, true);
    assert.equal((await call('GET', `/api/calendar/events/${single.id}`)).event.meeting, false);
    assert.equal((await rows(standup.id)).length, 1);
    // Only series and single events are stored, under the ids they were listed by.
    const stored = (await query('SELECT href FROM calendar_remote_objects')).map(row => row.href).sort();
    assert.deepEqual(stored, [planning, holiday, weekly, review, dentist, standup].map(event => event.id).sort());
    assert.equal(writes().length, 0, 'a sync writes nothing');
    assert.ok(!ews.requests.some(request => /<m:CalendarView[^>]*StartDate="([^"]*)" EndDate="([^"]*)"/.test(request.body)
      && Date.parse(/EndDate="([^"]*)"/.exec(request.body)![1]) - Date.parse(/StartDate="([^"]*)"/.exec(request.body)![1]) > 92 * day), 'views in slices');
  });

  await t.test('a change arrives in place; a view slice that fills is asked again; the window moving a day; a moved event', async () => {
    const [before] = await rows(planning.id);
    await pool.execute("UPDATE calendar_events SET todo_status = 'done' WHERE id = ?", [before.id]);
    planning.subject = 'Planning (room 2)'; ews.touch(planning);
    // At most two entries per view answer: each slice is halved until it holds two.
    ews.viewLimit = 2; ews.touch(weekly);
    assert.equal((await sync()).ok, true);
    ews.viewLimit = 1000;
    const [after] = await rows(planning.id);
    assert.deepEqual([after.id, after.title, after.todo_status], [before.id, 'Planning (room 2)', 'done']);
    assert.equal((await rows(weekly.id)).length, 2, 'every date despite the full slices');

    // A date came into the window, the series unchanged: read again once the day changed.
    weekly.dates!.push({ id: 'late-date', start: base + 28 * day, end: base + 28 * day + 3600000, original: base + 28 * day });
    await sync();
    assert.equal((await rows(weekly.id)).length, 2);
    await pool.execute('UPDATE calendar_calendars SET remote_expanded_on = UTC_DATE() - INTERVAL 1 DAY WHERE external_id = ?', ['own-calendar']);
    await sync();
    assert.equal((await rows(weekly.id)).length, 3);

    // Moved in Outlook to another calendar: a new id there, "not found" here; one event.
    const [moved] = await rows(dentist.id);
    Object.assign(dentist, { folder: 'own-team', id: 'dentist-in-team' });
    await sync();
    assert.equal((await query("SELECT id FROM calendar_events WHERE user_id = ? AND title = 'Dentist'", [userId])).length, 1);
    assert.equal((await rows('dentist-in-team'))[0].calendar_id, await calendarOf('own-team'));
    assert.notEqual(moved.calendar_id, await calendarOf('own-team'));
  });

  await t.test('an event goes only on "not found": not on a short listing, a listing without its end, a stopped batch, a busy answer, a refusal', async () => {
    ews.unlisted.add(planning.id);
    await sync();
    assert.equal((await rows(planning.id)).length, 1, 'left out of the listing but still there: kept');
    ews.refused.add(planning.id);
    await sync();
    ews.refused.delete(planning.id);
    assert.equal((await rows(planning.id)).length, 1, 'left out and refused: kept');
    ews.events.splice(ews.events.indexOf(planning), 1);
    for (const fault of [{ pageWithoutEnd: true }, { stopBatch: true }, { busy: 8 }]) {
      // Two left out, so the check of both is one batch.
      ews.unlisted.add(holiday.id);
      Object.assign(ews, fault);
      assert.equal((await sync()).ok, false, JSON.stringify(fault));
      Object.assign(ews, { pageWithoutEnd: false, stopBatch: false, busy: 0 });
      ews.unlisted.delete(holiday.id);
      assert.equal((await rows(planning.id)).length, 1, JSON.stringify(fault));
    }
    // A new entry Exchange will not show (a private one): neither stored nor counted unreadable.
    const secret = ews.event('own-team', base, { subject: 'Private' });
    ews.refused.add(secret.id);
    assert.equal((await sync()).ok, true);
    assert.equal((await rows(planning.id)).length, 0, 'gone once Exchange answers "not found"');
    assert.equal((await rows(secret.id)).length, 0);
    assert.equal((await query('SELECT sync_status FROM calendar_accounts WHERE id = ?', [accountId]))[0].sync_status, 'ok');

    holiday.start = NaN; ews.touch(holiday);
    await sync();
    assert.equal((await rows(holiday.id))[0].title, 'Holiday', 'the last readable copy stays');
    assert.match((await query('SELECT sync_error FROM calendar_accounts WHERE id = ?', [accountId]))[0].sync_error, /1 calendar entry could not be read/);
    holiday.start = midnight(base + 2 * day); ews.touch(holiday);
    await sync();
  });

  await t.test('writes: create (a lost answer makes one event), all-day in the person\'s zone, edit, one date and all dates, a conflict refuses and syncs', async () => {
    const calendarId = await calendarOf('own-calendar');
    const create = (title: string, extra = {}) => call('POST', '/api/calendar/events', { title, start_time: new Date(base + 30 * day).toISOString(), end_time: new Date(base + 30 * day + 3600000).toISOString(), calendar_id: calendarId, ...extra });
    const created = (await create('Optician')).event;
    const [posted] = writes();
    const [stored] = await query('SELECT o.uid FROM calendar_remote_objects o JOIN calendar_event_external_refs r ON r.remote_object_id = o.id WHERE r.event_id = ?', [created.id]);
    assert.ok(posted.body.includes(`<t:Value>${stored.uid}</t:Value>`), 'UniHub\'s UID goes with it');
    ews.loseNextCreate = true;
    const lost = (await create('Vet')).event;
    assert.equal(inFolder('own-calendar', 'Vet').length, 1);
    assert.equal((await rows(inFolder('own-calendar', 'Vet')[0].id))[0].id, lost.id);

    // All-day on the 15th in Auckland: midnight to midnight there, the zone named the Windows way.
    const away = (await create('Away', { all_day: true, start_time: new Date(midnight(base + 10 * day)).toISOString(), end_time: new Date(midnight(base + 11 * day)).toISOString() })).event;
    assert.match(writes().at(-1)!.body, /<t:TimeZoneDefinition Id="New Zealand Standard Time"\/>[\s\S]*<t:Start>\d{4}-\d\d-\d\dT00:00:00<\/t:Start>/);
    const [awayAtExchange] = inFolder('own-calendar', 'Away');
    assert.deepEqual([awayAtExchange.start, awayAtExchange.end, awayAtExchange.allDay], [midnight(base + 10 * day), midnight(base + 11 * day), true]);
    assert.equal(Date.parse((await call('GET', `/api/calendar/events/${away.id}`)).event.start_time), midnight(base + 10 * day));
    // Moved two days on from a device in New York: the date chosen there, whole in Auckland.
    const [date, next] = [12, 13].map(days => new Date(base + days * day).toISOString().slice(0, 10));
    const inNewYork = (of: string) => { const [year, month, on] = of.split('-').map(Number); return new Date(zonedWallTimeToUtc({ year, month, day: on }, 'America/New_York')).toISOString(); };
    const later = (await call('PUT', `/api/calendar/events/${away.id}`, { all_day: true, start_time: inNewYork(date), end_time: inNewYork(next), time_zone: 'America/New_York' })).event;
    assert.deepEqual([awayAtExchange.start, awayAtExchange.end, later.start_date, later.end_date], [midnight(base + 12 * day), midnight(base + 13 * day), date, date]);

    const [optician] = inFolder('own-calendar', 'Optician');
    const key = optician.changeKey;
    await call('PUT', `/api/calendar/events/${created.id}`, { title: 'Optician (moved)', reminders: [30] });
    assert.match(writes().at(-1)!.body, new RegExp(`ChangeKey="${key.replace(/[+/=]/g, '\\$&')}"`));
    assert.deepEqual([optician.subject, optician.reminder], ['Optician (moved)', 30]);

    const dates = await rows(weekly.id);
    await call('PUT', `/api/calendar/events/${dates[1].id}`, { title: 'Weekly (third)', scope: 'occurrence' });
    assert.deepEqual([weekly.dates![1].subject, weekly.subject], ['Weekly (third)', 'Weekly']);
    await call('PUT', `/api/calendar/events/${dates[1].id}`, { title: 'Weekly sync', scope: 'series' });
    assert.equal(weekly.subject, 'Weekly sync');
    const refused = await call('PUT', `/api/calendar/events/${dates[1].id}`, { start_time: new Date(base + 3600000).toISOString(), end_time: new Date(base + 7200000).toISOString(), scope: 'series' }, 400);
    assert.equal(refused.code, 'CALENDAR_SERIES_TIME');

    // Changed in Outlook since the last sync: Exchange refuses the stale change key, and the sync brings Outlook's version.
    optician.subject = 'Optician (Outlook)'; ews.touch(optician);
    assert.equal((await call('PUT', `/api/calendar/events/${created.id}`, { title: 'Mine' }, 409)).code, 'CALDAV_CONFLICT');
    assert.equal(optician.subject, 'Optician (Outlook)');
    await sync();
    assert.equal((await rows(optician.id))[0].title, 'Optician (Outlook)');

    // A refused login is not a lost UniHub session.
    const original = ews.password;
    ews.password = 'changed-at-the-company';
    assert.equal((await call('PUT', `/api/calendar/events/${created.id}`, { title: 'Mine' }, 409)).code, 'EWS_LOGIN_REJECTED');
    ews.password = original;
    assert.ok(writes().every(request => /SendToNone/.test(request.body)), 'every write tells nobody');
  });

  await t.test('meetings and read-only calendars refuse every write before a request leaves', async () => {
    const [meeting] = await rows(review.id);
    const [readOnly] = await rows(standup.id);
    const sent = writes().length;
    for (const id of [meeting.id, readOnly.id]) {
      assert.equal((await call('PUT', `/api/calendar/events/${id}`, { title: 'Changed' }, 403)).code, 'CALENDAR_READ_ONLY');
      assert.equal((await call('DELETE', `/api/calendar/events/${id}`, undefined, 403)).code, 'CALENDAR_READ_ONLY');
      assert.equal((await call('POST', `/api/calendar/events/${id}/move`, { calendar_id: list }, 403)).code, 'CALENDAR_READ_ONLY');
    }
    assert.equal((await call('PUT', `/api/calendar/events/${meeting.id}`, { title: 'x' }, 403)).error, 'Meetings are changed in Outlook.');
    assert.equal(writes().length, sent, 'nothing reached Exchange');
  });

  await t.test('delete to the bin and Exchange\'s Deleted Items, back into Exchange; one date and a whole series only under bin.delete; moves both ways', async () => {
    const policy = (value: string) => pool.execute("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.bin.delete', ?, 0) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)", [value]);
    const [optician] = inFolder('own-calendar', 'Optician (Outlook)');
    const [row] = await rows(optician.id);
    const [item] = (await call('DELETE', `/api/calendar/events/${row.id}`)).bin_item_ids;
    assert.ok(ews.deletedItems.includes(optician), 'in Deleted Items');
    // The create lands but its answer is lost, and Exchange is busy for the look after it: the restore waits.
    ews.loseNextCreate = true;
    const push = ews.requests.push;
    ews.requests.push = (...entries) => {
      if (entries[0]?.operation === 'CreateItem') { ews.requests.push = push; queueMicrotask(() => { ews.busy = 4; }); }
      return push.apply(ews.requests, entries);
    };
    await call('POST', `/api/bin/${item}/restore`, {});
    ews.busy = 0;
    await call('POST', `/api/bin/${item}/restore`, {});
    const back = inFolder('own-calendar', 'Optician (Outlook)');
    assert.equal(back.length, 1, 'created once again, once');
    assert.equal(back[0].unihubUid, row.uid, 'under its UID');
    assert.equal((await rows(back[0].id))[0].title, 'Optician (Outlook)');

    await policy('forbidden');
    const dates = await rows(weekly.id);
    const sent = writes().length;
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=occurrence`, undefined, 403);
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=series`, undefined, 403);
    assert.equal(writes().length, sent);
    await policy('allowed');
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=occurrence`);
    assert.equal(weekly.dates!.length, 2);
    assert.equal((await rows(weekly.id)).length, 2);
    const [seriesItem] = (await call('DELETE', `/api/calendar/events/${dates[0].id}?scope=series`)).bin_item_ids;
    assert.ok(ews.deletedItems.includes(weekly));
    assert.equal((await call('POST', `/api/bin/${seriesItem}/restore`, {}, 409)).code, 'BIN_RESTORE_NEEDS_CALENDAR', 'a series never comes back as less');

    // To a UniHub list and back into Exchange.
    const [moving] = await rows(back[0].id);
    await call('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: list });
    assert.ok(ews.deletedItems.includes(back[0]));
    await call('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: await calendarOf('own-calendar') });
    const again = inFolder('own-calendar', 'Optician (Outlook)');
    assert.equal(again.length, 1);
    assert.equal((await rows(again[0].id))[0].id, moving.id, 'the same row, linked to its new copy');

    // Exchange refuses the login: the move signs in once, waits as long as the sync does and goes on after a sync that worked.
    const original = ews.password;
    ews.password = 'changed-at-the-company';
    assert.equal((await sync()).ok, false);
    const refused = () => ews.requests.filter(request => request.auth === 'refused').length;
    const before = refused();
    assert.equal((await call('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: list }, 202)).pending, 'removing');
    assert.equal(refused(), before + 1, 'one sign-in for the move');
    const [waiting] = await query('SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), next_attempt_at) AS minutes FROM calendar_event_moves');
    assert.ok(waiting.minutes >= 359, `no retry after a minute: ${waiting.minutes}`);
    ews.password = original;
    assert.equal((await sync()).ok, true);
    await calendarMove.resumeDueMoves();
    assert.ok(ews.deletedItems.includes(again[0]), 'removed once the login works again');
    assert.equal((await query('SELECT id FROM calendar_event_moves')).length, 0);
    assert.ok(writes().every(request => /SendToNone/.test(request.body)));
  });

  await t.test('a calendar created in Outlook below Calendar; a second of the same name refused; its colour kept in UniHub', async () => {
    const made = (await call('POST', '/api/calendar/calendars', { account_id: accountId, name: 'Rota', color: '#38bdf8' })).calendar;
    const folder = ews.folders.find(item => item.name === 'Rota')!;
    assert.match(ews.requests.filter(request => request.operation === 'CreateFolder').at(-1)!.body, /<t:DistinguishedFolderId Id="calendar"\/>/);
    assert.deepEqual([made.external_id, made.color], [folder.id, '#38bdf8'], 'in UniHub at once, in the colour asked for');
    assert.equal((await blair.request('POST', '/api/calendar/calendars', { account_id: accountId, name: 'Rota' })).body.code, 'CALENDAR_CREATE_REFUSED');
    await call('PUT', `/api/calendar/calendars/${made.id}`, { color: '#facc15' });
    await sync(true);
    const shown = (await call('GET', '/api/calendar/calendars')).calendars.find((item: FixtureValue) => item.id === made.id);
    assert.deepEqual([shown.color, shown.color_kept, shown.own_color], ['#facc15', 'unihub', true], 'Exchange keeps no colour; no sync takes it');
  });
});
