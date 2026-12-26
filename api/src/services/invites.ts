import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';
import type { InviteCheckResponse, SetupLink } from '../contracts/organisation';
import type { InvitationMail } from '../contracts/server-mail';

import crypto from 'node:crypto';
import { db } from '../state';
import { passwordMinimum } from './sign-in-policies';
import { badRequest, forbidden, notFound } from '../http/errors';
import { can } from '../security/permissions';
import { getAllowedOriginForRequest } from '../http/request';
import { recordAudit, recordAuditAfter } from './audit';
import { deliver, invitationMail } from './server-mail';
import { currentLanguage, requestLanguage, userLanguage } from '../i18n/language';
import { assertCaller } from './caller-proof';
import { acknowledgeAtSignup, getEffectivePolicies, policiesIn } from './settings';
import { withTransaction } from './transactions';
import { utcIso as iso } from './sql';
import { msg, s, trMaybe } from '../i18n';

// Setup links (0.30, Add person): an administrator adds a person, who sets
// their own password through a link. The link carries 32 random bytes in its
// fragment (/invite#<token>, never in a server or proxy log); only their
// SHA-256 is stored. One live link per person: a new one replaces it,
// revoking deletes it, using it marks it used, and it ends after 7 days. An
// unknown, used, expired or revoked link gets one answer, 404 INVITE_INVALID.
// A person who has a password already gets no link (resetting a password is
// the administrator's password reset). Installation state: an instance
// restore deletes every link (instance-restore.ts).

const LINK_DAYS = 7;
const invalid = () => notFound('INVITE_INVALID', 'This setup link is not valid any more. Ask your administrator for a new one.');
const hashOf = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
// A reset link (password reset by mail) is the person's row too, hashed apart
// so neither kind passes as the other, and only for a person with a password.
const resetHashOf = (token: string) => hashOf(`reset:${token}`);
const resetInvalid = () => notFound('RESET_INVALID', 'This link is not valid any more. Ask for a new one on the sign-in page.');

async function assertPasswordLength(userId: string, password: string, executor: SqlExecutor = db) {
  const minimum = await passwordMinimum(userId, executor);
  if (password.length < minimum) throw badRequest('PASSWORD_TOO_SHORT', msg`Password must be at least ${minimum} characters`, { minimum });
}

// Shown once to copy. The page's own origin when the request came from it;
// else a path the page completes.
function linkFor(token: string, expiresAt: unknown, req: AuthRequest | null): SetupLink {
  const origin = req ? getAllowedOriginForRequest(req as Parameters<typeof getAllowedOriginForRequest>[0]) ?? '' : '';
  return { url: `${origin}/invite#${token}`, expires_at: iso(expiresAt) };
}

const OWNER_SIGN_IN = s('Only the owner can change the owner\'s password, two-factor authentication or setup link.');
const ADMIN_ACCOUNT = s('Only the owner can deactivate, activate or delete another administrator, or change their password, two-factor authentication, setup link or data.');

/**
 * In the transaction of a change to another person's account (deactivating,
 * activating or deleting it, changing their sign-in, or their data on the
 * administrator's path), with their row locked: an administrator's or the
 * owner's account is the owner's to change, as making and removing
 * administrators is. Otherwise one administrator could remove another, sign
 * in as them or destroy their data. Ending their sessions or devices stays
 * open to every administrator; one's own account is not checked here.
 */
async function assertMayChangeAdmin(cx: SqlExecutor, userId: string, actorId: string) {
  if (userId === actorId) return;
  const [rows] = await cx.execute<RowDataPacket[]>("SELECT 1 FROM users WHERE id = ? AND role IN ('owner', 'admin') FOR UPDATE", [userId]);
  if (!rows.length) return;
  const [[actor]] = await cx.execute<RowDataPacket[]>('SELECT role FROM users WHERE id = ? LOCK IN SHARE MODE', [actorId]);
  if (!can(actor?.role, 'admins.manage')) throw forbidden('ADMINS_OWNER_ONLY', ADMIN_ACCOUNT);
}

/**
 * In the transaction of a change to another person's sign-in (their
 * password, two-factor authentication, a setup link), with their row locked:
 * only the owner changes the owner's sign-in. Otherwise an administrator
 * could sign in as the owner and so make or remove administrators.
 */
async function assertMayChangeSignIn(cx: SqlExecutor, userId: string, actorId: string) {
  if (userId === actorId) return;
  const [rows] = await cx.execute<RowDataPacket[]>("SELECT 1 FROM users WHERE id = ? AND role = 'owner' FOR UPDATE", [userId]);
  if (rows.length) throw badRequest('OWNER_PROTECTED', OWNER_SIGN_IN);
  await assertMayChangeAdmin(cx, userId, actorId);
}

