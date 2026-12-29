import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor, ComposerAttachment, StagedAttachment } from '../types';
import crypto from 'crypto';
import { promises as fs } from 'node:fs';
import path from 'path';
import { db } from '../state';
import { badRequest, refusalError, type Message } from '../http/errors';
import { attachmentsRoot, mailPathUnderRoot } from './mail-storage';
import { msg } from '../i18n';

function attachmentError(message: Message) {
  return refusalError(message, { status: 400 });
}

function validateAttachmentTotals(attachments: readonly { filename?: string; size_bytes?: number; content?: Buffer }[]) {
  if (attachments.length > 20) throw attachmentError('Too many attachments (max 20)');
  let total = 0;
  for (const attachment of attachments) {
    const size = Number(attachment.size_bytes ?? attachment.content?.length) || 0;
    if (size > 15 * 1024 * 1024) throw attachmentError(msg`Attachment "${attachment.filename}" exceeds 15MB limit`);
    total += size;
  }
  if (total > 25 * 1024 * 1024) throw attachmentError('Total attachment size exceeds 25MB limit');
}

function normalizeComposerAttachments(attachments: unknown = []) {
  if (!Array.isArray(attachments)) throw attachmentError('attachments must be an array');
  if (attachments.length > 20) throw attachmentError('Too many attachments (max 20)');
  const normalized = attachments.map((attachment, index) => {
    if (!attachment || typeof attachment !== 'object') throw attachmentError(msg`Invalid attachment at index ${index}`);
    const filename = String(attachment.filename || `attachment-${index + 1}`);
    // A Buffer comes from filesFromStorage; JSON cannot hold one.
    const content = Buffer.isBuffer(attachment.content) ? attachment.content : Buffer.from(String(attachment.dataBase64 || ''), 'base64');
    if (!content.length) throw attachmentError(msg`Attachment "${filename}" is empty`);
    return { filename, contentType: String(attachment.contentType || attachment.content_type || 'application/octet-stream'), content };
  });
  validateAttachmentTotals(normalized);
  return normalized;
}

/** A stored file's content; one that cannot be read is named, so the person knows which to take out. */
const readStored = (path: string, filename: string) => fs.readFile(path).catch(() => {
  throw attachmentError(msg`The file "${filename}" cannot be read in UniHub. Remove it from the message to go on.`);
});

/**
 * The composer's files with the content of those it names by `attachment_id`:
 * attachments of the person's own stored messages (a forward's), read here so
 * they do not travel through the browser. The limits are checked before a file is read.
 */
async function filesFromStorage(userId: string, attachments: unknown) {
  if (!Array.isArray(attachments) || !attachments.some(entry => entry?.attachment_id)) return attachments;
  if (attachments.length > 20) throw attachmentError('Too many attachments (max 20)');
  const files = await Promise.all(attachments.map(async entry => {
    if (!entry?.attachment_id) return null;
    const file = await attachmentFileForUser(userId, String(entry.attachment_id));
    if (!file) throw attachmentError(msg`The file "${String(entry.filename || 'attachment')}" is no longer in UniHub. Remove it from the message to go on.`);
    return { ...file, size_bytes: file.size };
  }));
  validateAttachmentTotals(files.filter(file => file !== null));
  return Promise.all(attachments.map(async (entry, index) => {
    const file = files[index];
    return file ? { filename: file.filename, contentType: file.contentType, content: await readStored(file.path, file.filename) } : entry;
  }));
}

// Files use their final unique names, but are invisible to readers until their
// metadata transaction commits. Call discardStagedAttachments on any failure.
async function stageAttachments({ userId, emailId, attachments, root = attachmentsRoot() }: { userId: string; emailId: string; attachments: readonly ComposerAttachment[]; root?: string }): Promise<StagedAttachment[]> {
  const staged: StagedAttachment[] = [];
  if (!attachments.length) return staged;
  const directory = path.join(root, userId);
  await fs.mkdir(directory, { recursive: true });
  try {
    for (const attachment of attachments) {
      const id = crypto.randomUUID();
      const filename = String(attachment.filename || attachment.cid || `attachment-${id}`);
      const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-180) || id;
      const storagePath = path.join(directory, `${emailId}-${id}-${safeFilename}`);
      const row = { id, email_id: emailId, user_id: userId, filename,
        content_type: attachment.contentType || 'application/octet-stream',
        size_bytes: attachment.content.length, storage_path: storagePath,
        content_id: attachment.contentId || attachment.cid || null };
      staged.push(row);
      await fs.writeFile(storagePath, attachment.content, { flag: 'wx', mode: 0o600 });
    }
    return staged;
  } catch (error) {
    await discardStagedAttachments(staged);
    throw error;
  }
}

async function discardStagedAttachments(staged: readonly Pick<StagedAttachment, 'storage_path'>[]) {
  await Promise.all(staged.map(row => fs.rm(row.storage_path, { force: true }).catch(() => {})));
}

