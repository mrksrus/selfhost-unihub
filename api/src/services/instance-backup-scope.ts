import type { RowDataPacket } from 'mysql2/promise';
import type { SqlExecutor } from '../types';
import path from 'node:path';
import { SETTLED } from './mail-engine/operation-states';

// What a default instance backup leaves out (D261, D272): mail the provider
// still holds, which reading the account again brings back. Everything else is
// in: every other table whole, and of mail what only UniHub has.
//
// A provider copy is a message, not a draft, not Legacy, not missing at the
// provider, filed in its own account and without an unsettled change of the
// person's, with a present occurrence in an active mailbox of the same
// UIDVALIDITY: the evidence the Sync policy (mail-sync-policy.ts) acts on. It
// counts only in a Sync account, or in a Download account that keeps the
// provider's copies (one that deletes at the provider may hold the only copy).
// The rule is text with no parameters (table and column names only): it
// travels to mariadb-dump as one argument, never through a shell.

/** The tables cut by row; every other table is copied whole. Their declarations say the same (data-inventory.ts). */
const KEPT_MAIL_TABLES = ['emails', 'email_attachments', 'mail_email_scores', 'mail_folder_recovery_items'] as const;

const UNSETTLED_SQL = SETTLED.map(state => `'${state}'`).join(', ');
const serverLinkedEmailSql = (email: string) => `(COALESCE(${email}.is_draft, FALSE) = FALSE AND COALESCE(${email}.is_legacy, FALSE) = FALSE
  AND COALESCE(${email}.remote_missing, FALSE) = FALSE AND COALESCE(${email}.filing_account_id, ${email}.mail_account_id) = ${email}.mail_account_id
  AND NOT EXISTS (SELECT 1 FROM mail_writebacks class_w WHERE class_w.email_id = ${email}.id AND class_w.user_id = ${email}.user_id
    AND (class_w.state IS NULL OR class_w.state NOT IN (${UNSETTLED_SQL})))
  AND EXISTS (SELECT 1 FROM mail_remote_occurrences class_o JOIN mail_remote_mailboxes class_mb ON class_mb.id = class_o.mailbox_id
      AND class_mb.user_id = class_o.user_id AND class_mb.mail_account_id = class_o.mail_account_id AND class_mb.state = 'active' AND class_mb.uidvalidity = class_o.uidvalidity
    WHERE class_o.email_id = ${email}.id AND class_o.user_id = ${email}.user_id AND class_o.mail_account_id = ${email}.mail_account_id AND class_o.presence = 'present'))`;
const syncAccountSql = (accountId: string) => `EXISTS (SELECT 1 FROM mail_accounts class_m WHERE class_m.id = ${accountId} AND class_m.sync_mode = 'sync')`;
/** An account whose mail is read again after a restore: Sync, or Download that leaves the provider's copies there. */
const rereadAccountSql = (accountId: string) => `EXISTS (SELECT 1 FROM mail_accounts class_r WHERE class_r.id = ${accountId}
  AND (class_r.sync_mode = 'sync' OR COALESCE(class_r.delete_emails_on_server, FALSE) = FALSE))`;

/** A message a default backup leaves out, on the alias `email`. */
const providerCopySql = (email: string) => `(${rereadAccountSql(`${email}.mail_account_id`)} AND ${serverLinkedEmailSql(email)})`;
/** The rows of a kept-mail table that a default backup holds; no alias (mariadb-dump's --where). */
function keptRowsWhere(table: typeof KEPT_MAIL_TABLES[number]) {
  return table === 'emails'
    ? `NOT ${providerCopySql('emails')}`
    : `email_id IN (SELECT kept.id FROM emails kept WHERE NOT ${providerCopySql('kept')})`;
}

/** The stored files (resolved paths) of one person's left-out messages in a mail root. */
async function leftOutFiles(executor: SqlExecutor, userId: string, root: 'attachments' | 'mail-raw') {
  const [rows] = await executor.query<RowDataPacket[]>(root === 'mail-raw'
    ? `SELECT e.raw_storage_path AS file FROM emails e WHERE e.user_id = ? AND e.raw_storage_path IS NOT NULL AND ${providerCopySql('e')}`
    : `SELECT a.storage_path AS file FROM email_attachments a JOIN emails e ON e.id = a.email_id
        WHERE e.user_id = ? AND a.storage_path IS NOT NULL AND ${providerCopySql('e')}`, [userId]);
  return rows.map(row => path.resolve(String(row.file)));
}

export { KEPT_MAIL_TABLES, serverLinkedEmailSql, syncAccountSql, rereadAccountSql, providerCopySql, keptRowsWhere, leftOutFiles };
