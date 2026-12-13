import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
// Their fakes model mail work; policy reads answer as none (helpers/no-policies.cts).
require('./helpers/no-policies.cts');
const { setDb } = require('../dist/src/state') as typeof import('../src/state');
const writes = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
const settle = require('../dist/src/services/mail-engine/reconciliation') as typeof import('../src/services/mail-engine/reconciliation');
const ops = require('../dist/src/services/mail-engine/operations') as typeof import('../src/services/mail-engine/operations');

function model() {
  const userId = 'owner', accountId = 'account';
  const op = { id: 'op1', user_id: userId, mail_account_id: accountId, email_id: 'item', action: 'move',
    target_value: 'Filed', target_folder: 'filed', remote_folder: 'INBOX', remote_uid: 12,
    remote_uidvalidity: 9, source_occurrence_id: 'source', intent_revision: 1, state: 'reconciling',
    status: 'pending', dispatched: 1 };
  const mailbox = { id: 'box', user_id: userId, mail_account_id: accountId, state: 'active', remote_name: 'Filed', uidvalidity: 10 };
  const destination = { id: 'dest', email_id: 'item', user_id: userId, mail_account_id: accountId,
    mailbox_id: 'box', uid: 77, uidvalidity: 10, presence: 'present' };
  const source = { id: 'source', email_id: 'item', presence: 'present' };
  const email = { id: 'item', user_id: userId, mail_account_id: accountId, remote_folder: 'INBOX', remote_uid: 12 };
  const commands: FixtureValue[] = [];
  const cx: FixtureValue = { execute: async (sql: string, args: FixtureValue) => {
    commands.push({ sql, args });
    if (sql.includes('SELECT * FROM mail_writebacks WHERE id=')) return [[args[0] === op.id && args[1] === userId && args[2] === accountId ? op : null].filter(Boolean)];
    if (sql.includes('SELECT * FROM mail_remote_mailboxes WHERE id=')) return [[args[0] === 'box' && args[1] === userId ? mailbox : null].filter(Boolean)];
    if (sql.includes('SELECT * FROM mail_remote_occurrences WHERE mailbox_id=')) return [[args[0] === 'box' && Number(args[4]) === 77 ? destination : null].filter(Boolean)];
    if (sql.includes('SELECT presence FROM mail_remote_occurrences')) return [[source]];
    if (sql.includes('SELECT c.mailbox_id FROM mail_remote_mailboxes')) return [[]];
    if (sql.includes('SELECT id FROM mail_operation_attempts')) return [[]];
    if (sql.includes('SELECT * FROM emails WHERE id=')) return [[email]];
    if (sql.includes('SELECT id FROM mail_writebacks WHERE email_id=')) return [[]];
    if (sql.includes("UPDATE mail_remote_occurrences SET presence='absent'")) source.presence = 'absent';
    if (sql.includes('UPDATE emails SET folder=')) { email.remote_folder = args[1]; email.remote_uid = args[2]; }
    if (sql.includes("UPDATE mail_writebacks SET state='confirmed'")) { op.state = 'confirmed'; op.status = 'done'; }
    return [{ affectedRows: 1 }];
  } };
  return { op, mailbox, destination, source, email, cx, commands };
}
const destination = { mailboxId: 'box', folder: 'Filed', uidvalidity: 10, uid: 77 };
const mapping = { uidvalidity: 10, sourceUids: [12], destinationUids: [77] };

