import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { SqlExecutor } from '../types';

import { db } from '../state';
import { poolStats } from './database';
import { everyInterval } from './timers';
import { schedulePeriodicMailWork, runMailServerDeletionPass } from './mail';
import { runDueWritebacks } from './mail-writebacks';
import { pruneFinishedJobs } from './mail-engine/runtime';
import { pruneCommandReceipts } from './mail-engine/repository';
import { cleanupExpiredRecordingUploads } from './recordings';
import { cleanupExpiredRestoreArchives } from './backup-restore-jobs';
import { isSectionRestoreActive } from './restore-locks';
import { idleSupervisor } from './mail-idle';
import { processNotificationJobs } from './notifications';
import { pruneAuditLog } from './audit';
import { runSecurityRules } from './security-rules';
import { eraseOldAddresses } from './security-settings';
import { pruneIdleDevices } from './devices';
import { pruneRemovedChatDevices } from './chat-devices';
import { pruneLoginAttempts } from '../security/login-limits';
import { runMailThreadBackfill } from './mail-thread-backfill';
import { runDueScheduledSends } from './mail-scheduled-send';
import { returnDueSnoozes } from './mail-snooze';
import { photosHeldForUndo } from './contact-merge';
import { purgeBin } from './bin';
import { sweepContactPhotos } from './contact-photos';
import { sweepContactImports } from './contacts-import';
import { runChatRetention } from './chat-retention';
import { sweepCalls } from './chat-calls';
import { isModuleEnabled } from './module-settings';
import { isWorkerOwner } from './worker-owner';
import { fileRemovalGate } from './file-removal-gate';
import { log } from '../log';

// The periodic work of this API process: the timers listed in
// docs/ARCHITECTURE.md "Scheduled Jobs", the startup resets they rely on and
// the mail IDLE supervisor they start. app.ts starts it once after the server
// listens and stops it on shutdown. UniHub runs one API process; everything
// here assumes it is the only process doing this work. Keeping it behind one
// start/stop pair is what lets a later worker process run it instead.

// Wake recent discovery independently of historical backfill. The durable
// scheduler coalesces due work; this timer is not the authority for its state.
const MAIL_SYNC_INTERVAL_MS = 30 * 1000;
const MAIL_SERVER_DELETE_INTERVAL_MS = 60 * 1000;
const MAIL_THREAD_BACKFILL_INTERVAL_MS = 15 * 1000;
const SCHEDULED_SEND_INTERVAL_MS = 15 * 1000;
const SNOOZE_RETURN_INTERVAL_MS = 30 * 1000;
const CONTACT_PHOTO_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
// The first photo sweep after a start, so a server restarted daily still sweeps.
const CONTACT_PHOTO_SWEEP_DELAY_MS = 10 * 60 * 1000;

type TimerApi = Pick<typeof globalThis, 'setInterval' | 'clearInterval' | 'setTimeout' | 'clearTimeout' | 'setImmediate'>;
interface BackgroundWorkDeps {
  db: SqlExecutor;
  timers: TimerApi;
  poolStats: typeof poolStats;
  processNotificationJobs: typeof processNotificationJobs;
  schedulePeriodicMailWork: typeof schedulePeriodicMailWork;
  runMailServerDeletionPass: typeof runMailServerDeletionPass;
  runDueWritebacks: typeof runDueWritebacks;
  pruneFinishedJobs: typeof pruneFinishedJobs;
  cleanupExpiredRecordingUploads: typeof cleanupExpiredRecordingUploads;
  cleanupExpiredRestoreArchives: typeof cleanupExpiredRestoreArchives;
  isSectionRestoreActive: typeof isSectionRestoreActive;
  idleSupervisor: Pick<typeof idleSupervisor, 'start' | 'stop' | 'options'>;
  runCalendarSyncPass: () => Promise<unknown>;
  stopCalendarWork: () => void;
  pruneAuditLog: () => Promise<number>;
  runMailThreadBackfill: () => Promise<unknown>;
  runDueScheduledSends: () => Promise<unknown>;
  returnDueSnoozes: () => Promise<unknown>;
  purgeBin: (active: () => boolean) => Promise<{ items: number; merges: number }>;
  sweepContactPhotos: (active: () => boolean) => Promise<number>;
  sweepContactImports: () => Promise<{ expired: number; orphans: number }>;
  runChatRetention: typeof runChatRetention;
  sweepCalls: typeof sweepCalls;
  isWorkerOwner: () => boolean;
  recoverInstanceBackups: () => Promise<unknown>;
  runDueInstanceBackup: () => Promise<unknown>;
  stopInstanceBackup: () => void;
  runSecurityRules: () => Promise<unknown>;
  eraseOldAddresses: () => Promise<number>;
  pruneLogs: () => Promise<{ activity: number; files: number }>;
}
interface BackgroundWorkHandle {
  /** Settles when the start-up has finished (or stopped early); rejects when it failed. */
  ready: Promise<void>;
  stop(): void;
}

