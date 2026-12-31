import type { RowDataPacket, ResultSetHeader, ExecuteValues } from 'mysql2/promise';
import type { ApiError, SqlExecutor, StoredFlag } from '../types';
import type { ProviderOperation } from '../types/mail-engine';
import crypto from 'node:crypto';
import { db } from '../state';
import { isModuleEnabled, isModuleBackgroundEnabled } from './module-settings';
import { canRunModule } from './access-policy';
import * as runtime from './mail-engine/runtime';
import * as repository from './mail-engine/repository';
import { WAITING, UNRESOLVED, UNPROVEN, ACTIVE, CANCELLABLE, MOVE_RECHECK, sqlStates,
  dispatchedMove, canRetry, canCancel, canAcceptServerState, operationReason } from './mail-engine/operation-states';
import { sqlList } from './mail-engine/job-kinds';
import { ensureServerTrash } from './mail-folders';
import { pendingMoveSql } from './mail-folder-view';
import { recordActivity } from './activity';
import type { Activity } from './activity';
import { publishMailChanged, publishMailOperation } from './realtime';
import { refusalError, type Message } from '../http/errors';
import { msg } from '../i18n';

interface EmailRow extends RowDataPacket {
  id: string;
  mail_account_id: string;
  folder: string;
  moving_to?: string | null;
  filing_account_id: string | null;
  sync_mode: string;
  is_active: StoredFlag;
  is_draft: StoredFlag;
  is_legacy: StoredFlag;
  remote_missing: StoredFlag;
  remote_folder: string | null;
  remote_uid: number | string | null;
  remote_uidvalidity: number | string | null;
}
interface OperationRow extends RowDataPacket, ProviderOperation { dispatched: StoredFlag; is_current: StoredFlag }
interface MutationOptions { idempotencyKey?: string | null; operationIds?: string[]; revisions?: number[]; jobIds?: Map<string, string[]>;
  /** What the Activity entry of a move adds (a rule's backfill names the rule). */
  activity?: Pick<Activity, 'details'>;
  /** By account, the folder deleted mail goes to where the account has no Trash (ensureServerTrash). */
  trash?: Map<string, string> }
