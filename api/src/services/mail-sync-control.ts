import type { RowDataPacket } from 'mysql2/promise';
import crypto from 'node:crypto';
import type { SqlExecutor, StoredFlag } from '../types';

import { READ_ONLY_MAIL_JOB_KINDS } from './mail-sync-scheduler';
import { evictImapConnections } from './mail-engine/connection-pool';
import { db } from '../state';
import { log } from '../log';
import { isModuleEnabled, isModuleBackgroundEnabled } from './module-settings';
import { canRunModule } from './access-policy';
import { toBooleanFlag } from './mail-host-policy';
import { durableScheduler, dropEndedForegroundJobs, foregroundJobs, foregroundJobsOf, giveForegroundTurns, normalizeMailAccountId } from './mail-durable-jobs';
import { mailDeleteStopRequests } from './mail-server-delete';
import { publishMailJob } from './realtime';
import { currentLanguage } from '../i18n/language';
import { trMaybe } from '../i18n';

// The pauses a person's own choice (Mail off, background off) sets and lifts.
const USER_PAUSES = ['Mail module disabled', 'Mail background paused'];

interface SyncOptions extends Record<string, unknown> { background?: boolean; followUp?: boolean }

const DEFAULT_MAIL_SYNC_FETCH_LIMIT = 'all';
const MAIL_SYNC_FETCH_LIMITS = new Set(['all']);
const LEGACY_MAIL_SYNC_FETCH_LIMITS = new Set(['100', '500', '1000', '2000']);

function normalizeSyncFetchLimit(value: unknown, fallbackValue = DEFAULT_MAIL_SYNC_FETCH_LIMIT) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return fallbackValue;
  if (LEGACY_MAIL_SYNC_FETCH_LIMITS.has(normalized)) return DEFAULT_MAIL_SYNC_FETCH_LIMIT;
  if (!MAIL_SYNC_FETCH_LIMITS.has(normalized)) return null;
  return normalized;
}

// keepManual leaves user-requested sync jobs (manual_refresh) queued.
async function cancelMailAccountSync(accountId: unknown, { keepManual = false } = {}) {
  // HTTP /sync/cancel is read-only. Accepted operation/reconcile jobs remain
  // runnable and keep their dispatch/uncertainty journal intact.
  const key = normalizeMailAccountId(accountId);
  const [accounts] = await db.execute<RowDataPacket[]>('SELECT user_id FROM mail_accounts WHERE id = ?', [key]);
  if (!accounts.length) return false;
  let cursor = '', changed = false;
  for (;;) {
    const [jobs] = await db.execute<RowDataPacket[]>(`SELECT id FROM mail_engine_jobs WHERE user_id = ? AND mail_account_id = ?
      AND kind IN (${[...READ_ONLY_MAIL_JOB_KINDS].map(() => '?').join(',')})
      AND state IN ('queued','running')${keepManual ? ' AND manual_refresh = FALSE' : ''} AND id > ? ORDER BY id LIMIT 100`,
    [accounts[0].user_id, key, ...READ_ONLY_MAIL_JOB_KINDS, cursor]);
    if (!jobs.length) break;
    for (const job of jobs) {
      changed = await durableScheduler.cancel({ userId: accounts[0].user_id, accountId: key, jobId: job.id }) || changed;
    }
    cursor = jobs[jobs.length - 1].id;
  }
  // A queued job is cancelled without reaching the scheduler's state callback.
  if (changed) publishMailJob({ user_id: accounts[0].user_id, mail_account_id: key, state: 'cancelled' });
  return changed;
}
async function yieldMailReadWork(accountId: unknown) {
  const key = normalizeMailAccountId(accountId);
  if (!key) return false;
  return durableScheduler.yieldReadWork(key);
}
// Operation/reconcile jobs are ordinary durable jobs. Admission and the due scan
// call this after enqueueing so the work starts now, not at the next poll: a
// read-only job of the same account yields its lease at a safe boundary, and
// the scheduler keeps a slot read-only jobs cannot take (see readConcurrency).
// foregroundJobIds: the jobs a user-initiated change queued (enqueueJob's
// rows). Each gets its own turn: it runs while background sync is off and
// refreshes with a follow-up sync (mail-durable-jobs.ts foregroundJobs).
async function runMailOperationsNow(accountId: unknown, { foregroundJobIds = [] }: { foregroundJobIds?: readonly string[] } = {}) {
  const key = normalizeMailAccountId(accountId);
  if (!key) return false;
  giveForegroundTurns(key, foregroundJobIds);
  await durableScheduler.yieldReadWork(key);
  await durableScheduler.drain();
  return true;
}
// Disconnect/settings/module shutdown is a different operation from /sync/cancel.
// Fencing first prevents new provider dispatch; dispatched effects remain
// inspectable until reconnect. A running operation job is aborted with the
// account's other jobs, which hard-closes its guarded transport.
async function stopMailAccountWork(accountId: unknown, reason = 'Account stopped') {
  return Boolean(await stopWork(accountId, reason));
}

