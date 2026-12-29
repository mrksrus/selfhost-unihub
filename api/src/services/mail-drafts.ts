import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';

import crypto from 'crypto';
import { db } from '../state';
import { log, requestOrigin } from '../log';
import { ApiError, conflict, notFound } from '../http/errors';
// Through the facade, as the draft routes did, so their tests can stub sending.
import { toBooleanFlag, deleteStoredAttachmentFiles, replyThreading, sendEmail } from './mail';
import { draftThreading } from './mail-send';
import { withTransaction } from './transactions';
import { parseStoredRecipients, providerDraftRecipients } from './mail-recipients';
import { pendingMoveSql } from './mail-folder-view';
import { mutateMessages } from './mail-writebacks';

import {
  normalizeComposerAttachments,
  validateAttachmentTotals,
  stageAttachments,
  discardStagedAttachments,
  insertStagedAttachments,
  readStored,
  filesFromStorage,
  filesNotShown,
} from './mail-attachments';

interface DraftRow extends RowDataPacket {
  mail_account_id: string;
  from_address: string;
  subject: string | null;
  in_reply_to: string | null;
  references_header: string | null;
  thread_key: string | null;
  body_html: string | null;
  body_text: string | null;
  smime_signature: string | null;
  smime_encryption: string | null;
}

const aiDraftScheduled = () => Object.assign(new Error('This message is scheduled to be sent. The person cancels the schedule in UniHub before an AI assistant can change it.'),
  { status: 409, code: 'AI_DRAFT_SCHEDULED' });
const sendInProgress = () => Object.assign(new Error('This message is being sent now.'), { status: 409, code: 'SCHEDULED_SEND_IN_PROGRESS' });

interface ExistingAttachment extends RowDataPacket {
  id: string;
  storage_path: string;
  filename: string;
  size_bytes: number;
}
interface DraftMutation {
  db: Pick<Pool, 'getConnection'>;
  userId: string;
  emailId: string;
  isNew?: boolean;
  /** The draft_version this save was written on; undefined when it does not say. */
  version?: string;
  body: { attachments?: unknown; existing_attachment_ids?: unknown[] | null };
  mutate: (connection: PoolConnection) => Promise<unknown>;
  deleteFiles: (paths: string[]) => Promise<unknown>;
}

interface DraftFile { id: string; filename: string; content_type: string | null; size_bytes: number }
/** What a stored draft holds, as one short value: it changes with the content, not with each save. */
const draftVersion = (draft: Record<string, unknown>, files: readonly (RowDataPacket | DraftFile)[], fileIs = (file: RowDataPacket | DraftFile): unknown => file.id) =>
  crypto.createHash('sha256').update(JSON.stringify([draft.mail_account_id, draft.subject, draft.body_text, draft.body_html,
    ...[draft.to_addresses, draft.cc_addresses, draft.bcc_addresses].map(parseStoredRecipients), draft.smime_signature, draft.smime_encryption,
    files.map(file => JSON.stringify(fileIs(file))).sort()])).digest('hex');
/** The same without the files' ids: equal before and after a save that repeats what is stored. */
const draftContent = (draft: Awaited<ReturnType<typeof loadDraftEmail>>) =>
  draft && draftVersion(draft, draft.attachments, file => [file.filename, file.content_type, file.size_bytes]);

