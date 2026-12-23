import type { RowDataPacket } from 'mysql2/promise';
import type { SecurityFindingRule } from '../contracts/security';

import crypto from 'node:crypto';
import { db } from '../state';
import { msg, s } from '../i18n';
import { networkOf } from '../security/client-ip';
import { getSecuritySettings, quietUntil } from './security-settings';
import { labelOf } from './network-labels';
import { enqueueNewSignIn, enqueueSecurityFinding } from './notifications';
import { activityOn, massChangers } from './activity';

// The security rules, run every 30 seconds by background work over
// the security entries of the last two minutes, with the hour before for
// the counts. Recording happens on write; nothing here sits in a sign-in.
// Every finding and notice has a permanent dedupe key, so a pass that runs
// twice, or again after a restart, changes nothing: no state in memory.
const MINUTE = 60000;
const RECENT_MS = 2 * MINUTE;
const NETWORK_ATTACK = { failures: 10, windowMs: 15 * MINUTE };
const ACCOUNT_ATTACK = { failures: 5, networks: 3, windowMs: 60 * MINUTE };
const GUESSED = { failures: 5, windowMs: 30 * MINUTE };
const SINGLE_ADDRESS_DAYS = 7;
// One person binning, deleting or moving this many items themselves in ten minutes (the Activity log).
const MASS = { items: 500, windowMs: 10 * MINUTE };
const FAILURES = ['auth.signin_failed', 'auth.two_factor_failed', 'auth.limit_hit'];
const ADMIN_CHANGES = ['auth.two_factor_disabled', 'admin.two_factor_reset', 'auth.recovery_codes_replaced', 'admin.role_changed', 'owner.transferred'];
const ADMIN_ROLES = ['owner', 'admin'];

// The notification's title, one whole sentence per rule.
const TITLES: Record<SecurityFindingRule, string> = {
  'attack.network': s('Security: many failed sign-ins from one network'),
  'attack.account': s('Security: many failed sign-ins on one account'),
  guessed: s('Security: sign-in right after failed attempts'),
  'new-device': s('Security: sign-in on a new device'),
  label: s('Security: sign-in from a flagged network'),
  'admin-change': s('Security: sensitive change on an administrator account'),
  mass: s('Security: many items changed at once'),
  'single-address': s('Security: every sign-in comes from one address'),
  reported: s('Security: a sign-in was reported'),
};

