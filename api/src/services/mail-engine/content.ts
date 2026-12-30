import type { FileHandle } from 'node:fs/promises';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AddressObject, Attachment, EmailAddress } from 'mailparser';
import type { StoredFlag } from '../../types';
import type { ClaimedJob } from '../../types/mail-engine';
import type { ProtocolConnection } from '../../types/imap-protocol';

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cellBars, hasLongWord, markCells, textOf } from '../html-text';
import { rawRoot } from '../mail-storage';

interface RawArchiveRow {
  raw_format?: string;
  raw_verified?: StoredFlag;
  raw_bytes?: number | string | null;
  raw_sha256?: string | null;
  raw_storage_path?: string | null;
  remote_missing?: StoredFlag;
  remote_folder?: unknown;
  source_folder?: unknown;
  remote_uid?: unknown;
  imap_uid?: unknown;
  remote_uidvalidity?: unknown;
  imap_uidvalidity?: unknown;
  import_complete?: StoredFlag;
}
interface ArchiveOptions { root?: string; userId?: string | null; maxBytes?: number }
interface BodyInput {
  db: Pool;
  connection: ProtocolConnection;
  account: { id: string; user_id: string; sync_mode?: string };
  folder: { folderName: string; dbFolderName: string };
  mailboxId: string;
  signal?: AbortSignal;
  job?: ClaimedJob | null;
  report?: (input: { phase: string; processed: number; total: null }) => unknown | Promise<unknown>;
}

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
// Sized for the largest allowed message on a slow provider (Gmail can serve
// large messages at well under 1 MB/s); also the FETCH's own guard deadline. A
// stalled transfer still ends after the job's socket inactivity timeout.
const DEFAULT_TIMEOUT_MS = 300_000;
// Deadline codes of fetchRawBounded and the per-command guard: data arrived,
// but the whole message did not within the deadline.
const BODY_DEADLINE_CODES = new Set(['MAIL_BODY_TIMEOUT', 'MAIL_IMAP_TIMEOUT']);
// HTML larger than this is stored and shown as it is, but not converted to the
// plain text that search and previews read: the conversion runs synchronously
// on the process that serves every request, and a message may be 50 MiB.
const MAX_HTML_TO_TEXT_CHARS = 2 * 1024 * 1024;
// Up to here mailparser's worst case, a word joined from many pieces, stays under a second; its time grows with the square of the size.
const MAX_PARSER_TEXT_CHARS = 128 * 1024;

// All pictures written into one message's HTML together, as base64 text.
const MAX_OWN_PICTURES_CHARS = 20 * 1024 * 1024;

const percentDecoded = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

/**
 * A message's own pictures written into its HTML: the reader's sandboxed frame
 * has no session to load them with. A `cid:` address may spell the picture's id
 * with percent codes (RFC 2392). An SVG is left out: a few nested elements in
 * one can freeze the page that shows it.
 */