async function saveDraftMutation({ db, userId, emailId, isNew = false, version, body, mutate, deleteFiles }: DraftMutation) {
  const changesAttachments = Array.isArray(body?.existing_attachment_ids) || body?.attachments !== undefined;
  const normalized = normalizeComposerAttachments(body?.attachments === undefined ? [] : body.attachments);
  const staged = await stageAttachments({ userId, emailId, attachments: normalized });
  let connection: PoolConnection | undefined;
  let committed = false;
  let commitAttempted = false;
  let removable: ExistingAttachment[] = [];
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    if (!isNew) {
      const locked = await lockDraftForSend(connection, userId, emailId);
      if (!locked) throw notFound('DRAFT_NOT_FOUND', 'Draft not found');
      // A send claims the draft's send row before it reads the draft: holding
      // the row here, an edit lands either before the send starts or is refused.
      if (locked.send?.status === 'sending') throw sendInProgress();
      // Held under the same lock as a schedule, so an AI edit cannot land on a draft scheduled meanwhile.
      if (locked.send?.status === 'scheduled' && requestOrigin()?.source === 'ai') throw aiDraftScheduled();
    }
    const stored = version === undefined ? null : await loadDraftEmail(userId, emailId, connection);
    let kept: ExistingAttachment[] = [];
    if (changesAttachments && !isNew) {
      const [existing] = await connection.execute<ExistingAttachment[]>('SELECT id, storage_path, filename, size_bytes FROM email_attachments WHERE email_id = ? AND user_id = ?', [emailId, userId]);
      const keepIds = new Set((body.existing_attachment_ids || []).map(String));
      kept = existing.filter(row => keepIds.has(String(row.id)));
      removable = existing.filter(row => !keepIds.has(String(row.id)));
    }
    if (changesAttachments) validateAttachmentTotals([...kept, ...staged]);
    await mutate(connection);
    // A schedule follows the draft's From account, so removing the former
    // account does not take the schedule of a draft that moved away with it.
    if (!isNew) {
      await connection.execute(`UPDATE mail_scheduled_sends s JOIN emails e ON e.id = s.email_id AND e.user_id = s.user_id
        SET s.mail_account_id = e.mail_account_id WHERE s.email_id = ? AND s.user_id = ? AND s.mail_account_id <> e.mail_account_id`, [emailId, userId]);
    }
    if (changesAttachments) {
      if (removable.length) {
        await connection.execute(`DELETE FROM email_attachments WHERE id IN (${removable.map(() => '?').join(',')}) AND email_id = ? AND user_id = ?`,
          [...removable.map(row => row.id), emailId, userId]);
      }
      await insertStagedAttachments(connection, staged);
      await connection.execute('UPDATE emails SET has_attachments = ? WHERE id = ? AND user_id = ?', [kept.length + staged.length > 0 ? 1 : 0, emailId, userId]);
    }
    // Written on an older version, a save would drop what another window or device stored since. One that repeats what is
    // stored is the person's own, sent again after its answer was lost.
    if (stored && stored.draft_version !== version && draftContent(stored) !== draftContent(await loadDraftEmail(userId, emailId, connection))) {
      throw conflict('DRAFT_CHANGED', 'This draft was changed in another window or on another device.');
    }
    commitAttempted = true;
    await connection.commit();
    committed = true;
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    // Only the text and the pictures in it go through the database; files have their own limits.
    if ((error as NodeJS.ErrnoException).code === 'ER_NET_PACKET_TOO_LARGE') {
      throw new ApiError(413, 'DRAFT_TOO_LARGE', 'The text with its pictures is too large for a draft. Take some pictures out.');
    }
    throw error;
  } finally {
    connection?.release();
    // Keep both old and staged files if COMMIT may have reached the server.
    if (!committed && !commitAttempted) await discardStagedAttachments(staged);
  }
  await deleteFiles(removable.map(row => row.storage_path));
  // The new attachments' ids, in the order of body.attachments.
  return staged.map(row => row.id);
}

async function loadMailAccountForDraft(userId: string, accountId: unknown) {
  const normalizedAccountId = String(accountId || '').trim();
  if (!normalizedAccountId) return null;
  const [accounts] = await db.execute<RowDataPacket[]>(
    'SELECT id, user_id, email_address, display_name FROM mail_accounts WHERE id = ? AND user_id = ? LIMIT 1',
    [normalizedAccountId, userId]
  );
  return accounts[0] || null;
}

async function loadDraftEmail(userId: string, draftId: string, executor: SqlExecutor = db) {
  const [rows] = await executor.execute<DraftRow[]>(
    'SELECT * FROM emails WHERE id = ? AND user_id = ? AND is_draft = TRUE LIMIT 1',
    [draftId, userId]
  );
  if (!rows.length) return null;
  const draft = rows[0];
  const [attachments] = await executor.execute<(RowDataPacket & DraftFile)[]>(
    'SELECT id, filename, content_type, size_bytes FROM email_attachments WHERE email_id = ? AND user_id = ? ORDER BY filename',
    [draftId, userId]
  );
  return {
    ...draft,
    to_addresses: parseStoredRecipients(draft.to_addresses),
    cc_addresses: parseStoredRecipients(draft.cc_addresses),
    bcc_addresses: parseStoredRecipients(draft.bcc_addresses),
    is_read: toBooleanFlag(draft.is_read),
    is_starred: toBooleanFlag(draft.is_starred),
    is_draft: !!draft.is_draft,
    has_attachments: !!draft.has_attachments,
    attachments: attachments || [],
    draft_version: draftVersion(draft, attachments || []),
  };
}

