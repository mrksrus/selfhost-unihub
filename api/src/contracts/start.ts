// GET /api/start: what a page needs before its first screen, in one answer.
// Each part is what its own route answers (GET /api/auth/me, /api/modules,
// /api/policies/effective, /api/settings/values, /api/devices/current); those
// routes stay. The frontend imports these as types only.

import type { CurrentDeviceResponse, DeviceLockReport } from './devices';
import type { MeOrganisation, Role } from './organisation';
import type { EffectivePoliciesResponse, PolicyKey } from './policies';
import type { ResolvedSettings, UserSettingValues } from './settings';
import type { StartSecurity } from './security';

/** The signed-in person, as GET /api/auth/me answers it. */
export interface StartUser extends MeOrganisation {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: Role;
  timezone: string | null;
  two_factor_enabled: boolean;
}

/** A module or page a policy turns off: the policy and its reason in plain words. */
export interface StartPolicyOff { key: PolicyKey; reason: string }

/** One module as GET /api/modules lists it, in the person's order. */
export interface StartModule {
  id: string;
  label: string;
  visible: boolean;
  enabled: boolean;
  background: boolean;
  backgroundSupported: boolean;
  policy?: StartPolicyOff;
}

/** One page as GET /api/modules lists it, in the person's order. */
export interface StartPage {
  id: string;
  label: string;
  module: string | null;
  visible: boolean;
  policy?: StartPolicyOff;
}

/**
 * GET /api/devices/current, and what the page needs to skip its start
 * requests: `keyed` when the device holds a device key (no adopt needed),
 * `reported` what it last reported with PUT /api/devices/current/lock (null
 * before its first report).
 */
export interface StartDevice extends CurrentDeviceResponse {
  keyed: boolean;
  reported: DeviceLockReport | null;
}

/** GET /api/start. 401 without a live session, as GET /api/auth/me. */
export interface StartResponse {
  user: StartUser;
  /** The browser's existing CSRF token, as GET /api/auth/me hands it. */
  csrfToken: string;
  modules: StartModule[];
  pages: StartPage[];
  policies: EffectivePoliciesResponse;
  settings: ResolvedSettings<UserSettingValues>;
  /** The installation's default language, for a device in neither English nor German. */
  default_language: 'en' | 'de';
  device: StartDevice;
  /** The bell's security facts (contracts/security.ts). */
  security: StartSecurity;
  /**
   * 32 bytes as base64url, for sealing what the page keeps of its last view
   * on this device. Derived per person and device, stored nowhere; given only
   * to a live session. The page keeps it in memory only.
   */
  view_key: string;
  /** Only for the owner while the first run is open: the page offers "Start empty" or "Restore from a backup" (contracts/instance-backup.ts). */
  first_run?: true;
}
