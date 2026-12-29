import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { seedPeople } = require('./helpers/people.cts') as import('./helpers/people.cts').PeopleHelpers;

// Team tasks through the real request handler and the notification worker,
// with the shared people: Blair owns the list "Team"; Alex reads it, so he
// can be given a task and change only its state; Casey (in no group) is out
// of Blair's reach until calendar.reach is 'organisation'; Drew (removed
// from Support) reaches nothing. Who may give, who can be given, share and
// assign in one step, the assignee's write and its guards, handing back,
// provider lists, what happens when access goes, and who is told.
test('team tasks: rights, reach, the assignee\'s write, later changes and notices', { skip: !process.env.MYSQL_TEST_HOST, timeout: 300000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, groups, clients, password } = await seedPeople(t, pool);
  const { admin, manager: alex, member: blair, stranger: casey, revoked: drew } = clients;
  type Client = typeof alex;
  const { encrypt } = require('../dist/src/security/encryption') as typeof import('../src/security/encryption');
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
  const refused = async (client: Client, method: string, url: string, body?: unknown) => {
    const reply = await client.request(method, url, body);
    return [reply.status, reply.body.code ?? null];
  };
  const rows = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const pass = async () => { for (;;) { if (!('skipped' in await notifications.processNotificationJobs())) return; await new Promise(resolve => setTimeout(resolve, 50)); } };
  const endpoints: Record<string, string> = {};
  for (const [name, client] of [['alex', alex], ['blair', blair], ['casey', casey]] as const) {
    endpoints[name] = `https://fcm.googleapis.com/fcm/send/team-tasks-${name}`;
    const ecdh = crypto.createECDH('prime256v1');
    await call(client, 'POST', '/api/notifications/subscription', { subscription: { endpoint: endpoints[name], keys: { p256dh: ecdh.generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } });
  }
  const told = (name: string) => pushed.filter(item => item.endpoint === endpoints[name] && item.payload.kind === 'task-assigned').map(item => [item.payload.title, item.payload.body]);
  const share = (calendarId: string, id: string, permission: string | null) => call(blair, 'PUT', `/api/calendar/calendars/${calendarId}/shares`, { principal: { kind: 'user', id }, permission });
  const policy = (values: Record<string, unknown>, group?: string) => call(admin, 'PUT', group ? `/api/admin/groups/${group}/policies` : '/api/admin/policies', { current_password: password, values });
  const read = async (client: Client, id: string) => (await call(client, 'GET', `/api/calendar/events/${id}`)).event;
  type Reply = Promise<{ status: number; body: FixtureValue }>;
  const assign = (client: Client, id: string, body: unknown) => client.request('PUT', `/api/calendar/events/${id}/assignee`, body) as Reply;
  const status = (client: Client, id: string, todo_status: string | null, extra: Record<string, unknown> = {}) => client.request('PUT', `/api/calendar/events/${id}/todo-status`, { todo_status, ...extra }) as Reply;
  const point = (client: Client, id: string, pointId: string, body: unknown) => client.request('PUT', `/api/calendar/events/${id}/subtasks/${pointId}`, body) as Reply;
  const codeOf = async (reply: Reply) => { const answer = await reply; return [answer.status, answer.body.code ?? null]; };

  // ── Blair's list with a task and a point; a list with tasks off; a list synced from a calendar server ──
  const account = (await call(blair, 'GET', '/api/calendar/calendars')).calendars[0].account_id;
  const team = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Team' })).calendar;
  const notes = (await call(blair, 'POST', '/api/calendar/calendars', { account_id: account, name: 'Notes', auto_todo_enabled: false })).calendar;
  const davAccount = crypto.randomUUID(), dav = crypto.randomUUID();
  await pool.execute(`INSERT INTO calendar_accounts (id, user_id, provider, account_email, display_name, username, encrypted_password, base_url, is_active)
    VALUES (?, ?, 'caldav', 'blair@dav.example.test', 'Work server', 'blair', ?, 'https://dav.example.test/dav/', TRUE)`, [davAccount, ids.member, encrypt('synthetic-dav-password')]);
  await pool.execute("INSERT INTO calendar_calendars (id, user_id, account_id, name, external_id, color, auto_todo_enabled) VALUES (?, ?, ?, 'Work', '/dav/work/', '#22c55e', TRUE)", [dav, ids.member, davAccount]);
  const synced = crypto.randomUUID();
  await pool.execute("INSERT INTO calendar_events (id, user_id, calendar_id, title, start_time, end_time) VALUES (?, ?, ?, 'Server task', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [synced, ids.member, dav]);
  const task = (await call(blair, 'POST', '/api/calendar/events', { title: 'Order paper', is_todo_only: true, calendar_id: team.id })).event;
  const memo = (await call(blair, 'POST', '/api/calendar/events', { title: 'Memo', is_todo_only: true, calendar_id: notes.id })).event;
  const paper = (await call(blair, 'POST', `/api/calendar/events/${task.id}/subtasks`, { title: 'Compare prices' })).subtask;
  assert.deepEqual([paper.state, paper.due_date, paper.assignee, paper.assigned_by_name], ['open', null, null, null]);
  const lists = (await call(blair, 'GET', '/api/calendar/calendars')).calendars;
  assert.deepEqual([team.id, notes.id, dav].map(id => lists.find((item: FixtureValue) => item.id === id).takes_assignees), [true, false, false], 'only UniHub\'s own lists with tasks on');
  await share(team.id, ids.manager, 'read');
  await call(alex, 'PUT', `/api/calendar/calendars/${team.id}/view`, { notify_changes: true });

  // ── Who may give: edit; a reader, a stranger and a revoked member may not; provider lists and lists with tasks off take nobody ──
  assert.deepEqual(await codeOf(assign(alex, task.id, { assignee_id: ids.manager })), [403, 'CALENDAR_FORBIDDEN'], 'a reader gives nothing, not even to himself');
  for (const client of [casey, drew]) assert.deepEqual(await codeOf(assign(client, task.id, { assignee_id: ids.member })), [404, 'TASK_NOT_FOUND']);
  assert.deepEqual(await codeOf(assign(blair, memo.id, { assignee_id: ids.member })), [400, 'TASK_NOT_ASSIGNABLE'], 'tasks off');
  assert.deepEqual(await codeOf(assign(blair, synced, { assignee_id: ids.member })), [400, 'TASK_NOT_ASSIGNABLE'], 'a provider\'s list');
  // In progress is UniHub's own note, so a provider's list takes it on a task and a subtask; a due day it does not.
  const step = (await call(blair, 'POST', `/api/calendar/events/${synced}/subtasks`, { title: 'Book a room' })).subtask;
  assert.equal((await point(blair, synced, step.id, { state: 'in_progress' })).body.subtask.state, 'in_progress');
  assert.equal((await read(blair, synced)).todo_status, 'in_progress', 'a started subtask starts its task');
  assert.equal((await status(blair, synced, null)).status, 200);
  assert.equal((await status(blair, synced, 'in_progress')).status, 200);
  assert.deepEqual(await codeOf(point(blair, synced, step.id, { due_date: '2031-06-01' })), [400, 'TASK_NOT_ASSIGNABLE']);
  assert.deepEqual(await codeOf(point(blair, synced, step.id, { assignee_id: ids.member })), [400, 'TASK_NOT_ASSIGNABLE']);
  for (const provider of ['graph', 'ews']) {
    await pool.execute('UPDATE calendar_accounts SET provider = ? WHERE id = ?', [provider, davAccount]);
    assert.deepEqual(await codeOf(assign(blair, synced, { assignee_id: ids.member })), [400, 'TASK_NOT_ASSIGNABLE'], `a ${provider} list`);
  }
  await pool.execute("UPDATE calendar_accounts SET provider = 'caldav' WHERE id = ?", [davAccount]);
  assert.deepEqual(await refused(alex, 'GET', `/api/calendar/calendars/${team.id}/assignees?q=`), [403, 'CALENDAR_FORBIDDEN'], 'a reader lists nobody');
  assert.deepEqual(await refused(casey, 'GET', `/api/calendar/calendars/${team.id}/assignees?q=`), [404, 'CALENDAR_NOT_FOUND']);
  const candidates = async (q: string) => (await call(blair, 'GET', `/api/calendar/calendars/${team.id}/assignees?q=${q}`)).people.map((person: FixtureValue) => [person.email, person.sees, person.offer]);
  assert.deepEqual(await candidates(''), [['alex@example.test', true, null], ['blair@example.test', true, null]], 'who reads the list');
  assert.deepEqual(await candidates('casey'), [], 'nobody outside her reach is told of');

  // ── Who can be given: a reader yes; free/busy and a stranger no ──
  await share(team.id, ids.manager, 'freebusy');
  assert.deepEqual(await codeOf(assign(blair, task.id, { assignee_id: ids.manager })), [409, 'ASSIGNEE_CANNOT_SEE']);
  await share(team.id, ids.manager, 'read');
  const given = (await assign(blair, task.id, { assignee_id: ids.manager })).body.event;
  assert.deepEqual([given.assignee, given.assigned_by_name], [{ id: ids.manager, name: 'Alex Manager', sees: true }, 'Blair Member']);
  await pass();
  assert.deepEqual(told('alex'), [['Task for you', 'Blair Member: Order paper']], 'told once, not again as a change notice');
  assert.deepEqual(pushed.filter(item => item.endpoint === endpoints.alex && item.payload.kind === 'calendar-change'), []);
  assert.deepEqual(told('blair'), [], 'never the person who acted');

  // ── The assignee's write: the state and nothing else ──
  assert.equal((await status(alex, task.id, 'in_progress')).status, 200);
  assert.equal((await read(blair, task.id)).todo_status, 'in_progress');
  for (const [method, url, body] of [['PUT', `/api/calendar/events/${task.id}/todo-status`, { todo_status: 'cancelled' }], ['PUT', `/api/calendar/events/${task.id}`, { title: 'Mine now' }],
    ['PUT', `/api/calendar/events/${task.id}/assignee`, { assignee_id: ids.member }], ['PUT', `/api/calendar/events/${task.id}/subtasks/${paper.id}`, { state: 'done' }]] as const) {
    assert.deepEqual(await refused(alex, method, url, body), [403, 'CALENDAR_FORBIDDEN'], `${method} ${url}`);
  }
  assert.equal((await rows('SELECT title FROM calendar_events WHERE id = ?', [task.id]))[0].title, 'Order paper');
  const widget = (await call(alex, 'GET', '/api/widgets')).tasks.find((item: FixtureValue) => item.id === task.id);
  assert.deepEqual([widget.title, widget.can_tick], ['Order paper', true], 'in progress is open, and its assignee ticks it on the widget');
  // An archived calendar and the owner's calendar restore refuse it.
  await pool.execute('UPDATE calendar_calendars SET archived_at = UTC_TIMESTAMP() WHERE id = ?', [team.id]);
  assert.deepEqual(await codeOf(status(alex, task.id, 'done')), [403, 'CALENDAR_FORBIDDEN']);
  await pool.execute('UPDATE calendar_calendars SET archived_at = NULL WHERE id = ?', [team.id]);
  assert.equal((await status(alex, task.id, 'done')).status, 200);
  await pass();
  assert.deepEqual(told('blair'), [['Task done', 'Alex Manager finished Order paper']], 'done by someone else tells who gave it');
  await status(alex, task.id, null);

  // ── An edit and a time move keep a task's state; a planned task stays out of a server's calendar ──
  const dated = (await call(blair, 'POST', '/api/calendar/events', { title: 'Print flyers', start_time: '2031-05-01T09:00:00Z', end_time: '2031-05-01T10:00:00Z', calendar_id: team.id })).event;
  await status(blair, dated.id, 'in_progress');
  await status(blair, dated.id, 'changed');
  await status(blair, dated.id, 'time_moved', { start_time: '2031-05-02T09:00:00Z', end_time: '2031-05-02T10:00:00Z' });
  const moved = await read(blair, dated.id);
  assert.deepEqual([moved.todo_status, moved.start_time], ['in_progress', '2031-05-02T09:00:00.000Z']);
  // A done or cancelled one stays that too, with the time it was done.
  await status(blair, dated.id, 'done');
  await pool.execute("UPDATE calendar_events SET done_at = '2031-04-01 08:00:00' WHERE id = ?", [dated.id]);
  await status(blair, dated.id, 'changed');
  await status(blair, dated.id, 'time_moved', { start_time: '2031-05-03T09:00:00Z', end_time: '2031-05-03T10:00:00Z' });
  const kept = await read(blair, dated.id);
  assert.deepEqual([kept.todo_status, kept.done_at, kept.start_time], ['done', '2031-04-01T08:00:00.000Z', '2031-05-03T09:00:00.000Z']);
  await status(blair, dated.id, 'cancelled');
  await status(blair, dated.id, 'changed');
  assert.equal((await read(blair, dated.id)).todo_status, 'cancelled');
  await status(blair, dated.id, null);
  const deadline = (await call(blair, 'POST', `/api/calendar/events/${dated.id}/subtasks`, { title: 'Proofread', due_date: '2031-04-30' })).subtask;
  assert.equal(deadline.due_date, '2031-04-30');
  assert.deepEqual(await refused(blair, 'POST', `/api/calendar/events/${dated.id}/move`, { calendar_id: dav }), [409, 'TASK_PLANNED'], 'planned subtasks too');

  // ── Share and assign: manage, within reach, one grant and one assignment or neither ──
  const shareFirst = (client: Client, personId: string) => point(client, task.id, paper.id, { assignee_id: personId, share: 'contribute' });
  assert.deepEqual(await codeOf(point(blair, task.id, paper.id, { assignee_id: ids.stranger })), [409, 'ASSIGNEE_CANNOT_SEE']);
  assert.equal((await point(blair, task.id, paper.id, { assignee_id: ids.stranger })).body.details.can_share, true);
  assert.deepEqual(await codeOf(shareFirst(blair, ids.stranger)), [403, 'SHARE_OUT_OF_REACH']);
  assert.equal((await rows("SELECT COUNT(*) AS n FROM grants WHERE resource_kind = 'calendar' AND principal_id = ?", [ids.stranger]))[0].n, 0, 'no share without the assignment');
  await policy({ 'calendar.reach': 'organisation' });
  assert.deepEqual(await candidates('casey'), [['casey@example.test', false, 'share']], 'in reach under the policy');
  await share(team.id, ids.manager, 'edit');
  assert.equal((await point(alex, task.id, paper.id, { assignee_id: ids.stranger })).body.details.can_share, false, 'an editor asks the owner');
  assert.deepEqual(await codeOf(shareFirst(alex, ids.stranger)), [403, 'CALENDAR_FORBIDDEN']);
  await share(team.id, ids.manager, 'read');
  // A stricter group wins; groups and Everyone stay as they were.
  await policy({ 'calendar.reach': 'own_groups' }, groups.support);
  assert.deepEqual(await codeOf(shareFirst(blair, ids.stranger)), [403, 'SHARE_OUT_OF_REACH'], "Support's rule is stricter");
  await call(admin, 'PUT', `/api/admin/groups/${groups.support}/policies`, { current_password: password, clear: ['calendar.reach'] });
  assert.deepEqual(await refused(blair, 'PUT', `/api/calendar/calendars/${team.id}/shares`, { principal: { kind: 'group', id: groups.finance }, permission: 'read' }), [403, 'SHARE_OUT_OF_REACH']);
  assert.deepEqual(await refused(blair, 'PUT', `/api/calendar/calendars/${team.id}/shares`, { principal: { kind: 'everyone' }, permission: 'read' }), [403, 'SHARE_OUT_OF_REACH']);
  const shared = (await shareFirst(blair, ids.stranger)).body.subtask;
  assert.deepEqual([shared.assignee, shared.assigned_by_name], [{ id: ids.stranger, name: 'Casey Stranger', sees: true }, 'Blair Member']);
  assert.deepEqual((await call(blair, 'GET', `/api/calendar/calendars/${team.id}/shares`)).shares.filter((item: FixtureValue) => item.principal.id === ids.stranger).map((item: FixtureValue) => item.permission), ['contribute']);
  await pass();
  assert.deepEqual(told('casey'), [['Task for you', 'Blair Member: Compare prices in Order paper']]);

  // ── A contributor plans the points they added; the assignee of another's point changes its state and hands it back ──
  const own = (await call(casey, 'POST', `/api/calendar/events/${task.id}/subtasks`, { title: 'Ask the shop', state: 'in_progress', due_date: '2031-06-01', assignee_id: ids.stranger })).subtask;
  assert.deepEqual([own.state, own.due_date, own.assignee.id], ['in_progress', '2031-06-01', ids.stranger]);
  assert.equal((await read(blair, task.id)).todo_status, 'in_progress', 'a contributor\'s started point starts the task');
  await status(blair, task.id, 'done');
  assert.deepEqual(await codeOf(point(casey, task.id, own.id, { assignee_id: ids.member })), [200, null], 'her own point, to anyone who reads the list');
  assert.deepEqual(await codeOf(assign(casey, task.id, { assignee_id: ids.stranger })), [403, 'CALENDAR_FORBIDDEN'], 'a task needs edit');
  assert.deepEqual(await codeOf(point(casey, task.id, paper.id, { state: 'in_progress' })), [200, null]);
  assert.equal((await read(blair, task.id)).todo_status, 'done', 'a done task stays done');
  for (const body of [{ due_date: '2031-06-02' }, { title: 'Mine' }, { assignee_id: ids.member }]) assert.deepEqual(await codeOf(point(casey, task.id, paper.id, body)), [403, 'CALENDAR_FORBIDDEN'], JSON.stringify(body));
  assert.deepEqual(await codeOf(point(casey, task.id, paper.id, { assignee_id: null })), [200, null], 'handed back');
  await pass();
  assert.deepEqual(told('blair').slice(1).sort(), [['Task for you', 'Casey Stranger: Ask the shop in Order paper'], ['Task handed back', 'Casey Stranger handed back Compare prices in Order paper']].sort());
  // A point done by its assignee tells who gave it; self-assigning tells nobody.
  await point(blair, task.id, paper.id, { assignee_id: ids.manager });
  await point(alex, task.id, paper.id, { state: 'done' });
  await call(blair, 'PUT', `/api/calendar/events/${task.id}/assignee`, { assignee_id: ids.member });
  await pass();
  assert.deepEqual(told('blair').slice(3), [['Task done', 'Alex Manager finished Compare prices in Order paper']]);
  assert.deepEqual((await read(blair, task.id)).subtasks.map((item: FixtureValue) => [item.title, item.state]), [['Compare prices', 'done'], ['Ask the shop', 'in_progress']]);
  // Lowered to read, she changes none of the points she added; as one's assignee only its state, or hands it back.
  await share(team.id, ids.stranger, 'read');
  for (const body of [{ title: 'Renamed' }, { is_done: true }, { due_date: '2031-06-03' }, { state: 'done' }, { assignee_id: ids.stranger }]) {
    assert.deepEqual(await codeOf(point(casey, task.id, own.id, body)), [403, 'CALENDAR_FORBIDDEN'], `a reader: ${JSON.stringify(body)}`);
  }
  await point(blair, task.id, own.id, { assignee_id: ids.stranger });
  assert.deepEqual(await codeOf(point(casey, task.id, own.id, { title: 'Renamed' })), [403, 'CALENDAR_FORBIDDEN'], 'the assignee renames nothing');
  assert.deepEqual(await codeOf(point(casey, task.id, own.id, { state: 'done' })), [200, null]);
  assert.deepEqual(await codeOf(point(casey, task.id, own.id, { assignee_id: null })), [200, null], 'handed back');
  assert.deepEqual({ ...(await rows('SELECT title, is_done, in_progress, assignee_id, DATE_FORMAT(due_date, "%Y-%m-%d") AS due FROM calendar_event_subtasks WHERE id = ?', [own.id]))[0] },
    { title: 'Ask the shop', is_done: 1, in_progress: 0, assignee_id: null, due: '2031-06-01' });

  // ── Support's task list: a start sent as a claim takes what nobody holds, a move back sent as a release frees one's own, or nothing changes ──
  await pool.execute("INSERT INTO org_group_members (group_id, user_id, role, added_by) VALUES (?, ?, 'member', ?)", [groups.support, ids.stranger, ids.admin]);
  const rota = (await call(alex, 'POST', '/api/calendar/shared-calendars', { name: 'Rota', group_id: groups.support, group_tasks: true })).calendar;
  // Alex lowers Support from edit to contribute: he edits as its manager, the other members do not.
  await call(alex, 'PUT', `/api/calendar/calendars/${rota.id}/shares`, { principal: { kind: 'group', id: groups.support }, permission: 'contribute' });
  assert.deepEqual([(await call(blair, 'GET', '/api/calendar/calendars')).calendars.find((item: FixtureValue) => item.id === rota.id).group.member], [true]);
  const card = async (title: string) => (await call(alex, 'POST', '/api/calendar/events', { title, is_todo_only: true, calendar_id: rota.id })).event;
  const held = async (id: string) => ({ ...(await rows('SELECT todo_status, assignee_id, assigned_by FROM calendar_events WHERE id = ?', [id]))[0] });
  const claim = { claim: true };
  const [mop, sweep, lock, stock] = [await card('Mop'), await card('Sweep'), await card('Lock up'), await card('Stock')];
  assert.deepEqual(await codeOf(status(blair, mop.id, 'in_progress', claim)), [200, null]);
  assert.deepEqual(await held(mop.id), { todo_status: 'in_progress', assignee_id: ids.member, assigned_by: ids.member }, 'started and taken in one write');
  const race = await Promise.all([status(blair, sweep.id, 'in_progress', claim), status(casey, sweep.id, 'in_progress', claim)]);
  assert.deepEqual(race.map(reply => [reply.status, reply.body.code ?? null]).sort(), [[200, null], [409, 'TASK_UNAVAILABLE']], 'one claim wins');
  const winner = race[0].status === 200 ? ids.member : ids.stranger;
  assert.deepEqual(await held(sweep.id), { todo_status: 'in_progress', assignee_id: winner, assigned_by: winner });
  // Held by Blair: a stale claim changes nothing, an editor's too; an editor's plain start leaves her the assignee.
  await call(alex, 'PUT', `/api/calendar/events/${lock.id}/assignee`, { assignee_id: ids.member });
  for (const client of [casey, alex]) assert.deepEqual(await codeOf(status(client, lock.id, 'in_progress', claim)), [409, 'TASK_UNAVAILABLE'], 'someone else holds it');
  assert.deepEqual(await held(lock.id), { todo_status: null, assignee_id: ids.member, assigned_by: ids.manager }, 'a refused claim changes nothing');
  assert.deepEqual(await codeOf(status(alex, lock.id, 'in_progress')), [200, null], 'an editor starts it');
  assert.deepEqual(await held(lock.id), { todo_status: 'in_progress', assignee_id: ids.member, assigned_by: ids.manager }, 'still Blair\'s');
  const shelf = (await call(alex, 'POST', `/api/calendar/events/${stock.id}/subtasks`, { title: 'Top shelf' })).subtask;
  assert.deepEqual(await codeOf(point(blair, stock.id, shelf.id, { state: 'in_progress', claim: true })), [200, null]);
  assert.deepEqual({ ...(await rows('SELECT in_progress, assignee_id FROM calendar_event_subtasks WHERE id = ?', [shelf.id]))[0] }, { in_progress: 1, assignee_id: ids.member });
  assert.deepEqual(await held(stock.id), { todo_status: 'in_progress', assignee_id: null, assigned_by: null }, 'its task started, nobody\'s');
  const release = { release: true };
  const pointHeld = async (id: string) => ({ ...(await rows('SELECT is_done, in_progress, assignee_id FROM calendar_event_subtasks WHERE id = ?', [id]))[0] });
  for (const [body, what] of [[{ todo_status: 'done', release: true }, 'with Done'], [{ todo_status: 'in_progress', release: true }, 'with another state'], [{ todo_status: 'in_progress', claim: true, release: true }, 'with a claim'],
    [{ todo_status: null, release: false }, 'not true'], [{ todo_status: null, release: true, assignee_id: ids.manager }, 'with an assignee']] as const) {
    assert.equal((await blair.request('PUT', `/api/calendar/events/${mop.id}/todo-status`, body)).status, 400, `a task's release ${what}`);
  }
  for (const body of [{ release: true }, { state: 'in_progress', release: true }, { state: 'open', claim: true, release: true }, { state: 'open', release: true, assignee_id: null }]) {
    assert.deepEqual(await codeOf(point(blair, stock.id, shelf.id, body)), [400, 'INVALID_INPUT'], JSON.stringify(body));
  }
  assert.deepEqual([await held(mop.id), await pointHeld(shelf.id)], [{ todo_status: 'in_progress', assignee_id: ids.member, assigned_by: ids.member }, { is_done: 0, in_progress: 1, assignee_id: ids.member }], 'refused flags change nothing');
  // A release from a stale board changes nothing: the item is someone else's (a member's or an editor's view), or was finished meanwhile.
  const loser = winner === ids.member ? casey : blair;
  for (const client of [loser, alex]) assert.deepEqual(await codeOf(status(client, sweep.id, null, release)), [409, 'TASK_UNAVAILABLE']);
  for (const client of [casey, alex]) assert.deepEqual(await codeOf(point(client, stock.id, shelf.id, { state: 'open', release: true })), [409, 'TASK_UNAVAILABLE']);
  assert.deepEqual([await held(sweep.id), await pointHeld(shelf.id)], [{ todo_status: 'in_progress', assignee_id: winner, assigned_by: winner }, { is_done: 0, in_progress: 1, assignee_id: ids.member }]);
  await status(blair, mop.id, 'done');
  await point(blair, stock.id, shelf.id, { state: 'done' });
  assert.deepEqual(await codeOf(status(blair, mop.id, null, release)), [409, 'TASK_UNAVAILABLE']);
  assert.deepEqual(await codeOf(point(blair, stock.id, shelf.id, { state: 'open', release: true })), [409, 'TASK_UNAVAILABLE']);
  assert.deepEqual([await held(mop.id), await pointHeld(shelf.id)], [{ todo_status: 'done', assignee_id: ids.member, assigned_by: ids.member }, { is_done: 1, in_progress: 0, assignee_id: ids.member }], 'done and hers');
  await status(blair, mop.id, 'in_progress');
  await point(blair, stock.id, shelf.id, { state: 'in_progress' });
  // The holder's move back frees the item in the same write; taking it again (the notice's Undo) works until someone else has it.
  assert.deepEqual(await codeOf(point(blair, stock.id, shelf.id, { state: 'open', release: true })), [200, null]);
  assert.deepEqual(await pointHeld(shelf.id), { is_done: 0, in_progress: 0, assignee_id: null }, 'a subtask freed');
  assert.deepEqual(await codeOf(status(blair, mop.id, null, release)), [200, null]);
  assert.deepEqual(await held(mop.id), { todo_status: null, assignee_id: null, assigned_by: null }, 'a task freed');
  assert.deepEqual(await codeOf(status(blair, mop.id, 'in_progress', claim)), [200, null], 'Undo takes it back');
  await status(blair, mop.id, null, release);
  assert.deepEqual(await codeOf(status(casey, mop.id, 'in_progress', claim)), [200, null], 'another member takes it');
  assert.deepEqual(await codeOf(status(blair, mop.id, 'in_progress', claim)), [409, 'TASK_UNAVAILABLE'], 'too late to undo');
  assert.deepEqual(await held(mop.id), { todo_status: 'in_progress', assignee_id: ids.stranger, assigned_by: ids.stranger }, 'the refused Undo changes nothing');
  // Plain moves never change the person, an editor's or the holder's: a done item opened again stays theirs.
  for (const [client, next] of [[alex, null], [alex, 'done'], [alex, null], [casey, 'done'], [casey, null]] as const) assert.equal((await status(client, mop.id, next)).status, 200);
  assert.deepEqual(await held(mop.id), { todo_status: null, assignee_id: ids.stranger, assigned_by: ids.stranger }, 'reopened, still Casey\'s');
  // Given by Alex and moved back by Blair: free, and Alex is told it was handed back.
  assert.deepEqual(await codeOf(status(blair, lock.id, null, release)), [200, null]);
  assert.deepEqual(await held(lock.id), { todo_status: null, assignee_id: null, assigned_by: null });
  await pass();
  assert.deepEqual(told('alex').slice(2), [['Task handed back', 'Blair Member handed back Lock up']], 'the giver is told, nobody for what one took oneself');
  // Drew, out of Support, edits the list through his own share: his claims change nothing; his plain start gives him nothing.
  await call(admin, 'PUT', `/api/calendar/calendars/${rota.id}/shares`, { principal: { kind: 'user', id: ids.revoked }, permission: 'edit' });
  assert.equal((await call(drew, 'GET', '/api/calendar/calendars')).calendars.find((item: FixtureValue) => item.id === rota.id).group.member, false);
  const late = await card('Late shift');
  const corner = (await call(alex, 'POST', `/api/calendar/events/${late.id}/subtasks`, { title: 'Corner' })).subtask;
  assert.deepEqual(await codeOf(status(drew, late.id, 'in_progress', claim)), [409, 'TASK_UNAVAILABLE']);
  assert.deepEqual(await codeOf(point(drew, late.id, corner.id, { state: 'in_progress', claim: true })), [409, 'TASK_UNAVAILABLE']);
  assert.deepEqual([await held(late.id), (await read(alex, late.id)).subtasks[0].state], [{ todo_status: null, assignee_id: null, assigned_by: null }, 'open'], 'refused claims change nothing');
  assert.deepEqual(await codeOf(status(drew, late.id, 'in_progress')), [200, null]);
  assert.deepEqual(await held(late.id), { todo_status: 'in_progress', assignee_id: null, assigned_by: null }, 'a plain start assigns nobody');
  // A free item given from the board (`if_free`) goes only while nobody else has it and it is not closed: of two gifts of the same item sent at once, one wins.
  const gift = (assignee_id: string) => ({ assignee_id, if_free: true });
  const outcome = (replies: Awaited<Reply>[]) => replies.map(reply => [reply.status, reply.body.code ?? null]).sort();
  const crate = await card('Crate');
  const lid = (await call(alex, 'POST', `/api/calendar/events/${crate.id}/subtasks`, { title: 'Lid' })).subtask;
  const gifts = await Promise.all([assign(alex, crate.id, gift(ids.member)), assign(drew, crate.id, gift(ids.stranger))]);
  assert.deepEqual(outcome(gifts), [[200, null], [409, 'TASK_UNAVAILABLE']], 'one gift of a task wins');
  const [has, giver, other] = gifts[0].status === 200 ? [ids.member, ids.manager, ids.stranger] : [ids.stranger, ids.revoked, ids.member];
  assert.deepEqual(await held(crate.id), { todo_status: null, assignee_id: has, assigned_by: giver }, 'the first gift stays');
  const pointGifts = await Promise.all([point(alex, crate.id, lid.id, gift(ids.member)), point(drew, crate.id, lid.id, gift(ids.stranger))]);
  assert.deepEqual(outcome(pointGifts), [[200, null], [409, 'TASK_UNAVAILABLE']], 'one gift of a subtask wins');
  const [pointHas, pointOther] = pointGifts[0].status === 200 ? [ids.member, ids.stranger] : [ids.stranger, ids.member];
  assert.equal((await pointHeld(lid.id)).assignee_id, pointHas, 'the first gift of the subtask stays');
  // Sent again for the same person it changes nothing; for a closed item nobody has it is refused.
  assert.deepEqual([await codeOf(assign(alex, crate.id, gift(has))), await codeOf(point(alex, crate.id, lid.id, gift(pointHas)))], [[200, null], [200, null]]);
  const shut = await card('Shut');
  await status(alex, shut.id, 'done');
  await point(alex, late.id, corner.id, { state: 'done' });
  assert.deepEqual([await codeOf(assign(alex, shut.id, gift(ids.member))), await codeOf(point(alex, late.id, corner.id, gift(ids.member)))], [[409, 'TASK_UNAVAILABLE'], [409, 'TASK_UNAVAILABLE']], 'closed');
  assert.deepEqual([await held(shut.id), await pointHeld(corner.id)], [{ todo_status: 'done', assignee_id: null, assigned_by: null }, { is_done: 1, in_progress: 0, assignee_id: null }], 'refused gifts change nothing');
  for (const body of [{ assignee_id: null, if_free: true }, { assignee_id: ids.member, if_free: false }, { assignee_id: ids.member, if_free: true, claim: true }]) {
    assert.deepEqual(await codeOf(assign(alex, crate.id, body)), [400, 'INVALID_INPUT'], JSON.stringify(body));
  }
  assert.deepEqual(await codeOf(point(alex, crate.id, lid.id, { if_free: true })), [400, 'INVALID_INPUT']);
  // Without the flag an editor gives an item someone holds to another person, as before.
  assert.deepEqual([await codeOf(assign(alex, crate.id, { assignee_id: other })), await codeOf(point(alex, crate.id, lid.id, { assignee_id: pointOther }))], [[200, null], [200, null]]);
  assert.deepEqual([await held(crate.id), (await pointHeld(lid.id)).assignee_id], [{ todo_status: null, assignee_id: other, assigned_by: ids.manager }, pointOther], 'a plain reassignment');
  // A subtask of a done or cancelled task is closed with it: it is neither taken nor given as a free one, until the task is opened again.
  const attic = await card('Attic');
  const boxes = (await call(alex, 'POST', `/api/calendar/events/${attic.id}/subtasks`, { title: 'Boxes' })).subtask;
  for (const closed of ['done', 'cancelled']) {
    await status(alex, attic.id, closed);
    assert.deepEqual([await codeOf(point(blair, attic.id, boxes.id, { state: 'in_progress', claim: true })), await codeOf(point(alex, attic.id, boxes.id, gift(ids.member)))],
      [[409, 'TASK_UNAVAILABLE'], [409, 'TASK_UNAVAILABLE']], `a ${closed} task`);
  }
  assert.deepEqual(await pointHeld(boxes.id), { is_done: 0, in_progress: 0, assignee_id: null });
  await status(alex, attic.id, null);
  assert.deepEqual(await codeOf(point(blair, attic.id, boxes.id, { state: 'in_progress', claim: true })), [200, null]);
  await pool.execute('DELETE FROM org_group_members WHERE group_id = ? AND user_id = ?', [groups.support, ids.stranger]);

  // ── At the detail none no title; a notice to someone who lost access is not sent ──
  await call(alex, 'PUT', '/api/settings/values', { values: { reminder_notification_detail: 'none' } });
  await call(blair, 'PUT', `/api/calendar/events/${dated.id}/assignee`, { assignee_id: ids.manager });
  await pass();
  assert.deepEqual(told('alex').slice(3), [['A task was given to you', '']]);
  // Given to him again within ten minutes, the task is not announced twice.
  await call(blair, 'PUT', `/api/calendar/events/${task.id}/assignee`, { assignee_id: ids.manager });
  const laminate = (await call(blair, 'POST', '/api/calendar/events', { title: 'Laminate', is_todo_only: true, calendar_id: team.id })).event;
  await call(blair, 'PUT', `/api/calendar/events/${laminate.id}/assignee`, { assignee_id: ids.manager });
  await share(team.id, ids.manager, null);
  await pass();
  assert.equal(told('alex').length, 4, 'not sent after the share ended');

  // ── Later: nothing is rewritten when access goes; the item comes back with it ──
  const sees = async () => (await read(blair, task.id)).assignee.sees;
  assert.equal(await sees(), false);
  assert.ok(!(await call(alex, 'GET', '/api/calendar/events?include_todos=true')).events.some((item: FixtureValue) => item.id === task.id), 'no item');
  assert.deepEqual(await codeOf(status(alex, task.id, 'done')), [404, null], 'a write answers 404');
  await share(team.id, ids.manager, 'read');
  assert.equal(await sees(), true, 'access back, assignment back');
  await call(alex, 'PUT', '/api/modules', { modules: { calendar: { enabled: false } } });
  assert.equal(await sees(), false, 'Calendar off');
  await call(alex, 'PUT', '/api/modules', { modules: { calendar: { enabled: true } } });
  await pool.execute('UPDATE users SET is_active = FALSE WHERE id = ?', [ids.manager]);
  assert.equal(await sees(), false, 'deactivated');
  await pool.execute('UPDATE users SET is_active = TRUE WHERE id = ?', [ids.manager]);
  assert.equal(await sees(), true);
  // A hand-over keeps every assignment; a deleted person's items have nobody.
  await call(admin, 'POST', `/api/admin/calendars/${team.id}/hand-over`, { current_password: password, to: 'organisation' });
  assert.deepEqual((await rows('SELECT assignee_id FROM calendar_events WHERE id IN (?, ?) ORDER BY title', [dated.id, task.id])).map(row => row.assignee_id), [ids.manager, ids.manager]);
  await pool.execute('DELETE FROM users WHERE id = ?', [ids.manager]);
  assert.deepEqual((await rows('SELECT COUNT(*) AS n FROM calendar_events WHERE assignee_id = ? OR assigned_by = ?', [ids.manager, ids.manager]))[0].n, 0);
  assert.deepEqual((await read(blair, task.id)).assignee, null);
});