function withOwnPictures(html: string, attachments: readonly Attachment[]) {
  const pictures = new Map<string, Attachment>();
  for (const attachment of attachments) {
    if (attachment.cid && /^image\/\w+$/i.test(attachment.contentType) && !pictures.has(attachment.cid)) pictures.set(attachment.cid, attachment);
  }
  let room = MAX_OWN_PICTURES_CHARS;
  return html.replace(/\bcid:([^'"\s]{1,256})/g, (link, id: string) => {
    const picture = pictures.get(id) ?? pictures.get(percentDecoded(id));
    const size = picture ? Math.ceil(picture.content.length / 3) * 4 : 0;
    if (!picture || size > room) return link;
    room -= size;
    return `data:${picture.contentType};base64,${picture.content.toString('base64')}`;
  });
}

async function parseMessage(raw: Buffer) {
  const { simpleParser } = require('mailparser') as typeof import('mailparser');
  const parse = (message: Buffer, limit = MAX_HTML_TO_TEXT_CHARS, skipHtmlToText = false) => simpleParser(message, { maxHtmlLengthToParse: limit, keepCidLinks: true, skipHtmlToText });
  // mailparser judges each HTML part alone, so the parts of a message share the amount. Every one of them names its type.
  const parts = raw.toString('latin1').match(/text\/html/gi)?.length || 1;
  // A message that is only HTML gets its text below, where its table cells are kept apart: mailparser joins them.
  const onlyHtml = /^content-type:\s*text\/html\b/im.test(raw.subarray(0, (raw.indexOf('\r\n\r\n') + 1 || raw.indexOf('\n\n') + 1)).toString('latin1'));
  let parsed = await parse(raw, MAX_PARSER_TEXT_CHARS / parts, onlyHtml);
  if (!parsed.html) return parsed;
  // mailparser makes text of HTML only when that is the whole message, not beside a file or a picture.
  const noText = !parsed.text?.trim() && !parsed.textConversionError;
  if ((noText || parsed.textConversionError) && parsed.html.length <= MAX_HTML_TO_TEXT_CHARS) {
    // Larger HTML gets mailparser's text too, unless it has such a word: then the tags are dropped in one pass.
    if (parsed.html.length > MAX_PARSER_TEXT_CHARS && hasLongWord(parsed.html)) parsed.text = textOf(parsed.html, (require('he') as { decode(text: string): string }).decode);
    // The HTML alone goes through it again, without the addresses of its own pictures.
    else if (noText) {
      const html = markCells(parsed.html.replace(/\bcid:[^'"\s>]*/gi, '')).replace(/<tr(?=[\s>])/gi, '<br>$&');
      parsed.text = cellBars((await parse(Buffer.from(`Content-Type: text/html; charset=utf-8\r\n\r\n${html}`), 2 * MAX_HTML_TO_TEXT_CHARS)).text ?? '').replace(/\n{3,}/g, '\n\n').trim();
    }
    else parsed = await parse(raw);
  }
  parsed.html = withOwnPictures(parsed.html || '', parsed.attachments);
  return parsed;
}
// A server-side SQL error carries a SQLSTATE (mysql2); a lost connection, a
// local or a filesystem error does not. Deadlocks and lock waits are transient.
function isDatabaseRefusal(error: unknown) {
  const { code, sqlState } = (error ?? {}) as NodeJS.ErrnoException & { sqlState?: string };
  if (typeof sqlState !== 'string' || !sqlState) return false;
  return !(require('./repository') as typeof import('./repository')).isDeadlock(error) && code !== 'ER_LOCK_WAIT_TIMEOUT';
}
const uint32 = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'bigint') return null;
  if (!/^[0-9]+$/.test(String(value))) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 0xffffffff ? n : null;
};

function requireRawBuffer(raw: unknown, maxBytes = DEFAULT_MAX_BYTES) {
  if (!Buffer.isBuffer(raw)) throw Object.assign(new TypeError('Provider raw message must be exact octets (Buffer)'), { code: 'MAIL_RAW_NOT_OCTETS' });
  if (raw.length > maxBytes) throw Object.assign(new Error('Provider message exceeds body byte budget'), { code: 'MAIL_BODY_TOO_LARGE' });
  return raw;
}
function rawDigest(raw: Buffer) { return crypto.createHash('sha256').update(raw).digest('hex'); }
function safePath(root: string, userId: unknown, emailId: unknown) {
  if (!/^[0-9a-f-]{36}$/i.test(String(emailId)) || !/^[0-9a-f-]{36}$/i.test(String(userId))) {
    throw new Error('Invalid archive owner or item identifier');
  }
  return path.join(path.resolve(root), String(userId), `${emailId}-${crypto.randomUUID()}.eml`);
}

// The published file is immutable. A crash before DB commit leaves only an
// orphan; it cannot leave a committed row pointing at a partially written file.
async function publishRaw({ root, userId, emailId, raw, maxBytes = DEFAULT_MAX_BYTES }: { root: string; userId: string; emailId: string; raw: Buffer; maxBytes?: number }) {
  requireRawBuffer(raw, maxBytes);
  const finalPath = safePath(root, userId, emailId);
  const directory = path.dirname(finalPath);
  await fs.mkdir(directory, { recursive: true });
  const tempPath = `${finalPath}.part`;
  let handle: FileHandle | null | undefined;
  try {
    handle = await fs.open(tempPath, 'wx', 0o600);
    await handle.writeFile(raw);
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tempPath, finalPath);
    const dirHandle = await fs.open(directory, 'r');
    try { await dirHandle.sync(); } finally { await dirHandle.close(); }
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.rm(tempPath, { force: true }).catch(() => {});
    // Never remove a published file: DB COMMIT may already be in progress.
    throw error;
  }
  return { rawStoragePath: finalPath, rawSha256: rawDigest(raw), rawBytes: raw.length, rawFormat: 'exact_octets', rawVerified: true };
}

async function readVerifiedArchive(row: RawArchiveRow | null | undefined, { root, userId = null, maxBytes = DEFAULT_MAX_BYTES }: ArchiveOptions = {}) {
  if (userId != null && !/^[0-9a-f-]{36}$/i.test(String(userId))) return null;
  if (row?.raw_format !== 'exact_octets' || !(row.raw_verified === true || row.raw_verified === 1 || row.raw_verified === '1')) return null;
  if (!Number.isSafeInteger(Number(row.raw_bytes)) || Number(row.raw_bytes) < 0 || Number(row.raw_bytes) > maxBytes) return null;
  if (!/^[a-f0-9]{64}$/i.test(String(row.raw_sha256 || ''))) return null;
  const full = path.resolve(row.raw_storage_path || '');
  const base = path.resolve(root || rawRoot(), ...(userId == null ? [] : [String(userId)]));
  if (!full.startsWith(`${base}${path.sep}`)) return null;
  let handle: FileHandle | null | undefined;
  try {
    handle = await fs.open(full, (require('node:fs') as typeof import('node:fs')).constants.O_RDONLY | (require('node:fs') as typeof import('node:fs')).constants.O_NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== Number(row.raw_bytes)) return null;
    const content = await handle.readFile();
    return content.length === Number(row.raw_bytes) && rawDigest(content) === row.raw_sha256!.toLowerCase() ? content : null;
  } catch { return null; }
  finally { if (handle) await handle.close(); }
}
async function verifyArchive(row: RawArchiveRow | null | undefined, options: ArchiveOptions = {}) {
  return await readVerifiedArchive(row, options) !== null;
}

async function eligibleForProviderErasure({ row, sourceFolder, uid, uidValidity, selectedUidValidity, root }: { row: RawArchiveRow; sourceFolder: unknown; uid: unknown; uidValidity: unknown; selectedUidValidity: unknown; root: string }) {
  const expected = uint32(uidValidity), selected = uint32(selectedUidValidity), sourceUid = uint32(uid);
  if (!expected || !selected || expected !== selected || !sourceUid || !sourceFolder ||
    row?.remote_missing === true || row?.remote_missing === 1 || row?.remote_missing === '1') return false;
  if (String(row.remote_folder || row.source_folder) !== String(sourceFolder)
    || uint32(row.remote_uid ?? row.imap_uid) !== sourceUid
    || uint32(row.remote_uidvalidity ?? row.imap_uidvalidity) !== expected
    || !(row.import_complete === true || row.import_complete === 1 || row.import_complete === '1')) return false;
  return verifyArchive(row, { root });
}

async function fetchRawBounded(transport: typeof import('./transport'), connection: ProtocolConnection, address: { folder: string; uidvalidity: number; uid: number }, { maxBytes = DEFAULT_MAX_BYTES, timeoutMs = DEFAULT_TIMEOUT_MS, signal }: { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal } = {}) {
  if (signal?.aborted) throw Object.assign(new Error('Body fetch cancelled'), { code: 'MAIL_SYNC_CANCELLED' });
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => {
    (require('../mail-imap-guard') as typeof import('../mail-imap-guard')).closeImapConnection(connection);
    reject(Object.assign(new Error('Body fetch deadline exceeded'), { code: 'MAIL_BODY_TIMEOUT' }));
  }, timeoutMs); });
  try {
    const result = await Promise.race([transport.fetchRawMessage(connection,
      { folder: address.folder, uidvalidity: address.uidvalidity, uid: address.uid, maxBytes }, { signal, timeoutMs }), timeout]);
    if (signal?.aborted) throw Object.assign(new Error('Body fetch cancelled'), { code: 'MAIL_SYNC_CANCELLED' });
    return requireRawBuffer(result?.raw, maxBytes);
  } finally { clearTimeout(timer); }
}