function defaultDeps(): BackgroundWorkDeps {
  return {
    db,
    timers: globalThis,
    poolStats,
    processNotificationJobs,
    schedulePeriodicMailWork,
    runMailServerDeletionPass,
    runDueWritebacks,
    pruneFinishedJobs,
    cleanupExpiredRecordingUploads,
    cleanupExpiredRestoreArchives,
    isSectionRestoreActive,
    idleSupervisor,
    pruneAuditLog: () => pruneAuditLog(),
    runMailThreadBackfill: () => runMailThreadBackfill(),
    runDueScheduledSends: () => runDueScheduledSends(),
    returnDueSnoozes: () => returnDueSnoozes(),
    purgeBin: active => purgeBin({ active }),
    sweepContactPhotos: active => sweepContactPhotos({ active, moduleEnabled: userId => isModuleEnabled(userId, 'contacts'), heldForUndo: userId => photosHeldForUndo(userId) }),
    sweepContactImports: () => sweepContactImports(),
    runChatRetention: () => runChatRetention(),
    sweepCalls: startup => sweepCalls(startup),
    isWorkerOwner,
    recoverInstanceBackups: () => (require('./instance-backup') as typeof import('./instance-backup')).recoverInterruptedInstanceBackups(),
    runDueInstanceBackup: () => (require('./instance-backup') as typeof import('./instance-backup')).runDueInstanceBackup(),
    stopInstanceBackup: () => (require('./instance-backup') as typeof import('./instance-backup')).stopInstanceBackup(),
    runSecurityRules: () => runSecurityRules(),
    eraseOldAddresses: () => eraseOldAddresses(),
    pruneLogs: async () => {
      const appLog = require('./app-log') as typeof import('./app-log');
      const { pruneActivity } = require('./activity') as typeof import('./activity');
      return { activity: await pruneActivity((await appLog.getLogSettings()).activity_retention_days), files: await appLog.pruneAppLogs() };
    },
    stopCalendarWork: () => (require('./calendar-sync') as typeof import('./calendar-sync')).stopAllCalendarWork(),
    runCalendarSyncPass: (...args) => (require('./calendar-sync') as typeof import('./calendar-sync')).runCalendarSyncPass(...args),
  };
}

// The handle exists before the start-up's first await, so a stop (the lock
// lost, a shutdown) reaches a start-up still going: it registers nothing more,
// and what it registered is cleared.
function startBackgroundWork(overrides: Partial<BackgroundWorkDeps> = {}): BackgroundWorkHandle {
  const deps = { ...defaultDeps(), ...overrides };
  const intervals: { stop(): void }[] = [];
  const delayed: NodeJS.Timeout[] = [];
  const state = { stopped: false };
  const handle: BackgroundWorkHandle = {
    ready: Promise.resolve(),
    stop() {
      if (state.stopped) return;
      state.stopped = true;
      for (const timer of delayed) deps.timers.clearTimeout(timer);
      for (const interval of intervals) interval.stop();
      deps.idleSupervisor.stop();
      // A running instance backup removes its partial file and is recorded as failed.
      deps.stopInstanceBackup();
      // Running calendar syncs write nothing more; the owner syncs them again.
      deps.stopCalendarWork();
    },
  };
  handle.ready = runStartup(deps, state, intervals, delayed);
  return handle;
}