/**
 * In the caller's transaction, with the person's row locked: a new link for
 * a person without a password; an earlier link stops working.
 */
async function createSetupLink(cx: SqlExecutor, adminId: string, userId: string, req: AuthRequest | null = null): Promise<SetupLink> {
  const [[person]] = await cx.execute<RowDataPacket[]>('SELECT password_hash FROM users WHERE id = ? FOR UPDATE', [userId]);
  if (!person) throw notFound('USER_NOT_FOUND', 'User not found');
  await assertMayChangeSignIn(cx, userId, adminId);
  if (person.password_hash) throw badRequest('ALREADY_SET_UP', 'This person has set their password. Reset it instead if they lost it.');
  const token = crypto.randomBytes(32).toString('base64url');
  await cx.execute(`INSERT INTO invites (id, user_id, token_hash, created_by, created_at, expires_at)
      VALUES (UUID(), ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ${LINK_DAYS} DAY)
    ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), created_by = VALUES(created_by), created_at = VALUES(created_at),
      expires_at = VALUES(expires_at), used_at = NULL`, [userId, hashOf(token), adminId]);
  const [[row]] = await cx.execute<RowDataPacket[]>('SELECT expires_at FROM invites WHERE user_id = ?', [userId]);
  await recordAudit({ action: 'admin.setup_link_created', actorId: adminId, targetUserId: userId, req }, cx);
  return linkFor(token, row.expires_at, req);
}

/** POST /api/admin/users/:id/setup-link (users.manage): a new link; the earlier one stops working. */
async function renewSetupLink(adminId: string, userId: string, req: AuthRequest | null = null): Promise<SetupLink> {
  return withTransaction(async cx => {
    await assertCaller(cx);
    return createSetupLink(cx, adminId, userId, req);
  });
}

/** DELETE /api/admin/users/:id/setup-link (users.manage): the person's link stops working. */
async function revokeSetupLink(adminId: string, userId: string, req: AuthRequest | null = null): Promise<{ revoked: boolean }> {
  return withTransaction(async cx => {
    await assertCaller(cx);
    await assertMayChangeSignIn(cx, userId, adminId);
    const [result] = await cx.execute<import('mysql2/promise').ResultSetHeader>('DELETE FROM invites WHERE user_id = ? AND used_at IS NULL', [userId]);
    if (result.affectedRows) await recordAudit({ action: 'admin.setup_link_revoked', actorId: adminId, targetUserId: userId, req }, cx);
    return { revoked: result.affectedRows > 0 };
  });
}

/** Whether to also mail a setup link, and the administrator's note; checked before anything changes. */
function invitationInput(input: unknown) {
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (body.send_mail != null && typeof body.send_mail !== 'boolean') throw badRequest('SEND_MAIL_INVALID', 'send_mail is true or false.');
  if (body.note != null && body.note !== '' && (typeof body.note !== 'string' || body.note.length > 1000 || body.send_mail !== true)) {
    throw badRequest('NOTE_INVALID', 'A note goes with a mail and has at most 1,000 characters.');
  }
  return { send: body.send_mail === true, note: typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null };
}

/**
 * After the link's transaction committed: mails it to the person's stored
 * address, its link on the stored public address. A failure leaves the
 * person and the link as they are; null when server mail is not set up.
 */
async function mailSetupLink(adminId: string, userId: string, link: SetupLink, note: string | null, req: AuthRequest | null = null): Promise<InvitationMail> {
  const [[row]] = await db.execute<RowDataPacket[]>(`SELECT u.email, u.full_name, a.full_name AS admin_name, a.email AS admin_email
    FROM users u JOIN users a ON a.id = ? WHERE u.id = ?`, [adminId, userId]);
  const token = link.url.slice(link.url.indexOf('#') + 1);
  // The invited person has not chosen a language: theirs is the installation's default.
  const lang = await userLanguage(userId);
  const result = await deliver(String(row.email), settings => invitationMail(settings, lang,
    { name: row.full_name ?? null, adminName: String(row.admin_name || row.admin_email), note, token, expiresAt: new Date(link.expires_at) }));
  if (!result.sent && result.kind === 'not_set_up') return null;
  await recordAuditAfter({ action: 'admin.invitation_mailed', actorId: adminId, targetUserId: userId, req, details: { sent: result.sent } });
  return result.sent ? { sent: true } : { sent: false, kind: result.kind, message: req ? trMaybe(await requestLanguage(req), result.message)! : result.message };
}

/** The people with a live link (for their status, "Invited"). */
async function peopleWithLiveLinks(executor: SqlExecutor = db): Promise<Set<string>> {
  const [rows] = await executor.execute<RowDataPacket[]>('SELECT user_id FROM invites WHERE used_at IS NULL AND expires_at > UTC_TIMESTAMP()');
  return new Set(rows.map(row => String(row.user_id)));
}

