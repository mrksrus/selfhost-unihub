import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');

// Exercise the real durable enqueue path, not an in-memory scheduler shim.
test('manual requests promote queued work and retain one successor behind a running scan', async t => {
  const repoPath = require.resolve('../dist/src/services/mail-engine/repository');
  const runtimePath = require.resolve('../dist/src/services/mail-engine/runtime');
  const oldRepo = require.cache[repoPath], oldRuntime = require.cache[runtimePath];
  require.cache[repoPath] = { id: repoPath, filename: repoPath, loaded: true, exports: {
    ownAccount: async () => ({ id: 'account' }), withTransaction: (fn: FixtureValue) => fn(),
  } } as NodeJS.Module;
  delete require.cache[runtimePath];
  t.after(() => {
    if (oldRepo) require.cache[repoPath] = oldRepo; else delete require.cache[repoPath];
    if (oldRuntime) require.cache[runtimePath] = oldRuntime; else delete require.cache[runtimePath];
  });
  const runtime = require(runtimePath) as typeof import('../src/services/mail-engine/runtime');
  const jobs: FixtureValue[] = [], writes: FixtureValue[] = [];
  const cx = { async execute(sql: string, params: FixtureValue[] = []) {
    writes.push({ sql, params });
    if (sql.startsWith('SELECT id FROM mail_remote_mailboxes')) return [[{ id: 'box' }]];
    if (sql.includes('FROM mail_engine_jobs WHERE user_id')) {
      const [user, account, kind, box, operation] = params;
      return [[...jobs].filter(j => j.user_id === user && j.mail_account_id === account &&
        j.kind === kind && j.mailbox_id === box && j.operation_id === operation &&
        ['queued', 'running', 'paused'].includes(j.state))
        .sort((a, b) => (({ queued: 0, paused: 1, running: 2 }) as FixtureValue)[a.state] -
          (({ queued: 0, paused: 1, running: 2 }) as FixtureValue)[b.state]).slice(0, 1)];
    }
    if (sql.startsWith('UPDATE mail_engine_jobs SET manual_refresh')) {
      const row = jobs.find(j => j.id === params[0]);
      assert(['queued', 'paused'].includes(row.state));
      row.manual_refresh = 1;
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('INSERT INTO mail_engine_jobs')) {
      jobs.push({ id: params[0], user_id: params[1], mail_account_id: params[2], mailbox_id: params[3],
        operation_id: params[4], kind: params[5], priority: params[6], manual_refresh: Number(params[8]), state: 'queued' });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('SELECT * FROM mail_engine_jobs WHERE id')) return [[jobs.find(j => j.id === params[0])]];
    if (sql.startsWith('SELECT id FROM mail_engine_jobs')) return [[]]; // no finished job to run again
    assert.fail(`Unexpected query: ${sql}`);
  } };
  const input = { userId: 'owner', accountId: 'account', kind: 'sync', priority: 5 };
  const queued = await runtime.enqueueJob(input, cx as FixtureValue);
  const promoted = await runtime.enqueueJob({ ...input, manualRefresh: true }, cx as FixtureValue);
  assert.equal(queued.id, promoted.id);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].manual_refresh, 1);
  jobs[0].state = 'running';
  const successor = await runtime.enqueueJob({ ...input, manualRefresh: true }, cx as FixtureValue);
  assert.notEqual(successor.id, queued.id, 'in-flight scan cannot consume a newer request');
  assert.equal(successor.manual_refresh, 1);
  assert.equal((await runtime.enqueueJob({ ...input, manualRefresh: true }, cx as FixtureValue)).id, successor.id);
  assert.equal(jobs.length, 2, 'repeat clicks are bounded to one queued successor');
  jobs[1].state = 'paused';
  assert.equal((await runtime.enqueueJob(input, cx as FixtureValue)).id, successor.id, 'background cannot drop paused manual intent');
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].manual_refresh, 1, 'running job is never altered');

  const stream = { ...input, mailboxId: 'box', kind: 'flags' };
  const active = await runtime.enqueueJob(stream, cx as FixtureValue);
  active.state = 'running';
  const later = await runtime.enqueueJob({ ...stream, manualRefresh: true }, cx as FixtureValue);
  await runtime.enqueueJob({ ...stream, manualRefresh: true }, cx as FixtureValue);
  assert.equal(later.manual_refresh, 1);
  assert.equal(jobs.filter(j => j.kind === 'flags').length, 2);
  assert(!writes.some(w => w.sql.includes('DELETE FROM mail_engine_jobs')));
  await assert.rejects(runtime.enqueueJob({ ...input, kind: 'body', manualRefresh: true }, cx as FixtureValue), /Manual refresh/);
});
