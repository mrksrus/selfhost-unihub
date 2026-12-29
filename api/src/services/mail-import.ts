import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { ComposerAttachment, StagedAttachment } from '../types';
import type { SmimeColumns } from './smime-open';

import crypto from 'crypto';
import { promises as fs } from 'node:fs';
import {
  stageAttachments,
  discardStagedAttachments,
  insertStagedAttachments,
  rewriteInlineAttachments,
  filesNotShown,
} from './mail-attachments';
import { adoptReplies, resolveThreadKey, storedReferences, threadHeaders } from './mail-threading';
import { fileRemovalGate } from './file-removal-gate';
import { withTransaction } from './transactions';

interface RawArchive {
  rawStoragePath?: string;
  rawSha256: string;
  rawBytes?: number;
  rawFormat?: string;
  rawVerified?: boolean;
}
interface ImportedMessage {
  db: Pick<Pool, 'getConnection'>;
  account: { user_id: string; sync_mode?: string };
  accountId: string;
  folderName: string;
  uid: number;
  uidValidity: string | number | bigint;
  existingEmail?: { id: string; raw_storage_path?: string | null } | null;
  messageId: string | null;
  fullEmail: Buffer | string;
  parsed: { attachments?: ComposerAttachment[]; html?: string | false; subject?: string; date?: Date; text?: string;
    /** mailparser's In-Reply-To and References (untrusted; services/mail-threading.ts keeps the well-formed ids). */
    inReplyTo?: string; references?: string | string[] };
  fromAddress: string;
  fromName: string | null;
  toAddresses: unknown;
  ccAddresses?: string[];
  folder: string;
  isRead: boolean;
  archiveRaw: (input: { userId: string; emailId: string; messageId: string | null; rawEmail: Buffer | string }) => Promise<RawArchive>;
  enqueueDeletion: (input: { connection: PoolConnection; userId: string; accountId: string; emailId: string; sourceFolder: string; imapUid: number; imapUidValidity: string | number | bigint; rawStoragePath: string; rawSha256: string; rawBytes?: number; rawFormat?: string; rawVerified: true }) => Promise<unknown>;
  validateOccurrence?: ((connection: PoolConnection, emailId: string) => Promise<unknown>) | null;
  smime?: SmimeColumns;
}
const NO_SMIME: SmimeColumns = { smime_signature: null, smime_encryption: null, smime_detail: null };

// Column lengths of the header-derived values (docker/mariadb/schema.sql). In
// MariaDB's strict mode an overlong value is refused, and a refused message
// would be downloaded and refused again by every body job of its mailbox. The
// raw .eml keeps the originals, so cutting is safe. Storage names are bounded
// separately in stageAttachments.
const COLUMN_LENGTHS = Object.freeze({ messageId: 500, fromAddress: 255, fromName: 255, filename: 255, contentType: 100, contentId: 255 });
// varchar(n) counts characters; slice code points so a surrogate pair is not split.
const bound = <T extends string | null | undefined>(value: T, max: number): T | string =>
  value == null ? value : Array.from(value).slice(0, max).join('');
function normalizeParsedHeaders({ messageId, fromAddress, fromName, attachments }:
  { messageId: string | null; fromAddress: string; fromName: string | null; attachments: readonly ComposerAttachment[] }) {
  return {
    messageId: bound(messageId, COLUMN_LENGTHS.messageId),
    fromAddress: bound(fromAddress, COLUMN_LENGTHS.fromAddress),
    fromName: bound(fromName, COLUMN_LENGTHS.fromName),
    attachments: attachments.map(attachment => ({ ...attachment,
      filename: bound(attachment.filename, COLUMN_LENGTHS.filename),
      contentType: bound(attachment.contentType, COLUMN_LENGTHS.contentType),
      contentId: bound(attachment.contentId, COLUMN_LENGTHS.contentId),
      cid: bound(attachment.cid, COLUMN_LENGTHS.contentId) })),
  };
}

