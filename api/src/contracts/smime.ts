// Request and response shapes of the S/MIME routes (routes/smime.ts): a
// mail account's certificates, the administrator's import and the trusted
// issuers. No answer ever carries a private key or a .p12 file.

/** valid; expiring within 30 days; expired. */
export type SmimeExpiry = 'valid' | 'expiring' | 'expired';

export interface SmimeCertificate {
  id: string;
  mail_account_id: string;
  fingerprint256: string;
  /** The certificate's email addresses, in lower case. */
  addresses: string[];
  subject: string;
  issuer: string;
  not_before: string;
  not_after: string;
  expiry: SmimeExpiry;
  can_sign: boolean;
  can_encrypt: boolean;
  source: 'admin' | 'person';
  /** Today's trust list knows the issuer. */
  issuer_trusted: boolean;
  created_at: string;
}

/** GET /api/mail/accounts/:id/certificates. */
export interface SmimeCertificatesResponse { certificates: SmimeCertificate[] }

/** POST /api/mail/accounts/:id/certificates: the person's own .p12 for this account. */
export interface SmimeInstallInput { file_base64: string; password: string }

/** What a mail account answer says about signing (GET /api/mail/accounts). */
export interface SmimeAccountState { can_sign: boolean; can_encrypt: boolean; expires_at: string | null }

export interface SmimeIssuer { fingerprint256: string; subject: string; not_after: string; added_at: string }

/** An issuer of installed certificates that the trust list does not know; `certificate` when a .p12 carried it. */
export interface SmimeUnknownIssuer { subject: string; certificate: string | null }

/** GET /api/admin/smime. */
export interface SmimeAdminResponse {
  available: boolean;
  /** "OpenSSL 3.5.9"; null when the tool is not available. */
  version: string | null;
  certificates: (SmimeCertificate & { user_id: string; full_name: string | null; email_address: string })[];
  issuers: SmimeIssuer[];
  unknown_issuers: SmimeUnknownIssuer[];
}

/**
 * POST /api/admin/smime/import, at most 50 files; `password` is for every file without its own.
 * `install_anyway`: with one file, also install on these accounts whose address (not login) the file names.
 */
export interface SmimeImportInput {
  current_password: string;
  password: string;
  files: { name: string; data_base64: string; password?: string }[];
  sign_by_default: boolean;
  install_anyway?: string[];
}

export type SmimeFileOutcome = 'installed' | 'already_installed' | 'no_account' | 'wrong_password' | 'expired' | 'not_a_certificate_file' | 'no_key' | 'too_large' | 'owner_only' | 'address_not_confirmed';
/** address_not_confirmed: the account's address, not its login, names the file's; nothing installed until "Install anyway". */
export type SmimeAccountOutcome = 'installed' | 'already_installed' | 'owner_only' | 'address_not_confirmed';

export interface SmimeImportResult {
  name: string;
  /** installed when any account got it; otherwise why not. */
  outcome: SmimeFileOutcome;
  addresses: string[];
  accounts: { mail_account_id: string; user_id: string; full_name: string | null; email_address: string; outcome: SmimeAccountOutcome }[];
  issuer: string | null;
  issuer_trusted: boolean | null;
  not_after: string | null;
}

/** POST /api/admin/smime/import. */
export interface SmimeImportResponse { results: SmimeImportResult[] }

/** POST /api/admin/smime/issuers: a CA certificate as PEM, or DER in base64. */
export interface SmimeIssuerInput { current_password: string; certificate: string }

/**
 * A message's signature (emails.smime_signature): valid; unverified (it holds,
 * but the issuer, the dates or the address do not, see `reason`); invalid (the
 * content was changed); unchecked (the tool failed, or no exact copy is
 * stored); requested on a draft; sent on the own Sent copy.
 */
export type SmimeSignatureState = 'valid' | 'unverified' | 'invalid' | 'unchecked' | 'requested' | 'sent';

/** emails.smime_detail. The names come from a stranger's certificate: plain text only. */
export interface SmimeDetail {
  v: 1;
  reason?: 'issuer_unknown' | 'expired' | 'not_yet_valid' | 'address_mismatch';
  /** `email` is the certificate's address: the From address when it names it. */
  signer?: { email: string | null; name: string; issuer: string; fingerprint256: string; not_after: string };
  /** The trust list the signature was checked against. */
  trust?: string;
}

/** What a send or a draft asks for (POST /api/mail/send, the draft routes). */
export interface SmimeSendRequest { sign?: boolean }