// A pause a change owns (stopOwnedMailAccountWork): its account, its own
// reason, the pause and jobs it replaced, and which of those jobs held the
// person's own (foreground) turn when it stopped them.
interface OwnedPause { userId: string; accountId: string; reason: string; prior: string | null; jobs: { id: string; state: 'queued' | 'running' }[]; foregroundJobs: string[] }

async function stopWork(accountId: unknown, reason: string, { owned = false } = {}): Promise<OwnedPause | null> {
  const key = normalizeMailAccountId(accountId);
  const [accounts] = await db.execute<RowDataPacket[]>('SELECT user_id FROM mail_accounts WHERE id = ?', [key]);
  if (!accounts.length) return null;
  const userId = accounts[0].user_id as string;
  const paused = await (require('./mail-engine/runtime') as typeof import('./mail-engine/runtime')).pauseAccount({ userId, accountId: key, reason });
  // A fenced run's completion fails, so the turn of every job this pause
  // stopped is still there, also one given while the pause waited for its rows.
  const turns = (paused?.jobs ?? []).map(job => job.id).filter(id => foregroundJobs.has(id));
  // A change's own stop keeps them, and those of jobs queued since, for its
  // release; any other stop ends the account's turns (a reconnect retires its
  // provider jobs; a job queued later runs as background work).
  if (!owned) for (const id of foregroundJobsOf(key)) foregroundJobs.delete(id);
  mailDeleteStopRequests.add(key);
  durableScheduler.interruptAccount(key);
  evictImapConnections(key);
  // The IDLE session is a provider connection too; a paused account is not
  // eligible again until it resumes.
  (require('./mail-idle') as typeof import('./mail-idle')).idleSupervisor.stopAccount(key);
  inboxFollowUps.delete(key);
  return { userId, accountId: key, reason, prior: paused?.prior ?? null, jobs: paused?.jobs ?? [], foregroundJobs: turns };
}

// stopMailAccountWork for a change that may still be refused: its reason is
// marked as this change's own, and releaseOwnedMailAccountStop puts back the
// pause it replaced (mail-engine/runtime.ts takeBackPause). Null without the account.
async function stopOwnedMailAccountWork(accountId: unknown, reason: string) {
  return stopWork(accountId, `${reason} [${crypto.randomUUID().slice(0, 8)}]`, { owned: true });
}

// After a refusal: the original refusal stays the answer, so a failure here is only logged.
// `committed`: ends a change's own pause once the change went through (its
// jobs as after a reconnect, takeBackPause); a reconnect resumes the account
// itself instead (resumeAccount).
async function releaseOwnedMailAccountStop(pause: OwnedPause | null | undefined, { committed = false }: { committed?: boolean } = {}) {
  if (!pause) return;
  let handedOn = false;
  try {
    if (await (require('./mail-engine/runtime') as typeof import('./mail-engine/runtime')).takeBackPause(pause, undefined, { committed })) {
      // Its stop told an erase pass to stop; that no longer applies.
      mailDeleteStopRequests.delete(pause.accountId);
      // Refused: each job it requeued has its own turn again, by id. Another
      // job of the account, or a job of another account, cannot take one.
      if (!committed) { giveForegroundTurns(pause.accountId, pause.foregroundJobs); handedOn = true; }
    }
  } catch (error) {
    // Unknown whether its jobs were requeued: they keep their turns until they run or a later stop ends them.
    handedOn = true;
    log.warn('MAIL', `A change could not put back the pause of account ${pause.accountId}`, undefined, error);
  }
  // Went through, or another pause took over: its jobs were retired or stay
  // fenced by that pause, so their turns end here.
  if (committed) await endOwnedMailAccountStop(pause);
  else if (!handedOn) for (const id of pause.foregroundJobs) foregroundJobs.delete(id);
}

