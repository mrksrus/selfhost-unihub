import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { AuthRequest, SqlExecutor } from '../types';
import type { IpRetentionDays, SecurityRuleSwitch, SecuritySettingsValues, TrustedProxiesView } from '../contracts/security';

import { db } from '../state';
import { TRUSTED_PROXY_CIDRS } from '../config';
import { getClientIP, normalizeIp, parseCidr, rangeMatcher, resolverOf, trustedProxies, useTrustedProxies } from '../security/client-ip';
import { badRequest } from '../http/errors';
import { recordAudit } from './audit';
import { withTransaction } from './transactions';
import { assertCaller } from './caller-proof';
import { msg } from '../i18n';

// The installation's security configuration (system_settings): the checks
// and each rule on or off, how long addresses are kept, and the trusted
// proxies saved in Admin. One process reads and writes it, so the copy in
// memory is loaded at start and replaced on save.
const KEY = 'security';
// Written by an instance restore (instance-restore.ts): the new-device rule is quiet until then.
const QUIET_UNTIL_KEY = 'security_quiet_until';
// How far addresses are erased already, so each clean-up erases only the new slice.
const ERASED_KEY = 'security_erased_through';

const RULES: readonly SecurityRuleSwitch[] = ['attacks', 'new_device', 'admin_changes', 'mass_changes'];
const RETENTIONS: readonly IpRetentionDays[] = [30, 90, 180, 365];
const DEFAULTS: SecuritySettingsValues = { checks: true, rules: { attacks: true, new_device: true, admin_changes: true, mass_changes: true }, ip_retention_days: 90 };
const MAX_PROXIES = 32;

interface Stored extends SecuritySettingsValues { trusted_proxies: string[] | null }
let cached: Stored | null = null;

function parse(text: string | null): Stored {
  let value: Partial<Stored> = {};
  try { value = text ? JSON.parse(text) : {}; } catch { /* the defaults */ }
  const rules = Object.fromEntries(RULES.map(rule => [rule, typeof value.rules?.[rule] === 'boolean' ? value.rules[rule] : DEFAULTS.rules[rule]])) as Stored['rules'];
  return {
    checks: typeof value.checks === 'boolean' ? value.checks : DEFAULTS.checks,
    rules,
    ip_retention_days: RETENTIONS.includes(value.ip_retention_days as IpRetentionDays) ? value.ip_retention_days as IpRetentionDays : DEFAULTS.ip_retention_days,
    trusted_proxies: Array.isArray(value.trusted_proxies) ? value.trusted_proxies.map(String) : null,
  };
}

async function read(executor: SqlExecutor = db, lock = false) {
  const [rows] = await executor.execute<RowDataPacket[]>(`SELECT setting_value FROM system_settings WHERE setting_key = ?${lock ? ' FOR UPDATE' : ''}`, [KEY]);
  return parse(rows[0]?.setting_value ?? null);
}

/** Loads the settings and puts the saved proxies to use (startup). A saved value the resolver refuses falls back to the configuration's. */
async function loadSecuritySettings() {
  cached = await read();
  try { useTrustedProxies(cached.trusted_proxies); } catch { useTrustedProxies(null); }
  return cached;
}

async function getSecuritySettings(): Promise<Stored> {
  return cached ?? loadSecuritySettings();
}

async function write(cx: SqlExecutor, value: Stored) {
  await cx.execute(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [KEY, JSON.stringify(value)]);
}

/** PUT /api/admin/security/settings: any of the switches and the retention; a security entry names what changed. */
async function saveSecuritySettings(adminId: string, input: unknown, req: AuthRequest | null): Promise<SecuritySettingsValues> {
  const body = (input && typeof input === 'object' ? input : {}) as Partial<SecuritySettingsValues>;
  if (body.checks !== undefined && typeof body.checks !== 'boolean') throw badRequest('SECURITY_SETTINGS_INVALID', 'checks must be true or false');
  if (body.ip_retention_days !== undefined && !RETENTIONS.includes(body.ip_retention_days)) throw badRequest('SECURITY_SETTINGS_INVALID', 'Addresses are kept for 30, 90, 180 or 365 days');
  const rules = body.rules === undefined ? {} : body.rules;
  if (!rules || typeof rules !== 'object' || Object.entries(rules).some(([rule, on]) => !RULES.includes(rule as SecurityRuleSwitch) || typeof on !== 'boolean')) {
    throw badRequest('SECURITY_SETTINGS_INVALID', 'Unknown rule or value');
  }
  const saved = await withTransaction(async cx => {
    const current = await read(cx, true);
    const next: Stored = { ...current, checks: body.checks ?? current.checks, rules: { ...current.rules, ...rules }, ip_retention_days: body.ip_retention_days ?? current.ip_retention_days };
    const changed = [
      ...(next.checks !== current.checks ? ['checks'] : []),
      ...RULES.filter(rule => next.rules[rule] !== current.rules[rule]),
      ...(next.ip_retention_days !== current.ip_retention_days ? ['ip_retention_days'] : []),
    ];
    if (changed.length) {
      await write(cx, next);
      await recordAudit({ action: 'security.settings_changed', actorId: adminId, req, details: { changed: changed.join(','), checks: next.checks, ip_retention_days: next.ip_retention_days } }, cx);
    }
    return next;
  });
  cached = saved;
  const { trusted_proxies: _proxies, ...values } = saved;
  return values;
}