async function insertStagedAttachments(connection: SqlExecutor, staged: readonly StagedAttachment[]) {
  for (const row of staged) {
    await connection.execute(
      'INSERT INTO email_attachments (id, email_id, user_id, filename, content_type, size_bytes, storage_path, content_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.email_id, row.user_id, row.filename, row.content_type, row.size_bytes, row.storage_path, row.content_id]
    );
  }
}

function rewriteInlineAttachments(html: string | false | null | undefined, staged: readonly Pick<StagedAttachment, 'id' | 'content_id'>[]) {
  const ids = new Map<string, string>();
  const lengths = new Set<number>();
  for (const attachment of staged) {
    const cid = String(attachment.content_id || '').replace(/^<|>$/g, '');
    if (!cid || ids.has(cid.toLowerCase())) continue;
    ids.set(cid.toLowerCase(), attachment.id);
    lengths.add(cid.length);
  }
  const longestFirst = [...lengths].sort((a, b) => b - a);
  // One pass whatever the number of attachments; a content id has at most 255 characters (mail-import.ts COLUMN_LENGTHS).
  return html ? html.replace(/cid:((?:(?!cid:)[^"<>]){1,255})/gi, (text, rest: string) => {
    const lower = rest.toLowerCase();
    const length = longestFirst.find(size => size <= lower.length && ids.has(lower.slice(0, size)));
    return length ? `/api/mail/attachments/${ids.get(lower.slice(0, length))}${rest.slice(length)}` : text;
  }) : null;
}

// Where the reader shows a picture of the message itself: one written into the HTML (mail-engine/content.ts), of a type
// it allows (imageSource in src/lib/email-privacy.ts). It has no session to load one by its address.
const OWN_PICTURE = /<img\b[^<>]*?\ssrc\s*=\s*(["'])data:(image\/(?:png|jpeg|gif|webp|avif|bmp));base64,/gi;

/**
 * The files of a message that its HTML does not show: what the open message lists and a forward takes along. Many mail
 * programs give every file a Content-ID, so only a picture found in the HTML is left out.
 * shortcut: a picture is found by its type and size, compare the content if two different ones ever share both.
 */
function filesNotShown<T extends Record<string, unknown> | StagedAttachment>(files: readonly T[], html: unknown): T[] {
  const shown = new Set<string>();
  if (typeof html === 'string' && files.some(file => file.content_id)) {
    for (const match of html.matchAll(OWN_PICTURE)) {
      const start = match.index + match[0].length, end = html.indexOf(match[1], start);
      const padding = html.endsWith('==', end) ? 2 : html.endsWith('=', end) ? 1 : 0;
      if (end > start) shown.add(`${match[2].toLowerCase()} ${(end - start) / 4 * 3 - padding}`);
    }
  }
  return files.filter(file => !file.content_id || !shown.has(`${String(file.content_type).toLowerCase()} ${Number(file.size_bytes)}`));
}

interface AttachmentFile { path: string; size: number; filename: string; contentType: string }

/**
 * The stored file of one of the user's attachments, as GET
 * /api/mail/attachments/:id and a download ticket (services/file-tickets.ts)
 * stream it; null when the user has no such attachment or its file is gone.
 * The row proves ownership; the path must stay inside the attachments root.
 */
async function attachmentFileForUser(userId: string, attachmentId: string, executor: SqlExecutor = db): Promise<AttachmentFile | null> {
  const [rows] = await executor.execute<RowDataPacket[]>(
    'SELECT filename, content_type, storage_path FROM email_attachments WHERE id = ? AND user_id = ?', [attachmentId, userId]);
  if (!rows.length) return null;
  const resolved = mailPathUnderRoot('attachment', rows[0].storage_path);
  if (!resolved) throw badRequest('ATTACHMENT_PATH_INVALID', 'Invalid attachment path');
  const stat = await fs.stat(resolved).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error; });
  if (!stat?.isFile()) return null;
  const filename = rows[0].filename || 'download';
  return { path: resolved, size: stat.size, filename, contentType: attachmentContentType(rows[0].content_type, filename) };
}

// Senders often label common files generically; the extension decides then.
function attachmentContentType(declared: string | null, filename: string) {
  // Only the first plain type: browsers read a list such as "video/mp4, text/html" as its last one.
  const first = (declared || '').split(/[;,]/)[0].trim().toLowerCase();
  const type = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(first) ? first : 'application/octet-stream';
  const name = filename.toLowerCase();
  if (name.endsWith('.pdf') && !type.includes('pdf')) return 'application/pdf';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.txt')) return 'text/plain';
  return type;
}

export {
  attachmentFileForUser,
  filesFromStorage,
  readStored,
  normalizeComposerAttachments,
  validateAttachmentTotals,
  stageAttachments,
  discardStagedAttachments,
  insertStagedAttachments,
  rewriteInlineAttachments,
  filesNotShown,
};