/** The draft another mail program left in Drafts; null when it is elsewhere by now, or one of UniHub's own. */
async function loadProviderDraft(userId: string, id: string, executor: SqlExecutor = db) {
  const [rows] = await executor.execute<DraftRow[]>(`SELECT * FROM emails WHERE id = ? AND user_id = ? AND is_draft = FALSE
    AND COALESCE(${pendingMoveSql}, folder) = 'drafts'`, [id, userId]);
  return rows[0] ?? null;
}

interface TakenDraft {
  id: string;
  /** The attachments that body.attachments became, in its order; null when the draft was taken over earlier and has yet to get this save's files. */
  uploaded: string[] | null;
}
/**
 * Makes a draft of another mail program one of UniHub's own: a copy with the files this save names (all of them when it
 * names none), stored in the transaction that moves the original to Trash. A repeat after a lost answer finds that copy.
 */
async function takeOverProviderDraft(userId: string, sourceId: string, body: DraftMutation['body'] & { account_id?: unknown }): Promise<TakenDraft | null> {
  const messageId = `<draft-of-${sourceId}@unihub.local>`;
  const source = await loadProviderDraft(userId, sourceId);
  if (!source) {
    const [own] = await db.execute<RowDataPacket[]>('SELECT id FROM emails WHERE user_id = ? AND message_id = ? AND is_draft = TRUE ORDER BY created_at DESC LIMIT 1', [userId, messageId]);
    return own.length ? { id: own[0].id, uploaded: null } : null;
  }
  if (!source.import_complete || source.smime_encryption === 'locked') {
    throw conflict('DRAFT_CONTENT_MISSING', 'UniHub does not have the content of this draft, so it can only be changed in the mail program that wrote it.');
  }
  const account = await loadMailAccountForDraft(userId, body.account_id ?? source.mail_account_id);
  if (!account) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found');
  const [stored] = await db.execute<RowDataPacket[]>('SELECT id, filename, content_type, size_bytes, content_id FROM email_attachments WHERE email_id = ? AND user_id = ? ORDER BY filename', [sourceId, userId]);
  const keep = body.existing_attachment_ids;
  const names = Array.isArray(keep) || body.attachments !== undefined;
  const kept = (names ? stored.filter(file => keep?.includes(file.id)) : filesNotShown(stored, source.body_html)).map(({ id, filename }) => ({ attachment_id: id, filename }));
  const added = normalizeComposerAttachments(await filesFromStorage(userId, [...kept, ...(Array.isArray(body.attachments) ? body.attachments : [])]));
  const { to_addresses: to, cc_addresses: cc, bcc_addresses: bcc } = await providerDraftRecipients(source, userId);
  const encrypted = source.smime_encryption === 'decrypted' ? 'requested' : null;
  const draftId = crypto.randomUUID();
  const staged = await stageAttachments({ userId, emailId: draftId, attachments: added });
  const uploaded = staged.slice(kept.length).map(row => row.id);
  let gone = false;
  const store = async (cx: SqlExecutor) => {
    gone = !await loadProviderDraft(userId, sourceId, cx);
    if (gone) throw notFound('DRAFT_NOT_FOUND', 'Draft not found');
    await cx.execute(`INSERT INTO emails (id, user_id, mail_account_id, message_id, subject, from_address, from_name, to_addresses, cc_addresses, bcc_addresses,
        body_text, body_html, has_attachments, received_at, folder, is_read, is_draft, in_reply_to, references_header, thread_key, smime_signature, smime_encryption)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), 'drafts', TRUE, TRUE, ?, ?, ?, ?, ?)`,
    [draftId, userId, account.id, messageId, source.subject, account.email_address, account.display_name || null, JSON.stringify(to), JSON.stringify(cc), JSON.stringify(bcc),
      source.body_text, source.body_html, staged.length > 0 ? 1 : 0, source.in_reply_to, source.references_header, source.thread_key, encrypted, encrypted]);
    await insertStagedAttachments(cx, staged);
  };
  try {
    await mutateMessages(userId, [sourceId], { move: 'trash' }, store).catch((error: ApiError) => {
      // It cannot be moved, as on a server without a Trash folder: the original stays in Drafts beside the copy.
      if (error.status !== 409) throw error;
      return withTransaction(store);
    });
  } catch (error) {
    // The copy exists when only the answer to COMMIT was lost: then its files stay.
    if (await loadDraftEmail(userId, draftId)) return { id: draftId, uploaded };
    await discardStagedAttachments(staged);
    // Another window took it over while this one waited.
    if (gone) return takeOverProviderDraft(userId, sourceId, body);
    throw error;
  }
  return { id: draftId, uploaded };
}

