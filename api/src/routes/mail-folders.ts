import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { RouteRequest, ApiError, SqlExecutor } from '../types';
import { folderConnections } from '../services/mail-folder-reconciliation';
import { deleteMailFolder, folderServerCopies, SERVER_DELETE_VALUES } from '../services/mail-folder-delete';
import { folderCounts, folderMembershipSql } from '../services/mail-folder-view';
import { moveMailFolder, movingFolderSlugs } from '../services/mail-folder-move';
import { keepsSnoozedInLists } from '../services/mail-snooze';
import { getScopedSettings } from '../services/settings';
import { filingAccountId, folderAcceptsAccount } from '../services/mail-filing';
import crypto from 'crypto';
import * as mailWritebacks from '../services/mail-writebacks';
import { ensureMailbox } from '../services/mail-engine/repository';
import { db } from '../state';
import {
  MAIL_SENDER_RULE_MATCH_TYPES,
  normalizeMailSenderRuleInput,
  SYSTEM_MAIL_FOLDER_SET,
  normalizeMailFolderSlug,
  normalizeMailFolderDisplayName,
  allocateCollisionSafeMailFolderSlug,
  createRemoteMailFolderForUserAccounts,
  loadMailFoldersForUser,
  loadMailFolderTree,
  mailFolderRoles,
  toBooleanFlag,
  resolveMailSenderTargetFolder,
  createMailRoutingContext,
} from '../services/mail';
import { validateUserMailFolder, routeError } from './mail-route-helpers';
import { recordActivity } from '../services/activity';
import { msg } from '../i18n';

type Request = RouteRequest & { url: string; params: Record<string, string> };
interface Input {
  slug?: unknown;
  display_name?: unknown;
  name?: unknown;
  position?: unknown;
  mail_account_id?: unknown;
  parent_id?: unknown;
  match_type?: unknown;
  match_value?: unknown;
  target_folder?: unknown;
  priority?: unknown;
  is_active?: unknown;
  account_id?: unknown;
  mode?: unknown;
  apply?: unknown;
  cursor?: unknown;
  limit?: unknown;
}
interface Move { email_id: string; next_folder: string; rule_id?: string | null }
interface Original extends RowDataPacket {
  id: string;
  folder: string;
  mail_account_id: string;
  filing_account_id: string | null;
  sync_mode: string;
}
type Folder = NonNullable<Parameters<typeof folderAcceptsAccount>[0]> & { id: string; display_name: string; position?: number; special_use?: string | null };

const MAIL_PAUSED_ERRORS = new Set(['Mail restore in progress', 'Mail module is disabled', 'Mail is paused']);
const senderRuleChunk = 500;

// Sort-now moves use the same path as moving mail by hand: Sync accounts queue
// a move on the mail server, Download accounts change the local folder only.
// Messages moved or refiled since the scan are left alone.
async function applySenderRuleMoves(userId: string, updates: Move[], originals: Map<string, Original>, links: Map<string, string[]>) {
  const totals = { applied: 0, queued: 0, skipped: 0 };
  const byFolder = new Map<string, string[]>();
  for (const item of updates) {
    const original = originals.get(item.email_id)!;
    const remote = original.sync_mode === 'sync' && filingAccountId(original) === original.mail_account_id;
    // A Sync message can only move to a folder that exists on its own server.
    if (remote && !(links.get(item.next_folder) || []).includes(original.mail_account_id)) { totals.skipped++; continue; }
    if (!byFolder.has(item.next_folder)) byFolder.set(item.next_folder, []);
    byFolder.get(item.next_folder)!.push(item.email_id);
  }
  const unchanged: NonNullable<Parameters<typeof mailWritebacks.mutateMessages>[3]> = async (_connection, selected) => {
    for (const email of selected) {
      const original = originals.get(email.id)!;
      if (email.is_legacy || email.folder !== original.folder || email.mail_account_id !== original.mail_account_id
        || (email.filing_account_id ?? null) !== (original.filing_account_id ?? null)) {
        throw Object.assign(new Error('Message changed since sorting started'), { status: 409 });
      }
    }
  };
  const ruleOf = new Map(updates.map(item => [item.email_id, item.rule_id ?? null]));
  const move = async (ids: string[], folder: string) => {
    // One Activity entry per batch, naming the rules that filed it.
    const rules = [...new Set(ids.map(id => ruleOf.get(id)).filter((id): id is string => !!id))];
    const result = await mailWritebacks.mutateMessages(userId, ids, { move: folder }, unchanged, { activity: { details: { what: 'sort_now', rules } } });
    totals.applied += ids.length;
    totals.queued += result.operation_ids?.length || 0;
  };
  for (const [folder, ids] of byFolder) {
    for (let i = 0; i < ids.length; i += senderRuleChunk) {
      const chunk = ids.slice(i, i + senderRuleChunk);
      try {
        await move(chunk, folder);
      } catch (error) {
        if (MAIL_PAUSED_ERRORS.has((error as ApiError).message) || !((error as ApiError).status! >= 400 && (error as ApiError).status! < 500)) throw error;
        // One blocked message refuses the whole batch; retry one by one.
        for (const id of chunk) {
          try { await move([id], folder); } catch (single) {
            if (MAIL_PAUSED_ERRORS.has((single as ApiError).message) || !((single as ApiError).status! >= 400 && (single as ApiError).status! < 500)) throw single;
            totals.skipped++;
          }
        }
      }
    }
  }
  return totals;
}

