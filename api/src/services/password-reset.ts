import type { RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';
import type { PasswordResetCheckResponse } from '../contracts/server-mail';

import { db } from '../state';
import { log } from '../log';
import { notFound } from '../http/errors';
import { consumeAuthAttempt } from '../security/login-limits';
import { recordAudit, recordAuditAfter } from './audit';
import { assertPasswordLength, createResetLink, endLiveLink, personOfResetLink } from './invites';
import { realtime } from './realtime';
import { deliver, passwordChangedMail, resetMail, serverMailReady } from './server-mail';
import { userLanguage } from '../i18n/language';
import { endUserSessions } from './sessions';
import { resolvePolicy } from './settings';
import { passwordMinimum } from './sign-in-policies';
import { withTransaction } from './transactions';

// Password reset by mail: a person with a password asks on the sign-in page
// and gets a single-use link for 60 minutes, kept as their row in `invites`
// (services/invites.ts). Completing it sets the password, ends every session
// and signs nobody in: the second factor is asked at the next sign-in.

const POLICY = 'auth.password_reset_email';
const allowed = async (userId: string, executor: SqlExecutor = db) => (await resolvePolicy(userId, POLICY, executor)).value === 'allowed';

/** Whether the sign-in page offers the reset: Everyone's rule allows it and server mail is set up. */
async function passwordResetOffered() {
  return await allowed('') && await serverMailReady();
}

/**
 * The work behind a request, started after the answer went out: nothing
 * here is ever answered, so neither the answer nor its timing tells whether
 * the address has an account. Stops silently for anyone the reset is not for.
 */
async function sendResetLink(email: string, req: AuthRequest | null) {
  const [[person]] = await db.execute<RowDataPacket[]>("SELECT id, email FROM users WHERE email = ? AND is_active = TRUE AND password_hash <> ''", [email]);
  if (!person) return;
  const userId = String(person.id);
  if (!await allowed(userId) || !await serverMailReady() || await consumeAuthAttempt('reset', userId)) return;
  const token = await createResetLink(userId);
  if (!token) return;
  await recordAuditAfter({ action: 'auth.password_reset_requested', actorId: userId, targetUserId: userId, req });
  const lang = await userLanguage(userId);
  await deliver(String(person.email), settings => resetMail(settings, lang, token));
}

/** Starts sendResetLink once the answer is sent; its failures are logged, never thrown. */
function requestPasswordReset(email: string, req: AuthRequest, res: import('node:http').ServerResponse) {
  res.once('close', () => {
    sendResetLink(email, req).catch(error => log.error('AUTH', 'A password reset request failed', error));
  });
}

/** POST /api/auth/password-reset/check: whose link it is and their shortest password. */
async function checkResetLink(token: unknown): Promise<PasswordResetCheckResponse> {
  const person = await personOfResetLink(token);
  return { email: person.email, minimum: await passwordMinimum(person.userId) };
}

/** For the route's early answer before the password is hashed: the link's person, or 404 RESET_INVALID. */
async function resetPersonOf(token: unknown): Promise<string> {
  return (await personOfResetLink(token)).userId;
}

/**
 * POST /api/auth/password-reset/complete, with the password hashed by the
 * route: in one transaction with the link's row and the person locked, the
 * link still live, the policy still allowing it and the person's minimum
 * met; sets the password, uses up the link and ends every session.
 */
async function completePasswordReset(input: { token: unknown; password: string; passwordHash: string }, req: AuthRequest | null) {
  const person = await withTransaction(async cx => {
    const linked = await personOfResetLink(input.token, cx, true);
    if (!await allowed(linked.userId, cx)) throw notFound('RESET_INVALID', 'Your administrator does not allow resetting a password by email.');
    await assertPasswordLength(linked.userId, input.password, cx);
    await cx.execute('UPDATE users SET password_hash = ? WHERE id = ?', [input.passwordHash, linked.userId]);
    await endLiveLink(linked.userId, cx, { used: true });
    await endUserSessions(linked.userId, cx);
    await recordAudit({ action: 'auth.password_reset_completed', actorId: linked.userId, targetUserId: linked.userId, req }, cx);
    return linked;
  });
  realtime.closeUser(person.userId);
  userLanguage(person.userId).then(lang => deliver(person.email, settings => passwordChangedMail(settings, lang)))
    .catch(error => log.error('AUTH', 'The password-changed mail failed', error));
}

export { passwordResetOffered, requestPasswordReset, checkResetLink, resetPersonOf, completePasswordReset };