// The person a live link is for: active and still without a password, or with one for a reset link.
async function personOfLink(token: unknown, executor: SqlExecutor, { lock = false, reset = false } = {}) {
  const refuse = reset ? resetInvalid : invalid;
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw refuse();
  const [[row]] = await executor.execute<RowDataPacket[]>(`SELECT i.user_id, i.expires_at, u.email, u.full_name FROM invites i JOIN users u ON u.id = i.user_id
    WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > UTC_TIMESTAMP() AND u.is_active = TRUE AND u.password_hash ${reset ? "<> ''" : "= ''"}${lock ? ' FOR UPDATE' : ''}`,
  [reset ? resetHashOf(token) : hashOf(token)]);
  if (!row) throw refuse();
  return { userId: String(row.user_id), email: String(row.email), fullName: row.full_name == null ? null : String(row.full_name), expiresAt: row.expires_at };
}

/** POST /api/auth/invite/check: who the link is for and the rules that will apply to them. */
async function checkInvite(input: unknown): Promise<InviteCheckResponse> {
  const person = await personOfLink((input as { token?: unknown } | null)?.token, db);
  // In the reader's language; the revision and what accepting confirms stay those of the English rules.
  const { rules, revision } = policiesIn(await currentLanguage(), await getEffectivePolicies(person.userId));
  return { email: person.email, full_name: person.fullName, expires_at: iso(person.expiresAt), data_rules: rules, rules_revision: revision };
}

/**
 * POST /api/auth/invite/accept, with the password hashed by the route: sets
 * it, uses up the link and confirms the rules revision the page showed, in
 * one transaction; `open` then opens the session in it (routes/invites.ts).
 */
async function acceptInvite<T>(input: { token: unknown; password: string; passwordHash: string; fullName: string | null; rulesRevision: unknown },
  open: (cx: SqlExecutor, userId: string) => Promise<T>, req: AuthRequest | null = null): Promise<{ userId: string; session: T }> {
  return withTransaction(async cx => {
    const person = await personOfLink(input.token, cx, { lock: true });
    await assertPasswordLength(person.userId, input.password, cx);
    await cx.execute('UPDATE users SET password_hash = ?, full_name = COALESCE(?, full_name) WHERE id = ?', [input.passwordHash, input.fullName, person.userId]);
    await cx.execute('UPDATE invites SET used_at = UTC_TIMESTAMP() WHERE user_id = ?', [person.userId]);
    await acknowledgeAtSignup(person.userId, input.rulesRevision, cx);
    await recordAudit({ action: 'auth.setup_completed', actorId: person.userId, targetUserId: person.userId, req }, cx);
    return { userId: person.userId, session: await open(cx, person.userId) };
  });
}

/** A reset link for 60 minutes for an active person with a password, replacing their earlier link: its token, or null. */
async function createResetLink(userId: string): Promise<string | null> {
  const token = crypto.randomBytes(32).toString('base64url');
  const [result] = await db.execute<import('mysql2/promise').ResultSetHeader>(`INSERT INTO invites (id, user_id, token_hash, created_by, created_at, expires_at)
      SELECT UUID(), id, ?, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 60 MINUTE FROM users WHERE id = ? AND is_active = TRUE AND password_hash <> ''
    ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), created_by = NULL, created_at = VALUES(created_at), expires_at = VALUES(expires_at), used_at = NULL`,
  [resetHashOf(token), userId]);
  return result.affectedRows ? token : null;
}

/** The person of a live reset link ({ userId, email }), or 404 RESET_INVALID; `lock` holds the link and the person. */
function personOfResetLink(token: unknown, executor: SqlExecutor = db, lock = false) {
  return personOfLink(token, executor, { lock, reset: true });
}

/** In the transaction of a password change: the person's live link is used up (a reset) or ends (another change). */
async function endLiveLink(userId: string, executor: SqlExecutor = db, { used = false } = {}) {
  await executor.execute(used ? 'UPDATE invites SET used_at = UTC_TIMESTAMP() WHERE user_id = ?' : 'DELETE FROM invites WHERE user_id = ? AND used_at IS NULL', [userId]);
}

/** For the route's early answer before the password is hashed: the link's person, or 404 INVITE_INVALID. */
async function inviteeOf(token: unknown): Promise<string> {
  return (await personOfLink(token, db)).userId;
}

export { OWNER_SIGN_IN, ADMIN_ACCOUNT, assertMayChangeAdmin, assertMayChangeSignIn, passwordMinimum, assertPasswordLength, createSetupLink, renewSetupLink, revokeSetupLink, invitationInput, mailSetupLink, createResetLink, personOfResetLink, endLiveLink, peopleWithLiveLinks, checkInvite, acceptInvite, inviteeOf };
