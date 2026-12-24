import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';

import crypto from 'crypto';
import { db } from '../state';
import { getClientIP } from '../auth';
import { currentRequestId, log, requestOrigin } from '../log';
import type { AuditKind } from '../contracts/security';

// Who did what to which account: administration, account security and the
// removal of a person's data (removing a mail account and its mail). An
// entry is written in the same transaction as the change where there is one,
// so a change and its record commit together. Entries carry ids, the client
// address and a few allowlisted values, never passwords, codes or content,
// and are kept for a year (pruneAuditLog, from background work).
const AUDIT_ACTIONS = [
  'auth.signin', 'auth.signin_failed', 'auth.password_changed', 'auth.two_factor_enabled', 'auth.two_factor_disabled',
  'auth.recovery_codes_replaced', 'auth.session_revoked', 'auth.account_deleted',
  'admin.password_reset', 'admin.role_changed', 'admin.two_factor_reset', 'admin.user_activated', 'admin.user_deactivated',
  'admin.user_deleted', 'admin.signup_mode_changed', 'admin.default_language_changed', 'admin.instance_backup_started', 'admin.instance_backup_settings_changed',
  // Data-safety policies and the administrator's path for a person (F13):
  // the target is the person whose data changed.
  'admin.policy_changed',
  'admin.mail_account_added', 'admin.mail_account_changed', 'admin.mail_account_removed', 'admin.mail_account_reset',
  'admin.calendar_account_added', 'admin.calendar_account_changed', 'admin.calendar_account_removed',
  // admin.backup_deleted: a personal backup, before 0.42; admin.export_deleted: an export.
  'admin.backup_deleted', 'admin.export_deleted', 'admin.bin_emptied', 'admin.bin_item_deleted', 'admin.data_cleared',
  'mail.account_disconnected', 'mail.account_purged',
  // A person signed one of their devices out for good (F5).
  'device.removed',
  // The organisation (0.30, F3): people, setup links, the owner, groups and
  // their members. admin.policy_changed names its target (installation or a group).
  'admin.user_created', 'admin.setup_link_created', 'admin.setup_link_revoked', 'auth.setup_completed', 'owner.transferred',
  'admin.device_removed', 'admin.devices_ended',
  'admin.group_created', 'admin.group_deleted', 'admin.group_manager_set', 'group.renamed', 'group.member_added', 'group.member_removed',
  // An administrator's correction of a person's company directory entry (0.31).
  'admin.directory_changed',
  // A calendar's change of owner at once, its archive and binning (calendar-ownership.ts).
  'calendar.handed_over', 'admin.calendar_handed_over', 'admin.calendar_archived', 'admin.calendar_unarchived', 'admin.calendar_binned',
  // The owner started deleting chat messages under a shorter retention before its 24 hours were over.
  'admin.chat_retention_applied',
  // The Microsoft 365 app registration saved or removed (routes/microsoft.ts); never its secret.
  'admin.microsoft_registration_changed', 'admin.microsoft_registration_removed',
  // The same for Google's OAuth client (routes/google.ts).
  'admin.google_registration_changed', 'admin.google_registration_removed',
  // Server mail saved or removed (never its password), an invitation mailed, a password reset by mail.
  'admin.server_mail_changed', 'admin.server_mail_removed', 'admin.invitation_mailed',
  'auth.password_reset_requested', 'auth.password_reset_completed',
  'chat.new_key', 'chat.key_upgraded',
  // Instance backups that hold chat history under the old encryption, removed by an administrator.
  'admin.instance_backup_legacy_removed',
  // The personal backups of releases before 0.42 removed by an administrator, with the counts.
  'admin.personal_backups_removed',
  // The generated backup key shown once or replaced, a backup downloaded, an installation restored (no actor of the old one).
  'admin.instance_backup_key_shown', 'admin.instance_backup_key_replaced', 'admin.instance_backup_downloaded', 'admin.instance_backup_restored',
  // S/MIME certificates and trusted issuers (routes/smime.ts): fingerprints, never a key, a password or a file.
  'admin.smime_import', 'admin.smime_certificate_removed', 'admin.smime_issuer_added', 'admin.smime_issuer_removed', 'admin.smime_mail_servers_changed',
  'mail.smime_certificate_installed', 'mail.smime_certificate_removed',
  // AI access (services/ai-access.ts): a connection made, its levels changed, revoked, or
  // refused at its consent (no 2FA, off, the limit), and one use entry per connection and hour.
  'ai.connection_made', 'ai.connection_changed', 'ai.connection_revoked', 'ai.connection_refused', 'ai.token_used',
  // Security events: failed sign-ins (an unknown address only as a
  // keyed hash), spent budgets, refused requests, and the security review.
  'admin.address_book_restored', 'admin.calendar_restored',
  'auth.two_factor_failed', 'auth.limit_hit', 'request.csrf_refused', 'request.admin_refused',
  'security.finding_reviewed', 'security.findings_acknowledged', 'security.settings_changed', 'security.label_saved',
  'security.label_removed', 'security.trusted_proxies_changed', 'auth.sign_in_reported', 'logs.level_changed', 'logs.downloaded', 'logs.settings_changed',
] as const;
type AuditAction = typeof AUDIT_ACTIONS[number];
type AuditDetails = Record<string, string | number | boolean | null>;

