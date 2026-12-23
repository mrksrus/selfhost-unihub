// Admin › Security, a person's own sign-ins and the bell's security facts
// (api/src/routes/security.ts, the `security` part of GET /api/start).
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { describeUserAgent } from '@/lib/platform';
import type {
  AcknowledgeFindingsResponse, NetworkLabelMode, NetworkLabelsResponse, ReviewFindingRequest, ReviewFindingResponse, SaveNetworkLabelRequest, SaveNetworkLabelResponse,
  SaveTrustedProxiesRequest, SecurityFinding, SecurityFindingsResponse, SecuritySettingsValues, SecuritySummaryResponse, SignInNetworksResponse, SignInsResponse,
  StartSecurity, TrustedProxiesView,
} from '../../api/src/contracts/security';
import type { StartResponse } from '../../api/src/contracts/start';
import { t, tn } from '@/i18n';

export type {
  IpRetentionDays, NetworkLabel, NetworkLabelMode, NetworkLabelRef, SecurityFinding, SecurityFindingsResponse, SecurityRuleSwitch, SecuritySettingsValues,
  SecuritySummaryResponse, SignInEntry, SignInNetwork, StartSecurity, TrustedProxiesView,
} from '../../api/src/contracts/security';

function answered<T>(data: T | null | undefined): T {
  if (!data) throw new Error(t('The server did not answer.'));
  return data;
}

export const securityQueryKeys = {
  summary: ['admin', 'security'] as const,
  /** What UniHub would see with other trusted proxies; under the summary's key, so a save refreshes it. */
  preview: (proxies: string) => ['admin', 'security', 'preview', proxies] as const,
  findings: ['admin', 'security', 'findings'] as const,
  networks: ['admin', 'security', 'networks'] as const,
  labels: ['admin', 'security', 'labels'] as const,
  signIns: ['auth', 'sign-ins'] as const,
  start: ['start', 'security'] as const,
};

export async function fetchSecuritySummary(signal?: AbortSignal, proxies?: string) {
  return answered(unwrap(await api.get<SecuritySummaryResponse>(`/admin/security${proxies === undefined ? '' : `?proxies=${encodeURIComponent(proxies)}`}`, { signal })));
}
export async function fetchFindings(signal?: AbortSignal) {
  return answered(unwrap(await api.get<SecurityFindingsResponse>('/admin/security/findings', { signal })));
}
export async function acknowledgeFindings() {
  return answered(unwrap(await api.post<AcknowledgeFindingsResponse>('/admin/security/findings/acknowledge')));
}
/** Fine remembers the network for the person; End it signs the named device out and needs the password. */
export async function reviewFinding(id: string, decision: ReviewFindingRequest['decision'], currentPassword?: string) {
  const body: ReviewFindingRequest = { decision, ...(currentPassword ? { current_password: currentPassword } : {}) };
  return answered(unwrap(await api.post<ReviewFindingResponse>(`/admin/security/findings/${encodeURIComponent(id)}/review`, body))).finding;
}
export async function fetchNetworks(signal?: AbortSignal) {
  return unwrap(await api.get<SignInNetworksResponse>('/admin/security/networks', { signal }))?.networks ?? [];
}
export async function fetchLabels(signal?: AbortSignal) {
  return unwrap(await api.get<NetworkLabelsResponse>('/admin/security/labels', { signal }))?.labels ?? [];
}
/** Saves the label's ranges as text; under a name that exists, it replaces them. Answers the lines that could not be read. */
export async function saveLabel(name: string, mode: NetworkLabelMode, text: string) {
  return answered(unwrap(await api.put<SaveNetworkLabelResponse>(`/admin/security/labels/${encodeURIComponent(name)}`, { mode, text } satisfies SaveNetworkLabelRequest)));
}
export async function removeLabel(name: string) {
  unwrap(await api.delete(`/admin/security/labels/${encodeURIComponent(name)}`));
}
export async function saveSecuritySettings(change: Partial<Omit<SecuritySettingsValues, 'rules'>> & { rules?: Partial<SecuritySettingsValues['rules']> }) {
  return answered(unwrap(await api.put<{ settings: SecuritySettingsValues }>('/admin/security/settings', change))).settings;
}
/** null goes back to the installation's value. */
export async function saveTrustedProxies(proxies: string[] | null, currentPassword: string) {
  return answered(unwrap(await api.put<{ proxies: TrustedProxiesView }>('/admin/security/trusted-proxies', { proxies, current_password: currentPassword } satisfies SaveTrustedProxiesRequest))).proxies;
}

