import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';

import { db } from '../state';

const FILING_ACCOUNT_SQL = 'COALESCE(filing_account_id, mail_account_id)';

async function prepareFolderReconciliation(connection: SqlExecutor = db) {
  // Pending custom mail is visible under Legacy even if a server is offline.
  // Do not touch an item the user has already resolved manually.
  await connection.execute(`UPDATE emails e JOIN mail_folders f ON f.user_id = e.user_id AND f.slug = e.folder
    SET e.is_legacy = TRUE
    WHERE f.mail_account_id IS NULL AND f.is_system = FALSE AND e.is_draft = FALSE
      AND e.folder NOT IN ('inbox', 'sent', 'drafts', 'trash')
      AND NOT EXISTS (SELECT 1 FROM mail_folder_reconciliations r WHERE r.mail_account_id = e.mail_account_id)
      AND NOT EXISTS (SELECT 1 FROM mail_folder_recovery_items i WHERE i.email_id = e.id)`);
  await connection.execute(`UPDATE emails e LEFT JOIN mail_folders f ON f.user_id = e.user_id AND f.slug = e.folder
    SET e.is_legacy = TRUE WHERE f.id IS NULL AND e.is_draft = FALSE
      AND e.folder NOT IN ('inbox', 'sent', 'drafts', 'trash')
      AND NOT EXISTS (SELECT 1 FROM mail_folder_recovery_items i WHERE i.email_id = e.id)`);
}

/** By folder slug, the mail accounts whose server has the folder: what a move to it asks too (mail-writebacks.ts). */
async function folderConnections(userId: string, connection: SqlExecutor = db) {
  const [rows] = await connection.execute<(RowDataPacket & { slug: string; mail_account_id: string })[]>(`SELECT f.slug, b.mail_account_id FROM mail_folders f
    JOIN mail_folder_remote_boxes b ON b.folder_id = f.id
    WHERE f.user_id = ? AND NOT EXISTS (SELECT 1 FROM mail_remote_mailboxes m WHERE m.user_id = f.user_id
      AND m.mail_account_id = b.mail_account_id AND BINARY m.remote_name = BINARY b.remote_name AND m.state = 'missing')`, [userId]);
  const links = new Map<string, string[]>();
  for (const row of rows) {
    if (!links.has(row.slug)) links.set(row.slug, []);
    links.get(row.slug)!.push(row.mail_account_id);
  }
  return links;
}

export {
  prepareFolderReconciliation,
  folderConnections,
  FILING_ACCOUNT_SQL,
};
