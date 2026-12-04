import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type {
  SmimeAccountRow, SmimeAdminResponse, SmimeCertificate, SmimeCertificatesResponse, SmimeDetail, SmimeImportInput, SmimeImportResponse, SmimeImportResult, SmimeInstallInput, SmimeIssuerInput, SmimeRecipientsResponse, SmimeRemoveResponse,
} from '../../api/src/contracts/smime';

export type { SmimeAccountRow, SmimeAccountState, SmimeAdminResponse, SmimeCertificate, SmimeDetail, SmimeImportResult, SmimeIssuer, SmimeRemoveResponse, SmimeSendRequest, SmimeUnknownIssuer } from '../../api/src/contracts/smime';

// S/MIME: the certificates mail accounts sign with (Server › S/MIME
// certificates, Settings › Mail › Signing), and the words for what the server
// answered. Which account can sign, what may be removed and each outcome are
// the server's; nothing here decides them.

export const SMIME_GUIDE_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/SMIME.md';

export const smimeAdminQueryOptions = queryOptions({
  queryKey: ['admin', 'smime'] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<SmimeAdminResponse>('/admin/smime', { signal }))!,
});
export const importSmimeFiles = async (input: SmimeImportInput) => unwrap(await api.post<SmimeImportResponse>('/admin/smime/import', input))!.results;
export const removeSmimeCertificates = async (ids: string[], current_password: string) => unwrap(await api.delete<SmimeRemoveResponse>('/admin/smime/certificates', { current_password, ids }))!;
export const saveSmimeMailServers = async (mail_servers: string[], current_password: string) => unwrap(await api.put('/admin/smime/mail-servers', { current_password, mail_servers }));
export const trustSmimeIssuer = async (input: SmimeIssuerInput) => unwrap(await api.post('/admin/smime/issuers', input));
export const removeSmimeIssuer = async (fingerprint: string, current_password: string) => unwrap(await api.delete(`/admin/smime/issuers/${encodeURIComponent(fingerprint)}`, { current_password }));

const accountPath = (accountId: string) => `/mail/accounts/${encodeURIComponent(accountId)}/certificates`;
export const accountCertificatesQueryOptions = (accountId: string) => queryOptions({
  queryKey: ['mail', 'smime-certificates', accountId] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<SmimeCertificatesResponse>(accountPath(accountId), { signal }))!.certificates,
});
/** Which of these addresses mail can be encrypted to; the key holds the From account, so an answer never shows for another one. */
export const smimeRecipientsQueryOptions = (accountId: string | null, addresses: string[]) => queryOptions({
  queryKey: ['mail', 'smime-recipients', accountId, addresses] as const,
  queryFn: async ({ signal }) => unwrap(await api.post<SmimeRecipientsResponse>('/mail/smime/recipients', { addresses }, { signal }))!.recipients,
  staleTime: 60_000,
});
export const installOwnCertificate = async (accountId: string, input: SmimeInstallInput) => unwrap(await api.post(accountPath(accountId), input));
export const removeOwnCertificate = async (accountId: string, certificateId: string) => unwrap(await api.delete(`${accountPath(accountId)}/${encodeURIComponent(certificateId)}`));

/** A chosen file as the routes take it: base64 without the data: prefix. */
export const fileBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
  reader.readAsDataURL(file);
});

/** Why an entry of the organisation's mail servers could never match an account's server; null when it can. */
export const mailServerProblem = (host: string) => host.endsWith('.') ? `${host} ends with a dot. Remove the dot.`
  : host.split(':').length === 2 ? `${host} carries a port. Enter the host name alone.`
  : /^[a-z0-9.:-]{1,253}$/.test(host) ? null : `${host} is not a host name.`;

export const certificateDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** "Valid until 3 March 2027", "Expires on …" within 30 days, "Expired on …", with the colour that goes with it. */
export function expiryWords(certificate: Pick<SmimeCertificate, 'expiry' | 'not_after'>) {
  const day = certificateDay(certificate.not_after);
  return certificate.expiry === 'expired' ? { text: `Expired on ${day}`, className: 'text-destructive' }
    : certificate.expiry === 'expiring' ? { text: `Expires on ${day}`, className: 'text-warning' }
    : { text: `Valid until ${day}`, className: undefined };
}

type Tone = 'success' | 'muted' | 'warning';
export interface OutcomeLine { text: string; tone: Tone }

