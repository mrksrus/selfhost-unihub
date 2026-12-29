import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
// The real schema, list queries and notification pipeline; only the SMTP
// hand-over of a scheduled draft is replaced.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase, startTestApi } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;

const decode = (value: FixtureValue) => typeof value === 'string' ? JSON.parse(value) : value;
const inMinutes = (minutes: number, from = Date.now()) => new Date(from + minutes * 60 * 1000);

// The bootstrap admin is read once per process: both tests sign in as it.
process.env.BOOTSTRAP_ADMIN_EMAIL = 'essentials-owner@example.test';
process.env.BOOTSTRAP_ADMIN_PASSWORD = 'synthetic-essentials-owner-password';

async function setup(t: FixtureValue, name: string) {
  const { captureLog } = require('../dist/src/log') as typeof import('../src/log');
  t.after(captureLog(() => {}));
  const pool = await withTestDatabase(t);
  const api = await startTestApi(t);
  const owner = api.client(), stranger = api.client();
  assert.equal((await owner.request('POST', '/api/auth/signin', { email: 'essentials-owner@example.test', password: 'synthetic-essentials-owner-password' })).status, 200);
  assert.equal((await owner.request('PUT', '/api/admin/settings/signup-mode', { signup_mode: 'open' })).status, 200);
  assert.equal((await stranger.request('POST', '/api/auth/signup', { email: `${name}-stranger@example.test`, password: `synthetic-${name}-stranger-password`, full_name: 'Stranger' })).status, 200);
  // The owner's browser turned notifications on: events are only made for subscribed devices.
  const keyBytes = Buffer.alloc(65, 1); keyBytes[0] = 4;
  assert.equal((await owner.request('POST', '/api/notifications/subscription', { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}-browser`,
    keys: { p256dh: keyBytes.toString('base64url'), auth: Buffer.alloc(16, 2).toString('base64url') } } })).status, 200);
  const ownerId = ((await owner.request('GET', '/api/auth/me')).body.user as FixtureValue).id as string;
  const account = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, smtp_host, encrypted_password, sync_mode, is_active)
    VALUES (?, ?, '${name}-owner@example.test', 'custom', 'imap.example.test', 'smtp.example.test', 'x', 'download', TRUE)`, [account, ownerId]);
  const email = async (fields: { folder?: string; draft?: boolean; subject: string; to?: string[]; read?: boolean }) => {
    const id = crypto.randomUUID();
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, subject, from_name, from_address, to_addresses, body_text, folder, is_draft, is_read, received_at)
      VALUES (?, ?, ?, ?, 'Sender Example', 'sender@example.test', ?, 'Synthetic body', ?, ?, ?, UTC_TIMESTAMP())`,
    [id, ownerId, account, fields.subject, JSON.stringify(fields.to ?? [`${name}-owner@example.test`]), fields.folder ?? 'inbox', !!fields.draft, fields.read ?? false]);
    return id;
  };
  const setMail = async (enabled: boolean) => assert.equal((await owner.request('PUT', '/api/modules', { modules: { mail: { enabled } } })).status, 200);
  return { pool, owner, stranger, ownerId, account, email, setMail };
}

test('a snoozed message leaves the lists and counts, comes back once with a notification at its account\'s detail level, and belongs to its owner', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const { pool, owner, stranger, ownerId, account, email, setMail } = await setup(t, 'snooze');
  const snooze = require('../dist/src/services/mail-snooze') as typeof import('../src/services/mail-snooze');

  const kept = await email({ subject: 'Stays in the inbox' });
  const later = await email({ subject: 'Quarterly numbers' });
  // Both in one conversation: a snoozed message leaves the conversation too.
  await pool.execute('UPDATE emails SET thread_key = ? WHERE id IN (?, ?)', ['c'.repeat(64), kept, later]);
  const conversation = async (id: string) => ((await owner.request('GET', `/api/mail/emails/${id}/thread`)).body.messages as FixtureValue[]).map(row => row.id).sort();
  const inboxThreads = async () => (await owner.request('GET', '/api/mail/threads?folder=inbox')).body.threads as FixtureValue[];
  const draft = await email({ subject: 'Unfinished', draft: true, folder: 'drafts' });
  const subjects = async (query: string) =>
    ((await owner.request('GET', `/api/mail/emails?${query}`)).body.emails as FixtureValue[]).map(row => row.subject).sort();
  const inboxUnread = async () => ((await owner.request('GET', '/api/mail/unread-counts')).body as FixtureValue).unreadByFolder.inbox ?? 0;
  const snoozeFor = (who: FixtureValue, id: string, until: unknown) => who.request('POST', `/api/mail/emails/${id}/snooze`, { until });

  assert.equal((await snoozeFor(owner, later, inMinutes(-5).toISOString())).status, 400);
  assert.equal((await snoozeFor(owner, later, 'tomorrow')).status, 400);
  assert.equal((await snoozeFor(owner, draft, inMinutes(60).toISOString())).status, 404, 'a draft is not snoozed');
  assert.equal((await snoozeFor(stranger, later, inMinutes(60).toISOString())).status, 404);
  assert.equal((await stranger.request('DELETE', `/api/mail/emails/${later}/snooze`)).status, 404);

  assert.equal(await inboxUnread(), 2);
  assert.equal((await snoozeFor(owner, later, inMinutes(60).toISOString())).status, 200);
  assert.deepEqual(await subjects('folder=inbox'), ['Stays in the inbox']);
  assert.deepEqual(await subjects('folder=snoozed'), ['Quarterly numbers']);
  assert.deepEqual(await subjects('folder=inbox&search=quarterly'), ['Quarterly numbers'], 'search still finds it');
  assert.deepEqual(await conversation(kept), [kept], 'its conversation leaves it out');
  assert.deepEqual(await conversation(later), [kept, later].sort(), 'opened from the Snoozed view, it shows with its conversation');
  const [thread] = await inboxThreads();
  assert.deepEqual([thread.total_count, thread.message_count], [1, 1]);
  assert.equal(await inboxUnread(), 1, 'and it is not counted while snoozed');
  assert.deepEqual((await stranger.request('GET', '/api/mail/emails?folder=snoozed')).body.emails, [], 'the stranger\'s Snoozed view is their own');

  // Bringing it back by hand: no notification.
  assert.equal((await owner.request('DELETE', `/api/mail/emails/${later}/snooze`)).status, 200);
  assert.deepEqual(await subjects('folder=inbox'), ['Quarterly numbers', 'Stays in the inbox']);

  // Its time comes: the worker brings it back once, with a notification at the
  // account's detail level (sender only), even though the account's mail
  // notifications are off: the person asked for it.
  assert.equal((await owner.request('PUT', `/api/settings/values/mail-accounts/${account}`, { values: { notify_detail: 'sender', notify_enabled: false } })).status, 200);
  assert.equal((await snoozeFor(owner, later, inMinutes(5).toISOString())).status, 200);
  assert.deepEqual(await snooze.returnDueSnoozes(), { returned: 0 }, 'not due yet');
  const due = inMinutes(6);
  assert.deepEqual(await snooze.returnDueSnoozes(due), { returned: 1 });
  assert.deepEqual(await snooze.returnDueSnoozes(due), { returned: 0 }, 'and only once');
  const [events] = await pool.execute<RowDataPacket[]>("SELECT user_id, payload FROM notification_events WHERE kind = 'snooze'");
  assert.equal(events.length, 1);
  assert.equal(events[0].user_id, ownerId);
  const payload = decode(events[0].payload);
  assert.equal(payload.title, 'Snoozed email is back');
  assert.equal(payload.body, 'Sender Example', 'no subject at the sender level');
  assert.ok(!JSON.stringify(payload).includes('Quarterly'));
  assert.deepEqual(await subjects('folder=inbox'), ['Quarterly numbers', 'Stays in the inbox']);

  // Snoozed again and due while the person's Mail is switched off: it waits.
  assert.equal((await snoozeFor(owner, later, inMinutes(5).toISOString())).status, 200);
  await setMail(false);
  assert.equal((await snoozeFor(owner, later, inMinutes(5).toISOString())).status, 403, 'the routes belong to Mail');
  assert.deepEqual(await snooze.returnDueSnoozes(inMinutes(10)), { returned: 0 });
  await setMail(true);
  assert.deepEqual(await snooze.returnDueSnoozes(inMinutes(10)), { returned: 1 });
  const [[{ total }]] = await pool.execute<RowDataPacket[]>("SELECT COUNT(*) AS total FROM notification_events WHERE kind = 'snooze'");
  assert.equal(Number(total), 2, 'each return has its own notification');
});

test('kept in the folder, a snoozed message stays in its folder, conversation and counts, marked, and still comes back with its notification; the setting is the owner\'s own', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const { pool, owner, stranger, ownerId, email } = await setup(t, 'snooze-keep');
  const snooze = require('../dist/src/services/mail-snooze') as typeof import('../src/services/mail-snooze');

  const kept = await email({ subject: 'Stays in the inbox' });
  const later = await email({ subject: 'Quarterly numbers' });
  await pool.execute('UPDATE emails SET thread_key = ? WHERE id IN (?, ?)', ['d'.repeat(64), kept, later]);
  // The stranger has a message of their own and leaves the setting at its default.
  const strangerId = ((await stranger.request('GET', '/api/auth/me')).body.user as FixtureValue).id as string;
  const strangerAccount = crypto.randomUUID(), strangerMail = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, smtp_host, encrypted_password, sync_mode, is_active)
    VALUES (?, ?, 'snooze-keep-stranger@example.test', 'custom', 'imap.example.test', 'smtp.example.test', 'x', 'download', TRUE)`, [strangerAccount, strangerId]);
  await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, subject, from_address, to_addresses, body_text, folder, is_draft, is_read, received_at)
    VALUES (?, ?, ?, 'Stranger mail', 'sender@example.test', '[]', 'Synthetic body', 'inbox', FALSE, FALSE, UTC_TIMESTAMP())`, [strangerMail, strangerId, strangerAccount]);

  const rows = async (who: FixtureValue, query: string) => (await who.request('GET', `/api/mail/emails?${query}`)).body.emails as FixtureValue[];
  const subjects = async (who: FixtureValue, query: string) => (await rows(who, query)).map(row => row.subject).sort();
  const conversation = async (id: string) => ((await owner.request('GET', `/api/mail/emails/${id}/thread`)).body.messages as FixtureValue[]).map(row => row.id).sort();
  const counts = async () => {
    const unread = ((await owner.request('GET', '/api/mail/unread-counts')).body as FixtureValue).unreadByFolder.inbox ?? 0;
    const inbox = ((await owner.request('GET', '/api/mail/folders')).body.folders as FixtureValue[]).find(folder => folder.slug === 'inbox');
    const badge = ((await owner.request('GET', '/api/mail/accounts')).body.accounts as FixtureValue[])[0].unread_count;
    const [thread] = (await owner.request('GET', '/api/mail/threads?folder=inbox')).body.threads as FixtureValue[];
    return { unread, total: inbox.total_count, badge, conversation: [thread.message_count, thread.total_count] };
  };
  const setKeep = async (value: 'hide' | 'keep') => {
    const saved = await owner.request('PUT', '/api/settings/values', { values: { snoozed_messages: value } });
    assert.equal(saved.status, 200);
    assert.equal((saved.body as FixtureValue).settings.snoozed_messages.value, value);
  };
  assert.equal((await owner.request('PUT', '/api/settings/values', { values: { snoozed_messages: 'show' } })).status, 400, 'only the two choices');

  await setKeep('keep');
  const until = inMinutes(60);
  assert.equal((await owner.request('POST', `/api/mail/emails/${later}/snooze`, { until: until.toISOString() })).status, 200);
  assert.deepEqual(await subjects(owner, 'folder=inbox'), ['Quarterly numbers', 'Stays in the inbox'], 'it stays in its folder');
  const listed = (await rows(owner, 'folder=inbox')).find(row => row.id === later);
  assert.ok(Math.abs(new Date(listed.snoozed_until).getTime() - until.getTime()) < 1000, 'with the time it is snoozed until, for its mark');
  assert.deepEqual(await subjects(owner, 'folder=snoozed'), ['Quarterly numbers'], 'and the Snoozed view still lists it');
  assert.deepEqual(await subjects(owner, 'folder=all'), ['Quarterly numbers', 'Stays in the inbox']);
  assert.deepEqual(await conversation(kept), [kept, later].sort(), 'its conversation keeps it');
  assert.deepEqual(await counts(), { unread: 2, total: 2, badge: 2, conversation: [2, 2] }, 'the counts follow the list');
  assert.equal(((await owner.request('GET', '/api/offline/snapshot')).body.snapshot as FixtureValue).keepSnoozed, true, 'offline lists follow it too');

  // A view rule: switching it applies at once to the message already snoozed.
  await setKeep('hide');
  assert.deepEqual(await subjects(owner, 'folder=inbox'), ['Stays in the inbox']);
  assert.deepEqual(await conversation(kept), [kept]);
  assert.deepEqual(await counts(), { unread: 1, total: 1, badge: 1, conversation: [1, 1] });
  assert.equal(((await owner.request('GET', '/api/offline/snapshot')).body.snapshot as FixtureValue).keepSnoozed, false);
  await setKeep('keep');

  // The owner's choice is not the stranger's: their snoozed message leaves their inbox.
  assert.equal(((await stranger.request('GET', '/api/settings/values')).body as FixtureValue).settings.snoozed_messages.value, 'hide');
  assert.equal((await stranger.request('POST', `/api/mail/emails/${strangerMail}/snooze`, { until: inMinutes(60).toISOString() })).status, 200);
  assert.deepEqual(await subjects(stranger, 'folder=inbox'), []);
  assert.deepEqual(await subjects(stranger, 'folder=snoozed'), ['Stranger mail']);
  assert.ok(!(await subjects(owner, 'folder=all')).includes('Stranger mail'));

  // Its time comes: it comes back once, with its notification, as when hidden.
  assert.deepEqual(await snooze.returnDueSnoozes(inMinutes(61)), { returned: 2 });
  const [events] = await pool.execute<RowDataPacket[]>("SELECT user_id, source_id FROM notification_events WHERE kind = 'snooze' AND user_id = ?", [ownerId]);
  assert.deepEqual(events.map(row => row.source_id), [later]);
  const back = (await rows(owner, 'folder=inbox')).find(row => row.id === later);
  assert.equal(back.snoozed_until, null);
  assert.ok(back.snooze_returned_at, 'marked as back from snooze');
  assert.deepEqual(await subjects(owner, 'folder=snoozed'), []);
});

test('a scheduled draft sends once at its time, waits while Mail is off, recovers a stopped send from its key, and reports a failure', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const { pool, owner, stranger, ownerId, account, email, setMail } = await setup(t, 'schedule');
  const scheduled = require('../dist/src/services/mail-scheduled-send') as typeof import('../src/services/mail-scheduled-send');
  const drafts = require('../dist/src/services/mail-drafts') as typeof import('../src/services/mail-drafts');

  const handedOver: string[] = [];
  // The SMTP hand-over: the message is out, then the draft goes as after a real send.
  const deliver = async (userId: string, draftId: string) => {
    handedOver.push(draftId);
    await drafts.deleteDraftWithFiles(userId, draftId);
    return { success: true, messageId: `<${draftId}@example.test>` };
  };
  const status = async (draftId: string) => (await pool.execute<RowDataPacket[]>('SELECT status, last_error, client_key FROM mail_scheduled_sends WHERE email_id = ?', [draftId]))[0][0];
  const schedule = (who: FixtureValue, id: string, minutes: number) => who.request('POST', `/api/mail/drafts/${id}/schedule`, { send_at: inMinutes(minutes).toISOString() });

  const draft = await email({ subject: 'Monday update', draft: true, folder: 'drafts', to: ['team@example.test'] });
  const empty = await email({ subject: 'No one yet', draft: true, folder: 'drafts', to: [] });
  assert.equal((await schedule(owner, empty, 30)).body.code, 'DRAFT_RECIPIENTS_MISSING');
  assert.equal((await schedule(owner, draft, -1)).status, 400);
  assert.equal((await schedule(stranger, draft, 30)).status, 404);
  // A send delay schedules half a minute ahead; a few seconds is refused.
  assert.equal((await schedule(owner, draft, 0.05)).body.code, 'SCHEDULE_TIME_PAST');
  assert.equal((await schedule(owner, draft, 0.5)).status, 200);
  // The delay itself counts from this server's clock, whatever the device's says.
  const delay = (seconds: unknown) => owner.request('POST', `/api/mail/drafts/${draft}/schedule`, { delay_seconds: seconds });
  const asked = Date.now(), { send_at: at } = (await delay(30)).body.schedule as FixtureValue;
  const sendsAt = Date.parse(at);
  assert.ok(sendsAt >= asked + 29_000 && sendsAt <= Date.now() + 30_000, `sends at ${at}`);
  for (const [seconds, code] of [[5, 'SCHEDULE_TIME_PAST'], [1e9, 'SCHEDULE_TIME_FAR'], [1e300, 'SCHEDULE_TIME_INVALID'], ['30', 'SCHEDULE_TIME_INVALID']]) assert.equal((await delay(seconds)).body.code, code);

  const first = await schedule(owner, draft, 30);
  assert.equal(first.status, 200);
  assert.equal(first.body.schedule.status, 'scheduled');
  const key = (await status(draft)).client_key;
  await schedule(owner, draft, 20);
  assert.equal((await status(draft)).client_key, key, 'moving the time keeps the key');
  assert.equal((await stranger.request('DELETE', `/api/mail/drafts/${draft}/schedule`)).status, 404);
  const listed = ((await owner.request('GET', '/api/mail/emails?folder=drafts')).body.emails as FixtureValue[]).find(row => row.id === draft);
  assert.equal(listed?.scheduled_send_status, 'scheduled', 'Drafts shows the schedule');
  const opened = (await owner.request('GET', `/api/mail/emails/${draft}`)).body.email as FixtureValue;
  assert.deepEqual([opened.scheduled_send_status, opened.scheduled_send_at], ['scheduled', listed.scheduled_send_at], 'and so does the draft opened by a link');
  // A new From account takes the schedule along: removing the former account
  // then leaves it in place.
  const other = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, imap_host, smtp_host, encrypted_password, sync_mode, is_active)
    VALUES (?, ?, 'schedule-other@example.test', 'custom', 'imap.example.test', 'smtp.example.test', 'x', 'download', TRUE)`, [other, ownerId]);
  const scheduleAccount = async () => (await pool.execute<RowDataPacket[]>('SELECT mail_account_id FROM mail_scheduled_sends WHERE email_id = ?', [draft]))[0][0]?.mail_account_id;
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${draft}`, { account_id: other })).status, 200);
  assert.equal(await scheduleAccount(), other);
  // Scheduled while another save changes the From account: the schedule takes
  // the account the draft has once its lock is held.
  const holder = await pool.getConnection();
  await holder.beginTransaction();
  await holder.execute('SELECT id FROM emails WHERE id = ? FOR UPDATE', [draft]);
  await holder.execute('UPDATE emails SET mail_account_id = ? WHERE id = ?', [account, draft]);
  const rescheduling = schedule(owner, draft, 20);
  await new Promise(resolve => setTimeout(resolve, 300));
  await holder.commit();
  holder.release();
  assert.equal((await rescheduling).status, 200);
  assert.equal(await scheduleAccount(), account);
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${draft}`, { account_id: other })).status, 200);
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${draft}`, { account_id: account })).status, 200);
  await pool.execute('DELETE FROM mail_accounts WHERE id = ?', [other]);
  assert.equal(await scheduleAccount(), account);
  assert.equal((await status(draft)).client_key, key, 'an edit keeps the schedule');

  assert.deepEqual(await scheduled.runDueScheduledSends(new Date(), deliver), { sent: 0 }, 'not due yet');
  // Due while Mail is off: it waits, and is sent once Mail is back.
  await setMail(false);
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(21), deliver), { sent: 0 });
  await setMail(true);
  // Two passes at once (a second tick, a second process) send it once.
  const passes = await Promise.all([scheduled.runDueScheduledSends(inMinutes(21), deliver), scheduled.runDueScheduledSends(inMinutes(21), deliver)]);
  assert.equal(passes[0].sent + passes[1].sent, 1);
  assert.deepEqual(handedOver, [draft]);
  assert.equal(await status(draft), undefined, 'the sent draft took its schedule with it');

  // A send that stopped without an outcome (the process ended): after the
  // stale window its key decides. Here the hand-over had finished, so the
  // receipt answers and nothing is sent again. Meanwhile the draft is locked.
  const crashed = await email({ subject: 'Sent before the crash', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await schedule(owner, crashed, 5);
  const crashedKey = (await status(crashed)).client_key;
  const { sendOnce } = require('../dist/src/services/mail-send') as typeof import('../src/services/mail-send');
  await sendOnce({ userId: ownerId, clientKey: crashedKey, request: { draftId: crashed, scheduled: true } }, async () => ({ success: true, messageId: '<before-crash@example.test>' }));
  await pool.execute("UPDATE mail_scheduled_sends SET status = 'sending', updated_at = UTC_TIMESTAMP() - INTERVAL 5 MINUTE WHERE email_id = ?", [crashed]);
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${crashed}`, { subject: 'Edited too late' })).body.code, 'SCHEDULED_SEND_IN_PROGRESS');
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${crashed}`)).status, 409);
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${crashed}/schedule`)).status, 409);
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(6), deliver), { sent: 0 }, 'a recent claim is left alone');
  await pool.execute(`UPDATE mail_scheduled_sends SET updated_at = UTC_TIMESTAMP() - INTERVAL ${scheduled.STALE_SENDING_SECONDS + 60} SECOND WHERE email_id = ?`, [crashed]);
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(6), deliver), { sent: 1 });
  assert.ok(!handedOver.includes(crashed), 'the receipt answered: not handed over again');
  assert.equal((await status(crashed)).status, 'sent', 'the draft that was not removed keeps a sent mark');

  // The connection was lost after the hand-over: unknown, announced, never retried.
  const lost = await email({ subject: 'Lost connection', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await schedule(owner, lost, 5);
  const lostAfterData = async () => { throw Object.assign(new Error('lost after DATA'), { status: 409, code: 'SEND_OUTCOME_UNKNOWN' }); };
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(6), lostAfterData), { sent: 0 });
  assert.equal((await status(lost)).status, 'unknown');
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(60), deliver), { sent: 0 });
  assert.ok(!handedOver.includes(lost));

  // Refused before the message left: failed, with a text the person may see
  // (no SMTP reply, which can name recipients), announced once; scheduling
  // again uses a new key, and sending by hand cancels the schedule.
  const refused = await email({ subject: 'Refused', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await schedule(owner, refused, 5);
  const refusedKey = (await status(refused)).client_key;
  const smtpRefusal = async () => { throw new Error('550 5.1.1 <team@example.test>: Recipient address rejected'); };
  await scheduled.runDueScheduledSends(inMinutes(6), smtpRefusal);
  const failed = await status(refused);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.last_error, 'The mail server did not accept the message.');
  await scheduled.runDueScheduledSends(inMinutes(60), deliver);
  assert.ok(!handedOver.includes(refused), 'a failed send waits for the person');
  const [problems] = await pool.execute<RowDataPacket[]>("SELECT user_id, payload FROM notification_events WHERE kind = 'scheduled-send'");
  assert.equal(problems.length, 2);
  assert.ok(problems.every(row => row.user_id === ownerId));
  assert.ok(!problems.some(row => /Refused|Lost connection|team@/.test(JSON.stringify(decode(row.payload)))), 'no message content in the notification');
  await schedule(owner, refused, 5);
  assert.notEqual((await status(refused)).client_key, refusedKey, 'a new attempt has a new key');
  assert.equal((await status(refused)).status, 'scheduled');
  // Sent by hand and refused again, it waits for its schedule as before, under the schedule's own key; without one it is free.
  const waiting = await pool.execute<RowDataPacket[]>('SELECT status, origin, client_key, send_at FROM mail_scheduled_sends WHERE email_id = ?', [refused]);
  const refuseByHand = (key: string) => scheduled.sendDraftNow(ownerId, refused, key, null, async () => ({ error: 'Account not found', status: 404 }));
  assert.deepEqual(await refuseByHand('send-now-refused'), { error: 'Account not found', status: 404 });
  await assert.rejects(scheduled.sendDraftNow(ownerId, refused, 'send-now-smtp', null, smtpRefusal), /550/);
  assert.deepEqual((await pool.execute<RowDataPacket[]>('SELECT status, origin, client_key, send_at FROM mail_scheduled_sends WHERE email_id = ?', [refused]))[0], waiting[0]);
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${refused}/schedule`)).status, 200);
  await refuseByHand('send-now-unscheduled');
  assert.equal(await status(refused), undefined);

  // A send by hand reserves the draft: while it runs, no schedule, edit,
  // delete or scheduler pass can touch it, so it cannot go out twice.
  const manual = await email({ subject: 'Sent by hand', draft: true, folder: 'drafts', to: ['team@example.test'] });
  let finish!: () => void;
  const slowHandOver = async (userId: string, draftId: string) => {
    await new Promise<void>(resolve => { finish = resolve; });
    return deliver(userId, draftId);
  };
  const byHand = scheduled.sendDraftNow(ownerId, manual, 'send-now-manual', null, slowHandOver);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await schedule(owner, manual, 5)).body.code, 'SCHEDULED_SEND_IN_PROGRESS');
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${manual}`, { subject: 'Changed meanwhile' })).body.code, 'SCHEDULED_SEND_IN_PROGRESS');
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${manual}`)).status, 409);
  await pool.execute("UPDATE mail_scheduled_sends SET updated_at = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE email_id = ?", [manual]);
  await scheduled.runDueScheduledSends(inMinutes(60), deliver);
  assert.ok(!handedOver.includes(manual), 'the scheduler never sends a draft that is being sent by hand');
  // Older than the stale window but still running here: not settled as stopped,
  // so a second send by hand (a new key) is still refused.
  assert.equal((await status(manual)).status, 'sending');
  await assert.rejects(scheduled.sendDraftNow(ownerId, manual, 'send-now-second', null, deliver), { status: 409, code: 'SCHEDULED_SEND_IN_PROGRESS' });
  finish();
  assert.equal((await byHand).success, true);
  assert.deepEqual(handedOver.filter(id => id === manual), [manual], 'handed over once');
  assert.equal(await status(manual), undefined, 'the sent draft took its reservation with it');

  // A send by hand whose process stopped is never resumed by the scheduler:
  // without a receipt the draft is simply free again.
  const stopped = await email({ subject: 'Stopped by hand', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await pool.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, status, origin, client_key, updated_at)
    SELECT UUID(), user_id, id, mail_account_id, UTC_TIMESTAMP(), 'sending', 'send_now', 'send-now-stopped', UTC_TIMESTAMP() - INTERVAL 1 HOUR FROM emails WHERE id = ?`, [stopped]);
  await scheduled.runDueScheduledSends(inMinutes(60), deliver);
  assert.ok(!handedOver.includes(stopped));
  assert.equal(await status(stopped), undefined);

  // B-29: a send by hand stopped inside the hand-over (an API restart) left its
  // reservation and a pending key. The draft is held only while that key still
  // reports the send in progress, not for the scheduler's stale window; then the
  // person's next edit releases it as "may have been sent", the same key answers
  // that and sends nothing, and only a new key (Send again) sends it, once.
  const restarted = await email({ subject: 'Interrupted by a restart', draft: true, folder: 'drafts', to: ['team@example.test'] });
  const restartedKey = 'send-now-restarted';
  await pool.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, status, origin, client_key, updated_at)
    SELECT UUID(), user_id, id, mail_account_id, UTC_TIMESTAMP(), 'sending', 'send_now', ?, UTC_TIMESTAMP() - INTERVAL 30 SECOND FROM emails WHERE id = ?`, [restartedKey, restarted]);
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({ kind: 'send', request: { draftId: restarted, replyTo: null } })).digest('hex');
  await pool.execute(`INSERT INTO mail_command_receipts (user_id, client_key, request_hash, response_json, updated_at)
    VALUES (?, ?, ?, '{"send_pending":true}', UTC_TIMESTAMP() - INTERVAL 30 SECOND)`, [ownerId, restartedKey, requestHash]);
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${restarted}`, { subject: 'Interrupted by a restart' })).body.code, 'SCHEDULED_SEND_IN_PROGRESS',
    'held while its key still reports the send in progress');
  await pool.execute('UPDATE mail_scheduled_sends SET updated_at = UTC_TIMESTAMP() - INTERVAL 150 SECOND WHERE email_id = ?', [restarted]);
  await pool.execute('UPDATE mail_command_receipts SET updated_at = UTC_TIMESTAMP() - INTERVAL 150 SECOND WHERE client_key = ?', [restartedKey]);
  assert.equal((await owner.request('PUT', `/api/mail/drafts/${restarted}`, { subject: 'Interrupted by a restart' })).status, 200,
    'released once its key no longer reports it in progress, well before the stale window');
  assert.equal((await status(restarted)).status, 'unknown');
  await assert.rejects(scheduled.sendDraftNow(ownerId, restarted, restartedKey, null, deliver), { status: 409, code: 'SEND_OUTCOME_UNKNOWN' });
  assert.ok(!handedOver.includes(restarted), 'the same key never sends it again');
  assert.equal((await scheduled.sendDraftNow(ownerId, restarted, 'send-now-again', null, deliver)).success, true);
  assert.deepEqual(handedOver.filter(id => id === restarted), [restarted], 'sent again under a new key, once');
  // Without a receipt (stopped before the hand-over began) the draft is free:
  // it can be deleted once the reservation is older than the key's window.
  const unclaimed = await email({ subject: 'Stopped before the hand-over', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await pool.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, status, origin, client_key, updated_at)
    SELECT UUID(), user_id, id, mail_account_id, UTC_TIMESTAMP(), 'sending', 'send_now', 'send-now-unclaimed', UTC_TIMESTAMP() - INTERVAL 150 SECOND FROM emails WHERE id = ?`, [unclaimed]);
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${unclaimed}`)).status, 200);
  assert.equal(await status(unclaimed), undefined);

  // A mail server that does not answer holds back only its own person's mail, also what falls due meanwhile.
  const strangerId = ((await stranger.request('GET', '/api/auth/me')).body.user as FixtureValue).id as string;
  const strangerAccount = crypto.randomUUID();
  await pool.execute(`INSERT INTO mail_accounts (id, user_id, email_address, provider, smtp_host, encrypted_password, sync_mode, is_active)
    VALUES (?, ?, 'schedule-stranger@example.test', 'custom', 'smtp.example.test', 'x', 'download', TRUE)`, [strangerAccount, strangerId]);
  const due = async (person: string, personAccount: string, subject: string, minutes: number) => {
    const id = crypto.randomUUID();
    await pool.execute(`INSERT INTO emails (id, user_id, mail_account_id, subject, from_address, to_addresses, body_text, folder, is_draft)
      VALUES (?, ?, ?, ?, 'sender@example.test', '["team@example.test"]', 'Synthetic body', 'drafts', TRUE)`, [id, person, personAccount, subject]);
    await pool.execute(`INSERT INTO mail_scheduled_sends (id, user_id, email_id, mail_account_id, send_at, client_key)
      VALUES (UUID(), ?, ?, ?, ?, ?)`, [person, id, personAccount, inMinutes(minutes), `scheduled-${id}`]);
    return id;
  };
  const silent = [await due(ownerId, account, 'First to a silent server', -9), await due(ownerId, account, 'Second to a silent server', -8)];
  let answer!: () => void;
  const silence = new Promise<void>(resolve => { answer = resolve; });
  const slowForOwner = async (userId: string, draftId: string) => { if (userId === ownerId) await silence; return deliver(userId, draftId); };
  const others = [await due(strangerId, strangerAccount, 'Behind the silent server', -7)];
  const pass = await scheduled.startDueScheduledSends(new Date(), slowForOwner);
  const until = async (done: () => boolean) => { for (let wait = 0; !done() && wait < 100; wait++) await new Promise(resolve => setTimeout(resolve, 50)); };
  await until(() => handedOver.includes(others[0]));
  others.push(await due(strangerId, strangerAccount, 'Due while the server is silent', -1));
  assert.deepEqual(await scheduled.runDueScheduledSends(new Date(), slowForOwner), { sent: 1 });
  assert.deepEqual(handedOver.slice(-2), others);
  assert.equal((await status(silent[1])).status, 'scheduled', 'one after another for the same person');
  answer();
  assert.deepEqual(await pass.done, { sent: 3 });
  assert.deepEqual(handedOver.slice(-2), silent, 'in the order of their times, each once');

  // An account that cannot send says why: at once, and in Drafts for a scheduled or delayed send.
  const unsendable = await email({ subject: 'No way out', draft: true, folder: 'drafts', to: ['team@example.test'] });
  for (const [columns, reason] of [["disconnected_at = UTC_TIMESTAMP(), is_active = FALSE", 'Mail account is inactive or disconnected'],
    ['disconnected_at = NULL, is_active = TRUE, encrypted_password = NULL', 'No password configured for this account']]) {
    await pool.execute(`UPDATE mail_accounts SET ${columns} WHERE id = ?`, [account]);
    const direct = await owner.request('POST', '/api/mail/send', { account_id: account, to: 'team@example.test', subject: 'Now', body: 'Hello' });
    assert.deepEqual([direct.status, direct.body.error], [409, reason]);
    assert.equal((await owner.request('POST', `/api/mail/drafts/${unsendable}/send`, {})).body.error, reason);
    assert.equal((await schedule(owner, unsendable, 5)).status, 200);
    await scheduled.runDueScheduledSends(inMinutes(6));
    const row = ((await owner.request('GET', '/api/mail/emails?folder=drafts')).body.emails as FixtureValue[]).find(item => item.id === unsendable);
    assert.deepEqual([row.scheduled_send_status, row.scheduled_send_error], ['failed', reason]);
  }

  // A deactivated person's scheduled mail does not go out.
  const inactive = await email({ subject: 'After leaving', draft: true, folder: 'drafts', to: ['team@example.test'] });
  await schedule(owner, inactive, 5);
  await pool.execute('UPDATE users SET is_active = FALSE WHERE id = ?', [ownerId]);
  assert.deepEqual(await scheduled.runDueScheduledSends(inMinutes(6), deliver), { sent: 0 });
  assert.equal((await status(inactive)).status, 'scheduled');
});

