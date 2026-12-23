import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type { MailAccount } from '@/lib/mail-api';
import type { SignInAvailability, SignInRequest, SignInStarted, SignInStatus } from '../../api/src/contracts/sign-in';
import { t } from '@/i18n';

export type { SignInRequest, SignInStatus } from '../../api/src/contracts/sign-in';

// A person's sign-in at a provider that connects a mailbox: the same requests
// for every provider, each under its own path, so an answer of one is never
// another's.

/** The providers a mailbox signs in at, by its `provider`, with the words the screens use for each. */
export const SIGN_IN_PROVIDERS = {
  microsoft: {
    // i18n-skip: a product name
    name: 'Microsoft', settings: '/admin/microsoft', settingsName: t('Server settings, Microsoft 365'), setUp: t('Enter the app registration'),
    imapHosts: ['outlook.office365.com'],
    consent: t(' They grant it in the Microsoft Entra admin center: App registrations, UniHub, API permissions, “Grant admin consent”.'),
    note: t('Experimental: this connection has not been tested against a real Microsoft organisation yet.'),
  },
  google: {
    // i18n-skip: a product name
    name: 'Google', settings: '/admin/google', settingsName: t('Server settings, Google'), setUp: t('Enter the OAuth client'),
    imapHosts: ['imap.gmail.com', 'imap.googlemail.com'],
    consent: t(' They mark it as trusted in the Google Admin console: Security, API controls.'),
    note: null,
  },
} as const;
export type SignInProvider = keyof typeof SIGN_IN_PROVIDERS;

/** The provider a mail account signs in at, or null for one with a password. */
export const signInProvider = (provider: string | null | undefined): SignInProvider | null => (provider === 'microsoft' || provider === 'google' ? provider : null);

/** The provider a password account could sign in at instead: its mail is read at that provider's server. */
export function convertibleTo(account: Pick<MailAccount, 'provider' | 'imap_host'>): SignInProvider | null {
  const host = account.imap_host?.trim().toLowerCase() ?? '';
  if (signInProvider(account.provider)) return null;
  return (Object.keys(SIGN_IN_PROVIDERS) as SignInProvider[]).find(provider => (SIGN_IN_PROVIDERS[provider].imapHosts as readonly string[]).includes(host)) ?? null;
}

/** Whether "Sign in with <provider>" can be offered: an administrator has entered the registration. */
export const signInAvailableQueryOptions = (provider: SignInProvider) => queryOptions({
  queryKey: [`mail-${provider}-available`] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<SignInAvailability>(`/mail/oauth/${provider}`, { signal }))?.available === true,
});
/** Starts a sign-in: the answer's `url` is opened in the browser, its `flow` asks for the result. */
export const startSignIn = async (provider: SignInProvider, request: SignInRequest) => unwrap(await api.post<SignInStarted>(`/mail/oauth/${provider}`, request))!;
export const fetchSignIn = async (provider: SignInProvider, flow: string, signal?: AbortSignal) => unwrap(await api.get<SignInStatus>(`/mail/oauth/${provider}/${encodeURIComponent(flow)}`, { signal }))!;