// A change that went through and keeps its own pause as the account's fence
// (a disconnect, a purge, clearing mail, deleting the person), or a
// reconnect that resumed the account itself: its stop's turns end, as do the
// account's turns whose job can no longer run. A job queued since keeps its own.
async function endOwnedMailAccountStop(pause: OwnedPause | null | undefined) {
  if (!pause) return;
  for (const id of pause.foregroundJobs) foregroundJobs.delete(id);
  await dropEndedForegroundJobs(pause.accountId).catch(error =>
    log.warn('MAIL', `Could not check the queued changes of account ${pause.accountId}`, undefined, error));
}

// The user's Mail module choice changed (services/module-lifecycle.ts).
// Disabling fences every account. Background off is a scheduling preference
// enforced at admission, not an account fence: user Sync/flag/move work must
// keep running without clearing it. Only queued/running background read work
// is dropped; a requested Sync, such as a restored account's first download,
// resumes. The IDLE session is background work: it is closed now, or started
// without waiting for the supervisor's next eligibility pass.
async function onMailModuleChanged(userId: string, { enabled, background }: { enabled: boolean; background: boolean }) {
  const [accounts] = await db.execute<(RowDataPacket & { id: string; is_active: StoredFlag; disconnected_at: Date | null })[]>(
    'SELECT id, is_active, disconnected_at FROM mail_accounts WHERE user_id = ?', [userId]);
  if (!enabled) {
    for (const account of accounts) await stopMailAccountWork(account.id, 'Mail module disabled');
    return;
  }
  const runtime = require('./mail-engine/runtime') as typeof import('./mail-engine/runtime');
  for (const account of accounts) {
    if (Number(account.is_active) && !account.disconnected_at)
      await runtime.resumeAccount({ userId, accountId: account.id, resumeStreams: background, reasons: USER_PAUSES });
    if (!background) await cancelMailAccountSync(account.id, { keepManual: true });
  }
  const { idleSupervisor } = require('./mail-idle') as typeof import('./mail-idle');
  if (!background) for (const account of accounts) idleSupervisor.stopAccount(account.id);
  else void idleSupervisor.refresh();
}

// background: periodic/service-worker work; skipped while the user's mail
// background setting is off. followUp: internal refresh after a user action;
// runs regardless of that setting. Neither is manual: no pause resume, no
// forced flags/presence resweep. Background is enforced here at admission
// because durable stream jobs carry no origin and manual Sync spawns them too.
async function scheduleMailAccountSync(accountId: unknown, options: SyncOptions = {}) {
  const id = normalizeMailAccountId(accountId);
  if (!id) throw new Error('Account ID required');
  const [accounts] = await db.execute<RowDataPacket[]>('SELECT user_id FROM mail_accounts WHERE id = ?', [id]);
  if (!accounts.length) throw new Error('Mail account not found');
  if (options.background && !await isModuleBackgroundEnabled(accounts[0].user_id, 'mail')) {
    const result = { success: false, skipped: true, error: 'Mail background sync disabled' };
    return { started: false, alreadyRunning: false, skipped: true, job_id: null, promise: Promise.resolve(result) };
  }
  const manual = !options.background && !options.followUp;
  // A manual request may reopen only a background/module pause, never a
  // disconnect, settings fence. The route calls this entry
  // directly, so the resume belongs at admission, not only syncMailAccount.
  if (manual && await canRunModule(accounts[0].user_id, 'mail'))
    await (require('./mail-engine/runtime') as typeof import('./mail-engine/runtime')).resumeAccount({ userId: accounts[0].user_id,
      accountId: id, resumeStreams: true, reasons: ['Mail module disabled', 'Mail background paused'] });
  await durableScheduler.start();
  const prior = await durableScheduler.state({ userId: accounts[0].user_id, accountId: id });
  const alreadyRunning = prior && prior.kind === 'sync' && ['queued', 'running'].includes(prior.state);
  const job = await durableScheduler.enqueue({ userId: accounts[0].user_id, accountId: id,
    kind: 'sync', priority: 5, manualRefresh: manual });
  if (!alreadyRunning) publishMailJob({ ...job, user_id: accounts[0].user_id, mail_account_id: id, kind: 'sync', state: 'queued' });
  return { started: !alreadyRunning, alreadyRunning: !!alreadyRunning, job_id: job.id,
    promise: Promise.resolve({ success: true, started: !alreadyRunning, alreadyRunning: !!alreadyRunning, job_id: job.id }) };
}
async function getMailSyncState(accountId: unknown) {
  const id = normalizeMailAccountId(accountId);
  if (!id) return null;
  const [accounts] = await db.execute<RowDataPacket[]>('SELECT user_id FROM mail_accounts WHERE id = ?', [id]);
  if (!accounts.length) return null;
  const job = await durableScheduler.state({ userId: accounts[0].user_id, accountId: id });
  if (!job) return null;
  return { account_id: id, job_id: job.id, kind: job.kind, state: job.state, phase: job.phase,
    processed: Number(job.processed || 0), total: job.total == null ? null : Number(job.total),
    coverage: typeof job.coverage_json === 'string' ? JSON.parse(job.coverage_json) : job.coverage_json,
    started_at: job.started_at, updated_at: job.updated_at, completed_at: job.completed_at,
    cancellation_requested: toBooleanFlag(job.cancellation_requested), error: trMaybe(await currentLanguage(), job.error) };
}
async function syncMailAccount(accountId: unknown, options: SyncOptions = {}) {
  const id = normalizeMailAccountId(accountId);
  if (!id) return { success: false, error: 'Account ID required' };
  const job = await scheduleMailAccountSync(id, options);
  return job.promise;
}