test('a save written on an older version of the draft changes nothing, its own repeat does, and a first save repeated makes one draft', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const fs = require('node:fs/promises') as typeof import('node:fs/promises'), path = require('node:path') as typeof import('node:path');
  const root = await fs.mkdtemp(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'unihub-draft-version-'));
  process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = root;
  t.after(async () => { delete process.env.MAIL_ATTACHMENT_UPLOAD_ROOT; await fs.rm(root, { recursive: true, force: true }); });
  const { pool, owner, stranger, ownerId, account } = await setup(t, 'version');
  const file = (name: string) => ({ filename: name, dataBase64: Buffer.from(name).toString('base64'), client_id: name.split('.')[0] });
  const detail = async (id: string) => (await owner.request('GET', `/api/mail/emails/${id}`)).body.email as FixtureValue;
  const save = async (id: string, body: object) => { const { status, body: answer } = await owner.request('PUT', `/api/mail/drafts/${id}`, body); return { status, code: answer.code, draft: answer.draft as FixtureValue, uploaded: answer.uploaded as FixtureValue }; };
  const holds = (draft: FixtureValue) => [draft.subject, draft.body_text, draft.attachments.map((entry: FixtureValue) => entry.filename)];
  const drafts = async () => (await pool.execute<RowDataPacket[]>('SELECT id FROM emails WHERE user_id = ? AND is_draft = TRUE', [ownerId]))[0].map(row => row.id);

  // The answer to the first save is lost and it comes again, also while the first still runs: one draft, its file once.
  const first = { account_id: account, to: 'team@example.test', subject: 'Plan', body: 'One', isHtml: false, attachments: [file('one.txt')], existing_attachment_ids: [] };
  const create = (body: object = first, who = owner) => who.request('POST', '/api/mail/drafts', body, { 'idempotency-key': 'draft-first-save' });
  const created = (await Promise.all([create(), create()])).concat(await create()).map(answer => { assert.equal(answer.status, 200, String(answer.body.error)); return answer.body; });
  const id = (created[0].draft as FixtureValue).id as string;
  assert.deepEqual([created.map(answer => (answer.draft as FixtureValue).id), await drafts()], [[id, id, id], [id]]);
  const known = created[2].draft as FixtureValue;
  assert.deepEqual([holds(known), (created[2].uploaded as FixtureValue)[0].client_id], [['Plan', 'One', ['one.txt']], 'one']);
  assert.equal((await create(first, stranger)).status, 404, 'the key opens nothing of another person');
  assert.equal((await detail(id)).draft_version, known.draft_version, 'the open message and the save name the same version');

  // Two windows opened it. The second adds a file; the first, saving its text and files after that, changes nothing.
  const theirs = await save(id, { subject: 'Plan', existing_attachment_ids: [known.attachments[0].id], attachments: [file('two.txt')], draft_version: known.draft_version });
  assert.deepEqual([theirs.status, holds(theirs.draft)], [200, ['Plan', 'One', ['one.txt', 'two.txt']]]);
  const older = await save(id, { subject: 'Plan B', existing_attachment_ids: [known.attachments[0].id], attachments: [], draft_version: known.draft_version });
  assert.deepEqual([older.status, older.code], [409, 'DRAFT_CHANGED']);
  assert.equal((await create()).body.code, 'DRAFT_CHANGED', 'nor does a first save that comes late');
  assert.deepEqual(holds(await detail(id)), ['Plan', 'One', ['one.txt', 'two.txt']]);
  assert.equal((await fs.readdir(path.join(root, ownerId))).length, 2, 'the files on disk are the draft\'s two');

  // The second window's own save, sent again after a lost answer, is no conflict; its next one names the new version.
  const repeat = await save(id, { subject: 'Plan', existing_attachment_ids: [known.attachments[0].id], attachments: [file('two.txt')], draft_version: known.draft_version });
  assert.deepEqual([repeat.status, holds(repeat.draft), repeat.uploaded.length], [200, ['Plan', 'One', ['one.txt', 'two.txt']], 1]);
  assert.equal((await save(id, { subject: 'Plan C', draft_version: repeat.draft.draft_version })).status, 200);
  assert.equal((await save(id, { subject: 'Plan D' })).status, 200, 'an app that names no version saves as before');

  // Deleted elsewhere, it is not made again by a late save.
  assert.equal((await owner.request('DELETE', `/api/mail/drafts/${id}`)).status, 200);
  assert.deepEqual([(await save(id, { subject: 'Late' })).code, (await create()).body.code, await drafts()], ['DRAFT_NOT_FOUND', 'DRAFT_NOT_FOUND', []]);
});