/** mailparser gives one AddressObject, or an array for repeated headers; group members nest under .group. */
function parsedAddresses(field: AddressObject | AddressObject[] | undefined): string[] {
  const flatten = (entries: EmailAddress[]): string[] =>
    entries.flatMap(entry => entry.group ? flatten(entry.group) : entry.address ? [entry.address] : []);
  return (Array.isArray(field) ? field : field ? [field] : []).flatMap(object => flatten(object.value || []));
}

// One body job imports up to BODY_SLICE_MESSAGES messages, each committed on
// its own, before it hands the account lease back. A job per message made a
// large backlog wait out every other stream's continuation, one message at a
// time. The time budget keeps an interactive yield and other accounts prompt.
const BODY_SLICE_MESSAGES = 25;
const BODY_SLICE_MS = 20_000;
async function processBodySlice({ maxMessages = BODY_SLICE_MESSAGES, maxMs = BODY_SLICE_MS, now = Date.now, ...input }: BodyInput & { maxMessages?: number; maxMs?: number; now?: () => number }) {
  const { signal, report = () => {} } = input;
  const started = now();
  let processed = 0, deferred = 0, emailId: string | null | undefined = null;
  while (processed + deferred < maxMessages && now() - started < maxMs) {
    if (signal?.aborted) throw Object.assign(new Error('Body fetch cancelled'), { code: 'MAIL_SYNC_CANCELLED' });
    const item = await processBodyItem(input);
    if (!item.processed && !item.deferred) return { processed, deferred, emailId, more: false };
    if (item.deferred) deferred++;
    // The deadline closed the session; the continuation reconnects.
    if (item.connectionLost) return { processed, deferred, emailId, more: true };
    else { processed++; emailId = item.emailId; await report({ phase: 'bodies', processed, total: null }); }
  }
  return { processed, deferred, emailId, more: true };
}
async function processBodyItem({ db, connection, account, folder, mailboxId, signal, job = null }: BodyInput) {
  const transport = require('./transport') as typeof import('./transport');
  const runtime = require('./runtime') as typeof import('./runtime');
  const markDeferred = async (emailId: string, state = 'deferred') => (require('./repository') as typeof import('./repository')).withTransaction(async cx => {
    if (job) await runtime.assertFence({ accountId: account.id, jobId: job.id,
      workerId: job.lease_owner, generation: job.worker_generation }, cx);
    await cx.execute(`UPDATE emails SET content_state = ? WHERE id = ? AND user_id = ? AND mail_account_id = ?
      AND import_complete = FALSE`, [state, emailId, account.user_id, account.id]);
  }, db);
  const [rows] = await db.execute<(RowDataPacket & RawArchiveRow & { occurrence_id: string; uid: number; uidvalidity: number; email_id: string; is_read: StoredFlag; arrived_at: Date })[]>(`SELECT o.id AS occurrence_id, o.uid, o.uidvalidity, o.email_id,
      e.raw_storage_path, e.raw_sha256, e.raw_bytes, e.raw_format, e.raw_verified,
      e.import_complete, e.message_id, e.is_read, COALESCE(o.internal_date, e.created_at) AS arrived_at
    FROM mail_remote_occurrences o JOIN emails e ON e.id = o.email_id AND e.user_id = o.user_id
    JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id AND m.uidvalidity = o.uidvalidity AND m.state = 'active'
    WHERE o.user_id = ? AND o.mail_account_id = ? AND o.mailbox_id = ? AND o.presence = 'present'
      AND e.content_state = 'queued' AND e.import_complete = FALSE
    ORDER BY o.uid DESC LIMIT 1`, [account.user_id, account.id, mailboxId]);
  if (!rows.length) return { processed: 0, more: false };
  const row = rows[0];
  if (job) await runtime.assertFence({ accountId: account.id, jobId: job.id, workerId: job.lease_owner,
    generation: job.worker_generation }, db);
  const selected = await transport.selectMailbox(connection, { folder: folder.folderName, readOnly: true, signal });
  if (uint32(selected.uidvalidity) !== uint32(row.uidvalidity)) throw new Error('Body source epoch changed');
  let raw;
  try {
    raw = await fetchRawBounded(transport, connection, { folder: folder.folderName,
      uidvalidity: uint32(row.uidvalidity)!, uid: uint32(row.uid)! }, { signal });
  } catch (error) {
    if ((error as Error).message === 'Raw fetch must return exactly one message') {
      // The raw FETCH also rejects malformed/multiple replies. It cannot by
      // itself prove absence. Confirm an exact, complete same-epoch UID window
      // before considering a retained local archive.
      if (job) await runtime.assertFence({ accountId: account.id, jobId: job.id,
        workerId: job.lease_owner, generation: job.worker_generation }, db);
      if (signal?.aborted) throw error;
      const probe = await transport.fetchMetadataWindow(connection, { folder: folder.folderName,
        uidvalidity: uint32(row.uidvalidity)!, startUid: uint32(row.uid)!, endUid: uint32(row.uid)!,
        maxMessages: 1, maxBytes: 1024 * 1024 }, { signal });
      const present = (require('./sync') as typeof import('./sync')).validateWindowReply(probe,
        { start: uint32(row.uid)!, end: uint32(row.uid)! }, uint32(row.uidvalidity)!);
      if (present.length) throw error;
      // Only previously verified exact octets inside this owner's archive root
      // may repair the import; an unverified legacy file is not provider proof.
      raw = await readVerifiedArchive(row, { root: (require('../mail') as typeof import('../mail')).MAIL_RAW_STORAGE_ROOT, userId: account.user_id });
      if (!raw) throw error;
    } else if (['MAIL_IMAP_LIMIT', 'MAIL_BODY_TOO_LARGE'].includes((error as NodeJS.ErrnoException).code || '')) {
      await markDeferred(row.email_id);
      return { processed: 0, deferred: true, reason: 'byte_budget', more: true };
    } else if (BODY_DEADLINE_CODES.has((error as NodeJS.ErrnoException).code || '') && !signal?.aborted) {
      // Newest first, a message that never arrives in time would be picked
      // again by every job and block the mailbox. Set it aside; a manual sync
      // queues it again (enqueuePendingBodies).
      await markDeferred(row.email_id, 'slow');
      return { processed: 0, deferred: true, reason: 'timeout', connectionLost: true, more: true };
    } else throw error;
  }
  if (job) await runtime.assertFence({ accountId: account.id, jobId: job.id, workerId: job.lease_owner,
    generation: job.worker_generation }, db);
  let parsed;
  try { parsed = await parseMessage(raw); }
  catch (error) {
    await markDeferred(row.email_id);
    return { processed: 0, deferred: true, reason: 'parse_failure', more: true };
  }
  const address = parsed.from?.value?.[0];
  const smime = await (require('../smime-open') as typeof import('../smime-open')).openSmime(raw, parsed, new Date(row.arrived_at), { userId: account.user_id, accountId: account.id });
  const { persistImportedMessage } = require('../mail-import') as typeof import('../mail-import');
  let result;
  try {
    result = await persistImportedMessage({ db, account, accountId: account.id, folderName: folder.folderName,
      uid: row.uid, uidValidity: row.uidvalidity, existingEmail: { id: row.email_id, raw_storage_path: row.raw_storage_path },
      messageId: parsed.messageId || null, fullEmail: raw, parsed: { ...parsed, ...smime.content }, smime: smime.columns, fromAddress: address?.address || 'unknown',
      fromName: address?.name || null, toAddresses: parsedAddresses(parsed.to), ccAddresses: parsedAddresses(parsed.cc),
      folder: folder.dbFolderName, isRead: !!row.is_read,
      archiveRaw: data => publishRaw({ root: (require('../mail') as typeof import('../mail')).MAIL_RAW_STORAGE_ROOT, ...data, raw: data.rawEmail as Buffer }),
      enqueueDeletion: (require('../mail') as typeof import('../mail')).recordMailServerMessageForDeletion,
      validateOccurrence: async (cx, emailId) => {
        if (job) await runtime.assertFence({ accountId: account.id, jobId: job.id,
          workerId: job.lease_owner, generation: job.worker_generation }, cx);
        const [[occ]] = await cx.execute<(RowDataPacket & { email_id: string })[]>(`SELECT o.email_id FROM mail_remote_occurrences o JOIN mail_remote_mailboxes m ON m.id=o.mailbox_id
          WHERE o.id=? AND o.user_id=? AND o.mail_account_id=? AND o.mailbox_id=? AND o.uidvalidity=? AND o.uid=?
            AND o.presence='present' AND m.uidvalidity=o.uidvalidity AND m.state='active' FOR UPDATE`,
        [row.occurrence_id, account.user_id, account.id, mailboxId, row.uidvalidity, row.uid]);
        if (!occ || occ.email_id !== emailId) throw new Error('Body occurrence changed before archive commit');
      } });
  } catch (error) {
    // A row the database refuses (ER_DATA_TOO_LONG, a constraint) would be
    // picked, downloaded and refused again by every job, newest first, and
    // block the mailbox behind it. Set it aside like a parse failure; the
    // provider keeps the message and the rolled-back import released no held
    // notification. A deadlock keeps the job's retry; a transport, storage,
    // fence or cancellation failure is not the message's fault and ends the
    // job as before, so a full disk or a lost connection defers nothing.
    if (signal?.aborted || !isDatabaseRefusal(error)) throw error;
    // Operator log only, the code and never the SQL message: ER_DUP_ENTRY would quote the value.
    console.error(`[MAIL BODY] message ${row.email_id} could not be stored and was set aside:`, (error as NodeJS.ErrnoException).code || 'Error');
    await markDeferred(row.email_id);
    return { processed: 0, deferred: true, reason: 'persist_failure', more: true };
  }
  return { processed: 1, emailId: result.emailId, more: true };
}

export {
  DEFAULT_MAX_BYTES,
  DEFAULT_TIMEOUT_MS,
  BODY_SLICE_MESSAGES,
  BODY_SLICE_MS,
  requireRawBuffer,
  rawDigest,
  publishRaw,
  readVerifiedArchive,
  verifyArchive,
  eligibleForProviderErasure,
  fetchRawBounded,
  parseMessage,
  processBodySlice,
  MAX_HTML_TO_TEXT_CHARS,
  uint32,
};