async function getMailFolderRowsWithCounts(userId: string, accountId: string | null = null) {
  const folders: Folder[] = await loadMailFoldersForUser(userId);
  const countsByFolder = new Map<string, { total_count: number; unread_count: number }>();
  for (const row of await folderCounts(userId, await keepsSnoozedInLists(userId), accountId)) {
    const counts = countsByFolder.get(row.folder!) ?? { total_count: 0, unread_count: 0 };
    countsByFolder.set(row.folder!, { total_count: counts.total_count + row.total_count, unread_count: counts.unread_count + row.unread_count });
  }
  const links = await folderConnections(userId);
  const copies = await folderServerCopies(userId);
  const tree = await loadMailFolderTree(userId);
  const moving = await movingFolderSlugs(userId);
  const pinned = Object.entries(await getScopedSettings('mail_account', userId)).map(([account, settings]) => [account, settings.pinned_folders.value] as const);
  const [legacyRows] = await db.execute<RowDataPacket[]>('SELECT folder, COUNT(*) AS count FROM emails WHERE user_id = ? AND is_legacy = TRUE GROUP BY folder', [userId]);
  const legacyCounts = new Map(legacyRows.map(row => [row.folder, Number(row.count)]));
  for (const row of legacyRows) {
    if (!folders.some(folder => folder.slug === row.folder)) folders.push({ id: `legacy:${row.folder}`, slug: row.folder,
      display_name: row.folder || '(Unnamed folder)', is_system: false, mail_account_id: null, position: 999 });
  }
  return [...folders.filter(folder => !accountId || (accountId === 'legacy' ? legacyCounts.has(folder.slug)
    : folderAcceptsAccount(folder, accountId, links))),
  // A level on the mail server that is no folder here: listed so its subfolders have a parent; it cannot be opened.
  ...tree.parents.filter(parent => !accountId || parent.mail_account_id === accountId).map(parent => ({ ...parent, slug: parent.id, is_system: false, position: 999, selectable: false })),
  ].map((folder: Folder & { selectable?: boolean }) => ({
    // Its parent in the tree and its own name there; a folder that stands alone has its whole name.
    parent_id: null, name: folder.display_name, selectable: true, ...tree.places.get(folder.id),
    ...folder,
    // What a notification filter's 'role:<role>' matches (Settings' folder picker).
    roles: mailFolderRoles(folder),
    connected_account_ids: links.get(folder.slug) || [],
    // What deleting it at the provider names (FolderDeleteRequest).
    server_copies: copies.get(folder.slug) || [],
    // Its place among each mail account's pinned folders, by account id; a folder no account pins has none.
    pins: Object.fromEntries(pinned.flatMap(([account, refs]) => { const place = refs.indexOf(`folder:${folder.id}`); return place === -1 ? [] : [[account, place]]; })),
    // A move or rename of it waits for the mail server's answer.
    moving: moving.has(folder.slug),
    legacy_count: legacyCounts.get(folder.slug) || 0,
    total_count: countsByFolder.get(folder.slug)?.total_count || 0,
    unread_count: countsByFolder.get(folder.slug)?.unread_count || 0,
  }));
}

