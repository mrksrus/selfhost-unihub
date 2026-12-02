import { createContext } from 'react';
import type { Permission, Role } from '../../api/src/contracts/organisation';
import type { StartResponse } from '../../api/src/contracts/start';

export interface User {
  id: string;
  email: string;
  full_name?: string;
  avatar_url?: string;
  /** Stored role ('user' is shown as Member). Read rights through lib/permissions.ts can(), never by role name. */
  role?: Role;
  /** What the role grants (0.30); absent from an offline copy saved before. */
  permissions?: Permission[];
  /** The person manages at least one group (My groups). */
  manages_groups?: boolean;
  timezone?: string | null;
  two_factor_enabled?: boolean;
}

export interface AuthContextType {
  user: User | null;
  session: { authenticated: true } | null;
  loading: boolean;
  /** The server gave no usable answer (restarting, busy, or the proxy failed); not a sign-out. */
  serverUnavailable: boolean;
  retrySession: () => Promise<void>;
  isOffline?: boolean;
  offlineSavedAt?: string;
  /** This session check's start answer (GET /api/start); null after a sign-in, offline, or from a server without it. */
  start?: StartResponse | null;
  setUser: (user: User | null) => void;
  /** `rulesRevision`: the revision of the data rules the form listed, confirmed with the account. */
  signUp: (email: string, password: string, fullName: string, rulesRevision?: number | null) => Promise<{ error: Error | null; requiresApproval?: boolean }>;
  /** Sets the password of a setup link and signs in; `rulesRevision` is the revision of the rules the page listed. Errors carry the server's code (INVITE_INVALID). */
  acceptInvite: (token: string, password: string, fullName?: string | null, rulesRevision?: number | null) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null; requires2fa?: boolean; challengeToken?: string }>;
  verifyTwoFactorLogin: (challengeToken: string, code: string) => Promise<{ error: Error | null; usedRecoveryCode?: boolean; recoveryCodesRemaining?: number }>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
