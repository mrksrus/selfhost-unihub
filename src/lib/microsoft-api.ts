import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type {
  MicrosoftAvailability, MicrosoftRegistration, MicrosoftRegistrationInput, MicrosoftRegistrationRemoval, MicrosoftRegistrationResponse,
  MicrosoftSignInRequest, MicrosoftSignInStarted, MicrosoftSignInStatus, MicrosoftTestResponse,
} from '../../api/src/contracts/microsoft';

export type { MicrosoftAudience, MicrosoftRegistration, MicrosoftRegistrationResponse, MicrosoftSignInStatus, MicrosoftTestResponse } from '../../api/src/contracts/microsoft';

// Microsoft 365: the app registration an administrator enters (Server ›
// Microsoft 365), and a person's sign-in at Microsoft that connects a mailbox.

export const MICROSOFT_SETUP_GUIDE_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/MICROSOFT_365_SETUP.md';

export const microsoftRegistrationQueryOptions = queryOptions({
  queryKey: ['admin', 'microsoft'] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<MicrosoftRegistrationResponse>('/admin/microsoft', { signal }))!,
});
export const saveMicrosoftRegistration = async (input: MicrosoftRegistrationInput) => unwrap(await api.put('/admin/microsoft', input));
export const removeMicrosoftRegistration = async (input: MicrosoftRegistrationRemoval) => unwrap(await api.delete('/admin/microsoft', input));
export const testMicrosoftRegistration = async () => unwrap(await api.post<MicrosoftTestResponse>('/admin/microsoft/test'))!;

const DAY_MS = 86_400_000;
/** Whole days until the secret's expiry date as the administrator typed it; negative once it has passed, null without a date. */
export function secretDaysLeft(registration: Pick<MicrosoftRegistration, 'secret_expires_on'>, today = new Date()) {
  const expires = Date.parse(registration.secret_expires_on ?? '');
  return Number.isNaN(expires) ? null : Math.round((expires - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / DAY_MS);
}

/** What about the registration needs an administrator, or null: Microsoft refuses the secret, or it expires within 30 days. */
export function registrationWarning(registration: MicrosoftRegistration | null | undefined, today = new Date()) {
  if (!registration) return null;
  if (registration.refused_since) return 'Microsoft refuses the client secret. Enter a new one; connected mailboxes wait and resume by themselves.';
  const days = secretDaysLeft(registration, today);
  if (days === null || days > 30) return null;
  return days < 0 ? 'The client secret has expired. Create a new one at Microsoft and enter it here.'
    : `The client secret expires ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}. Create a new one at Microsoft and enter it here.`;
}

/** Whether "Sign in with Microsoft" can be offered: an administrator has entered the registration. */
export const microsoftAvailableQueryOptions = queryOptions({
  queryKey: ['mail-microsoft-available'] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<MicrosoftAvailability>('/mail/oauth/microsoft', { signal }))?.available === true,
});
/** Starts a sign-in: the answer's `url` is opened in the browser, its `flow` asks for the result. */
export const startMicrosoftSignIn = async (request: MicrosoftSignInRequest) => unwrap(await api.post<MicrosoftSignInStarted>('/mail/oauth/microsoft', request))!;
export const fetchMicrosoftSignIn = async (flow: string, signal?: AbortSignal) => unwrap(await api.get<MicrosoftSignInStatus>(`/mail/oauth/microsoft/${encodeURIComponent(flow)}`, { signal }))!;