async function persistRemoteMailFolderBoxes(userId: string, folderId: string, remoteFolder: Awaited<ReturnType<typeof createRemoteMailFolderForUserAccounts>>, connection: SqlExecutor) {
  for (const account of remoteFolder?.accounts || []) {
    if (account.status === 'failed') continue;
    await connection.execute(
      `INSERT INTO mail_folder_remote_boxes (folder_id, mail_account_id, remote_name)
       VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE remote_name = VALUES(remote_name)`,
      [folderId, account.accountId, account.remoteName]
    );
    // The generation of a folder UniHub just created, stored as discovery stores it.
    if ('generation' in account && account.generation) await ensureMailbox({ userId, accountId: account.accountId, folderName: account.remoteName,
      epoch: account.generation.uidvalidity, metadata: { providerMailboxId: account.generation.mailboxId } }, connection);
  }
}

function encodeSenderRuleBackfillCursor(email: { received_at_cursor?: unknown; id?: unknown } | null) {
  const receivedAt = String(email?.received_at_cursor || '');
  const id = String(email?.id || '');
  return receivedAt && id ? Buffer.from(JSON.stringify({ receivedAt, id })).toString('base64url') : null;
}

function decodeSenderRuleBackfillCursor(value: unknown) {
  if (!value) return null;
  try {
    const cursor = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    const receivedAt = String(cursor?.receivedAt || '');
    const id = String(cursor?.id || '');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(receivedAt) || !id || id.length > 128) throw new Error('invalid cursor');
    return { receivedAt, id };
  } catch {
    const error: ApiError = new Error('Invalid backfill cursor');
    (error as ApiError).status! = 400;
    throw error;
  }
}

/** Whether the person has a rule for the same sender and the same account (or all accounts); two would hide which one applies. */
async function hasSameRule(userId: string, matchType: string, matchValue: string, accountId: string | null) {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT 1 FROM mail_sender_rules WHERE user_id = ? AND match_type = ? AND LOWER(TRIM(match_value)) = ? AND mail_account_id <=> ? LIMIT 1',
    [userId, matchType, matchValue, accountId]);
  return rows.length > 0;
}
// A new object each time: the boundary takes the status out of it.
const sameRule = () => ({ error: 'There is already a rule for this sender.', status: 409 });

