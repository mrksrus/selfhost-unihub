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

// A person's sign-in at Microsoft uses the shapes every provider shares (sign-in.ts).
export type { SignInAvailability as MicrosoftAvailability, SignInRequest as MicrosoftSignInRequest, SignInStarted as MicrosoftSignInStarted,
  SignInFailure as MicrosoftSignInFailure, SignInStatus as MicrosoftSignInStatus } from './sign-in';
