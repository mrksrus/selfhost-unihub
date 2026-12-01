// Request and response shapes of the Microsoft 365 routes (routes/microsoft.ts):
// the app registration an administrator enters, and a person's sign-in that
// connects a Microsoft mailbox. The frontend imports these as types only.

/** Who may sign in; it must equal "Supported account types" of the registration at Microsoft. */
export type MicrosoftAudience = 'organisation' | 'organisations' | 'any';

/** The stored registration as the API shows it: the client secret never leaves the server. */
export interface MicrosoftRegistration {
  client_id: string;
  tenant_id: string;
  audience: MicrosoftAudience;
  /** The HTTPS address of UniHub that Microsoft sends people back to. */
  redirect_origin: string;
  has_secret: boolean;
  /** The secret's expiry as the administrator typed it from Microsoft's page (YYYY-MM-DD). */
  secret_expires_on: string | null;
  changed_at: string;
  /** Microsoft refused the secret since this time; cleared by the next success. */
  refused_since: string | null;
}

/** GET /api/admin/microsoft. */
export interface MicrosoftRegistrationResponse {
  registration: MicrosoftRegistration | null;
  /** `<redirect_origin>/api/oauth/microsoft/callback`, to enter at Microsoft. */
  redirect_uri: string | null;
  /** The addresses that may be chosen: HTTPS (or localhost) and one of the server's allowed origins. */
  origins: string[];
  /** Mail accounts that sign in through the registration. */
  accounts: number;
}

/** PUT /api/admin/microsoft. An empty or absent secret keeps the stored one. */
export interface MicrosoftRegistrationInput {
  client_id: string;
  tenant_id: string;
  audience: MicrosoftAudience;
  redirect_origin: string;
  secret?: string;
  secret_expires_on?: string | null;
  current_password: string;
  /** The count of `accounts`, required when another client ID makes every connected mailbox sign in again. */
  confirm_accounts?: number;
}

/** DELETE /api/admin/microsoft. */
export interface MicrosoftRegistrationRemoval {
  current_password: string;
  confirm_accounts?: number;
}

/** POST /api/admin/microsoft/test: an app token asked of Microsoft with the stored values. */
export type MicrosoftTestResult = 'ok' | 'wrong_secret' | 'secret_expired' | 'unknown_application' | 'unreachable' | 'not_set_up';
export interface MicrosoftTestResponse { result: MicrosoftTestResult; message: string }

/** GET /api/mail/oauth/microsoft: whether "Sign in with Microsoft" can be offered. */
export interface MicrosoftAvailability { available: boolean }

/**
 * POST /api/mail/oauth/microsoft. A new account takes the add dialog's
 * choices (mode, windows, the calendar); `account_id` signs an existing
 * account in again, or turns an Outlook password account into a signed-in one.
 */
export interface MicrosoftSignInRequest {
  account_id?: string;
  display_name?: string;
  sync_mode?: 'download' | 'sync';
  delete_emails_on_server?: boolean;
  confirm_address?: string;
  sync_window_days?: number | null;
  trash_window_days?: number | null;
  try_calendar_sync?: boolean;
  time_zone?: string;
}
/** `url` is opened in the browser (the phone's browser in the Android app). */
export interface MicrosoftSignInStarted { flow: string; url: string }

export type MicrosoftSignInFailure =
  | 'cancelled' // the person declined at Microsoft
  | 'admin_consent_required' // the organisation's Microsoft administrator has to approve UniHub first
  | 'wrong_account' // signed in as someone other than the account being signed in again
  | 'expired' // ten minutes passed, the session ended, or the server restarted
  | 'refused'; // Microsoft or the mail server refused, or the account could not be saved: see `error`

/** GET /api/mail/oauth/microsoft/:flow. */
export interface MicrosoftSignInStatus {
  state: 'waiting' | 'connected' | 'failed';
  account_id?: string;
  code?: MicrosoftSignInFailure;
  error?: string;
}