export = {
  'GET /api/mail/folders': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const accountId = new URL(req.url, 'http://localhost').searchParams.get('account_id') || null;
      return { folders: await getMailFolderRowsWithCounts(userId, accountId) };
    } catch (error) {
      console.error('List mail folders error:', error);
      return routeError(error, 'Failed to load mail folders');
    }
  },

  'POST /api/mail/folders': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const accountId = String(body?.mail_account_id || '').trim();
      if (!accountId) return { error: 'Select one mail account before creating a folder', status: 400 };
      const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? AND is_active = TRUE LIMIT 1', [accountId, userId]);
      if (!accounts.length) return { error: 'Active mail account not found', status: 400 };
      const name = normalizeMailFolderDisplayName(body?.display_name || body?.name);
      if (!name) return { error: 'Folder name is required', status: 400 };
      // On the server a folder's name is its path: inside the chosen parent, or beside the account's other folders.
      const tree = await loadMailFolderTree(userId);
      const site = tree.sites.get(accountId) ?? { delimiter: '', root: '' };
      if (site.delimiter && name.includes(site.delimiter)) return { error: msg`A folder name cannot contain "${site.delimiter}" on this mail server. To make a subfolder, choose the folder it goes inside.`, status: 400 };
      const parentId = String(body?.parent_id || '');
      const parentPath = tree.boxes.find(box => box.id === parentId && box.mail_account_id === accountId)?.remote_name
        ?? tree.parents.find(parent => parent.id === parentId && parent.mail_account_id === accountId)?.display_name;
      if (parentId && (parentPath === undefined || !site.delimiter)) return { error: 'The folder to create it in is not on this account\'s mail server', status: 400 };
      const remoteName = parentPath === undefined ? site.root + name : parentPath + site.delimiter + name;
      const displayName = normalizeMailFolderDisplayName(remoteName);
      if (remoteName.length > 255) return { error: 'The folder name is too long', status: 400 };
      const requestedSlug = normalizeMailFolderSlug(body?.slug || displayName);
      if (!requestedSlug) return { error: 'Folder slug is invalid', status: 400 };
      if (requestedSlug === 'all' || requestedSlug === 'starred') {
        return { error: 'Folder slug is reserved', status: 400 };
      }
      const [sameName] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM mail_folders WHERE user_id = ? AND (mail_account_id = ? OR is_system = TRUE) AND LOWER(display_name) = LOWER(?) LIMIT 1',
        [userId, accountId, displayName]
      );
      if (sameName.length > 0) return { error: 'Folder already exists', status: 409 };
      const [mappedName] = await db.execute<RowDataPacket[]>(
        `SELECT f.id FROM mail_folder_remote_boxes b JOIN mail_folders f ON f.id = b.folder_id
         WHERE f.user_id = ? AND b.mail_account_id = ? AND LOWER(b.remote_name) = LOWER(?) LIMIT 1`,
        [userId, accountId, displayName]);
      if (mappedName.length) return { error: 'This provider folder is already represented, possibly under Legacy shared. Choose a different name.', status: 409 };
      const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_folders WHERE user_id = ? AND slug = ? LIMIT 1', [userId, requestedSlug]);
      const slug = existing.length > 0
        ? await allocateCollisionSafeMailFolderSlug(userId, displayName)
        : requestedSlug;
      const [positionRows] = await db.execute<RowDataPacket[]>(
        'SELECT COALESCE(MAX(position), 90) AS max_position FROM mail_folders WHERE user_id = ?',
        [userId]
      );
      const position = Number(positionRows[0]?.max_position || 90) + 10;
      // Remote creation may be partially successful. Persist successes so retrying is safe.
      const remoteFolder = await createRemoteMailFolderForUserAccounts(userId, remoteName, accountId, remoteName === name ? undefined : site.delimiter);
      // A subfolder exists only on its server: one the server did not create is not kept.
      const refused = remoteName === name ? undefined : remoteFolder.accounts.find(account => account.status === 'failed');
      if (refused) return { error: msg`The mail server did not create the folder: ${'error' in refused ? refused.error : 'unknown error'}`, status: 502 };
      const folderId = crypto.randomUUID();
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        await connection.execute(
          `INSERT INTO mail_folders (id, user_id, mail_account_id, slug, display_name, is_system, position)
           VALUES (?, ?, ?, ?, ?, FALSE, ?)`,
          [folderId, userId, accountId, slug, displayName, position]
        );
        await persistRemoteMailFolderBoxes(userId, folderId, remoteFolder, connection);
        await recordActivity({ module: 'mail', action: 'created', itemType: 'folder', ownerId: userId, itemId: slug, details: { account: accountId } }, connection);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      const folders = await getMailFolderRowsWithCounts(userId);
      return { folder: folders.find(folder => folder.slug === slug) || null, folders, remoteFolder };
    } catch (error) {
      console.error('Create mail folder error:', error);
      return routeError(error, 'Failed to create mail folder');
    }
  },

  'PUT /api/mail/folders/:slug': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      // A level that holds only folders has no mailbox whose identity a move could keep.
      if (String(req.params.slug).startsWith('path:')) return { error: 'Move its folders one by one.', status: 400 };
      const slug = normalizeMailFolderSlug(req.params.slug);
      if (!slug) return { error: 'Folder is required', status: 400 };
      const [folders] = await db.execute<RowDataPacket[]>(
        'SELECT * FROM mail_folders WHERE user_id = ? AND slug = ? LIMIT 1',
        [userId, slug]
      );
      if (!folders.length) return { error: 'Folder not found', status: 404 };
      const folder = folders[0];
      const has = (key: string) => Object.prototype.hasOwnProperty.call(body || {}, key);
      const renaming = has('display_name') || has('name');
      // A folder on a mail server is renamed and moved there (FolderMoveRequest); a system or UniHub-only folder is renamed here alone.
      if (!folder.is_system && (renaming || has('parent_id'))) {
        const moved = await moveMailFolder({ userId, folder: folder as Parameters<typeof moveMailFolder>[0]['folder'],
          name: renaming ? body.display_name || body.name || '' : undefined, parentId: has('parent_id') ? body.parent_id : undefined });
        if (moved) {
          await recordActivity({ module: 'mail', action: has('parent_id') ? 'moved' : 'changed', itemType: 'folder', ownerId: userId, itemId: slug });
          return { ...(moved.pending ? { pending: true, status: 202 } : {}), folders: await getMailFolderRowsWithCounts(userId) };
        }
      }
      if (has('parent_id')) return { error: folder.is_system ? 'System folders cannot be moved or renamed.' : 'Only a folder on a mail server can be moved.', status: 400 };
      const updates = [];
      const params = [];
      if (renaming) {
        const displayName = normalizeMailFolderDisplayName(body.display_name || body.name);
        if (!displayName) return { error: 'Folder name is required', status: 400 };
        updates.push('display_name = ?');
        params.push(displayName);
      }
      if (Object.prototype.hasOwnProperty.call(body || {}, 'position')) {
        const position = Number.parseInt(String(body.position), 10);
        if (!Number.isFinite(position)) return { error: 'Position must be a number', status: 400 };
        updates.push('position = ?');
        params.push(position);
      }
      if (updates.length === 0) return { error: 'No fields to update', status: 400 };
      params.push(folder.id, userId);
      await db.execute(`UPDATE mail_folders SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`, params);
      // A new position alone is reordering, which is not recorded.
      if (renaming) await recordActivity({ module: 'mail', action: 'changed', itemType: 'folder', ownerId: userId, itemId: slug });
      const updatedFolders = await getMailFolderRowsWithCounts(userId);
      return { folder: updatedFolders.find(item => item.slug === slug) || null, folders: updatedFolders };
    } catch (error) {
      if (!(error as ApiError).status) console.error('Update mail folder error:', error);
      return routeError(error, 'Failed to update mail folder');
    }
  },

  // `?server=1` deletes a server folder on the mail server as well, with its
  // messages, and the body names the copies shown (FolderDeleteRequest);
  // without it only a folder that exists just in UniHub can go.
  'DELETE /api/mail/folders/:slug': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const slug = normalizeMailFolderSlug(req.params.slug);
      if (!slug) return { error: 'Folder is required', status: 400 };
      const url = new URL(req.url, `http://${req.headers.host}`);
      const server = SERVER_DELETE_VALUES.includes(url.searchParams.get('server') || '');
      const result = await deleteMailFolder({ userId, slug, server, copies: (body as { copies?: unknown } | null)?.copies });
      await recordActivity({ module: 'mail', action: 'deleted', itemType: 'folder', ownerId: userId, itemId: slug, details: { server } });
      return { deleted: true, ...result, folders: await getMailFolderRowsWithCounts(userId) };
    } catch (error) {
      if (!(error as ApiError).status) console.error('Delete mail folder error:', error);
      return routeError(error, 'Failed to delete mail folder');
    }
  },

  // Mail accounts endpoints

  'GET /api/mail/sender-rules': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const accountId = String(url.searchParams.get('account_id') || '').trim();
      const matchType = String(url.searchParams.get('match_type') || '').trim().toLowerCase();
      const where = ['r.user_id = ?'];
      const params = [userId];
      if (accountId) {
        where.push('(r.mail_account_id IS NULL OR r.mail_account_id = ?)');
        params.push(accountId);
      }
      if (matchType) {
        if (!MAIL_SENDER_RULE_MATCH_TYPES.has(matchType)) return { error: 'Invalid match_type filter', status: 400 };
        where.push('r.match_type = ?');
        params.push(matchType);
      }
      const [rules] = await db.execute<RowDataPacket[]>(
        `SELECT r.id, r.user_id, r.mail_account_id, r.match_type, LOWER(TRIM(r.match_value)) AS match_value, r.target_folder, r.priority, r.is_active, r.created_at, r.updated_at,
                a.email_address AS account_email
         FROM mail_sender_rules r
         LEFT JOIN mail_accounts a ON a.id = r.mail_account_id
         WHERE ${where.join(' AND ')}
         ORDER BY r.is_active DESC, r.priority ASC, r.match_type ASC, r.created_at ASC`,
        params
      );
      return { rules: rules || [] };
    } catch (error) {
      console.error('List mail sender rules error:', error);
      return routeError(error, 'Failed to load sender rules');
    }
  },

  'POST /api/mail/sender-rules': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const parsed = normalizeMailSenderRuleInput(body?.match_type, body?.match_value);
      if (parsed.error) return { error: parsed.error, status: 400 };
      const targetFolder = normalizeMailFolderSlug(body?.target_folder);
      const folderValidation = await validateUserMailFolder(userId, targetFolder);
      if (folderValidation.error) return folderValidation;
      const accountId = String(body?.mail_account_id || '').trim() || null;
      if (folderValidation.accountId && folderValidation.accountId !== accountId) {
        return { error: 'This folder requires a rule for its own mail account', status: 400 };
      }
      if (accountId) {
        const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? LIMIT 1', [accountId, userId]);
        if (!accounts.length) return { error: 'Invalid mail_account_id', status: 400 };
      }
      if (await hasSameRule(userId, parsed.matchType!, parsed.matchValue!, accountId)) return sameRule();
      const priorityNumber = Number.parseInt(String(body?.priority ?? '100'), 10);
      const priority = Number.isFinite(priorityNumber) ? priorityNumber : 100;
      const isActive = body?.is_active === undefined ? true : !!body.is_active;
      const ruleId = crypto.randomUUID();
      await db.execute(
        `INSERT INTO mail_sender_rules (id, user_id, mail_account_id, match_type, match_value, target_folder, priority, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [ruleId, userId, accountId, parsed.matchType!, parsed.matchValue!, targetFolder, priority, isActive ? 1 : 0]
      );
      await recordActivity({ module: 'mail', action: 'created', itemType: 'rule', ownerId: userId, itemId: ruleId, to: targetFolder });
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT id, user_id, mail_account_id, match_type, match_value, target_folder, priority, is_active, created_at, updated_at FROM mail_sender_rules WHERE id = ? LIMIT 1',
        [ruleId]
      );
      return { rule: rows[0] || null };
    } catch (error) {
      console.error('Create mail sender rule error:', error);
      return routeError(error, 'Failed to create sender rule');
    }
  },

  'PUT /api/mail/sender-rules/:id': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    const ruleId = req.params.id;
    if (!ruleId) return { error: 'Rule id is required', status: 400 };
    try {
      const [existingRows] = await db.execute<RowDataPacket[]>('SELECT * FROM mail_sender_rules WHERE id = ? AND user_id = ? LIMIT 1', [ruleId, userId]);
      if (!existingRows.length) return { error: 'Rule not found', status: 404 };
      const existing = existingRows[0];
      const nextMatchType = body?.match_type !== undefined ? body.match_type : existing.match_type;
      const nextMatchValue = body?.match_value !== undefined ? body.match_value : existing.match_value;
      const parsed = normalizeMailSenderRuleInput(nextMatchType, nextMatchValue);
      if (parsed.error) return { error: parsed.error, status: 400 };
      const nextTargetFolder = body?.target_folder !== undefined ? normalizeMailFolderSlug(body.target_folder) : existing.target_folder;
      const folderValidation = await validateUserMailFolder(userId, nextTargetFolder);
      if (folderValidation.error) return folderValidation;
      const accountId = body?.mail_account_id !== undefined
        ? (String(body.mail_account_id || '').trim() || null)
        : (existing.mail_account_id || null);
      if (folderValidation.accountId && folderValidation.accountId !== accountId) {
        return { error: 'This folder requires a rule for its own mail account', status: 400 };
      }
      if (accountId) {
        const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? LIMIT 1', [accountId, userId]);
        if (!accounts.length) return { error: 'Invalid mail_account_id', status: 400 };
      }
      // Only when the edit makes it the same: one of two that are the same already can still be paused.
      const moved = parsed.matchType !== existing.match_type || parsed.matchValue !== String(existing.match_value).trim().toLowerCase() || accountId !== (existing.mail_account_id || null);
      if (moved && await hasSameRule(userId, parsed.matchType!, parsed.matchValue!, accountId)) return sameRule();
      const priorityCandidate = body?.priority !== undefined ? body.priority : existing.priority;
      const parsedPriority = Number.parseInt(String(priorityCandidate), 10);
      const priority = Number.isFinite(parsedPriority) ? parsedPriority : 100;
      const isActive = body?.is_active !== undefined ? !!body.is_active : toBooleanFlag(existing.is_active);
      await db.execute(
        `UPDATE mail_sender_rules
         SET mail_account_id = ?, match_type = ?, match_value = ?, target_folder = ?, priority = ?, is_active = ?
         WHERE id = ? AND user_id = ?`,
        [accountId, parsed.matchType!, parsed.matchValue!, nextTargetFolder, priority, isActive ? 1 : 0, ruleId, userId]
      );
      await db.execute('DELETE FROM mail_folder_rule_overrides WHERE rule_id = ?', [ruleId]);
      await recordActivity({ module: 'mail', action: 'changed', itemType: 'rule', ownerId: userId, itemId: ruleId, from: String(existing.target_folder), to: nextTargetFolder });
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT id, user_id, mail_account_id, match_type, match_value, target_folder, priority, is_active, created_at, updated_at FROM mail_sender_rules WHERE id = ? LIMIT 1',
        [ruleId]
      );
      return { rule: rows[0] || null };
    } catch (error) {
      console.error('Update mail sender rule error:', error);
      return routeError(error, 'Failed to update sender rule');
    }
  },

  'DELETE /api/mail/sender-rules/:id': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    const ruleId = req.params.id;
    if (!ruleId) return { error: 'Rule id is required', status: 400 };
    try {
      const [result] = await db.execute<ResultSetHeader>('DELETE FROM mail_sender_rules WHERE id = ? AND user_id = ? LIMIT 1', [ruleId, userId]);
      if (!result.affectedRows) return { error: 'Rule not found', status: 404 };
      await recordActivity({ module: 'mail', action: 'deleted', itemType: 'rule', ownerId: userId, itemId: ruleId });
      return { deleted: true };
    } catch (error) {
      console.error('Delete mail sender rule error:', error);
      return routeError(error, 'Failed to delete sender rule');
    }
  },

  'POST /api/mail/sender-rules/backfill': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    try {
      const accountId = String(body?.account_id || '').trim() || null;
      const applyChanges = body?.mode === 'apply' || body?.apply === true;
      const cursor = decodeSenderRuleBackfillCursor(body?.cursor);
      const requestedLimit = Number.parseInt(String(body?.limit ?? '1000'), 10);
      const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 5000) : 1000;
      if (accountId) {
        const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ? LIMIT 1', [accountId, userId]);
        if (!accounts.length) return { error: 'Invalid account_id', status: 400 };
      }
      // Inbox as the mail views show it: on Sync accounts the server's folders
      // decide, not the folder stored when the message first arrived.
      const where = ['e.user_id = ?', 'e.is_legacy = FALSE', `EXISTS (SELECT 1 FROM emails WHERE emails.id = e.id AND ${folderMembershipSql})`,
        'e.from_address IS NOT NULL', "TRIM(e.from_address) <> ''"];
      const params = [userId, 'inbox', 'inbox', 'inbox'];
      if (accountId) {
        where.push('COALESCE(e.filing_account_id, e.mail_account_id) = ?');
        params.push(accountId);
      }
      if (cursor) {
        where.push('(e.received_at < ? OR (e.received_at = ? AND e.id < ?))');
        params.push(cursor.receivedAt, cursor.receivedAt, cursor.id);
      }
      const [emailRows] = await db.execute<Original[]>(
        `SELECT e.id, e.mail_account_id, e.filing_account_id, e.from_address, e.folder, a.sync_mode,
                DATE_FORMAT(e.received_at, '%Y-%m-%d %H:%i:%s.%f') AS received_at_cursor
         FROM emails e
         LEFT JOIN mail_accounts a ON a.id = e.mail_account_id AND a.user_id = e.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY e.received_at DESC, e.id DESC
         LIMIT ${limit + 1}`,
        params
      );
      const hasMore = (emailRows || []).length > limit;
      const emails = (emailRows || []).slice(0, limit);
      const nextCursor = hasMore ? encodeSenderRuleBackfillCursor(emails[emails.length - 1]) : null;
      const perAccountRules = new Map<string, Awaited<ReturnType<typeof createMailRoutingContext>>>();
      const folders = new Map((await loadMailFoldersForUser(userId)).map(folder => [folder.slug, folder]));
      const links = await folderConnections(userId);
      const updates = [];
      const originals = new Map(emails.map(email => [email.id, email]));
      for (const email of emails || []) {
        const filingAccount = filingAccountId(email);
        const ruleCacheKey = String(filingAccount || '');
        if (!perAccountRules.has(ruleCacheKey)) {
          const context = await createMailRoutingContext(userId, filingAccount, db);
          context.folders = new Set([...folders.values()].filter(folder => folderAcceptsAccount(folder, filingAccount, links)).map(folder => folder.slug));
          perAccountRules.set(ruleCacheKey, context);
        }
        const resolved = await resolveMailSenderTargetFolder({
          userId,
          mailAccountId: filingAccount,
          fromAddress: email.from_address || '',
          fallbackFolder: 'inbox',
          routingContext: perAccountRules.get(ruleCacheKey),
          connection: db,
        });
        if (resolved.folder !== 'inbox' && folderAcceptsAccount(folders.get(resolved.folder), filingAccount, links)) {
          updates.push({
            email_id: email.id,
            from_address: email.from_address,
            current_folder: email.folder,
            next_folder: resolved.folder,
            rule_id: resolved.rule?.id || null,
          });
        }
      }
      const result = applyChanges ? await applySenderRuleMoves(userId, updates, originals, links) : { applied: 0, queued: 0, skipped: 0 };
      return {
        dry_run: !applyChanges,
        scanned: emails.length,
        matched: updates.length,
        applied: result.applied,
        queued: result.queued,
        skipped: result.skipped,
        complete: !hasMore,
        has_more: hasMore,
        next_cursor: nextCursor,
        remaining: hasMore ? 'More inbox messages remain; continue sorting to process the next batch.' : null,
        updates: updates.slice(0, 200),
      };
    } catch (error) {
      if (MAIL_PAUSED_ERRORS.has((error as ApiError).message)) return { error: (error as ApiError).message, status: 409 };
      console.error('Mail sender rule backfill error:', error);
      return routeError(error, 'Failed to backfill mail routing');
    }
  },

  'GET /api/mail/unread-counts': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const accountId = url.searchParams.get('account_id');
      const includeByAccount = url.searchParams.get('include_by_account') === 'true';

      const folderRows = (await folderCounts(userId, await keepsSnoozedInLists(userId), accountId)).filter(row => row.unread_count > 0);
      const unreadByFolder: Record<string, number> = {};
      for (const row of folderRows) {
        unreadByFolder[row.folder!] = (unreadByFolder[row.folder!] || 0) + row.unread_count;
      }

      const response: { unreadByFolder: Record<string, number>; unreadByFolderAccount?: Record<string, Record<string, number>> } = { unreadByFolder };

      if (includeByAccount) {
        const unreadByFolderAccount: Record<string, Record<string, number>> = {};
        for (const row of folderRows) {
          unreadByFolderAccount[row.folder!] ??= {};
          unreadByFolderAccount[row.folder!][row.mail_account_id] = row.unread_count;
        }
        response.unreadByFolderAccount = unreadByFolderAccount;
      }

      return response;
    } catch (error) {
      console.error('[MAIL] Failed to get unread counts:', error);
      return routeError(error, 'Failed to get unread counts');
    }
  },
};
