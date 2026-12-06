import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { getDb, setDb } = require('../dist/src/state') as typeof import('../src/state');
const account = { id: 'account', user_id: 'owner', sync_mode: 'sync' };
const job = { id: 'job', operation_id: 'op', mail_account_id: 'account', user_id: 'owner',
  lease_owner: 'worker', worker_generation: 9, kind: 'reconcile' };
const source = { id: 'src', remote_name: 'INBOX', slug: 'inbox', uidvalidity: 123 };
const base = { id: 'op', user_id: 'owner', mail_account_id: 'account', email_id: 'email',
  action: 'move', state: 'reconciling', dispatched: 1, remote_folder: 'INBOX', remote_uid: 8,
  remote_uidvalidity: 123, target_value: 'Archive' };

test('recovered flag readback settles only exact converged desired bit without STORE', async t => {
  const previous = getDb(); t.after(() => setDb(previous));
  const op = { ...base, action: 'star', target_value: '1' };
  setDb({ async execute(sql: string) {
    if (sql.includes('SELECT * FROM mail_writebacks')) return [[op]];
    if (sql.includes('FROM mail_remote_mailboxes')) return [[source]];
    if (sql.includes('SELECT observation_revision')) return [[{ observation_revision: 5 }]];
    assert.fail(sql);
  } } as FixtureValue);
  const runtime = require('../dist/src/services/mail-engine/runtime') as typeof import('../src/services/mail-engine/runtime');
  const transport = require('../dist/src/services/mail-engine/transport') as typeof import('../src/services/mail-engine/transport');
  const reconciliation = require('../dist/src/services/mail-engine/reconciliation') as typeof import('../src/services/mail-engine/reconciliation');
  const settled: FixtureValue[] = [];
  t.mock.method(runtime, 'assertFence', async () => {});
  t.mock.method(transport, 'selectMailbox', async (_cx: FixtureValue, opts: FixtureValue) => {
    assert.equal(opts.readOnly, true); return { uidvalidity: 123 };
  });
  t.mock.method(transport, 'fetchMetadataWindow', async (_cx: FixtureValue, opts: FixtureValue) => ({ complete: true,
    uidvalidity: 123, startUid: opts.startUid, endUid: opts.endUid,
    items: [{ uid: 8, flags: ['\\Flagged'], modseq: '9007199254740993' }] }));
  t.mock.method(transport, 'setFlag', async () => assert.fail('no flag mutation in recovered readback'));
  t.mock.method(reconciliation, 'settleFlagObservation', async (input: FixtureValue) => (settled.push(input), { settled: true }));
  const { runRecoveredReconcileJob } = require('../dist/src/services/mail') as typeof import('../src/services/mail');
  const result = await runRecoveredReconcileJob({ job, account, connection: {}, signal: new AbortController().signal,
    report() {} } as FixtureValue);
  assert.equal(result.success, true); assert.equal((result as FixtureValue).more, undefined);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].modseq, '9007199254740993');
  assert.equal(settled[0].observationRevision, 5);
  assert.equal(settled[0].workerGeneration, 9);
});