interface ScheduleLockRow extends RowDataPacket { id: string; status: string; origin: string; client_key: string; send_at: Date }
/**
 * Locks one of the user's drafts and then its send row (mail_scheduled_sends:
 * a schedule, or a send by hand in progress), in the order every writer of a
 * draft uses. Null when there is no such draft.
 */
async function lockDraftForSend(connection: SqlExecutor, userId: string, draftId: string) {
  const [drafts] = await connection.execute<RowDataPacket[]>('SELECT id, mail_account_id FROM emails WHERE id = ? AND user_id = ? AND is_draft = TRUE FOR UPDATE', [draftId, userId]);
  if (!drafts.length) return null;
  const [rows] = await connection.execute<ScheduleLockRow[]>('SELECT id, status, origin, client_key, send_at FROM mail_scheduled_sends WHERE email_id = ? AND user_id = ? FOR UPDATE', [draftId, userId]);
  // The account as the lock holds it: a From change saved meanwhile is already in it.
  return { accountId: String(drafts[0].mail_account_id), send: rows[0] ?? null };
}

// Draft sends running in this process (by hand or scheduled). A mail restore
// waits until none runs; a send registers before it checks for a restore, so
// one of the two always sees the other.
// Each send also marks its draft: a send that runs longer than the stale
// window is still alive, and the scheduler must not settle it as stopped.
let draftSendsRunning = 0;
const draftsSending = new Map<string, number>();
const draftKey = (userId: string, draftId: string) => `${userId}:${draftId}`;
async function trackDraftSend<T>(work: () => Promise<T>, draft?: { userId: string; draftId: string }): Promise<T> {
  const key = draft ? draftKey(draft.userId, draft.draftId) : null;
  draftSendsRunning += 1;
  if (key) draftsSending.set(key, (draftsSending.get(key) || 0) + 1);
  try { return await work(); } finally {
    draftSendsRunning -= 1;
    if (key) { const left = (draftsSending.get(key) || 1) - 1; if (left) draftsSending.set(key, left); else draftsSending.delete(key); }
  }
}
const isDraftSendRunning = (userId: string, draftId: string) => draftsSending.has(draftKey(userId, draftId));

/** Deletes one of the user's drafts by request: refused while it is being sent, in the same lock order as the sends. */
async function deleteDraftUnlessSending(userId: string, draftId: string) {
  const paths = await withTransaction(async connection => {
    const locked = await lockDraftForSend(connection, userId, draftId);
    if (!locked) return null;
    if (locked.send?.status === 'sending') throw sendInProgress();
    const [attachments] = await connection.execute<RowDataPacket[]>('SELECT storage_path FROM email_attachments WHERE email_id = ? AND user_id = ?', [draftId, userId]);
    await connection.execute('DELETE FROM emails WHERE id = ? AND user_id = ? AND is_draft = TRUE', [draftId, userId]);
    return attachments.map(row => row.storage_path as string);
  });
  if (!paths) {
    // Another mail program's draft goes the way of any message, to Trash.
    if (!await loadProviderDraft(userId, draftId)) return { error: 'Draft not found', status: 404 };
    await mutateMessages(userId, [draftId], { move: 'trash' });
    return { deleted: true, deletedAttachmentFiles: 0, failedAttachmentFiles: 0 };
  }
  const fileResult = await deleteStoredAttachmentFiles(paths);
  return { deleted: true, deletedAttachmentFiles: fileResult.deletedFiles, failedAttachmentFiles: fileResult.failedFiles };
}

