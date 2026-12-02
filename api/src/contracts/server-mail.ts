// Server mail: the mail server UniHub itself sends from (invitations,
// password reset links), set up on the Server page (server.settings). The
// password is write-only; mailed links use the stored public address.

import type { AdminReauthentication } from './admin-accounts';

export type ServerMailSecurity = 'tls' | 'starttls';
export type ServerMailFailure = 'not_set_up' | 'host_blocked' | 'tls_untrusted' | 'auth_failed' | 'refused' | 'unreachable' | 'limited';

/** The certificate a server presented that did not verify, for the administrator to confirm. */
export interface ServerMailCertificate {
  subject: Record<string, string> | null;
  issuer: Record<string, string> | null;
  valid_to: string | null;
  fingerprint256: string | null;
  authorizationError: string | null;
}

export interface ServerMailSettings {
  host: string;
  port: number;
  security: ServerMailSecurity;
  username: string | null;
  has_password: boolean;
  /** The stored password cannot be decrypted (another ENCRYPTION_KEY): enter it again. */
  password_unreadable: boolean;
  from_address: string;
  /** The organisation's name: the From line and the mails' wording. */
  from_name: string;
  /** The address every mailed link starts with. */
  public_origin: string;
  /** The confirmed certificate of a server whose certificate does not verify; null for strict verification. */
  trusted_fingerprint256: string | null;
  changed_at: string;
  last_failure: { at: string; reason: ServerMailFailure } | null;
}

/** GET /api/admin/server-mail */
export interface ServerMailResponse {
  settings: ServerMailSettings | null;
  /** The public addresses to choose from: the server's allowed origins. */
  origins: string[];
}

/** PUT /api/admin/server-mail; an empty password keeps the stored one. */
export interface ServerMailSaveRequest extends AdminReauthentication {
  host: string;
  port: number;
  security: ServerMailSecurity;
  username?: string | null;
  password?: string;
  from_address: string;
  from_name: string;
  public_origin: string;
  trusted_fingerprint256?: string | null;
}

/** The result of one mail: sent, or why not, as a sentence for the page. */
export type ServerMailResult =
  | { sent: true }
  | { sent: false; kind: ServerMailFailure; message: string; code?: number; certificate?: ServerMailCertificate };

/** POST /api/admin/server-mail/test: a fixed text to the administrator's own address. */
export type ServerMailTestResponse = ServerMailResult;

/** An invitation sent with a setup link: null when none was asked for or server mail is not set up. */
export type InvitationMail = { sent: true } | { sent: false; kind: ServerMailFailure; message: string } | null;

/** POST /api/auth/password-reset/check */
export interface PasswordResetCheckResponse {
  email: string;
  /** The shortest password the person may set. */
  minimum: number;
}