// Persist one complete provider message. Existing local read/star/folder choices
// survive repair; files are staged before a short metadata transaction. The
// notification for a new message is held by the engine's discovery scan and
// released here, once the sender and subject are known.
async function persistImportedMessage({ db, account, accountId, folderName, uid, uidValidity,
  existingEmail, messageId, fullEmail, parsed, fromAddress, fromName, toAddresses, ccAddresses = [],
  folder, isRead, archiveRaw, enqueueDeletion, validateOccurrence = null, smime = NO_SMIME }: ImportedMessage) {
  const emailId = existingEmail?.id || crypto.randomUUID();
  const { messageId: storedMessageId, fromAddress: storedFromAddress, fromName: storedFromName, attachments } =
    normalizeParsedHeaders({ messageId, fromAddress, fromName, attachments: parsed.attachments || [] });
  const storedCc = ccAddresses.length ? JSON.stringify(ccAddresses) : null;
  const threading = threadHeaders({ inReplyTo: parsed.inReplyTo, references: parsed.references });
  const subject = parsed.subject || '(No subject)';
  const receivedAt = parsed.date || new Date();
  let staged: StagedAttachment[] = [];
  let archive: RawArchive | undefined;
  let connection: PoolConnection | undefined;
  let committed = false;
  let commitAttempted = false;
  let oldAttachments: (RowDataPacket & { id: string; storage_path: string })[] = [];
  try {
    archive = await archiveRaw({ userId: account.user_id, emailId, messageId, rawEmail: fullEmail });
    if (!archive!.rawStoragePath) throw new Error('Raw message archive was not saved');
    const rawBuffer = Buffer.isBuffer(fullEmail) ? fullEmail : Buffer.from(String(fullEmail), 'utf8');
    const exact = Buffer.isBuffer(fullEmail) && archive.rawFormat === 'exact_octets'
      && archive.rawVerified === true && archive.rawBytes === rawBuffer.length
      && archive.rawSha256 === crypto.createHash('sha256').update(rawBuffer).digest('hex');
    if (Buffer.isBuffer(fullEmail) && !exact) throw new Error('Raw archive integrity could not be verified');
    staged = await stageAttachments({ userId: account.user_id, emailId, attachments });
    const bodyHtml = rewriteInlineAttachments(parsed.html, staged);
    // The list's paper clip: a file the open message lists, not a picture its text shows.
    const listsFiles = filesNotShown(staged, bodyHtml).length > 0 ? 1 : 0;
    connection = await db.getConnection();
    await connection.beginTransaction();
    if (validateOccurrence) await validateOccurrence(connection, emailId);
    const threadKey = await resolveThreadKey(connection, { userId: account.user_id, emailId, messageId: storedMessageId,
      inReplyTo: threading.inReplyTo, references: threading.references, subject, receivedAt,
      participants: [storedFromAddress, ...(Array.isArray(toAddresses) ? toAddresses : []), ...ccAddresses].filter((value): value is string => typeof value === 'string') });
    if (existingEmail) {
      [oldAttachments] = await connection.execute<(RowDataPacket & { id: string; storage_path: string })[]>('SELECT id, storage_path FROM email_attachments WHERE email_id = ? AND user_id = ?', [emailId, account.user_id]);
      const [updated] = await connection.execute<ResultSetHeader>(
        `UPDATE emails SET message_id = ?, subject = ?, received_at = ?, from_address = ?, from_name = ?, to_addresses = ?, cc_addresses = ?,
          body_text = ?, body_html = ?, has_attachments = ?, source_folder = COALESCE(source_folder, ?),
          imap_uid = COALESCE(imap_uid, ?), imap_uidvalidity = COALESCE(imap_uidvalidity, ?),
          raw_storage_path = ?, raw_sha256 = ?, raw_bytes = ?, raw_format = ?, raw_verified = ?,
          content_state = 'complete', import_complete = TRUE, in_reply_to = ?, references_header = ?, thread_key = ?,
          smime_signature = ?, smime_encryption = ?, smime_detail = ?
         WHERE id = ? AND user_id = ? AND mail_account_id = ?`,
        [storedMessageId, subject, receivedAt,
          storedFromAddress, storedFromName, JSON.stringify(toAddresses), storedCc, parsed.text || null, bodyHtml,
          listsFiles, folderName, uid, uidValidity, archive.rawStoragePath, archive.rawSha256,
          archive.rawBytes ?? null, exact ? 'exact_octets' : 'legacy_normalized', exact ? 1 : 0,
          threading.inReplyTo, storedReferences(threading.references), threadKey,
          smime.smime_signature, smime.smime_encryption, smime.smime_detail,
          emailId, account.user_id, accountId]
      );
      if (updated.affectedRows !== 1) throw new Error('Archived item changed before body commit');
      await connection.execute('DELETE FROM email_attachments WHERE email_id = ? AND user_id = ?', [emailId, account.user_id]);
      await (require('./notifications') as typeof import('./notifications')).releaseMailNotification({ userId: account.user_id, emailId }, connection);
    } else {
      await connection.execute(
        `INSERT INTO emails
          (id, user_id, mail_account_id, message_id, subject, from_address, from_name, to_addresses, cc_addresses, body_text, body_html,
           has_attachments, received_at, folder, source_folder, imap_uid, imap_uidvalidity, raw_storage_path, raw_sha256,
           raw_bytes, raw_format, raw_verified, content_state, is_read, import_complete, in_reply_to, references_header, thread_key,
           smime_signature, smime_encryption, smime_detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'complete', ?, TRUE, ?, ?, ?, ?, ?, ?)`,
        [emailId, account.user_id, accountId, storedMessageId, subject, storedFromAddress, storedFromName,
          JSON.stringify(toAddresses), storedCc, parsed.text || null, bodyHtml, listsFiles, receivedAt,
          folder, folderName, uid, uidValidity, archive.rawStoragePath, archive.rawSha256, archive.rawBytes ?? null,
          exact ? 'exact_octets' : 'legacy_normalized', exact ? 1 : 0, isRead ? 1 : 0,
          threading.inReplyTo, storedReferences(threading.references), threadKey,
          smime.smime_signature, smime.smime_encryption, smime.smime_detail]
      );
    }
    await adoptReplies(connection, { userId: account.user_id, messageId: storedMessageId, threadKey });
    await insertStagedAttachments(connection, staged);
    if (exact && account.sync_mode === 'download') {
      await enqueueDeletion({ connection, userId: account.user_id, accountId, emailId, sourceFolder: folderName,
        imapUid: uid, imapUidValidity: uidValidity, rawStoragePath: archive.rawStoragePath,
        rawSha256: archive.rawSha256, rawBytes: archive.rawBytes, rawFormat: archive.rawFormat, rawVerified: true });
    }
    commitAttempted = true;
    await connection.commit();
    committed = true;
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection?.release();
    // A connection can fail after MySQL accepted COMMIT. Retain staged files
    // in that uncertain case so a committed message never loses its content.
    if (!committed && !commitAttempted) {
      await discardStagedAttachments(staged);
      if (archive?.rawStoragePath) await fs.rm(archive.rawStoragePath, { force: true }).catch(() => {});
    }
  }
  // Metadata now references the replacement. Cleanup failure leaves only an
  // orphan file, never a committed row referencing a deleted attachment.
  const { deleteStoredAttachmentFiles, isMailRawPathUnderRoot } = require('./mail') as typeof import('./mail');
  await deleteStoredAttachmentFiles(oldAttachments.map(row => row.storage_path));
  if (existingEmail?.raw_storage_path && existingEmail.raw_storage_path !== archive!.rawStoragePath) {
    // The caller controls archive paths; avoid deleting a restored arbitrary path.
    // After an instance backup's copy when one runs (file-removal-gate.ts); the name is unique.
    const replaced = existingEmail.raw_storage_path;
    if (isMailRawPathUnderRoot(replaced)) await fileRemovalGate.run(() => fs.rm(replaced, { force: true })).catch(() => {});
  }
  return { emailId, isNew: !existingEmail };
}