async function deleteDraftWithFiles(userId: string, draftId: string) {
  const draft = await loadDraftEmail(userId, draftId);
  if (!draft) return { error: 'Draft not found', status: 404 };
  const [attachments] = await db.execute<RowDataPacket[]>(
    'SELECT storage_path FROM email_attachments WHERE email_id = ? AND user_id = ?',
    [draftId, userId]
  );
  await db.execute('DELETE FROM emails WHERE id = ? AND user_id = ? AND is_draft = TRUE', [draftId, userId]);
  const fileResult = await deleteStoredAttachmentFiles((attachments || []).map(row => row.storage_path));
  return {
    deleted: true,
    deletedAttachmentFiles: fileResult.deletedFiles,
    failedAttachmentFiles: fileResult.failedFiles,
  };
}

/**
 * Sends one of the user's stored drafts and removes it once the message is
 * out. The caller wraps it in sendOnce with the send's key; a refusal before
 * the message was handed over returns `error` (the key is released).
 */
async function sendStoredDraft(userId: string, draftId: string, replyTo?: unknown): Promise<Record<string, unknown>> {
  const draft = await loadDraftEmail(userId, draftId);
  if (!draft) return { error: 'Draft not found', status: 404 };

  const account = await loadMailAccountForDraft(userId, draft.mail_account_id);
  if (!account) return { error: 'Account not found', status: 404 };

  const to = parseStoredRecipients(draft.to_addresses);
  const cc = parseStoredRecipients(draft.cc_addresses);
  const bcc = parseStoredRecipients(draft.bcc_addresses);
  if (!to.length && !cc.length && !bcc.length) return { error: 'Draft needs at least one recipient before sending', status: 400 };

  const [attachmentRows] = await db.execute<RowDataPacket[]>(
    'SELECT filename, content_type, storage_path FROM email_attachments WHERE email_id = ? AND user_id = ? ORDER BY filename',
    [draftId, userId]
  );
  const attachments = [];
  for (const attachment of attachmentRows || []) {
    if (!attachment.storage_path) continue;
    const content = await readStored(attachment.storage_path, attachment.filename);
    attachments.push({
      filename: attachment.filename,
      contentType: attachment.content_type || 'application/octet-stream',
      dataBase64: content.toString('base64'),
    });
  }

  const bodyContent = draft.body_html || draft.body_text || (attachments.length > 0 ? '<p></p>' : '');
  if (!bodyContent && attachments.length === 0) {
    return { error: 'Draft needs a message or attachment before sending', status: 400 };
  }

  const result = await sendEmail({ userId, accountId: draft.mail_account_id }, {
    to,
    cc,
    bcc,
    subject: draft.subject || '(No subject)',
    body: bodyContent,
    isHtml: !!draft.body_html || (!draft.body_text && attachments.length > 0),
    text: draft.body_html ? draft.body_text : null,
    attachments,
    smime: { sign: draft.smime_signature === 'requested', encrypt: draft.smime_encryption === 'requested' },
    // The reply link the request names, else the one the draft kept.
    ...((await replyThreading(userId, replyTo)) ?? draftThreading(draft) ?? {}),
  });
  // The message is out: a draft that cannot be removed now stays, and the send still succeeded.
  const deleteResult = await deleteDraftWithFiles(userId, draftId).catch((error: unknown) => {
    log.warn('mail', 'a sent draft could not be removed', { user_id: userId, code: (error as Error)?.name || 'Error' });
    return { deletedAttachmentFiles: 0, failedAttachmentFiles: 0 };
  });

  return {
    success: true,
    messageId: result.messageId,
    deletedAttachmentFiles: deleteResult.deletedAttachmentFiles || 0,
    failedAttachmentFiles: deleteResult.failedAttachmentFiles || 0,
  };
}

export { saveDraftMutation, draftVersion, takeOverProviderDraft, loadMailAccountForDraft, loadDraftEmail, deleteDraftWithFiles, deleteDraftUnlessSending, lockDraftForSend, sendStoredDraft, trackDraftSend, isDraftSendRunning };
export type { DraftRow };
