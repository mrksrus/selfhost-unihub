import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type { GoogleRegistration, GoogleRegistrationInput, GoogleRegistrationRemoval, GoogleRegistrationResponse } from '../../api/src/contracts/google';
import { t } from '@/i18n';

export type { GoogleRegistration, GoogleRegistrationResponse } from '../../api/src/contracts/google';

// Google: the OAuth client an administrator enters (Server › Google). A
// person's sign-in is in sign-in-api.ts.

export const GOOGLE_SETUP_GUIDE_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/GOOGLE_SETUP.md';
/** Where a person ticks the calendars others share with them, so that they reach apps such as UniHub. */
export const GOOGLE_SYNC_SELECT_URL = 'https://calendar.google.com/calendar/syncselect';

export const googleRegistrationQueryOptions = queryOptions({
  queryKey: ['admin', 'google'] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<GoogleRegistrationResponse>('/admin/google', { signal }))!,
});
export const saveGoogleRegistration = async (input: GoogleRegistrationInput) => unwrap(await api.put('/admin/google', input));
export const removeGoogleRegistration = async (input: GoogleRegistrationRemoval) => unwrap(await api.delete('/admin/google', input));

/** What about the registration needs an administrator, or null: Google refuses the client ID or secret. */
export const googleRegistrationWarning = (registration: Pick<GoogleRegistration, 'refused_since'> | null | undefined) => (
  registration?.refused_since ? t('Google refuses the client ID or secret. Enter them again; connected mailboxes wait and resume by themselves.') : null
);