interface ReceiptResponse extends Record<string, unknown> {
  recovery_required?: boolean;
  operation_ids?: string[];
  sync_pending?: boolean;
  message?: string;
  accepted_revision?: number | null;
}
let dueCursor = '';
const fields: Readonly<Record<string, string>> = { read: 'is_read', star: 'is_starred', move: 'folder' };
function fail(message: Message, status = 409) { return refusalError(message, { status }); }
function remoteEligible(email: EmailRow) {
  return email.sync_mode === 'sync' && !email.is_draft && !email.is_legacy && !email.remote_missing
    && (!email.filing_account_id || email.filing_account_id === email.mail_account_id);
}
function verifiedIdentity(email: EmailRow) {
  return typeof email.remote_folder === 'string' && email.remote_folder.length > 0
    && [email.remote_uid, email.remote_uidvalidity].every(v => /^\d+$/.test(String(v)) && Number(v) >= 1 && Number(v) <= 4294967295);
}
// No provider identity was ever recorded: UniHub's own Sent copy, or mail kept
// from before the account switched to Sync. The 0.13 backfill treats these as
// local-only archives; Sync never links them, so there is nothing to change on
// the provider.
function unlinkedIdentity(email: EmailRow) {
  return email.remote_folder == null && email.remote_uid == null && email.remote_uidvalidity == null;
}
// Remote-eligible items whose change cannot go to the provider: a partial or
// invalid identity, or an empty one although an occurrence still links the item.
async function unverifiable(cx: SqlExecutor, userId: string, emails: EmailRow[]) {
  const local = new Set(), damaged = [];
  for (const email of emails) {
    if (!remoteEligible(email) || Number(email.is_active) === 0 || verifiedIdentity(email)) continue;
    if (unlinkedIdentity(email)) {
      const [linked] = await cx.execute<RowDataPacket[]>(`SELECT id FROM mail_remote_occurrences WHERE user_id=? AND mail_account_id=? AND email_id=?
        AND presence IN ('present','quarantined') LIMIT 1`, [userId, email.mail_account_id, email.id]);
      if (!linked.length) { local.add(email.id); continue; }
    }
    damaged.push(email.id);
  }
  return { local, damaged };
}
function keyCheck(key: unknown) {
  if (key === undefined || key === null) return null;
  if (typeof key !== 'string' || !repository.CLIENT_KEY_PATTERN.test(key)) throw fail('Invalid Idempotency-Key', 400);
  return key;
}
function canonicalRequest(ids: string[], changes: Record<string, unknown>) {
  const clean: Record<string, string | number> = {};
  for (const action of Object.keys(changes).sort()) {
    if (!fields[action]) throw fail('Unsupported mail change', 400);
    clean[action] = action === 'move' ? String(changes[action]) : Number(Boolean(changes[action]));
  }
  if (!Object.keys(clean).length) throw fail('No mail change requested', 400);
  return crypto.createHash('sha256').update(JSON.stringify({ ids: [...ids].sort(), changes: clean })).digest('hex');
}
function receiptResponse(saved: unknown): ReceiptResponse {
  const value = (typeof saved === 'string' ? JSON.parse(saved) : saved) as ReceiptResponse;
  return value?.recovery_required ? { ...value, sync_pending: false,
    message: 'Recovered command requires provider revalidation; no mutation was replayed' } : value;
}
// Claims the Idempotency-Key or replays its committed response; the HTTP error
// for a key reused with another payload stays the same as before.
async function claimReceipt(input: Parameters<typeof repository.recordReceipt>[0], cx: SqlExecutor) {
  try { return await repository.recordReceipt(input, cx); }
  catch (error) {
    if ((error as ApiError).code === 'IDEMPOTENCY_KEY_REUSED') throw fail('Idempotency-Key already used for a different request');
    throw error;
  }
}
// Caller holds email row locks and a transaction. Never delete an accepted intent.
// An accepted intent's active job, whatever its kind (enqueueJob finds it
// under its row lock, also when recovery made it an outcome check while this
// request waited), or a new one of the kind the due scan would queue for the
// intent as it is now (`op` was read under its row lock).
async function intentJob(cx: SqlExecutor, userId: string, op: OperationRow) {
  return admitIntentJob(cx, userId, op, op.state === 'reconciling' && op.action === 'move' ? 'reconcile' : 'operation');
}
// The job a person's request admits for an accepted intent: its active one
// (enqueueJob), or a new one.
async function admitIntentJob(cx: SqlExecutor, userId: string, op: Pick<OperationRow, 'id' | 'mail_account_id'>, kind: 'operation' | 'reconcile') {
  const job = await runtime.enqueueJob({ userId, accountId: op.mail_account_id, operationId: op.id, kind, priority: 0, foreground: true }, cx);
  // Paused by background sync being off, not by a pause of the account: due
  // now, as the due scan would make it once background sync is on.
  if (job.state === 'paused') await cx.execute(`UPDATE mail_engine_jobs j LEFT JOIN mail_engine_accounts a ON a.mail_account_id=j.mail_account_id
    SET j.state='queued', j.due_at=UTC_TIMESTAMP() WHERE j.id=? AND j.user_id=? AND j.state='paused' AND a.paused_reason IS NULL`, [job.id, userId]);
  return job;
}
// A message on its way out of there (an Undo the server has not confirmed) is not in it.
const isInTrash = (email: EmailRow, trash?: Map<string, string>) => {
  const folder = trash?.get(email.mail_account_id) ?? 'trash';
  return email.folder === folder && (email.moving_to ?? folder) === folder;
};
async function queueChanges(cx: SqlExecutor, userId: string, emails: EmailRow[], changes: Record<string, unknown>, options: MutationOptions = {}) {
  const accounts = new Set<string>(), operationIds = options.operationIds || [], revisions = options.revisions || [];
  const { local, damaged } = await unverifiable(cx, userId, emails);
  // One request is one transaction: refuse it whole and say how many items block it.
  if (damaged.length) throw fail(damaged.length === 1
    ? 'This message\'s link to the mail server is damaged, so it cannot be changed on the server.'
    : msg`${damaged.length} selected messages have a damaged link to the mail server, so they cannot be changed on the server.`);
  for (const email of emails) {
    for (const [action, value] of Object.entries(changes)) {
      if (!fields[action]) throw fail('Unsupported mail change', 400);
      if (!remoteEligible(email) || Number(email.is_active) === 0 || local.has(email.id)) {
        await cx.execute(`UPDATE emails SET ${fields[action]}=? WHERE id=? AND user_id=?`, [value as ExecuteValues, email.id, userId]);
        continue;
      }
      let target = action === 'move' ? String(value) : Number(Boolean(value)).toString(), targetFolder = null;
      if (action === 'move') {
        targetFolder = (value === 'trash' && options.trash?.get(email.mail_account_id)) || String(value);
        const [mappings] = await cx.execute<RowDataPacket[]>(`SELECT b.remote_name, EXISTS(SELECT 1 FROM mail_remote_mailboxes m
            WHERE m.user_id=f.user_id AND m.mail_account_id=b.mail_account_id AND BINARY m.remote_name=BINARY b.remote_name AND m.state='missing') AS gone
          FROM mail_folder_remote_boxes b JOIN mail_folders f ON f.id=b.folder_id
          WHERE f.user_id=? AND f.slug=? AND b.mail_account_id=?`, [userId, targetFolder, email.mail_account_id]);
        if (mappings.length !== 1) {
          const [[wanted]] = await cx.execute<RowDataPacket[]>(`SELECT a.email_address, f.display_name FROM mail_accounts a
            LEFT JOIN mail_folders f ON f.user_id=a.user_id AND f.slug=? WHERE a.id=? AND a.user_id=?`, [value as ExecuteValues, email.mail_account_id, userId]);
          throw fail(msg`The mail server of ${wanted?.email_address} has no folder "${wanted?.display_name ?? value}". Create it there, sync the account and try again.`);
        }
        // A move into a folder deleted on the server would only fail there.
        if (Number(mappings[0].gone)) throw fail('This folder no longer exists on the mail server.');
        target = mappings[0].remote_name;
        if (targetFolder !== value && isInTrash(email, options.trash)) {
          // Of several, the others still go there.
          if (emails.some(other => !isInTrash(other, options.trash))) continue;
          throw fail(msg`This message is already in "${target}", the folder for deleted mail on its mail server. UniHub cannot delete it for good there.`);
        }
      }
      const [oldRows] = await cx.execute<OperationRow[]>(`SELECT * FROM mail_writebacks WHERE user_id=? AND mail_account_id=? AND email_id=? AND action=?
        ORDER BY intent_revision DESC,created_at DESC,id DESC LIMIT 1 FOR UPDATE`, [userId, email.mail_account_id, email.id, action]);
      const old = oldRows[0];
      if (old && Number(old.is_current) && ACTIVE.includes(old.state)
        && old.target_value === target) {
        // The same change asked again is a fresh request too (a receipt
        // replay never gets here): the intent's own job, as it is or queued
        // again, gets the person's turn, also when a background retry holds it.
        const job = await intentJob(cx, userId, old);
        operationIds.push(old.id); revisions.push(Number(old.intent_revision)); accounts.add(email.mail_account_id);
        options.jobIds?.set(email.mail_account_id, [...options.jobIds.get(email.mail_account_id) || [], job.id]);
        continue;
      }
      const revision = Number(old?.intent_revision || 0) + 1;
      if (old && !Number.isSafeInteger(revision)) throw fail('Mail intent revision exhausted');
      if (old && Number(old.is_current)) {
        const pendingEffect = Number(old.dispatched) && old.state !== 'confirmed';
        await cx.execute(`UPDATE mail_writebacks SET is_current=FALSE,state=?,status=? WHERE id=? AND user_id=? AND mail_account_id=?`,
          [pendingEffect ? 'reconciling' : old.state === 'confirmed' ? 'confirmed' : 'superseded',
            pendingEffect ? 'pending' : old.state === 'confirmed' ? 'done' : 'done', old.id, userId, email.mail_account_id]);
      }
      let [[source]] = await cx.execute<RowDataPacket[]>(`SELECT o.id FROM mail_remote_occurrences o JOIN mail_remote_mailboxes b ON b.id=o.mailbox_id
        WHERE o.user_id=? AND o.mail_account_id=? AND o.email_id=? AND o.presence='present'
        AND BINARY b.remote_name=BINARY ? AND o.uidvalidity=? AND o.uid=? LIMIT 1`,
        [userId, email.mail_account_id, email.id, email.remote_folder, email.remote_uidvalidity, email.remote_uid]);
      if (!source) {
        // Moved or archived elsewhere since: act on a copy the server still has.
        const live = await repository.repointToLiveOccurrence({ userId, accountId: email.mail_account_id, emailId: email.id,
          from: { folder: email.remote_folder!, uid: email.remote_uid!, uidvalidity: email.remote_uidvalidity! } }, cx);
        if (live) {
          Object.assign(email, { remote_folder: live.folder, remote_uid: live.uid, remote_uidvalidity: live.uidvalidity });
          source = { id: live.occurrenceId } as RowDataPacket;
        }
      }
      const base = action === 'move' ? email.remote_folder : old && Number(old.dispatched) ? old.target_value : Number(Boolean(email[fields[action]])).toString();
      const id = crypto.randomUUID();
      await cx.execute(`INSERT INTO mail_writebacks
        (id,user_id,mail_account_id,email_id,action,target_value,base_value,target_folder,remote_folder,remote_uid,remote_uidvalidity,
          status,state,is_current,intent_revision,client_key,source_occurrence_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending','queued',TRUE,?,?,?)`,
      [id, userId, email.mail_account_id, email.id, action, target, base, targetFolder, email.remote_folder,
        email.remote_uid, email.remote_uidvalidity, revision, options.idempotencyKey || null, source?.id || null]);
      const job = await runtime.enqueueJob({ userId, accountId: email.mail_account_id, operationId: id, kind: 'operation', priority: 0,
        foreground: Number(email.is_active) === 1 }, cx);
      operationIds.push(id); revisions.push(revision); accounts.add(email.mail_account_id);
      options.jobIds?.set(email.mail_account_id, [...options.jobIds.get(email.mail_account_id) || [], job.id]);
    }
  }
  return accounts;
}
// A move of the person's messages as one entry: to Trash it is binned; `from` is their folder when they share one.
async function recordMove(cx: SqlExecutor, userId: string, emails: readonly EmailRow[], to: string, extra: MutationOptions['activity'] = {}) {
  const moved = emails.filter(email => email.folder !== to);
  if (!moved.length) return;
  const from = new Set(moved.map(email => email.folder));
  await recordActivity({ module: 'mail', action: to === 'trash' ? 'binned' : 'moved', itemType: 'email', ownerId: userId, itemIds: moved.map(email => email.id),
    from: from.size === 1 ? String([...from][0]) : null, to, ...extra }, cx);
}
async function mutateMessages(userId: string, ids: string[], changes: Record<string, unknown>, validate: (cx: SqlExecutor, emails: EmailRow[]) => Promise<unknown> = async () => {}, options: MutationOptions = {}) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => typeof id !== 'string')) throw fail('Select between 1 and 500 messages.', 400);
  ids = [...new Set(ids)].sort();
  const key = keyCheck(options?.idempotencyKey);
  const requestHash = canonicalRequest(ids, changes);
  if (!await isModuleEnabled(userId, 'mail')) throw fail('Mail module is disabled');
  const trash = changes.move === 'trash' ? await ensureServerTrash(userId, ids) : undefined;
  let accounts = new Set<string>(), jobIds = new Map<string, string[]>(), replayed = false;
  const response = await repository.withTransaction(async cx => {
    accounts = new Set<string>(); jobIds = new Map(); replayed = false;
    if (key) {
      const receipt = await claimReceipt({ userId, clientKey: key, requestHash, response: { pending: true } }, cx);
      if (receipt.replayed) { replayed = true; return receiptResponse(receipt.response); }
    }
    const placeholders = ids.map(() => '?').join(',');
    const [emails] = await cx.execute<EmailRow[]>(`SELECT emails.*,a.sync_mode,a.is_active FROM emails
      LEFT JOIN mail_accounts a ON a.id=emails.mail_account_id AND a.user_id=emails.user_id
      WHERE emails.id IN (${placeholders}) AND emails.user_id=? ORDER BY emails.id FOR UPDATE`, [...ids, userId]);
    if (emails.length !== ids.length) throw fail('Some selected emails are unavailable', 404);
    // Read after the locks: a subquery in the locking read would open the snapshot before the later rows are locked.
    if (trash?.size) {
      const [moves] = await cx.execute<EmailRow[]>(`SELECT emails.id,${pendingMoveSql} AS moving_to FROM emails WHERE emails.id IN (${placeholders})`, ids);
      for (const email of emails) email.moving_to = moves.find(move => move.id === email.id)?.moving_to;
    }
    if (!await canRunModule(userId, 'mail', { executor: cx })) throw fail('Mail is paused');
    await validate(cx, emails);
    const operationIds: string[] = [], revisions: number[] = [];
    accounts = await queueChanges(cx, userId, emails, changes, { idempotencyKey: key, operationIds, revisions, jobIds, trash });
    if (changes.move !== undefined) await recordMove(cx, userId, trash ? emails.filter(email => !isInTrash(email, trash)) : emails, String(changes.move), options.activity);
    const result = { message: accounts.size ? 'Provider changes queued' : 'Messages updated', sync_pending: accounts.size > 0,
      operation_ids: operationIds, accepted_revision: revisions.length ? Math.max(...revisions) : null };
    if (key) await repository.finishReceipt({ userId, clientKey: key, requestHash, response: result }, cx);
    return result;
  }, db);
  if (replayed) return response;
  // Other open tabs and devices of this user refresh their lists and changes.
  const onlyAccount = accounts.size === 1 ? [...accounts][0] : null;
  publishMailChanged(userId, onlyAccount, 'local');
  if (response.operation_ids?.length) publishMailOperation(userId, { accountId: onlyAccount,
    operationIds: response.operation_ids, state: 'accepted' });
  for (const accountId of accounts) runOperationsSoon(accountId, { foregroundJobIds: jobIds.get(accountId) || [] });
  return response;
}
async function getOperationReceipt(userId: string, key: string) {
  keyCheck(key);
  if (!key) throw fail('Idempotency-Key required', 400);
  const receipt = await repository.getReceipt({ userId, clientKey: key });
  if (!receipt) return { found: false, response: null, operations: [] };
  const response = receiptResponse(receipt.response_json);
  if (!response?.operation_ids?.length) return { found: true, response, operations: [] };
  const [ops] = await db.execute<OperationRow[]>(`SELECT id,email_id,action,target_value,status,state,is_current,intent_revision,dispatched,attempts,error,available_at,created_at,updated_at
    FROM mail_writebacks WHERE user_id=? AND id IN (${response.operation_ids.map(() => '?').join(',')}) ORDER BY created_at,id`,
    [userId, ...response.operation_ids]);
  return { found: true, response, operations: ops.map(projectOperation) };
}
// can_retry/can_cancel/can_accept_server_state come from the state registry,
// which mirrors the WHERE clauses of retryWriteback/cancelWriteback/acceptServerState.
function projectOperation(op: OperationRow) {
  return { ...op, is_current: Boolean(Number(op.is_current)), can_retry: canRetry(op), can_cancel: canCancel(op),
    can_accept_server_state: canAcceptServerState(op), retry_action: dispatchedMove(op) ? 'check_outcome' : 'retry',
    reason: operationReason(op.error) };
}
async function listWritebacks(userId: string, { accountId = null, includeHistory = false, limit = 100 }: { accountId?: string | null; includeHistory?: boolean; limit?: number | string } = {}) {
  limit = String(Math.floor(Math.min(200, Math.max(1, Number(limit) || 100))));
  const [ops] = await db.execute<OperationRow[]>(`SELECT id,email_id,action,target_value,target_folder,status,state,is_current,intent_revision,
    attempts,error,available_at,created_at,updated_at,dispatched FROM mail_writebacks
    WHERE user_id=? ${accountId ? 'AND mail_account_id=?' : ''}
      ${includeHistory ? '' : `AND (is_current=TRUE OR state IN (${sqlList(UNPROVEN)}))`}
    ORDER BY created_at DESC,id DESC LIMIT ?`, accountId ? [userId, accountId, limit] : [userId, limit]);
  return { operations: ops.map(projectOperation) };
}
async function cancelWriteback(userId: string, id: string) {
  // Row lock arbitrates with beginDispatch: once dispatched=TRUE commits, only
  // a stopped flag (needs_attention) may still be discarded.
  const [result] = await db.execute<ResultSetHeader>(`UPDATE mail_writebacks SET state='cancelled',status='done',is_current=FALSE,error=NULL
    WHERE id=? AND user_id=? AND ((dispatched=FALSE AND state IN (${CANCELLABLE.map(() => '?').join(',')}))
      OR (dispatched=TRUE AND action IN ('read','star') AND state='needs_attention'))`, [id, userId, ...CANCELLABLE]);
  if (!result.affectedRows) {
    const [[op]] = await db.execute<OperationRow[]>('SELECT id FROM mail_writebacks WHERE id=? AND user_id=?', [id, userId]);
    throw fail(op ? 'This change may already be at the provider; check its outcome instead' : 'Change not found', op ? 409 : 404);
  }
  publishMailOperation(userId, { operationIds: [id], state: 'cancelled' });
  return { message: 'Change discarded' };
}
// A sent MOVE whose bounded check could not prove its outcome stops being
// tracked: no provider write, the attempts and evidence stay, and it becomes
// terminal (superseded by the provider's state) so it no longer blocks purge or
// a newer move. A manual sync then files the message wherever it really is.
async function acceptServerState(userId: string, id: string) {
  const cx = await db.getConnection(); let op;
  try {
    await cx.beginTransaction();
    [[op]] = await cx.execute<OperationRow[]>('SELECT id,mail_account_id,action,dispatched,state FROM mail_writebacks WHERE id=? AND user_id=? FOR UPDATE', [id, userId]);
    if (!op) throw fail('Change not found', 404);
    const [result] = canAcceptServerState(op) ? await cx.execute<ResultSetHeader>(`UPDATE mail_writebacks SET state='superseded',status='done',
      is_current=FALSE,error=NULL,evidence_json=JSON_SET(COALESCE(evidence_json,JSON_OBJECT()),'$.reason','user_accepted_server_state')
      WHERE id=? AND user_id=? AND mail_account_id=? AND action='move' AND dispatched=TRUE AND state='needs_attention'`,
    [id, userId, op.mail_account_id]) : [{ affectedRows: 0 }];
    if (!result.affectedRows) throw fail('Only a sent folder move with an unconfirmed outcome can follow the server state');
    await cx.commit();
  } catch (error) { await cx.rollback(); throw error; }
  finally { cx.release(); }
  publishMailOperation(userId, { accountId: op.mail_account_id, operationIds: [id], state: 'superseded' });
  const [[account]] = await db.execute<RowDataPacket[]>('SELECT is_active,disconnected_at FROM mail_accounts WHERE id=? AND user_id=?',
    [op.mail_account_id, userId]);
  let syncQueued = false;
  if (account && Number(account.is_active) && !account.disconnected_at) {
    // Resolution is committed; a failed enqueue leaves the next sync to do this.
    try { await (require('./mail') as typeof import('./mail')).scheduleMailAccountSync(op.mail_account_id); syncQueued = true; }
    catch (error) { console.error('[MAIL WRITEBACK] Sync after accepting server state failed:', (error as ApiError).code || 'unavailable'); }
  }
  return { message: syncQueued ? 'UniHub stopped tracking this move and is syncing from the server'
    : 'UniHub stopped tracking this move; the next sync follows the server', sync_queued: syncQueued };
}
async function cancelForAccount(cx: SqlExecutor, accountId: string, userId: string, { leavingSync = false } = {}) {
  // Disconnect/settings pause does not erase an accepted or uncertain provider effect.
  await cx.execute(`UPDATE mail_writebacks SET state='reconciling',status='pending',error='Account paused; check provider after reconnect'
    WHERE mail_account_id=? AND user_id=? AND dispatched=TRUE AND state IN (${sqlStates('executing', 'verifying', 'retry_wait')})`, [accountId, userId]);
  if (!leavingSync) return;
  // Download mode never talks back to the server, so changes that were never
  // sent stay local: apply them to the copy here instead of leaving them pending.
  const [ops] = await cx.execute<OperationRow[]>(`SELECT * FROM mail_writebacks WHERE mail_account_id=? AND user_id=? AND is_current=TRUE
    AND dispatched=FALSE AND state IN (${sqlList(WAITING)}) ORDER BY intent_revision,created_at,id`, [accountId, userId]);
  for (const op of ops) {
    const value = op.action === 'move' ? op.target_folder : Number(op.target_value === '1');
    if (fields[op.action] && value !== null && value !== undefined)
      await cx.execute(`UPDATE emails SET ${fields[op.action]}=? WHERE id=? AND user_id=?`, [value, op.email_id, userId]);
    await cx.execute(`UPDATE mail_writebacks SET state='superseded',status='done',is_current=FALSE,error=NULL WHERE id=? AND user_id=?`, [op.id, userId]);
  }
}
// Operation and reconcile jobs run on the durable mail scheduler
// (runDurableMutationJob in mail-durable-jobs.ts). This only starts them
// without waiting for its next poll; the HTTP response never waits for a read
// job to yield. foregroundJobIds: the jobs the person's own change queued.
function runOperationsSoon(accountId: string, options?: { foregroundJobIds: string[] }) {
  setImmediate(() => (require('./mail') as typeof import('./mail')).runMailOperationsNow(accountId, options)
    .catch(error => console.error('[MAIL WRITEBACK] Could not start provider changes:', (error as ApiError).code || 'unavailable')));
}
async function runDueWritebacks() {
  // Only rows processDueOperations can act on. Whatever an executor path does
  // (including a failed connect), an operation whose last job ended recently
  // waits an exponential interval in its job count, never a 1s login loop.
  const dueSql = `SELECT w.id,w.user_id,w.mail_account_id,w.state,w.action FROM mail_writebacks w
    JOIN mail_accounts a ON a.id=w.mail_account_id AND a.user_id=w.user_id
    WHERE ((w.is_current=TRUE AND w.state IN (${sqlList(WAITING)}))
        OR (w.dispatched=TRUE AND w.state IN (${sqlList(UNRESOLVED)})))
      AND w.available_at<=UTC_TIMESTAMP()
      AND a.is_active=TRUE AND a.disconnected_at IS NULL AND a.sync_mode='sync' AND w.mail_account_id>?
      AND NOT EXISTS (SELECT 1 FROM mail_engine_jobs j WHERE j.operation_id=w.id AND j.user_id=w.user_id
        AND j.completed_at>DATE_SUB(UTC_TIMESTAMP(), INTERVAL LEAST(3600,15*POW(2,LEAST(8,
          (SELECT COUNT(*) FROM mail_engine_jobs c WHERE c.operation_id=w.id AND c.user_id=w.user_id)-1))) SECOND))
    ORDER BY w.mail_account_id,w.created_at LIMIT 20`;
  let [rows] = await db.execute<RowDataPacket[]>(dueSql, [dueCursor]);
  if (!rows.length && dueCursor) { dueCursor = ''; [rows] = await db.execute<RowDataPacket[]>(dueSql, [dueCursor]); }
  const enqueuedAccounts = new Set<string>();
  for (const row of rows) {
    dueCursor = row.mail_account_id;
    try {
      if (!await isModuleBackgroundEnabled(row.user_id, 'mail')) continue;
      if (row.state === 'reconciling' && row.action === 'move') {
        // Exactly one bounded, nonmutating outcome check. It reaches confirmed
        // on direct evidence or needs_attention, never a perpetual sync loop.
        await runtime.enqueueJob({ userId: row.user_id, accountId: row.mail_account_id,
          operationId: row.id, kind: 'reconcile', priority: 0 });
      } else {
        // Plain read first: a locking multi-table UPDATE every second contends
        // with claims and heartbeats on the same job and account rows.
        const [paused] = await db.execute<RowDataPacket[]>(`SELECT j.id FROM mail_engine_jobs j JOIN mail_engine_accounts a ON a.mail_account_id=j.mail_account_id
          WHERE j.operation_id=? AND j.user_id=? AND j.mail_account_id=? AND j.state='paused' AND a.user_id=? AND a.paused_reason IS NULL`,
        [row.id, row.user_id, row.mail_account_id, row.user_id]);
        for (const job of paused) await db.execute(`UPDATE mail_engine_jobs SET state='queued',due_at=UTC_TIMESTAMP()
          WHERE id=? AND user_id=? AND state='paused'`, [job.id, row.user_id]);
        await runtime.enqueueJob({ userId: row.user_id, accountId: row.mail_account_id,
          operationId: row.id, kind: 'operation', priority: 0 });
      }
      enqueuedAccounts.add(row.mail_account_id);
    } catch (error) {
      // One contended row must not abort the pass; the row is due again next second.
      if (!(require('./mail-engine/repository') as typeof import('./mail-engine/repository')).isDeadlock(error)) throw error;
    }
  }
  for (const accountId of enqueuedAccounts) runOperationsSoon(accountId);
  return rows.length;
}
async function retryWriteback(userId: string, id: string) {
  const [[op]] = await db.execute<OperationRow[]>('SELECT * FROM mail_writebacks WHERE id = ? AND user_id = ?', [id, userId]);
  if (!op) throw fail('Change not found', 404);
  if (op.action === 'move' && Number(op.dispatched)) {
    await db.execute(`UPDATE mail_writebacks SET state='reconciling',status='pending',available_at=UTC_TIMESTAMP()
      WHERE id=? AND user_id=? AND state IN (${sqlList(MOVE_RECHECK)})`, [id, userId]);
    const job = await admitIntentJob(db, userId, op, 'reconcile');
    runOperationsSoon(op.mail_account_id, { foregroundJobIds: [job.id] });
    publishMailOperation(userId, { accountId: op.mail_account_id, operationIds: [id], state: 'reconciling' });
    // No provider mutation. The bounded outcome checker takes this ID.
    return { message: 'Move outcome check queued', retry_action: 'check_outcome' };
  }
  if (!await requeue(userId, op)) throw fail('This change cannot be safely retried; check provider outcome.');
  const job = await admitIntentJob(db, userId, op, 'operation');
  runOperationsSoon(op.mail_account_id, { foregroundJobIds: [job.id] });
  publishMailOperation(userId, { accountId: op.mail_account_id, operationIds: [id], state: 'queued' });
  return { message: 'Retry queued', retry_action: 'retry' };
}
// User retry gives a fresh bounded attempt budget. A stopped dispatched flag is
// idempotent: clearing dispatch sends it back through the executor, which reads
// provider state first and only writes if the bit still differs. An address made
// stale by a mailbox reset or a confirmed move is rebased onto the item's
// currently verified occurrence, as applyMove does; otherwise it stays as-is and
// the executor marks attention again without writing.
async function requeue(userId: string, op: OperationRow) {
  const cx = await db.getConnection();
  try {
    await cx.beginTransaction();
    const [[row]] = await cx.execute<OperationRow[]>('SELECT * FROM mail_writebacks WHERE id=? AND user_id=? FOR UPDATE', [op.id, userId]);
    if (!row || dispatchedMove(row) || !canRetry(row)) { await cx.rollback(); return false; }
    const [[email]] = await cx.execute<RowDataPacket[]>(`SELECT e.remote_folder,e.remote_uid,e.remote_uidvalidity,a.sync_mode FROM emails e
      JOIN mail_accounts a ON a.id=e.mail_account_id AND a.user_id=e.user_id
      WHERE e.id=? AND e.user_id=? AND e.mail_account_id=? FOR UPDATE`, [row.email_id, userId, row.mail_account_id]);
    if (email?.remote_folder) {
      let [[occ]] = await cx.execute<RowDataPacket[]>(`SELECT o.id FROM mail_remote_occurrences o JOIN mail_remote_mailboxes m ON m.id=o.mailbox_id
        AND m.user_id=o.user_id AND m.mail_account_id=o.mail_account_id AND m.state='active' AND m.uidvalidity=o.uidvalidity
        WHERE o.email_id=? AND o.user_id=? AND o.mail_account_id=? AND o.presence='present'
        AND BINARY m.remote_name=BINARY ? AND o.uid=? AND o.uidvalidity=? LIMIT 1`,
      [row.email_id, userId, row.mail_account_id, email.remote_folder, email.remote_uid, email.remote_uidvalidity]);
      // Only Sync follows the server; in Download mode the folder is the user's own.
      if (!occ && email.sync_mode === 'sync') {
        // The stored copy is gone; retry on a copy the server still has.
        const live = await repository.repointToLiveOccurrence({ userId, accountId: row.mail_account_id, emailId: row.email_id,
          from: { folder: email.remote_folder, uid: email.remote_uid, uidvalidity: email.remote_uidvalidity } }, cx);
        if (live) {
          Object.assign(email, { remote_folder: live.folder, remote_uid: live.uid, remote_uidvalidity: live.uidvalidity });
          occ = { id: live.occurrenceId } as RowDataPacket;
        }
      }
      if (occ && (email.remote_folder !== row.remote_folder || String(email.remote_uid) !== String(row.remote_uid)
        || String(email.remote_uidvalidity) !== String(row.remote_uidvalidity)))
        await cx.execute(`UPDATE mail_writebacks SET remote_folder=?,remote_uid=?,remote_uidvalidity=?,source_occurrence_id=?
          WHERE id=? AND user_id=? AND mail_account_id=?`,
        [email.remote_folder, email.remote_uid, email.remote_uidvalidity, occ.id, row.id, userId, row.mail_account_id]);
    }
    await cx.execute(`UPDATE mail_writebacks SET state='queued',status='pending',error=NULL,dispatched=FALSE,attempts=0,
      available_at=UTC_TIMESTAMP() WHERE id=? AND user_id=? AND mail_account_id=?`, [row.id, userId, row.mail_account_id]);
    await cx.commit(); return true;
  } catch (error) { await cx.rollback(); throw error; }
  finally { cx.release(); }
}
export {
  mutateMessages,
  queueChanges,
  runDueWritebacks,
  retryWriteback,
  acceptServerState,
  cancelForAccount,
  cancelWriteback,
  getOperationReceipt,
  listWritebacks,
  remoteEligible,
  verifiedIdentity,
  unlinkedIdentity,
  keyCheck,
  canonicalRequest,
};
