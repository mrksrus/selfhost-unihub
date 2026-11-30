import type { RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, SqlExecutor } from '../types';
import type { DeviceClaim } from './devices';
import type { StartUser } from '../contracts/start';

import { db } from '../state';
import { generateToken, getClientIP, getSessionExpiry } from '../auth';
import { bindDevice } from './devices';
import { createSession } from './sessions';
import { withTransaction } from './transactions';
import { managesAnyGroup } from './groups';
import { permissionsOf } from '../security/permissions';

// The address (through the trusted-proxy rules) and the browser of a new sign-in.
function sessionOrigin(req: RouteRequest) {
  let ipAddress: string | null = null;
  try { ipAddress = getClientIP(req as Parameters<typeof getClientIP>[0]) || null; } catch { /* unknown */ }
  const agent = req.headers?.['user-agent'];
  return { ipAddress, userAgent: typeof agent === 'string' ? agent : null };
}

// A new session on the device the sign-in names (F5): the device and the
// session commit together, in the caller's transaction or in one of their own.
// Sign-in, sign-up and a used setup link (routes/auth.ts, routes/invites.ts).
async function openSession(userId: string, device: DeviceClaim, req: RouteRequest, connection: SqlExecutor = db) {
  const token = generateToken(userId);
  const expiresAt = getSessionExpiry();
  const origin = sessionOrigin(req);
  const open = async (cx: SqlExecutor) => {
    const deviceId = await bindDevice(userId, device, origin.userAgent, cx);
    await createSession({ userId, token, expiresAt, deviceId, ...origin }, cx);
  };
  if (connection === db) await withTransaction(open); else await open(connection);
  return token;
}

/** The signed-in person as GET /api/auth/me and GET /api/start answer it; null when the account is gone. */
async function currentUser(userId: string): Promise<StartUser | null> {
  const [[row]] = await db.execute<RowDataPacket[]>('SELECT id, email, full_name, avatar_url, role, timezone, two_factor_enabled FROM users WHERE id = ?', [userId]);
  if (!row) return null;
  return { ...row as StartUser, two_factor_enabled: !!Number(row.two_factor_enabled), permissions: permissionsOf(row.role), manages_groups: await managesAnyGroup(userId) };
}

export { openSession, sessionOrigin, currentUser };
