import type { FixtureValue } from './helpers/test-types.cts';
import type { RowDataPacket } from 'mysql2/promise';
// Requires an initially empty, disposable MariaDB database ending in _test.
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const crypto = require('node:crypto') as typeof import('node:crypto');
const { withTestDatabase } = require('./helpers/test-database.cts') as import('./helpers/test-database.cts').TestDatabaseHelpers;
const { chatPeople } = require('./helpers/chat.cts') as import('./helpers/chat.cts').ChatHelpers;

// Post-quantum chat through the real request handler: Blair's history key
// moves from P-256 to X-Wing with every archive copy kept, her copies are
// sealed again upwards only, approvals and the proof follow the new key,
// and the chat's groups switch to suite 82 once every device can, or once
// the window is over. A new history key is X-Wing; the accounts on P-256 keys
// are put back on them as before the upgrade.
test('post-quantum chat: the history key upgrade, archive formats, approvals, suites and the window, the administrator\'s card', { skip: !process.env.MYSQL_TEST_HOST, timeout: 600000 }, async t => {
  const pool = await withTestDatabase(t);
  const { ids, clients, password, call, refused, random, enrol, classical, challenge, signIn, group, message, send, backup, keyPackage, welcome, xwingKey } = await chatPeople(t, pool);
  const { admin, manager: alex, member: blair, stranger: casey } = clients;
  type Client = typeof alex;
  const rows = async (sql: string, params: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, params))[0];
  const format2 = (size = 1300) => Buffer.concat([Buffer.of(2), crypto.randomBytes(19), Buffer.of(0), crypto.randomBytes(size - 21)]).toString('base64url');
  const pointKey = () => crypto.createECDH('prime256v1').generateKeys().toString('base64url');
  const lowOrder = Buffer.concat([Buffer.from(xwingKey().publicKey, 'base64url').subarray(0, 1184), Buffer.alloc(32)]).toString('base64url');
  const upgrade = (client: Client, value: string, history_public = xwingKey().publicKey, extra: Record<string, unknown> = {}) => client.request('POST', '/api/chat/account/upgrade',
    { value, history_public, key_backup: { ...backup(), format: 2 }, history_old_sealed: format2(1290), ...extra })
    .then(reply => [reply.status, reply.body.code ?? null, reply.body as FixtureValue] as const);
  const account = async (client: Client) => (await call(client, 'GET', '/api/chat/account')).account;
  const copy = async (messageId: string, userId = ids.member) => (await rows('SELECT format, sealed FROM chat_archive WHERE user_id = ? AND message_id = ?', [userId, messageId]))[0];
  const archive = (client: Client, body: Record<string, unknown>) => call(client, 'POST', '/api/chat/archive', body);

  // ── A new key is X-Wing: a P-256 one, from a page from before, is refused ──
  assert.deepEqual(await refused(admin, 'POST', '/api/chat/account', { history_public: pointKey(), key_backup: backup(1) }), [409, 'CHAT_RELOAD']);
  assert.deepEqual(await refused(alex, 'POST', '/api/chat/account/new-key', { history_public: pointKey(), key_backup: backup(1), current_password: password }), [409, 'CHAT_RELOAD']);

  // ── Before: Alex, Blair and Casey on P-256 keys, a chat with archive copies of Alex and Blair ──
  const a1 = await enrol(alex);
  const b1 = await enrol(blair);
  await enrol(casey);
  for (const userId of [ids.manager, ids.member, ids.stranger]) await classical(userId);
  const conversation = (await call(alex, 'POST', '/api/chat/conversations', { user_id: ids.member })).conversation.id as string;
  const g1 = await group(alex, conversation, null, [a1, b1]);
  const m1 = await send(alex, conversation, message(g1));
  const m2 = await send(blair, conversation, message(g1));
  await archive(blair, { copies: [{ message_id: m1.id, sealed: random(300) }] });
  const oldPublic = (await account(blair)).history_public;

  // ── The upgrade is refused a waiting device, a wrong proof, another person's proof and a key that is no X-Wing key ──
  const phone = await signIn('member');
  const b2 = await enrol(phone, undefined, { waiting: true });
  // It asks for an approval just before the upgrade, with a P-256 one-time key.
  const p256OneTime = pointKey();
  await call(phone, 'POST', '/api/chat/devices/current/approval', { public_key: p256OneTime });
  assert.deepEqual((await upgrade(phone, random(40))).slice(0, 2), [403, 'CHAT_DEVICE_WAITING']);
  assert.deepEqual((await upgrade(blair, random(40))).slice(0, 2), [403, 'CHAT_PROOF_INVALID'], 'a wrong proof');
  const proof = await challenge(blair);
  assert.deepEqual((await upgrade(casey, proof)).slice(0, 2), [403, 'CHAT_PROOF_INVALID'], "another person's proof");
  assert.deepEqual((await upgrade(blair, proof, lowOrder)).slice(0, 2), [400, 'CHAT_ACCOUNT_INVALID'], 'a low-order X25519 half');
  // Settings' change of passphrase sends the account password: a wrong one changes nothing.
  assert.deepEqual((await upgrade(blair, proof, undefined, { current_password: 'not-the-password' })).slice(0, 2), [403, 'PASSWORD_INCORRECT']);
  assert.equal((await account(blair)).history_public, oldPublic);

  // ── The upgrade: the new key holds, the old one stays beside it, every copy stays; once only ──
  const key = xwingKey();
  const [status, , body] = await upgrade(blair, proof, key.publicKey, { current_password: password });
  assert.equal(status, 200, JSON.stringify(body));
  const upgraded = body.account as FixtureValue;
  assert.deepEqual([upgraded.history_public, upgraded.key_backup.format, upgraded.history_old_public, !!upgraded.history_old_sealed], [key.publicKey, 2, oldPublic, true]);
  assert.equal((await rows('SELECT COUNT(*) AS n FROM chat_archive WHERE user_id = ?', [ids.member]))[0].n, 2);
  assert.equal((await rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'chat.key_upgraded' AND actor_id = ?", [ids.member]))[0].n, 1);
  assert.deepEqual((await upgrade(blair, random(40))).slice(0, 2), [409, 'CHAT_ACCOUNT_UPGRADED'], 'twice');

  // ── The request opened before the upgrade is not approved: the X-Wing key is never sealed to a P-256 one-time key ──
  assert.deepEqual(await refused(blair, 'POST', `/api/chat/devices/${b2}/approve`, { public_key: p256OneTime, sealed_key: format2(1169) }), [404, 'CHAT_APPROVAL_NOT_FOUND']);

  // ── The proof of an upgraded account is sealed in format 2 ──
  const sealed = (await call(phone, 'POST', '/api/chat/devices/current/challenge')).sealed;
  assert.equal((await call(phone, 'POST', '/api/chat/devices/current/proof', { value: key.open(sealed, 'proof').toString('base64url') })).state, 'joined');

  // ── An approval asks with an X-Wing one-time key ──
  const tablet = await signIn('member');
  const b3 = await enrol(tablet, undefined, { waiting: true });
  assert.deepEqual(await refused(tablet, 'POST', '/api/chat/devices/current/approval', { public_key: pointKey() }), [409, 'CHAT_RELOAD'], 'a P-256 key, from an old page');
  assert.deepEqual(await refused(tablet, 'POST', '/api/chat/devices/current/approval', { public_key: lowOrder }), [400, 'CHAT_APPROVAL_INVALID']);
  const oneTime = xwingKey().publicKey;
  assert.ok((await call(tablet, 'POST', '/api/chat/devices/current/approval', { public_key: oneTime })).approval_requested_at);
  const handover = format2(1169);
  await call(blair, 'POST', `/api/chat/devices/${b3}/approve`, { public_key: oneTime, sealed_key: handover });
  const approved = await call(tablet, 'GET', '/api/chat/devices/current');
  assert.deepEqual([approved.state, approved.sealed_key], ['joined', handover]);

  // ── After the upgrade every new copy of Blair's is format 2 ──
  const g2 = await group(alex, conversation, g1, [a1, b1, b2, b3]);
  assert.deepEqual(await refused(blair, 'POST', '/api/chat/archive', { copies: [{ message_id: m1.id, sealed: random(300) }] }), [409, 'CHAT_RELOAD']);
  // A format 1 copy whose random salt starts with 2 is told apart by its P-256 key at bytes 20 and 21.
  const format1Shaped = Buffer.concat([Buffer.of(2), crypto.randomBytes(19), Buffer.of(65, 4), crypto.randomBytes(1300)]).toString('base64url');
  assert.deepEqual(await refused(blair, 'POST', '/api/chat/archive', { copies: [{ message_id: m1.id, sealed: format1Shaped }] }), [409, 'CHAT_RELOAD']);
  assert.deepEqual(await refused(blair, 'POST', `/api/chat/conversations/${conversation}/messages`, message(g2, { archive: random(300) })), [409, 'CHAT_RELOAD'], "an old page's message");
  const m3 = await send(blair, conversation, message(g2, { archive: format2() }));
  assert.equal((await copy(m3.id)).format, 2);

  // ── Replaced upwards only: a format 2 copy replaces the old one, the first format 2 copy stays ──
  const first = format2();
  assert.deepEqual(await archive(blair, { copies: [{ message_id: m1.id, sealed: first }] }), { stored: 1, unreadable: 0 });
  assert.deepEqual(await archive(blair, { copies: [{ message_id: m1.id, sealed: format2() }] }), { stored: 0, unreadable: 0 });
  assert.deepEqual(await copy(m1.id), { format: 2, sealed: first });

  // ── format=1 lists only old copies; the old key stays while one is left ──
  const old = async () => (await call(blair, 'GET', '/api/chat/archive?format=1')).copies.map((item: FixtureValue) => item.message_id);
  assert.deepEqual(await old(), [m2.id]);
  assert.ok((await account(blair)).history_old_sealed);

  // ── Unreadable marks only the caller's own old copies ──
  assert.deepEqual(await archive(blair, { unreadable: [m2.id, m1.id] }), { stored: 0, unreadable: 1 });
  assert.deepEqual([(await copy(m2.id)).format, (await copy(m1.id)).format, (await copy(m1.id, ids.manager)).format], [9, 2, 1], "Alex's copy is his");
  assert.deepEqual(await archive(alex, { unreadable: [m2.id] }), { stored: 0, unreadable: 0 });
  assert.equal((await copy(m2.id)).format, 9);

  // ── The administrator's card ──
  const card = await call(admin, 'GET', '/api/admin/chat/encryption');
  const oldCopies = async (userId: string) => Number((await rows('SELECT COUNT(*) AS n FROM chat_archive WHERE user_id = ? AND format = 1', [userId]))[0].n);
  assert.deepEqual([card.accounts, card.upgraded, card.old_copies, card.unreadable_copies, card.classical_chats], [3, 1, await oldCopies(ids.manager), 1, 1]);
  assert.deepEqual(card.waiting.map((person: FixtureValue) => [person.user_id, person.old_copies]).sort(),
    [[ids.manager, await oldCopies(ids.manager)], [ids.stranger, 0]].sort());
  assert.ok(Date.parse(card.window_ends_at) > Date.now() + 29 * 24 * 3600 * 1000);
  assert.equal((await refused(alex, 'GET', '/api/admin/chat/encryption'))[0], 403, 'administrators only');

  // ── No old copy left: the old key goes; an unreadable copy is still replaced upwards ──
  assert.deepEqual(await old(), []);
  assert.deepEqual([(await account(blair)).history_old_public, (await account(blair)).history_old_sealed], [null, null]);
  assert.deepEqual(await archive(blair, { copies: [{ message_id: m2.id, sealed: first }] }), { stored: 1, unreadable: 0 });
  assert.equal((await copy(m2.id)).format, 2);

  // ── Suite 82 key packages: their size, their suite and their number ──
  const topUp = (client: Client, body: Record<string, unknown>) => refused(client, 'POST', '/api/chat/devices/current/key-packages', body);
  assert.deepEqual(await topUp(blair, { key_packages: [keyPackage(82, 12001)] }), [400, 'CHAT_KEY_PACKAGES_INVALID'], 'too large');
  assert.deepEqual(await topUp(blair, { key_packages: [keyPackage(1, 1025)] }), [400, 'CHAT_KEY_PACKAGES_INVALID'], 'a classical one too large');
  assert.deepEqual(await topUp(blair, { key_packages: [keyPackage(2)] }), [400, 'CHAT_KEY_PACKAGES_INVALID'], 'another suite');
  assert.deepEqual(await topUp(blair, { key_packages: Array.from({ length: 26 }, () => keyPackage(82, 8729)) }), [400, 'CHAT_KEY_PACKAGES_LIMIT']);
  for (const client of [blair, phone, tablet]) {
    const answer = await call(client, 'POST', '/api/chat/devices/current/key-packages', { key_packages: [keyPackage(82, 8729)], last_resort: [keyPackage(82, 8729)] });
    assert.equal(answer.key_packages_by_suite[82], 1);
  }

  // ── One device without suite 82 packages: inside the window the chat stays classical ──
  const claim = (client: Client, suites = '') => client.request('POST', `/api/chat/conversations/${conversation}/key-packages${suites && `?suites=${suites}`}`)
    .then(reply => [reply.status, reply.body.code ?? reply.body.suite, reply.body.key_packages as FixtureValue[]] as const);
  assert.deepEqual((await claim(alex)).slice(0, 2), [200, 1]);
  await send(alex, conversation, message(g2));

  // ── Every device ready: suite 82; an old page is refused, the classical group is out of date ──
  await call(alex, 'POST', '/api/chat/devices/current/key-packages', { key_packages: [keyPackage(82, 8729)] });
  assert.deepEqual((await claim(alex)).slice(0, 2), [409, 'CHAT_RELOAD'], 'a page that knows only suite 1');
  const [, suite, packages] = await claim(alex, '1,82');
  assert.equal(suite, 82);
  assert.deepEqual(packages.map((item: FixtureValue) => [item.chat_device_id, Buffer.from(item.key_package, 'base64url').readUInt16BE(2)]).sort(),
    [b1, b2, b3].map(id => [id, 82]).sort());
  assert.deepEqual(await refused(alex, 'POST', `/api/chat/conversations/${conversation}/messages`, message(g2)), [409, 'CHAT_GROUP_STALE']);
  const newGroup = (previous: string, suiteOf: number, devices: string[]) => refused(alex, 'POST', `/api/chat/conversations/${conversation}/groups`,
    { group_id: crypto.randomUUID(), previous_group_id: previous, welcome: welcome(suiteOf), chat_device_ids: devices });
  assert.deepEqual(await newGroup(g2, 2, [a1, b1, b2, b3]), [400, 'CHAT_GROUP_INVALID'], 'a Welcome of another suite');
  const g3 = crypto.randomUUID();
  await call(alex, 'POST', `/api/chat/conversations/${conversation}/groups`, { group_id: g3, previous_group_id: g2, welcome: welcome(82), chat_device_ids: [a1, b1, b2, b3] });
  await send(alex, conversation, message(g3));
  assert.equal((await rows('SELECT suite FROM chat_groups WHERE id = ?', [g3]))[0].suite, 82);

  // ── A device without suite 82 packages counts inside the window only; after it, classical groups and packages go ──
  const laptop = await signIn('manager');
  const a2 = await enrol(laptop);
  const devices = async () => (await call(alex, 'GET', `/api/chat/conversations/${conversation}/devices`)).devices.map((device: FixtureValue) => device.chat_device_id);
  assert.ok((await devices()).includes(a2));
  assert.deepEqual((await claim(alex, '1,82')).slice(0, 2), [200, 1]);
  await pool.execute('UPDATE schema_migrations SET completed_at = completed_at - INTERVAL 31 DAY WHERE id = 39');
  assert.ok(!(await devices()).includes(a2), 'left out like a device not signed in to Chat');
  assert.deepEqual((await claim(alex, '1,82')).slice(0, 2), [200, 82]);
  await send(alex, conversation, message(g3));
  assert.deepEqual(await newGroup(g3, 1, [a1, b1, b2, b3]), [409, 'CHAT_RELOAD'], 'no classical group after the window');
  const { runChatRetention } = require('../dist/src/services/chat-retention') as typeof import('../src/services/chat-retention');
  await runChatRetention();
  assert.deepEqual((await rows(`SELECT (SELECT COUNT(*) FROM chat_key_packages WHERE suite = 1) AS packages,
    (SELECT COUNT(*) FROM chat_groups WHERE suite = 1 AND welcome IS NOT NULL) AS classical, (SELECT COUNT(*) FROM chat_groups WHERE id = ? AND welcome IS NOT NULL) AS kept`, [g3]))[0],
  { packages: 0, classical: 0, kept: 1 });

  // ── A person whose joined devices are all left out is not called signed out ──
  await pool.execute('DELETE FROM chat_key_packages WHERE chat_device_id IN (?, ?, ?)', [b1, b2, b3]);
  const listed = (await call(alex, 'GET', '/api/chat/conversations')).conversations.find((item: FixtureValue) => item.id === conversation);
  assert.match(listed.peer.reason, /has not opened UniHub since Chat's encryption was strengthened\.$/);
});