interface AuditEntry {
  action: AuditAction;
  actorId: string | null;
  targetUserId?: string | null;
  req?: AuthRequest | null;
  details?: AuditDetails | null;
  /** The device of a sign-in, which the request's session does not name yet. */
  deviceId?: string | null;
}

const RETENTION_DAYS = 365;

// Where an entry came from: the request's origin as the boundary set it
// (log.ts), else what `req` says (a route called without the boundary); a
// worker outside any request has none.
function originOf(req: AuthRequest | null | undefined, deviceId: string | null | undefined) {
  const origin = requestOrigin();
  let ip = origin?.ip ?? null;
  if (!origin && req) try { ip = getClientIP(req as Parameters<typeof getClientIP>[0]) || null; } catch { /* unknown */ }
  const agent = origin ? origin.userAgent : req?.headers?.['user-agent'];
  return [ip?.slice(0, 45) || null, deviceId ?? origin?.deviceId ?? req?.sessionDeviceId ?? null,
    typeof agent === 'string' ? agent.slice(0, 512) || null : null, origin?.source ?? null] as const;
}

// An AI client's request names its connection in every entry (log.ts RequestOrigin).
function detailsOf(details: AuditDetails | null | undefined) {
  const connection = requestOrigin()?.connectionId;
  const merged = connection ? { ...details, connection } : details;
  return merged ? JSON.stringify(merged) : null;
}

/** Writes an entry on `executor` (pass the transaction's connection). Throws on failure. */
async function recordAudit({ action, actorId, targetUserId = null, req = null, details = null, deviceId }: AuditEntry, executor: SqlExecutor = db) {
  await executor.execute(`INSERT INTO audit_log (actor_id, action, target_user_id, ip_address, device_id, user_agent, source, request_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [actorId, action, targetUserId, ...originOf(req, deviceId), currentRequestId(), detailsOf(details)]);
}

/** For a change that already committed: a lost entry is logged, never a failed request. */
async function recordAuditAfter(entry: AuditEntry, executor: SqlExecutor = db) {
  await recordAudit(entry, executor).catch(error => log.error('AUDIT', 'Could not record an audit entry', error, { action: entry.action }));
}

// A change with no one transaction to write its entry in (it talks to a
// provider, or it is another service's): the entry is written first, with
// outcome 'pending', and the change only starts once it is stored, so no
// change ever lacks one. settleAudit then records 'done' and what only the
// change knows (the new account's id), or, when the request answered an
// error, 'unknown' with that answer: an error answer does not prove the
// change wrote nothing before it. An entry left 'pending' (a crash, a failed
// write) also says the change may have happened.
type AuditOutcome = 'pending' | 'done' | 'unknown';

/** Writes the entry before the change, with outcome 'pending'; throws on failure. Returns its id. */
async function recordAuditIntent(entry: AuditEntry): Promise<string> {
  const id = crypto.randomUUID();
  const details = detailsOf({ ...entry.details, outcome: 'pending' satisfies AuditOutcome });
  await db.execute(`INSERT INTO audit_log (id, actor_id, action, target_user_id, ip_address, device_id, user_agent, source, request_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, entry.actorId, entry.action, entry.targetUserId ?? null, ...originOf(entry.req, entry.deviceId), currentRequestId(), details]);
  return id;
}