/** The ranges an administrator may save: valid for the resolver, at most /8 (IPv4) or /32 (IPv6) wide. */
function validProxies(input: unknown): string[] {
  if (!Array.isArray(input) || !input.length || input.length > MAX_PROXIES) throw badRequest('TRUSTED_PROXIES_INVALID', msg`Enter 1 to ${MAX_PROXIES} addresses or ranges`);
  return [...new Set(input.map(value => {
    let range;
    try { range = parseCidr(typeof value === 'string' ? value : ''); } catch { throw badRequest('TRUSTED_PROXIES_INVALID', msg`Not an address or range: ${String(value).slice(0, 64)}`); }
    if (range.prefix < (range.family === 'ipv4' ? 8 : 32)) throw badRequest('TRUSTED_PROXIES_INVALID', msg`Too wide: ${String(value)}. At most /8 for IPv4 and /32 for IPv6.`);
    return `${normalizeIp(range.address)}/${range.prefix}`;
  }))];
}

/** PUT /api/admin/security/trusted-proxies, after the route checked the password: null goes back to the configuration's value. */
async function saveTrustedProxies(adminId: string, input: unknown, req: AuthRequest | null) {
  const proxies = input === null ? null : validProxies(input);
  resolverOf(proxies);
  const saved = await withTransaction(async cx => {
    await assertCaller(cx);
    const current = await read(cx, true);
    const next = { ...current, trusted_proxies: proxies };
    await write(cx, next);
    await recordAudit({ action: 'security.trusted_proxies_changed', actorId: adminId, req, details: { proxies: proxies ? proxies.join(',') : null } }, cx);
    return next;
  });
  cached = saved;
  useTrustedProxies(proxies);
  return saved.trusted_proxies;
}

/** Where the administrator's own request came from and what UniHub makes of it; with `proposed`, what it would resolve then. */
function proxyView(req: AuthRequest, proposed: string | null, saved: string[] | null): TrustedProxiesView {
  const isTrusted = rangeMatcher(trustedProxies());
  const header = req.headers['x-forwarded-for'];
  const hops = typeof header === 'string' && header.length <= 4096 ? header.split(',').slice(-32).map(hop => normalizeIp(hop)).filter((hop): hop is string => !!hop) : [];
  const view: TrustedProxiesView = {
    socket: normalizeIp(req.socket?.remoteAddress) || null,
    hops: hops.map(address => ({ address, trusted: isTrusted(address) })),
    resolved: getClientIP(req as Parameters<typeof getClientIP>[0]),
    configured: [...TRUSTED_PROXY_CIDRS],
    saved,
  };
  if (proposed !== null) {
    try { view.preview = resolverOf(validProxies(proposed.split(',').map(value => value.trim()).filter(Boolean)))(req as Parameters<typeof getClientIP>[0]); } catch { view.preview = null; }
  }
  return view;
}

/** Until when the new-device rule is quiet after an instance restore; null when it is not. */
async function quietUntil(now = new Date()): Promise<Date | null> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [QUIET_UNTIL_KEY]);
  const until = rows.length ? new Date(String(rows[0].setting_value)) : null;
  return until && until > now ? until : null;
}

/**
 * The hourly clean-up of addresses and device details: past the
 * administrator's period the address, user agent and hashed address of
 * security entries, the address and device of activity entries and the
 * network of findings are erased, the rows stay; networks not seen for that
 * long go. Findings are kept a year. Answers how many rows changed.
 */
async function eraseOldAddresses(now = new Date()) {
  const { ip_retention_days: days } = await getSecuritySettings();
  const cutoff = new Date(now.getTime() - days * 86400000);
  const [rows] = await db.execute<RowDataPacket[]>('SELECT setting_value FROM system_settings WHERE setting_key = ?', [ERASED_KEY]);
  const from = rows.length ? new Date(String(rows[0].setting_value)) : new Date(0);
  let changed = 0;
  const run = async (sql: string, values: Date[]) => { changed += (await db.execute<ResultSetHeader>(sql, values))[0].affectedRows; };
  if (cutoff > from) {
    await run(`UPDATE audit_log SET ip_address = NULL, user_agent = NULL, details = JSON_REMOVE(details, '$.email_hash')
      WHERE created_at >= ? AND created_at < ? AND (ip_address IS NOT NULL OR user_agent IS NOT NULL OR JSON_EXISTS(details, '$.email_hash'))`, [from, cutoff]);
    await run('UPDATE activity_log SET ip_address = NULL, device_id = NULL WHERE created_at >= ? AND created_at < ? AND (ip_address IS NOT NULL OR device_id IS NOT NULL)', [from, cutoff]);
    // The dedupe key names the network or the hashed address; it is only needed within its hour, so it becomes the finding's own id.
    await run(`UPDATE security_findings SET network = NULL, dedupe_key = CONCAT(rule, ':', id)
      WHERE created_at >= ? AND created_at < ? AND (network IS NOT NULL OR dedupe_key <> CONCAT(rule, ':', id))`, [from, cutoff]);
    await db.execute('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      [ERASED_KEY, cutoff.toISOString()]);
  }
  await run('DELETE FROM sign_in_networks WHERE last_seen_at < ?', [cutoff]);
  await run('DELETE FROM security_findings WHERE created_at < UTC_TIMESTAMP() - INTERVAL 365 DAY LIMIT 10000', []);
  return changed;
}

/** Whether a rule runs now: the checks are on and so is the rule. */
async function ruleOn(rule: SecurityRuleSwitch) {
  const settings = await getSecuritySettings();
  return settings.checks && settings.rules[rule];
}

export { QUIET_UNTIL_KEY, loadSecuritySettings, getSecuritySettings, saveSecuritySettings, saveTrustedProxies, proxyView, quietUntil, eraseOldAddresses, ruleOn };
export type { Stored as StoredSecuritySettings };
