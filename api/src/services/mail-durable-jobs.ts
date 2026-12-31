import type { RowDataPacket } from 'mysql2/promise';
import type { ApiError, SqlExecutor, MailAccountIdentity, StoredFlag } from '../types';
import type { ClaimedJob, OperationRow } from '../types/mail-engine';
import type { ProtocolConnection } from '../types/imap-protocol';

import { withMailAccountLock } from './mail-account-lock';
import { createDurableMailScheduler, MUTATION_MAIL_JOB_KINDS } from './mail-sync-scheduler';
import { acquireImapConnection, releaseImapConnection } from './mail-engine/connection-pool';
import { operationDue, processOperationBatch } from './mail-engine/operation-batch';
import { db } from '../state';
import { publishMailJob } from './realtime';
import { isWorkerOwner } from './worker-owner';
import { canRunModule } from './access-policy';
import { toBooleanFlag, buildImapConnectionConfig } from './mail-host-policy';
import {
  ensureDefaultMailFoldersForUser,
  listAvailableImapFolders,
  isVirtualMailFolderName,
  registerCustomImapFoldersForUser,
  pickImapSyncFolders,
  unmarkedTrashFolder,
} from './mail-folders';

interface EngineAccount extends MailAccountIdentity {
  id: string;
  user_id: string;
  email_address: string;
  sync_mode: string;
  encrypted_password?: string | null;
  allow_self_signed?: StoredFlag;
  is_active?: StoredFlag;
  disconnected_at?: Date | null;
}
type JobReport = Parameters<Parameters<typeof createDurableMailScheduler>[0]>[2];

function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) {
    const error: ApiError = new Error('Mail sync cancelled; completed messages are retained.');
    (error as ApiError).code = 'MAIL_SYNC_CANCELLED';
    throw error;
  }
}
// The person's own (foreground) turns, by mutation job id, with the job's
// account. A foreground admission (runMailOperationsNow) gives the jobs it
// queued their turn; with background sync off only a job holding one runs.
// No entry is consumed by being read or by a pause. Each one leaves
// - when its job's run is completed (onFinished below), a turn used;
// - when a disconnect or module stop ends the account's turns at once;
// - when a change's own stop ends (mail-sync-control.ts): refused, it hands
//   each turn back to the exact job it fenced; gone through (also a
//   disconnect, a purge, a deletion that keeps its pause as the fence, and a
//   reconnect), it drops its jobs' turns and those of the account's jobs that
//   can no longer run (dropEndedForegroundJobs).
const foregroundJobs = new Map<string, string>();
function giveForegroundTurns(accountId: string, jobIds: readonly string[]) {
  for (const id of jobIds) if (typeof id === 'string' && id) foregroundJobs.set(id, accountId);
}
function foregroundJobsOf(accountId: string) {
  return [...foregroundJobs].filter(([, account]) => account === accountId).map(([id]) => id);
}
// Turns of the account whose job is neither queued nor running: retired,
// deleted with its account, or paused, which only a refused change's own
// stop requeues, and that one gives the turns of its jobs back itself.
async function dropEndedForegroundJobs(accountId: string) {
  const ids = foregroundJobsOf(accountId);
  if (!ids.length) return;
  const [live] = await db.execute<RowDataPacket[]>(`SELECT id FROM mail_engine_jobs WHERE id IN (${ids.map(() => '?').join(',')})
    AND state IN ('queued','running')`, ids);
  const alive = new Set(live.map(row => row.id as string));
  for (const id of ids) if (!alive.has(id)) foregroundJobs.delete(id);
}

function normalizeMailAccountId(accountId: unknown) {
  return String(accountId || '').trim();
}

function isMailAccountSyncRunning(accountId: unknown) {
  const normalizedAccountId = normalizeMailAccountId(accountId);
  return !!normalizedAccountId && runningDurableAccounts.has(normalizedAccountId);
}

function isAnyMailAccountSyncRunning() {
  return runningDurableAccounts.size > 0;
}

function getRunningMailSyncAccountIds() {
  return [...runningDurableAccounts];
}

