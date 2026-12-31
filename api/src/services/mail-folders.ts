import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor, StoredFlag } from '../types';
import type { ProtocolConnection } from '../types/imap-protocol';

import crypto from 'crypto';
import { db } from '../state';
import * as imapClient from './mail-imap-client';
import { guardImapConnection, runGuardedImap, closeImapConnection } from './mail-imap-guard';
import { buildImapConnectionConfig } from './mail-host-policy';
import { mailboxGeneration } from './mail-engine/transport';
import { ensureMailbox } from './mail-engine/repository';
import { isGmailAccount } from './mail-sync-policy';

interface SenderRule {
  id?: string;
  mail_account_id?: string | null;
  match_type: string;
  match_value: string;
  target_folder?: string;
  priority?: number | string;
  created_at?: Date | string | null;
}
interface MailFolder {
  id: string;
  user_id: string;
  mail_account_id: string | null;
  slug: string;
  display_name: string;
  is_system: StoredFlag;
}
type ReturnTypeContext = Awaited<ReturnType<typeof createMailRoutingContext>>;

const MAIL_FOLDER_DEFINITIONS = [
  { slug: 'inbox', displayName: 'Inbox', position: 10 },
  { slug: 'sent', displayName: 'Sent', position: 20 },
  { slug: 'drafts', displayName: 'Drafts', position: 30 },
  { slug: 'archive', displayName: 'Archive', position: 40 },
  { slug: 'trash', displayName: 'Trash', position: 50 },
  { slug: 'important', displayName: 'Important', position: 60 },
  { slug: 'marketing', displayName: 'Marketing', position: 70 },
  { slug: 'scam', displayName: 'Scam', position: 80 },
  { slug: 'unknown', displayName: 'Unknown', position: 90 },
  { slug: 'twofactor_notifications', displayName: '2FA / Notifications', position: 100 },
];
const ALLOWED_MAIL_FOLDER_SET = new Set(MAIL_FOLDER_DEFINITIONS.map(folder => folder.slug));
const SYSTEM_MAIL_FOLDER_SET = new Set(MAIL_FOLDER_DEFINITIONS.map(folder => folder.slug));
const MAIL_SENDER_RULE_MATCH_TYPES = new Set(['domain', 'email']);
const MAIL_FOLDER_SLUG_MAX_LENGTH = 64;

// What common mail programs and providers call the trash, in English and German, for a server that marks none. Of two, the earlier name counts.
const TRASH_NAMES = ['Trash', 'Deleted Items', 'Deleted Messages', 'Deleted', 'Papierkorb', 'Gelöschte Elemente', 'Gelöschte Objekte', 'Gelöschte Nachrichten', 'Gelöscht'];

const MAIL_SYNC_FOLDER_CANDIDATES = [
  { slug: 'inbox', names: ['INBOX'] },
  { slug: 'sent', names: ['Sent', 'Sent Items', 'Sent Mail', '[Gmail]/Sent Mail', '[Google Mail]/Sent Mail'] },
  { slug: 'drafts', names: ['Drafts', '[Gmail]/Drafts', '[Google Mail]/Drafts'] },
  { slug: 'archive', names: ['Archive', 'Archives', '[Gmail]/All Mail', '[Google Mail]/All Mail'] },
  { slug: 'trash', names: [...TRASH_NAMES, '[Gmail]/Trash', '[Google Mail]/Trash'] },
];

function normalizeMailFolderSlug(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|(?<!_)_+$/g, '')
    .slice(0, MAIL_FOLDER_SLUG_MAX_LENGTH);
}

function normalizeMailFolderDisplayName(value: unknown) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 128);
}

function getSystemMailFolderDisplayName(slug: unknown) {
  return MAIL_FOLDER_DEFINITIONS.find(folder => folder.slug === slug)?.displayName || null;
}

async function loadMailFoldersForUser(userId: string | null | undefined, connection: SqlExecutor = db) {
  if (!userId) return [];
  await ensureDefaultMailFoldersForUser(userId, connection);
  const [folders] = await connection.execute<(RowDataPacket & MailFolder)[]>(
    `SELECT id, user_id, mail_account_id, special_use, slug, display_name, is_system, position, created_at, updated_at
     FROM mail_folders
     WHERE user_id = ?
     ORDER BY position ASC, display_name ASC`,
    [userId]
  );
  return (folders || []).map(folder => ({
    ...folder,
    is_system: !!folder.is_system,
  }));
}

