import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, SqlExecutor } from '../types';
import type { DeviceClaim } from './devices';
import type { StartUser } from '../contracts/start';

import { db } from '../state';
import type { AuditEntry } from './audit';
import { generateToken, getClientIP, getSessionExpiry } from '../auth';
import { networkOf } from '../security/client-ip';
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

interface OpenedSession { token: string; deviceId: string; newDevice: boolean; firstDevice: boolean; newNetwork: boolean }

// A new session on the device the sign-in names (F5): the device and the
// session commit together, in the caller's transaction or in one of their own,
// with the person's sign-in network (IPv4 /24, IPv6 /64) counted. Whether the
// device and the network are new tags the sign-in's security entry.
// Sign-in, sign-up and a used setup link (routes/auth.ts, routes/invites.ts).
async function openSession(userId: string, device: DeviceClaim, req: RouteRequest, connection: SqlExecutor = db): Promise<OpenedSession> {
  const token = generateToken(userId);
  const expiresAt = getSessionExpiry();
  const origin = sessionOrigin(req);
  const network = networkOf(origin.ipAddress);
  const open = async (cx: SqlExecutor) => {
    const bound = await bindDevice(userId, device, origin.userAgent, cx);
    await createSession({ userId, token, expiresAt, deviceId: bound.id, ...origin }, cx);
    const [seen] = network ? await cx.execute<ResultSetHeader>(`INSERT INTO sign_in_networks (user_id, network, first_seen_at, last_seen_at)
      VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at), sign_ins = sign_ins + 1`, [userId, network]) : [null];
    return { token, deviceId: bound.id, newDevice: bound.isNew, firstDevice: bound.first, newNetwork: seen?.affectedRows === 1 };
  };
  return connection === db ? withTransaction(open) : open(connection);
}

/** The security entry of a session `openSession` opened. */
function signInEntry(userId: string, opened: OpenedSession, req: RouteRequest): AuditEntry {
  return { action: 'auth.signin', actorId: userId, targetUserId: userId, req, deviceId: opened.deviceId,
    details: { new_device: opened.newDevice, new_network: opened.newNetwork, ...(opened.firstDevice ? { first_device: true } : {}) } };
}

/** The signed-in person as GET /api/auth/me and GET /api/start answer it; null when the account is gone. */
async function currentUser(userId: string): Promise<StartUser | null> {
  const [[row]] = await db.execute<RowDataPacket[]>('SELECT id, email, full_name, avatar_url, role, timezone, two_factor_enabled FROM users WHERE id = ?', [userId]);
  if (!row) return null;
  return { ...row as StartUser, two_factor_enabled: !!Number(row.two_factor_enabled), permissions: permissionsOf(row.role), manages_groups: await managesAnyGroup(userId) };
}

export { openSession, signInEntry, sessionOrigin, currentUser };
export type { OpenedSession };