const runningDurableAccounts = new Set<string>();
async function runRecoveredReconcileJob({ job, account, connection, signal, report }: { job: ClaimedJob; account: EngineAccount; connection: ProtocolConnection; signal: AbortSignal; report: JobReport }) {
  const runtime = require('./mail-engine/runtime') as typeof import('./mail-engine/runtime');
  const transport = require('./mail-engine/transport') as typeof import('./mail-engine/transport');
  const { uint32 } = require('./mail-engine/content') as typeof import('./mail-engine/content');
  const { settleFlagObservation } = require('./mail-engine/reconciliation') as typeof import('./mail-engine/reconciliation');
  const { validateWindowReply } = require('./mail-engine/sync') as typeof import('./mail-engine/sync');
  const fence = () => runtime.assertFence({ accountId: account.id, jobId: job.id,
    workerId: job.lease_owner, generation: Number(job.worker_generation) });
  if (!job.operation_id || account.sync_mode !== 'sync') return { success: false, error: 'Reconciliation requires a Sync operation' };
  const [[op]] = await db.execute<(RowDataPacket & OperationRow)[]>(`SELECT * FROM mail_writebacks WHERE id=? AND user_id=? AND mail_account_id=?`,
    [job.operation_id, account.user_id, account.id]);
  if (!op) return { success: false, error: 'Reconciliation operation missing' };
  if (['confirmed', 'cancelled', 'superseded', 'rejected'].includes(op.state)) return { success: true };
  if (!Number(op.dispatched)) return { success: false, error: 'Undispatched operation is not a reconciliation job' };
  if (op.action === 'move') {
    // The operations executor owns the bounded MOVE outcome classifier. Its
    // dispatched branch reads provider state and can settle/mark attention;
    // it must never call nativeMove again after the persisted dispatch fence.
    await (require('./mail-engine/operations') as typeof import('./mail-engine/operations')).applyMove(op, connection, Number(job.worker_generation),
      signal, job.lease_owner, job.id);
    await fence();
    const [[current]] = await db.execute<RowDataPacket[]>('SELECT state FROM mail_writebacks WHERE id=? AND user_id=? AND mail_account_id=?',
      [op.id, account.user_id, account.id]);
    if (current?.state === 'confirmed')
      await runtime.enqueueJob({ userId: account.user_id, accountId: account.id, kind: 'sync', priority: 5 });
    return { success: true, observationOnly: true };
  }
  const [boxes] = await db.execute<RowDataPacket[]>(`SELECT m.id, m.remote_name, m.uidvalidity, f.slug FROM mail_remote_mailboxes m
    JOIN mail_folder_remote_boxes b ON b.mail_account_id=m.mail_account_id AND BINARY b.remote_name=BINARY m.remote_name
    JOIN mail_folders f ON f.id=b.folder_id AND f.user_id=m.user_id
    WHERE m.user_id=? AND m.mail_account_id=? AND m.state='active'
      AND BINARY m.remote_name=BINARY ?`, [account.user_id, account.id, op.remote_folder]);
  const source = boxes.find(box => box.remote_name === op.remote_folder);
  if (['read', 'star'].includes(op.action) && source && uint32(op.remote_uidvalidity) === uint32(source.uidvalidity)
      && uint32(op.remote_uid)) {
    const selected = await transport.selectMailbox(connection,
      { folder: source.remote_name, readOnly: true, signal });
    if (uint32(selected.uidvalidity) !== uint32(op.remote_uidvalidity))
      return { success: false, error: 'Flag source epoch changed; identity requires attention' };
    const uid = Number(op.remote_uid), window = { start: uid, end: uid };
    const reply = await transport.fetchMetadataWindow(connection, { folder: source.remote_name,
      uidvalidity: Number(op.remote_uidvalidity), startUid: uid, endUid: uid, maxMessages: 1, maxBytes: 1024 * 1024 }, { signal });
    const [item] = validateWindowReply(reply, window, Number(op.remote_uidvalidity));
    if (item) {
      await fence();
      const [[email]] = await db.execute<RowDataPacket[]>('SELECT observation_revision FROM emails WHERE id=? AND user_id=? AND mail_account_id=?',
        [op.email_id, account.user_id, account.id]);
      if (email) {
        const settled = await settleFlagObservation({ operationId: op.id, userId: account.user_id,
          accountId: account.id, workerGeneration: Number(job.worker_generation), workerId: job.lease_owner,
          jobId: job.id, source: { folder: op.remote_folder, uid, uidvalidity: Number(op.remote_uidvalidity) },
          flags: item.flags, modseq: item.modseq, observationRevision: email.observation_revision });
        if (settled.settled) return { success: true, observationOnly: true };
      }
    }
  }
  // If the bit still differs, the normal operation executor performs another
  // fresh read and classifies a safe idempotent flag retry/attention. This job
  // never blindly replays an interrupted provider command.
  if (['read', 'star'].includes(op.action)) {
    await (require('./mail-engine/operations') as typeof import('./mail-engine/operations')).applyFlag(op, connection, Number(job.worker_generation),
      signal, job.lease_owner, job.id);
    return { success: true, observationOnly: true };
  }
  return { success: false, error: 'Unsupported reconciliation action' };
}
// Jobs that provably have no provider work finish before any transport opens.
async function durableJobIdle(job: ClaimedJob, account: EngineAccount) {
  if (job.kind === 'operation' && job.operation_id) return !await operationDue(account, job.operation_id);
  if (['flags', 'presence'].includes(job.kind) && job.mailbox_id && Number(job.manual_refresh) !== 1)
    return (require('./mail-engine/sync') as typeof import('./mail-engine/sync')).sweepThrottled(db, { userId: account.user_id, accountId: account.id,
      mailboxId: job.mailbox_id, stream: job.kind });
  return false;
}
// A history scan reads from its cursor up to the mailbox's last UID; past it, it has no window.
async function historyDone(account: EngineAccount, mailboxId: string, selected: { uidvalidity: number; uidnext: number | null }) {
  if (selected.uidnext === null) return false;
  const cursor = await (require('./mail-engine/repository') as typeof import('./mail-engine/repository')).loadCursor({ userId: account.user_id,
    accountId: account.id, mailboxId, stream: 'history', epoch: selected.uidvalidity }, db);
  return Number(cursor?.covered_through || 0) >= selected.uidnext - 1;
}
// Provider writes (operation) and their outcome checks (reconcile). The account
// lock serializes them with settings changes and server deletion. Only a job
// holding a foreground turn (foregroundJobs) uses the interactive rules
// (module enabled, follow-up refresh); due-scan retries are background work.
async function runDurableMutationJob(job: ClaimedJob, signal: AbortSignal, report: JobReport) {
  const runtime = require('./mail-engine/runtime') as typeof import('./mail-engine/runtime');
  const accountId = job.mail_account_id;
  return withMailAccountLock(accountId, async () => {
    let connection: ProtocolConnection | undefined, account: EngineAccount | undefined, needsSync = false, reusable = false, background = true;
    const fence = () => runtime.assertFence({ accountId, jobId: job.id, workerId: job.lease_owner,
      generation: Number(job.worker_generation) });
    try {
      // The lock may have waited for a settings change or deletion pass.
      checkCancelled(signal);
      if ((await fence()).cancellationRequested) return { cancelled: true };
      [[account]] = await db.execute<(RowDataPacket & EngineAccount)[]>('SELECT * FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, job.user_id]);
      // Read after the claim's own queries, so an admission's turn, given just
      // after its commit, is already there.
      background = !foregroundJobs.has(job.id);
      // A folder command, sent in Download mode too.
      if (job.kind === 'folder_rename') return (require('./mail-folder-move') as typeof import('./mail-folder-move')).runFolderRenameJob({ job, account, fence,
        runnable: !!account && toBooleanFlag(account.is_active) && !account.disconnected_at && await canRunModule(account.user_id, 'mail', { background }) });
      if (!account || account.sync_mode !== 'sync' || !toBooleanFlag(account.is_active) || account.disconnected_at
        || !await canRunModule(account.user_id, 'mail', { background })) return { paused: true };
      const config = await (require('./mail') as typeof import('./mail')).buildImapConnectionConfig(account, { keepalive: false });
      if (!config) throw new Error('Missing credentials');
      // A click should fail fast, not wait out the read-path timeouts.
      config.imap.connTimeout = 15000; config.imap.authTimeout = 15000; config.imap.socketTimeout = 30000;
      if (await durableJobIdle(job, account)) { reusable = true; return { success: true, more: false, skipped: true }; }
      connection = await acquireImapConnection(account, config, { signal });
      checkCancelled(signal);
      if ((await fence()).cancellationRequested) return { cancelled: true };
      if (job.kind === 'reconcile') {
        const result = await runRecoveredReconcileJob({ job, account, connection, signal, report });
        reusable = result.success === true;
        return result;
      }
      const result = await processOperationBatch(account, connection, { background,
        workerGeneration: Number(job.worker_generation), workerId: job.lease_owner, jobId: job.id,
        operationId: job.operation_id, signal }, { process: (require('./mail-engine/operations') as typeof import('./mail-engine/operations')).processDueOperations });
      needsSync = result.needsSync;
      reusable = !result.connectionFailed;
      return { success: !result.connectionFailed, more: false, ...result };
    } catch (error) {
      reusable = false;
      if ((error as ApiError).code === 'MAIL_WORKER_FENCED') throw error;
      if (signal.aborted || (error as ApiError).code === 'MAIL_SYNC_CANCELLED') return { success: false, cancelled: true };
      // A connect/login failure backs off the account's due operations instead
      // of retrying every second; accepted intents are never discarded.
      if (account) await (require('./mail-engine/operations') as typeof import('./mail-engine/operations')).deferAccountOffline(account.id, account.user_id, error);
      return { success: false, error: /^[A-Z][A-Z0-9_]{1,63}$/.test(String((error as ApiError).code || '')) ? (error as ApiError).code! : 'Provider connection unavailable' };
    } finally {
      if (connection) releaseImapConnection(connection, { reusable: reusable && !signal.aborted });
      // Throttled refresh, never a manual resweep or pause resume. A foreground
      // write still settles while background sync is off.
      if (needsSync) setImmediate(() => (require('./mail') as typeof import('./mail')).syncMailAccount(accountId,
        background ? { background: true } : { followUp: true }).catch(() => {}));
    }
  });
}
async function runDurableMailJob(job: ClaimedJob, signal: AbortSignal, report: JobReport) {
  if (MUTATION_MAIL_JOB_KINDS.includes(job.kind)) return runDurableMutationJob(job, signal, report);
  const runtime = require('./mail-engine/runtime') as typeof import('./mail-engine/runtime');
  const { scanMailboxSlice } = require('./mail-engine/sync') as typeof import('./mail-engine/sync');
  const { processBodySlice } = require('./mail-engine/content') as typeof import('./mail-engine/content');
  const accountId = job.mail_account_id;
  let connection: ProtocolConnection | undefined, outcome: { success?: boolean } | undefined, threw = true;
  const done = <T extends { success?: boolean }>(value: T): T => { outcome = value; threw = false; return value; };
  try {
    const [accounts] = await db.execute<(RowDataPacket & EngineAccount)[]>('SELECT * FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, job.user_id]);
    const account = accounts[0];
    if (!account || !toBooleanFlag(account.is_active) || account.disconnected_at) return { success: false, error: 'Account inactive or disconnected' };
    if (!await canRunModule(account.user_id, 'mail'))
      return { success: false, error: 'Mail module paused or restore in progress' };
    checkCancelled(signal);
    await runtime.assertFence({ accountId, jobId: job.id, workerId: job.lease_owner,
      generation: Number(job.worker_generation) });
    if (job.kind === 'prune') {
      // Local Sync policy only: no credentials, no provider connection.
      const result = await (require('./mail-sync-policy') as typeof import('./mail-sync-policy')).runPruneSlice({ account, job, signal, report });
      return done({ success: true, ...result });
    }
    const config = await buildImapConnectionConfig(account);
    if (!config) return { success: false, error: 'Mail credentials unavailable' };
    if (await durableJobIdle(job, account)) return { success: true, more: false, skipped: true };
    connection = await acquireImapConnection(account, config, { signal });
    checkCancelled(signal);
    if (job.kind === 'sync') {
      // What the folder views stand on: adding, retiring, reviving or resetting a mailbox bumps its count or a revision.
      const mailboxState = async () => JSON.stringify((await db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS boxes, COALESCE(SUM(epoch_revision), 0) AS revisions,
          (SELECT COUNT(*) FROM mail_folder_remote_boxes WHERE mail_account_id = ?) AS links
        FROM mail_remote_mailboxes WHERE user_id = ? AND mail_account_id = ?`, [accountId, account.user_id, accountId]))[0][0]);
      const specialUses = new Map<string, string>(), allMailboxes = new Set<string>(), delimiters = new Map<string, string>();
      const names = await listAvailableImapFolders(connection, specialUses, true, allMailboxes, delimiters);
      const before = await mailboxState();
      // A folder moved in UniHub whose outcome is still open is settled first, so it is never registered as a new one.
      const moves = require('./mail-folder-move') as typeof import('./mail-folder-move');
      await moves.settleFolderRenames(connection, account, names);
      // So is one renamed in another mail program, by the folder or message by message.
      const delimiter = [...delimiters.values()].find(Boolean) ?? '';
      const matched = await moves.followOutsideRenames(account, names, delimiter, signal);
      for (const planned of pickImapSyncFolders(names)) {
        if (planned.dbFolderName !== 'trash' && names.includes(planned.folderName) && !specialUses.has(planned.folderName)) specialUses.set(planned.folderName, planned.dbFolderName);
      }
      // A trash the server marks always wins over a name.
      const trash = [...specialUses.values()].includes('trash') ? null : await unmarkedTrashFolder(account.id, names, delimiter);
      if (trash && !specialUses.has(trash)) specialUses.set(trash, 'trash');
      await ensureDefaultMailFoldersForUser(account.user_id);
      const registered = await registerCustomImapFoldersForUser(account.user_id, account.id, names, db, specialUses, true);
      if (registered.length !== names.filter((name: string) => !isVirtualMailFolderName(name)).length)
        throw new Error('Remote folder mapping incomplete');
      for (const folder of registered) {
        checkCancelled(signal);
        const selected = await (require('./mail-engine/transport') as typeof import('./mail-engine/transport')).selectMailbox(connection,
          { folder: folder.remoteName, readOnly: true, signal });
        const mailbox = await (require('./mail-engine/repository') as typeof import('./mail-engine/repository')).withTransaction((executor: SqlExecutor) =>
          (require('./mail-engine/repository') as typeof import('./mail-engine/repository')).ensureMailbox({ userId: account.user_id,
            accountId, folderName: folder.remoteName, epoch: selected.uidvalidity,
            metadata: { localFolderSlug: folder.slug, providerMailboxId: selected.mailboxId, delimiter: delimiters.get(folder.remoteName),
              specialUse: allMailboxes.has(folder.remoteName) ? 'all' : specialUses.get(folder.remoteName) || null } }, executor), db);
        // These are durable independent jobs, never a global inventory equality gate.
        for (const [kind, priority] of account.sync_mode === 'sync'
          ? [['recent', 10], ['flags', 20], ['history', 60], ['presence', 70]] as const
          : [['recent', 10], ['history', 60]] as const) {
          const manualRefresh = Number(job.manual_refresh) === 1 && ['flags', 'presence'].includes(kind);
          // Not queued when the job would find nothing to do: a sweep inside its
          // throttle (durableJobIdle), a history already through the last UID.
          const nothingToDo = !manualRefresh && (kind === 'history' ? await historyDone(account, mailbox.id, selected)
            : kind !== 'recent' && await (require('./mail-engine/sync') as typeof import('./mail-engine/sync')).sweepThrottled(db,
              { userId: account.user_id, accountId, mailboxId: mailbox.id, stream: kind }));
          if (nothingToDo) continue;
          await runtime.enqueueJob({ userId: account.user_id, accountId, mailboxId: mailbox.id, kind, priority, manualRefresh });
        }
      }
      if (matched.length) await moves.moveMatchedMail(account, matched, registered);
      // A folder the server no longer lists was deleted or renamed there. Its
      // mail leaves the folder views (it stays in All mail, nothing is deleted)
      // and comes back if the folder does.
      await (require('./mail-engine/repository') as typeof import('./mail-engine/repository')).retireUnlistedMailboxes({ userId: account.user_id,
        accountId, listed: registered.map(folder => folder.remoteName) }, db);
      await (require('./mail-engine/sync') as typeof import('./mail-engine/sync')).enqueuePendingBodies({ userId: account.user_id, accountId,
        retrySlow: Number(job.manual_refresh) === 1 }, db);
      // Sync policy (retention, proven absence, Gmail merge, archive filing)
      // is applied by a low-priority local job after each discovery pass.
      if (account.sync_mode === 'sync') await (require('./mail-sync-policy') as typeof import('./mail-sync-policy')).enqueuePrune({ userId: account.user_id, accountId });
      // The server answered with its full folder list: that is what "last synced" means.
      await db.execute('UPDATE mail_accounts SET last_synced_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ?', [accountId, account.user_id]);
      // Stream jobs select a single mapped mailbox in account-scoped rounds.
      // A quiet discovery (every few minutes) must not make every open list and count reload.
      return done({ success: true, started: true, folders: registered.length, changed: await mailboxState() !== before });
    }
    if (!['recent', 'flags', 'history', 'presence', 'body'].includes(job.kind))
      return { success: false, error: 'Unsupported mail job kind' };
    if (account.sync_mode !== 'sync' && ['flags', 'presence'].includes(job.kind))
      return { success: false, error: 'Remote mirroring disabled in Download mode' };
    let mailbox: RowDataPacket | undefined;
    if (job.mailbox_id) {
      const [rows] = await db.execute<RowDataPacket[]>(`SELECT m.id, m.remote_name, f.slug FROM mail_remote_mailboxes m
        JOIN mail_folder_remote_boxes b ON b.mail_account_id=m.mail_account_id AND BINARY b.remote_name=BINARY m.remote_name
        JOIN mail_folders f ON f.id=b.folder_id AND f.user_id=m.user_id
        WHERE m.id=? AND m.user_id=? AND m.mail_account_id=? AND m.state='active' LIMIT 1`,
      [job.mailbox_id, account.user_id, account.id]);
      mailbox = rows[0];
    }
    if (!mailbox && job.mailbox_id) {
      const [[gone]] = await db.execute<RowDataPacket[]>(`SELECT id FROM mail_remote_mailboxes
        WHERE id = ? AND user_id = ? AND mail_account_id = ? AND state = 'missing'`, [job.mailbox_id, account.user_id, account.id]);
      // Work queued before the folder disappeared from the server.
      if (gone) return done({ success: true, more: false, skipped: true });
    }
    if (!mailbox) return { success: false, error: 'Durable mailbox mapping missing' };
    const folder = { folderName: mailbox.remote_name, dbFolderName: mailbox.slug };
    const result = job.kind === 'body'
      ? await processBodySlice({ db, account, connection, folder, mailboxId: mailbox.id, signal, job, report })
      : await scanMailboxSlice({ db, account, connection, folder, stream: job.kind, signal, job, report,
        manualRefresh: Number(job.manual_refresh) === 1 });
    return done({ success: true, ...result });
  } catch (error) {
    if (signal.aborted || (error as ApiError).code === 'MAIL_SYNC_CANCELLED') return { success: false, cancelled: true };
    throw error;
  } finally {
    if (connection) releaseImapConnection(connection, { reusable: !threw && outcome?.success === true && !signal.aborted });
  }
}

// Three slots, at most two for read-only work: one is always free for accepted
// provider changes of any account (see createDurableMailScheduler).
const durableScheduler = createDurableMailScheduler(runDurableMailJob, { concurrency: 3, readConcurrency: 2, canRun: isWorkerOwner,
  // A run whose completion was fenced keeps its turn: the stop or the lease
  // recovery that fenced it decides what happens to the job.
  onFinished: (job, { completed }) => { if (completed) foregroundJobs.delete(job.id); }, onState: state => {
  if (!state.mail_account_id) return;
  publishMailJob(state); // live status for the account owner's open tabs
  // Operator log: job kind, account id and the stored error text only — no
  // addresses or mail content. Without this, failing jobs were invisible in logs.
  if (state.state === 'error') console.error(`[MAIL JOB] ${state.kind || 'job'} failed for account ${state.mail_account_id}:`,
    String(state.error || state.result?.error || 'unknown error').slice(0, 200));
  if (state.state === 'running') runningDurableAccounts.add(state.mail_account_id);
  else if (['idle', 'error', 'cancelled', 'paused'].includes(state.state)) runningDurableAccounts.delete(state.mail_account_id);
  // A continuation is committed atomically with the completed job by the
  // durable scheduler. An in-memory callback must not create extra work.
} });
async function startMailEngineScheduler() { await durableScheduler.start(); }

export {
  durableScheduler,
  foregroundJobs,
  giveForegroundTurns,
  foregroundJobsOf,
  dropEndedForegroundJobs,
  normalizeMailAccountId,
  isMailAccountSyncRunning,
  isAnyMailAccountSyncRunning,
  getRunningMailSyncAccountIds,
  runRecoveredReconcileJob,
  runDurableMailJob,
  startMailEngineScheduler,
};