/** Records the outcome of the change of an intent; a failure is logged, the entry then stays 'pending'. */
async function settleAudit(id: string, outcome: Exclude<AuditOutcome, 'pending'>, details: AuditDetails = {}) {
  await db.execute('UPDATE audit_log SET details = JSON_MERGE_PATCH(COALESCE(details, JSON_OBJECT()), ?) WHERE id = ?', [JSON.stringify({ ...details, outcome }), id])
    .catch(error => log.error('AUDIT', 'Could not record the outcome of an audit entry', error, { id }));
}

// The kinds the Security events list filters by.
const FAILED: readonly AuditAction[] = ['auth.signin_failed', 'auth.two_factor_failed', 'auth.limit_hit', 'request.csrf_refused', 'request.admin_refused'];
function auditKind(action: string): AuditKind {
  if (action === 'auth.signin') return 'signins';
  if ((FAILED as readonly string[]).includes(action)) return 'failed';
  return /^(admin|owner|group|security|logs)\./.test(action) ? 'administration' : 'account';
}

interface AuditRow extends RowDataPacket {
  id: string; created_at: Date | string; action: string; actor_id: string | null; actor_email: string | null;
  target_user_id: string | null; target_email: string | null; ip_address: string | null; request_id: string | null; details: unknown;
  device_id: string | null; user_agent: string | null; source: string | null;
}

interface AuditFilter { limit?: number; before?: { createdAt: string; id: string } | null; kind?: AuditKind | null; user?: string | null; source?: string | null }

/** Newest first; `before` is the created_at/id of the last entry of the previous page; `user` is the actor or the target; `source` is where the request came from. */
async function listAuditLog({ limit = 50, before = null, kind = null, user = null, source = null }: AuditFilter = {}) {
  const size = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
  const where: string[] = [];
  const values: unknown[] = [];
  if (before) { where.push('(a.created_at, a.id) < (?, ?)'); values.push(new Date(before.createdAt), before.id); }
  if (kind) {
    const actions = AUDIT_ACTIONS.filter(action => auditKind(action) === kind);
    where.push(`a.action IN (${actions.map(() => '?').join(', ')})`);
    values.push(...actions);
  }
  if (user) { where.push('(a.actor_id = ? OR a.target_user_id = ?)'); values.push(user, user); }
  if (source) { where.push('a.source = ?'); values.push(source); }
  const [rows] = await db.query<AuditRow[]>(`SELECT a.id, a.created_at, a.action, a.actor_id, actor.email AS actor_email,
      a.target_user_id, target.email AS target_email, a.ip_address, a.request_id, a.details, a.device_id, a.user_agent, a.source
    FROM audit_log a LEFT JOIN users actor ON actor.id = a.actor_id LEFT JOIN users target ON target.id = a.target_user_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.created_at DESC, a.id DESC LIMIT ${size + 1}`, values);
  const { labelOf } = require('./network-labels') as typeof import('./network-labels');
  const entries = await Promise.all(rows.slice(0, size).map(async row => ({
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    action: row.action,
    actor: row.actor_id ? { id: row.actor_id, email: row.actor_email } : null,
    target: row.target_user_id ? { id: row.target_user_id, email: row.target_email } : null,
    ipAddress: row.ip_address,
    requestId: row.request_id,
    details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details ?? null,
    kind: auditKind(row.action),
    deviceId: row.device_id,
    userAgent: row.user_agent,
    source: row.source,
    label: await labelOf(row.ip_address),
  })));
  return { entries, more: rows.length > size };
}

async function pruneAuditLog(executor: SqlExecutor = db) {
  const [result] = await executor.execute<import('mysql2/promise').ResultSetHeader>(
    `DELETE FROM audit_log WHERE created_at < UTC_TIMESTAMP() - INTERVAL ${RETENTION_DAYS} DAY LIMIT 10000`);
  return result.affectedRows;
}

export { AUDIT_ACTIONS, RETENTION_DAYS, auditKind, recordAudit, recordAuditAfter, recordAuditIntent, settleAudit, listAuditLog, pruneAuditLog };
export type { AuditAction, AuditDetails, AuditEntry, AuditFilter };
