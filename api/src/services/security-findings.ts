import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { AuthRequest } from '../types';
import type {
  SecurityFinding, SecurityFindingRule, SecurityFindingState, SecurityFindingsResponse, SignInEntry, SignInNetwork, StartSecurity,
} from '../contracts/security';

import { db } from '../state';
import { badRequest, conflict, notFound } from '../http/errors';
import { networkOf } from '../security/client-ip';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';
import { currentDevice, deviceAgents, endPersonDevices, removeDevice } from './devices';
import { labelOfNetwork } from './network-labels';
import { flag } from './security-rules';

// The review of findings: Acknowledge clears the count for
// every administrator, Fine remembers the network as known for the person,
// End it signs the named device out (endPersonDevices, after the route
// checked the password). A person reports a sign-in of their own as not
// theirs: that device is signed out and the administrators are told.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (value: unknown) => value === null || value === undefined ? null : (value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`)).toISOString();

const FINDING_COLUMNS = `f.id, f.created_at, f.last_seen_at, f.rule, f.state, f.user_id, u.email, u.full_name, f.device_id,
  f.network, f.hits, f.details, f.acknowledged_at, f.reviewed_at, f.reviewed_by, r.email AS reviewer_email`;
const FINDING_FROM = 'FROM security_findings f LEFT JOIN users u ON u.id = f.user_id LEFT JOIN users r ON r.id = f.reviewed_by';

async function toFindings(rows: RowDataPacket[]) {
  const devices = await deviceAgents(rows.map(row => row.device_id).filter(Boolean).map(String));
  return Promise.all(rows.map(row => toFinding(row, devices.get(String(row.device_id)))));
}

// A device signed out for good has no record left: the finding still names its id.
async function toFinding(row: RowDataPacket, device: { user_agent: string | null; signed_in: boolean } | undefined): Promise<SecurityFinding> {
  return {
    id: String(row.id), created_at: iso(row.created_at)!, last_seen_at: iso(row.last_seen_at)!,
    rule: row.rule as SecurityFindingRule, state: row.state as SecurityFindingState,
    user: row.user_id ? { id: String(row.user_id), email: row.email ?? null, full_name: row.full_name ?? null } : null,
    device: row.device_id ? { id: String(row.device_id), user_agent: device?.user_agent ?? null, signed_in: device?.signed_in ?? false } : null,
    network: row.network ?? null,
    label: row.rule === 'single-address' ? null : await labelOfNetwork(row.network ?? null),
    hits: Number(row.hits),
    details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details ?? null,
    acknowledged: row.acknowledged_at !== null,
    reviewed_at: iso(row.reviewed_at),
    reviewed_by: row.reviewed_by ? { id: String(row.reviewed_by), email: row.reviewer_email ?? null } : null,
  };
}

async function countOpen() {
  const [[row]] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) AS open, COALESCE(SUM(acknowledged_at IS NULL), 0) AS unacknowledged FROM security_findings WHERE state = 'open'");
  return { open: Number(row.open), unacknowledged: Number(row.unacknowledged) };
}

/** The one address every sign-in comes from, while that finding is open. */
async function openSingleAddress(): Promise<string | null> {
  const [[row]] = await db.execute<RowDataPacket[]>("SELECT network FROM security_findings WHERE rule = 'single-address' AND state = 'open' ORDER BY created_at DESC LIMIT 1");
  return row?.network ?? null;
}

/** GET /api/admin/security/findings. */
async function listFindings(): Promise<SecurityFindingsResponse> {
  const [open] = await db.execute<RowDataPacket[]>(`SELECT ${FINDING_COLUMNS} ${FINDING_FROM} WHERE f.state = 'open' ORDER BY f.created_at DESC, f.id DESC LIMIT 500`);
  const [reviewed] = await db.execute<RowDataPacket[]>(`SELECT ${FINDING_COLUMNS} ${FINDING_FROM} WHERE f.state <> 'open' ORDER BY f.reviewed_at DESC, f.id DESC LIMIT 50`);
  return { open: await toFindings(open), reviewed: await toFindings(reviewed), unacknowledged: (await countOpen()).unacknowledged };
}

async function findingById(id: string): Promise<SecurityFinding> {
  const [[row]] = await db.execute<RowDataPacket[]>(`SELECT ${FINDING_COLUMNS} ${FINDING_FROM} WHERE f.id = ?`, [id]);
  if (!row) throw notFound('FINDING_NOT_FOUND', 'Finding not found');
  return (await toFindings([row]))[0];
}