const BROWSERS: [RegExp, string][] = [[/UniHubAndroid\//, 'UniHub app'], [/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/UniHubAndroid\/|Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']];
/** "Firefox on Linux", as the pages name a device (src/lib/platform.ts describeUserAgent). */
function deviceInWords(agent: string | null) {
  const browser = agent ? BROWSERS.find(([pattern]) => pattern.test(agent))?.[1] : undefined;
  const system = agent ? SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1] : undefined;
  return browser && system ? msg`${browser} on ${system}` : browser || system || msg`An unknown device`;
}

const hourOf = (time: Date) => Math.floor(time.getTime() / 3600000);
const time = (value: unknown) => value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`);

interface Finding { rule: SecurityFindingRule; key: string; userId?: string | null; deviceId?: string | null; network?: string | null; hits?: number; details?: Record<string, unknown> }

/** Stores the finding once (later passes only refresh it) and answers its id; tells administrators unless `quiet`. */
async function flag(finding: Finding, { quiet = false } = {}): Promise<string> {
  await db.execute(`INSERT INTO security_findings (id, rule, dedupe_key, user_id, device_id, network, hits, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE last_seen_at = UTC_TIMESTAMP(), hits = GREATEST(hits, VALUES(hits))`,
  [crypto.randomUUID(), finding.rule, finding.key, finding.userId ?? null, finding.deviceId ?? null, finding.network ?? null, finding.hits ?? 1,
    finding.details ? JSON.stringify(finding.details) : null]);
  const [[row]] = await db.execute<RowDataPacket[]>('SELECT id, state FROM security_findings WHERE dedupe_key = ?', [finding.key]);
  // Again each pass while it is open: a notice lost to a crash is sent then, and its key keeps it to one.
  if (!quiet && row.state === 'open') await enqueueSecurityFinding(String(row.id), { title: TITLES[finding.rule], body: await whoOf(finding) });
  return String(row.id);
}

async function whoOf(finding: Finding) {
  if (!finding.userId) return finding.rule === 'attack.account' ? s('An address that has no account') : '';
  const [[person]] = await db.execute<RowDataPacket[]>('SELECT full_name, email FROM users WHERE id = ?', [finding.userId]);
  return person ? String(person.full_name || person.email) : '';
}

interface Failure { at: Date; account: string | null; userId: string | null; network: string | null }

async function allowed(network: string | null, cache: Map<string, boolean>) {
  if (!network) return false;
  if (!cache.has(network)) cache.set(network, (await labelOf(network.split('/')[0]))?.mode === 'allowed');
  return cache.get(network)!;
}

/** The one address of every sign-in of the last week, when there are sign-ins to two accounts or more and only one address. */
async function singleAddress(now: Date): Promise<string | null> {
  const [[row]] = await db.execute<RowDataPacket[]>(`SELECT COUNT(DISTINCT ip_address) AS addresses, COUNT(DISTINCT target_user_id) AS people, MIN(ip_address) AS address,
      SUM(ip_address IS NULL) AS unknown
    FROM audit_log WHERE action = 'auth.signin' AND created_at >= ?`, [new Date(now.getTime() - SINGLE_ADDRESS_DAYS * 1440 * MINUTE)]);
  return Number(row.addresses) === 1 && Number(row.unknown) === 0 && Number(row.people) >= 2 ? String(row.address) : null;
}

/** One pass of the rules; answers the findings it stored or refreshed. */
async function runSecurityRules(now = new Date()) {
  const settings = await getSecuritySettings();
  if (!settings.checks) return 0;
  const { rules } = settings;
  const recent = new Date(now.getTime() - RECENT_MS);
  const allowedCache = new Map<string, boolean>();
  let made = 0;

  const [failureRows] = await db.execute<RowDataPacket[]>(`SELECT created_at, target_user_id, ip_address, JSON_VALUE(details, '$.email_hash') AS email_hash
    FROM audit_log WHERE action IN (${FAILURES.map(() => '?').join(', ')}) AND created_at >= ? AND created_at <= ? ORDER BY created_at LIMIT 20000`,
  [...FAILURES, new Date(now.getTime() - RECENT_MS - ACCOUNT_ATTACK.windowMs), now]);
  const failures: Failure[] = failureRows.map(row => ({ at: time(row.created_at), userId: row.target_user_id ? String(row.target_user_id) : null,
    account: row.target_user_id ? String(row.target_user_id) : row.email_hash ? `h:${row.email_hash}` : null, network: networkOf(row.ip_address) }));

  // The newest failure of a group, if recent, and the failures of the window before it.
  const windows = (group: Failure[], windowMs: number) => {
    const last = group[group.length - 1];
    return last && last.at >= recent ? { last, within: group.filter(failure => failure.at.getTime() > last.at.getTime() - windowMs) } : null;
  };
  const groupBy = (key: (failure: Failure) => string | null, list: Failure[]) => {
    const groups = new Map<string, Failure[]>();
    for (const failure of list) { const k = key(failure); if (k) groups.set(k, [...groups.get(k) ?? [], failure]); }
    return groups;
  };

  if (rules.attacks) {
    let address: string | null | undefined;
    for (const [network, group] of groupBy(failure => failure.network, failures)) {
      const window = windows(group, NETWORK_ATTACK.windowMs);
      if (!window || window.within.length < NETWORK_ATTACK.failures || await allowed(network, allowedCache)) continue;
      // Every sign-in arriving from one address is the proxy, not an attack.
      address ??= await singleAddress(now);
      if (address) {
        await flag({ rule: 'single-address', key: `single-address:${now.toISOString().slice(0, 10)}`, network: address });
      } else {
        await flag({ rule: 'attack.network', key: `attack.network:${network}:${hourOf(window.last.at)}`, network, hits: window.within.length,
          details: { failures: window.within.length, accounts: new Set(window.within.map(failure => failure.account)).size } });
      }
      made++;
    }
    const counted: Failure[] = [];
    for (const failure of failures) if (!await allowed(failure.network, allowedCache)) counted.push(failure);
    for (const [account, group] of groupBy(failure => failure.account, counted)) {
      const window = windows(group, ACCOUNT_ATTACK.windowMs);
      if (!window || window.within.length < ACCOUNT_ATTACK.failures) continue;
      const networks = new Set(window.within.map(failure => failure.network).filter(Boolean)).size;
      if (networks < ACCOUNT_ATTACK.networks) continue;
      await flag({ rule: 'attack.account', key: `attack.account:${account}:${hourOf(window.last.at)}`, userId: window.last.userId, hits: window.within.length,
        details: { failures: window.within.length, networks } });
      made++;
    }
  }

  // Sign-ins of the last two minutes.
  const [signIns] = await db.execute<RowDataPacket[]>(`SELECT a.id, a.created_at, a.target_user_id, a.ip_address, a.device_id, a.user_agent, u.role,
      JSON_VALUE(a.details, '$.new_device') IN ('true', '1') AS new_device, JSON_VALUE(a.details, '$.first_device') IN ('true', '1') AS first_device
    FROM audit_log a JOIN users u ON u.id = a.target_user_id WHERE a.action = 'auth.signin' AND a.created_at >= ? AND a.created_at <= ?`, [recent, now]);
  const quietDays = signIns.length ? await quietUntil(now) : null;
  for (const entry of signIns) {
    const userId = String(entry.target_user_id);
    const at = time(entry.created_at);
    const network = networkOf(entry.ip_address);
    const label = await labelOf(entry.ip_address);
    const [[seen]] = network ? await db.execute<RowDataPacket[]>('SELECT known FROM sign_in_networks WHERE user_id = ? AND network = ?', [userId, network]) : [[undefined]];
    const quiet = label?.mode === 'allowed' || !!Number(seen?.known);
    const sign = { userId, deviceId: entry.device_id ? String(entry.device_id) : null, network, details: { entry: String(entry.id) } };
    if (label?.mode === 'flag') { await flag({ ...sign, rule: 'label', key: `label:${entry.id}`, details: { ...sign.details, label: label.name } }); made++; }
    if (!Number(entry.new_device) || quiet) continue;
    // Times are whole seconds: failures in the sign-in's own second count.
    const before = failures.filter(failure => failure.userId === userId && failure.at <= at && failure.at.getTime() >= at.getTime() - GUESSED.windowMs).length;
    const admin = ADMIN_ROLES.includes(String(entry.role));
    let rule: SecurityFindingRule | null = null;
    if (rules.attacks && before >= GUESSED.failures) rule = 'guessed';
    // A person's only device is not flagged (a first sign-in, or the first after a restore).
    else if (rules.new_device && !quietDays && !Number(entry.first_device)) rule = 'new-device';
    if (!rule) continue;
    // A member's new device is told to them; administrators are told of an administrator's, and of every guessed one.
    await flag({ ...sign, rule, key: `${rule}:${entry.id}`, hits: rule === 'guessed' ? before : 1 }, { quiet: rule === 'new-device' && !admin });
    await enqueueNewSignIn(userId, String(entry.id), msg`${deviceInWords(entry.user_agent ? String(entry.user_agent) : null)} signed in. Was it you?`);
    made++;
  }

  if (rules.admin_changes) {
    const [changes] = await db.execute<RowDataPacket[]>(`SELECT a.id, a.action, a.target_user_id, JSON_VALUE(a.details, '$.role') AS role FROM audit_log a
      JOIN users u ON u.id = a.target_user_id
      WHERE a.action IN (${ADMIN_CHANGES.map(() => '?').join(', ')}) AND a.created_at >= ? AND a.created_at <= ? AND u.role IN ('owner', 'admin')`, [...ADMIN_CHANGES, recent, now]);
    for (const change of changes) {
      if (change.action === 'admin.role_changed' && change.role !== 'admin') continue;
      await flag({ rule: 'admin-change', key: `admin-change:${change.id}`, userId: String(change.target_user_id), details: { action: String(change.action), entry: String(change.id) } });
      made++;
    }
  }
  // Only while the Activity log records: it is what the rule reads.
  if (rules.mass_changes && await activityOn()) {
    for (const { userId, items, first } of await massChangers(new Date(now.getTime() - MASS.windowMs), now, MASS.items)) {
      // One finding a person while it is open: a burst that goes on refreshes it.
      const [[open]] = await db.execute<RowDataPacket[]>("SELECT dedupe_key FROM security_findings WHERE rule = 'mass' AND user_id = ? AND state = 'open' ORDER BY created_at DESC LIMIT 1", [userId]);
      await flag({ rule: 'mass', key: open ? String(open.dedupe_key) : `mass:${userId}:${hourOf(first)}`, userId, hits: items, details: { items } });
      made++;
    }
  }
  return made;
}

export { runSecurityRules, flag, deviceInWords, TITLES };
