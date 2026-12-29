import type { FixtureValue, With } from './helpers/test-types.cts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');

// This file runs in its own test process against an empty disposable _test DB.
// ensureSchema needs synthetic first-run bootstrap inputs before config is loaded.
process.env.BOOTSTRAP_ADMIN_EMAIL = 'calendar-fixture-admin@example.test';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'synthetic-calendar-fixture-admin-2026';
process.env.ENCRYPTION_KEY ||= 'calendar-sync-mysql-test-key';

const crypto = (require('node:crypto') as typeof import('node:crypto'));
const mysql = require('mysql2/promise') as typeof import('mysql2/promise');
const { getDb, setDb } = require('../dist/src/state') as typeof import('../src/state');

const BASE = 'https://dav.example.test';
const CALENDAR_HREF = '/dav/calendars/person/work/';

function icsDate(ms: number) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function eventIcs(uid: FixtureValue, title: FixtureValue, startMs: FixtureValue, extra: string[] = []) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UniHub test//EN', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20261001T000000Z',
    `DTSTART:${icsDate(startMs)}`, `DTEND:${icsDate(startMs + 3600000)}`, `SUMMARY:${title}`, ...extra, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

test('calendar sync keeps unreadable entries, refuses unlinked writes, honours the calendar gate and links only mail calendars',
  { skip: !process.env.MYSQL_TEST_HOST }, async (t) => {
    const options = { host: process.env.MYSQL_TEST_HOST, port: Number(process.env.MYSQL_TEST_PORT || 3306),
      user: process.env.MYSQL_TEST_USER || 'unihub_test', password: process.env.MYSQL_TEST_PASSWORD || 'test-db-password',
      database: process.env.MYSQL_TEST_DATABASE || 'unihub_test', timezone: '+00:00' };
    const connection = await mysql.createConnection(options);
    const pool = mysql.createPool({ ...options, connectionLimit: 4 });
    const previous = getDb();
    const caldav = require('../dist/src/services/caldav') as typeof import('../src/services/caldav');
    const stubbed = ['listCalendars', 'listCalendarObjects', 'fetchCalendarObjects', 'resourceGone', 'putCalendarObject', 'deleteCalendarObject', 'findCalDavServer', 'fetchIcsFeed'] as const;
    const originals = Object.fromEntries(stubbed.map(name => [name, caldav[name]]));
    let ownsDatabase = false;
    t.after(async () => {
      Object.assign(caldav, originals);
      setDb(previous);
      try {
        if (ownsDatabase) {
          await connection.execute('SET FOREIGN_KEY_CHECKS = 0');
          try {
            const [tables] = await connection.query<RowDataPacket[]>('SHOW TABLES');
            for (const row of tables) {
              const table = Object.values(row)[0];
              assert.match((table as string), /^[a-z_]+$/);
              await connection.execute(`DROP TABLE \`${table}\``);
            }
          } finally { await connection.execute('SET FOREIGN_KEY_CHECKS = 1'); }
        }
      } finally { await pool.end(); await connection.end(); }
    });
    assert.match(process.env.MYSQL_TEST_DATABASE || '', /_test$/, 'Use an empty disposable test database');
    const [existing] = await connection.query<RowDataPacket[]>('SHOW TABLES');
    assert.equal(existing.length, 0, 'Refusing to change a nonempty database');
    ownsDatabase = true;
    setDb(pool);
    await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();

    const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
    const calendarSync = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');
    const { meetingSql } = require('../dist/src/services/calendar') as typeof import('../src/services/calendar');
    const calendarAccounts = require('../dist/src/services/calendar-accounts') as typeof import('../src/services/calendar-accounts');
    const { setUserModules } = require('../dist/src/services/module-settings') as typeof import('../src/services/module-settings');

    // One CalDAV server with one calendar; tests change its objects directly.
    const remote = { ctag: '1', objects: new Map() };
    const serverWrites: FixtureValue[] = [];
    caldav.listCalendars = async () => [{ href: CALENDAR_HREF, url: `${BASE}${CALENDAR_HREF}`, displayName: 'Work', ctag: remote.ctag, readOnly: false }] as FixtureValue;
    caldav.listCalendarObjects = async () => [...remote.objects].map(([href, object]) => ({ href, url: `${BASE}${href}`, etag: object.etag }));
    // A multiget leaves out what the server no longer has.
    caldav.fetchCalendarObjects = async ({ objects }) => objects.filter(item => remote.objects.has(item.href))
      .map((item) => ({ href: item.href, etag: remote.objects.get(item.href).etag, ics: remote.objects.get(item.href).ics }));
    caldav.resourceGone = async ({ url, kind }) => kind === 'calendar' ? !url.endsWith(CALENDAR_HREF) : !remote.objects.has(new URL(url).pathname);
    caldav.putCalendarObject = async (args) => { serverWrites.push(['put', args.url]); return { etag: '"put"' }; };
    caldav.deleteCalendarObject = async (args) => { serverWrites.push(['delete', args.url]); };

    const users: FixtureValue = {};
    for (const name of ['sync', 'gate', 'link']) {
      users[name] = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [users[name], `${name}@example.test`, 'synthetic-hash']);
    }
    async function insertMail(userId: string, email: FixtureValue) {
      const id = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        "INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, username, encrypted_password, is_active) VALUES (?, ?, ?, 'custom', 'imap.example.test', ?, ?, TRUE)",
        [id, userId, email, email, encrypt('synthetic-mail-password')]
      );
      return id;
    }
    async function insertCalDav(userId: string, email: FixtureValue, config: FixtureValue, mailAccountId: FixtureValue = null, password = 'synthetic-dav-password') {
      const id = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        `INSERT INTO calendar_accounts (id, user_id, provider, account_email, display_name, username, encrypted_password, base_url, provider_config, is_active, mail_account_id)
         VALUES (?, ?, 'caldav', ?, 'Calendar', ?, ?, ?, ?, TRUE, ?)`,
        [id, userId, email, email, encrypt(password), `${BASE}/dav/calendars/person/`, JSON.stringify(config), mailAccountId]
      );
      // Accounts are linked oldest first; keep creation order distinct.
      await new Promise(resolve => setTimeout(resolve, 1100));
      return id;
    }
    const current = { server: { url: BASE, source: 'discovered', label: 'dav.example.test' }, principalHref: '/dav/principals/person/' };
    const legacy = { principalHref: '/dav/principals/person/' };

    await t.test('an unreadable server copy keeps the last readable event and its ToDo state', async () => {
      const userId = users.sync;
      const accountId = await insertCalDav(userId, 'sync@example.test', current);
      const href = `${CALENDAR_HREF}meeting.ics`;
      const start = Date.now() + 2 * 86400000;
      remote.objects.set(href, { etag: '"a1"', ics: eventIcs('meeting@example.test', 'Planning', start) });
      const first = await calendarSync.syncCalendarAccount(accountId, { userId });
      assert.equal((first as With<typeof first, 'unreadable'>).unreadable, 0);
      const [[event]] = await connection.execute<RowDataPacket[]>('SELECT id, title FROM calendar_events WHERE user_id = ?', [userId]);
      assert.equal(event.title, 'Planning');
      await connection.execute<ResultSetHeader>("UPDATE calendar_events SET todo_status = 'done' WHERE id = ?", [event.id]);

      remote.ctag = '2';
      remote.objects.set(href, { etag: '"a2"', ics: 'This is not a calendar object' });
      const second = await calendarSync.syncCalendarAccount(accountId, { userId });
      assert.equal((second as With<typeof second, 'unreadable'>).unreadable, 1);
      const [kept] = await connection.execute<RowDataPacket[]>('SELECT id, title, todo_status FROM calendar_events WHERE user_id = ?', [userId]);
      assert.deepEqual(kept.map((row) => ({ ...row })), [{ id: event.id, title: 'Planning', todo_status: 'done' }]);
      const [[object]] = await connection.execute<RowDataPacket[]>('SELECT etag, ics FROM calendar_remote_objects WHERE account_id = ?', [accountId]);
      assert.equal(object.etag, '"a1"', 'the ETag of the unreadable copy is not kept, so it is downloaded again');
      assert.match(object.ics, /SUMMARY:Planning/);
      const [[account]] = await connection.execute<RowDataPacket[]>('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [accountId]);
      assert.equal(account.sync_status, 'error');
      assert.match(account.sync_error, /1 calendar entry could not be read/);
      const [[calendar]] = await connection.execute<RowDataPacket[]>('SELECT remote_ctag FROM calendar_calendars WHERE account_id = ?', [accountId]);
      assert.equal(calendar.remote_ctag, null, 'the calendar is listed again on the next sync');

      // The server copy becomes readable again without a calendar change.
      remote.objects.set(href, { etag: '"a3"', ics: eventIcs('meeting@example.test', 'Planning (moved room)', start) });
      const third = await calendarSync.syncCalendarAccount(accountId, { userId });
      assert.equal((third as With<typeof third, 'unreadable'>).unreadable, 0);
      const [updated] = await connection.execute<RowDataPacket[]>('SELECT id, title, todo_status FROM calendar_events WHERE user_id = ?', [userId]);
      assert.deepEqual(updated.map((row) => ({ ...row })), [{ id: event.id, title: 'Planning (moved room)', todo_status: 'done' }]);
      const [[recovered]] = await connection.execute<RowDataPacket[]>('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [accountId]);
      assert.deepEqual({ ...recovered }, { sync_status: 'ok', sync_error: null });

      // 0.17.0 stored an unreadable copy with the server's current ETag. The
      // daily expansion finds it, and the next sync downloads it again.
      const [[workCalendar]] = await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_calendars WHERE account_id = ?', [accountId]);
      const storedHref = `${CALENDAR_HREF}review.ics`;
      remote.objects.set(storedHref, { etag: '"b1"', ics: eventIcs('review@example.test', 'Review', start) });
      await connection.execute<ResultSetHeader>(
        'INSERT INTO calendar_remote_objects (id, user_id, account_id, calendar_id, href, href_hash, etag, ics) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), userId, accountId, workCalendar.id, storedHref, crypto.createHash('sha256').update(storedHref).digest('hex'), '"b1"', 'This is not a calendar object']
      );
      await connection.execute<ResultSetHeader>('UPDATE calendar_calendars SET remote_expanded_on = NULL WHERE id = ?', [workCalendar.id]);
      assert.equal(((await calendarSync.syncCalendarAccount(accountId, { userId })) as FixtureValue).unreadable, 1);
      assert.equal(((await calendarSync.syncCalendarAccount(accountId, { userId })) as FixtureValue).unreadable, 0);
      const [titles] = await connection.execute<RowDataPacket[]>('SELECT title FROM calendar_events WHERE user_id = ? ORDER BY title', [userId]);
      assert.deepEqual(titles.map((row) => row.title), ['Planning (moved room)', 'Review']);

      // An event from before 0.17 has a reference but no server copy yet.
      const legacyEventId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        "INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time) VALUES (?, ?, ?, 'Old import', UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 1 HOUR)",
        [legacyEventId, userId, workCalendar.id]
      );
      await connection.execute<ResultSetHeader>(
        "INSERT INTO calendar_event_external_refs (id, user_id, event_id, calendar_id, account_id, provider, external_event_id) VALUES (?, ?, ?, ?, ?, 'caldav', 'old-import')",
        [crypto.randomUUID(), userId, legacyEventId, workCalendar.id, accountId]
      );
      const [[legacyEvent]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_events WHERE id = ?', [legacyEventId]);
      serverWrites.length = 0;
      await assert.rejects(calendarSync.pushEventDelete({ userId, event: legacyEvent as FixtureValue, scope: 'occurrence' }), { code: 'CALENDAR_SYNC_PENDING', status: 409 });
      // Its move is refused the same way (calendar-move-mysql-integration.test.cts).
      await assert.rejects(calendarSync.pushEventUpdate({ userId, event: legacyEvent as FixtureValue, changes: { title: 'Renamed' }, scope: 'occurrence' }), { code: 'CALENDAR_SYNC_PENDING' });
      assert.deepEqual(serverWrites, []);
      // A linked event is still deleted on the server.
      await calendarSync.pushEventDelete({ userId, event: { ...event, calendar_id: workCalendar.id } as FixtureValue, scope: 'occurrence' });
      assert.deepEqual(serverWrites, [['delete', `${BASE}${href}`]]);

      // In progress on the event and a subtask is UniHub's own note: nothing goes to the server, a sync keeps it, the server's delete takes it.
      const routes = require('../dist/src/routes/calendar') as typeof import('../src/routes/calendar');
      const request = (url: string) => ({ url, headers: { host: 'localhost' } }) as FixtureValue;
      const standupHref = `${CALENDAR_HREF}standup.ics`;
      remote.ctag = '3';
      remote.objects.set(standupHref, { etag: '"s1"', ics: eventIcs('standup@example.test', 'Standup', start) });
      await calendarSync.syncCalendarAccount(accountId, { userId });
      const [[standup]] = await connection.execute<RowDataPacket[]>("SELECT id FROM calendar_events WHERE user_id = ? AND title = 'Standup'", [userId]);
      serverWrites.length = 0;
      const started: FixtureValue = await routes['PUT /api/calendar/events/:id/todo-status'](request(`/api/calendar/events/${standup.id}/todo-status`), userId, { todo_status: 'in_progress' });
      assert.equal(started.event?.todo_status, 'in_progress', JSON.stringify(started));
      const step: FixtureValue = await routes['POST /api/calendar/events/:id/subtasks'](request(`/api/calendar/events/${standup.id}/subtasks`), userId, { title: 'Book a room', state: 'in_progress' });
      assert.equal(step.subtask?.state, 'in_progress', JSON.stringify(step));
      assert.deepEqual(serverWrites, [], 'nothing sent to the server');
      remote.ctag = '4';
      remote.objects.set(standupHref, { etag: '"s2"', ics: eventIcs('standup@example.test', 'Standup (new room)', start) });
      await calendarSync.syncCalendarAccount(accountId, { userId });
      const [[synced]] = await connection.execute<RowDataPacket[]>('SELECT e.title, e.todo_status, s.in_progress FROM calendar_events e JOIN calendar_event_subtasks s ON s.event_id = e.id WHERE e.id = ?', [standup.id]);
      assert.deepEqual({ ...synced }, { title: 'Standup (new room)', todo_status: 'in_progress', in_progress: 1 }, 'a sync keeps it');
      remote.ctag = '5';
      remote.objects.delete(standupHref);
      await calendarSync.syncCalendarAccount(accountId, { userId });
      assert.equal((await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_events WHERE id = ?', [standup.id]))[0].length, 0, 'deleted at the server, gone with its state');
      assert.equal((await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_event_subtasks WHERE event_id = ?', [standup.id]))[0].length, 0);
      assert.deepEqual(serverWrites, []);
    });

    await t.test('an event is answered in its calendar\'s colour, a shared calendar\'s in the person\'s own colour for it', async () => {
      const [userId, ownerId] = [crypto.randomUUID(), crypto.randomUUID()];
      for (const [id, email] of [[userId, 'colours@example.test'], [ownerId, 'colours-owner@example.test']]) {
        await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [id, email, 'synthetic-hash']);
      }
      const accountId = await insertCalDav(userId, 'colours@example.test', current);
      await calendarSync.syncCalendarAccount(accountId, { userId });
      const [[work]] = await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_calendars WHERE account_id = ?', [accountId]);
      await connection.execute<ResultSetHeader>("UPDATE calendar_calendars SET color = '#0f766e' WHERE id = ?", [work.id]);
      const routes = require('../dist/src/routes/calendar') as typeof import('../src/routes/calendar');
      const request = (url: string) => ({ url, headers: { host: 'localhost' } }) as FixtureValue;
      const start = Date.now() + 4 * 86400000;
      // The event form sends its own blue whatever the calendar.
      const made: FixtureValue = await routes['POST /api/calendar/events'](request('/api/calendar/events'), userId,
        { title: 'Dentist', calendar_id: work.id, color: '#3b82f6', start_time: new Date(start).toISOString(), end_time: new Date(start + 3600000).toISOString() });
      assert.equal(made.event.color, '#0f766e');

      // Another person's calendar shared with them, in a colour of their own.
      const [ownerAccount, team] = [crypto.randomUUID(), crypto.randomUUID()];
      await connection.execute<ResultSetHeader>("INSERT INTO calendar_accounts (id, user_id, provider, display_name, is_active) VALUES (?, ?, 'local', 'Local', TRUE)", [ownerAccount, ownerId]);
      await connection.execute<ResultSetHeader>("INSERT INTO calendar_calendars (id, user_id, account_id, name, color) VALUES (?, ?, ?, 'Team', '#9333ea')", [team, ownerId, ownerAccount]);
      await connection.execute<ResultSetHeader>("INSERT INTO calendar_events (id, user_id, calendar_id, title, color, start_time, end_time) VALUES (UUID(), ?, ?, 'Rota', '#3b82f6', UTC_TIMESTAMP() + INTERVAL 1 DAY, UTC_TIMESTAMP() + INTERVAL 25 HOUR)", [ownerId, team]);
      await connection.execute<ResultSetHeader>("INSERT INTO grants (id, resource_kind, resource_id, principal_kind, principal_id, permission) VALUES (UUID(), 'calendar', ?, 'user', ?, 'read')", [team, userId]);
      await (require('../dist/src/services/calendar-shares') as typeof import('../src/services/calendar-shares')).setCalendarView(userId, team, { color: '#f59e0b' });

      const listed: FixtureValue = await routes['GET /api/calendar/events'](request('/api/calendar/events'), userId);
      assert.deepEqual(listed.events.filter((event: FixtureValue) => ['Dentist', 'Rota'].includes(event.title)).map((event: FixtureValue) => [event.title, event.color]).sort(),
        [['Dentist', '#0f766e'], ['Rota', '#f59e0b']]);
      const ownerView: FixtureValue = await routes['GET /api/calendar/events'](request('/api/calendar/events'), ownerId);
      assert.deepEqual(ownerView.events.map((event: FixtureValue) => [event.title, event.color]), [['Rota', '#9333ea']]);
    });

    await t.test('a series time change with an attendee answers replaced, after the server write, without a false error', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'series@example.test', 'synthetic-hash']);
      const accountId = await insertCalDav(userId, 'series@example.test', current);
      const href = `${CALENDAR_HREF}standup.ics`;
      const start = Date.now() + 3 * 86400000;
      remote.ctag = 'series-1';
      remote.objects.set(href, { etag: '"s1"', ics: eventIcs('standup@example.test', 'Standup', start, ['RRULE:FREQ=DAILY;COUNT=3']) });
      try {
        await calendarSync.syncCalendarAccount(accountId, { userId });
        const [occurrences] = await connection.execute<RowDataPacket[]>("SELECT id, start_time FROM calendar_events WHERE user_id = ? AND title = 'Standup' ORDER BY start_time", [userId]);
        assert.equal(occurrences.length, 3);
        const edited = occurrences[1];
        await connection.execute<ResultSetHeader>(
          "INSERT INTO calendar_event_attendees (id, user_id, event_id, email) VALUES (?, ?, ?, 'guest@example.test')",
          [crypto.randomUUID(), userId, edited.id]
        );
        const routes = require('../dist/src/routes/calendar') as typeof import('../src/routes/calendar');
        const movedStart = new Date(edited.start_time).getTime() + 3600000;
        serverWrites.length = 0;
        const result: FixtureValue = await routes['PUT /api/calendar/events/:id'](
          { url: `/api/calendar/events/${edited.id}`, headers: { host: 'localhost' } } as FixtureValue, userId,
          { start_time: new Date(movedStart).toISOString(), end_time: new Date(movedStart + 3600000).toISOString(), attendees: [{ email: 'guest@example.test' }], scope: 'series' }
        );
        assert.deepEqual(serverWrites, [['put', `${BASE}${href}`]]);
        assert.deepEqual(result, { event: null, replaced: true, scope: 'series' });
        const [rebuilt] = await connection.execute<RowDataPacket[]>("SELECT id, start_time FROM calendar_events WHERE user_id = ? AND title = 'Standup' ORDER BY start_time", [userId]);
        assert.equal(rebuilt.length, 3);
        assert.ok(rebuilt.every(row => !occurrences.some(old => old.id === row.id)), 'every occurrence row was replaced');
        assert.deepEqual(rebuilt.map(row => new Date(row.start_time).getTime()), occurrences.map(row => new Date(row.start_time).getTime() + 3600000));
        const [attendees] = await connection.execute<RowDataPacket[]>('SELECT event_id FROM calendar_event_attendees WHERE user_id = ?', [userId]);
        assert.deepEqual(attendees, [], 'no attendee row is written for the vanished id');
      } finally {
        remote.objects.delete(href);
        remote.ctag = 'series-2';
      }
    });

    await t.test('a series moved for all dates over a clock change: the server and UniHub have every date at its hour, once', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>("INSERT INTO users (id, email, password_hash, timezone) VALUES (?, 'clock@example.test', 'synthetic-hash', 'Europe/Berlin')", [userId]);
      const accountId = await insertCalDav(userId, 'clock@example.test', current);
      const href = `${CALENDAR_HREF}duty.ics`;
      // Saturdays from eight days before next year's change to summer time in Berlin, the first after it removed and the next changed.
      const year = new Date().getUTCFullYear() + 1, sunday = 31 - new Date(Date.UTC(year, 2, 31)).getUTCDay();
      const day = (offset: number, hour: number) => new Date(Date.UTC(year, 2, sunday + offset, hour));
      const local = (offset: number, hour: number) => `;TZID=Europe/Berlin:${day(offset, hour).toISOString().replace(/[-:]/g, '').slice(0, 15)}`;
      const vevent = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:duty@example.test', 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT'];
      remote.ctag = 'clock-1';
      remote.objects.set(href, { etag: '"c1"', ics: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Test//EN',
        ...vevent('SUMMARY:Duty', `DTSTART${local(-8, 9)}`, `DTEND${local(-8, 10)}`, 'RRULE:FREQ=WEEKLY;BYDAY=SA;COUNT=5', `EXDATE${local(6, 9)}`),
        ...vevent('SUMMARY:Duty swapped', `RECURRENCE-ID${local(13, 9)}`, `DTSTART${local(13, 15)}`, `DTEND${local(13, 16)}`), 'END:VCALENDAR'].join('\r\n') });
      const put = caldav.putCalendarObject;
      caldav.putCalendarObject = async ({ ics }) => { remote.objects.set(href, { etag: '"c2"', ics }); remote.ctag = 'clock-2'; return { etag: '"c2"' }; };
      try {
        await calendarSync.syncCalendarAccount(accountId, { userId });
        const shown = async () => (await connection.execute<RowDataPacket[]>('SELECT id, title, start_time FROM calendar_events WHERE user_id = ? AND title LIKE \'Duty%\' ORDER BY start_time', [userId]))[0];
        const at = (offset: number, hour: number) => day(offset, hour).toISOString();
        const before = await shown();
        assert.deepEqual(before.map(row => new Date(row.start_time).toISOString()), [at(-8, 8), at(-1, 8), at(13, 13), at(20, 7)]);
        // The Saturday before the change, to the Sunday of the change.
        const routes = require('../dist/src/routes/calendar') as typeof import('../src/routes/calendar');
        const answer: FixtureValue = await routes['PUT /api/calendar/events/:id']({ url: `/api/calendar/events/${before[1].id}`, headers: { host: 'localhost' } } as FixtureValue, userId,
          { start_time: at(0, 7), end_time: at(0, 8), scope: 'series' });
        assert.equal(answer.error, undefined, String(answer.error));
        const moved = [['Duty', at(-7, 8)], ['Duty', at(0, 7)], ['Duty swapped', at(13, 13)], ['Duty', at(21, 7)]];
        assert.deepEqual((await shown()).map(row => [row.title, new Date(row.start_time).toISOString()]), moved);
        // The server's copy read anew says the same.
        const { ics } = remote.objects.get(href);
        assert.match(ics, new RegExp(`EXDATE${local(7, 9)}`));
        assert.match(ics, new RegExp(`RECURRENCE-ID${local(14, 9)}`));
        remote.objects.set(href, { etag: '"c3"', ics });
        remote.ctag = 'clock-3';
        await calendarSync.syncCalendarAccount(accountId, { userId });
        assert.deepEqual((await shown()).map(row => [row.title, new Date(row.start_time).toISOString()]), moved);
      } finally {
        caldav.putCalendarObject = put;
        remote.objects.delete(href);
        remote.ctag = 'clock-4';
      }
    });

    await t.test('an event with attendees on the server is not changed from UniHub; one with only an organiser or an email reminder\'s attendee is', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'meeting@example.test', 'synthetic-hash']);
      const accountId = await insertCalDav(userId, 'meeting@example.test', current);
      const meetingHref = `${CALENDAR_HREF}review-meeting.ics`, plainHref = `${CALENDAR_HREF}plain.ics`, reminderHref = `${CALENDAR_HREF}reminder.ics`, wordsHref = `${CALENDAR_HREF}words.ics`;
      const start = Date.now() + 4 * 86400000;
      remote.ctag = 'meeting-1';
      remote.objects.set(meetingHref, { etag: '"m1"', ics: eventIcs('review-meeting@example.test', 'Board meeting', start, ['ORGANIZER:mailto:sam@example.test', 'ATTENDEE:mailto:meeting@example.test']) });
      remote.objects.set(plainHref, { etag: '"p1"', ics: eventIcs('plain@example.test', 'Plain', start, ['ORGANIZER:mailto:meeting@example.test']) });
      remote.objects.set(reminderHref, { etag: '"r1"', ics: eventIcs('reminder@example.test', 'Reminder', start,
        ['BEGIN:VALARM', 'ACTION:EMAIL', 'TRIGGER:-PT15M', 'SUMMARY:Soon', 'DESCRIPTION:Soon', 'ATTENDEE:mailto:meeting@example.test', 'END:VALARM']) });
      // The words of a reminder inside a description hide no attendee.
      remote.objects.set(wordsHref, { etag: '"w1"', ics: eventIcs('words@example.test', 'Words', start,
        [`DESCRIPTION:${'BEGIN:VALARM'.repeat(4000)}`, 'ATTENDEE:mailto:meeting@example.test', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:Soon', 'END:VALARM']) });
      try {
        await calendarSync.syncCalendarAccount(accountId, { userId });
        const [[meeting]] = await connection.execute<RowDataPacket[]>("SELECT * FROM calendar_events WHERE user_id = ? AND title = 'Board meeting'", [userId]);
        const [[plain]] = await connection.execute<RowDataPacket[]>("SELECT * FROM calendar_events WHERE user_id = ? AND title = 'Plain'", [userId]);
        const [[reminder]] = await connection.execute<RowDataPacket[]>("SELECT * FROM calendar_events WHERE user_id = ? AND title = 'Reminder'", [userId]);
        // The event answer's meeting flag says what the refusal does.
        const [flags] = await connection.execute<RowDataPacket[]>(`SELECT e.title, ${meetingSql('e')} AS meeting FROM calendar_events e WHERE e.user_id = ? AND e.title IN ('Board meeting', 'Plain', 'Reminder', 'Words') ORDER BY e.title`, [userId]);
        assert.deepEqual(flags.map(row => [row.title, Number(row.meeting)]), [['Board meeting', 1], ['Plain', 0], ['Reminder', 0], ['Words', 1]]);
        const [[words]] = await connection.execute<RowDataPacket[]>("SELECT id FROM calendar_events WHERE user_id = ? AND title = 'Words'", [userId]);
        // A server's broken answer, reminders that never end or very many of them, is read in time that grows with its size.
        for (const [text, expected] of [['\nBEGIN:VALARM\nEND: VALARM', 1], ['\nBEGIN:VALARM\nATTENDEE:mailto:a@example.test\nEND:VALARM', 0]] as const) {
          await connection.execute<ResultSetHeader>(`UPDATE calendar_remote_objects o JOIN calendar_event_external_refs r ON r.remote_object_id = o.id SET o.ics = ? WHERE r.event_id = ?`,
            [`BEGIN:VEVENT${text.repeat(10_000)}${expected ? '\nATTENDEE:mailto:a@example.test' : ''}\nEND:VEVENT`, words.id]);
          const started = performance.now();
          const [[broken]] = await connection.execute<RowDataPacket[]>(`SELECT ${meetingSql('e')} AS meeting FROM calendar_events e WHERE e.id = ?`, [words.id]);
          assert.equal(Number(broken.meeting), expected);
          assert.ok(performance.now() - started < 2000, `read in ${Math.round(performance.now() - started)} ms`);
        }
        serverWrites.length = 0;
        await assert.rejects(calendarSync.pushEventUpdate({ userId, event: meeting as FixtureValue, changes: { title: 'Renamed' } }),
          { code: 'CALENDAR_READ_ONLY', status: 403, message: 'Meetings are changed in your calendar app.' });
        await assert.rejects(calendarSync.pushEventDelete({ userId, event: meeting as FixtureValue, scope: 'series' }), { code: 'CALENDAR_READ_ONLY' });
        assert.deepEqual(serverWrites, []);
        await calendarSync.pushEventUpdate({ userId, event: plain as FixtureValue, changes: { title: 'Plain (renamed)' } });
        await calendarSync.pushEventUpdate({ userId, event: reminder as FixtureValue, changes: { title: 'Reminder (renamed)' } });
        assert.deepEqual(serverWrites, [['put', `${BASE}${plainHref}`], ['put', `${BASE}${reminderHref}`]]);
      } finally {
        remote.objects.delete(meetingHref);
        remote.objects.delete(plainHref);
        remote.objects.delete(reminderHref);
        remote.objects.delete(wordsHref);
        remote.ctag = 'meeting-2';
      }
    });

    await t.test('a CalDAV calendar of a mail account converted to Microsoft sign-in never sends its token as a password', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'converted@example.test', 'synthetic-hash']);
      const mailId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        "INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, username, encrypted_password, is_active) VALUES (?, ?, 'converted@example.test', 'microsoft', 'outlook.office365.com', 'converted@example.test', ?, TRUE)",
        [mailId, userId, encrypt('synthetic-refresh-token')]);
      const accountId = await insertCalDav(userId, 'converted@example.test', { ...current, mailLinked: true }, mailId);
      await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET encrypted_password = NULL WHERE id = ?', [accountId]);
      const passwords: unknown[] = [];
      const list = caldav.listCalendars;
      caldav.listCalendars = async args => { passwords.push(args.password); return list(args); };
      try {
        await assert.rejects(calendarSync.resolveLogin({ id: accountId, user_id: userId } as FixtureValue), { code: 'MAIL_CALENDAR_UNLINKED' });
        assert.deepEqual(await calendarSync.syncCalendarAccount(accountId, { userId }), { skipped: true, reason: 'mail-unlinked' });
        assert.deepEqual(passwords, []);
        const [[account]] = await connection.execute<RowDataPacket[]>('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [accountId]);
        assert.equal(account.sync_status, 'paused');
        assert.match(account.sync_error, /Microsoft sign-in/);
      } finally {
        caldav.listCalendars = list;
      }
    });

    await t.test('a Google mailbox\'s calendar sends its token only to Google\'s CalDAV, renewed before a date goes for good; one elsewhere gets nothing', async () => {
      const oauth = require('../dist/src/services/google-oauth') as FixtureValue;
      const { installGoogleFake, registerGoogle } = require('./helpers/google-fake.cts') as import('./helpers/google-fake.cts').GoogleFakeHelpers;
      const google = installGoogleFake(oauth);
      await registerGoogle(oauth);
      const userId = crypto.randomUUID(), email = 'g.person@gmail.com';
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'google@example.test', 'synthetic-hash']);
      const mailId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        "INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, username, encrypted_password, is_active) VALUES (?, ?, ?, 'google', 'imap.gmail.com', ?, ?, TRUE)",
        [mailId, userId, email, email, encrypt(google.grant(email))]);
      // The row names another server as the place its login may go: the constant wins.
      const accountId = await insertCalDav(userId, email, { ...current, server: { url: oauth.ENDPOINTS.caldav, source: 'google', label: 'Google' }, mailLinked: true,
        credentialScope: BASE }, mailId);
      await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET encrypted_password = NULL, base_url = ? WHERE id = ?',
        [`${oauth.ENDPOINTS.caldav}/caldav/v2/${encodeURIComponent(email)}/user/`, accountId]);
      const sent: unknown[][] = [];
      const { listCalendars: list, putCalendarObject: put, discoverCalDavCalendars: discover } = caldav;
      caldav.listCalendars = async args => { sent.push(['list', args.password, args.credentialScope, google.holder(await args.bearer!())]); return list(args); };
      caldav.putCalendarObject = async args => { sent.push(['put', args.password, args.credentialScope, google.holder(await args.bearer!())]); return put(args); };
      const seriesHref = `${CALENDAR_HREF}google-weekly.ics`, meetingHref = `${CALENDAR_HREF}google-meeting.ics`;
      const start = Date.now() + 3 * 86400000;
      remote.objects.set(seriesHref, { etag: '"g1"', ics: eventIcs('weekly@google.com', 'Weekly', start, ['RRULE:FREQ=WEEKLY;COUNT=3']) });
      remote.objects.set(meetingHref, { etag: '"g2"', ics: eventIcs('meeting@google.com', 'Invited', start, ['ORGANIZER:mailto:sam@example.test', `ATTENDEE:mailto:${email}`]) });
      remote.ctag = 'google-1';
      try {
        await calendarSync.syncCalendarAccount(accountId, { userId });
        assert.deepEqual(sent, [['list', undefined, oauth.ENDPOINTS.caldav, email]]);
        const [[invited]] = await connection.execute<RowDataPacket[]>("SELECT * FROM calendar_events WHERE user_id = ? AND title = 'Invited'", [userId]);
        await assert.rejects(calendarSync.pushEventUpdate({ userId, event: invited as FixtureValue, changes: { title: 'x' } }),
          { code: 'CALENDAR_READ_ONLY', message: 'Meetings are changed in Google Calendar.' });

        // Google ended the grant: the renewal before the final step pauses the mailbox, and the date is not sent.
        const [dates] = await connection.execute<RowDataPacket[]>("SELECT * FROM calendar_events WHERE user_id = ? AND title = 'Weekly' ORDER BY start_time", [userId]);
        assert.equal(dates.length, 3);
        google.revoke(email);
        const now = Date.now;
        Date.now = () => now() + 2 * 3600000;
        await assert.rejects(calendarSync.pushEventDelete({ userId, event: dates[1] as FixtureValue, scope: 'occurrence' }).finally(() => { Date.now = now; }),
          { authenticationFailed: true });
        const [[mail]] = await connection.execute<RowDataPacket[]>('SELECT is_active, encrypted_password FROM mail_accounts WHERE id = ?', [mailId]);
        assert.deepEqual([mail.is_active, mail.encrypted_password], [0, null]);
        assert.deepEqual(sent.filter(([kind]) => kind === 'put'), []);

        // Signed in again, but its calendar now at another server: neither the token nor a password goes there.
        await connection.execute<ResultSetHeader>('UPDATE mail_accounts SET is_active = TRUE, encrypted_password = ? WHERE id = ?', [encrypt(google.grant(email)), mailId]);
        await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET base_url = ? WHERE id = ?', [`${BASE}/dav/calendars/person/`, accountId]);
        sent.length = 0;
        await assert.rejects(calendarSync.resolveLogin({ id: accountId, user_id: userId, base_url: `${BASE}/dav/calendars/person/` } as FixtureValue),
          { code: 'MAIL_CALENDAR_UNLINKED', message: /Google sign-in/ });
        const [[row]] = await connection.execute<RowDataPacket[]>('SELECT * FROM calendar_accounts WHERE id = ?', [accountId]);
        assert.deepEqual(await calendarSync.syncCalendarAccount(accountId, { userId }), { skipped: true, reason: 'mail-unlinked' });
        assert.deepEqual(sent, []);
        const [[paused]] = await connection.execute<RowDataPacket[]>('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [accountId]);
        assert.equal(paused.sync_status, 'paused', JSON.stringify(row.provider_config));
        assert.match(paused.sync_error, /Google sign-in/);

        // A converted account keeps its typed address (an alias): its calendars are found under the address Google signed in.
        let discovered = '';
        caldav.discoverCalDavCalendars = async args => { discovered = args.discoveryUrl!; throw new Error('stop'); };
        await assert.rejects(calendarAccounts.connectCalDavAccount({ userId, emailAddress: 'alias@example.test', username: email, bearer: async () => 'at' } as FixtureValue,
          {} as FixtureValue), /stop/);
        assert.equal(discovered, `${oauth.ENDPOINTS.caldav}/caldav/v2/${encodeURIComponent(email)}/user`);
      } finally {
        Object.assign(caldav, { listCalendars: list, putCalendarObject: put, discoverCalDavCalendars: discover });
        google.restore();
        remote.objects.delete(seriesHref);
        remote.objects.delete(meetingHref);
        remote.ctag = 'google-2';
      }
    });

    await t.test('only what the server confirms gone is removed, never what an incomplete listing or a failed check left out', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'gaps@example.test', 'synthetic-hash']);
      const accountId = await insertCalDav(userId, 'gaps@example.test', current);
      const [planning, review] = [`${CALENDAR_HREF}planning.ics`, `${CALENDAR_HREF}review.ics`];
      const start = Date.now() + 2 * 86400000;
      const titles = async () => (await connection.execute<RowDataPacket[]>('SELECT title FROM calendar_events WHERE user_id = ? ORDER BY title', [userId]))[0].map(row => row.title);
      const sync = async () => { remote.ctag = crypto.randomUUID(); return calendarSync.syncCalendarAccount(accountId, { userId }) as Promise<FixtureValue>; };
      const { listCalendarObjects, listCalendars, resourceGone } = caldav;
      // What each run tells the person's browser: 'sync' refetches the events, 'status' only the account.
      const { realtime } = require('../dist/src/services/realtime') as typeof import('../src/services/realtime');
      const { isOnline, publishToUser } = realtime;
      const told: unknown[] = [];
      realtime.isOnline = () => true;
      realtime.publishToUser = ((user: unknown, type: string, data: FixtureValue) => { if (user === userId && type === 'calendar.changed') told.push(data.reason); return 0; }) as typeof publishToUser;
      const lastTold = () => told.at(-1);
      const earlier = new Map(remote.objects);
      remote.objects.clear();
      remote.objects.set(planning, { etag: '"p1"', ics: eventIcs('planning@example.test', 'Planning', start) });
      remote.objects.set(review, { etag: '"r1"', ics: eventIcs('review@example.test', 'Review', start) });
      try {
        await sync();
        assert.deepEqual(await titles(), ['Planning', 'Review']);
        assert.equal(lastTold(), 'sync');

        // The server's listing misses an object it still has in the window.
        caldav.listCalendarObjects = async args => (await listCalendarObjects(args)).filter(item => item.href !== planning);
        const gap = await sync();
        assert.equal(gap.ok, true);
        assert.deepEqual(await titles(), ['Planning', 'Review'], 'a listing gap removes nothing');
        // Unchanged on the server, it is not stored and applied again on every sync (B-07).
        assert.equal(gap.changedObjects, 0);
        assert.equal((await sync()).changedObjects, 0);
        assert.equal(lastTold(), 'status', 'a run that changed nothing reloads no events');
        // Changed on the server, it is applied although the listing still leaves it out.
        remote.objects.set(planning, { etag: '"p2"', ics: eventIcs('planning@example.test', 'Planning moved', start) });
        assert.equal((await sync()).changedObjects, 1);
        assert.deepEqual(await titles(), ['Planning moved', 'Review']);
        assert.equal(lastTold(), 'sync');

        // Gone from the listing and the multiget, but the check fails: kept.
        remote.objects.delete(planning);
        caldav.resourceGone = async () => { throw Object.assign(new Error('CalDAV request failed (503)'), { status: 503 }); };
        await assert.rejects(sync(), /503/);
        assert.deepEqual(await titles(), ['Planning moved', 'Review'], 'an unanswered check removes nothing');

        caldav.resourceGone = resourceGone;
        await sync();
        assert.deepEqual(await titles(), ['Review'], 'a confirmed deletion is applied');

        // A calendar left out of the list stays while the server still has it.
        caldav.listCalendars = async () => [];
        caldav.resourceGone = async args => args.kind === 'calendar' ? false : resourceGone(args);
        await sync();
        assert.deepEqual(await titles(), ['Review']);
        // Confirmed gone, but this process stopped its background work
        // meanwhile: the removal is left to the next owner's sync (B-06).
        caldav.resourceGone = async args => { if (args.kind !== 'calendar') return resourceGone(args); calendarSync.stopAllCalendarWork(); return true; };
        await assert.rejects(sync(), (error: FixtureValue) => error.code === 'CALENDAR_SYNC_INTERRUPTED');
        assert.deepEqual(await titles(), ['Review'], 'a stopped sync removes no calendar');
        caldav.resourceGone = async args => args.kind === 'calendar' ? true : resourceGone(args);
        await sync();
        assert.deepEqual(await titles(), [], 'a calendar the server confirms gone is removed');
        assert.equal(lastTold(), 'sync', 'a removed calendar is a change');
      } finally {
        Object.assign(realtime, { isOnline, publishToUser });
        Object.assign(caldav, { listCalendarObjects, listCalendars, resourceGone });
        remote.objects.clear();
        for (const [href, object] of earlier) remote.objects.set(href, object);
      }

      // A subscription that suddenly returns no events keeps the saved ones.
      const icsId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>(
        `INSERT INTO calendar_accounts (id, user_id, provider, display_name, encrypted_password, is_active) VALUES (?, ?, 'ics', 'Holidays', ?, TRUE)`,
        [icsId, userId, encrypt('https://feeds.example.test/holidays.ics')]);
      let feed = eventIcs('holiday@example.test', 'Holiday', start);
      caldav.fetchIcsFeed = async () => ({ notModified: false, text: feed, etag: null });
      await calendarSync.syncCalendarAccount(icsId, { userId, full: true });
      assert.deepEqual(await titles(), ['Holiday']);
      feed = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
      await assert.rejects(calendarSync.syncCalendarAccount(icsId, { userId, full: true }), /returned no events/);
      assert.deepEqual(await titles(), ['Holiday']);
      const [[icsAccount]] = await connection.execute<RowDataPacket[]>('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [icsId]);
      assert.equal(icsAccount.sync_status, 'error');
      assert.match(icsAccount.sync_error, /returned no events/);

      // This process stops its background work (it lost the background-work
      // lock) while a sync waits for the server: the late answer writes nothing (B-06).
      let answer!: () => void;
      let asked!: () => void;
      const waiting = new Promise<void>(resolve => { asked = resolve; });
      caldav.fetchIcsFeed = async () => { asked(); await new Promise<void>(resolve => { answer = resolve; });
        return { notModified: false, text: eventIcs('holiday@example.test', 'Stale holiday', start), etag: null }; };
      const interrupted = calendarSync.syncCalendarAccount(icsId, { userId, full: true });
      await waiting;
      calendarSync.stopAllCalendarWork();
      answer();
      await assert.rejects(interrupted, (error: FixtureValue) => error.code === 'CALENDAR_SYNC_INTERRUPTED');
      assert.deepEqual(await titles(), ['Holiday'], 'the stale answer was not stored');
      const [[afterStop]] = await connection.execute<RowDataPacket[]>('SELECT sync_error FROM calendar_accounts WHERE id = ?', [icsId]);
      assert.doesNotMatch(String(afterStop.sync_error), /interrupted/, 'nothing about the stop is written either');

      // The stop comes while the changed entry is being written: neither the
      // entry nor its events are kept, so the next sync downloads it again.
      const storedIcs = async () => (await connection.execute<RowDataPacket[]>('SELECT ics FROM calendar_remote_objects WHERE account_id = ?', [icsId]))[0].map(row => String(row.ics));
      const before = await storedIcs();
      caldav.fetchIcsFeed = async () => ({ notModified: false, text: eventIcs('holiday@example.test', 'Moved holiday', start), etag: null });
      const stopOnWrite = (sql: string) => { if (/^\s*INSERT INTO calendar_remote_objects/.test(sql)) calendarSync.stopAllCalendarWork(); };
      const watched = <T extends object>(target: T): T => new Proxy(target, { get(object, name) {
        const value = Reflect.get(object, name);
        if (name === 'execute') return (sql: string, ...args: unknown[]) => { stopOnWrite(sql); return (value as (...args: unknown[]) => unknown).call(object, sql, ...args); };
        if (name === 'getConnection') return async () => watched(await (value as () => Promise<object>).call(object));
        return typeof value === 'function' ? value.bind(object) : value;
      } });
      setDb(watched(pool));
      try {
        await assert.rejects(calendarSync.syncCalendarAccount(icsId, { userId, full: true }), (error: FixtureValue) => error.code === 'CALENDAR_SYNC_INTERRUPTED');
      } finally { setDb(pool); }
      assert.deepEqual(await titles(), ['Holiday'], 'no event of the stopped write was kept');
      assert.deepEqual(await storedIcs(), before, 'nor the entry, which keeps its previous copy');
      await calendarSync.syncCalendarAccount(icsId, { userId, full: true });
      assert.deepEqual(await titles(), ['Moved holiday'], 'the next sync downloads it again');

      // A stop during a scheduled pass ends the pass: the next due account
      // is not started (B-06).
      for (const name of ['Pass one', 'Pass two']) {
        await connection.execute<ResultSetHeader>(
          `INSERT INTO calendar_accounts (id, user_id, provider, display_name, encrypted_password, is_active, sync_status, next_sync_at)
           VALUES (?, ?, 'ics', ?, ?, TRUE, 'pending', NULL)`, [crypto.randomUUID(), userId, name, encrypt('https://feeds.example.test/pass.ics')]);
      }
      let started = 0;
      const listAll = caldav.listCalendars;
      const firstStops = async () => { started += 1; calendarSync.stopAllCalendarWork(); return { notModified: true, text: '', etag: null }; };
      caldav.fetchIcsFeed = firstStops as FixtureValue;
      caldav.listCalendars = (async () => { await firstStops(); return []; }) as FixtureValue;
      try {
        await calendarSync.runCalendarSyncPass();
      } finally { caldav.listCalendars = listAll; }
      assert.equal(started, 1, 'only the account running at the stop was asked');
    });

    await t.test('an owed first sync waits for the module, not for background sync', async () => {
      const userId = crypto.randomUUID();
      await connection.execute<ResultSetHeader>('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [userId, 'first@example.test', 'synthetic-hash']);
      const accountId = await insertCalDav(userId, 'first@example.test', current);
      await connection.execute<ResultSetHeader>("UPDATE calendar_accounts SET sync_status = 'pending' WHERE id = ?", [accountId]);
      const scheduled = () => calendarSync.syncCalendarAccount(accountId, { userId, reason: 'scheduled' });

      await setUserModules(userId, { modules: { calendar: { enabled: false } } });
      assert.deepEqual(await scheduled(), { skipped: true, reason: 'paused' });
      await setUserModules(userId, { modules: { calendar: { enabled: true, background: false } } });
      assert.equal(((await scheduled()) as FixtureValue).ok, true, 'The owed first sync runs with background sync off');
      // Once synced, scheduled syncs follow the background setting again.
      assert.deepEqual(await scheduled(), { skipped: true, reason: 'paused' });
    });

    await t.test('turning a mail calendar off follows the Calendar module', async () => {
      const userId = users.gate;
      const mailId = await insertMail(userId, 'gate@example.test');
      const accountId = await insertCalDav(userId, 'gate@example.test', { ...current, mailLinked: true }, mailId);
      const count = async () => Number((await connection.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM calendar_accounts WHERE id = ?', [accountId]))[0][0].n);

      await setUserModules(userId, { modules: { calendar: { enabled: false } } });
      await assert.rejects(calendarAccounts.setMailCalendar(userId, mailId, { enabled: false }), { code: 'CALENDAR_MODULE_DISABLED' });
      await assert.rejects(calendarAccounts.getMailCalendarLink(userId, mailId), { code: 'CALENDAR_MODULE_DISABLED' });
      assert.equal(await count(), 1);

      await setUserModules(userId, { modules: { calendar: { enabled: true } } });

      const off = await calendarAccounts.setMailCalendar(userId, mailId, { enabled: false });
      assert.equal(off.enabled, false);
      assert.equal(await count(), 0);
    });

    await t.test('only calendars that belonged to a mail account are linked by address', async () => {
      const userId = users.link;
      const mailId = await insertMail(userId, 'link@example.test');
      // Added on the Calendar page with the same address: never taken over.
      const standalone = await insertCalDav(userId, 'LINK@example.test', current);
      let link = await calendarAccounts.getMailCalendarLink(userId, mailId);
      assert.equal(link.enabled, false);
      const config = (value: FixtureValue) => typeof value === 'string' ? JSON.parse(value) : value;
      const mailLink = async (id: FixtureValue) => (await connection.execute<RowDataPacket[]>('SELECT mail_account_id, provider_config, encrypted_password FROM calendar_accounts WHERE id = ?', [id]))[0][0];
      assert.equal((await mailLink(standalone)).mail_account_id, null);

      // Connected before 0.17: no server entry in its configuration. Reading
      // shows it as waiting to be linked and writes nothing; the sync's login
      // (linkedCalendarAccount, guarded) links it.
      const older = await insertCalDav(userId, 'link@example.test', legacy);
      link = await calendarAccounts.getMailCalendarLink(userId, mailId);
      assert.deepEqual([link.account!.id, link.link_pending], [older, true]);
      assert.equal((await mailLink(older)).mail_account_id, null, 'reading links nothing');
      assert.equal((await calendarAccounts.linkedCalendarAccount(userId, { id: mailId, email_address: 'link@example.test' }))!.id, older);
      const linked = await mailLink(older);
      assert.equal(linked.mail_account_id, mailId);
      assert.equal(config(linked.provider_config).mailLinked, true, 'the mark survives a backup');
      assert.equal(linked.encrypted_password, null, 'Linked, it uses the mail login and keeps no password of its own');
      assert.equal((await mailLink(standalone)).mail_account_id, null);

      // Restored from a backup: the link column is empty but the mark is kept.
      const otherMail = await insertMail(userId, 'restored@example.test');
      const restored = await insertCalDav(userId, 'restored@example.test', { ...current, mailLinked: true });
      link = await calendarAccounts.getMailCalendarLink(userId, otherMail);
      assert.equal(link.account!.id, restored);

      // Restored from a 0.17.0 backup: neither link nor mark, so looking does
      // not link it, even with the mail account's login. Turning the calendar
      // on takes it over in place with its events and ToDo state.
      const archiveMail = await insertMail(userId, 'archive@example.test');
      const restoredLogin = await insertCalDav(userId, 'archive@example.test', current, null, 'synthetic-mail-password');
      link = await calendarAccounts.getMailCalendarLink(userId, archiveMail);
      assert.equal(link.enabled, false);
      assert.equal((await mailLink(restoredLogin)).mail_account_id, null);
      await calendarSync.syncCalendarAccount(restoredLogin, { userId });
      const [[restoredEvent]] = await connection.execute<RowDataPacket[]>("SELECT id FROM calendar_events WHERE user_id = ? AND title = 'Review'", [userId]);
      await connection.execute<ResultSetHeader>("UPDATE calendar_events SET todo_status = 'done' WHERE id = ?", [restoredEvent.id]);
      caldav.findCalDavServer = async () => ({
        server: current.server, credentialScope: BASE, hint: null,
        discovery: { baseUrl: `${BASE}/dav/calendars/person/`, principalHref: current.principalHref, calendars: await (caldav.listCalendars as FixtureValue)() },
      });
      const backgroundSync = calendarSync.syncCalendarAccountInBackground;
      calendarSync.syncCalendarAccountInBackground = () => {};
      try {
        link = await calendarAccounts.setMailCalendar(userId, archiveMail, { enabled: true });
      } finally { calendarSync.syncCalendarAccountInBackground = backgroundSync; }
      assert.equal(link.account!.id, restoredLogin);
      const adopted = await mailLink(restoredLogin);
      assert.equal(adopted.mail_account_id, archiveMail);
      assert.equal(config(adopted.provider_config).mailLinked, true);
      assert.equal(adopted.encrypted_password, null);
      // Its sync logs in with the mail login.
      const listCalendars = caldav.listCalendars, logins: FixtureValue[] = [];
      caldav.listCalendars = async (args) => { logins.push([args.username, args.password]); return listCalendars(args); };
      try { assert.equal(((await calendarSync.syncCalendarAccount(restoredLogin, { userId })) as FixtureValue).ok, true); } finally { caldav.listCalendars = listCalendars; }
      assert.deepEqual(logins, [['archive@example.test', 'synthetic-mail-password']]);
      // A later mail login change, then the address set again: still the same
      // account (matched by the mail login, not the one it was connected with),
      // with its events and ToDo state.
      await connection.execute<ResultSetHeader>("UPDATE mail_accounts SET username = 'renamed-login' WHERE id = ?", [archiveMail]);
      calendarSync.syncCalendarAccountInBackground = () => {};
      try {
        link = await calendarAccounts.setMailCalendar(userId, archiveMail, { enabled: true, caldav_url: `${BASE}/dav/` });
      } finally { calendarSync.syncCalendarAccountInBackground = backgroundSync; }
      assert.equal(link.account!.id, restoredLogin);
      assert.equal((await connection.execute<RowDataPacket[]>("SELECT todo_status FROM calendar_events WHERE id = ?", [restoredEvent.id]))[0][0].todo_status, 'done');
      const [[keptTodo]] = await connection.execute<RowDataPacket[]>('SELECT todo_status FROM calendar_events WHERE id = ?', [restoredEvent.id]);
      assert.equal(keptTodo.todo_status, 'done');
      // Its mail accounts cleared (the calendar stays, unlinked), then the mail
      // account added again with the changed login and its calendar: the
      // unlinked one is taken over, not duplicated.
      await connection.execute<ResultSetHeader>('UPDATE calendar_accounts SET mail_account_id = NULL WHERE id = ?', [restoredLogin]);
      await connection.execute<ResultSetHeader>('DELETE FROM mail_accounts WHERE id = ?', [archiveMail]);
      // An older unlinked mail calendar with its address on another server.
      const elsewhere = await insertCalDav(userId, 'archive@example.test', { ...current, mailLinked: true });
      await connection.execute<ResultSetHeader>("UPDATE calendar_accounts SET base_url = 'https://other.example.test/dav/', created_at = '2020-01-01 00:00:00' WHERE id = ?", [elsewhere]);
      const readdedMail = await insertMail(userId, 'archive@example.test');
      await connection.execute<ResultSetHeader>("UPDATE mail_accounts SET username = 'second-login' WHERE id = ?", [readdedMail]);
      calendarSync.syncCalendarAccountInBackground = () => {};
      let readded;
      try {
        readded = await calendarAccounts.connectCalDavAccount({ userId, emailAddress: 'archive@example.test', username: 'second-login',
          password: 'synthetic-mail-password', imapHost: 'imap.example.test', mailAccountId: readdedMail }, { actor: {}, policies: ['accounts.add'] });
        await new Promise(resolve => setImmediate(resolve));
      } finally { calendarSync.syncCalendarAccountInBackground = backgroundSync; }
      assert.equal(readded.account.id, restoredLogin);
      assert.equal((await mailLink(restoredLogin)).mail_account_id, readdedMail);
      assert.equal((await connection.execute<RowDataPacket[]>('SELECT todo_status FROM calendar_events WHERE id = ?', [restoredEvent.id]))[0][0].todo_status, 'done');
      // A second mail account (an alias) with the same calendar login: turning
      // its calendar on moves the account to it with everything UniHub keeps
      // on it, a set-aside synced-task state too; nothing is deleted.
      const aliasMail = await insertMail(userId, 'alias@example.test');
      await connection.execute<ResultSetHeader>("UPDATE mail_accounts SET username = 'second-login' WHERE id = ?", [aliasMail]);
      const [[aliasCalendar]] = await connection.execute<RowDataPacket[]>('SELECT id FROM calendar_calendars WHERE account_id = ? LIMIT 1', [restoredLogin]);
      await connection.execute<ResultSetHeader>(`INSERT INTO calendar_overlay_restores (id, user_id, calendar_id, uid, recurrence_id, match_kind, payload, failed_at, failure)
        VALUES (?, ?, ?, 'set-aside@example.test', '', 'uid', ?, UTC_TIMESTAMP(), 'ER_DUP_ENTRY')`, [crypto.randomUUID(), userId, aliasCalendar.id, JSON.stringify({ todo_status: 'done' })]);
      calendarSync.syncCalendarAccountInBackground = () => {};
      try {
        link = await calendarAccounts.setMailCalendar(userId, aliasMail, { enabled: true });
      } finally { calendarSync.syncCalendarAccountInBackground = backgroundSync; }
      assert.equal(link.account!.id, restoredLogin, 'the same account, moved');
      assert.equal((await mailLink(restoredLogin)).mail_account_id, aliasMail);
      assert.equal((await connection.execute<RowDataPacket[]>('SELECT todo_status FROM calendar_events WHERE id = ?', [restoredEvent.id]))[0][0].todo_status, 'done', 'with its ToDo state');
      assert.equal(Number((await connection.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM calendar_overlay_restores WHERE calendar_id = ? AND failed_at IS NOT NULL', [aliasCalendar.id]))[0][0].n), 1,
        'and its set-aside state');
      assert.equal(Number((await connection.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM calendar_accounts WHERE user_id = ? AND mail_account_id = ?', [userId, readdedMail]))[0][0].n), 0,
        'the first mail account\'s calendar is off');

      // Linked by 0.17.0 without the mark: the 0.17.1 upgrade adds it, so a
      // backup taken right after upgrading can link it again.
      const thirdMail = await insertMail(userId, 'unmarked@example.test');
      const unmarked = await insertCalDav(userId, 'unmarked@example.test', current, thirdMail);
      // Restored by 0.18.1 and not linked again yet: only marked, with a copy
      // of the mail password, and switched off by a mail disconnect.
      const restoredCopy = await insertCalDav(userId, 'gone@example.test', { ...current, mailLinked: true }, null, 'copied-mail-password');
      await connection.execute<ResultSetHeader>("UPDATE calendar_accounts SET is_active = FALSE, sync_status = 'paused', sync_error = ? WHERE id = ?",
        [calendarSync.MAIL_DISCONNECTED_MESSAGE, restoredCopy]);
      // Connected from mail before 0.17 and never linked: its copy goes while a
      // mail account with its address exists; without one it is its own.
      await insertMail(userId, 'prior@example.test');
      const priorCopy = await insertCalDav(userId, 'prior@example.test', legacy, null, 'copied-mail-password');
      const priorAlone = await insertCalDav(userId, 'alone@example.test', legacy, null, 'own-password');
      await connection.execute<ResultSetHeader>('DELETE FROM schema_migrations WHERE id >= 13');
      await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();
      const password = async (id: FixtureValue) => (await connection.execute<RowDataPacket[]>('SELECT encrypted_password FROM calendar_accounts WHERE id = ?', [id]))[0][0].encrypted_password;
      assert.equal(await password(priorCopy), null);
      assert.notEqual(await password(priorAlone), null);
      // After upgrade 13 (0.17.1): linked to a mail account deleted since (all
      // mail accounts cleared), without the mark (a 0.17.0 backup restored
      // over it while linked) and with a copy of the mail password.
      const staleLink = await insertCalDav(userId, 'cleared@example.test', current, crypto.randomUUID(), 'copied-mail-password');
      await connection.execute<ResultSetHeader>('DELETE FROM schema_migrations WHERE id >= 14');
      await (require('../dist/src/services/database') as typeof import('../src/services/database')).ensureSchema();
      const unlinkedStale = await mailLink(staleLink);
      assert.deepEqual([unlinkedStale.mail_account_id, unlinkedStale.encrypted_password, config(unlinkedStale.provider_config).mailLinked], [null, null, true]);
      assert.deepEqual(config((await mailLink(unmarked)).provider_config), { ...current, mailLinked: true });
      assert.equal(config((await mailLink(standalone)).provider_config).mailLinked, undefined);
      const [[upgraded]] = await connection.execute<RowDataPacket[]>('SELECT encrypted_password, is_active, sync_status, sync_error FROM calendar_accounts WHERE id = ?', [restoredCopy]);
      assert.deepEqual({ ...upgraded, is_active: Number(upgraded.is_active) }, { encrypted_password: null, is_active: 1, sync_status: 'pending', sync_error: null });
      assert.notEqual((await connection.execute<RowDataPacket[]>('SELECT encrypted_password FROM calendar_accounts WHERE id = ?', [standalone]))[0][0].encrypted_password, null,
        'A calendar added on its own keeps its password');
    });
  });