/** POST /api/admin/security/findings/acknowledge: every unacknowledged finding, for all administrators. */
async function acknowledgeFindings(adminId: string, req: AuthRequest | null) {
  return withTransaction(async cx => {
    const [result] = await cx.execute<ResultSetHeader>('UPDATE security_findings SET acknowledged_at = UTC_TIMESTAMP(), acknowledged_by = ? WHERE acknowledged_at IS NULL', [adminId]);
    if (result.affectedRows) await recordAudit({ action: 'security.findings_acknowledged', actorId: adminId, req, details: { findings: result.affectedRows } }, cx);
    return { acknowledged: result.affectedRows };
  });
}

/** Marks an open finding reviewed; 404 when it is unknown, 409 when someone reviewed it already. */
async function settle(adminId: string, id: string, state: 'fine' | 'ended', req: AuthRequest | null) {
  return withTransaction(async cx => {
    const [[row]] = await cx.execute<RowDataPacket[]>('SELECT id, state, user_id, network FROM security_findings WHERE id = ? FOR UPDATE', [id]);
    if (!row) throw notFound('FINDING_NOT_FOUND', 'Finding not found');
    if (row.state !== 'open') throw conflict('FINDING_REVIEWED', 'This finding was reviewed already');
    await cx.execute('UPDATE security_findings SET state = ?, reviewed_at = UTC_TIMESTAMP(), reviewed_by = ?, acknowledged_at = COALESCE(acknowledged_at, UTC_TIMESTAMP()) WHERE id = ?', [state, adminId, id]);
    // Fine remembers the network for the person: their next sign-in from it is quiet.
    if (state === 'fine' && row.user_id && row.network) {
      await cx.execute(`INSERT INTO sign_in_networks (user_id, network, first_seen_at, last_seen_at, sign_ins, known, known_by)
        VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), 0, TRUE, ?) ON DUPLICATE KEY UPDATE known = TRUE, known_by = VALUES(known_by)`, [row.user_id, row.network, adminId]);
    }
    await recordAudit({ action: 'security.finding_reviewed', actorId: adminId, targetUserId: row.user_id ?? null, req, details: { finding: id, decision: state } }, cx);
    return { userId: row.user_id ? String(row.user_id) : null };
  });
}

/** Fine. */
async function markFine(adminId: string, id: unknown, req: AuthRequest | null) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound('FINDING_NOT_FOUND', 'Finding not found');
  await settle(adminId, id, 'fine', req);
  return findingById(id);
}

/** End it: the named device is signed out, as an administrator does from the person's page. Runs as the confirmed caller. */
async function endFinding(adminId: string, id: unknown, req: AuthRequest | null) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound('FINDING_NOT_FOUND', 'Finding not found');
  const finding = await findingById(id);
  if (!finding.user || !finding.device) throw badRequest('FINDING_NO_DEVICE', 'This finding names no device to sign out');
  if (finding.state !== 'open') throw conflict('FINDING_REVIEWED', 'This finding was reviewed already');
  try {
    await endPersonDevices(adminId, finding.user.id, finding.device.id, req);
  } catch (error) {
    // Signed out meanwhile (by the person, an expiry or the clean-up): nothing is left to end.
    if ((error as { code?: string }).code !== 'DEVICE_NOT_FOUND') throw error;
  }
  await settle(adminId, id, 'ended', req);
  return findingById(id);
}