async function mailFolderExists(userId: string, slug: unknown, connection: SqlExecutor = db, accountId: string | null | undefined = undefined) {
  const normalizedSlug = normalizeMailFolderSlug(slug);
  if (!userId || !normalizedSlug) return false;
  await ensureDefaultMailFoldersForUser(userId, connection);
  const [rows] = await connection.execute<RowDataPacket[]>(
    `SELECT id FROM mail_folders WHERE user_id = ? AND slug = ?
     ${accountId !== undefined ? 'AND (mail_account_id IS NULL OR mail_account_id = ?)' : ''} LIMIT 1`,
    accountId !== undefined ? [userId, normalizedSlug, accountId] : [userId, normalizedSlug]
  );
  return rows.length > 0;
}

function normalizeSenderEmail(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function normalizeSenderDomain(value: unknown) {
  const normalizedEmail = normalizeSenderEmail(value);
  if (!normalizedEmail || !normalizedEmail.includes('@')) return '';
  const domain = normalizedEmail.split('@').pop() || '';
  return domain.trim().toLowerCase();
}

function normalizeMailSenderRuleInput(matchType: unknown, matchValue: unknown) {
  const normalizedMatchType = String(matchType || '').trim().toLowerCase();
  if (!MAIL_SENDER_RULE_MATCH_TYPES.has(normalizedMatchType)) return { error: 'Invalid match_type. Allowed values: domain, email' };
  const normalizedValue = normalizedMatchType === 'domain'
    ? String(matchValue || '').trim().toLowerCase().replace(/^@+/, '')
    : normalizeSenderEmail(matchValue);
  if (!normalizedValue) return { error: 'match_value is required' };
  if (normalizedMatchType === 'email' && !normalizedValue.includes('@')) return { error: 'Email match_value must be a valid email address' };
  if (normalizedMatchType === 'domain' && normalizedValue.includes('@')) return { error: 'Domain match_value must not include @' };
  return { matchType: normalizedMatchType, matchValue: normalizedValue };
}

async function loadActiveMailSenderRules(userId: string, mailAccountId: string | null = null, connection: SqlExecutor = db) {
  const accountId = String(mailAccountId || '').trim() || null;
  const [rules] = await connection.execute<(RowDataPacket & SenderRule)[]>(
    `SELECT r.id, r.user_id, r.mail_account_id, r.match_type, LOWER(TRIM(r.match_value)) AS match_value,
            COALESCE(o.target_folder, r.target_folder) AS target_folder, r.priority, r.is_active, r.created_at, r.updated_at
     FROM mail_sender_rules r LEFT JOIN mail_folder_rule_overrides o ON o.rule_id = r.id AND o.mail_account_id = ?
     WHERE r.user_id = ? AND r.is_active = TRUE AND (r.mail_account_id IS NULL OR r.mail_account_id = ?)`,
    [accountId, userId, accountId]
  );
  return Array.isArray(rules) ? rules : [];
}

function sortMailSenderRules(rules: readonly SenderRule[] | null | undefined, mailAccountId: string | null) {
  const accountId = String(mailAccountId || '').trim() || null;
  return [...(rules || [])].sort((a, b) => {
    const aAccountScore = a.mail_account_id && accountId && a.mail_account_id === accountId ? 0 : 1;
    const bAccountScore = b.mail_account_id && accountId && b.mail_account_id === accountId ? 0 : 1;
    if (aAccountScore !== bAccountScore) return aAccountScore - bAccountScore;
    const aTypeScore = a.match_type === 'email' ? 0 : 1;
    const bTypeScore = b.match_type === 'email' ? 0 : 1;
    if (aTypeScore !== bTypeScore) return aTypeScore - bTypeScore;
    const aPriority = Number.isFinite(Number(a.priority)) ? Number(a.priority) : 100;
    const bPriority = Number.isFinite(Number(b.priority)) ? Number(b.priority) : 100;
    if (aPriority !== bPriority) return aPriority - bPriority;
    const aCreated = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bCreated = b.created_at ? new Date(b.created_at).getTime() : 0;
    if (aCreated !== bCreated) return aCreated - bCreated;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function pickBestMailSenderRuleMatch(rules: readonly SenderRule[], mailAccountId: string | null, senderEmail: string, senderDomain: string, sorted = false) {
  for (const rule of sorted ? rules : sortMailSenderRules(rules, mailAccountId)) {
    const isEmailMatch = rule.match_type === 'email' && senderEmail && rule.match_value === senderEmail;
    const isDomainMatch = rule.match_type === 'domain' && senderDomain && rule.match_value === senderDomain;
    if (isEmailMatch || isDomainMatch) return rule;
  }
  return null;
}

async function createMailRoutingContext(userId: string, mailAccountId: string | null, connection: SqlExecutor = db) {
  const folders = await loadMailFoldersForUser(userId, connection);
  const rules = await loadActiveMailSenderRules(userId, mailAccountId, connection);
  return { userId, mailAccountId, folders: new Set(folders.filter(folder => !folder.mail_account_id || folder.mail_account_id === mailAccountId).map(folder => folder.slug)), rules: sortMailSenderRules(rules, mailAccountId) };
}

async function resolveMailSenderTargetFolder({ userId, mailAccountId = null, fromAddress = '', fallbackFolder = 'inbox', rules = null, routingContext = null, connection = db }: { userId: string; mailAccountId?: string | null; fromAddress?: unknown; fallbackFolder?: string; rules?: readonly SenderRule[] | null; routingContext?: ReturnTypeContext | null; connection?: SqlExecutor }) {
  const senderEmail = normalizeSenderEmail(fromAddress);
  const senderDomain = normalizeSenderDomain(fromAddress);
  const context = routingContext?.userId === userId && routingContext?.mailAccountId === mailAccountId ? routingContext : null;
  const activeRules = context ? context.rules : Array.isArray(rules) ? rules : await loadActiveMailSenderRules(userId, mailAccountId, connection);
  const winningRule = pickBestMailSenderRuleMatch(activeRules, mailAccountId, senderEmail, senderDomain, !!context);
  let resolvedFolder = fallbackFolder || 'inbox';
  if (winningRule?.target_folder) {
    const targetFolder = normalizeMailFolderSlug(winningRule.target_folder);
    if (context ? context.folders.has(targetFolder) : await mailFolderExists(userId, targetFolder, connection, mailAccountId)) {
      resolvedFolder = targetFolder;
    }
  }
  return {
    folder: resolvedFolder || 'inbox',
    rule: winningRule,
    sender_email: senderEmail || null,
    sender_domain: senderDomain || null,
  };
}

async function ensureDefaultMailFoldersForUser(userId: string | null | undefined, connection: SqlExecutor = db) {
  if (!userId) return;
  await connection.execute(
      `INSERT INTO mail_folders (id, user_id, slug, display_name, is_system, position)
       VALUES ${MAIL_FOLDER_DEFINITIONS.map(() => '(?, ?, ?, ?, TRUE, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE id = id`,
      MAIL_FOLDER_DEFINITIONS.flatMap(folder => [crypto.randomUUID(), userId, folder.slug, folder.displayName, folder.position])
    );
}

const SPECIAL_USE_ROLES: Record<string, string> = { '\\sent': 'sent', '\\drafts': 'drafts', '\\junk': 'junk', '\\trash': 'trash', '\\archive': 'archive', '\\all': 'archive', '\\important': 'important' };

// The roles a folder has for notification filters ('role:<role>'): a system
// folder's slug, and the special use its server reported (an account's own
// Junk folder is a custom folder whose special use is 'junk').
function mailFolderRoles(folder: { slug: string; special_use?: string | null }) {
  const roles = SYSTEM_MAIL_FOLDER_SET.has(folder.slug) ? [folder.slug] : [];
  const special = String(folder.special_use || '').toLowerCase();
  if (special && !roles.includes(special)) roles.push(special);
  return roles;
}

// Maps ImapFlow LIST entries to selectable mailbox paths. Only the attributes
// the server sent (RFC 6154 special-use or Gmail XLIST) assign a role; the
// library's name-based specialUse guess is deliberately ignored.
// allMailboxes (optional Set) collects mailboxes flagged \All (Gmail's All Mail).
// Sync mode needs it: on Gmail only absence from every label *and* All Mail
// proves deletion; without a visible All Mail, missing mail may be archived.
// delimiters (optional Map) collects each mailbox's hierarchy delimiter as the
// server lists it, '' for a server without levels.
function imapListToFolders(entries: readonly { path?: unknown; flags?: Iterable<unknown>; delimiter?: unknown }[] | null | undefined, specialUses: Map<string, string> = new Map(), allMailboxes: Set<string> | null = null, delimiters: Map<string, string> | null = null) {
  const results = [];
  for (const entry of entries || []) {
    const fullName = typeof entry?.path === 'string' ? entry.path : '';
    if (!fullName) continue;
    const attributes = [...(entry.flags || [])].map(value => String(value).toLowerCase());
    const role = attributes.map(attribute => SPECIAL_USE_ROLES[attribute]).find(Boolean);
    if (role) specialUses.set(fullName, role);
    if (allMailboxes && attributes.includes('\\all')) allMailboxes.add(fullName);
    if (attributes.includes('\\noselect') || attributes.includes('\\nonexistent')) continue;
    results.push(fullName);
    if (delimiters) delimiters.set(fullName, typeof entry.delimiter === 'string' ? entry.delimiter : '');
  }
  return results;
}

async function listAvailableImapFolders(connection: ProtocolConnection, specialUses: Map<string, string> = new Map(), strict = false, allMailboxes: Set<string> | null = null, delimiters: Map<string, string> | null = null) {
  try {
    if (typeof connection?.list !== 'function') {
      if (strict) throw new Error('Server folder listing unavailable');
      return ['INBOX'];
    }
    const entries = await runGuardedImap(connection, () => connection.list());
    if (strict && !Array.isArray(entries)) throw new Error('Invalid server folder listing');
    const folders = imapListToFolders(entries, specialUses, allMailboxes, delimiters);
    if (strict && folders.length === 0) throw new Error('Server returned no selectable folders; retry required');
    return folders;
  } catch (error) {
    if (strict) throw error;
    console.log('[SYNC] Could not list IMAP folders, falling back to INBOX:', (error as Error).message);
    return ['INBOX'];
  }
}

// How many characters every folder of an account shares with its inbox ("INBOX." on servers that keep all
// folders under it): that level is not shown as one, and a folder without a parent is created under it.
function sharedInboxLevel(remoteNames: readonly string[], delimiter: string) {
  const root = `INBOX${delimiter}`;
  const others = remoteNames.filter(name => name.toUpperCase() !== 'INBOX');
  return delimiter && others.length && others.every(name => name.slice(0, root.length).toUpperCase() === root) ? root.length : 0;
}

interface TreeBox { id: string; owner: string | null; is_system: StoredFlag; mail_account_id: string; remote_name: string; delimiter: string | null }
interface TreePlace { parent_id: string | null; name: string }

/**
 * Where a person's folders stand on their mail servers. `places`: by folder id, the parent and the own name of each
 * folder of one account, from its path and the delimiter the server lists. `parents`: a row for every level that is
 * no folder here (it holds no mail, or only a subfolder's path names it); its id carries the account and the path.
 * `sites`: by account, the delimiter and the level all its folders share. `boxes`: the server paths read.
 */
async function loadMailFolderTree(userId: string, connection: Pick<SqlExecutor, 'execute'> = db) {
  const [boxes] = await connection.execute<(RowDataPacket & TreeBox)[]>(`SELECT f.id, f.mail_account_id AS owner, f.is_system, b.mail_account_id, b.remote_name, m.delimiter
    FROM mail_folder_remote_boxes b
    JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = ?
    LEFT JOIN mail_remote_mailboxes m ON m.user_id = f.user_id AND m.mail_account_id = b.mail_account_id AND BINARY m.remote_name = BINARY b.remote_name
    ORDER BY b.mail_account_id, b.remote_name`, [userId]);
  const places = new Map<string, TreePlace>();
  const parents: (TreePlace & { id: string; mail_account_id: string; display_name: string })[] = [];
  const sites = new Map<string, { delimiter: string; root: string }>();
  for (const accountId of new Set(boxes.map(box => box.mail_account_id))) {
    const own = boxes.filter(box => box.mail_account_id === accountId);
    // A folder no sync has read yet has the delimiter of the account's other folders.
    const known = own.find(box => box.delimiter)?.delimiter || '';
    const cut = sharedInboxLevel(own.map(box => box.remote_name), known);
    sites.set(accountId, { delimiter: known, root: cut ? own.find(box => box.remote_name.length > cut)!.remote_name.slice(0, cut) : '' });
    const ids = new Map(own.map(box => [box.remote_name, box.id]));
    const place = (remoteName: string, delimiter: string): TreePlace => {
      const path = remoteName.slice(cut);
      const at = delimiter ? path.lastIndexOf(delimiter) : -1;
      // No level above it, or a path that starts or ends with the delimiter: shown as it is.
      if (at <= 0 || at + delimiter.length === path.length) return { parent_id: null, name: path };
      const above = remoteName.slice(0, cut + at);
      if (!ids.has(above)) {
        ids.set(above, `path:${accountId}:${above}`);
        parents.push({ id: ids.get(above)!, mail_account_id: accountId, display_name: above, ...place(above, delimiter) });
      }
      return { parent_id: ids.get(above)!, name: path.slice(at + delimiter.length) };
    };
    for (const box of own) if (!box.is_system && box.owner === accountId) places.set(box.id, place(box.remote_name, box.delimiter ?? known));
  }
  return { places, parents, sites, boxes };
}

// The trash by its name, at the top or directly under INBOX: one inside another folder can be an old or somebody else's.
function trashByName(remoteNames: readonly string[], delimiter: string) {
  const root = `INBOX${delimiter}`, known = TRASH_NAMES.map(name => name.toLowerCase());
  const rank = (name: string) => known.indexOf((delimiter && name.slice(0, root.length).toUpperCase() === root ? name.slice(root.length) : name).normalize('NFC').toLowerCase());
  return remoteNames.filter(name => rank(name) >= 0).sort((a, b) => rank(a) - rank(b) || a.length - b.length || (a < b ? -1 : 1))[0];
}

/**
 * The folder of an account that a sync may take for its Trash although the server marks none. Not one UniHub already
 * shows as an ordinary folder: its mail would change its view and fall under the shorter Trash window (ensureServerTrash).
 */
async function unmarkedTrashFolder(accountId: string, remoteNames: readonly string[], delimiter: string, connection: SqlExecutor = db) {
  const name = trashByName(remoteNames, delimiter) ?? pickImapSyncFolders(remoteNames).find(folder => folder.dbFolderName === 'trash')?.folderName;
  if (!name) return null;
  const [known] = await connection.execute<RowDataPacket[]>(`SELECT f.slug, b.remote_name FROM mail_folder_remote_boxes b JOIN mail_folders f ON f.id = b.folder_id
    WHERE b.mail_account_id = ? AND (f.slug = 'trash' OR b.remote_name = ?)`, [accountId, name]);
  return known.every(row => row.slug === 'trash' && row.remote_name === name) ? name : null;
}

function isProviderManagedImapFolder(folderName: unknown) {
  return String(folderName || '').trim().startsWith('[');
}

function isVirtualMailFolderName(folderName: unknown) {
  return String(folderName || '').trim().toLowerCase() === 'starred';
}

async function allocateCollisionSafeMailFolderSlug(userId: string, displayName: unknown, connection: SqlExecutor = db) {
  const baseSlug = normalizeMailFolderSlug(displayName);
  if (!baseSlug) return '';
  const [rows] = await connection.execute<RowDataPacket[]>(
    'SELECT slug FROM mail_folders WHERE user_id = ? AND slug LIKE ?',
    [userId, `${baseSlug.slice(0, MAIL_FOLDER_SLUG_MAX_LENGTH - 3)}%`]
  );
  const used = new Set((rows || []).map(row => row.slug));
  if (!used.has(baseSlug)) return baseSlug;
  for (let suffix = 2; suffix < 100000; suffix += 1) {
    const candidate = `${baseSlug.slice(0, MAIL_FOLDER_SLUG_MAX_LENGTH - String(suffix).length - 1)}_${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error('Unable to allocate a unique mail folder slug');
}

async function registerCustomImapFoldersForUser(userId: string, accountId: string, availableFolders: readonly string[] | null | undefined, connection: SqlExecutor = db, specialUses: ReadonlyMap<string, string> = new Map(), includeAll = false) {
  if (!userId || !accountId) return [];
  await ensureDefaultMailFoldersForUser(userId, connection);
  const standardNames = new Set(MAIL_SYNC_FOLDER_CANDIDATES.flatMap(candidate => candidate.names.map(name => name.toLowerCase())));
  const registered = [];

  for (const rawFolderName of availableFolders || []) {
    // Keep the remote identity lossless; only the label shown in the UI is normalized.
    const remoteName = includeAll ? String(rawFolderName || '') : String(rawFolderName || '').trim();
    const displayName = normalizeMailFolderDisplayName(remoteName);
    if (!remoteName || !displayName || (!includeAll && isVirtualMailFolderName(remoteName))) continue;
    let demotedSystemFolder = false;
    const [mapped] = await connection.execute<RowDataPacket[]>(
      `SELECT f.id, f.slug, f.display_name
       FROM mail_folder_remote_boxes b
       JOIN mail_folders f ON f.id = b.folder_id
       WHERE f.user_id = ? AND b.mail_account_id = ? AND b.remote_name = ? LIMIT 1`,
      [userId, accountId, remoteName]
    );
    if (mapped.length > 0) {
      // Metadata may improve the icon, but an established mapping must never move old mail.
      if (specialUses.has(remoteName)) {
        await connection.execute('UPDATE mail_folders SET special_use = ? WHERE id = ? AND special_use IS NULL', [specialUses.get(remoteName)!, mapped[0].id]);
      }
      registered.push({ slug: mapped[0].slug, displayName, remoteName });
      continue;
    }
    if (SYSTEM_MAIL_FOLDER_SET.has(specialUses.get(remoteName)!)) {
      const slug = specialUses.get(remoteName)!;
      const [systemRows] = await connection.execute<RowDataPacket[]>('SELECT id FROM mail_folders WHERE user_id = ? AND slug = ? LIMIT 1', [userId, slug]);
      if (!systemRows.length) throw new Error('Missing local system folder mapping');
      await connection.execute(`INSERT INTO mail_folder_remote_boxes (folder_id, mail_account_id, remote_name)
        VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE folder_id = folder_id`, [systemRows[0].id, accountId, remoteName]);
      const [verified] = await connection.execute<RowDataPacket[]>(`SELECT folder_id FROM mail_folder_remote_boxes
        WHERE mail_account_id = ? AND BINARY remote_name = BINARY ? LIMIT 1`, [accountId, remoteName]);
      if (verified[0]?.folder_id === systemRows[0].id) {
        registered.push({ slug, displayName, remoteName });
        continue;
      }
      // The system folder is already mapped to another remote mailbox of this
      // account (e.g. Gmail's [Gmail]/Sent Mail plus a user label named Sent).
      // Established mappings never move; list this mailbox as its own folder.
      if (verified.length) throw new Error('Remote system folder mapping conflicts with another mailbox');
      demotedSystemFolder = true;
    }
    if (!includeAll && !specialUses.has(remoteName) && (isProviderManagedImapFolder(remoteName) || standardNames.has(remoteName.toLowerCase()))) continue;
    // Only reuse a folder from this account. Legacy shared rows remain untouched.
    const [sameName] = await connection.execute<RowDataPacket[]>(
      `SELECT id, slug FROM mail_folders f
       WHERE f.user_id = ? AND f.mail_account_id = ? AND f.is_system = FALSE AND f.display_name = ?
         AND NOT EXISTS (SELECT 1 FROM mail_folder_remote_boxes b WHERE b.folder_id = f.id AND b.remote_name <> ?)
       ORDER BY f.created_at ASC LIMIT 1`,
      [userId, accountId, displayName, remoteName]
    );
    const folderId = sameName[0]?.id || crypto.randomUUID();
    const slug = sameName[0]?.slug || await allocateCollisionSafeMailFolderSlug(userId, displayName, connection);
    const [positionRows] = await connection.execute<RowDataPacket[]>(
      'SELECT COALESCE(MAX(position), 100) AS max_position FROM mail_folders WHERE user_id = ?',
      [userId]
    );
    if (!sameName.length) {
      await connection.execute(
        `INSERT INTO mail_folders (id, user_id, mail_account_id, special_use, slug, display_name, is_system, position)
         VALUES (?, ?, ?, ?, ?, ?, FALSE, ?)`,
        [folderId, userId, accountId, demotedSystemFolder ? null : specialUses.get(remoteName) || null, slug, displayName, Number(positionRows[0]?.max_position || 100) + 10]
      );
    }
    await connection.execute(
      `INSERT INTO mail_folder_remote_boxes (folder_id, mail_account_id, remote_name)
       VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE remote_name = VALUES(remote_name)`,
      [folderId, accountId, remoteName]
    );
    registered.push({ slug, displayName, remoteName });
  }
  return registered;
}

function pickImapSyncFolders(availableFolders: readonly string[] | null | undefined, customFolderSlugs: ReadonlyMap<string, string> = new Map()) {
  const normalizedAvailable = new Map((availableFolders || []).map((folderName) => [
    String(folderName).toLowerCase(),
    String(folderName),
  ]));
  const picked = [];
  const seenNames = new Set();

  for (const candidate of MAIL_SYNC_FOLDER_CANDIDATES) {
    for (const candidateName of candidate.names) {
      const actualName = normalizedAvailable.get(String(candidateName).toLowerCase());
      if (actualName && !seenNames.has(actualName.toLowerCase())) {
        picked.push({ folderName: actualName, dbFolderName: customFolderSlugs.get(actualName) || candidate.slug });
        seenNames.add(actualName.toLowerCase());
        break;
      }
    }
  }

  if (!picked.some(folder => folder.dbFolderName === 'inbox')) {
    picked.unshift({ folderName: 'INBOX', dbFolderName: 'inbox' });
  }
  for (const rawFolderName of availableFolders || []) {
    const folderName = String(rawFolderName || '').trim();
    const slug = customFolderSlugs.get(folderName);
    if (!folderName || !slug || isVirtualMailFolderName(folderName) || seenNames.has(folderName.toLowerCase())) continue;
    picked.push({ folderName, dbFolderName: slug });
    seenNames.add(folderName.toLowerCase());
  }
  return picked;
}

// Resolves with { created } (false when the server reports it already exists) and the path: a server that keeps
// every folder under a prefix makes it there.
async function createImapBox(connection: ProtocolConnection, folderName: string) {
  if (typeof connection?.mailboxCreate !== 'function') {
    throw new Error('The configured IMAP client does not support remote folder creation.');
  }
  const result = await runGuardedImap(connection, () => connection.mailboxCreate(folderName));
  return { created: result?.created !== false, path: result?.path || folderName };
}

// folderName is the whole server path. delimiter: the one the path was built with (a parent, or the level all
// folders share), from what the last sync stored; another one on the server now creates nothing.
async function createRemoteMailFolderForUserAccounts(userId: string, folderName: string, accountId: string, delimiter?: string) {
  const displayName = folderName;
  if (!userId || !displayName || !accountId) return { status: 'complete', retryable: false, created: 0, existing: 0, accounts: [] };
  const [accounts] = await db.execute<(RowDataPacket & { email_address: string; encrypted_password: string | null; allow_self_signed: StoredFlag; id: string })[]>(
    'SELECT * FROM mail_accounts WHERE user_id = ? AND id = ? AND is_active = TRUE',
    [userId, accountId]
  );
  const results = [];
  for (const account of accounts || []) {
    let connection: ProtocolConnection | null = null;
    try {
      const config = await buildImapConnectionConfig(account);
      if (!config) throw new Error('No password configured');
      // Someone waits for this: a silent mail server ends it early.
      config.imap.connTimeout = 15000; config.imap.authTimeout = 15000; config.imap.socketTimeout = 30000;
      connection = guardImapConnection(await imapClient.connectImap(config));
      const delimiters = new Map<string, string>();
      const availableFolders = await listAvailableImapFolders(connection, undefined, false, null, delimiters);
      if (delimiter !== undefined && delimiters.get('INBOX') !== delimiter) throw new Error('The folders of this account have to be read again first. Sync the account, then try again.');
      if (availableFolders.some(name => String(name).toLowerCase() === displayName.toLowerCase())) {
        results.push({ accountId: account.id, remoteName: displayName, status: 'existing' });
      } else {
        // Refused because another request has made it since the list was read: the folder is there.
        const imap = connection;
        const { created, path } = await createImapBox(imap, displayName).catch(async error => {
          if ((await listAvailableImapFolders(imap)).includes(displayName)) return { created: false, path: displayName };
          throw error;
        });
        // Read now, so the new folder can be deleted before a sync has read it; null leaves that to the sync.
        const generation = created ? await mailboxGeneration(connection, path).catch(() => null) : null;
        results.push({ accountId: account.id, remoteName: path, status: created ? 'created' : 'existing', generation });
      }
    } catch (error) {
      results.push({ accountId: account.id, remoteName: displayName, status: 'failed', retryable: true, error: (error as Error).message || String(error) });
    } finally {
      if (connection) closeImapConnection(connection);
    }
  }
  return {
    status: results.some(result => result.status === 'failed') ? 'partial' : 'complete',
    retryable: results.some(result => result.status === 'failed'),
    created: results.filter(result => result.status === 'created').length,
    existing: results.filter(result => result.status === 'existing').length,
    accounts: results,
  };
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

/**
 * Before messages go to Trash: finds or makes the folder on the mail server of a Sync account that has no Trash here.
 * One UniHub shows as an ordinary folder, which the server marks or whose name says it, takes the deleted mail and stays
 * as it is: its slug is returned by account. Else the folder is made; a server that refuses leaves it missing, and the
 * move then names it. Gmail is left out, where it would be a label.
 */
async function ensureServerTrash(userId: string, emailIds: readonly string[]) {
  const [accounts] = await db.execute<(RowDataPacket & { id: string; trash_id: string })[]>(`SELECT DISTINCT a.id, f.id AS trash_id FROM emails e
    JOIN mail_accounts a ON a.id = e.mail_account_id AND a.user_id = e.user_id AND a.sync_mode = 'sync' AND a.is_active = TRUE
    JOIN mail_folders f ON f.user_id = e.user_id AND f.slug = 'trash'
    WHERE e.user_id = ? AND e.id IN (${emailIds.map(() => '?').join(',')}) AND e.remote_folder IS NOT NULL AND e.is_legacy = FALSE
      AND COALESCE(e.filing_account_id, e.mail_account_id) = e.mail_account_id
      AND NOT EXISTS (SELECT 1 FROM mail_folder_remote_boxes b WHERE b.folder_id = f.id AND b.mail_account_id = a.id
        AND NOT EXISTS (SELECT 1 FROM mail_remote_mailboxes m WHERE m.user_id = f.user_id AND m.mail_account_id = b.mail_account_id
          AND BINARY m.remote_name = BINARY b.remote_name AND m.state = 'missing'))`, [userId, ...emailIds]);
  const ordinary = new Map<string, string>();
  for (const account of accounts) {
    if (await isGmailAccount(db, userId, account.id)) continue;
    const [boxes] = await db.execute<RowDataPacket[]>(`SELECT f.slug, m.remote_name, m.delimiter, m.special_use FROM mail_folder_remote_boxes b
      JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = ? AND f.slug <> 'trash'
      JOIN mail_remote_mailboxes m ON m.user_id = f.user_id AND m.mail_account_id = b.mail_account_id AND BINARY m.remote_name = BINARY b.remote_name AND m.state = 'active'
      WHERE b.mail_account_id = ? ORDER BY m.remote_name`, [userId, account.id]);
    const named = trashByName(boxes.map(box => box.remote_name), boxes.find(box => box.delimiter)?.delimiter || '');
    const known = boxes.find(box => box.special_use === 'trash') ?? boxes.find(box => box.remote_name === named);
    if (known) { ordinary.set(account.id, known.slug); continue; }
    const site = (await loadMailFolderTree(userId)).sites.get(account.id);
    const remote = await createRemoteMailFolderForUserAccounts(userId, `${site?.root ?? ''}Trash`, account.id, site?.root ? site.delimiter : undefined);
    await persistRemoteMailFolderBoxes(userId, account.trash_id, remote, db);
  }
  return ordinary;
}

export {
  MAIL_FOLDER_DEFINITIONS,
  ALLOWED_MAIL_FOLDER_SET,
  SYSTEM_MAIL_FOLDER_SET,
  MAIL_SENDER_RULE_MATCH_TYPES,
  normalizeMailFolderSlug,
  normalizeMailFolderDisplayName,
  allocateCollisionSafeMailFolderSlug,
  getSystemMailFolderDisplayName,
  loadMailFoldersForUser,
  mailFolderExists,
  normalizeSenderEmail,
  normalizeSenderDomain,
  normalizeMailSenderRuleInput,
  loadActiveMailSenderRules,
  pickBestMailSenderRuleMatch,
  resolveMailSenderTargetFolder,
  createMailRoutingContext,
  ensureDefaultMailFoldersForUser,
  mailFolderRoles,
  imapListToFolders,
  listAvailableImapFolders,
  loadMailFolderTree,
  isVirtualMailFolderName,
  registerCustomImapFoldersForUser,
  pickImapSyncFolders,
  unmarkedTrashFolder,
  createImapBox,
  createRemoteMailFolderForUserAccounts,
  persistRemoteMailFolderBoxes,
  ensureServerTrash,
};
