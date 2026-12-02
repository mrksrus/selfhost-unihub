// Request and response shapes of a person's sign-in at a provider that
// connects a mailbox (routes/microsoft.ts, routes/google.ts): the same for
// every provider. The frontend imports these as types only.

/** GET /api/mail/oauth/<provider>: whether "Sign in with <provider>" can be offered. */
export interface SignInAvailability { available: boolean }

/**
 * POST /api/mail/oauth/<provider>. A new account takes the add dialog's
 * choices (mode, windows, the calendar); `account_id` signs an existing
 * account in again, or turns a password account of the provider's mail
 * server into a signed-in one.
 */
export interface SignInRequest {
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
export interface SignInStarted { flow: string; url: string }

export type SignInFailure =
  | 'cancelled' // the person declined at the provider
  | 'admin_consent_required' // the organisation's administrator at the provider has to approve UniHub first
  | 'wrong_account' // signed in as someone other than the account being signed in again
  | 'expired' // ten minutes passed, the session ended, or the server restarted
  | 'refused'; // the provider or the mail server refused, or the account could not be saved: see `error`

/** GET /api/mail/oauth/<provider>/:flow. */
export interface SignInStatus {
  state: 'waiting' | 'connected' | 'failed';
  account_id?: string;
  /** Google only, once connected: whether the calendar permission was given; without it the calendar is not turned on. */
  calendar?: boolean;
  code?: SignInFailure;
  error?: string;
}
