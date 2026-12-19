import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { log } from '../../log';
import type { SqlExecutor } from '../../types';
import type { ClaimedJob, EngineExecutor, EngineJob, JobOwner, WorkerFence, EnqueueJob } from '../../types/mail-engine';

import { randomUUID } from 'node:crypto';
import { db } from '../../state';
import { withTransaction, ownAccount } from './repository';
import { bool } from './repository-identity';
import { READ_ONLY_KINDS, MUTATION_KINDS, MANUAL_REFRESH_KINDS, sqlList } from './job-kinds';
import { WAITING, SETTLED, sqlStates } from './operation-states';

const requireId = (value: unknown, name: string) => { if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} required`); return value; };
const fenced = () => Object.assign(new Error('Mail worker lease or generation was lost'), { code: 'MAIL_WORKER_FENCED' });
const tx = <T>(executor: EngineExecutor, callback: (connection: SqlExecutor) => T | PromiseLike<T>): T | PromiseLike<T> => typeof executor.getConnection === 'function' ? withTransaction(callback, executor as Pick<Pool, 'getConnection'>) : callback(executor);
const int = (n: number, low: number, high: number, name: string) => { if (!Number.isSafeInteger(n) || n < low || n > high) throw new RangeError(`Invalid ${name}`); return n; };
async function enqueueJob({ userId, accountId, mailboxId = null, operationId = null, kind = 'sync', priority = 50, dueAt = null, foreground = false, manualRefresh = false }: EnqueueJob, executor: EngineExecutor = db) {
  if (!/^[a-z_]{1,32}$/.test(kind)) throw new TypeError('Invalid job kind');
  if (typeof manualRefresh !== 'boolean' || (manualRefresh && !MANUAL_REFRESH_KINDS.includes(kind)))
    throw new TypeError('Manual refresh requires a sync, flags or presence job');
  int(priority, -1000, 1000, 'priority');
  if (dueAt != null && (!(dueAt instanceof Date) || !Number.isFinite(dueAt.getTime()))) throw new TypeError('dueAt must be Date');
  return tx(executor, async cx => {
    if (foreground && MUTATION_KINDS.includes(kind)) await resumeAccount({ userId, accountId,
      resumeStreams: false, reasons: ['Mail module disabled', 'Mail background paused'] }, cx);
    await ownAccount(cx, userId, accountId, true);
    if (mailboxId) {
      const [boxes] = await cx.execute<RowDataPacket[]>('SELECT id FROM mail_remote_mailboxes WHERE id = ? AND user_id = ? AND mail_account_id = ?', [mailboxId, userId, accountId]);
      if (!boxes.length) throw new Error('Mailbox not owned by account');
    }
    if (operationId) {
      const [ops] = await cx.execute<RowDataPacket[]>('SELECT id FROM mail_writebacks WHERE id = ? AND user_id = ? AND mail_account_id = ?', [operationId, userId, accountId]);
      if (!ops.length) throw new Error('Operation not owned by account');
    }
    // A manual request after a scan began must survive its captured UIDNEXT
    // and cursor decision. Keep at most one queued successor, never mutate a
    // running lease. Paused/queued jobs may be promoted in place. An accepted
    // intent has one active job, an operation or the outcome check recovery
    // made of it, whichever kind the caller last saw.
    const kinds = operationId && MUTATION_KINDS.includes(kind) ? MUTATION_KINDS : [kind];
    const [existing] = await cx.execute<(RowDataPacket & EngineJob)[]>(`SELECT * FROM mail_engine_jobs WHERE user_id = ? AND mail_account_id = ?
      AND kind IN (${kinds.map(() => '?').join(',')}) AND mailbox_id <=> ? AND operation_id <=> ? AND state IN ('queued','running','paused')
      ORDER BY CASE state WHEN 'queued' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, created_at
      LIMIT 1 FOR UPDATE`, [userId, accountId, ...kinds, mailboxId, operationId]);
    if (existing.length && !(existing[0].state === 'running' &&
      (kind === 'recent' || (manualRefresh && MANUAL_REFRESH_KINDS.includes(kind))))) {
      if (manualRefresh && !Number(existing[0].manual_refresh)) {
        await cx.execute('UPDATE mail_engine_jobs SET manual_refresh = TRUE WHERE id = ? AND state IN (\'queued\',\'paused\')', [existing[0].id]);
        existing[0].manual_refresh = 1;
      }
      return existing[0];
    }
    // A finished background job runs again as a new run of its newest idle
    // row: every per-run column is reset and the claim fences a new generation.
    // An operation's jobs are never reused: their count is its retry back-off.
    let id = randomUUID();
    const [idle] = operationId ? [[] as RowDataPacket[]] : await cx.execute<RowDataPacket[]>(`SELECT id FROM mail_engine_jobs
      WHERE user_id = ? AND mail_account_id = ? AND state = 'idle' AND kind = ? AND mailbox_id <=> ? AND operation_id IS NULL
      ORDER BY created_at DESC LIMIT 1`, [userId, accountId, kind, mailboxId]);
    const [reused] = idle.length ? await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = 'queued', priority = ?,
        due_at = COALESCE(?,UTC_TIMESTAMP()), manual_refresh = ?, phase = NULL, lease_owner = NULL, lease_until = NULL,
        worker_generation = NULL, cancellation_requested = FALSE, processed = 0, total = NULL, coverage_json = NULL, error = NULL,
        started_at = NULL, completed_at = NULL, heartbeat_at = NULL, created_at = UTC_TIMESTAMP()
      WHERE id = ? AND state = 'idle'`, [priority, dueAt, manualRefresh, idle[0].id]) : [null];
    if (reused?.affectedRows === 1) id = idle[0].id;
    else await cx.execute(`INSERT INTO mail_engine_jobs (id,user_id,mail_account_id,mailbox_id,operation_id,kind,priority,due_at,manual_refresh)
      VALUES (?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP()),?)`, [id, userId, accountId, mailboxId, operationId, kind, priority, dueAt, manualRefresh]);
    const [rows] = await cx.execute<(RowDataPacket & EngineJob)[]>('SELECT * FROM mail_engine_jobs WHERE id = ?', [id]);
    return rows[0];
  });
}
async function claimDueJob({ workerId, leaseSeconds = 30, kinds = null, accountId = null }: { workerId: string; leaseSeconds?: number; kinds?: readonly string[] | null; accountId?: string | null }, executor: EngineExecutor = db) {
  requireId(workerId, 'workerId'); if (workerId.length > 128) throw new RangeError('workerId too long');
  int(leaseSeconds, 5, 3600, 'leaseSeconds');
  if (accountId !== null) requireId(accountId, 'accountId');
  if (kinds && (!Array.isArray(kinds) || !kinds.length || kinds.some(kind => !/^[a-z_]{1,32}$/.test(kind)))) throw new TypeError('Invalid kinds');
  return tx(executor, async cx => {
    const params = [...(kinds || []), ...(accountId === null ? [] : [accountId])];
    const [jobs] = await cx.execute<(RowDataPacket & EngineJob)[]>(`SELECT j.* FROM mail_engine_jobs j JOIN mail_accounts a ON a.id = j.mail_account_id
      LEFT JOIN mail_engine_accounts held ON held.mail_account_id = a.id
      WHERE j.state = 'queued' AND j.due_at <= UTC_TIMESTAMP() AND j.cancellation_requested = FALSE
      AND a.is_active = TRUE AND a.disconnected_at IS NULL AND held.paused_reason IS NULL
      -- Only candidates from accounts that can be claimed now: a busy account's
      -- backlog must not fill the candidate window and starve every other account.
      AND (held.mail_account_id IS NULL OR (held.lease_owner IS NULL
        AND (held.lease_until IS NULL OR held.lease_until <= UTC_TIMESTAMP())))
      ${kinds ? `AND j.kind IN (${kinds.map(() => '?').join(',')})` : ''}
      ${accountId === null ? '' : 'AND j.mail_account_id = ?'}
      ORDER BY GREATEST(-1000, j.priority - (TIMESTAMPDIFF(SECOND, j.created_at, UTC_TIMESTAMP()) DIV 30)) ASC,
        j.due_at ASC, j.created_at ASC LIMIT 32 FOR UPDATE SKIP LOCKED`, params);
    for (const job of jobs) {
      await cx.execute(`INSERT INTO mail_engine_accounts (mail_account_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE mail_account_id = mail_account_id`, [job.mail_account_id, job.user_id]);
      const [accounts] = await cx.execute<RowDataPacket[]>('SELECT * FROM mail_engine_accounts WHERE mail_account_id = ? AND user_id = ? FOR UPDATE', [job.mail_account_id, job.user_id]);
      const account = accounts[0];
      if (!account || account.paused_reason || (account.lease_until && new Date(account.lease_until).getTime() > Date.now())) continue;
      // An expired lease that recovery has not cleared yet may still have a
      // running job whose provider outcome is unknown; wait for recovery.
      if (account.lease_owner != null) continue;
      const generation = Number(account.generation) + 1;
      if (!Number.isSafeInteger(generation)) throw new RangeError('Generation exhausted');
      await cx.execute(`UPDATE mail_engine_accounts SET generation = ?, lease_owner = ?,
        lease_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND) WHERE mail_account_id = ? AND user_id = ?`,
      [generation, workerId, leaseSeconds, job.mail_account_id, job.user_id]);
      await cx.execute(`UPDATE mail_engine_jobs SET state = 'running', phase = 'connecting', lease_owner = ?,
        lease_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND), worker_generation = ?,
        started_at = COALESCE(started_at,UTC_TIMESTAMP()), heartbeat_at = UTC_TIMESTAMP()
        WHERE id = ?`, [workerId, leaseSeconds, generation, job.id]);
      const [claimed] = await cx.execute<(RowDataPacket & ClaimedJob)[]>('SELECT * FROM mail_engine_jobs WHERE id = ?', [job.id]);
      return claimed[0];
    }
    return null;
  });
}
async function assertFence({ accountId, jobId = null, workerId, generation }: WorkerFence, executor: SqlExecutor = db) {
  requireId(accountId, 'accountId'); requireId(workerId, 'workerId'); int(generation, 1, Number.MAX_SAFE_INTEGER, 'generation');
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT a.generation, a.lease_until, a.lease_owner, a.paused_reason,
    ${jobId ? 'j.id AS job_id, j.state AS job_state, j.cancellation_requested' : 'NULL AS job_id, NULL AS job_state, FALSE AS cancellation_requested'}
    FROM mail_engine_accounts a ${jobId ? 'JOIN mail_engine_jobs j ON j.mail_account_id = a.mail_account_id AND j.id = ?' : ''}
    WHERE a.mail_account_id = ? AND a.generation = ? AND a.lease_owner = ?
      AND a.lease_until > UTC_TIMESTAMP()${jobId ? " AND j.worker_generation = ? AND j.lease_owner = ? AND j.state = 'running' AND j.lease_until > UTC_TIMESTAMP()" : ''}`,
  jobId ? [jobId, accountId, generation, workerId, generation, workerId] : [accountId, generation, workerId]);
  if (!rows.length || rows[0].paused_reason) throw fenced();
  return { cancellationRequested: bool(rows[0].cancellation_requested), generation };
}
async function updateJob({ jobId, accountId, workerId, generation, phase = null, processed = null, total = undefined, coverage = undefined, leaseSeconds = 30 }: WorkerFence & { jobId: string; phase?: string | null; processed?: number | null; total?: number | null; coverage?: unknown; leaseSeconds?: number }, executor: EngineExecutor = db) {
  int(leaseSeconds, 5, 3600, 'leaseSeconds');
  if (processed != null) int(processed, 0, Number.MAX_SAFE_INTEGER, 'processed');
  if (total !== undefined && total != null) int(total, 0, Number.MAX_SAFE_INTEGER, 'total');
  return tx(executor, async cx => {
    const fence = await assertFence({ accountId, jobId, workerId, generation }, cx);
    const [accountLease] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_accounts SET lease_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND)
      WHERE mail_account_id = ? AND lease_owner = ? AND generation = ? AND lease_until > UTC_TIMESTAMP()`, [leaseSeconds, accountId, workerId, generation]);
    if (accountLease.affectedRows !== 1) throw fenced();
    const [updated] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET phase = COALESCE(?,phase), processed = COALESCE(?,processed),
      total = ${total === undefined ? 'total' : '?'}, coverage_json = ${coverage === undefined ? 'coverage_json' : '?'},
      heartbeat_at = UTC_TIMESTAMP(), lease_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND)
      WHERE id = ? AND mail_account_id = ? AND lease_owner = ? AND worker_generation = ? AND state = 'running' AND lease_until > UTC_TIMESTAMP()`,
    [phase, processed, ...(total === undefined ? [] : [total]), ...(coverage === undefined ? [] : [coverage === null ? null : JSON.stringify(coverage)]),
      leaseSeconds, jobId, accountId, workerId, generation]);
    if (updated.affectedRows !== 1) throw fenced();
    return fence;
  });
}
// Only for a claim whose executor has not been invoked. Never use this to
// retry a dispatched provider operation or an unknown transport outcome.
async function releaseUnstartedJob({ jobId, accountId, workerId, generation }: WorkerFence & { jobId: string }, executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    await assertFence({ accountId, jobId, workerId, generation }, cx);
    const [updated] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs
      SET state = IF(cancellation_requested, 'cancelled', 'queued'), phase = NULL,
        lease_owner = NULL, lease_until = NULL, worker_generation = NULL,
        completed_at = IF(cancellation_requested, UTC_TIMESTAMP(), NULL)
      WHERE id = ? AND mail_account_id = ? AND lease_owner = ? AND worker_generation = ?
        AND state = 'running' AND lease_until > UTC_TIMESTAMP()`,
    [jobId, accountId, workerId, generation]);
    if (updated.affectedRows !== 1) throw fenced();
    await cx.execute(`UPDATE mail_engine_accounts SET lease_owner = NULL, lease_until = NULL
      WHERE mail_account_id = ? AND lease_owner = ? AND generation = ?`, [accountId, workerId, generation]);
  });
}
async function completeJob({ jobId, accountId, workerId, generation, state = 'idle', error = null }: WorkerFence & { jobId: string; state?: string; error?: string | null }, executor: EngineExecutor = db) {
  if (!['idle', 'error', 'cancelled', 'paused'].includes(state)) throw new TypeError('Invalid final state');
  return tx(executor, async cx => {
    await assertFence({ accountId, jobId, workerId, generation }, cx);
    const [updated] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = ?, phase = NULL, error = ?,
      completed_at = UTC_TIMESTAMP(), heartbeat_at = UTC_TIMESTAMP(), lease_until = NULL, lease_owner = NULL
      WHERE id = ? AND mail_account_id = ? AND lease_owner = ? AND worker_generation = ? AND state = 'running' AND lease_until > UTC_TIMESTAMP()`,
    [state, error?.slice(0, 255) ?? null, jobId, accountId, workerId, generation]);
    if (updated.affectedRows !== 1) throw fenced();
    await cx.execute(`UPDATE mail_engine_accounts SET lease_owner = NULL, lease_until = NULL
      WHERE mail_account_id = ? AND lease_owner = ? AND generation = ?`, [accountId, workerId, generation]);
    log.debug('MAIL ENGINE', 'Job finished', { job: jobId, account: accountId, state, failed: !!error });
  });
}
async function requestCancellation({ userId, accountId, jobId }: JobOwner & { jobId: string }, executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    await ownAccount(cx, userId, accountId, true);
    const [changed] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET cancellation_requested = TRUE,
      completed_at = IF(state = 'queued', UTC_TIMESTAMP(), completed_at),
      state = IF(state = 'queued', 'cancelled', state)
      WHERE id = ? AND user_id = ? AND mail_account_id = ? AND state IN ('queued','running')`, [jobId, userId, accountId]);
    return changed.affectedRows === 1;
  });
}
// A pause replaces the earlier reason; absorbed reasons stay enforced by
// is_active/disconnected_at and live module checks.
// What a pause replaced, for takeBackPause: the earlier pause (`prior`, null
// without one) and the jobs it stopped, with the state each had.
interface PausedState { prior: string | null; jobs: { id: string; state: 'queued' | 'running' }[] }