async function runStartup(deps: BackgroundWorkDeps, state: { stopped: boolean }, intervals: { stop(): void }[], delayed: NodeJS.Timeout[]) {
  const { timers } = deps;
  // A process that lost the background-work lock does nothing more, even
  // while its start-up (or stop) has not finished.
  const active = () => !state.stopped && deps.isWorkerOwner();
  const idle = { run: async () => false, stop() {} };
  const every = (label: string, intervalMs: number, task: () => unknown) => {
    if (state.stopped) return idle;
    const handle = everyInterval(label, intervalMs, () => active() ? task() : undefined, timers);
    intervals.push(handle);
    return handle;
  };
  const after = (ms: number, task: () => unknown) => {
    if (state.stopped) return;
    const timer = timers.setTimeout(task, ms);
    timer.unref?.();
    delayed.push(timer);
  };

  const notifications = every('NOTIFICATIONS', 30 * 1000, deps.processNotificationJobs);
  void notifications.run();
  // Calls nobody ends: past the ring time, or without a sign of life; at start-up every stale one, as failed.
  if (active()) await deps.sweepCalls(true).catch(error => log.error('CALLS', 'Could not end stale calls', error));
  every('CALLS', 5 * 1000, () => deps.sweepCalls());

  // A process restart cannot resume an IMAP connection; rescan safely using
  // completed local imports. Accepted provider changes stay durable jobs.
  // The resets belong to the owner: a stopped start-up's would touch the new owner's syncs.
  if (!active()) return;
  await deps.db.execute("UPDATE mail_accounts SET sync_status = 'pending' WHERE sync_status = 'running'");
  let periodicMailSyncRunning = false;
  const schedulePeriodicMail = async () => {
    if (periodicMailSyncRunning) return;

    periodicMailSyncRunning = true;
    try {
      const [accounts] = await deps.db.execute<(RowDataPacket & { id: string; user_id: string; email_address: string })[]>(
        'SELECT id, user_id, email_address FROM mail_accounts WHERE is_active = TRUE'
      );
      log.info('SYNC', 'Periodic mail sync', { accounts: accounts.length });
      for (const account of accounts) {
        if (!active()) break;
        if (await deps.isSectionRestoreActive(account.user_id, 'mail')) continue;
        const job = await deps.schedulePeriodicMailWork(account.id);
        if (job.started) job.promise.then((result: { success?: boolean; error?: unknown } | null | undefined) => {
          if (result?.success === false) log.error('SYNC', 'Account sync failed', result.error || 'Unknown error', { user_id: account.user_id, account_id: account.id, provider: 'imap' });
        }, (error: unknown) => log.error('SYNC', 'Account sync failed', error, { user_id: account.user_id, account_id: account.id, provider: 'imap' }));
      }
    } catch (error) {
      log.error('SYNC', 'Periodic sync failed', error);
    } finally {
      periodicMailSyncRunning = false;
    }
  };
  // Let the API begin serving before starting the first bounded recovery pass.
  // IDLE sessions start after the first pass has started the durable scheduler.
  timers.setImmediate(() => { if (active()) schedulePeriodicMail().catch(error => log.error('SYNC', 'Startup pass failed', error))
    .finally(() => { if (active()) deps.idleSupervisor.start(); }); });
  every('SYNC', MAIL_SYNC_INTERVAL_MS, schedulePeriodicMail);
  // Re-enqueues due provider changes (with per-operation backoff) and nudges the
  // durable mail scheduler, which is the only worker that runs them.
  const writebacks = every('MAIL WRITEBACK', 1000, deps.runDueWritebacks);
  timers.setImmediate(() => { void writebacks.run(); });

  every('SERVER DELETE', MAIL_SERVER_DELETE_INTERVAL_MS, async () => {
    const result = await deps.runMailServerDeletionPass();
    const processed = (result.accounts || []).reduce((sum: number, item: { accountId: string; processed?: number }) => sum + (item.processed || 0), 0);
    if (processed > 0) log.info('SERVER DELETE', 'Periodic pass processed queued messages', { processed });
  });

  // Conversations of mail stored before 0.24, in bounded slices
  // (mail-thread-backfill.ts); it pauses itself once nothing is left.
  every('MAIL THREADS', MAIL_THREAD_BACKFILL_INTERVAL_MS, deps.runMailThreadBackfill);

  // Scheduled sends that are due, each once (mail-scheduled-send.ts), and
  // snoozed messages whose time has come, with their notification.
  every('SCHEDULED SEND', SCHEDULED_SEND_INTERVAL_MS, deps.runDueScheduledSends);
  every('SNOOZE', SNOOZE_RETURN_INTERVAL_MS, deps.returnDueSnoozes);

  // Expired sessions, then devices left without a session for 30 days and
  // removed chat devices no current group names,
  // sign-in attempt budgets whose window ended, audit entries past their
  // year and old mail request receipts, every hour,
  // so the tables do not grow.
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const [result] = await deps.db.execute<ResultSetHeader>('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
    if (result.affectedRows > 0) log.info('CLEANUP', 'Deleted expired sessions', { deleted: result.affectedRows });
    const devices = await pruneIdleDevices(deps.db);
    if (devices > 0) log.info('CLEANUP', 'Deleted devices unused for 30 days without a session', { deleted: devices });
    const chatDevices = await pruneRemovedChatDevices(deps.db);
    if (chatDevices > 0) log.info('CLEANUP', 'Deleted removed chat devices no current group names', { deleted: chatDevices });
    const attempts = await pruneLoginAttempts(deps.db);
    if (attempts > 0) log.info('CLEANUP', 'Deleted ended sign-in attempt budgets', { deleted: attempts });
    const audit = await deps.pruneAuditLog();
    if (audit > 0) log.info('CLEANUP', 'Deleted audit entries older than a year', { deleted: audit });
    const receipts = await pruneCommandReceipts(deps.db);
    if (receipts > 0) log.info('CLEANUP', 'Deleted mail request receipts older than 30 days', { deleted: receipts });
    // The Microsoft 365 secret's expiry, told to administrators 30 and 7 days before and on the day.
    await (require('./microsoft-oauth') as typeof import('./microsoft-oauth')).checkSecretExpiry(deps.db);
  });

  // Superseded finished mail engine jobs, in bounded batches.
  const pruneMailJobs = every('CLEANUP', 60 * 60 * 1000, async () => {
    const { deleted } = await deps.pruneFinishedJobs();
    if (deleted > 0) log.info('CLEANUP', 'Deleted finished mail engine jobs', { deleted });
  });
  after(60 * 1000, () => { void pruneMailJobs.run(); });

  // Each calendar account schedules its own next sync (next_sync_at); this
  // timer only picks up the accounts that are due. A restart interrupts runs.
  if (!active()) return;
  await deps.db.execute("UPDATE calendar_accounts SET sync_status = 'pending' WHERE sync_status = 'syncing'")
    .catch(error => log.error('CALENDAR', 'Could not reset interrupted syncs', error));
  const calendarSync = every('CALENDAR', 60 * 1000, deps.runCalendarSyncPass);
  after(20 * 1000, () => { void calendarSync.run(); });

  every('CLEANUP', 60 * 60 * 1000, async () => {
    const deleted = await deps.cleanupExpiredRecordingUploads();
    if (deleted > 0) log.info('CLEANUP', 'Deleted expired recording uploads', { deleted });
  });

  // Uploaded restore archives 7 days after their upload, never while a
  // restore uses one (backup-restore-jobs.ts). Backups people made stay.
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const expired = await deps.cleanupExpiredRestoreArchives();
    if (expired > 0) log.info('CLEANUP', 'Deleted expired restore uploads', { expired });
  });

  // Bin items past their retention and merge records past their undo window
  // (bin.purge, services/bin.ts). A module that is off or being restored
  // keeps its items for a later hour, and nothing goes that the person's
  // retention, as the policies resolve it now, still keeps.
  // Sweeps that delete files wait while an instance backup copies them
  // (file-removal-gate.ts); they run again in an hour.
  const removing = () => active() && !fileRemovalGate.isClosed();
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const { items, merges } = await deps.purgeBin(removing);
    if (items > 0 || merges > 0) log.info('CLEANUP', 'Deleted bin items past their retention', { items, merges });
  });

  // Contact imports past their 24 hours and their staged files
  // (contacts.expireImports), and contact photo files no row and no undo
  // needs any more (contacts.sweepPhotos, daily and once soon after a start).
  // Both skip people whose contacts are being restored or whose Contacts
  // module is off.
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const { expired, orphans } = await deps.sweepContactImports();
    if (expired > 0 || orphans > 0) log.info('CLEANUP', 'Deleted expired contact imports', { expired, orphans });
  });
  // Chat retention, Welcomes no longer needed, chat uploads never sent and
  // chats nobody is in (chat-retention.ts); its file removals queue at the gate.
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const done = await deps.runChatRetention();
    if (Object.values(done).some(count => count > 0)) log.info('CLEANUP', 'Chat retention', done);
  });
  const photoSweep = every('CLEANUP', CONTACT_PHOTO_SWEEP_INTERVAL_MS, async () => {
    const removed = await deps.sweepContactPhotos(removing);
    if (removed > 0) log.info('CLEANUP', 'Deleted contact photo files nothing refers to', { removed });
  });
  after(CONTACT_PHOTO_SWEEP_DELAY_MS, () => { void photoSweep.run(); });

  // The instance backup (instance-backup.ts): a run the last process left
  // running is recorded as failed, then the daily run at INSTANCE_BACKUP_TIME,
  // checked every minute (and caught up after the server was down at the time).
  if (!active()) return;
  await deps.recoverInstanceBackups().catch(error => log.error('INSTANCE BACKUP', 'Could not record interrupted runs', error));
  every('INSTANCE BACKUP', 60 * 1000, deps.runDueInstanceBackup);

  // The security rules over the last two minutes of security entries
  // (security-rules.ts), and once an hour the erasure of old addresses,
  // Activity entries past their period and app log files past 14 days.
  every('SECURITY', 30 * 1000, deps.runSecurityRules);
  every('CLEANUP', 60 * 60 * 1000, async () => {
    const erased = await deps.eraseOldAddresses();
    if (erased > 0) log.info('CLEANUP', 'Erased old addresses and device details, removed old findings and networks', { changed: erased });
    const pruned = await deps.pruneLogs();
    if (pruned.activity > 0 || pruned.files > 0) log.info('CLEANUP', 'Removed old activity entries and log files', pruned);
  });

  // Pool counts every 15 minutes, and every minute while work is queueing for
  // a connection: a pile-up then shows in the log as it builds, not after it.
  let poolTicks = 0;
  every('DB POOL', 60 * 1000, () => {
    const stats = deps.poolStats();
    const busy = stats.queued > 0 || stats.active >= stats.limit / 2;
    if (busy || poolTicks++ % 15 === 0) {
      const counts = { total: stats.total, active: stats.active, free: stats.free, queued: stats.queued };
      if (busy) log.warn('DB POOL', 'Busy', counts); else log.info('DB POOL', 'Connections', counts);
    }
  });

  if (state.stopped) return;
  log.info('STARTUP', 'Background work started', { timers: intervals.length, imapIdleSessions: deps.idleSupervisor.options.maxSessions });
}

export { startBackgroundWork };
export type { BackgroundWorkDeps, BackgroundWorkHandle };
