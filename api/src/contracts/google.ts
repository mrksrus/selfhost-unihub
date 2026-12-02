// Request and response shapes of the Google routes (routes/google.ts): the
// OAuth client an administrator enters. A person's sign-in uses the shapes
// every provider shares (sign-in.ts). The frontend imports these as types only.
export type { SignInAvailability as GoogleAvailability, SignInRequest as GoogleSignInRequest, SignInStarted as GoogleSignInStarted,
  SignInFailure as GoogleSignInFailure, SignInStatus as GoogleSignInStatus } from './sign-in';

/** The stored registration as the API shows it: the client secret never leaves the server. */
export interface GoogleRegistration {
  /** Google's client ID, ending in .apps.googleusercontent.com. */
  client_id: string;
  /** The HTTPS address of UniHub that Google sends people back to. */
  redirect_origin: string;
  has_secret: boolean;
  changed_at: string;
  /** Google refused the client ID or secret since this time; cleared by the next success. */
  refused_since: string | null;
}

/** GET /api/admin/google. */
export interface GoogleRegistrationResponse {
  registration: GoogleRegistration | null;
  /** `<redirect_origin>/api/oauth/google/callback`, to enter at Google. */
  redirect_uri: string | null;
  /** The addresses that may be chosen: HTTPS under a domain name, and one of the server's allowed origins. */
  origins: string[];
  /** Mail accounts that sign in through the registration. */
  accounts: number;
}

/** PUT /api/admin/google. An empty or absent secret keeps the stored one. */
export interface GoogleRegistrationInput {
  client_id: string;
  redirect_origin: string;
  secret?: string;
  current_password: string;
  /** The count of `accounts`, required when another client ID makes every connected mailbox sign in again. */
  confirm_accounts?: number;
}

/** DELETE /api/admin/google. */
export interface GoogleRegistrationRemoval {
  current_password: string;
  confirm_accounts?: number;
}