/**
 * Replaces a stored message's body and attachments with what a later S/MIME
 * check found, once: only while the row has no S/MIME state yet or is locked. Its raw
 * archive, deletion queue and notification stay as they are. New files are
 * staged first; the old ones go after the commit.
 */
async function replaceMessageContent({ userId, emailId, content, columns }:
  { userId: string; emailId: string; content: Pick<ImportedMessage['parsed'], 'text' | 'html' | 'attachments'>; columns: SmimeColumns }) {
  const { attachments } = normalizeParsedHeaders({ messageId: null, fromAddress: '', fromName: null, attachments: content.attachments || [] });
  const staged = await stageAttachments({ userId, emailId, attachments });
  const bodyHtml = rewriteInlineAttachments(content.html, staged);
  let replaced = false;
  let old: RowDataPacket[] = [];
  try {
    await withTransaction(async connection => {
      replaced = false;
      const [rows] = await connection.execute<RowDataPacket[]>(`SELECT id FROM emails WHERE id = ? AND user_id = ? AND is_draft = FALSE
        AND smime_signature IS NULL AND smime_detail IS NULL AND (smime_encryption IS NULL OR smime_encryption = 'locked') FOR UPDATE`, [emailId, userId]);
      if (!rows.length) return;
      [old] = await connection.execute<RowDataPacket[]>('SELECT storage_path FROM email_attachments WHERE email_id = ? AND user_id = ?', [emailId, userId]);
      await connection.execute(`UPDATE emails SET body_text = ?, body_html = ?, has_attachments = ?, smime_signature = ?, smime_encryption = ?, smime_detail = ?
        WHERE id = ? AND user_id = ?`, [content.text || null, bodyHtml, filesNotShown(staged, bodyHtml).length > 0 ? 1 : 0,
        columns.smime_signature, columns.smime_encryption, columns.smime_detail, emailId, userId]);
      await connection.execute('DELETE FROM email_attachments WHERE email_id = ? AND user_id = ?', [emailId, userId]);
      await insertStagedAttachments(connection, staged);
      replaced = true;
    });
  } finally {
    // Keep the staged files if COMMIT may have reached the server.
    if (!replaced) await discardStagedAttachments(staged);
  }
  if (replaced) await (require('./mail') as typeof import('./mail')).deleteStoredAttachmentFiles(old.map(row => row.storage_path));
  return replaced;
}

export { COLUMN_LENGTHS, normalizeParsedHeaders, persistImportedMessage, replaceMessageContent };
