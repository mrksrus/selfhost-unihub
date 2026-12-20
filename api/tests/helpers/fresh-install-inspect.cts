import type { RowDataPacket } from 'mysql2/promise';
// Piped into an installation by scripts/instance-backup-drill.mts. Reports,
// for one user, what only the server can see: rows per table, stored files, references, credentials and
// background state. Read-only; prints JSON without any secret.
//
// leftOut, mirror: the messages a default instance backup leaves out (its
// provider copies, by the release's own rule) and, per table, this person's
// rows that go with them; a stored file of theirs is marked mirror.
const crypto = (require('node:crypto') as typeof import('node:crypto'));
const fs = (require('node:fs') as typeof import('node:fs'));
const path = (require('node:path') as typeof import('node:path'));
const apiRoot = process.env.UNIHUB_API_ROOT!;
const mysql = require(require.resolve('mysql2/promise', { paths: [apiRoot] })) as typeof import('mysql2/promise');
// The tables of each kind of data, their references and stored files, as the
// personal backup's catalog listed them; data only.
const catalog = {"SECTION_POLICIES": {"settings": {"tables": ["user", "user_settings"]}, "contacts": {"tables": ["contacts", "contact_values", "contact_properties", "contact_photos", "contact_uid_aliases", "contact_duplicate_dismissals", "bin_items"]}, "calendar": {"tables": ["calendar_accounts", "calendar_calendars", "calendar_settings", "calendar_series", "calendar_events", "calendar_event_subtasks", "calendar_event_attendees", "calendar_event_external_refs", "task_order", "calendar_overlay_restores", "bin_items"]}, "mail": {"tables": ["mail_accounts", "mail_account_settings", "mail_templates", "mail_folders", "mail_folder_remote_boxes", "mail_sender_rules", "emails", "email_attachments", "mail_email_scores", "mail_folder_reconciliations", "mail_folder_recovery_items", "mail_folder_rule_overrides", "mail_remote_mailboxes", "mail_remote_occurrences", "mail_gmail_messages", "mail_writebacks", "mail_operation_attempts", "mail_command_receipts", "mail_engine_quarantine"]}, "recordings": {"tables": ["recordings", "recording_tags", "recording_tag_links", "recording_transcription_jobs", "bin_items"]}}, "TABLE_POLICIES": {"bin_items": {"rowSection": "module"}}, "REFERENCES": {"contact_values": {"contact_id": "contacts"}, "contact_properties": {"contact_id": "contacts"}, "contact_photos": {"contact_id": "contacts"}, "contact_uid_aliases": {"contact_id": "contacts"}, "contact_duplicate_dismissals": {"contact_a": "contacts", "contact_b": "contacts"}, "calendar_calendars": {"account_id": "calendar_accounts"}, "calendar_settings": {"calendar_id": "calendar_calendars"}, "calendar_series": {"calendar_id": "calendar_calendars"}, "calendar_events": {"calendar_id": "calendar_calendars", "series_id": "calendar_series"}, "calendar_event_subtasks": {"event_id": "calendar_events"}, "calendar_event_attendees": {"event_id": "calendar_events"}, "calendar_event_external_refs": {"event_id": "calendar_events", "calendar_id": "calendar_calendars", "account_id": "calendar_accounts"}, "task_order": {"calendar_id": "calendar_calendars", "event_id": "calendar_events"}, "calendar_overlay_restores": {"calendar_id": "calendar_calendars"}, "mail_account_settings": {"mail_account_id": "mail_accounts"}, "mail_templates": {}, "mail_folders": {"mail_account_id": "mail_accounts"}, "mail_folder_remote_boxes": {"folder_id": "mail_folders", "mail_account_id": "mail_accounts"}, "mail_sender_rules": {"mail_account_id": "mail_accounts"}, "emails": {"mail_account_id": "mail_accounts", "filing_account_id": "mail_accounts"}, "email_attachments": {"email_id": "emails"}, "mail_email_scores": {"email_id": "emails"}, "mail_folder_reconciliations": {"mail_account_id": "mail_accounts"}, "mail_folder_recovery_items": {"email_id": "emails", "source_account_id": "mail_accounts", "original_filing_account_id": "mail_accounts", "target_account_id": "mail_accounts"}, "mail_folder_rule_overrides": {"rule_id": "mail_sender_rules", "mail_account_id": "mail_accounts"}, "mail_remote_mailboxes": {"mail_account_id": "mail_accounts"}, "mail_remote_occurrences": {"mail_account_id": "mail_accounts", "mailbox_id": "mail_remote_mailboxes", "email_id": "emails"}, "mail_gmail_messages": {"mail_account_id": "mail_accounts", "email_id": "emails"}, "mail_writebacks": {"mail_account_id": "mail_accounts", "email_id": "emails", "source_occurrence_id": "mail_remote_occurrences"}, "mail_operation_attempts": {"mail_account_id": "mail_accounts", "operation_id": "mail_writebacks"}, "mail_command_receipts": {}, "mail_engine_quarantine": {}, "recording_tag_links": {"recording_id": "recordings", "tag_id": "recording_tags"}, "recording_transcription_jobs": {"recording_id": "recordings"}}, "FILE_POLICIES": {"email_attachment": {"table": "email_attachments", "column": "storage_path"}, "raw_email": {"table": "emails", "column": "raw_storage_path"}, "recording": {"table": "recordings", "column": "storage_path"}, "recording_bin": {"table": "bin_items", "column": "file_refs"}}, "CONTENT_FILE_POLICIES": {"contact_photo": {"table": "contact_photos", "columns": ["sha256", "thumb_sha256"]}}} as {
  SECTION_POLICIES: Record<string, { tables: string[] }>; TABLE_POLICIES: Record<string, { rowSection?: string }>; REFERENCES: Record<string, Record<string, string>>;
  FILE_POLICIES: Record<string, { table: string; column: string }>; CONTENT_FILE_POLICIES: Record<string, { table: string; columns: string[] }>;
};
const { decrypt, useRestoredKeys } = require(path.join(apiRoot, 'src/security/encryption')) as typeof import('../../src/security/encryption');
const { providerCopySql } = require(path.join(apiRoot, 'src/services/instance-backup-scope')) as typeof import('../../src/services/instance-backup-scope');

