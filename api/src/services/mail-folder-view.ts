import type { RowDataPacket } from 'mysql2/promise';
import { db } from '../state';

// Keep stored flags as the last confirmed provider state. Show an accepted
// pending action immediately, including after a page reload or a long sync.
const effectiveFlagSql = (action: 'read' | 'star', column: 'is_read' | 'is_starred') => `COALESCE((SELECT CAST(w.target_value AS UNSIGNED)
  FROM mail_writebacks w WHERE w.email_id = emails.id AND w.user_id = emails.user_id
    AND w.action = '${action}' AND w.status = 'pending' AND w.is_current = TRUE
    ORDER BY w.intent_revision DESC, w.created_at DESC, w.id DESC LIMIT 1), emails.${column})`;
const pendingFlagSql = (action: 'read' | 'star') => `EXISTS(SELECT 1 FROM mail_writebacks w WHERE w.email_id = emails.id
  AND w.user_id = emails.user_id AND w.action = '${action}' AND w.status = 'pending' AND w.is_current = TRUE)`;
const EFFECTIVE_READ_SQL = effectiveFlagSql('read', 'is_read');
const EFFECTIVE_STAR_SQL = effectiveFlagSql('star', 'is_starred');

// Provider membership is an occurrence property, not a single message folder.
// Generic copies keep separate email IDs; Gmail labels can share one ID.
const pendingMoveSql = `(SELECT w.target_folder FROM mail_writebacks w
  WHERE w.email_id = emails.id AND w.user_id = emails.user_id
    AND w.action = 'move' AND w.status = 'pending' AND w.is_current = TRUE
  ORDER BY w.intent_revision DESC, w.created_at DESC, w.id DESC LIMIT 1)`;
const localFilingSql = `(emails.is_legacy = TRUE OR COALESCE(emails.filing_account_id, emails.mail_account_id) <> emails.mail_account_id
  OR EXISTS(SELECT 1 FROM mail_accounts filing_source WHERE filing_source.id = emails.mail_account_id
    AND filing_source.user_id = emails.user_id AND filing_source.sync_mode <> 'sync'))`;
const membershipTables = `mail_remote_occurrences o
  JOIN mail_remote_mailboxes m ON m.id = o.mailbox_id AND m.user_id = o.user_id
    AND m.mail_account_id = o.mail_account_id AND m.state = 'active' AND m.uidvalidity = o.uidvalidity
  JOIN mail_folder_remote_boxes b ON b.mail_account_id = o.mail_account_id
    AND BINARY b.remote_name = BINARY m.remote_name
  JOIN mail_folders f ON f.id = b.folder_id AND f.user_id = o.user_id`;
const membershipWhere = `o.email_id = emails.id AND o.user_id = emails.user_id
  AND o.mail_account_id = emails.mail_account_id AND o.presence = 'present'`;
// Sync mode removes local copies the server no longer has once the account's
// policy is confirmed. Until then a missing copy is not guessed back into its
// old provider folder and appears only in All mail. On Gmail without a visible
// All Mail, missing mail may only be archived: it is kept and filed in
// 'archive' (mail-sync-policy.ts), which this view honours. Explicit
// Legacy/import/local filing and pre-migration messages not observed by the
// engine retain their local folders.
const fallbackFolderSql = `(CASE WHEN ${localFilingSql} OR (COALESCE(emails.remote_missing, FALSE) = FALSE
  AND NOT EXISTS(SELECT 1 FROM mail_remote_occurrences known WHERE known.email_id = emails.id
    AND known.user_id = emails.user_id AND known.mail_account_id = emails.mail_account_id))
  OR (COALESCE(emails.remote_missing, FALSE) = TRUE AND emails.folder = 'archive')
  THEN emails.folder ELSE NULL END)`;

// Takes three identical bound folder parameters. The latest accepted MOVE
// overrides old membership until its outcome is reconciled, never duplicates it.
const folderMembershipSql = `(CASE
  WHEN ${pendingMoveSql} IS NOT NULL THEN ${pendingMoveSql} = ?
  WHEN NOT ${localFilingSql} AND EXISTS(SELECT 1 FROM ${membershipTables} WHERE ${membershipWhere})
    THEN EXISTS(SELECT 1 FROM ${membershipTables} WHERE ${membershipWhere} AND f.slug = ?)
  ELSE ${fallbackFolderSql} = ? END)`;

// Snoozed messages are counted again when they come back (mail-snooze.ts),
// unless the user keeps them in the lists: the counts follow what the lists show.
const NOT_SNOOZED_EMAILS_SQL = '(emails.snoozed_until IS NULL OR emails.snoozed_until <= UTC_TIMESTAMP())';

// The latest pending intent per message and action, read once per query
// instead of once per message. Takes one parameter: the user id.
const latestPendingSql = `(SELECT w.email_id, w.action, w.target_value, w.target_folder,
    ROW_NUMBER() OVER (PARTITION BY w.email_id, w.action ORDER BY w.intent_revision DESC, w.created_at DESC, w.id DESC) AS latest
  FROM mail_writebacks w WHERE w.user_id = ? AND w.status = 'pending' AND w.is_current = TRUE)`;

