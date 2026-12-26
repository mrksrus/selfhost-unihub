import type { RowDataPacket } from 'mysql2/promise';
import type { ApiError, SqlExecutor, StoredFlag } from '../types';
import type { ClaimedJob } from '../types/mail-engine';
import type { ProtocolConnection, ProtocolError } from '../types/imap-protocol';

import { db } from '../state';
import { log } from '../log';
import { ApiError as HttpError, badRequest, conflict, notFound, refusalError, type Message } from '../http/errors';
import * as imapClient from './mail-imap-client';
import { guardImapConnection, runGuardedImap, closeImapConnection } from './mail-imap-guard';
import { buildImapConnectionConfig } from './mail-host-policy';
import { mailboxGeneration, selectMailbox, fetchEnvelopes } from './mail-engine/transport';
import { withTransaction } from './mail-engine/repository';
import { enqueueJob } from './mail-engine/runtime';
import { evictImapConnections } from './mail-engine/connection-pool';
import { SETTLED } from './mail-engine/operation-states';
import { isVirtualMailFolderName, listAvailableImapFolders, loadMailFolderTree, normalizeMailFolderDisplayName } from './mail-folders';
import { sameGeneration } from './mail-folder-delete';
import { withPersonLock } from './person-lock';
import { publishMailChanged } from './realtime';
import { msg, s, trMaybe } from '../i18n';
import { currentLanguage } from '../i18n/language';

/**
 * Moving and renaming a mail folder: one IMAP RENAME of its path (the server
 * takes the subfolders along), sent once by a `folder_rename` job of the
 * account, and UniHub's rows changed to the new paths in one transaction, so
 * no message is read again and every slug, pin, rule and message state stays.
 * A note in mail_engine_quarantine (reason folder_rename, one per account)
 * is written before the RENAME and removed with the local step; a note left
 * `sent` is settled by the job or by the account's next folder discovery
 * from what the server lists, never by sending RENAME again.
 */
interface Note { from: string; to: string; delimiter: string; uidvalidity: string; mailboxId: string | null; state: 'accepted' | 'sent'; at: string }
interface Found { sourceId: string; note: Note }
interface Account { id: string; user_id: string; email_address: string; is_active?: StoredFlag; disconnected_at?: Date | null }

const REASON = 'folder_rename';
const WAIT_MS = 25000;
// An accepted note whose job has not started by then is dropped: the person was answered long ago.
const ACCEPTED_FOR_MS = 60000;
// The engine's pauses the person's own move lifts (enqueueJob with foreground).
const USER_PAUSES = ['Mail module disabled', 'Mail background paused'];
const fail = (status: number, message: Message): ApiError => refusalError(message, { status });
const gmail = (path: string) => /^\[(Gmail|Google Mail)\]/i.test(path);

async function readNotes(cx: Pick<SqlExecutor, 'execute'>, userId: string, accountId: string, sourceId: string | null = null): Promise<Found[]> {
  const [rows] = await cx.execute<RowDataPacket[]>(`SELECT source_id, evidence_json FROM mail_engine_quarantine
    WHERE user_id = ? AND mail_account_id = ? AND source_table = 'mail_remote_mailboxes' AND reason = ?${sourceId ? ' AND source_id = ?' : ''}`,
  sourceId ? [userId, accountId, REASON, sourceId] : [userId, accountId, REASON]);
  return rows.map(row => ({ sourceId: row.source_id, note: typeof row.evidence_json === 'string' ? JSON.parse(row.evidence_json) : row.evidence_json }));
}
const dropNote = (cx: Pick<SqlExecutor, 'execute'>, userId: string, sourceId: string) => cx.execute(`DELETE FROM mail_engine_quarantine
  WHERE user_id = ? AND source_table = 'mail_remote_mailboxes' AND source_id = ? AND reason = ?`, [userId, sourceId, REASON]);
const expired = (note: Note) => note.state === 'accepted' && Date.now() - Date.parse(note.at) > ACCEPTED_FOR_MS;

