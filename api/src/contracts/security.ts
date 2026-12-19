// Admin › Security, a person's own sign-ins and the security part of GET
// /api/start (routes/security.ts). The frontend imports these as types only.

/** The kinds the Security events list (GET /api/admin/audit?kind=) filters by. */
export type AuditKind = 'signins' | 'failed' | 'account' | 'administration';

export type SecurityRuleSwitch = 'attacks' | 'new_device' | 'admin_changes' | 'mass_changes';
export type IpRetentionDays = 30 | 90 | 180 | 365;

/** PUT /api/admin/security/settings and the summary: the master switch, each rule, how long addresses are kept. */
export interface SecuritySettingsValues {
  checks: boolean;
  rules: Record<SecurityRuleSwitch, boolean>;
  ip_retention_days: IpRetentionDays;
}

/**
 * What a finding says: many failures from one network or on one account, a
 * sign-in on a new device right after failures ('guessed'), a new device, a
 * network with a Flag label, a sensitive change on an administrator's
 * account, mass changes, every sign-in from one address, or a sign-in the
 * person reported.
 */
export type SecurityFindingRule = 'attack.network' | 'attack.account' | 'guessed' | 'new-device' | 'label' | 'admin-change'
  | 'mass' | 'single-address' | 'reported';
export type SecurityFindingState = 'open' | 'fine' | 'ended' | 'reported';

export interface NetworkLabelRef { name: string; mode: NetworkLabelMode }

export interface SecurityFinding {
  id: string;
  created_at: string;
  last_seen_at: string;
  rule: SecurityFindingRule;
  state: SecurityFindingState;
  /** The person it is about; null for a network or an unknown address. */
  user: { id: string; email: string | null; full_name: string | null } | null;
  /** The device it names, with its user agent; `signed_in` while it has a live session. */
  device: { id: string; user_agent: string | null; signed_in: boolean } | null;
  /** The network (or for 'single-address' the one address); null once erased. */
  network: string | null;
  label: NetworkLabelRef | null;
  hits: number;
  /** Counts and ids only: accounts, networks, the entries it was made from, the action of an admin change. */
  details: Record<string, unknown> | null;
  acknowledged: boolean;
  reviewed_at: string | null;
  reviewed_by: { id: string; email: string | null } | null;
}

/** GET /api/admin/security/findings: open ones newest first, then the last 50 reviewed. */
export interface SecurityFindingsResponse {
  open: SecurityFinding[];
  reviewed: SecurityFinding[];
  unacknowledged: number;
}

/** POST /api/admin/security/findings/:id/review. 'end' signs the named device out and needs the password; "Also deactivate" is the existing PUT /api/admin/users/:id/activate. */
export interface ReviewFindingRequest {
  decision: 'fine' | 'end';
  current_password?: string;
}
export interface ReviewFindingResponse { finding: SecurityFinding }

/** POST /api/admin/security/findings/acknowledge. */
export interface AcknowledgeFindingsResponse { acknowledged: number }

export type NetworkLabelMode = 'allowed' | 'flag';

export interface NetworkLabel {
  name: string;
  mode: NetworkLabelMode;
  range_count: number;
  updated_at: string;
}

/** PUT /api/admin/security/labels/:name: the ranges as text, one address or range per line (first CSV column, `#` comments). */
export interface SaveNetworkLabelRequest { mode: NetworkLabelMode; text: string }
/** The saved label and the numbers of the lines that could not be read. */
export interface SaveNetworkLabelResponse { label: NetworkLabel; skipped_lines: number[] }
export interface NetworkLabelsResponse { labels: NetworkLabel[] }

/** GET /api/admin/security/networks: each network people signed in from, newest first. */
export interface SignInNetwork {
  network: string;
  label: NetworkLabelRef | null;
  people: number;
  sign_ins: number;
  first_seen_at: string;
  last_seen_at: string;
  /** How many of those people an administrator marked it known for. */
  known_for: number;
}
export interface SignInNetworksResponse { networks: SignInNetwork[] }

/** Where requests come from and what UniHub makes of them, for the administrator's own request. */
export interface TrustedProxiesView {
  /** The address the connection came from (the image's Nginx is loopback). */
  socket: string | null;
  /** X-Forwarded-For, left to right, each with whether it is trusted. */
  hops: { address: string; trusted: boolean }[];
  /** The visitor's address as UniHub resolves it now. */
  resolved: string;
  /** TRUSTED_PROXY_CIDRS of the installation's configuration. */
  configured: string[];
  /** The ranges saved in Admin, which take the configuration's place; null when none are. */
  saved: string[] | null;
  /** With `?proxies=`: the address UniHub would resolve with those ranges; null when they are not valid. */
  preview?: string | null;
}

/** PUT /api/admin/security/trusted-proxies: null goes back to the installation's value. Needs the password. */
export interface SaveTrustedProxiesRequest { proxies: string[] | null; current_password?: string }

/** GET /api/admin/security. */
export interface SecuritySummaryResponse {
  settings: SecuritySettingsValues;
  open: number;
  unacknowledged: number;
  proxies: TrustedProxiesView;
  /** The one address every sign-in comes from while that finding is open. */
  single_address: string | null;
}

/** One entry of GET /api/auth/sign-ins: a sign-in or a failed attempt on the person's account, newest first. */
export interface SignInEntry {
  id: string;
  created_at: string;
  kind: 'signin' | 'failed' | 'two_factor_failed' | 'limit_hit';
  user_agent: string | null;
  ip_address: string | null;
  this_device: boolean;
  new_device: boolean;
  new_network: boolean;
  /** A sign-in whose device is still signed in and is not this one: "That wasn't me" is offered. */
  can_report: boolean;
}
export interface SignInsResponse { entries: SignInEntry[] }
export interface NotMeResponse { reported: true }

/** The security part of GET /api/start: no request of its own for the bell. */
export interface StartSecurity {
  /** Whether the Activity log is on (the policy logs.activity). */
  activity: boolean;
  /** Sign-ins on a new device of this person in the last 7 days, not from this device; the page keeps what it showed. */
  new_sign_ins: { count: number; latest: string | null };
  /** Unacknowledged findings, for a person who reads the security log; null for everyone else. */
  findings: number | null;
}