test('a draft another mail program wrote becomes the person\'s own on the first save: files and hidden recipients come along, the original goes to Trash, a repeat makes no second copy', {
  skip: !process.env.MYSQL_TEST_HOST, timeout: 120000,
}, async t => {
  const fs = require('node:fs/promises') as typeof import('node:fs/promises'), path = require('node:path') as typeof import('node:path');
  const root = await fs.mkdtemp(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'unihub-taken-draft-'));
  process.env.MAIL_RAW_STORAGE_ROOT = path.join(root, 'raw');
  process.env.MAIL_ATTACHMENT_UPLOAD_ROOT = path.join(root, 'attachments');
  t.after(async () => { delete process.env.MAIL_RAW_STORAGE_ROOT; delete process.env.MAIL_ATTACHMENT_UPLOAD_ROOT; await fs.rm(root, { recursive: true, force: true }); });
  const { pool, owner, stranger, ownerId, account } = await setup(t, 'taken');
  const { persistImportedMessage } = require('../dist/src/services/mail-import') as typeof import('../src/services/mail-import');
  const { parseMessage } = require('../dist/src/services/mail-engine/content') as typeof import('../src/services/mail-engine/content');
  await owner.request('GET', '/api/mail/folders');
  const [[trash]] = await pool.execute<RowDataPacket[]>("SELECT id FROM mail_folders WHERE user_id = ? AND slug = 'trash'", [ownerId]);
  await pool.execute("INSERT INTO mail_folder_remote_boxes (folder_id, mail_account_id, remote_name) VALUES (?, ?, 'Trash')", [trash.id, account]);

  const file = (type: string, name: string, content: string) => ['--b', `Content-Type: ${type}`, `Content-Disposition: attachment; filename="${name}"`, `Content-ID: <${name}@example.test>`,
    'Content-Transfer-Encoding: base64', '', Buffer.from(content).toString('base64')];
  let uid = 0;
  const arrives = async (subject: string) => {
    const raw = Buffer.from(['From: taken-owner@example.test', 'To: "Doe, Jane" <jane@example.test>', 'Bcc: Boss <boss@example.test>', `Subject: ${subject}`, `Message-ID: <${++uid}@other-program.example.test>`,
      'Content-Type: multipart/related; boundary=b', '', '--b', 'Content-Type: text/html', '', '<p>First words</p><img src="cid:shown.png@example.test">',
      ...file('image/png', 'shown.png', 'one'), ...file('application/pdf', 'plan.pdf', 'the plan'), ...file('text/plain', 'notes.txt', 'the notes'), '--b--', ''].join('\r\n'));
    const parsed = await parseMessage(raw);
    const { emailId } = await persistImportedMessage({ db: pool, account: { user_id: ownerId, sync_mode: 'sync' }, accountId: account, folderName: 'Drafts', uid, uidValidity: 5,
      messageId: parsed.messageId!, fullEmail: raw, parsed, fromAddress: 'taken-owner@example.test', fromName: null, toAddresses: ['jane@example.test'], folder: 'drafts', isRead: true,
      archiveRaw: async ({ emailId: id }) => {
        const rawStoragePath = path.join(root, 'raw', ownerId, `${id}.eml`);
        await fs.mkdir(path.dirname(rawStoragePath), { recursive: true });
        await fs.writeFile(rawStoragePath, raw);
        return { rawStoragePath, rawSha256: crypto.createHash('sha256').update(raw).digest('hex'), rawBytes: raw.length, rawFormat: 'exact_octets', rawVerified: true };
      }, enqueueDeletion: async () => {} });
    await pool.execute("UPDATE emails SET remote_folder = 'Drafts', remote_uid = ?, remote_uidvalidity = 5 WHERE id = ?", [uid, emailId]);
    return emailId;
  };
  const detail = async (id: string) => (await owner.request('GET', `/api/mail/emails/${id}`)).body.email as FixtureValue;
  const listed = async (folder: string) => ((await owner.request('GET', '/api/mail/emails')).body.emails as FixtureValue[]).filter(row => row.folder === folder).map(row => row.id).sort();
  const content = async (id: string) => fs.readFile((await pool.execute<RowDataPacket[]>('SELECT storage_path FROM email_attachments WHERE id = ?', [id]))[0][0].storage_path, 'utf8');
  const save = (who: FixtureValue, id: string, body: object) => who.request('PUT', `/api/mail/drafts/${id}`, body);
  const recipients = { to_addresses: ['"Doe, Jane" <jane@example.test>'], bcc_addresses: ['Boss <boss@example.test>'] };

  for (const mode of ['sync', 'download']) {
    await pool.execute('UPDATE mail_accounts SET sync_mode = ? WHERE id = ?', [mode, account]);
    const source = await arrives(`Offer ${mode}`);
    const opened = await detail(source);
    assert.deepEqual([opened.to_addresses, opened.bcc_addresses, opened.attachments.map((entry: FixtureValue) => entry.filename)],
      [recipients.to_addresses, recipients.bcc_addresses, ['notes.txt', 'plan.pdf']], `${mode}: the composer opens with all of it`);
    assert.equal((await save(stranger, source, { subject: 'Mine now' })).status, 404);
    assert.equal((await stranger.request('DELETE', `/api/mail/drafts/${source}`)).status, 404);
    assert.deepEqual(await listed('drafts'), [source]);

    // As the composer saves it: one file taken out, the other named, which the answer pairs.
    const plan = opened.attachments.find((entry: FixtureValue) => entry.filename === 'plan.pdf').id;
    const edit = { subject: 'Changed here', existing_attachment_ids: [], attachments: [{ attachment_id: plan, filename: 'plan.pdf', client_id: 'plan' }] };
    const saved = await save(owner, source, edit);
    assert.equal(saved.status, 200, String(saved.body.error));
    const draft = saved.body.draft as FixtureValue;
    assert.notEqual(draft.id, source);
    assert.deepEqual({ ...draft, uploaded: saved.body.uploaded }, { ...draft, is_draft: true, subject: 'Changed here', body_html: opened.body_html, mail_account_id: account, ...recipients, uploaded: [{ client_id: 'plan', id: draft.attachments[0].id }] });
    assert.deepEqual([draft.attachments.length, await content(draft.attachments[0].id)], [1, 'the plan']);
    assert.deepEqual([await listed('drafts'), (await listed('trash')).includes(source)], [[draft.id], true], `${mode}: one draft, the original in Trash`);
    assert.equal((await detail(source)).folder, 'trash', `${mode}: opened there it is read, not written into the draft again`);

    // Another window still has the original open: its save does not replace what this one stored; the repeat of this one's own does.
    const versioned = { ...edit, draft_version: opened.draft_version };
    assert.equal((await save(owner, source, { ...versioned, subject: 'The other window' })).body.code, 'DRAFT_CHANGED');
    const repeated = (await save(owner, source, versioned)).body.draft as FixtureValue;
    assert.deepEqual([repeated.id, repeated.subject, repeated.attachments.length], [draft.id, 'Changed here', 1]);

    // The answer was lost: the same save again goes to the same draft.
    const again = await save(owner, source, { ...edit, subject: 'Changed twice' });
    assert.deepEqual([(again.body.draft as FixtureValue).id, (again.body.draft as FixtureValue).subject, (again.body.draft as FixtureValue).attachments.length], [draft.id, 'Changed twice', 1]);
    assert.deepEqual(await listed('drafts'), [draft.id]);
    assert.equal((await owner.request('DELETE', `/api/mail/drafts/${draft.id}`)).status, 200);
    assert.deepEqual(await listed('drafts'), []);

    // Two saves at once share one copy; a save that names no files keeps them all.
    const second = await arrives(`Plan ${mode}`);
    const both = await Promise.all([save(owner, second, { subject: 'One' }), save(owner, second, { subject: 'Two' })]);
    const ids = both.map(answer => (answer.body.draft as FixtureValue)?.id);
    assert.deepEqual([ids[0], ids[0]], [ids[1], (await listed('drafts'))[0]]);
    assert.deepEqual((await detail(ids[0])).attachments.map((entry: FixtureValue) => entry.filename), ['notes.txt', 'plan.pdf']);
    await owner.request('DELETE', `/api/mail/drafts/${ids[0]}`);

    // Deleted unopened, it goes to Trash like any message.
    const third = await arrives(`Gone ${mode}`);
    assert.equal((await owner.request('DELETE', `/api/mail/drafts/${third}`)).status, 200);
    assert.deepEqual([await listed('drafts'), (await listed('trash')).includes(third)], [[], true]);
  }

  // A refused save changes nothing: the original stays where it is.
  const kept = await arrives('Not all here');
  const files = (await fs.readdir(path.join(root, 'attachments', ownerId))).length;
  assert.equal((await save(owner, kept, { attachments: Array.from({ length: 21 }, () => ({ filename: 'x.txt', dataBase64: 'eA==' })) })).status, 400);
  await pool.execute('UPDATE emails SET import_complete = FALSE WHERE id = ?', [kept]);
  assert.equal((await save(owner, kept, { subject: 'Changed' })).body.code, 'DRAFT_CONTENT_MISSING');
  assert.deepEqual([await listed('drafts'), (await fs.readdir(path.join(root, 'attachments', ownerId))).length], [[kept], files]);

  // A server without a Trash folder: the draft can be written all the same, and the original stays.
  await pool.execute("UPDATE mail_accounts SET sync_mode = 'sync' WHERE id = ?", [account]);
  await pool.execute('UPDATE emails SET import_complete = TRUE WHERE id = ?', [kept]);
  await pool.execute('DELETE FROM mail_folder_remote_boxes WHERE mail_account_id = ?', [account]);
  const beside = (await save(owner, kept, { subject: 'Changed' })).body.draft as FixtureValue;
  assert.deepEqual(await listed('drafts'), [beside.id, kept].sort());
});
