// Request and response shapes of the S/MIME routes (routes/smime.ts): a
// mail account's certificates, the administrator's import, the trusted
// issuers and the recipients' lookup. No answer ever carries a private key or a .p12 file.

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
  /** A later-issued certificate of the same account names one of its addresses and can do all it can: it signs only while that one is not valid, and still decrypts. */
  replaced: boolean;
}

/** A mail account as the administrator's answers name it. */
export interface SmimeAccountRow { mail_account_id: string; user_id: string; full_name: string | null; username: string | null; email_address: string; imap_host: string | null }

/** GET /api/mail/accounts/:id/certificates. */
export interface SmimeCertificatesResponse { certificates: SmimeCertificate[] }

/** POST /api/mail/accounts/:id/certificates: the person's own .p12 for this account. */
export interface SmimeInstallInput { file_base64: string; password: string }
/** renewed: it replaced a certificate of the account (that one stays, marked replaced). */
export interface SmimeInstallResponse extends SmimeCertificatesResponse { outcome: 'installed' | 'renewed' }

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
  certificates: (SmimeCertificate & SmimeAccountRow)[];
  /** The organisation's mail servers (IMAP host names): a login match installs automatically only on these. */
  mail_servers: string[];
  issuers: SmimeIssuer[];
  unknown_issuers: SmimeUnknownIssuer[];
}

/**
 * POST /api/admin/smime/import, at most 50 files; `password` is for every file without its own.
 * A file's `install_anyway`: also install on these accounts (ids) whose login or Email Address the file names.
 */
export interface SmimeImportInput {
  current_password: string;
  password: string;
  files: { name: string; data_base64: string; password?: string; install_anyway?: string[] }[];
  sign_by_default: boolean;
  /** Also install expired certificates, to open older encrypted mail; otherwise such a file is `expired`. */
  install_expired?: boolean;
}

export type SmimeFileOutcome = 'installed' | 'renewed' | 'already_installed' | 'no_account' | 'wrong_password' | 'expired' | 'not_a_certificate_file' | 'no_key' | 'too_large' | 'owner_only' | 'address_not_confirmed';
/**
 * Installs automatically only where the login names the file's address, the account has signed in to its mail server
 * since it was added or restored, and that server is one of `mail_servers`; every other account naming it is
 * address_not_confirmed until "Install anyway". address_not_named: chosen for "Install anyway", but the file does not name it;
 * not_found: chosen, but no such mail account (the row carries its id only).
 */
export type SmimeAccountOutcome = 'installed' | 'renewed' | 'already_installed' | 'owner_only' | 'address_not_confirmed' | 'address_not_named' | 'not_found';

export interface SmimeImportResult {
  name: string;
  /** installed when any account got it; otherwise why not. */
  outcome: SmimeFileOutcome;
  addresses: string[];
  accounts: (SmimeAccountRow & { outcome: SmimeAccountOutcome })[];
  issuer: string | null;
  issuer_trusted: boolean | null;
  not_after: string | null;
}

/** POST /api/admin/smime/import. */
export interface SmimeImportResponse { results: SmimeImportResult[] }

/** PUT /api/admin/smime/mail-servers: the whole list, host names. */
export interface SmimeMailServersInput { current_password: string; mail_servers: string[] }

/** DELETE /api/admin/smime/certificates: ids from the list. */
export interface SmimeRemoveInput { current_password: string; ids: string[] }
/** One outcome per id; per account that lost one, the certificate that signs for it now (null: none). */
export interface SmimeRemoveResponse {
  results: { id: string; outcome: 'removed' | 'not_found' | 'owner_only' }[];
  accounts: (SmimeAccountRow & { signing_certificate_id: string | null })[];
}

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
  /**
   * A decrypted message (smime_encryption `decrypted`): signed (a valid or unverified signature inside), authenticated
   * (AES-GCM, the ciphertext was not changed) or none (it could have been changed on the way).
   */
  integrity?: 'signed' | 'authenticated' | 'none';
}

/**
 * A message's encryption (emails.smime_encryption): locked (no installed key opens it yet), decrypted (stored readable,
 * the encrypted original kept in the raw archive); requested on a draft; sent on the own Sent copy.
 */
export type SmimeEncryptionState = 'locked' | 'decrypted' | 'requested' | 'sent';

/**
 * What a send or a draft asks for (POST /api/mail/send, the draft routes). `encrypt` also signs. Refusals before any
 * connection: 400 SMIME_BCC (Bcc with encryption), 400 SMIME_NO_RECIPIENT_CERTIFICATE with `details: { addresses }`
 * (lower case, the sender's own included when their account has no certificate that can encrypt).
 */
export interface SmimeSendRequest { sign?: boolean; encrypt?: boolean }

/** POST /api/mail/smime/recipients: at most 100 addresses. */
export interface SmimeRecipientsInput { addresses: string[] }
/** ok: a certificate to encrypt to; expired: only expired ones; none: no usable certificate. Nothing more is told. */
export type SmimeRecipientState = 'ok' | 'none' | 'expired';
/** One entry per distinct address asked for, in lower case. */
export interface SmimeRecipientsResponse { recipients: { address: string; state: SmimeRecipientState }[] }