test('scan-first prior conflict reconciles only when source absence is evidenced', async () => {
  const f = model(); f.op.state = 'needs_attention';
  const call = (extra: FixtureValue) => settle.settleMoveEvidence({ operationId: f.op.id, userId: 'owner', accountId: 'account',
    destination, source: { absent: false }, evidence: { verified: true, unique: true }, ...extra, executor: f.cx });
  assert.equal((await call({})).reason, 'identity_ambiguous');
  f.source.presence = 'absent';
  assert.equal((await call({})).settled, true);
});
test('legacy rebinding requires covered source epoch and affirmative unique identity proof', async () => {
  const f: FixtureValue = model(); f.op.source_occurrence_id = null; f.op.state = 'needs_attention'; f.op.created_at = new Date(0);
  let covered = false;
  const execute = f.cx.execute;
  f.cx.execute = async (sql: string, args: FixtureValue) => {
    if (sql.includes('SELECT c.mailbox_id FROM mail_remote_mailboxes')) return [covered ? [{ mailbox_id: 'old-box' }] : []];
    if (sql.includes('SELECT presence FROM mail_remote_occurrences') && sql.includes('mailbox_id=')) return [[]];
    return execute(sql, args);
  };
  const probe = (unique: FixtureValue) => settle.settleMoveEvidence({ operationId: 'op1', userId: 'owner', accountId: 'account',
    destination, source: { absent: false }, evidence: { verified: true, unique }, executor: f.cx });
  assert.equal((await probe(true)).reason, 'identity_ambiguous');
  covered = true;
  assert.equal((await probe(false)).reason, 'identity_ambiguous');
  assert.equal((await probe(true)).settled, true);
});
test('another item occupying the target or another owner never settles', async () => {
  const f = model(); f.destination.email_id = 'independent-copy';
  assert.equal((await settle.settleMoveEvidence({ operationId: f.op.id, userId: 'owner', accountId: 'account',
    mapping, destination, executor: f.cx })).reason, 'destination_unverified_or_occupied');
  assert.equal((await settle.settleMoveEvidence({ operationId: f.op.id, userId: 'stranger', accountId: 'account',
    mapping, destination, executor: f.cx })).reason, 'stale_or_missing');
  assert.equal(f.op.state, 'reconciling');
});
test('COPYUID collision with placeholder intents or second occurrence does not steal or drop history', async () => {
  for (const kind of ['intents', 'other']) {
    const f = model(); f.destination.email_id = 'scan-first';
    const original = f.cx.execute;
    f.cx.execute = async (sql: string, args: FixtureValue) => {
      if (sql.includes('SELECT * FROM emails WHERE id=') && args[0] === 'scan-first') return [[{ id: 'scan-first', raw_path: 'preserved.eml' }]];
      if (sql.includes('SELECT id FROM mail_remote_occurrences WHERE email_id=')) return [kind === 'other' ? [{ id: 'other-occurrence' }] : []];
      if (sql.includes('SELECT id FROM mail_writebacks WHERE email_id=?')) return [kind === 'intents' ? [{ id: 'accepted-intent' }] : []];
      return original(sql, args);
    };
    const result = await settle.settleMoveEvidence({ operationId: 'op1', userId: 'owner', accountId: 'account',
      mapping, destination, evidence: { verified: true }, executor: f.cx });
    assert.equal(result.reason, 'placeholder_has_other_identity_or_intents');
    assert.equal(f.destination.email_id, 'scan-first'); assert.equal(f.op.state, 'reconciling');
    assert(!f.commands.some(item => item.sql.includes('UPDATE emails SET folder=')));
  }
});
test('idempotency key syntax, canonical payload, bounded backoff and no dispatch without a lease', async () => {
  assert.equal(writes.canonicalRequest(['b','a'], { star: 1, read: true }),
    writes.canonicalRequest(['a','b'], { read: 1, star: true }));
  assert.notEqual(writes.canonicalRequest(['a'], { move: 'Filed' }), writes.canonicalRequest(['a'], { move: 'Archive' }));
  for (const key of ['', '\n', ' ', 'x'.repeat(129)]) assert.throws(() => writes.keyCheck(key), { status: 400 });
  assert.equal(writes.keyCheck('safe-key_1'), 'safe-key_1');
  assert(ops.retryDelay(5) > ops.retryDelay(2)); assert(ops.retryDelay(500) <= 3600);
  await assert.rejects(ops.processDueOperations({ id: 'a', user_id: 'u' }, {} as FixtureValue, {}), { code: 'MAIL_WORKER_FENCED' });
});
test('receipt readback is owner-scoped and replays the original admission response', async () => {
  const response = { message: 'Provider changes queued', operation_ids: ['one'], accepted_revision: 1, sync_pending: true };
  setDb({ execute: (async (sql: string, args: FixtureValue) => {
    if (sql.includes('mail_command_receipts')) return [[args[0] === 'owner' ? { response_json: JSON.stringify(response) } : null].filter(Boolean)];
    if (sql.includes('mail_writebacks')) return [[{ id: 'one', is_current: 1, action: 'move', dispatched: 1, state: 'reconciling' }]];
    throw new Error(`Unexpected ${sql}`);
  }) } as FixtureValue);
  assert.deepEqual(await writes.getOperationReceipt('stranger', 'key'), { found: false, response: null, operations: [] });
  const found = await writes.getOperationReceipt('owner', 'key');
  assert.equal(found.found, true); assert.deepEqual(found.response, response);
  assert.equal(found.operations[0].retry_action, 'check_outcome');
});
test('restored receipt warns instead of promising provider acceptance; default list retains unresolved history', async () => {
  const queries: FixtureValue[] = [];
  setDb({ execute: (async (sql: string, args: FixtureValue) => {
    queries.push({ sql, args });
    if (sql.includes('mail_command_receipts')) return [[{ response_json: JSON.stringify({
      message: 'Provider changes queued', operation_ids: ['old'], sync_pending: true, recovery_required: true }) }]];
    return [[{ id: 'old', state: 'needs_attention', status: 'conflict', is_current: 0,
      action: 'move', dispatched: 1 }]];
  }) } as FixtureValue);
  const receipt = await writes.getOperationReceipt('owner', 'restored-key');
  assert.equal(receipt.found, true); assert.equal(receipt.response!.recovery_required, true);
  assert.equal(receipt.response!.sync_pending, false); assert.match(receipt.response!.message!, /revalidation/);
  const recent = await writes.listWritebacks('owner', { accountId: 'account' });
  assert.equal(recent.operations[0].retry_action, 'check_outcome');
  assert.match(queries.at(-1).sql, /is_current=TRUE OR state IN/);
  assert.deepEqual(queries.at(-1).args, ['owner', 'account', '100']);
  await writes.listWritebacks('owner', { includeHistory: true, limit: 999 });
  assert.doesNotMatch(queries.at(-1).sql, /is_current=TRUE OR state IN/);
  assert.deepEqual(queries.at(-1).args, ['owner', '200']);
});
test('dispatch attempt is committed before mutation and stale lease cannot fence another write', async () => {
  const steps: FixtureValue[] = [], op = { id: 'op', user_id: 'owner', mail_account_id: 'account', email_id: 'item', state: 'queued',
    remote_folder: 'INBOX', remote_uid: 12, remote_uidvalidity: 9,
    is_current: 1, dispatched: 0 }, engine = { generation: 1, is_active: 1, sync_mode: 'sync', disconnected_at: null };
  let leaseActive = true;
  const cx: FixtureValue = { beginTransaction: async () => { steps.push('begin'); }, commit: async () => { steps.push('commit'); },
    rollback: async () => { steps.push('rollback'); }, release() {},
    execute: async (sql: string, args: FixtureValue) => {
      steps.push(sql);
      if (sql.includes('SELECT * FROM mail_writebacks WHERE id')) return [[op]];
      if (sql.includes('SELECT o.id FROM mail_remote_occurrences o')) return [[{ id: 'source' }]];
      if (sql.includes('FROM mail_engine_accounts a') && sql.includes('lease_owner')) return [leaseActive ? [{ generation: 1 }] : []];
      if (sql.includes('SELECT e.generation, a.is_active')) return [[engine]];
      if (sql.includes('SELECT * FROM mail_operation_attempts WHERE id')) return [[{ id: args[0] }]];
      return [{ affectedRows: 1 }];
    } };
  setDb({ execute: cx.execute, getConnection: async () => cx } as FixtureValue);
  const id = await ops.beginDispatch(op as FixtureValue, 1, '9007199254740993123', 'worker', 'job');
  assert.match(id, /^[0-9a-f-]{36}$/);
  const journal = steps.findIndex(s => s.startsWith('INSERT INTO mail_operation_attempts'));
  const fence = steps.findIndex(s => s.startsWith('UPDATE mail_writebacks SET state ='));
  const commit = steps.lastIndexOf('commit');
  assert(journal > 0 && fence > journal && commit > fence);
  leaseActive = false;
  await assert.rejects(ops.beginDispatch(op as FixtureValue, 1, '9007199254740993123', 'worker', 'job'), { code: 'STALE_FENCE' });
  assert.equal(steps.filter(s => s.startsWith('INSERT INTO mail_operation_attempts')).length, 1);
});
test('cancellation or lease loss between SELECT and FETCH prevents every subsequent provider command', async t => {
  const transport = require('../dist/src/services/mail-engine/transport') as typeof import('../src/services/mail-engine/transport');
  const runtime = require('../dist/src/services/mail-engine/runtime') as typeof import('../src/services/mail-engine/runtime');
  const op = { id: 'flag', user_id: 'owner', mail_account_id: 'account', email_id: 'item',
    action: 'read', remote_folder: 'INBOX', remote_uid: 12, remote_uidvalidity: 9 };
  let fence = 'valid', commands = 0;
  t.mock.method(runtime, 'assertFence', async () => {
    if (fence === 'lost') throw Object.assign(new Error('expired'), { code: 'MAIL_WORKER_FENCED' });
    return { cancellationRequested: fence === 'cancelled' };
  });
  t.mock.method(transport, 'selectMailbox', async () => {
    commands++;
    fence = fence === 'valid' ? 'cancelled' : 'lost';
    return { uidvalidity: 9 };
  });
  t.mock.method(transport, 'fetchMetadataWindow', () => assert.fail('FETCH after cancellation/fence loss'));
  t.mock.method(transport, 'setFlag', () => assert.fail('STORE after cancellation/fence loss'));
  setDb({ execute: (async (sql: string) => {
    if (sql.includes('SELECT observation_revision FROM emails')) return [[{ observation_revision: 0 }]];
    if (sql.includes('backup_restore_jobs') || sql.includes('user_settings')) return [[]];
    throw new Error(`Unexpected SQL ${sql}`);
  }) } as FixtureValue);
  await assert.rejects(ops.applyFlag(op as FixtureValue, {} as FixtureValue, 1, null as FixtureValue, 'worker', 'job'), { code: 'MAIL_WORKER_FENCED' });
  assert.equal(commands, 1);
  fence = 'lost';
  await assert.rejects(ops.applyFlag(op as FixtureValue, {} as FixtureValue, 1, null as FixtureValue, 'worker', 'job'), { code: 'MAIL_WORKER_FENCED' });
  assert.equal(commands, 1, 'lease loss before SELECT makes zero further commands');
});
test('stale scan revision cannot repaint a confirmed flag after overlay retires', async () => {
  const f: FixtureValue = model(); f.op.action = 'read'; f.op.target_value = '1'; f.op.state = 'verifying';
  f.email.observation_revision = 7;
  const result = await settle.settleFlagObservation({ operationId: 'op1', userId: 'owner', accountId: 'account',
    source: { folder: 'INBOX', uid: 12, uidvalidity: 9 }, flags: ['\\Seen', '$custom'],
    modseq: '9007199254740993123', observationRevision: 6, executor: f.cx });
  assert.deepEqual(result, { settled: false, reason: 'stale_observation' });
  assert(!f.commands.some((item: FixtureValue) => item.sql.includes('UPDATE emails SET is_read=')));
});
test('operation state and job kind registries build the SQL fragments and partition the kinds', () => {
  const states = require('../dist/src/services/mail-engine/operation-states') as typeof import('../src/services/mail-engine/operation-states');
  const kinds = require('../dist/src/services/mail-engine/job-kinds') as typeof import('../src/services/mail-engine/job-kinds');
  const repo = require('../dist/src/services/mail-engine/repository') as typeof import('../src/services/mail-engine/repository');
  for (const state of [...states.WAITING, ...states.UNRESOLVED]) assert(states.DUE_SQL.includes(`'${state}'`), `${state} is due`);
  for (const state of states.SETTLED) assert(!states.DUE_SQL.includes(`'${state}'`), `${state} is never due`);
  assert.deepEqual([...new Set([...states.WAITING, ...states.UNRESOLVED, ...states.SETTLED, 'needs_attention'])].sort(), [...states.OPERATION_STATES].sort());
  assert.deepEqual([...kinds.READ_ONLY_KINDS, ...kinds.MUTATION_KINDS].sort(), [...kinds.JOB_KINDS].sort());
  assert.equal(kinds.sqlList(kinds.MUTATION_KINDS), "'operation','reconcile','folder_rename'");
  assert.equal(states.statusFor('rejected'), 'conflict'); assert.equal(states.statusFor('superseded'), 'done'); assert.equal(states.statusFor('executing'), 'pending');
  // Every producer satisfies the one grammar: the browser's UUID and the routes' keys.
  for (const key of ['0f6c1a4e-3b2d-4c7e-9a1b-2d3e4f5a6b7c', 'request-1', 'safe-key_1', 'a:b.c']) assert(repo.CLIENT_KEY_PATTERN.test(key), key);
  for (const key of ['', ' ', 'bad key', 'k\n', 'x'.repeat(129), 'ключ']) assert(!repo.CLIENT_KEY_PATTERN.test(key), JSON.stringify(key));
});
