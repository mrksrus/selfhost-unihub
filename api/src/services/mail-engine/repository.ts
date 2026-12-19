import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { SqlExecutor } from '../../types';
import type { EngineExecutor, MailboxInput, OccurrenceInput, CursorInput, MailboxMetadata, RemoteMailbox, RemoteOccurrence, MailCursor } from '../../types/mail-engine';

import { randomUUID } from 'node:crypto';
import { db } from '../../state';
import * as transactions from '../transactions';
import { assertUid32, assertDecimal64 } from './repository-identity';
import { OPERATION_REASONS, UNPROVEN, sqlStates } from './operation-states';
import { sqlList } from './job-kinds';

interface ReceiptInput { userId: string; clientKey: string; requestHash: string; response: unknown }
const STREAMS = new Set(['recent', 'history', 'flags', 'presence', 'bodies']);
const requireId = (v: unknown, label: string) => { if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${label} required`); return v; };
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
// The shared helper is re-exported through a local binding so repository.withTransaction
// stays a plain property that mail callers and test doubles can replace.
const { withTransaction, isDeadlock } = transactions;
async function ownAccount(cx: SqlExecutor, userId: string, accountId: string, lock = false) {
  requireId(userId, 'userId'); requireId(accountId, 'accountId');
  const [rows] = await cx.execute<RowDataPacket[]>(`SELECT id FROM mail_accounts WHERE id = ? AND user_id = ?${lock ? ' FOR UPDATE' : ''}`, [accountId, userId]);
  if (!rows.length) throw fail('MAIL_ACCOUNT_NOT_OWNED', 'Mail account not found');
}
async function ownMailbox(cx: SqlExecutor, userId: string, accountId: string, mailboxId: string, lock = false) {
  requireId(mailboxId, 'mailboxId');
  const [rows] = await cx.execute<(RowDataPacket & RemoteMailbox)[]>(`SELECT * FROM mail_remote_mailboxes WHERE id = ? AND user_id = ? AND mail_account_id = ?${lock ? ' FOR UPDATE' : ''}`, [mailboxId, userId, accountId]);
  if (!rows.length) throw fail('MAILBOX_NOT_OWNED', 'Remote mailbox not found');
  return rows[0];
}
function pathName(name: unknown) {
  if (typeof name !== 'string' || !name || name.length > 255 || name.includes('\0')) throw new TypeError('Invalid remote mailbox path');
  return /^[iI][nN][bB][oO][xX]$/.test(name) ? 'INBOX' : name;
}
async function ensureMailbox({ userId, accountId, folderName, epoch = null, metadata = {} }: { userId: string; accountId: string; folderName: string; epoch?: string | number | bigint | null; metadata?: MailboxMetadata }, executor: EngineExecutor = db): Promise<RowDataPacket & RemoteMailbox> {
  if (typeof executor.getConnection === 'function') return withTransaction(cx => ensureMailbox({ userId, accountId, folderName, epoch, metadata }, cx), executor as Pick<Pool, 'getConnection'>);
  const cx = executor, name = pathName(folderName);
  if (epoch !== null) epoch = assertUid32(epoch);
  await ownAccount(cx, userId, accountId, true);
  const [present] = await cx.execute<(RowDataPacket & RemoteMailbox)[]>('SELECT * FROM mail_remote_mailboxes WHERE mail_account_id = ? AND remote_name = ? FOR UPDATE', [accountId, name]);
  const mailbox = present[0];
  if (!mailbox) {
    const id = randomUUID();
    await cx.execute(`INSERT INTO mail_remote_mailboxes (id,user_id,mail_account_id,remote_name,uidvalidity,delimiter,special_use,provider_mailbox_id)
      VALUES (?,?,?,?,?,?,?,?)`, [id, userId, accountId, name, epoch, metadata.delimiter ?? null, metadata.specialUse ?? null, metadata.providerMailboxId ?? null]);
    const [rows] = await cx.execute<(RowDataPacket & RemoteMailbox)[]>('SELECT * FROM mail_remote_mailboxes WHERE id = ?', [id]);
    return rows[0];
  }
  if (mailbox.user_id !== userId) throw fail('MAILBOX_OWNER_CONFLICT', 'Mailbox owner mismatch');
  // Another MAILBOXID (OBJECTID) under the same name is another mailbox, also
  // with an unchanged UIDVALIDITY, which may then give out the same UIDs again.
  // A new UIDVALIDITY separates occurrences by the key's UIDVALIDITY; here the
  // other part of that key does it: the predecessor's occurrences, present or
  // not, move to a mailbox row of their own (kept, quarantined, under a name
  // no server can send), so no UID of the new mailbox ever binds to them. The
  // live row keeps its id for the name; its cursors and accepted changes are
  // reset as for a new UIDVALIDITY before the new id is stored.
  const replacedId = epoch !== null && metadata.allowEpochChange !== false && !!metadata.providerMailboxId && !!mailbox.provider_mailbox_id
    && metadata.providerMailboxId !== mailbox.provider_mailbox_id;
  if (replacedId && mailbox.uidvalidity !== null) {
    const predecessor = randomUUID();
    await cx.execute(`INSERT INTO mail_remote_mailboxes (id,user_id,mail_account_id,remote_name,uidvalidity,delimiter,special_use,provider_mailbox_id,state)
      VALUES (?,?,?,?,?,?,NULL,?,'quarantined')`,
    [predecessor, userId, accountId, `${name.slice(0, 200)}\0replaced ${predecessor}`, mailbox.uidvalidity, mailbox.delimiter ?? null, mailbox.provider_mailbox_id]);
    // quarantine_reason is set first: MariaDB assigns left to right, so it still sees the old presence.
    await cx.execute(`UPDATE mail_remote_occurrences SET mailbox_id = ?,
        quarantine_reason = IF(presence = 'present', 'epoch_changed', quarantine_reason), presence = IF(presence = 'present', 'quarantined', presence)
      WHERE mailbox_id = ? AND user_id = ? AND mail_account_id = ?`, [predecessor, mailbox.id, userId, accountId]);
  }
  if (epoch !== null && mailbox.uidvalidity !== null && (Number(mailbox.uidvalidity) !== epoch || replacedId)) {
    if (metadata.allowEpochChange === false) return mailbox; // legacy backfill cannot establish live epoch
    await cx.execute("UPDATE mail_remote_occurrences SET presence = 'quarantined', quarantine_reason = 'epoch_changed' WHERE mailbox_id = ? AND presence = 'present'", [mailbox.id]);
    await cx.execute('DELETE FROM mail_engine_cursors WHERE mailbox_id = ?', [mailbox.id]);
    // Old addresses may have been reused; never dispatch accepted work on them.
    // Only a dispatched effect needs a provider outcome check. Undispatched
    // intents are kept but need a user retry (rebased after sync) or discard.
    // A replaced id makes every address in the old mailbox stale, whatever its UIDVALIDITY.
    const stale = `user_id = ? AND mail_account_id = ? AND (BINARY remote_folder = BINARY ?
        OR (? = 'INBOX' AND remote_folder REGEXP '^[iI][nN][bB][oO][xX]$')) AND (? OR remote_uidvalidity <> ?)
        AND state IN (${sqlStates('queued', 'executing', 'verifying', 'retry_wait')})`;
    // Keep recorded COPYUID/UID mapping evidence; the outcome check needs it.
    await cx.execute(`UPDATE mail_writebacks SET state = 'reconciling', status = 'pending',
      evidence_json = JSON_SET(COALESCE(evidence_json, JSON_OBJECT()), '$.reason', 'epoch_changed')
      WHERE dispatched = TRUE AND ${stale}`, [userId, accountId, name, name, replacedId, epoch]);
    await cx.execute(`UPDATE mail_writebacks SET state = 'needs_attention', status = 'conflict',
      error = '${OPERATION_REASONS.mailbox_reset}', evidence_json = JSON_OBJECT('reason','epoch_changed')
      WHERE dispatched = FALSE AND ${stale}`, [userId, accountId, name, name, replacedId, epoch]);
    // A MOVE into this mailbox whose COPYUID names a UID of the old generation:
    // that UID may now be another message, so the mapping no longer associates
    // or settles anything (sync.ts mappedMoveFor, operations.ts reconcileMoveOutcome
    // accept only 'valid'). It is kept as evidence; the outcome stays unproven.
    await cx.execute(`UPDATE mail_writebacks SET evidence_json = JSON_SET(evidence_json, '$.mappingStatus', 'destination_reset',
        '$.destinationReset', JSON_OBJECT('uidvalidity', ?, 'mailboxId', ?))
      WHERE user_id = ? AND mail_account_id = ? AND action = 'move' AND dispatched = TRUE
        AND (BINARY target_value = BINARY ? OR (? = 'INBOX' AND target_value REGEXP '^[iI][nN][bB][oO][xX]$'))
        AND state IN (${sqlList(UNPROVEN)}) AND JSON_VALUE(evidence_json, '$.mappingStatus') = 'valid'
        AND CAST(JSON_VALUE(evidence_json, '$.mapping.uidvalidity') AS UNSIGNED) = ?`,
    [String(mailbox.uidvalidity), mailbox.provider_mailbox_id ?? null, userId, accountId, name, name, mailbox.uidvalidity]);
    await cx.execute(`UPDATE mail_remote_mailboxes SET uidvalidity = ?, state = 'active', epoch_revision = epoch_revision + 1 WHERE id = ?`, [epoch, mailbox.id]);
  } else if (epoch !== null && mailbox.uidvalidity === null) {
    await cx.execute("UPDATE mail_remote_mailboxes SET uidvalidity = ?, state = 'active', epoch_revision = epoch_revision + 1 WHERE id = ?", [epoch, mailbox.id]);
  } else if (epoch !== null && ['quarantined', 'missing'].includes(mailbox.state) && metadata.allowEpochChange !== false) {
    // Only a live SELECT (not a historical backfill) may lift mailbox quarantine
    // or bring back a folder the server had stopped listing.
    await cx.execute("UPDATE mail_remote_mailboxes SET state = 'active', epoch_revision = epoch_revision + 1 WHERE id = ?", [mailbox.id]);
  }
  if (metadata.delimiter !== undefined || metadata.specialUse !== undefined || metadata.providerMailboxId !== undefined) {
    await cx.execute('UPDATE mail_remote_mailboxes SET delimiter = COALESCE(?,delimiter), special_use = COALESCE(?,special_use), provider_mailbox_id = COALESCE(?,provider_mailbox_id) WHERE id = ?',
      [metadata.delimiter ?? null, metadata.specialUse ?? null, metadata.providerMailboxId ?? null, mailbox.id]);
  }
  const [rows] = await cx.execute<(RowDataPacket & RemoteMailbox)[]>('SELECT * FROM mail_remote_mailboxes WHERE id = ?', [mailbox.id]);
  return rows[0];
}
// Called after a complete, successful LIST. A mailbox the server no longer
// lists was deleted or renamed there: its occurrences stop counting as folder
// membership (views and policy join active mailboxes only), but nothing is
// deleted. ensureMailbox revives it if the folder is listed again.
async function retireUnlistedMailboxes({ userId, accountId, listed }: { userId: string; accountId: string; listed: string[] }, cx: SqlExecutor = db) {
  if (!listed.length) throw new TypeError('A complete folder listing is required');
  const names = new Set(listed.map(pathName));
  const [known] = await cx.execute<(RowDataPacket & RemoteMailbox)[]>(`SELECT id, remote_name FROM mail_remote_mailboxes
    WHERE user_id = ? AND mail_account_id = ? AND state = 'active'`, [userId, accountId]);
  const gone = known.filter(box => !names.has(box.remote_name));
  for (const box of gone)
    await cx.execute(`UPDATE mail_remote_mailboxes SET state = 'missing', epoch_revision = epoch_revision + 1
      WHERE id = ? AND user_id = ? AND mail_account_id = ? AND state = 'active'`, [box.id, userId, accountId]);
  return gone.length;
}
// The provider address UniHub acts on (emails.remote_*) must name a copy the
// server still has. When that copy is gone but the message is present in
// another active mailbox (moved or archived by another client; on Gmail a
// removed label), point the item at that copy, preferring a real folder over
// All Mail and then the copy seen most recently (an older copy may already be
// gone too, its folder just not re-checked yet). Only an item still holding
// the dead address is changed.
async function repointToLiveOccurrence({ userId, accountId, emailId, from }: { userId: string; accountId: string; emailId: string;
  from: { folder: string; uid: string | number | bigint; uidvalidity: string | number | bigint } }, cx: SqlExecutor = db) {
  const [[live]] = await cx.execute<RowDataPacket[]>(`SELECT o.id, m.remote_name, o.uid, o.uidvalidity, f.slug FROM mail_remote_occurrences o
    JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id AND m.user_id = o.user_id AND m.mail_account_id = o.mail_account_id
      AND m.state = 'active' AND m.uidvalidity = o.uidvalidity
    LEFT JOIN mail_folder_remote_boxes b ON b.mail_account_id = m.mail_account_id AND BINARY b.remote_name = BINARY m.remote_name
    LEFT JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = o.user_id
    WHERE o.email_id = ? AND o.user_id = ? AND o.mail_account_id = ? AND o.presence = 'present'
    ORDER BY (m.special_use <=> 'all'), o.observed_at DESC, m.remote_name, o.uid LIMIT 1`, [emailId, userId, accountId]);
  if (!live) return null;
  const [result] = await cx.execute<ResultSetHeader>(`UPDATE emails SET remote_folder = ?, remote_uid = ?, remote_uidvalidity = ?, folder = COALESCE(?, folder)
    WHERE id = ? AND user_id = ? AND mail_account_id = ? AND is_legacy = FALSE
      AND COALESCE(filing_account_id, mail_account_id) = mail_account_id
      AND BINARY remote_folder = BINARY ? AND remote_uid = ? AND remote_uidvalidity = ?`,
  [live.remote_name, live.uid, live.uidvalidity, live.slug ?? null, emailId, userId, accountId, from.folder, from.uid, from.uidvalidity]);
  return result.affectedRows === 1 ? { occurrenceId: live.id as string, folder: live.remote_name as string, uid: live.uid, uidvalidity: live.uidvalidity,
    slug: (live.slug ?? null) as string | null } : null;
}
async function getOccurrence({ userId, accountId, mailboxId, epoch, uid }: OccurrenceInput, executor: SqlExecutor = db) {
  epoch = assertUid32(epoch); uid = assertUid32(uid);
  const [rows] = await executor.execute<(RowDataPacket & RemoteOccurrence)[]>(`SELECT o.* FROM mail_remote_occurrences o
    JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id AND m.user_id = o.user_id AND m.mail_account_id = o.mail_account_id
    WHERE o.user_id = ? AND o.mail_account_id = ? AND o.mailbox_id = ? AND o.uidvalidity = ? AND o.uid = ?`, [userId, accountId, mailboxId, epoch, uid]);
  return rows[0] || null;
}
async function upsertOccurrence({ userId, accountId, mailboxId, epoch, uid, emailId, flags = [], modseq = null, gmailMsgId = null, observationRevision = null, internalDate = null }: OccurrenceInput & { emailId: string; flags?: string[]; modseq?: string | number | bigint | null; gmailMsgId?: string | number | bigint | null; observationRevision?: number | null; internalDate?: Date | string | number | null }, executor: EngineExecutor = db): Promise<(RowDataPacket & RemoteOccurrence) | null> {
  if (typeof executor.getConnection === 'function') return withTransaction(cx => upsertOccurrence({ userId, accountId, mailboxId, epoch, uid, emailId, flags, modseq, gmailMsgId, observationRevision, internalDate }, cx), executor as Pick<Pool, 'getConnection'>);
  const cx = executor;
  epoch = assertUid32(epoch); uid = assertUid32(uid); requireId(emailId, 'emailId');
  if (modseq != null) modseq = assertDecimal64(modseq);
  if (gmailMsgId != null) gmailMsgId = assertDecimal64(gmailMsgId);
  internalDate = internalDateValue(internalDate);
  if (observationRevision != null && (!Number.isSafeInteger(observationRevision) || observationRevision < 0)) throw new RangeError('Invalid observation revision');
  if (!Array.isArray(flags) || flags.some(f => typeof f !== 'string' || f.length > 128) || flags.length > 128) throw new TypeError('Invalid flags');
  const mailbox = await ownMailbox(cx, userId, accountId, mailboxId, true);
  if (Number(mailbox.uidvalidity) !== epoch || mailbox.state !== 'active') throw fail('MAIL_EPOCH_STALE', 'Mailbox epoch is not current');
  const [items] = await cx.execute<RowDataPacket[]>('SELECT id FROM emails WHERE id = ? AND user_id = ? AND mail_account_id = ?', [emailId, userId, accountId]);
  if (!items.length) throw fail('MAIL_ITEM_NOT_OWNED', 'Email not found for this account');
  if (gmailMsgId) {
    const [known] = await cx.execute<RowDataPacket[]>('SELECT email_id FROM mail_gmail_messages WHERE mail_account_id = ? AND gmail_msgid = ? FOR UPDATE', [accountId, gmailMsgId]);
    if (known.length && known[0].email_id !== emailId) {
      // Mail imported before Gmail ids were read was stored as one local copy per
      // label. Keep this occurrence on its own copy (never merge copies here) and
      // record the conflict for review instead of failing the whole sync window.
      await cx.execute(`INSERT INTO mail_engine_quarantine (source_table,source_id,user_id,mail_account_id,reason,evidence_json)
        VALUES ('emails',?,?,?,'gmail_identity_conflict',JSON_OBJECT('mailboxId',?,'uid',?,'boundEmailId',?))
        ON DUPLICATE KEY UPDATE source_id = source_id`, [emailId, userId, accountId, mailboxId, String(uid), known[0].email_id]);
    }
    if (!known.length) await cx.execute('INSERT INTO mail_gmail_messages (mail_account_id,gmail_msgid,user_id,email_id) VALUES (?,?,?,?)', [accountId, gmailMsgId, userId, emailId]);
  }
  const [existing] = await cx.execute<(RowDataPacket & RemoteOccurrence)[]>('SELECT * FROM mail_remote_occurrences WHERE mailbox_id = ? AND uidvalidity = ? AND uid = ? FOR UPDATE', [mailboxId, epoch, uid]);
  const old = existing[0];
  if (old && old.email_id !== emailId) throw fail('MAIL_TUPLE_CONFLICT', 'Provider UID belongs to another local item');
  if (old && old.presence === 'quarantined') throw fail('MAIL_OCCURRENCE_QUARANTINED', 'Ambiguous occurrence needs reconciliation');
  if (old && ((modseq != null && old.observed_modseq != null && BigInt(modseq) < BigInt(old.observed_modseq)) ||
    (observationRevision != null && observationRevision < Number(old.observation_revision)))) return old;
  const nextRevision = observationRevision ?? (Number(old?.observation_revision || 0) + 1);
  const id = old?.id ?? randomUUID();
  if (old) await cx.execute(`UPDATE mail_remote_occurrences SET observed_flags = ?, observed_modseq = ?, gmail_msgid = COALESCE(?,gmail_msgid),
      internal_date = COALESCE(?,internal_date), presence = 'present', observation_revision = ?, observed_at = UTC_TIMESTAMP(), absent_at = NULL WHERE id = ?`,
    [JSON.stringify(flags), modseq ?? old.observed_modseq, gmailMsgId, internalDate, nextRevision, id]);
  else await cx.execute(`INSERT INTO mail_remote_occurrences
    (id,user_id,mail_account_id,mailbox_id,uidvalidity,uid,email_id,observed_flags,observed_modseq,gmail_msgid,observation_revision,observed_at,internal_date)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),?)`,
    [id, userId, accountId, mailboxId, epoch, uid, emailId, JSON.stringify(flags), modseq, gmailMsgId, nextRevision, internalDate]);
  return getOccurrence({ userId, accountId, mailboxId, epoch, uid }, cx);
}
// Provider INTERNALDATE as a UTC DATETIME string; anything else is unknown (NULL).
function internalDateValue(value: Date | string | number | null) {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace('T', ' ');
}
async function loadCursor({ userId, accountId, mailboxId, stream, epoch }: CursorInput, executor: SqlExecutor = db) {
  if (!STREAMS.has(stream)) throw new TypeError('Invalid coverage stream');
  epoch = assertUid32(epoch);
  const [rows] = await executor.execute<(RowDataPacket & MailCursor)[]>(`SELECT c.* FROM mail_engine_cursors c JOIN mail_remote_mailboxes m ON m.id = c.mailbox_id
    WHERE c.user_id = ? AND c.mail_account_id = ? AND c.mailbox_id = ? AND c.stream = ?
      AND c.uidvalidity = ? AND m.uidvalidity = ? AND m.state = 'active'`, [userId, accountId, mailboxId, stream, epoch, epoch]);
  return rows[0] || null;
}
async function saveCursor({ userId, accountId, mailboxId, stream, epoch, windowStart, windowEnd, coveredThrough, checkpoint = null, sweepGeneration = 0, coverage = null, complete = true }: CursorInput & { windowStart: number; windowEnd: number; coveredThrough: number; checkpoint?: string | number | bigint | null; sweepGeneration?: number; coverage?: unknown; complete?: boolean }, executor: SqlExecutor = db) {
  if (!complete) throw fail('INCOMPLETE_COVERAGE', 'Cannot checkpoint incomplete window');
  if (!STREAMS.has(stream)) throw new TypeError('Invalid coverage stream');
  epoch = assertUid32(epoch);
  for (const [label, n] of Object.entries({ windowStart, windowEnd, coveredThrough })) {
    if (!Number.isSafeInteger(n) || n < 0 || n > 4294967295) throw new RangeError(`Invalid ${label}`);
  }
  if (windowStart > windowEnd || coveredThrough < windowStart || coveredThrough > windowEnd || windowEnd - windowStart > 10000) throw new RangeError('Unbounded or uncovered UID window');
  if (!Number.isSafeInteger(sweepGeneration) || sweepGeneration < 0) throw new RangeError('Invalid sweep generation');
  if (checkpoint != null) checkpoint = assertDecimal64(checkpoint);
  const mailbox = await ownMailbox(executor, userId, accountId, mailboxId, true);
  if (Number(mailbox.uidvalidity) !== epoch || mailbox.state !== 'active') throw fail('MAIL_EPOCH_STALE', 'Cannot checkpoint a stale epoch');
  const [previous] = await executor.execute<(RowDataPacket & MailCursor)[]>('SELECT * FROM mail_engine_cursors WHERE mailbox_id = ? AND stream = ? FOR UPDATE', [mailboxId, stream]);
  const old = previous[0];
  if (old && Number(old.uidvalidity) === epoch) {
    if (coveredThrough < Number(old.covered_through)) throw fail('CURSOR_REGRESSION', 'Covered UID cannot move backwards');
    if (checkpoint != null && old.checkpoint != null && BigInt(checkpoint) < BigInt(old.checkpoint)) throw fail('CURSOR_REGRESSION', 'Checkpoint cannot move backwards');
    if (sweepGeneration < Number(old.sweep_generation)) throw fail('CURSOR_REGRESSION', 'Sweep generation cannot move backwards');
  }
  const json = coverage == null ? null : JSON.stringify(coverage);
  await executor.execute(`INSERT INTO mail_engine_cursors (mailbox_id,stream,user_id,mail_account_id,uidvalidity,window_start,window_end,covered_through,checkpoint,sweep_generation,coverage_json,last_covered_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE
    uidvalidity=VALUES(uidvalidity), window_start=VALUES(window_start), window_end=VALUES(window_end),
    covered_through=VALUES(covered_through), checkpoint=VALUES(checkpoint), sweep_generation=VALUES(sweep_generation),
    coverage_json=VALUES(coverage_json), last_covered_at=UTC_TIMESTAMP()`,
    [mailboxId, stream, userId, accountId, epoch, windowStart, windowEnd, coveredThrough, checkpoint ?? old?.checkpoint ?? null, sweepGeneration, json]);
  return loadCursor({ userId, accountId, mailboxId, stream, epoch }, executor);
}
async function markAbsentInWindow({ userId, accountId, mailboxId, epoch, windowStart, windowEnd, presentUids, complete }: MailboxInput & { windowStart: number; windowEnd: number; presentUids: unknown[]; complete: boolean }, executor: SqlExecutor = db) {
  if (!complete) throw fail('INCOMPLETE_COVERAGE', 'Cannot infer absence from incomplete response');
  epoch = assertUid32(epoch);
  if (!Number.isSafeInteger(windowStart) || !Number.isSafeInteger(windowEnd) || windowStart < 1 || windowEnd < windowStart || windowEnd - windowStart > 10000) throw new RangeError('Invalid bounded window');
  if (!Array.isArray(presentUids) || presentUids.length > 10001) throw new TypeError('Invalid UID inventory');
  const ids = [...new Set(presentUids.map(assertUid32))];
  if (ids.some(uid => uid < windowStart || uid > windowEnd)) throw new RangeError('UID outside covered window');
  const mailbox = await ownMailbox(executor, userId, accountId, mailboxId, true);
  if (mailbox.state !== 'active' || Number(mailbox.uidvalidity) !== epoch) throw fail('MAIL_EPOCH_STALE', 'Cannot infer absence across epochs');
  // Large windows should be split into smaller slices by caller. Parameterized list.
  const [result] = await executor.execute<ResultSetHeader>(`UPDATE mail_remote_occurrences SET presence = 'absent', absent_at = UTC_TIMESTAMP()
    WHERE user_id = ? AND mail_account_id = ? AND mailbox_id = ? AND uidvalidity = ?
      AND uid BETWEEN ? AND ? AND presence = 'present'${ids.length ? ` AND uid NOT IN (${ids.map(() => '?').join(',')})` : ''}`,
    [userId, accountId, mailboxId, epoch, windowStart, windowEnd, ...ids]);
  return result.affectedRows;
}
// The one idempotency-key grammar: the route refuses anything else at the
// boundary, the writeback service and this store check the same rule, and a
// restored receipt must satisfy it too. The browser sends a UUID.
const CLIENT_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
function validateClientKey(key: unknown) {
  if (typeof key !== 'string' || !CLIENT_KEY_PATTERN.test(key)) throw new TypeError('Invalid idempotency key');
  return key;
}
async function getReceipt({ userId, clientKey }: { userId: string; clientKey: string }, executor: SqlExecutor = db) {
  validateClientKey(clientKey); requireId(userId, 'userId');
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT * FROM mail_command_receipts WHERE user_id = ? AND client_key = ?', [userId, clientKey]);
  return rows[0] || null;
}
const parseReceipt = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) : value;
// Claims clientKey for this request inside the caller's transaction, or replays
// the committed response of an earlier identical request. The INSERT comes
// first: a concurrent claimer then waits on the new row's lock and sees the
// committed row. A locking read before the INSERT would take a gap lock that
// both requests hold and each INSERT waits on (deadlock). After a duplicate
// only a shared read follows, so several waiting replays cannot deadlock.
async function recordReceipt({ userId, clientKey, requestHash, response }: ReceiptInput, executor: SqlExecutor = db) {
  validateClientKey(clientKey); requireId(userId, 'userId');
  if (typeof requestHash !== 'string' || !/^[a-f0-9]{64}$/.test(requestHash)) throw new TypeError('Invalid request hash');
  try {
    await executor.execute('INSERT INTO mail_command_receipts (user_id,client_key,request_hash,response_json) VALUES (?,?,?,?)',
      [userId, clientKey, requestHash, JSON.stringify(response)]);
    return { response, replayed: false };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ER_DUP_ENTRY' && (error as NodeJS.ErrnoException)?.errno !== 1062) throw error;
  }
  const [known] = await executor.execute<RowDataPacket[]>('SELECT request_hash,response_json FROM mail_command_receipts WHERE user_id = ? AND client_key = ? LOCK IN SHARE MODE', [userId, clientKey]);
  if (!known.length) throw fail('IDEMPOTENCY_KEY_BUSY', 'Idempotency key changed during the request');
  if (known[0].request_hash !== requestHash) throw fail('IDEMPOTENCY_KEY_REUSED', 'Idempotency key belongs to a different request');
  return { response: parseReceipt(known[0].response_json), replayed: true };
}
// Receipts answer repeats of a request for minutes, not months. A request
// repeated after this long is treated as new.
const RECEIPT_RETENTION_DAYS = 30;
async function pruneCommandReceipts(executor: SqlExecutor = db) {
  const [result] = await executor.execute<ResultSetHeader>(
    `DELETE FROM mail_command_receipts WHERE updated_at < UTC_TIMESTAMP() - INTERVAL ${RECEIPT_RETENTION_DAYS} DAY LIMIT 10000`);
  return Number(result.affectedRows) || 0;
}
// Stores the final response of a request that recordReceipt claimed in the same transaction.
async function finishReceipt({ userId, clientKey, requestHash, response }: ReceiptInput, executor: SqlExecutor = db) {
  validateClientKey(clientKey); requireId(userId, 'userId');
  const [result] = await executor.execute<ResultSetHeader>('UPDATE mail_command_receipts SET response_json = ? WHERE user_id = ? AND client_key = ? AND request_hash = ?',
    [JSON.stringify(response), userId, clientKey, requestHash]);
  if (result.affectedRows !== 1) throw fail('IDEMPOTENCY_KEY_BUSY', 'Idempotency receipt was not claimed by this request');
}
export {
  pruneCommandReceipts,
  CLIENT_KEY_PATTERN,
  withTransaction,
  isDeadlock,
  ownAccount,
  ownMailbox,
  ensureMailbox,
  retireUnlistedMailboxes,
  repointToLiveOccurrence,
  upsertOccurrence,
  getOccurrence,
  loadCursor,
  saveCursor,
  markAbsentInWindow,
  getReceipt,
  recordReceipt,
  finishReceipt,
};