async function pauseAccount({ userId, accountId, reason }: JobOwner & { reason: string }, executor: EngineExecutor = db): Promise<PausedState> {
  if (typeof reason !== 'string' || !reason || reason.length > 255) throw new TypeError('Invalid pause reason');
  return tx(executor, async cx => {
    await ownAccount(cx, userId, accountId, true);
    const [[before]] = await cx.execute<RowDataPacket[]>('SELECT paused_reason FROM mail_engine_accounts WHERE mail_account_id = ? AND user_id = ? FOR UPDATE', [accountId, userId]);
    const [jobs] = await cx.execute<(RowDataPacket & { id: string; state: 'queued' | 'running' })[]>(
      "SELECT id, state FROM mail_engine_jobs WHERE mail_account_id = ? AND state IN ('queued','running') ORDER BY id FOR UPDATE", [accountId]);
    await cx.execute(`INSERT INTO mail_engine_accounts (mail_account_id,user_id,paused_reason) VALUES (?,?,?)
      ON DUPLICATE KEY UPDATE paused_reason = VALUES(paused_reason),
        generation = generation + 1, lease_owner = NULL, lease_until = NULL`, [accountId, userId, reason]);
    await cx.execute("UPDATE mail_engine_jobs SET state='paused', lease_owner=NULL, lease_until=NULL WHERE mail_account_id=? AND state IN ('queued','running')", [accountId]);
    return { prior: (before?.paused_reason as string | null | undefined) ?? null, jobs: jobs.map(job => ({ id: job.id, state: job.state })) };
  });
}
// A change that paused an account with a reason of its own (one no other
// change writes) and was then refused puts back what it replaced, and only
// while its own pause is still there: a restore, a module switch or a
// disconnect that paused the account since keeps its pause and its jobs.
// The earlier pause comes back, unless it was Mail switched off and Mail is
// on again by now. The jobs it stopped come back as they were, not as after
// a reconnect: a queued one is queued again, an accepted operation's
// included (foreground admission is the caller's, mail-sync-control.ts); one
// it stopped while running resumes as a reconcile of its operation when that
// was dispatched, which checks a command that may have gone out instead of
// sending it again, else as the same operation or read. Jobs paused by anything else stay as they are.
// `committed`: the change went through (new settings or login), so its jobs
// end as after a reconnect (resumeAccount): reads go on, an earlier provider
// job is retired for review. Whether it put the earlier state back.
async function takeBackPause({ userId, accountId, reason, prior, jobs = [] }: JobOwner & { reason: string } & Partial<PausedState>,
  executor: EngineExecutor = db, { committed = false }: { committed?: boolean } = {}) {
  return tx(executor, async cx => {
    const [[paused]] = await cx.execute<RowDataPacket[]>('SELECT paused_reason FROM mail_engine_accounts WHERE mail_account_id = ? AND user_id = ? FOR UPDATE', [accountId, userId]);
    if (!paused || paused.paused_reason !== reason) return false;
    let next = prior ?? null;
    if (next === 'Mail module disabled' && await (require('../module-settings') as typeof import('../module-settings')).isModuleEnabled(userId, 'mail', cx)) next = null;
    await cx.execute('UPDATE mail_engine_accounts SET paused_reason = ? WHERE mail_account_id = ? AND user_id = ? AND paused_reason = ?', [next, accountId, userId, reason]);
    if (committed) {
      if (next !== null) return true;
      for (const job of jobs) {
        await cx.execute(`UPDATE mail_engine_jobs SET
          state = IF(operation_id IS NULL AND kind IN (${sqlList(READ_ONLY_KINDS)}), 'queued', 'cancelled'),
          cancellation_requested = NOT (operation_id IS NULL AND kind IN (${sqlList(READ_ONLY_KINDS)})),
          completed_at = IF(operation_id IS NULL AND kind IN (${sqlList(READ_ONLY_KINDS)}), NULL, UTC_TIMESTAMP()),
          error = IF(operation_id IS NULL AND kind IN (${sqlList(READ_ONLY_KINDS)}), NULL, 'Reconnect retained prior provider intent for review; this historical job was not replayed'),
          phase = 'revalidation', lease_owner = NULL, lease_until = NULL, worker_generation = NULL, due_at = UTC_TIMESTAMP()
          WHERE id = ? AND mail_account_id = ? AND state = 'paused'`, [job.id, accountId]);
      }
      return true;
    }
    for (const job of jobs) {
      if (job.state === 'queued') {
        await cx.execute("UPDATE mail_engine_jobs SET state = 'queued', due_at = UTC_TIMESTAMP() WHERE id = ? AND mail_account_id = ? AND state = 'paused'", [job.id, accountId]);
      } else {
        // The pause moved the account's generation on, so the stopped
        // executor can no longer begin a dispatch (beginOperationAttempt):
        // the operation's dispatch flag is final. Dispatched, its outcome is
        // checked (as after a lost lease, recoverExpiredJobs); not, it runs
        // as the operation it was.
        await cx.execute(`UPDATE mail_writebacks w JOIN mail_engine_jobs j ON j.operation_id = w.id AND j.mail_account_id = w.mail_account_id
          SET w.state = 'reconciling', w.status = 'pending'
          WHERE j.id = ? AND j.mail_account_id = ? AND j.state = 'paused' AND w.dispatched = TRUE AND w.state IN (${sqlStates('executing', 'verifying')})`, [job.id, accountId]);
        await cx.execute(`UPDATE mail_engine_jobs j LEFT JOIN mail_writebacks w ON w.id = j.operation_id AND w.mail_account_id = j.mail_account_id
          SET j.state = 'queued', j.kind = IF(COALESCE(w.dispatched, FALSE), 'reconcile', j.kind),
          j.phase = IF(COALESCE(w.dispatched, FALSE), 'recovery', 'revalidation'), j.lease_owner = NULL, j.lease_until = NULL, j.worker_generation = NULL,
          j.due_at = UTC_TIMESTAMP(), j.completed_at = NULL WHERE j.id = ? AND j.mail_account_id = ? AND j.state = 'paused'`, [job.id, accountId]);
      }
    }
    return true;
  });
}
// Explicit authenticated reconnect (every reason), or permitted
// user interaction (only named module pauses). Never resume archived provider
// writes as jobs.
async function resumeAccount({ userId, accountId, resumeStreams = true, reasons = null }: JobOwner & { resumeStreams?: boolean; reasons?: readonly string[] | null }, executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    await ownAccount(cx, userId, accountId, true);
    let streamsOnly = false;
    if (reasons !== null) {
      if (!Array.isArray(reasons) || !reasons.length || reasons.some(reason => typeof reason !== 'string')) throw new TypeError('Invalid resume reasons');
      const [[paused]] = await cx.execute<RowDataPacket[]>('SELECT paused_reason FROM mail_engine_accounts WHERE mail_account_id = ? AND user_id = ? FOR UPDATE', [accountId, userId]);
      streamsOnly = Boolean(paused && paused.paused_reason === null && resumeStreams);
      if (!paused || (!streamsOnly && !reasons.includes(paused.paused_reason))) return { resumed: 0, retired: 0 };
    }
    const [[account]] = await cx.execute<RowDataPacket[]>('SELECT is_active, disconnected_at FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, userId]);
    if (!account || !bool(account.is_active) || account.disconnected_at) throw Object.assign(new Error('Reconnect and verify this account before resuming mail work'), { status: 409 });
    if (streamsOnly) {
      // A foreground flag may have resumed only the writer. A later explicit
      // Sync resumes retained read jobs without fencing that active writer.
      const [resumed] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = 'queued', cancellation_requested = FALSE,
        lease_owner = NULL, lease_until = NULL, worker_generation = NULL, due_at = UTC_TIMESTAMP(),
        phase = 'revalidation', completed_at = NULL, error = NULL
        WHERE mail_account_id = ? AND user_id = ? AND state = 'paused' AND operation_id IS NULL
          AND kind IN (${sqlList(READ_ONLY_KINDS)})`, [accountId, userId]);
      return { resumed: resumed.affectedRows, retired: 0 };
    }
    await cx.execute(`UPDATE mail_engine_accounts SET paused_reason = NULL,
      generation = generation + 1, lease_owner = NULL, lease_until = NULL WHERE mail_account_id = ? AND user_id = ?`,
    [accountId, userId]);
    const readOnly = `operation_id IS NULL AND kind IN (${sqlList(READ_ONLY_KINDS)})`;
    const [retired] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = 'cancelled', cancellation_requested = TRUE,
      lease_owner = NULL, lease_until = NULL, completed_at = UTC_TIMESTAMP(),
      error = 'Reconnect retained prior provider intent for review; this historical job was not replayed'
      WHERE mail_account_id = ? AND user_id = ? AND state = 'paused' AND NOT (${readOnly})`, [accountId, userId]);
    // Without streams, background read work stays paused until an explicit
    // Sync; a Sync the user already requested (manual_refresh) resumes now.
    const [resumed] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = 'queued', cancellation_requested = FALSE,
      lease_owner = NULL, lease_until = NULL, worker_generation = NULL, due_at = UTC_TIMESTAMP(),
      phase = 'revalidation', completed_at = NULL, error = NULL
      WHERE mail_account_id = ? AND user_id = ? AND state = 'paused' AND (${readOnly})${resumeStreams ? '' : ' AND manual_refresh = TRUE'}`,
    [accountId, userId]);
    return { resumed: resumed.affectedRows, retired: retired.affectedRows };
  });
}
async function recoverExpiredJobs(executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    // Fencing invalidates old local commits, not provider effects. Old workers must
    // close transport before a successor performs any provider mutation.
    const [jobs] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET state = IF(cancellation_requested, 'cancelled', 'queued'),
      kind = IF(operation_id IS NULL,kind,'reconcile'), phase = 'recovery', lease_owner = NULL,
      lease_until = NULL, worker_generation = NULL,
      due_at = UTC_TIMESTAMP(), completed_at = IF(cancellation_requested,UTC_TIMESTAMP(),NULL)
      WHERE state = 'running' AND (lease_until IS NULL OR lease_until <= UTC_TIMESTAMP())`);
    await cx.execute(`UPDATE mail_engine_accounts SET generation = generation + 1, lease_owner = NULL, lease_until = NULL
      WHERE lease_owner IS NOT NULL AND (lease_until IS NULL OR lease_until <= UTC_TIMESTAMP())`);
    const [ops] = await cx.execute<ResultSetHeader>(`UPDATE mail_writebacks w
      LEFT JOIN mail_engine_accounts a ON a.mail_account_id = w.mail_account_id
      SET w.state = 'reconciling', w.status = 'pending'
      WHERE (w.state IN (${sqlStates('executing', 'verifying')}) AND
        (a.mail_account_id IS NULL OR a.lease_owner IS NULL OR a.lease_until <= UTC_TIMESTAMP()))
        OR (w.dispatched = TRUE AND w.state IN (${sqlList(WAITING)}))`);
    await cx.execute(`UPDATE mail_engine_jobs j JOIN mail_writebacks w ON w.id = j.operation_id
      SET j.kind = 'reconcile' WHERE j.state = 'queued' AND w.state = 'reconciling' AND j.kind <> 'reconcile'`);
    return { jobs: jobs.affectedRows, operations: ops.affectedRows };
  });
}
// Shutdown: this worker's leases end now instead of 30 s later, so the next
// process recovers its unfinished jobs at once (recoverExpiredJobs: running
// jobs requeue, dispatched provider changes reconcile). A heartbeat of a job
// still running here then fails its fence and the job stops.
async function expireWorkerLeases(workerId: string, executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    const [jobs] = await cx.execute<ResultSetHeader>(`UPDATE mail_engine_jobs SET lease_until = UTC_TIMESTAMP()
      WHERE lease_owner = ? AND state = 'running' AND lease_until > UTC_TIMESTAMP()`, [workerId]);
    await cx.execute(`UPDATE mail_engine_accounts SET lease_until = UTC_TIMESTAMP()
      WHERE lease_owner = ? AND lease_until > UTC_TIMESTAMP()`, [workerId]);
    return jobs.affectedRows;
  });
}