// One entry per code of the import's answer (contracts/smime.ts); a code this
// version does not know is shown as it came, never as a success.
const ACCOUNT_OUTCOMES: Record<string, { label: string; detail?: string; tone: Tone }> = {
  installed: { label: 'Installed', tone: 'success' },
  renewed: { label: 'Renewed', detail: 'the older certificate is now marked Replaced', tone: 'success' },
  already_installed: { label: 'Already installed', tone: 'muted' },
  owner_only: { label: 'Not installed', detail: 'an administrator\'s account, which only the owner changes', tone: 'warning' },
  address_not_confirmed: { label: 'Address not confirmed', detail: 'it waits for you below', tone: 'warning' },
  address_not_named: { label: 'Not installed', detail: 'the certificate does not name this account', tone: 'warning' },
  not_found: { label: 'Not installed', detail: 'this mail account no longer exists', tone: 'warning' },
};
/** A mail account as the administrator reads it: "Alex Example, alex@example.com". */
export const accountWho = (account: Pick<SmimeAccountRow, 'full_name' | 'email_address'>) => account.full_name ? `${account.full_name}, ${account.email_address}` : account.email_address;
/** What happened for one account, in words: "Installed for Alex Example, …", or without `who` for a row that already names it. */
export function accountOutcome(outcome: string, who = ''): OutcomeLine {
  const known = ACCOUNT_OUTCOMES[outcome] ?? { label: 'Not installed', detail: outcome, tone: 'warning' as const };
  return { text: `${known.label}${who && ` for ${who}`}${known.detail ? `: ${known.detail}` : ''}`, tone: known.tone };
}
const FILE_OUTCOMES: Record<string, (result: SmimeImportResult) => string> = {
  no_account: result => result.addresses.length ? `No mail account uses ${result.addresses.join(' or ')}` : 'The certificate names no email address',
  wrong_password: () => 'Wrong password',
  expired: result => result.not_after ? `Expired on ${certificateDay(result.not_after)}` : 'Expired',
  not_a_certificate_file: () => 'Not a .p12 or .pfx file',
  no_key: () => 'The file holds no private key',
  too_large: () => 'The file is too large for a certificate (64 kB at most)',
};

/** What happened to one file of the import, one line per mail account it matched, in words. */
export function importOutcomeLines(result: SmimeImportResult): OutcomeLine[] {
  if (result.accounts.length) return result.accounts.map(account => accountOutcome(account.outcome, accountWho(account)));
  return [{ text: FILE_OUTCOMES[result.outcome]?.(result) ?? `Not installed (${result.outcome})`, tone: 'warning' }];
}

export type SignatureState = 'valid' | 'unverified' | 'invalid' | 'unchecked' | 'sent' | 'earlier_signed';
export interface SignatureWords {
  state: SignatureState;
  label: string;
  /** More to read when the badge is pressed; without it the label is the whole message. */
  sentence?: string;
}
type SignedEmail = { smime_signature?: string | null; smime_encryption?: string | null; smime_detail?: SmimeDetail | null; smime_earlier_signed?: boolean; from_address: string };

/** What the reader says about a message's signature; null for mail without one. */
export function signatureWords(email: SignedEmail): SignatureWords | null {
  const signer = email.smime_detail?.signer;
  switch (email.smime_signature) {
    case 'valid': return { state: 'valid', label: 'Signed',
      sentence: 'The message was not changed after it was signed, and the certificate belongs to the sender\'s address. The subject and the other header lines are not part of a signature.' };
    case 'unverified': {
      const reason = email.smime_detail?.reason;
      return { state: 'unverified', label: 'Signed, sender not confirmed', sentence:
        reason === 'issuer_unknown' ? `This server does not know the issuer${signer?.issuer ? `, ${signer.issuer}` : ''}. An administrator can trust it under Server settings, S/MIME certificates.`
        : reason === 'expired' || reason === 'not_yet_valid' ? 'The certificate was not valid when the message arrived.'
        : reason === 'address_mismatch' ? `The certificate belongs to ${signer?.email ?? 'no address'}, the message says it is from ${email.from_address}.`
        : 'The signature fits the message, but the sender could not be confirmed.' };
    }
    case 'invalid': return { state: 'invalid', label: 'Signature invalid', sentence: 'The message was changed after it was signed, or the signature is damaged.' };
    case 'unchecked': return { state: 'unchecked', label: 'Signature not checked', sentence: 'This server could not check the signature.' };
    case 'sent': return { state: 'sent', label: 'Sent signed' };
  }
  // Not known for mail that cannot be opened, and already said for mail opened without a signature.
  if (email.smime_encryption === 'locked' || email.smime_detail?.integrity === 'none') return null;
  if (email.smime_earlier_signed) return { state: 'earlier_signed', label: 'Not signed. Earlier mail from this address was signed.' };
  return null;
}

/**
 * What the reader says about a message's encryption; null for mail that was never encrypted.
 * `locked`: no installed key opens it. `unsigned`: opened, but nothing shows that its content is what was sent.
 */
export function encryptionWords(email: SignedEmail): { label: string; locked?: boolean; unsigned?: boolean } | null {
  switch (email.smime_encryption) {
    case 'locked': return { label: 'Encrypted for a certificate that is not installed on this account.', locked: true };
    case 'decrypted': return { label: 'Encrypted', unsigned: email.smime_detail?.integrity === 'none' && !email.smime_signature };
    case 'sent': return { label: 'Sent encrypted' };
    default: return null;
  }
}