/** The slugs of folders with an unfinished move (GET /api/mail/folders `moving`). */
async function movingFolderSlugs(userId: string) {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT f.slug FROM mail_engine_quarantine q
    JOIN mail_remote_mailboxes m ON m.id = q.source_id AND m.user_id = q.user_id
    JOIN mail_folder_remote_boxes b ON b.mail_account_id = m.mail_account_id AND BINARY b.remote_name = BINARY m.remote_name
    JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = q.user_id
    WHERE q.user_id = ? AND q.source_table = 'mail_remote_mailboxes' AND q.reason = ?`, [userId, REASON]);
  return new Set(rows.map(row => row.slug as string));
}

interface MoveRequest { userId: string; folder: { id: string; slug: string; mail_account_id: string | null; special_use?: string | null }; name?: unknown; parentId?: unknown }

// The checks of the request, nothing sent yet; then the note and the job in one transaction.
async function admit({ userId, folder, name, parentId }: MoveRequest) {
  const tree = await loadMailFolderTree(userId);
  const copies = tree.boxes.filter(box => box.id === folder.id);
  if (!copies.length) return null;
  const box = copies[0], accountId = box.mail_account_id, from = box.remote_name;
  if (copies.length > 1 || folder.mail_account_id !== accountId) throw fail(400, 'This folder stands for folders of several mail accounts. Move them at the provider.');
  if (folder.special_use || gmail(from)) throw badRequest('SYSTEM_FOLDER', 'System folders cannot be moved or renamed.');
  const [[account]] = await db.execute<RowDataPacket[]>(`SELECT a.is_active, a.disconnected_at, e.paused_reason FROM mail_accounts a
    LEFT JOIN mail_engine_accounts e ON e.mail_account_id = a.id WHERE a.id = ? AND a.user_id = ?`, [accountId, userId]);
  if (!account || !Number(account.is_active) || account.disconnected_at) throw fail(409, 'The account this folder belongs to is disconnected. Reconnect it first.');
  if (account.paused_reason && !USER_PAUSES.includes(account.paused_reason)) throw fail(409, 'This mail account is paused for another change. Try again in a moment.');
  const [[mailbox]] = await db.execute<RowDataPacket[]>(`SELECT id, uidvalidity, provider_mailbox_id FROM mail_remote_mailboxes
    WHERE user_id = ? AND mail_account_id = ? AND remote_name = ? AND state = 'active'`, [userId, accountId, from]);
  if (!mailbox?.uidvalidity) throw fail(409, 'UniHub has not read this folder on the mail server yet. Sync the account, then try again.');

  const site = tree.sites.get(accountId)!, delimiter = box.delimiter ?? site.delimiter;
  const place = tree.places.get(folder.id)!;
  const own = name === undefined ? place.name : normalizeMailFolderDisplayName(name);
  if (!own) throw badRequest('INVALID_INPUT', 'Folder name is required');
  if (delimiter && own.includes(delimiter)) throw badRequest('INVALID_INPUT', msg`A folder name cannot contain "${delimiter}" on this mail server.`);
  // The parent: a folder of the account on its server, a level above folders, or the top (null).
  const parent = parentId === undefined ? place.parent_id : parentId === null || parentId === '' ? null : String(parentId);
  let parentPath: string | undefined;
  if (parent !== null) {
    const parentBox = tree.boxes.find(item => item.id === parent && item.mail_account_id === accountId);
    parentPath = parentBox?.remote_name ?? tree.parents.find(item => item.id === parent && item.mail_account_id === accountId)?.display_name;
    if (parentPath === undefined || !delimiter) throw badRequest('INVALID_INPUT', 'The folder to move it into is not on this account\'s mail server.');
    if (Number(parentBox?.is_system)) throw badRequest('SYSTEM_FOLDER', 'A folder cannot be moved into a system folder.');
    if (parentPath === from || parentPath.startsWith(from + delimiter)) throw badRequest('INVALID_INPUT', 'A folder cannot be moved into itself or one of its subfolders.');
  }
  const to = parentPath === undefined ? site.root + own : parentPath + delimiter + own;
  if (to === from) return { unchanged: true as const };
  if (gmail(to)) throw badRequest('SYSTEM_FOLDER', 'System folders cannot be moved or renamed.');
  const paths = [...tree.boxes.filter(item => item.mail_account_id === accountId).map(item => item.remote_name),
    ...tree.parents.filter(item => item.mail_account_id === accountId).map(item => item.display_name)];
  if (paths.filter(path => delimiter && path.startsWith(from + delimiter)).some(path => to.length + path.length - from.length > 255) || to.length > 255)
    throw badRequest('INVALID_INPUT', 'The folder name is too long');
  const [sameName] = await db.execute<RowDataPacket[]>(`SELECT id FROM mail_folders WHERE user_id = ? AND id <> ?
    AND (mail_account_id = ? OR is_system = TRUE) AND LOWER(display_name) = LOWER(?) LIMIT 1`, [userId, folder.id, accountId, normalizeMailFolderDisplayName(to)]);
  if (sameName.length || paths.some(path => path !== from && path.toLowerCase() === to.toLowerCase()))
    throw conflict('FOLDER_EXISTS', 'A folder with this name exists there.');

  const note: Note = { from, to, delimiter, uidvalidity: String(mailbox.uidvalidity), mailboxId: mailbox.provider_mailbox_id ?? null, state: 'accepted', at: new Date().toISOString() };
  const job = await withTransaction(async cx => {
    for (const other of await readNotes(cx, userId, accountId)) {
      if (!expired(other.note)) throw fail(409, 'A folder of this account is still being moved. Wait until it is done.');
      await dropNote(cx, userId, other.sourceId);
    }
    await cx.execute(`INSERT INTO mail_engine_quarantine (source_table, source_id, user_id, mail_account_id, reason, evidence_json)
      VALUES ('mail_remote_mailboxes', ?, ?, ?, ?, ?)`, [mailbox.id, userId, accountId, REASON, JSON.stringify(note)]);
    return enqueueJob({ userId, accountId, mailboxId: mailbox.id, kind: REASON, priority: 0, foreground: true }, cx);
  });
  return { accountId, jobId: job.id as string };
}

// What a job's `error` carries back to the waiting request: a code and the person's sentence.
const failed = (code: string, message: Message) => ({ success: false, error: `${code}: ${message}`.slice(0, 255) });
const STATUS: Record<string, number> = { FOLDER_CHANGED: 409, FOLDER_EXISTS: 409, MOVE_EXPIRED: 409 };

/**
 * PUT /api/mail/folders/:slug with a name or a parent, for a folder with a
 * server copy (null for one without: it is renamed in UniHub alone). Answers
 * once the job ran, or `{ pending: true }` when the mail server has not
 * answered within 25 seconds; the folder list shows it `moving` until then.
 */
async function moveMailFolder(request: MoveRequest) {
  const admitted = await withPersonLock(request.userId, () => admit(request));
  if (!admitted) return null;
  if ('unchanged' in admitted) return { pending: false };
  await (require('./mail-sync-control') as typeof import('./mail-sync-control')).runMailOperationsNow(admitted.accountId, { foregroundJobIds: [admitted.jobId] });
  for (const deadline = Date.now() + WAIT_MS; ;) {
    const [[job]] = await db.execute<RowDataPacket[]>('SELECT state, error FROM mail_engine_jobs WHERE id = ? AND user_id = ?', [admitted.jobId, request.userId]);
    if (job?.state === 'idle') return { pending: false };
    if (job?.state === 'paused' || job?.state === 'cancelled') throw fail(409, 'The mail account was paused before the folder was moved. Nothing was changed.');
    if (job?.state === 'error') {
      const [, code = 'MAIL_SERVER_ERROR', message = s('The folder could not be moved.')] = /^([A-Z_]+): (.*)$/s.exec(String(job.error || '')) || [];
      // The job stored its sentence in English: read here in the language of the waiting request.
      throw Object.assign(new HttpError(STATUS[code] ?? 502, code, trMaybe(await currentLanguage(), message)!), { expose: true });
    }
    if (Date.now() >= deadline) return { pending: true };
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

async function connect(account: Account) {
  const config = await buildImapConnectionConfig(account as Parameters<typeof buildImapConnectionConfig>[0], { keepalive: false });
  if (!config) throw new Error('Missing credentials');
  // A click should fail fast, not wait out the read-path timeouts.
  config.imap.connTimeout = 15000; config.imap.authTimeout = 15000; config.imap.socketTimeout = 30000;
  return guardImapConnection(await imapClient.connectImap(config)) as ProtocolConnection;
}

// UniHub's rows under `from` to the same rows under `to`, in one transaction
// with the note's removal (if any). Ids, occurrences, cursors, jobs and slugs stay.
async function relink(userId: string, accountId: string, sourceId: string | null, { from, to, delimiter }: Pick<Note, 'from' | 'to' | 'delimiter'>) {
  // The path itself and, on a server with levels, every path under it.
  const under = (column: string) => delimiter ? `(BINARY ${column} = BINARY ? OR BINARY LEFT(${column}, CHAR_LENGTH(?)) = BINARY ?)` : `BINARY ${column} = BINARY ?`;
  const scope = delimiter ? [from, from + delimiter, from + delimiter] : [from];
  const next = (column: string) => `IF(${under(column)}, CONCAT(?, SUBSTRING(${column}, CHAR_LENGTH(?) + 1)), ${column})`;
  const nextParams = [...scope, to, from];
  const moved = (path: string) => to + path.slice(from.length);
  await withTransaction(async cx => {
    const [boxes] = await cx.execute<RowDataPacket[]>(`SELECT id, remote_name FROM mail_remote_mailboxes
      WHERE user_id = ? AND mail_account_id = ? AND ${under('remote_name')} FOR UPDATE`, [userId, accountId, ...scope]);
    // A retired mailbox on a new name moves aside, under a name no server sends, as ensureMailbox does for a replaced one.
    if (boxes.length) await cx.execute(`UPDATE mail_remote_mailboxes SET remote_name = CONCAT(LEFT(remote_name, 200), '\\0renamed ', id), state = 'missing'
      WHERE user_id = ? AND mail_account_id = ? AND remote_name IN (${boxes.map(() => '?').join(',')})`, [userId, accountId, ...boxes.map(item => moved(item.remote_name))]);
    for (const item of boxes) await cx.execute('UPDATE mail_remote_mailboxes SET remote_name = ? WHERE id = ?', [moved(item.remote_name), item.id]);
    const [links] = await cx.execute<RowDataPacket[]>(`SELECT b.folder_id, b.remote_name, f.is_system FROM mail_folder_remote_boxes b
      JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = ? WHERE b.mail_account_id = ? AND ${under('b.remote_name')} FOR UPDATE`, [userId, accountId, ...scope]);
    for (const link of links) {
      await cx.execute('UPDATE mail_folder_remote_boxes SET remote_name = ? WHERE folder_id = ? AND mail_account_id = ?', [moved(link.remote_name), link.folder_id, accountId]);
      if (!Number(link.is_system)) await cx.execute('UPDATE mail_folders SET display_name = ? WHERE id = ? AND user_id = ?', [normalizeMailFolderDisplayName(moved(link.remote_name)), link.folder_id, userId]);
    }
    for (const [table, column] of [['emails', 'remote_folder'], ['emails', 'source_folder'], ['mail_server_messages', 'source_folder']])
      await cx.execute(`UPDATE ${table} SET ${column} = ${next(column)} WHERE user_id = ? AND mail_account_id = ? AND ${under(column)}`, [...nextParams, userId, accountId, ...scope]);
    // Unsettled message changes act on the new paths: their source, and a move's target and base.
    await cx.execute(`UPDATE mail_writebacks SET remote_folder = ${next('remote_folder')},
        target_value = IF(action = 'move', ${next('target_value')}, target_value), base_value = IF(action = 'move', ${next('base_value')}, base_value)
      WHERE user_id = ? AND mail_account_id = ? AND (state IS NULL OR state NOT IN (${SETTLED.map(() => '?').join(',')}))`,
    [...nextParams, ...nextParams, ...nextParams, userId, accountId, ...SETTLED]);
    if (sourceId) await dropNote(cx, userId, sourceId);
  });
  // A parked session may still have the old path selected.
  evictImapConnections(accountId);
  publishMailChanged(userId, accountId, 'folders');
}

/**
 * The outcome check, after the RENAME's OK, after an answer that never came,
 * and for a `sent` note found later: a complete listing (`listed`, or read
 * now), then STATUS of the new path. Renamed with the generation UniHub knew
 * (or another one after the server's own OK: the folder then counts as
 * reset): UniHub's rows follow. Anything else drops the note; the folders
 * are left to discovery. A server that cannot be reached throws and keeps it.
 */
async function settleRename(connection: ProtocolConnection, { userId, accountId, sourceId, note }: Found & { userId: string; accountId: string },
  { listed = null, answered = false }: { listed?: readonly string[] | null; answered?: boolean } = {}) {
  const names = listed ?? await listAvailableImapFolders(connection, undefined, true);
  const old = names.includes(note.from), renamed = names.includes(note.to);
  const now = renamed && !old ? await mailboxGeneration(connection, note.to) : null;
  if (now && (answered || sameGeneration({ uidvalidity: note.uidvalidity, mailbox_id: note.mailboxId }, { uidvalidity: now.uidvalidity, mailbox_id: now.mailboxId }))) {
    try {
      await relink(userId, accountId, sourceId, note);
      return 'renamed';
    } catch (error) {
      log.warn('MAIL', 'A renamed folder could not be followed in UniHub; the next sync reads it as a new folder', undefined, error);
    }
  }
  await dropNote(db, userId, sourceId);
  return old && !renamed ? 'unchanged' : 'unproven';
}

const outcomeResult = (outcome: string) => outcome === 'renamed' ? { success: true }
  : outcome === 'unchanged' ? failed('MAIL_SERVER_ERROR', 'The mail server did not rename the folder. Nothing was changed.')
    : failed('MOVE_UNPROVEN', 'UniHub could not confirm the move on the mail server. The folders are read again at the next sync.');

/** The `folder_rename` job, under the account lease and lock (runDurableMutationJob). */
async function runFolderRenameJob({ job, account, runnable, fence }: { job: ClaimedJob; account: Account | undefined; runnable: boolean; fence: () => Promise<unknown> }): Promise<{ success?: boolean; paused?: boolean; error?: string }> {
  const userId = job.user_id, accountId = job.mail_account_id;
  const [found] = job.mailbox_id ? await readNotes(db, userId, accountId, job.mailbox_id) : [];
  if (!found) return failed('MOVE_EXPIRED', 'This move is no longer waiting. Refresh the folders.');
  const { note } = found, context = { userId, accountId, ...found };
  // Run again after a lost lease (started before this claim): RENAME is never sent by a second run.
  const rerun = !!job.started_at && new Date(job.started_at).getTime() < new Date((job as { heartbeat_at?: Date }).heartbeat_at ?? 0).getTime();
  if (note.state === 'accepted' && (expired(note) || rerun)) {
    await dropNote(db, userId, found.sourceId);
    return failed('MOVE_EXPIRED', 'The move waited too long and was not sent. Try again.');
  }
  if (!account || !runnable) {
    if (note.state === 'accepted') await dropNote(db, userId, found.sourceId);
    return { paused: true };
  }
  let connection: ProtocolConnection | undefined, sent = note.state === 'sent';
  try {
    try { connection = await connect(account); } catch (error) {
      log.warn('MAIL', 'Could not connect to move a folder', { provider: 'imap' }, error);
      if (note.state === 'accepted') await dropNote(db, userId, found.sourceId);
      return failed('MAIL_SERVER_ERROR', msg`Could not connect to the mail server (${account.email_address}).`);
    }
    if (note.state === 'sent') return outcomeResult(await settleRename(connection, context));
    const refuse = async (code: string, message: Message) => { await dropNote(db, userId, found.sourceId); return failed(code, message); };
    const delimiters = new Map<string, string>();
    const names = await listAvailableImapFolders(connection, undefined, true, null, delimiters);
    const before = names.includes(note.from) ? await mailboxGeneration(connection, note.from) : null;
    if (!before || delimiters.get(note.from) !== note.delimiter
      || !sameGeneration({ uidvalidity: note.uidvalidity, mailbox_id: note.mailboxId }, { uidvalidity: before.uidvalidity, mailbox_id: before.mailboxId }))
      return refuse('FOLDER_CHANGED', 'The folder changed on the mail server since it was shown. Nothing was moved. Sync the account, then try again.');
    if (names.some(name => name === note.to || (note.delimiter && name.startsWith(note.to + note.delimiter))))
      return refuse('FOLDER_EXISTS', 'A folder with this name exists there.');
    await fence();
    await db.execute(`UPDATE mail_engine_quarantine SET evidence_json = JSON_SET(evidence_json, '$.state', 'sent')
      WHERE user_id = ? AND source_table = 'mail_remote_mailboxes' AND source_id = ? AND reason = ?`, [userId, found.sourceId, REASON]);
    sent = true;
    try {
      await runGuardedImap(connection, () => connection!.mailboxRename(note.from, note.to));
    } catch (error) {
      const reply = error as ProtocolError & { responseText?: string };
      if (reply?.responseStatus) {
        await dropNote(db, userId, found.sourceId);
        return failed('MAIL_SERVER_ERROR', msg`The mail server did not rename the folder: ${String(reply.responseText || reply.responseStatus).slice(0, 150)}`);
      }
      // No answer: the RENAME may have run. Checked on a new connection, never sent again.
      log.warn('MAIL', 'A folder RENAME went unanswered', { provider: 'imap' }, error);
      closeImapConnection(connection);
      connection = undefined;
      connection = await connect(account);
      return outcomeResult(await settleRename(connection, context));
    }
    return outcomeResult(await settleRename(connection, context, { answered: true }));
  } catch (error) {
    // Before the RENAME nothing happened; after it, the note stays for the next discovery.
    if (!sent) await dropNote(db, userId, found.sourceId);
    if ((error as ApiError).code === 'MAIL_WORKER_FENCED') throw error;
    log.warn('MAIL', 'A folder move could not be checked on the mail server', { provider: 'imap' }, error);
    return failed('MAIL_SERVER_ERROR', 'The mail server did not answer. UniHub checks the folder again at the next sync.');
  } finally {
    if (connection) closeImapConnection(connection);
  }
}

/** Folder discovery, before it registers or retires anything: every `sent` note of the account settled from its own listing. */
async function settleFolderRenames(connection: ProtocolConnection, account: Account, listed: readonly string[]) {
  for (const found of await readNotes(db, account.user_id, account.id)) {
    if (found.note.state === 'sent') await settleRename(connection, { userId: account.user_id, accountId: account.id, ...found }, { listed });
    else if (expired(found.note)) await dropNote(db, account.user_id, found.sourceId);
  }
}

// A message's identity across folders: Message-ID, size and arrival; without a Message-ID, size, arrival and subject.
function mailKey(messageId: unknown, size: unknown, arrived: unknown, subject: unknown) {
  const at = arrived ? new Date(arrived as string).getTime() : NaN;
  if (!Number.isSafeInteger(Number(size)) || !Number.isFinite(at)) return null;
  const id = bareMessageId(messageId), when = new Date(Math.floor(at / 1000) * 1000).toISOString();
  return id ? `id\0${id}\0${size}\0${when}` : `subject\0${size}\0${when}\0${String(subject || '(No subject)').trim()}`;
}
const bareMessageId = (value: unknown) => String(value ?? '').trim().replace(/^<(.*)>$/, '$1');
interface Matched { occurrence: string; email: string; source: string; slug: string | null; to: string; uid: number; uidvalidity: number }

/**
 * Folder discovery, before it registers or retires anything: a folder renamed
 * or moved in another mail program is followed with the same local step, when
 * this listing proves it. Proof is the MAILBOXID UniHub stored for the vanished
 * folder; without one, a new path one level renamed (the folder itself or a
 * parent) with the same UIDVALIDITY whose sampled UIDs answer the stored
 * Message-IDs. Every folder under the renamed level must map the same way; an
 * empty one needs only its generation. Where that proves nothing, the mail of
 * each new folder is matched one to one to items whose only copies were in
 * folders the server no longer lists (mailKey); the matches are returned for
 * moveMatchedMail, and a new folder that holds exactly the mail of one old
 * folder that vanished now takes over that folder (its link, so its id, slug,
 * pins and rules). Any
 * error follows nothing more: the rest is read as new, as before.
 */
async function followOutsideRenames(account: Account, listed: readonly string[], delimiter: string, signal?: AbortSignal): Promise<Matched[]> {
  const userId = account.user_id, accountId = account.id;
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT m.id, m.remote_name, m.state, m.uidvalidity, m.provider_mailbox_id, m.special_use,
      f.id AS folder_id, f.slug, f.is_system, f.mail_account_id AS owner
    FROM mail_remote_mailboxes m
    LEFT JOIN mail_folder_remote_boxes b ON b.mail_account_id = m.mail_account_id AND BINARY b.remote_name = BINARY m.remote_name
    LEFT JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = m.user_id
    WHERE m.user_id = ? AND m.mail_account_id = ?`, [userId, accountId]);
  const [links] = await db.execute<RowDataPacket[]>('SELECT remote_name FROM mail_folder_remote_boxes WHERE mail_account_id = ?', [accountId]);
  const shown = new Set(listed), known = new Set([...rows, ...links].map(row => row.remote_name as string));
  const active = rows.filter(row => row.state === 'active');
  const vanished = active.filter(row => !shown.has(row.remote_name));
  // A path UniHub already has (a retired mailbox coming back, a folder made in UniHub) is never a renamed one.
  const fresh = listed.filter(name => !known.has(name) && !isVirtualMailFolderName(name));
  const gone = rows.filter(row => row.state === 'missing' || vanished.includes(row));
  if (!gone.length || !fresh.length) return [];
  // Nothing to follow: no folder vanished in this listing, and the retired ones hold no mail.
  if (!vanished.length && !(await db.execute<RowDataPacket[]>(`SELECT 1 FROM mail_remote_occurrences WHERE user_id = ? AND presence = 'present'
    AND mailbox_id IN (${gone.map(() => '?').join(',')}) LIMIT 1`, [userId, ...gone.map(row => row.id)]))[0].length) return [];
  const own = (row: RowDataPacket) => !row.special_use && !Number(row.is_system) && row.owner === accountId;
  const split = (path: string) => delimiter ? path.split(delimiter) : [path];
  const under = (path: string, level: string) => path === level || (!!delimiter && path.startsWith(level + delimiter));
  // The level two paths differ at, when they differ at exactly one: that level was renamed, with everything under it.
  const renamedLevel = (from: string, to: string) => {
    const a = split(from), b = split(to), differ = a.flatMap((part, index) => part === b[index] ? [] : [index]);
    return a.length === b.length && differ.length === 1 ? differ[0] : -1;
  };
  let connection: ProtocolConnection | undefined;
  try {
    connection = await connect(account);
    const generations = new Map<string, Awaited<ReturnType<typeof mailboxGeneration>>>();
    for (const name of fresh) generations.set(name, await mailboxGeneration(connection, name));
    const samples = new Map<string, RowDataPacket[]>(), answers = new Map<string, boolean>();
    // How `name` is proven to be the stored mailbox `row`: by its id, by its mail, as an empty one of the same generation, or not.
    const proof = async (row: RowDataPacket, name: string, placed: boolean): Promise<'id' | 'mail' | 'empty' | false> => {
      const now = generations.get(name);
      if (!now || !row.uidvalidity || !own(row)) return false;
      if (row.provider_mailbox_id && now.mailboxId) return row.provider_mailbox_id === now.mailboxId && 'id';
      if (!placed || now.uidvalidity !== String(row.uidvalidity)) return false;
      if (!samples.has(row.id)) samples.set(row.id, (await db.execute<RowDataPacket[]>(`SELECT o.uid, e.message_id FROM mail_remote_occurrences o
        JOIN emails e ON e.id = o.email_id AND e.user_id = o.user_id
        WHERE o.user_id = ? AND o.mailbox_id = ? AND o.uidvalidity = ? AND o.presence = 'present' AND e.message_id IS NOT NULL
        ORDER BY o.uid DESC LIMIT 5`, [userId, row.id, row.uidvalidity]))[0]);
      const stored = samples.get(row.id)!;
      if (!stored.length) return 'empty';
      const key = `${row.id}\0${name}`;
      if (!answers.has(key)) {
        const box = await selectMailbox(connection!, { folder: name, readOnly: true, signal });
        const mail = await fetchEnvelopes(connection!, { folder: name, uidvalidity: box.uidvalidity, range: stored.map(item => Number(item.uid)).join(',') }, { signal });
        answers.set(key, stored.every(item => bareMessageId(item.message_id) !== '' && bareMessageId(mail.get(Number(item.uid))?.messageId) === bareMessageId(item.message_id)));
      }
      return answers.get(key)! && 'mail';
    };
    // Each vanished mailbox's one proven new path, and the level that was renamed.
    const pairs = new Map<string, string>(), claims = new Map<string, number>(), roots = new Map<string, { from: string; to: string; id: string }>();
    for (const row of vanished) {
      const found: { name: string; how: string }[] = [];
      for (const name of fresh) {
        const how = await proof(row, name, renamedLevel(row.remote_name, name) >= 0);
        if (how === 'id' || how === 'mail') found.push({ name, how });
      }
      if (found.length !== 1) continue;
      const [{ name, how }] = found, level = renamedLevel(row.remote_name, name);
      pairs.set(row.id, name); claims.set(name, (claims.get(name) ?? 0) + 1);
      const root = how === 'id' || level < 0 ? { from: row.remote_name, to: name }
        : { from: split(row.remote_name).slice(0, level + 1).join(delimiter), to: split(name).slice(0, level + 1).join(delimiter) };
      roots.set(`${root.from}\0${root.to}`, { ...root, id: row.id });
    }
    const followed: { from: string; to: string }[] = [], moved = new Set<string>();
    for (const { from, to, id } of [...roots.values()].sort((a, b) => a.from.length - b.from.length)) {
      if (claims.get(pairs.get(id)!) !== 1 || followed.some(done => under(from, done.from))) continue;
      const members = active.filter(item => under(item.remote_name, from));
      let proven = true;
      for (const row of members) {
        const name = to + row.remote_name.slice(from.length), pair = pairs.get(row.id);
        // A folder still listed was not renamed, even when its path is under the renamed level.
        if (shown.has(row.remote_name)) { proven = false; break; }
        if (pair ? pair !== name || claims.get(name) !== 1 : !fresh.includes(name) || claims.has(name) || !await proof(row, name, true)) { proven = false; break; }
      }
      if (!proven) continue;
      try {
        await relink(userId, accountId, null, { from, to, delimiter });
        followed.push({ from, to });
        for (const row of members) moved.add(row.id);
      } catch (error) {
        log.warn('MAIL', 'A folder renamed in another mail program could not be followed; it is read as a new folder', undefined, error);
      }
    }

    // Message by message: the mail of each new folder no proof covered, against items whose present copies are all in gone mailboxes.
    const open = fresh.filter(name => !followed.some(done => under(name, done.to)));
    const sources = gone.filter(row => !moved.has(row.id)), sourceIds = sources.map(row => row.id as string);
    if (!open.length || !sources.length) return [];
    const list = sourceIds.map(() => '?').join(',');
    const [items] = await db.execute<RowDataPacket[]>(`SELECT o.id AS occurrence, o.mailbox_id, o.internal_date, e.id AS email, e.message_id, e.subject, e.raw_bytes, e.folder
      FROM mail_remote_occurrences o JOIN emails e ON e.id = o.email_id AND e.user_id = o.user_id AND e.mail_account_id = o.mail_account_id
      WHERE o.user_id = ? AND o.mail_account_id = ? AND o.presence = 'present' AND o.mailbox_id IN (${list})
        AND e.is_legacy = FALSE AND COALESCE(e.is_draft, FALSE) = FALSE AND e.raw_bytes IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM mail_remote_occurrences live WHERE live.email_id = o.email_id AND live.user_id = o.user_id
          AND live.presence = 'present' AND live.mailbox_id NOT IN (${list}))`, [userId, accountId, ...sourceIds, ...sourceIds]);
    if (!items.length) return [];
    const stored = new Map<string, RowDataPacket[]>(), served = new Map<string, { to: string; uid: number; uidvalidity: number }[]>(), held = new Map<string, number>();
    const add = <T>(map: Map<string, T[]>, key: string | null, value: T) => { if (key) map.set(key, [...map.get(key) ?? [], value]); };
    for (const item of items) add(stored, mailKey(item.message_id, item.raw_bytes, item.internal_date, item.subject), item);
    for (const name of open) {
      const box = await selectMailbox(connection, { folder: name, readOnly: true, signal });
      if (!connection.mailbox || !connection.mailbox.exists) continue;
      const mails = await fetchEnvelopes(connection, { folder: name, uidvalidity: box.uidvalidity, range: '1:*' }, { signal });
      held.set(name, mails.size);
      for (const [uid, mail] of mails) add(served, mailKey(mail.messageId, mail.size, mail.internalDate, mail.subject), { to: name, uid, uidvalidity: box.uidvalidity });
    }
    // One to one: a key that stands twice on either side matches nothing.
    const matched: Matched[] = [];
    for (const [key, [item, ...more]] of stored) {
      const [at, ...others] = served.get(key) ?? [];
      if (!at || more.length || others.length) continue;
      const source = sources.find(row => row.id === item.mailbox_id)!;
      matched.push({ occurrence: item.occurrence, email: item.email, source: source.id, slug: source.slug ?? null, ...at });
    }
    // A new folder takes over the old one only when it holds exactly the old one's mail: all of it, and nothing else.
    for (const name of open) {
      const into = matched.filter(item => item.to === name), from = new Set(into.map(item => item.source));
      const source = sources.find(row => from.size === 1 && row.id === [...from][0]);
      // Only a folder that vanished in this listing is taken over; one retired long ago keeps its own place.
      if (!source?.folder_id || !own(source) || !vanished.includes(source) || into.length !== held.get(name)
        || into.length !== items.filter(item => item.mailbox_id === source.id).length) continue;
      try {
        await withTransaction(async cx => {
          await cx.execute('UPDATE mail_folder_remote_boxes SET remote_name = ? WHERE folder_id = ? AND mail_account_id = ? AND BINARY remote_name = BINARY ?', [name, source.folder_id, accountId, source.remote_name]);
          await cx.execute('UPDATE mail_folders SET display_name = ? WHERE id = ? AND user_id = ?', [normalizeMailFolderDisplayName(name), source.folder_id, userId]);
        });
      } catch (error) {
        log.warn('MAIL', 'A folder renamed in another mail program kept a new name; its mail still follows', undefined, error);
      }
    }
    return matched;
  } catch (error) {
    if (signal?.aborted) throw error;
    log.warn('MAIL', 'Folders renamed in another mail program could not be checked; their mail is read as new', { provider: 'imap' }, error);
    return [];
  } finally {
    if (connection) closeImapConnection(connection);
  }
}

