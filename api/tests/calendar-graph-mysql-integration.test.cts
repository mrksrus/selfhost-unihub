import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;
const { installMicrosoftFake, registerFake } = require('./helpers/microsoft-fake.cts') as import('./helpers/microsoft-fake.cts').MicrosoftFakeHelpers;

// A Microsoft 365 mailbox's calendars through the real request handler, with
// a made-up Microsoft behind microsoftFetch: what a sync brings and removes,
// what a write sends, and that nothing is ever sent for a meeting or into a
// read-only calendar.
test('Microsoft 365 calendars: sync by change key, removal only on 404, writes, the bin and moves, meetings never changed', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const { ids, clients, password, api } = await seedPeople(t, pool);
  const blair = clients.member, userId = ids.member;
  const oauth = require('../dist/src/services/microsoft-oauth') as FixtureValue;
  const { stopCalendarAccountWork } = require('../dist/src/services/calendar-sync') as typeof import('../src/services/calendar-sync');
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
  const ms = installMicrosoftFake(oauth);
  t.after(ms.restore);
  await registerFake(oauth);
  const graph = ms.graph;

  const call = async (method: string, url: string, body?: unknown, status = 200): Promise<FixtureValue> => {
    const reply = await blair.request(method, url, body);
    assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    return reply.body;
  };
  const query = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  // UniHub's rows of a Graph event, by its id, earliest first.
  const rows = (href: string) => query(`SELECT e.* FROM calendar_events e JOIN calendar_event_external_refs r ON r.event_id = e.id
    JOIN calendar_remote_objects o ON o.id = r.remote_object_id WHERE o.href = ? ORDER BY e.start_time`, [href]);
  const writes = () => graph.requests.filter(request => request.method !== 'GET');
  const day = 86400000;
  const base = Math.floor(Date.now() / day) * day + 5 * day + 9 * 3600000;

  const address = 'blair@contoso.example.test';
  const mailId = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, username, imap_host, smtp_host, encrypted_password)
    VALUES (?, ?, ?, 'microsoft', ?, 'outlook.office365.com', 'smtp.office365.com', ?)`, [mailId, userId, address, address, encrypt(ms.grant(address))]);
  const work = graph.calendar('Calendar', { owner: { name: 'Blair', address } });
  const team = graph.calendar('Team', { canEdit: false, owner: { name: 'Sam Owner', address: 'sam@contoso.example.test' } });
  const planning = graph.event(work, base, { subject: 'Planning', isReminderOn: true, reminderMinutesBeforeStart: 15 });
  const holiday = graph.event(work, base + day - 9 * 3600000, { subject: 'Holiday', isAllDay: true, end: graph.utc(base + 2 * day - 9 * 3600000) });
  const weekly = graph.event(work, base, { subject: 'Weekly' }, [base, base + 7 * day, base + 14 * day]);
  const review = graph.event(work, base + 3600000, { subject: 'Review', isOrganizer: false, body: { content: 'Agenda' },
    allowNewTimeProposals: true, attendees: [{ emailAddress: { address } }], organizer: { emailAddress: { address: 'sam@contoso.example.test' } },
    onlineMeeting: { joinUrl: 'https://teams.example.test/join/1' } });
  const standup = graph.event(team, base + 2 * 3600000, { subject: 'Standup' });

  const linked = (await call('PUT', `/api/mail/accounts/${mailId}/calendar`, { enabled: true })).calendar;
  assert.equal(linked.account.provider, 'graph');
  const accountId = linked.account.id;
  const sync = async (full = false) => (await call('POST', `/api/calendar/accounts/${accountId}/sync`, { full })).result;
  await call('GET', '/api/calendar/calendars');
  const [{ id: list }] = await query("SELECT c.id FROM calendar_calendars c JOIN calendar_accounts a ON a.id = c.account_id WHERE c.user_id = ? AND a.provider = 'local'", [userId]);

  await t.test('the first sync: events, all-day, a series, the reminder, a meeting, a read-only shared calendar', async () => {
    assert.equal((await sync()).ok, true);
    const [single] = await rows(planning.id);
    assert.deepEqual([single.title, single.reminders], ['Planning', [15]]);
    const [allDay] = await rows(holiday.id);
    assert.deepEqual([allDay.all_day, allDay.start_time.toISOString().slice(0, 10)], [1, new Date(base + day).toISOString().slice(0, 10)]);
    assert.equal((await rows(weekly.id)).length, 3);
    const [meeting] = await rows(review.id);
    assert.equal(meeting.description, 'Agenda\nhttps://teams.example.test/join/1', 'the join address is pressable in the notes');
    assert.equal((await call('GET', `/api/calendar/events/${meeting.id}`)).event.meeting, true);
    assert.equal((await call('GET', `/api/calendar/events/${single.id}`)).event.meeting, false);
    const [shared] = await query("SELECT name, read_only FROM calendar_calendars WHERE external_id = ?", [team]);
    assert.deepEqual([shared.name, shared.read_only], ['Team (Sam Owner)', 1]);
    assert.ok(graph.requests.every(request => request.method === 'GET'), 'a sync writes nothing');
  });

  await t.test('a change arrives in place; a series\' changed and cancelled dates; the window moving a day', async () => {
    const [before] = await rows(planning.id);
    await pool.execute("UPDATE calendar_events SET todo_status = 'done' WHERE id = ?", [before.id]);
    planning.subject = 'Planning (room 2)'; graph.touch(planning);
    const [, second, third] = weekly.instances!;
    const moved = (await rows(weekly.id))[1];
    Object.assign(second, { type: 'exception', subject: 'Weekly (later)', start: graph.utc(base + 7 * day + 3600000), end: graph.utc(base + 7 * day + 7200000) });
    weekly.instances = weekly.instances!.filter(item => item !== third);
    graph.touch(weekly);
    await sync();
    const [after] = await rows(planning.id);
    assert.deepEqual([after.id, after.title, after.todo_status], [before.id, 'Planning (room 2)', 'done']);
    const dates = await rows(weekly.id);
    assert.deepEqual(dates.map(row => row.title), ['Weekly', 'Weekly (later)']);
    assert.equal(dates[1].id, moved.id, 'a moved date keeps its row');

    // A date that came into the window, the series unchanged: fetched again once the day changed.
    weekly.instances!.push({ ...third, id: 'late', type: 'occurrence', start: graph.utc(base + 21 * day), end: graph.utc(base + 21 * day + 3600000), originalStart: new Date(base + 21 * day).toISOString() });
    await sync();
    assert.equal((await rows(weekly.id)).length, 2);
    await pool.execute('UPDATE calendar_calendars SET remote_expanded_on = UTC_DATE() - INTERVAL 1 DAY WHERE external_id = ?', [work]);
    await sync();
    assert.equal((await rows(weekly.id)).length, 3);
  });

  await t.test('the invited mailbox can suggest a different time without editing the meeting', async () => {
    const [item] = await rows(review.id);
    const path = `/api/calendar/events/${item.id}/rsvp`;
    const before = writes().length;
    const preview = await call('PUT', path, { preview: true });
    assert.equal(preview.mailbox, address);
    assert.equal(preview.canPropose, true);
    const proposed_time = { start: new Date(base + day).toISOString(), end: new Date(base + day + 3600000).toISOString() };
    const body = { response_status: 'tentative', version: preview.version, proposed_time };
    await call('PUT', path, { ...body, email: 'other@example.test' }, 403);
    await call('PUT', path, { ...body, version: 'old' }, 409);
    await call('PUT', path, { ...body, response_status: 'accepted' }, 400);
    assert.equal(writes().length, before);
    assert.equal((await call('PUT', path, body)).submitted, true);
    assert.equal(writes().length, before + 1);
    assert.equal(writes().at(-1)?.path, `/v1.0/me/events/${review.id}/tentativelyAccept`);
    assert.deepEqual(writes().at(-1)?.body, { sendResponse: true, proposedNewTime: {
      start: { dateTime: proposed_time.start.slice(0, -1), timeZone: 'UTC' },
      end: { dateTime: proposed_time.end.slice(0, -1), timeZone: 'UTC' },
    } });
  });

  await t.test('an event goes only on Microsoft\'s 404: not on a short listing, an error or an unreadable copy', async () => {
    graph.unlisted.add(planning.id);
    await sync();
    assert.equal((await rows(planning.id)).length, 1, 'left out of the listing but still there: kept');
    graph.calendars.get(work)!.events.delete(planning.id);
    ms.outage = { status: 500, body: {} };
    assert.equal((await sync()).ok, false);
    ms.outage = null;
    assert.equal((await rows(planning.id)).length, 1);
    await sync();
    assert.equal((await rows(planning.id)).length, 0, 'gone once Microsoft answers 404');

    holiday.start = { dateTime: 'not a time', timeZone: 'UTC' }; graph.touch(holiday);
    await sync();
    assert.equal((await rows(holiday.id))[0].title, 'Holiday', 'the last readable copy stays');
    const [account] = await query('SELECT sync_status, sync_error FROM calendar_accounts WHERE id = ?', [accountId]);
    assert.match(account.sync_error, /1 calendar entry could not be read/);
    holiday.start = graph.utc(base + day - 9 * 3600000); graph.touch(holiday);
    await sync();
  });

  await t.test('writes: create (a lost answer makes no second event), edit, one date and all dates, a conflict refuses and syncs', async () => {
    const calendarId = (await query('SELECT id FROM calendar_calendars WHERE external_id = ?', [work]))[0].id;
    const create = (title: string) => call('POST', '/api/calendar/events', { title, start_time: new Date(base + 30 * day).toISOString(), end_time: new Date(base + 30 * day + 3600000).toISOString(), calendar_id: calendarId });
    const created = (await create('Dentist')).event;
    const [posted] = writes().filter(request => request.method === 'POST' && request.body?.transactionId);
    const uid = (posted.body!.singleValueExtendedProperties as FixtureValue)[0].value;
    assert.equal(posted.body!.subject, 'Dentist');
    assert.equal((await query('SELECT o.uid FROM calendar_remote_objects o JOIN calendar_event_external_refs r ON r.remote_object_id = o.id WHERE r.event_id = ?', [created.id]))[0].uid, uid);
    graph.loseNextCreate = true;
    const lost = (await create('Optician')).event;
    assert.equal([...graph.calendars.get(work)!.events.values()].filter(event => event.subject === 'Optician').length, 1);
    assert.equal((await rows([...graph.calendars.get(work)!.events.values()].find(event => event.subject === 'Optician')!.id))[0].id, lost.id);

    const dentist = [...graph.calendars.get(work)!.events.values()].find(event => event.subject === 'Dentist')!;
    const before = dentist.changeKey;
    await call('PUT', `/api/calendar/events/${created.id}`, { title: 'Dentist (moved)' });
    const patch = writes().at(-1)!;
    assert.deepEqual([patch.method, patch.ifMatch, dentist.subject], ['PATCH', `W/"${before}"`, 'Dentist (moved)']);

    const dates = await rows(weekly.id);
    await call('PUT', `/api/calendar/events/${dates[0].id}`, { title: 'Weekly (first)', scope: 'occurrence' });
    assert.equal(weekly.instances![0].subject, 'Weekly (first)');
    assert.equal(weekly.subject, 'Weekly');
    await call('PUT', `/api/calendar/events/${dates[0].id}`, { title: 'Weekly sync', scope: 'series' });
    assert.equal(weekly.subject, 'Weekly sync');
    const refused = await call('PUT', `/api/calendar/events/${dates[0].id}`, { start_time: new Date(base + 3600000).toISOString(), end_time: new Date(base + 7200000).toISOString(), scope: 'series' }, 400);
    assert.equal(refused.code, 'CALENDAR_SERIES_TIME');

    // Changed in Outlook since the last sync: refused, nothing sent, and the sync brings Outlook's version.
    dentist.subject = 'Dentist (Outlook)'; graph.touch(dentist);
    const sent = writes().length;
    assert.equal((await call('PUT', `/api/calendar/events/${created.id}`, { title: 'Mine' }, 409)).code, 'CALDAV_CONFLICT');
    assert.equal(writes().length, sent);
    await sync();
    assert.equal((await rows(dentist.id))[0].title, 'Dentist (Outlook)');
  });

  await t.test('meetings and read-only calendars refuse every write before a request leaves', async () => {
    const [meeting] = await rows(review.id);
    const [readOnly] = await rows(standup.id);
    const sent = writes().length;
    for (const [id, code] of [[meeting.id, 'CALENDAR_READ_ONLY'], [readOnly.id, 'CALENDAR_READ_ONLY']]) {
      assert.equal((await call('PUT', `/api/calendar/events/${id}`, { title: 'Changed' }, 403)).code, code);
      assert.equal((await call('PUT', `/api/calendar/events/${id}`, { reminders: [5] }, 403)).code, code);
      assert.equal((await call('DELETE', `/api/calendar/events/${id}`, undefined, 403)).code, code);
      assert.equal((await call('POST', `/api/calendar/events/${id}/move`, { calendar_id: list }, 403)).code, code);
    }
    assert.equal((await call('PUT', `/api/calendar/events/${meeting.id}`, { title: 'x' }, 403)).error, 'Meetings are changed in Outlook.');
    assert.equal(writes().length, sent, 'nothing reached Microsoft');
    assert.equal((await rows(review.id))[0].title, 'Review');
    // UniHub's own state of a meeting stays possible.
    await call('PUT', `/api/calendar/events/${meeting.id}/todo-status`, { todo_status: 'done' });
  });

  await t.test('delete to the bin and back into Microsoft; one date and a whole series only under bin.delete; moves both ways', async () => {
    const policy = (value: string) => pool.execute("INSERT INTO setting_policies (target_kind, target_id, setting_key, setting_value, locked) VALUES ('installation', '', 'policy.bin.delete', ?, 0) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)", [value]);
    const dentist = [...graph.calendars.get(work)!.events.values()].find(event => event.subject === 'Dentist (Outlook)')!;
    const [row] = await rows(dentist.id);
    const [item] = (await call('DELETE', `/api/calendar/events/${row.id}`)).bin_item_ids;
    assert.equal(graph.calendars.get(work)!.events.has(dentist.id), false);
    await call('POST', `/api/bin/${item}/restore`, {});
    const back = [...graph.calendars.get(work)!.events.values()].filter(event => event.singleValueExtendedProperties?.[0]?.value === row.uid);
    assert.equal(back.length, 1, 'created once again, under its UID');
    const creates = writes().filter(request => request.method === 'POST' && request.body?.transactionId && (request.body.singleValueExtendedProperties as FixtureValue)[0].value === row.uid);
    assert.equal(new Set(creates.map(request => request.body!.transactionId)).size, 2, 'with a transactionId of its own, not the deleted first copy\'s');
    assert.equal((await rows(back[0].id))[0].title, 'Dentist (Outlook)');

    await policy('forbidden');
    const dates = await rows(weekly.id);
    const sent = writes().length;
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=occurrence`, undefined, 403);
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=series`, undefined, 403);
    assert.equal(writes().length, sent);
    await policy('allowed');
    await call('DELETE', `/api/calendar/events/${dates[1].id}?scope=occurrence`);
    assert.equal(weekly.instances!.length, 2);
    assert.equal((await rows(weekly.id)).length, 2);
    // A day on, the token is renewed and the newer sign-in stored: not while the final step holds the mailbox's row.
    const secret = async () => (await query('SELECT encrypted_password FROM mail_accounts WHERE id = ?', [mailId]))[0].encrypted_password;
    const signedIn = await secret();
    const now = Date.now;
    Date.now = () => now() + 25 * 3600000;
    const [seriesItem] = (await call('DELETE', `/api/calendar/events/${dates[0].id}?scope=series`).finally(() => { Date.now = now; })).bin_item_ids;
    assert.notEqual(await secret(), signedIn, 'the newer sign-in was stored');
    assert.equal(graph.calendars.get(work)!.events.has(weekly.id), false);
    assert.equal((await call('POST', `/api/bin/${seriesItem}/restore`, {}, 409)).code, 'BIN_RESTORE_NEEDS_CALENDAR', 'a series never comes back as less');

    // To a UniHub list and back into Microsoft.
    const calendarId = (await query('SELECT id FROM calendar_calendars WHERE external_id = ?', [work]))[0].id;
    const [moving] = await rows(back[0].id);
    await call('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: list });
    assert.equal(graph.calendars.get(work)!.events.has(back[0].id), false);
    await call('POST', `/api/calendar/events/${moving.id}/move`, { calendar_id: calendarId });
    const again = [...graph.calendars.get(work)!.events.values()].filter(event => event.subject === 'Dentist (Outlook)');
    assert.equal(again.length, 1);
    assert.equal((await rows(again[0].id))[0].id, moving.id, 'the same row, linked to its new copy');
  });

  await t.test('a Teams meeting is sent once by the organizer calendar, never by a plain create', async () => {
    const calendar_id = (await query('SELECT id FROM calendar_calendars WHERE external_id = ?', [work]))[0].id;
    const invitation = { mailbox: address, guests: ['guest@example.test', 'Guest@example.test'], conference: true, requestId: crypto.randomUUID().replaceAll('-', '') };
    const body = { title: 'Review with guest', calendar_id, start_time: new Date(base).toISOString(), end_time: new Date(base + 3600000).toISOString(), invitation };
    const before = writes().length;
    await call('POST', '/api/calendar/events', { ...body, invitation: { ...invitation, mailbox: 'other@example.test' } }, 400);
    assert.equal(writes().length, before);
    assert.equal((await call('POST', '/api/calendar/events', body)).submitted, true);
    assert.equal(writes().length, before + 1);
    const sent = writes().at(-1)?.body;
    assert.equal(sent?.onlineMeetingProvider, 'teamsForBusiness');
    const share = `/api/calendar/calendars/${calendar_id}/provider-share`;
    const recipient = { mailbox: address, email: 'reader@example.test' };
    await call('POST', share, { ...recipient, role: 'titles' }, 400);
    await call('POST', share, { ...recipient, role: 'subjectAndLocation' });
    assert.deepEqual(writes().at(-1)?.body, { emailAddress: { address: recipient.email }, role: 'limitedRead' });
    assert.equal(sent?.transactionId, invitation.requestId);
    assert.deepEqual(sent?.attendees, [{ emailAddress: { address: 'guest@example.test' }, type: 'required' }]);
    await sync();
  });

  await t.test('through an AI connection the invitation is marked, or refused under drafts only; a share at Microsoft is refused', async () => {
    const policies = (values: Record<string, unknown>) => clients.admin.request('PUT', '/api/admin/policies', { values, current_password: password,
      ai_origin: (require('../dist/src/config') as typeof import('../src/config')).ALLOWED_ORIGINS[0] ?? `https://${new URL(api.origin).host}` });
    assert.equal((await policies({ 'logs.activity': 'on', 'ai.access': 'on', 'ai.level': 'read_write' })).status, 200);
    await pool.execute('UPDATE users SET two_factor_enabled = TRUE WHERE id = ?', [userId]);
    const clientId = crypto.randomUUID(), token = `uh_at_${crypto.randomBytes(32).toString('base64url')}`;
    await pool.execute("INSERT INTO ai_clients (id, name, redirect_uris) VALUES (?, 'Synthetic Agent', '[]')", [clientId]);
    await pool.execute(`INSERT INTO ai_connections (id, user_id, client_id, kind, levels, redirect_uri, expires_at, access_hash, access_expires_at) VALUES (UUID(), ?, ?, 'personal',
      'calendar:read_write', 'https://agent.example.test/cb', UTC_TIMESTAMP() + INTERVAL 1 DAY, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)`, [userId, clientId, crypto.createHash('sha256').update(token).digest('hex')]);
    const tool = async (name: string, args: Record<string, unknown>) => {
      const reply = await (await fetch(`${api.origin}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json() as FixtureValue;
      const text = JSON.parse(reply.result.content[0].text);
      return reply.result.isError ? text.error.code : text;
    };
    const calendar_id = (await query('SELECT id FROM calendar_calendars WHERE external_id = ?', [work]))[0].id;
    const invite = { calendar_id, title: 'Review with AI', start_time: new Date(base).toISOString(), end_time: new Date(base + 3600000).toISOString(), guests: ['guest@example.test'] };
    const before = writes().length;
    assert.equal(await tool('calendar_create_item', { ...invite, title: 'x'.repeat(230) }), 'AI_TITLE_TOO_LONG', 'UniHub\'s mark counts in the 255 characters');
    assert.equal((await tool('calendar_create_item', invite)).submitted, true);
    assert.equal(writes().at(-1)?.body?.subject, '[AI assistant for Blair Member] Review with AI');
    // The answer is lost: the same call again carries the same id, by which Microsoft knows it; a later invitation has its own.
    const again = { ...invite, title: 'Lost answer' };
    graph.loseNextCreate = true;
    assert.equal(await tool('calendar_create_item', again), 'INTERNAL');
    assert.equal((await tool('calendar_create_item', again)).submitted, true);
    assert.equal((await tool('calendar_create_item', again)).submitted, true);
    const ids = writes().filter(request => String(request.body?.subject).endsWith('Lost answer')).map(request => request.body!.transactionId);
    assert.deepEqual([ids.length, ids[0] === ids[1], ids[1] === ids[2]], [3, true, false]);
    // Refused in clear words, nothing went out: the next try is a new invitation. Not when the try before it was lost, which may have gone out.
    const idsOf = (title: string) => writes().filter(request => String(request.body?.subject).endsWith(title)).map(request => request.body!.transactionId);
    const refuseOnce = async (title: string) => {
      graph.refuseNextCreate = true;
      assert.equal(await tool('calendar_create_item', { ...invite, title }), 'REFUSED');
    };
    await refuseOnce('Refused once');
    assert.equal((await tool('calendar_create_item', { ...invite, title: 'Refused once' })).submitted, true);
    assert.equal(new Set(idsOf('Refused once')).size, 2);
    graph.loseNextCreate = true;
    assert.equal(await tool('calendar_create_item', { ...invite, title: 'Lost, then refused' }), 'INTERNAL');
    await refuseOnce('Lost, then refused');
    assert.equal((await tool('calendar_create_item', { ...invite, title: 'Lost, then refused' })).submitted, true);
    assert.deepEqual([idsOf('Lost, then refused').length, new Set(idsOf('Lost, then refused')).size], [3, 1]);
    // Paused while Microsoft's answer is outstanding: UniHub's own refusal says nothing about what went out.
    graph.loseNextCreate = () => stopCalendarAccountWork(accountId, 'paused');
    assert.equal(await tool('calendar_create_item', { ...invite, title: 'Paused meanwhile' }), 'CALENDAR_SYNC_PAUSED');
    assert.equal((await tool('calendar_create_item', { ...invite, title: 'Paused meanwhile' })).submitted, true);
    assert.deepEqual([idsOf('Paused meanwhile').length, new Set(idsOf('Paused meanwhile')).size], [2, 1]);
    assert.equal(await tool('calendar_share_at_provider', { calendar_id, email: 'reader@example.test', role: 'read' }), 'AI_PROVIDER_SHARE_REFUSED');
    assert.equal((await policies({ 'ai.outgoing': 'drafts' })).status, 200);
    assert.equal(await tool('calendar_create_item', invite), 'AI_DRAFTS_ONLY');
    assert.equal(writes().length, before + 11, 'nothing more went out');
    await sync();
  });

  await t.test('a calendar created in Outlook; Outlook\'s nine colours both ways; a shared one\'s colour kept in UniHub', async () => {
    const own = async (id: string) => (await call('GET', '/api/calendar/calendars')).calendars.find((item: FixtureValue) => item.id === id);
    assert.equal((await blair.request('POST', '/api/calendar/calendars', { account_id: accountId, name: 'Elsewhere', color: '#123456' })).body.code, 'CALENDAR_COLOR_OUTLOOK');
    const made = (await call('POST', '/api/calendar/calendars', { account_id: accountId, name: 'Projects', color: '#5ed3c4' })).calendar;
    const created = [...graph.calendars.values()].find(item => item.name === 'Projects')!;
    assert.deepEqual([made.external_id, created.color, made.color], [created.id, 'lightTeal', '#3fc1b0'], 'in UniHub at once, in the colour Microsoft answers');
    assert.equal((await blair.request('PUT', `/api/calendar/calendars/${made.id}`, { color: '#123456' })).body.code, 'CALENDAR_COLOR_OUTLOOK');
    await call('PUT', `/api/calendar/calendars/${made.id}`, { color: '#ff5a5c' });
    const red = await own(made.id);
    assert.deepEqual([created.color, red.color, red.color_kept, red.color_choices.length], ['lightRed', '#e8484a', 'provider', 9]);
    Object.assign(created, { color: 'lightBlue', hexColor: '#4c8bf5' });
    await sync();
    assert.equal((await own(made.id)).color, '#4c8bf5', 'a colour changed in Outlook arrives with the sync');

    // Shared without edit rights: Microsoft refuses, the colour is Blair's own and no sync takes it; the server's colour again on request.
    const [shared] = await query('SELECT id, color FROM calendar_calendars WHERE external_id = ?', [team]);
    await call('PUT', `/api/calendar/calendars/${shared.id}`, { color: '#5194f0' });
    await sync(true);
    const kept = await own(shared.id);
    assert.deepEqual([kept.color, kept.color_kept, kept.own_color], ['#5194f0', 'unihub', true]);
    await call('PUT', `/api/calendar/calendars/${shared.id}`, { color: null });
    const back = await own(shared.id);
    assert.deepEqual([back.color, back.color_kept, back.own_color], [shared.color, 'provider', false]);
  });

  await t.test('the calendar waits while its mailbox waits to be signed in again, and goes with the mailbox', async () => {
    await pool.execute('UPDATE mail_accounts SET is_active = FALSE, encrypted_password = NULL WHERE id = ?', [mailId]);
    const sent = graph.requests.length;
    const result = await sync();
    assert.equal(result.reason, 'mail-disconnected');
    assert.equal(graph.requests.length, sent);
    assert.equal((await query('SELECT sync_status FROM calendar_accounts WHERE id = ?', [accountId]))[0].sync_status, 'paused');
    await call('DELETE', `/api/mail/accounts/${mailId}?purge=true&confirm_purge=${encodeURIComponent(address)}`);
    assert.equal((await query('SELECT id FROM calendar_accounts WHERE id = ?', [accountId])).length, 0);
  });
});