const userId = process.env.INSPECT_USER_ID!;
const expectedSecrets = JSON.parse(process.env.INSPECT_SECRETS || '{"mail":[],"calendar":null}') as { mail: string[]; calendar: string | null };
// The image's storage, or a local installation's own (scripts/fresh-installations.mts).
const UPLOADS = process.env.UNIHUB_UPLOADS_ROOT || '/app/uploads';
const FILE_ROOTS: Record<string, string> = { email_attachment: 'attachments', raw_email: 'mail-raw', recording: 'recordings', recording_bin: 'recordings' };
const hash = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');

async function main() {
  if (!/^[0-9a-f-]{36}$/.test(userId)) throw new Error('INSPECT_USER_ID is required');
  const db = await mysql.createConnection({ host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT), database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, timezone: '+00:00' });
  const rows = async (sql: string, params: unknown[] = []) => (await db.query<RowDataPacket[]>(sql, params))[0];
  try {
    // The ENCRYPTION_KEYs a restore brought, as the API loads them at its start (instance-backup-key.ts loadKeyRing).
    const [ring] = await rows("SELECT setting_value FROM system_settings WHERE setting_key = 'restored_encryption_keys'");
    const opened = ring ? decrypt(String(ring.setting_value)) : null;
    if (opened) useRestoredKeys(JSON.parse(opened) as string[]);
    const columns = async (table: string) => (await rows('SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table])).map(row => row.name as string);
    const owned = async (table: string) => {
      if ((await columns(table)).includes('user_id')) return rows(`SELECT * FROM \`${table}\` WHERE user_id = ?`, [userId]);
      // A repeating event belongs to the user through its calendar.
      if (table === 'calendar_series') return rows('SELECT t.* FROM calendar_series t JOIN calendar_calendars c ON c.id = t.calendar_id WHERE c.user_id = ?', [userId]);
      // Tables without an owner column belong to the user through a mail account.
      return rows(`SELECT t.* FROM \`${table}\` t JOIN mail_accounts a ON a.id = t.mail_account_id WHERE a.user_id = ?`, [userId]);
    };
    const tables: Record<string, number> = {};
    const problems: string[] = [];
    const data: Record<string, RowDataPacket[]> = {};
    for (const [section, policy] of Object.entries(catalog.SECTION_POLICIES)) {
      for (const table of policy.tables) {
        if (table === 'user') continue;
        data[table] = await owned(table);
        // A table several sections share (the bin) counts each section's rows.
        const shared = catalog.TABLE_POLICIES[table]?.rowSection;
        tables[`${section}.${table}`] = shared ? data[table].filter(row => row[shared] === section).length : data[table].length;
      }
    }
    const leftOut = await rows(`SELECT e.id, a.email_address AS account, e.message_id, e.folder FROM emails e JOIN mail_accounts a ON a.id = e.mail_account_id
      WHERE e.user_id = ? AND ${providerCopySql('e')} ORDER BY e.id`, [userId]);
    const leftOutIds = new Set(leftOut.map(row => String(row.id)));
    // shortcut: counts the rows that name a left-out message directly, not rows two keys away (none in the seed); count deeper when the seed has them.
    const goesWith = (table: string, row: RowDataPacket) => leftOutIds.has(String(table === 'emails' ? row.id : row.email_id));
    const mirror: Record<string, number> = {};
    for (const [section, policy] of Object.entries(catalog.SECTION_POLICIES)) {
      for (const table of policy.tables) if (data[table]?.some(row => goesWith(table, row))) mirror[`${section}.${table}`] = data[table].filter(row => goesWith(table, row)).length;
    }
    // Ids of the stored-file rows a default instance backup leaves out (provider copies and their attachments).
    const mirrorFileRows = new Set([...leftOutIds, ...data.email_attachments.filter(row => leftOutIds.has(String(row.email_id))).map(row => String(row.id))]);
    // Every reference of this user's rows resolves to a row this user owns.
    for (const [table, references] of Object.entries(catalog.REFERENCES)) {
      for (const row of data[table] || []) {
        for (const [column, parent] of Object.entries(references)) {
          if (row[column] == null) continue;
          if (!(data[parent] || []).some(candidate => candidate.id === row[column])) problems.push(`${table}.${column} points outside the user's ${parent}`);
        }
      }
    }
    const linkedEvents = data.calendar_events.filter(event => event.source_email_id);
    for (const event of linkedEvents) {
      if (!data.emails.some(email => email.id === event.source_email_id)) problems.push(`calendar_events.source_email_id of "${event.title}" does not name one of the user's emails`);
    }
    // Stored files: regular files, inside this user's directory, with the recorded bytes.
    const files: { kind: string; sha256: string; size: number; uid: number; mode: number; mirror: boolean }[] = [];
    for (const [kind, policy] of Object.entries(catalog.FILE_POLICIES)) {
      const bin = policy.table === 'bin_items';
      for (const row of (data[policy.table] || []).filter(item => !bin || item.item_type === 'recording')) {
        // A recording in the bin keeps its file under the bin's name, in the person's bin folder.
        const payload = bin ? (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) : null;
        const stored = (bin ? payload?.bin_path : row[policy.column]) as string | null;
        if (!stored) { problems.push(`${policy.table} row without ${policy.column}`); continue; }
        const directory = path.join(UPLOADS, FILE_ROOTS[kind], userId, ...(bin ? ['bin'] : [])) + path.sep;
        if (!path.resolve(stored).startsWith(directory)) { problems.push(`${kind} stored outside ${directory}: ${stored}`); continue; }
        let stat: import('node:fs').Stats;
        try { stat = fs.lstatSync(stored); } catch { problems.push(`${kind} file missing: ${stored}`); continue; }
        if (!stat.isFile()) { problems.push(`${kind} is not a regular file: ${stored}`); continue; }
        if (!fs.realpathSync(stored).startsWith(directory)) problems.push(`${kind} resolves outside ${directory}`);
        const bytes = fs.readFileSync(stored);
        if (kind === 'raw_email' && hash(bytes) !== row.raw_sha256) problems.push(`raw email bytes differ from raw_sha256: ${stored}`);
        if (kind !== 'raw_email' && Number(bin ? payload?.recording?.size_bytes : row.size_bytes) !== bytes.length) problems.push(`${kind} size differs from size_bytes: ${stored}`);
        files.push({ kind, sha256: hash(bytes), size: bytes.length, uid: stat.uid, mode: stat.mode & 0o777, mirror: mirrorFileRows.has(String(row.id)) });
      }
    }
    // Content-addressed files (contact photos): each named file once, inside
    // the user's directory, with the bytes its name promises.
    const CONTENT_ROOTS: Record<string, string> = { contact_photo: 'contact-photos' };
    for (const [kind, policy] of Object.entries(catalog.CONTENT_FILE_POLICIES)) {
      const names = new Set((data[policy.table] || []).flatMap(row => policy.columns.map(column => String(row[column]))));
      const directory = path.join(UPLOADS, CONTENT_ROOTS[kind], userId) + path.sep;
      for (const name of names) {
        const stored = path.join(directory, `${name}.jpg`);
        let stat: import('node:fs').Stats;
        try { stat = fs.lstatSync(stored); } catch { problems.push(`${kind} file missing: ${stored}`); continue; }
        if (!stat.isFile()) { problems.push(`${kind} is not a regular file: ${stored}`); continue; }
        if (!fs.realpathSync(stored).startsWith(directory)) problems.push(`${kind} resolves outside ${directory}`);
        const bytes = fs.readFileSync(stored);
        if (hash(bytes) !== name) problems.push(`${kind} bytes differ from their name: ${stored}`);
        files.push({ kind, sha256: hash(bytes), size: bytes.length, uid: stat.uid, mode: stat.mode & 0o777, mirror: false });
      }
    }
    const leftovers = ['backups/restores', 'backups/imports'].flatMap(dir => {
      const root = path.join(UPLOADS, dir);
      return fs.existsSync(root) ? fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory()).map(entry => path.join(entry.parentPath, entry.name)) : [];
    });
    const credentials = {
      mail: data.mail_accounts.map(account => ({ email_address: account.email_address, ciphertext_sha256: account.encrypted_password ? hash(account.encrypted_password) : null,
        matches: decrypt(account.encrypted_password) === expectedSecrets.mail[Number(/fresh-mail-(\d+)@/.exec(account.email_address)?.[1])],
        is_active: account.is_active, delete_emails_on_server: account.delete_emails_on_server, sync_mode: account.sync_mode })),
      calendar: data.calendar_accounts.map(account => ({ ciphertext_sha256: account.encrypted_password ? hash(account.encrypted_password) : null,
        matches: expectedSecrets.calendar != null && decrypt(account.encrypted_password) === expectedSecrets.calendar, is_active: account.is_active })),
    };
    const writebacks = data.mail_writebacks.map(row => ({ status: row.status, state: row.state, is_current: row.is_current, dispatched: row.dispatched }));
    const jobs = await rows('SELECT state, lease_owner, lease_until FROM mail_engine_jobs WHERE user_id = ?', [userId]);
    const [{ sessions }] = await rows('SELECT COUNT(*) AS sessions FROM sessions WHERE user_id = ?', [userId]);
    const [{ legacy }] = await rows('SELECT COUNT(*) AS legacy FROM tetris_scores WHERE user_id = ?', [userId]);
    console.log(JSON.stringify({ tables, mirror, leftOut: leftOut.map(row => ({ id: row.id, account: row.account, message_id: row.message_id, folder: row.folder })), problems, files, leftovers, credentials, writebacks, sessions: Number(sessions), legacyScores: Number(legacy),
      activeJobs: jobs.filter(job => ['queued', 'running'].includes(job.state) || job.lease_owner != null).length,
      sourceEmailLinks: linkedEvents.length, uploadsOwner: fs.statSync(UPLOADS).uid }));
  } finally { await db.end(); }
}
main().catch((error: Error) => { console.error(error.stack || error.message); process.exit(1); });
