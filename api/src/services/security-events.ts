import type { AuditEntry } from './audit';

import { requestOrigin, log } from '../log';
import { consumeAuthAttempt, identityHash } from '../security/login-limits';
import { recordAudit } from './audit';

// Security entries anyone can cause without an account or by being refused:
// a failed sign-in for an unknown address, a spent attempt budget, a refused
// request. Each address may write 30 of them in 15 minutes (the `record`
// budget), so a public route cannot fill the table; the rules need 10. A
// failure here is logged, never the request's.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function recordBounded(entry: AuditEntry) {
  try {
    if (await consumeAuthAttempt('record', requestOrigin()?.ip ?? 'unknown')) return;
    await recordAudit(entry);
  } catch (error) {
    log.error('AUDIT', 'Could not record a security entry', error, { action: entry.action });
  }
}

/** The keyed hash an unknown address is kept as: the typed text may be a password in the wrong field. */
const emailHash = (email: string) => identityHash(email.trim().toLowerCase());

/** A sign-in with an address no account has. */
function recordUnknownSignIn(email: string) {
  return recordBounded({ action: 'auth.signin_failed', actorId: null, details: { unknown: true, email_hash: emailHash(email) } });
}

// A spent budget is recorded once per budget window, by this memory (a
// restart may record one more). The scopes of sign-in, sign-up, a second
// factor and password reset requests; an account's id becomes the target,
// an unknown address its hash.
const RECORDED_SCOPES = new Set(['ip', 'signup', 'password', 'secondFactor', 'resetIp']);
const MAX_REMEMBERED = 10000;
const hitUntil = new Map<string, number>();

async function recordLimitHit(scope: string, identity: string, retryAfterSeconds: number, now = Date.now()) {
  if (!RECORDED_SCOPES.has(scope)) return;
  const key = `${scope}:${identityHash(identity)}`;
  if ((hitUntil.get(key) ?? 0) > now) return;
  if (hitUntil.size >= MAX_REMEMBERED) hitUntil.clear();
  hitUntil.set(key, now + retryAfterSeconds * 1000);
  const unknown = identity.startsWith('unknown:') ? identity.slice('unknown:'.length) : null;
  await recordBounded({ action: 'auth.limit_hit', actorId: null, targetUserId: UUID.test(identity) ? identity : null,
    details: { scope, ...(unknown !== null ? { unknown: true, email_hash: emailHash(unknown) } : {}) } });
}

export { recordBounded, recordUnknownSignIn, recordLimitHit, emailHash };