// Finished jobs are a to-do list, not a log. Keep the newest finished job of
// each account/kind/mailbox (status), its newest idle one (discovery cadence)
// and every job of an unsettled operation (runDueWritebacks backs off on its
// job count); the rest goes whatever its age.
const FINISHED_JOB_STATES = ['idle', 'cancelled', 'error'];
async function pruneFinishedJobs({ batchSize = 1000, maxBatches = 1000 } = {}, executor: SqlExecutor = db) {
  int(batchSize, 1, 1000, 'batchSize'); int(maxBatches, 1, 1000, 'maxBatches');
  const finished = FINISHED_JOB_STATES.map(() => '?').join(','), settled = SETTLED.map(() => '?').join(',');
  // One ranking pass: a probe per row for a newer job read half an account's
  // history each and took seconds per batch on a large table.
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT j.id FROM (SELECT id, user_id, state, operation_id,
      ROW_NUMBER() OVER (PARTITION BY user_id, mail_account_id, kind, mailbox_id ORDER BY created_at DESC, id DESC) AS newest,
      ROW_NUMBER() OVER (PARTITION BY user_id, mail_account_id, kind, mailbox_id, state = 'idle' ORDER BY created_at DESC, id DESC) AS newest_alike
    FROM mail_engine_jobs WHERE state IN (${finished})) j
    WHERE j.newest > 1 AND (j.state <> 'idle' OR j.newest_alike > 1)
      AND (j.operation_id IS NULL OR NOT EXISTS (SELECT 1 FROM mail_writebacks w WHERE w.id = j.operation_id
        AND w.user_id = j.user_id AND (w.state IS NULL OR w.state NOT IN (${settled}))))
    LIMIT ?`, [...FINISHED_JOB_STATES, ...SETTLED, String(batchSize * maxBatches)]);
  let deleted = 0, batches = 0;
  for (let start = 0; start < rows.length; start += batchSize) {
    const ids = rows.slice(start, start + batchSize).map(row => row.id);
    batches++;
    // Short autocommit statement by primary key; only a row still finished goes.
    const [result] = await executor.execute<ResultSetHeader>(`DELETE FROM mail_engine_jobs WHERE id IN (${ids.map(() => '?').join(',')})
      AND state IN (${finished})`, [...ids, ...FINISHED_JOB_STATES]);
    deleted += Number(result.affectedRows) || 0;
  }
  return { deleted, batches };
}
const ACTIVE_JOB_STATES = ['running', 'queued', 'paused'];
const JOB_STATES = [...ACTIVE_JOB_STATES, ...FINISHED_JOB_STATES];
// The newest job of each state is one index lookup; sorting all of an account's
// jobs read a week of history on every status request and took seconds.
async function getJobStatus({ userId, accountId }: JobOwner, executor: SqlExecutor = db) {
  const newestOfEach = JOB_STATES.map(() => `(SELECT * FROM mail_engine_jobs WHERE user_id = ? AND mail_account_id = ? AND state = ?
    ORDER BY created_at DESC LIMIT 1)`).join(' UNION ALL ');
  const [rows] = await executor.execute<(RowDataPacket & EngineJob)[]>(`SELECT * FROM (${newestOfEach}) j
    ORDER BY (state IN (${ACTIVE_JOB_STATES.map(() => '?').join(',')})) DESC, created_at DESC LIMIT 1`,
  [...JOB_STATES.flatMap(state => [userId, accountId, state]), ...ACTIVE_JOB_STATES]);
  return rows[0] || null;
}
async function beginOperationAttempt({ operationId, userId, accountId, workerId, generation }: JobOwner & WorkerFence & { operationId: string }, executor: EngineExecutor = db) {
  return tx(executor, async cx => {
    await assertFence({ accountId, workerId, generation }, cx);
    const [rows] = await cx.execute<RowDataPacket[]>('SELECT * FROM mail_writebacks WHERE id = ? AND user_id = ? AND mail_account_id = ? FOR UPDATE', [operationId, userId, accountId]);
    const op = rows[0];
    if (!op || !WAITING.includes(op.state) || bool(op.dispatched)) throw Object.assign(new Error('Operation is not safe to dispatch'), { code: 'MAIL_OPERATION_UNCERTAIN' });
    // The accepted source address must still resolve to the same item and the
    // currently selected mailbox epoch before a dispatch fence is committed.
    const [sources] = await cx.execute<RowDataPacket[]>(`SELECT o.id FROM mail_remote_occurrences o
      JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id
      WHERE o.user_id = ? AND o.mail_account_id = ? AND o.email_id = ?
        AND m.remote_name = ? AND m.uidvalidity = o.uidvalidity AND m.state = 'active'
        AND o.uid = ? AND o.uidvalidity = ? AND o.presence = 'present'
        AND (? IS NULL OR o.id = ?) FOR UPDATE`,
    [userId, accountId, op.email_id, op.remote_folder, op.remote_uid, op.remote_uidvalidity,
      op.source_occurrence_id, op.source_occurrence_id]);
    if (sources.length !== 1) throw Object.assign(new Error('Operation source identity needs reconciliation'), { code: 'MAIL_EPOCH_STALE' });
    if (!op.source_occurrence_id) await cx.execute('UPDATE mail_writebacks SET source_occurrence_id = ? WHERE id = ?', [sources[0].id, operationId]);
    const id = randomUUID();
    await cx.execute(`INSERT INTO mail_operation_attempts (id,operation_id,user_id,mail_account_id,worker_generation,dispatch_fence,dispatched_at)
      VALUES (?,?,?,?,?,?,UTC_TIMESTAMP())`, [id, operationId, userId, accountId, generation, id]);
    await cx.execute("UPDATE mail_writebacks SET state = 'executing', status = 'pending', dispatched = TRUE, attempts = attempts + 1 WHERE id = ?", [operationId]);
    const [attempts] = await cx.execute<RowDataPacket[]>('SELECT * FROM mail_operation_attempts WHERE id = ?', [id]);
    return attempts[0];
  });
}
export {
  enqueueJob,
  claimDueJob,
  assertFence,
  updateJob,
  releaseUnstartedJob,
  completeJob,
  requestCancellation,
  pauseAccount,
  takeBackPause,
  resumeAccount,
  recoverExpiredJobs,
  expireWorkerLeases,
  pruneFinishedJobs,
  getJobStatus,
  beginOperationAttempt,
};
