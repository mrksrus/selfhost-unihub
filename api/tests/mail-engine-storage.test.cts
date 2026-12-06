'use strict';
import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { assertUid32, assertDecimal64 } = require('../dist/src/services/mail-engine/repository-identity') as typeof import('../src/services/mail-engine/repository-identity');
const runtime = require('../dist/src/services/mail-engine/runtime') as typeof import('../src/services/mail-engine/runtime');
const { createDurableMailScheduler } = require('../dist/src/services/mail-sync-scheduler') as typeof import('../src/services/mail-sync-scheduler');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('protocol IDs, decimal precision and boolean wire values are strict', () => {
  assert.equal(assertUid32('4294967295'), 4294967295);
  assert.equal(assertDecimal64('18446744073709551615'), '18446744073709551615');
  for (const value of [0, '0', -1, '4294967296', '1e3', 1.5, Number.MAX_SAFE_INTEGER + 2, '01']) {
    assert.throws(() => assertUid32(value));
  }
  assert.throws(() => assertDecimal64(18446744073709551615n + 1n));
});

test('dispatch fence refuses a stale source tuple before journaling an attempt', async () => {
  const calls: FixtureValue[] = [];
  const cx = { async execute(sql: string, args: FixtureValue) {
    calls.push(sql);
    if (sql.includes('SELECT a.generation')) return [[{ generation: 4, paused_reason: null }]];
    if (sql.includes('SELECT * FROM mail_writebacks')) return [[{ id: 'op', user_id: 'u', mail_account_id: 'a',
      email_id: 'email', action: 'move', state: 'queued', dispatched: 0, remote_folder: 'INBOX', remote_uid: 42, remote_uidvalidity: 9 }]];
    if (sql.includes('SELECT o.id FROM mail_remote_occurrences')) return [[]];
    throw new Error(sql);
  } };
  await assert.rejects(runtime.beginOperationAttempt({ operationId: 'op', userId: 'u', accountId: 'a',
    workerId: 'worker', generation: 4 }, cx as FixtureValue), { code: 'MAIL_EPOCH_STALE' });
  assert(!calls.some(sql => sql.includes('INSERT INTO mail_operation_attempts')));
});

test('durable scheduler uses repository claims and persists progress before success', async () => {
  const updates: FixtureValue[] = [], resolved: FixtureValue[] = [];
  let recoveryCount = 0;
  let queued = false, claimed = false;
  const fake = {
    async recoverExpiredJobs() { recoveryCount++; },
    async enqueueJob(input: FixtureValue) { queued = true; return { id: 'j', ...input }; },
    async claimDueJob() { if (!queued || claimed) return null; claimed = true; return { id: 'j', mail_account_id: 'a', worker_generation: 1 }; },
    async updateJob(input: FixtureValue) { updates.push(input); return { cancellationRequested: false }; },
    async completeJob(input: FixtureValue) { resolved.push(input.state); },
    async getJobStatus() { return { state: resolved.at(-1) }; },
  };
  const scheduler = createDurableMailScheduler(async (_job, signal, report) => {
    assert.equal(signal.aborted, false); await report({ phase: 'recent', processed: 2, total: null }); return { success: true };
  }, { repository: fake as FixtureValue, pollMs: 100000 });
  try {
    await scheduler.start(); await scheduler.enqueue({ userId: 'u', accountId: 'a' });
    await tick(); await tick();
    assert.deepEqual(resolved, ['idle']);
    assert.equal(recoveryCount, 1, 'recover at startup; later drains are time-gated');
    assert.equal(updates[0].phase, 'recent');
    assert.equal(await scheduler.state({ userId: 'u', accountId: 'a' }).then((s) => s.state), 'idle');
  } finally { scheduler.stop(); }
});
