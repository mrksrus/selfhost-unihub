import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { queueChanges, remoteEligible } = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
test('Download, drafts, Legacy and retained missing mail remain local', async () => {
  const email = { id: 'e', user_id: 'u', mail_account_id: 'a', filing_account_id: 'a', sync_mode: 'sync', remote_folder: 'INBOX', remote_uid: 12, remote_uidvalidity: 9 };
  for (const override of [{ sync_mode: 'download' }, { is_draft: 1 }, { is_legacy: 1 }, { remote_missing: 1 }, { filing_account_id: 'other' }]) {
    const calls: FixtureValue[] = [], row = { ...email, ...override };
    assert.equal(remoteEligible(row as FixtureValue), false);
    assert.equal((await queueChanges({ execute: (async (...args: FixtureValue[]) => { calls.push(args); return [[]]; }) } as FixtureValue, 'u', [(row as FixtureValue)], { read: true })).size, 0);
    assert.equal(calls.length, 1); assert.match(calls[0][0], /UPDATE emails SET is_read/);
  }
});
test('leaving Sync applies never-sent changes locally instead of leaving them pending', async () => {
  const { cancelForAccount } = require('../dist/src/services/mail-writebacks') as typeof import('../src/services/mail-writebacks');
  const queries: FixtureValue[] = [];
  const db = { execute: async (sql: string, args: FixtureValue) => { queries.push({ sql, args });
    return sql.startsWith('SELECT * FROM mail_writebacks') ? [[
      { id: 'w1', email_id: 'e1', action: 'read', target_value: '1', target_folder: null },
      { id: 'w2', email_id: 'e2', action: 'move', target_value: 'Archive', target_folder: 'archive' },
    ]] : [[]]; } };
  await cancelForAccount(db as FixtureValue, 'account', 'owner', { leavingSync: true });
  assert.match(queries[0].sql, /state='reconciling'/, 'sent changes still get checked against the server');
  assert(queries[1].sql.includes('dispatched=FALSE'));
  const applied = queries.filter(q => q.sql.startsWith('UPDATE emails'));
  assert.deepEqual(applied.map(q => [q.sql.match(/SET (\w+)/)![1], q.args[0], q.args[1]]), [['is_read', 1, 'e1'], ['folder', 'archive', 'e2']]);
  assert.equal(queries.filter(q => q.sql.includes("state='superseded'")).length, 2);
  queries.length = 0;
  await cancelForAccount(db as FixtureValue, 'account', 'owner');
  assert.equal(queries.length, 1, 'other pauses keep queued changes for later');
});