/**
 * After discovery registered the new folders, before it retires the gone ones:
 * each matched item's copy moves to its message in the new folder, so the scan
 * knows it and nothing is downloaded again. An item filed in its old folder is
 * filed in the new one; read, star, snooze, notes and links stay on the item.
 */
async function moveMatchedMail(account: Account, matched: Matched[], registered: { remoteName: string; slug: string }[]) {
  for (const name of new Set(matched.map(item => item.to))) {
    const slug = registered.find(folder => folder.remoteName === name)?.slug;
    const [[mailbox]] = await db.execute<RowDataPacket[]>("SELECT id, uidvalidity FROM mail_remote_mailboxes WHERE mail_account_id = ? AND user_id = ? AND remote_name = ? AND state = 'active'",
      [account.id, account.user_id, name]);
    const into = matched.filter(item => item.to === name);
    // The folder read since the listing is another generation: its mail is read as new.
    if (!slug || !mailbox || Number(mailbox.uidvalidity) !== into[0].uidvalidity) continue;
    try {
      await withTransaction(async cx => {
        for (const item of into) {
          const [moved] = await cx.execute<import('mysql2/promise').ResultSetHeader>(`UPDATE mail_remote_occurrences SET mailbox_id = ?, uidvalidity = ?, uid = ?
            WHERE id = ? AND mailbox_id = ? AND user_id = ? AND presence = 'present'`, [mailbox.id, item.uidvalidity, item.uid, item.occurrence, item.source, account.user_id]);
          if (moved.affectedRows !== 1) continue;
          await cx.execute(`UPDATE IGNORE mail_server_messages SET source_folder = ?, imap_uid = ?, imap_uidvalidity = ?
            WHERE email_id = ? AND user_id = ? AND mail_account_id = ?`, [name, item.uid, item.uidvalidity, item.email, account.user_id, account.id]);
          await cx.execute(`UPDATE emails SET remote_folder = ?, remote_uid = ?, remote_uidvalidity = ?, source_folder = ?, imap_uid = ?, imap_uidvalidity = ?,
              folder = IF(folder <=> ?, ?, folder) WHERE id = ? AND user_id = ?`,
          [name, item.uid, item.uidvalidity, name, item.uid, item.uidvalidity, item.slug, slug, item.email, account.user_id]);
        }
      });
    } catch (error) {
      log.warn('MAIL', 'Mail of a folder renamed in another mail program could not be followed; it is read as new', undefined, error);
    }
  }
  if (matched.length) publishMailChanged(account.user_id, account.id, 'folders');
}

export { followOutsideRenames, moveMatchedMail, moveMailFolder, movingFolderSlugs, runFolderRenameJob, settleFolderRenames };