export async function fetchSignIns(signal?: AbortSignal) {
  return unwrap(await api.get<SignInsResponse>('/auth/sign-ins', { signal }))?.entries ?? [];
}
/** "That wasn't me": that device is signed out and the administrators are told. */
export async function reportSignIn(id: string) {
  unwrap(await api.post(`/auth/sign-ins/${encodeURIComponent(id)}/not-me`));
}

// ── The bell ─────────────────────────────────────────────────────
// The start answer carries the facts; the bell asks GET /api/start again
// only to refresh them, never at a start.

export async function fetchStartSecurity(signal?: AbortSignal): Promise<StartSecurity | null> {
  return unwrap(await api.get<Partial<StartResponse>>('/start', { signal }))?.security ?? null;
}

/** Seeded from the start answer (SessionQueryProvider); read with `enabled: false` where no refresh is wanted. */
export const startSecurityQueryOptions = queryOptions({ queryKey: securityQueryKeys.start, queryFn: ({ signal }) => fetchStartSecurity(signal) });

const SEEN_KEY = (userId: string) => `unihub:sign-ins-seen:${userId}`;

/** The newest sign-in on a new device this browser already showed its person (the server keeps none). */
export function signInsSeen(userId: string): string | null {
  try { return localStorage.getItem(SEEN_KEY(userId)); } catch { return null; }
}

/** Settings › Security showed the sign-ins: the bell's entry goes until a newer one. */
export function markSignInsSeen(client: QueryClient, userId: string) {
  const latest = client.getQueryData<StartSecurity | null>(securityQueryKeys.start)?.new_sign_ins.latest;
  if (!latest || latest === signInsSeen(userId)) return;
  try { localStorage.setItem(SEEN_KEY(userId), latest); } catch { return; }
  // A new object, so the bell reads the stored mark again.
  client.setQueryData<StartSecurity | null>(securityQueryKeys.start, current => current && { ...current });
}

/** The findings list knows the count the bell shows. */
export function setFindingsCount(client: QueryClient, unacknowledged: number) {
  client.setQueryData<StartSecurity | null>(securityQueryKeys.start, current => current && current.findings !== null ? { ...current, findings: unacknowledged } : current);
}

// ── Words ────────────────────────────────────────────────────────

const ADMIN_CHANGES: Record<string, string> = {
  'auth.two_factor_disabled': t('Two-factor authentication turned off on an administrator\'s account'),
  'admin.two_factor_reset': t('Two-factor authentication reset on an administrator\'s account'),
  'auth.recovery_codes_replaced': t('New recovery codes on an administrator\'s account'),
  'admin.role_changed': t('Someone was made administrator'),
  'owner.transferred': t('Ownership handed over'),
};

/** What a finding says, in plain words. */
export function findingTitle(finding: Pick<SecurityFinding, 'rule' | 'details'>) {
  switch (finding.rule) {
    case 'attack.network': return t('Many failed sign-ins from one network');
    case 'attack.account': return t('Failed sign-ins on one account from several networks');
    case 'guessed': return t('Sign-in on a new device right after failed attempts');
    case 'new-device': return t('New device');
    case 'label': return t('Sign-in from a flagged network');
    case 'admin-change': return ADMIN_CHANGES[String(finding.details?.action)] ?? t('Sensitive change on an administrator\'s account');
    case 'mass': return t('Many items changed in a short time');
    case 'single-address': return t('Every sign-in comes from one address');
    case 'reported': return t('Reported by the person: “That wasn\'t me”');
  }
}

const count = (value: unknown) => typeof value === 'number' && value > 0 ? value : null;

/** Who, which device, from where and how much: the second line of a finding. */
export function findingFacts(finding: SecurityFinding): string[] {
  const details = finding.details ?? {};
  const failures = count(details.failures);
  return [
    finding.user && (finding.user.full_name || finding.user.email || t('Deleted account')),
    finding.device && (finding.device.user_agent ? describeUserAgent(finding.device.user_agent) : t('A device that is signed out now')),
    finding.network && `${finding.network}${finding.label ? ` (${finding.label.name})` : ''}`,
    failures && tn('{count} attempt', '{count} attempts', failures),
    count(details.accounts) && tn('{count} account', '{count} accounts', Number(details.accounts)),
    count(details.networks) && tn('{count} network', '{count} networks', Number(details.networks)),
    count(details.items) && tn('{count} item', '{count} items', Number(details.items)),
    finding.rule === 'guessed' ? finding.hits > 0 && tn('after {count} failed attempt', 'after {count} failed attempts', finding.hits) : !failures && finding.hits > 1 && finding.rule !== 'mass' && t('seen {hits} times', { hits: finding.hits }),
  ].filter((fact): fact is string => !!fact);
}