// One row per message and folder it is shown in, with the accepted pending
// read and move applied. Takes the user id four times, then the account id if
// one is filtered. `keepSnoozed` is the user's snoozed_messages setting
// (keepsSnoozedInLists in mail-snooze.ts).
function folderViewRows(accountId: string | null | undefined, keepSnoozed: boolean) {
  const hasAccount = accountId && accountId !== 'all';
  const filter = !hasAccount ? '' : accountId === 'legacy' ? ' AND emails.is_legacy = TRUE' :
    ' AND emails.is_legacy = FALSE AND COALESCE(emails.filing_account_id, emails.mail_account_id) = ?';
  return `SELECT DISTINCT emails.id,
      CASE WHEN emails.is_legacy THEN 'legacy' ELSE COALESCE(emails.filing_account_id, emails.mail_account_id) END AS mail_account_id,
      COALESCE(CAST(pending_read.target_value AS UNSIGNED), emails.is_read) AS view_is_read,
      COALESCE(pending_move.target_folder, memberships.folder_slug, ${fallbackFolderSql}) AS folder
    FROM emails
    LEFT JOIN ${latestPendingSql} pending_read ON pending_read.email_id = emails.id AND pending_read.action = 'read' AND pending_read.latest = 1
    LEFT JOIN ${latestPendingSql} pending_move ON pending_move.email_id = emails.id AND pending_move.action = 'move' AND pending_move.latest = 1
    LEFT JOIN (
      SELECT DISTINCT o.email_id, o.user_id, o.mail_account_id, f.slug AS folder_slug
      FROM ${membershipTables} WHERE o.presence = 'present' AND o.user_id = ?
    ) memberships ON memberships.email_id = emails.id AND memberships.user_id = emails.user_id
      AND memberships.mail_account_id = emails.mail_account_id AND NOT ${localFilingSql}
    WHERE emails.user_id = ?${filter}${keepSnoozed ? '' : ` AND ${NOT_SNOOZED_EMAILS_SQL}`}`;
}
// The view's parameters for a user and an optional account filter.
const folderViewParams = (userId: string, accountId?: string | null) =>
  accountId && accountId !== 'all' && accountId !== 'legacy' ? [userId, userId, userId, userId, accountId] : [userId, userId, userId, userId];
function membershipCountQuery(accountId: string | null | undefined, keepSnoozed: boolean, { onlyUnread = false, byAccount = false } = {}) {
  return `SELECT folder${byAccount ? ', mail_account_id' : ''}, COUNT(*) AS total_count,
    SUM(CASE WHEN view_is_read = 0 THEN 1 ELSE 0 END) AS unread_count FROM (
    ${folderViewRows(accountId, keepSnoozed)}
  ) mail_view WHERE folder IS NOT NULL${onlyUnread ? ' AND view_is_read = 0' : ''} GROUP BY folder${byAccount ? ', mail_account_id' : ''}`;
}
// Unread messages per account that appear in at least one folder; a message
// with several Gmail labels counts once. Takes folderViewParams(userId).
const accountUnreadQuery = (keepSnoozed: boolean) => `SELECT mail_account_id, COUNT(DISTINCT id) AS unread_count FROM (
    ${folderViewRows(null, keepSnoozed)}
  ) mail_view WHERE folder IS NOT NULL AND view_is_read = 0 GROUP BY mail_account_id`;

// The three count routes (accounts, folders, unread counts) read one pass of
// the person's view: per account and folder the total and unread, and per
// account (folder null) its unread messages counted once however many folders
// show them. Callers of the same person and setting share a pass that started
// within the last 200 ms, so one start's requests share it while a refresh after
// a write (sent 400 ms later) never gets counts read before that write.
interface FolderCount { mail_account_id: string; folder: string | null; total_count: number; unread_count: number }
const runningPasses = new Map<string, { at: number; pass: Promise<FolderCount[]> }>();
function folderCountPass(userId: string, keepSnoozed: boolean): Promise<FolderCount[]> {
  const key = `${userId}:${keepSnoozed}`;
  const running = runningPasses.get(key);
  if (running && Date.now() - running.at < 200) return running.pass;
  const pass: Promise<FolderCount[]> = db.execute<RowDataPacket[]>(`SELECT mail_account_id, folder, COUNT(*) AS total_count,
        SUM(CASE WHEN view_is_read = 0 THEN 1 ELSE 0 END) AS unread_count,
        COUNT(DISTINCT CASE WHEN view_is_read = 0 THEN id END) AS account_unread
      FROM (${folderViewRows(null, keepSnoozed)}) mail_view WHERE folder IS NOT NULL
      GROUP BY mail_account_id, folder WITH ROLLUP`, folderViewParams(userId))
      // The rollup's last row (account null) is the grand total.
      .then(([rows]) => rows.filter(row => row.mail_account_id !== null).map(row => ({ mail_account_id: String(row.mail_account_id), folder: row.folder,
        total_count: Number(row.total_count) || 0, unread_count: Number(row.folder === null ? row.account_unread : row.unread_count) || 0 })))
      .finally(() => { if (runningPasses.get(key)?.pass === pass) runningPasses.delete(key); });
  runningPasses.set(key, { at: Date.now(), pass });
  return pass;
}
/** Per folder and account, for one account ('legacy' for legacy mail) or all of them. */
async function folderCounts(userId: string, keepSnoozed: boolean, accountId?: string | null) {
  return (await folderCountPass(userId, keepSnoozed)).filter(row => row.folder !== null && (!accountId || accountId === 'all' || row.mail_account_id === accountId));
}
/** Unread messages per account that appear in at least one folder, each once. */
async function accountUnreadCounts(userId: string, keepSnoozed: boolean) {
  return new Map((await folderCountPass(userId, keepSnoozed)).filter(row => row.folder === null).map(row => [row.mail_account_id, row.unread_count]));
}

export { folderCounts, accountUnreadCounts, folderMembershipSql, folderViewParams, membershipCountQuery, accountUnreadQuery, pendingMoveSql, pendingFlagSql, EFFECTIVE_READ_SQL, EFFECTIVE_STAR_SQL };