/** GET /api/admin/security/networks: the networks people signed in from, with their labels. */
async function listNetworks(): Promise<SignInNetwork[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT network, COUNT(*) AS people, SUM(sign_ins) AS sign_ins, MIN(first_seen_at) AS first_seen_at,
      MAX(last_seen_at) AS last_seen_at, SUM(known) AS known_for
    FROM sign_in_networks GROUP BY network ORDER BY MAX(last_seen_at) DESC LIMIT 500`);
  return Promise.all(rows.map(async row => ({ network: String(row.network), label: await labelOfNetwork(String(row.network)), people: Number(row.people),
    sign_ins: Number(row.sign_ins), first_seen_at: iso(row.first_seen_at)!, last_seen_at: iso(row.last_seen_at)!, known_for: Number(row.known_for) })));
}

const SIGN_IN_KINDS: Record<string, SignInEntry['kind']> = {
  'auth.signin': 'signin', 'auth.signin_failed': 'failed', 'auth.two_factor_failed': 'two_factor_failed', 'auth.limit_hit': 'limit_hit',
};

/** GET /api/auth/sign-ins: the last 20 sign-ins and failed attempts on the person's account. */
async function listSignIns(userId: string, token: string | null): Promise<SignInEntry[]> {
  const { deviceId: thisDevice } = await currentDevice(userId, token);
  const actions = Object.keys(SIGN_IN_KINDS);
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT a.id, a.created_at, a.action, a.user_agent, a.ip_address, a.device_id,
      JSON_VALUE(a.details, '$.new_device') IN ('true', '1') AS new_device, JSON_VALUE(a.details, '$.new_network') IN ('true', '1') AS new_network,
      EXISTS (SELECT 1 FROM sessions s WHERE s.device_id = a.device_id AND s.user_id = a.target_user_id AND s.expires_at > UTC_TIMESTAMP()) AS signed_in
    FROM audit_log a WHERE a.target_user_id = ? AND a.action IN (${actions.map(() => '?').join(', ')})
    ORDER BY a.created_at DESC, a.id DESC LIMIT 20`, [userId, ...actions]);
  return rows.map(row => {
    const thisOne = row.device_id !== null && String(row.device_id) === thisDevice;
    return {
      id: String(row.id), created_at: iso(row.created_at)!, kind: SIGN_IN_KINDS[String(row.action)],
      user_agent: row.user_agent ?? null, ip_address: row.ip_address ?? null, this_device: thisOne,
      new_device: !!Number(row.new_device), new_network: !!Number(row.new_network),
      can_report: row.action === 'auth.signin' && !thisOne && !!Number(row.signed_in),
    };
  });
}

/**
 * POST /api/auth/sign-ins/:id/not-me: a sign-in of the person's own that
 * was not them. Its device is signed out (removeDevice: never the device of
 * this request), a 'reported' finding tells the administrators, and the
 * page then opens Change password. 404 for anyone else's entry.
 */
async function reportSignIn(userId: string, token: string | null, id: unknown, req: AuthRequest | null) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound('SIGN_IN_NOT_FOUND', 'Sign-in not found');
  const [[entry]] = await db.execute<RowDataPacket[]>("SELECT id, device_id, ip_address FROM audit_log WHERE id = ? AND target_user_id = ? AND action = 'auth.signin'", [id, userId]);
  if (!entry?.device_id) throw notFound('SIGN_IN_NOT_FOUND', 'Sign-in not found');
  try {
    await removeDevice(userId, token, String(entry.device_id), req);
  } catch (error) {
    if ((error as { code?: string }).code !== 'DEVICE_NOT_FOUND') throw error;
  }
  await recordAudit({ action: 'auth.sign_in_reported', actorId: userId, targetUserId: userId, req, details: { entry: id, device: String(entry.device_id) } });
  await flag({ rule: 'reported', key: `reported:${id}`, userId, deviceId: String(entry.device_id), network: networkOf(entry.ip_address), details: { entry: id } });
  return { reported: true as const };
}

/** The security part of GET /api/start: new sign-ins count only when the checks told the person. */
async function startSecurity(userId: string, thisDevice: string, readsAudit: boolean): Promise<Omit<StartSecurity, 'activity'>> {
  const [[row]] = await db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS count, MAX(a.created_at) AS latest FROM audit_log a
    WHERE a.target_user_id = ? AND a.action = 'auth.signin' AND a.created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY
      AND JSON_VALUE(a.details, '$.new_device') IN ('true', '1')
      AND NOT (a.device_id <=> ?)
      AND EXISTS (SELECT 1 FROM security_findings f WHERE f.user_id = a.target_user_id AND f.device_id <=> a.device_id AND f.rule IN ('new-device', 'guessed'))`, [userId, thisDevice]);
  return {
    new_sign_ins: { count: Number(row.count), latest: iso(row.latest) },
    findings: readsAudit ? (await countOpen()).unacknowledged : null,
  };
}

export { listFindings, countOpen, openSingleAddress, acknowledgeFindings, markFine, endFinding, listNetworks, listSignIns, reportSignIn, startSecurity };