// A change seen by the account's IDLE session (mail-idle.ts). It goes through
// ordinary admission: background work, only while the account may run it now,
// never a manual resweep. scheduler.enqueue persists the job and nudges a drain.
const IDLE_STREAM_PRIORITY: Record<string, number> = { recent: 10, flags: 20, presence: 70 };
async function enqueueIdleRefresh({ accountId, userId, mailboxId, kinds, exists }: { accountId: string; userId: string; mailboxId: string; kinds: string[]; exists?: number }, { executor = db, scheduler = durableScheduler }: { executor?: SqlExecutor; scheduler?: typeof durableScheduler } = {}) {
  const id = normalizeMailAccountId(accountId);
  if (!id || !mailboxId || !Array.isArray(kinds)) return { enqueued: [] };
  const [accounts] = await executor.execute<RowDataPacket[]>(`SELECT a.user_id, a.sync_mode FROM mail_accounts a
    LEFT JOIN mail_engine_accounts e ON e.mail_account_id = a.id
    WHERE a.id = ? AND a.user_id = ? AND a.is_active = TRUE AND a.disconnected_at IS NULL AND e.paused_reason IS NULL`, [id, userId]);
  const account = accounts[0];
  if (!account || !await canRunModule(account.user_id, 'mail', { background: true })) return { enqueued: [] };
  // Fewer messages on the server than UniHub holds as present there: another
  // mail program moved or deleted some, so that one mailbox is swept now
  // instead of after the throttle. UniHub's own settled moves keep the counts equal.
  let sweepNow = false;
  if (account.sync_mode === 'sync' && Number.isSafeInteger(exists)) {
    const [[present]] = await executor.execute<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM mail_remote_occurrences o
      JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id AND m.uidvalidity = o.uidvalidity
      WHERE m.id = ? AND m.user_id = ? AND m.mail_account_id = ? AND m.state = 'active' AND o.presence = 'present'`, [mailboxId, account.user_id, id]);
    sweepNow = Number(present?.n) > exists!;
  }
  const enqueued = [];
  await scheduler.start();
  for (const kind of new Set([...kinds, ...sweepNow ? ['presence'] : []])) {
    if (!(kind in IDLE_STREAM_PRIORITY) || (kind !== 'recent' && account.sync_mode !== 'sync')) continue;
    await scheduler.enqueue({ userId: account.user_id, accountId: id, mailboxId, kind, priority: IDLE_STREAM_PRIORITY[kind],
      ...kind === 'presence' && sweepNow ? { manualRefresh: true } : {} });
    enqueued.push(kind);
  }
  return { enqueued };
}

// Periodic cadence. Each tick only follows INBOX arrivals ('recent', usually on
// a parked session). Folder discovery and its per-folder recent/flags/history/
// presence fan-out run at most every MAIL_DISCOVERY_INTERVAL_SECONDS, or again
// after a failed pass. Manual Sync stays immediate and complete. While the
// account's IDLE session is healthy, new INBOX mail already triggers 'recent',
// so the INBOX follow-up becomes a safety net every MAIL_IDLE_SAFETY_NET_SECONDS.
const MAIL_DISCOVERY_INTERVAL_SECONDS = 5 * 60;
const MAIL_IDLE_SAFETY_NET_SECONDS = 5 * 60;
const inboxFollowUps = new Map<string, number>();
async function schedulePeriodicMailWork(accountId: unknown, { executor = db, scheduler = durableScheduler,
  idleHealthy = (key: string) => (require('./mail-idle') as typeof import('./mail-idle')).idleSupervisor.isHealthy(key), now = Date.now }: { executor?: SqlExecutor; scheduler?: typeof durableScheduler; idleHealthy?: (key: string) => boolean; now?: () => number } = {}) {
  const id = normalizeMailAccountId(accountId);
  if (!id) throw new Error('Account ID required');
  const [accounts] = await executor.execute<RowDataPacket[]>('SELECT user_id FROM mail_accounts WHERE id = ?', [id]);
  if (!accounts.length) throw new Error('Mail account not found');
  const userId = accounts[0].user_id;
  // Background off is enforced at admission; the INBOX follow-up is background work too.
  if (!await isModuleBackgroundEnabled(userId, 'mail'))
    return { started: false, alreadyRunning: false, skipped: true, promise: Promise.resolve({ success: true, skipped: true }) };
  // Only the newest finished discovery is read: a range over all of the
  // account's idle jobs is its whole job history.
  const [[discovery]] = await executor.execute<RowDataPacket[]>(`SELECT EXISTS (SELECT 1 FROM mail_engine_jobs
      WHERE user_id = ? AND mail_account_id = ? AND kind = 'sync' AND state IN ('queued','running'))
    OR (SELECT completed_at >= UTC_TIMESTAMP() - INTERVAL ? SECOND FROM mail_engine_jobs
      WHERE user_id = ? AND mail_account_id = ? AND kind = 'sync' AND state = 'idle' ORDER BY created_at DESC LIMIT 1) AS n`,
  [userId, id, MAIL_DISCOVERY_INTERVAL_SECONDS, userId, id]);
  const [inboxes] = Number(discovery?.n) ? await executor.execute<RowDataPacket[]>(`SELECT m.id FROM mail_remote_mailboxes m
    JOIN mail_folder_remote_boxes b ON b.mail_account_id=m.mail_account_id AND BINARY b.remote_name=BINARY m.remote_name
    JOIN mail_folders f ON f.id=b.folder_id AND f.user_id=m.user_id
    WHERE m.user_id=? AND m.mail_account_id=? AND m.state='active' AND f.slug='inbox'`, [userId, id]) : [[]];
  if (!inboxes.length) return scheduleMailAccountSync(id, { background: true });
  const last = inboxFollowUps.get(id);
  if (idleHealthy(id) && last != null && now() - last < MAIL_IDLE_SAFETY_NET_SECONDS * 1000)
    return { started: false, alreadyRunning: false, discovery: false, skipped: true, idle: true, promise: Promise.resolve({ success: true, skipped: true }) };
  inboxFollowUps.set(id, now());
  await scheduler.start();
  for (const box of inboxes) await scheduler.enqueue({ userId, accountId: id, mailboxId: box.id, kind: 'recent', priority: 10 });
  return { started: false, alreadyRunning: false, discovery: false, promise: Promise.resolve({ success: true }) };
}

export {
  DEFAULT_MAIL_SYNC_FETCH_LIMIT,
  MAIL_SYNC_FETCH_LIMITS,
  normalizeSyncFetchLimit,
  cancelMailAccountSync,
  yieldMailReadWork,
  runMailOperationsNow,
  stopMailAccountWork,
  stopOwnedMailAccountWork,
  releaseOwnedMailAccountStop,
  endOwnedMailAccountStop,
  onMailModuleChanged,
  scheduleMailAccountSync,
  getMailSyncState,
  syncMailAccount,
  MAIL_DISCOVERY_INTERVAL_SECONDS,
  MAIL_IDLE_SAFETY_NET_SECONDS,
  schedulePeriodicMailWork,
  enqueueIdleRefresh,
};
export type { OwnedPause };
