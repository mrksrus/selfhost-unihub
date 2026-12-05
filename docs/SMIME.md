# S/MIME: signed and encrypted mail

**EXPERIMENTAL: S/MIME has not been tested against Outlook, Thunderbird or a real organisation's certificates yet.** It was built to the S/MIME standards on OpenSSL and is proven only in the automated tests. Parts of it may not work as described here. Try it first on one account with a certificate you can replace, and please report what you find. A mail account without a certificate is not affected.

A mail account with an S/MIME certificate signs the messages it sends, and
UniHub checks the signatures of the mail it receives. It can also encrypt a
message to its recipients and opens encrypted mail sent to it
([Encryption](#encryption)). The administrator
installs certificates for the organisation in bulk; each person can add one
for their own account. This page is the contract; what people see is in the
[changelog](../CHANGELOG.md) and the screens are rows M-17 to M-23 of
[UI acceptance](UI_ACCEPTANCE.md).

Source: `api/src/security/openssl.ts` (the tool), `api/src/services/smime-certificates.ts`
(certificates and the import), `smime-trust.ts` (trust), `smime-open.ts`
(received mail), `smime-send.ts` (signing and encrypting), `api/src/routes/smime.ts`,
`api/src/contracts/smime.ts`.

## What a signature covers

S/MIME signs the body: the text, the HTML and the attachments. It does not
sign the headers. The subject, the From, To and Cc lines, the date and the
reply headers can be changed on the way without breaking the signature, so
UniHub never shows them as signed. A valid signature says who signed the
content, not when it was sent: an old signed message sent again still shows
as signed.

Only a whole message is handled: its own top-level type is
`multipart/signed` (protocol `application/pkcs7-signature`, or the `x-` form)
or `application/pkcs7-mime` with `smime-type=signed-data`. A signed message
forwarded as a part of another message is an ordinary attachment and gets no
badge. `smime.p7s` is never listed among a received message's attachments.

## Received mail

The check runs when a message is imported, in Download and Sync mode alike,
between the parse and the stored row. It never fails, delays or repeats an
import: any failure stores the message as `unchecked`.

1. OpenSSL verifies the signature against the content and the signer against
   the trust list, at the time the server received the message (its
   INTERNALDATE, else when UniHub stored it), for the S/MIME signing purpose.
2. When that fails, a second run without the trust list tells a changed
   message (`invalid`) from a signature that holds but whose signer could not
   be confirmed.
3. For `valid` and `unverified`, the text, HTML and attachments stored and
   shown are the content OpenSSL returned as verified, never the outer parse.
   A message built to be read two ways cannot show unsigned text under a
   badge. For `invalid`, the message is stored as parsed; an opaque message's
   text is unpacked without checking so it can still be read.

| State (`emails.smime_signature`) | The reader shows | When |
| --- | --- | --- |
| `valid` | **Signed** | The signature holds, the issuer is trusted, the certificate was valid on arrival, and it names the message's one From address |
| `unverified` | **Signed, sender not confirmed**, with the reason | The signature holds, but: `address_mismatch` (no single From address, or the certificate names another address), `not_yet_valid` or `expired` on arrival, or `issuer_unknown`, checked in that order |
| `invalid` | **Signature invalid** | The content was changed after it was signed, or the signature is damaged |
| `unchecked` | **Signature not checked** | OpenSSL is missing, failed or timed out, or no exact copy of the message is stored |
| `sent` | "Sent signed" | Your own Sent copy of a message UniHub signed |
| `requested` | nothing (the composer's choice) | A draft that is to be signed |

Pressing the badge shows the reason in a sentence, who signed (the
certificate's name and address, never the display name of the From line),
the issuer and until when the certificate is valid. These names come from a
stranger's certificate and are shown as plain text only.
`emails.smime_detail` holds them: `{ v: 1, reason?, signer?: { email, name,
issuer, fingerprint256, not_after }, trust?, integrity? }` (`integrity`: see
[Encryption](#encryption)).

An unsigned received message from an address whose signed mail was seen
within the last 90 days says "Not signed. Earlier mail from this address was
signed." Nothing can prove that a signature was removed on the way; UniHub
never shows "unsigned" as a state of its own.

**Checked again on opening** (`GET /api/mail/emails/:id`), once per message
at a time, never during a restore of the person's mail; a failed check of a
message that was already checked changes nothing:

- Mail stored before S/MIME was checked (no state, a stored `pkcs7`
  attachment): checked from the raw archive. Its body and attachments are
  replaced by the verified ones and the old `smime.p7s` file is removed. Mail
  whose stored copy is not exact octets (mail from long ago) becomes
  `unchecked`.
- A `valid` or `unverified` signature checked against an earlier trust list:
  checked again, and only the state changes. Trusting an issuer therefore
  turns "sender not confirmed" into "Signed" the next time the message is
  opened.
- A `locked` message whose account has a key now: decrypted from the raw
  archive, and its body and attachments replaced (below).

**Correspondents' certificates.** On a `valid` signature, every certificate
of the message that names the From address and may encrypt is kept in
`smime_peer_certificates`, shared by the organisation. Nothing is collected
from an untrusted or mismatched signature. Everybody in the organisation can
encrypt to them, and they feed the "earlier mail was signed" line.

**Encrypted mail** (`application/pkcs7-mime` of any other type) is opened as
[Encryption](#encryption) describes.

## Sending signed mail

`POST /api/mail/send` and the draft routes take `smime: { sign: true }`. The
composer's **Security** button shows while the From account can sign. A new
message, reply or forward starts with the From account's "Sign new messages
by default" (`smime_sign`, a mail-account setting, default off); changing
From takes the new account's value; a draft keeps its own choice
(`smime_signature = 'requested'`), and sending it by hand or later signs it.

A message that is to be signed is never sent unsigned. Before any connection
to the mail server:

- the certificate that signs is the account's newest one that can sign and is
  valid now (latest issued, then latest expiry), so never a replaced one.
  None: `400 SMIME_NO_CERTIFICATE`, "This account has no valid certificate to
  sign with". A scheduled send without one ends `failed` with these words.
- the message is built once by nodemailer, its `Content-*` headers and body
  are signed with SHA-256 (`multipart/signed`), and the other headers are put
  back in front. The `Bcc` line is removed: Bcc recipients are in the SMTP
  envelope only.
- OpenSSL missing: `502 SMIME_UNAVAILABLE`; signing failed:
  `502 SMIME_SIGN_FAILED`. Both say the message was not sent.

The message then goes to the same transport, sign-in and TLS checks as any
other. The Sent copy is the readable message, marked `sent`, with the
Message-ID that was sent. A signature adds a few kilobytes; recipients
without S/MIME see a small `smime.p7s` attachment.

Server mail (setup links, password reset links) goes through the
organisation's mail server on its own path and is never signed, encrypted,
refused or held by S/MIME ([Server mail](SERVER_MAIL.md)).

## Trust

The trust list is the system's certificate bundle
(`/etc/ssl/certs/ca-certificates.crt`, the public authorities browsers use)
followed by the issuers an administrator added on the S/MIME page. Its
SHA-256, shortened, is stored with every check as `trust`. An organisation's
own CA, or a certificate authority that is not in the bundle, is added as a
certificate file (PEM, or DER), with the administrator's password: a CA
certificate only, at most 50, kept in `system_settings`
(`smime_trusted_issuers`). An intermediate can be added on its own. Trust is
never a person's click.

**Not checked: revocation.** UniHub fetches no revocation list and asks no
OCSP responder, because either would make the server call an address named in
a stranger's certificate. A revoked certificate still shows as signed until it
expires.

## Certificates and keys

A certificate belongs to one mail account (`smime_certificates`): the
certificate, the rest of its .p12 file as its chain (sent along in
signatures), its validity, whether it may sign and may encrypt (OpenSSL's
S/MIME purposes), who installed it (`admin` or `person`) and its private key.

- **The key** is stored only as `encrypt()` output (AES-256-GCM under
  `ENCRYPTION_KEY`, like mail passwords). No answer, log line, activity-log
  entry or error carries a key, a .p12 file or its password; the password is
  used once and not stored. Answers are built field by field and carry
  fingerprints.
- **To OpenSSL** a key travels only through a pipe; never on a command line,
  in the environment or in a file (below).
- **Removed** with its mail account or its person (foreign keys), and by
  "Clear mail accounts". Disconnecting an account keeps them. Removing a
  certificate deletes the key at once; the .p12 file is then the only copy.
  Encrypted mail not yet opened with that key can then no longer be read.
  Nothing goes to the bin.
- **Expiry**: answers carry `expiry` (`valid`, `expiring` within 30 days,
  `expired`). An expired certificate is not installed, except by the
  administrator's import with `install_expired`, to open older encrypted
  mail.
- **Renewal**: a certificate is *replaced* when a later-issued one on the same
  account that is valid now names one of its addresses and can do everything
  it can, so an expired or not-yet-valid one replaces nothing. Installing it
  answers `renewed`; the older one stays, marked **Replaced**, until someone
  removes it. It still opens mail encrypted to it, and never signs.

### A person's own certificate

Settings › Mail › Signing and encryption (S/MIME) lists each account's certificates. **Add
certificate** takes a .p12 or .pfx file and its password; the certificate
must name the account's Email Address and be valid now. A person removes
what they installed; an administrator's certificate is removed by an
administrator (`403 SMIME_ADMIN_INSTALLED`). One file is read at a time per
person (`409 SMIME_BUSY`).

### The administrator's import

Server settings › S/MIME certificates, for administrators with `users.manage`
(the mail servers and the issuers need `server.settings`). Every change asks
for the administrator's password and writes an activity-log entry
([Auth, admin and settings](AUTH_ADMIN_SETTINGS.md#activity-log)).

**Organisation mail servers** come first: the IMAP host names of the
organisation's own mail, one per line, at most 50, compared without regard to
case. A host with a port or a dot at the end is refused, because it would
never match an account. With no server listed, nothing installs by itself.
Listing a shared provider host such as `outlook.office365.com` or
`imap.gmail.com` trusts Microsoft's or Google's check of the login for
everyone whose mailbox is on that host.

**Install certificates**: up to 50 .p12 or .pfx files, one password for all
(a file with another password is tried again on its row), and the tick "Sign
new messages by default on these accounts" (on). A file installs **by
itself** on a mail account only when all three hold:

1. the certificate names the account's **login** (Username), without regard
   to case. The mail server checked that login with the password, and a
   changed login is tested again before it is saved; Microsoft and Google
   accounts carry it from their sign-in.
2. the account has signed in to its mail server since it was added or
   restored (`last_synced_at` is set when the server answers with its folder
   list; a personal restore leaves it empty).
3. its IMAP host is on the organisation's list.

Every other account whose login or free-text Email Address the certificate
names (an alias, a login such as `b.smith`, someone who typed another
person's address, an account that has not signed in, another server) waits
in **Address not confirmed**: one row per account across all files, with
the person, file, login, Email Address and mail server, and in words which
of them does not fit. **Select all**, untick the rows that are not right, and
**Install for selected** confirms the rest with one password
(`files[].install_anyway`). Each row then says its result. The server keeps
nothing between the import and the confirmation: the page sends the files
again from its memory, and they are gone when the page is left.

One copy is installed per account, so two people who share a login each get
one. The answer has one outcome per file and one per account:

| Outcome | Meaning |
| --- | --- |
| `installed`, `renewed` | Installed; `renewed`: it replaced an older certificate of the account |
| `already_installed` | This certificate is already on the account |
| `address_not_confirmed` | The account names the address but does not install by itself (above) |
| `owner_only` | An administrator's or the owner's account: only the owner installs or removes there |
| `address_not_named` | Chosen for confirmation, but the certificate does not name this account |
| `not_found` | Chosen for confirmation, but the account no longer exists |
| `no_account` (file) | No mail account names an address of the certificate, or the certificate names no address |
| `wrong_password`, `expired`, `not_a_certificate_file`, `no_key`, `too_large` (file) | The file could not be used; nothing is installed |

A file whose issuer the server does not know names it with **Trust this
issuer**: until then, mail signed with these certificates shows as "sender
not confirmed" inside the organisation too.

**Installed certificates** shows person, login, Email Address, mail server,
expiry and Replaced, filtered by **Expired** and **Replaced**. **Remove
selected** removes several with one password (`DELETE
/api/admin/smime/certificates`), answering per certificate `removed`,
`not_found` or `owner_only`, and naming each account that is now without a
signing certificate or signed for again by an older one.

### Other file formats

UniHub reads .p12 files (.pfx is the same format, as Windows exports it:
choose it as it is), old ones encrypted with RC2 or 3DES included. Convert
anything else on your own computer with OpenSSL, which asks for the new
file's password:

```bash
openssl pkcs12 -export -inkey key.pem -in cert.pem -certfile chain.pem -out name.p12
```

- **A separate key and certificate**: as above; `-certfile chain.pem` adds the
  issuer's certificates and can be left out.
- **A PEM bundle** (key and certificates in one file):
  `openssl pkcs12 -export -in bundle.pem -out name.p12`.
- **A Windows .pfx** is already a .p12: no conversion.

## The tool

The image runs Alpine's own `openssl` command (Apache-2.0), called as a
program. Arguments are constants and generated paths: no file name, address
or password is ever among them. A key is written to a pipe that a fixed shell
line hands to OpenSSL at `/dev/fd/5`; public certificates and the trust list
go to a private temporary folder removed after the call. The child gets only
`PATH`; OpenSSL's error text can quote names from a certificate and is never
returned, logged or stored.

| Limit | Value |
| --- | --- |
| Calls at once, for the whole server | 4; further calls wait |
| Time | 20 s to read a .p12, 60 s for a message; then the whole process group is killed |
| .p12 file | 64 kB |
| Message | the import's own limit; output at most the input plus 1 MB |

On first use a self-check runs `openssl version` and sends a generated key
through the pipe. Without the tool the server starts as usual, the S/MIME
page says "OpenSSL is not available on this server", installing a
certificate (the person's own and the administrator's import) answers
`503 SMIME_UNAVAILABLE` while listing, removal, mail servers and issuers
still work, arriving signed mail is `unchecked`, arriving encrypted mail stays
`locked` and a signed or encrypted send is refused. A memory-safety bug in
OpenSSL would run as the API's unprivileged user: Alpine's security updates
arrive with every image build.

## Backups

- **A person's backup** (data schema 10) carries a message's three columns, so
  a restored message keeps its badge and a restored draft its choice. It never
  carries certificates or keys, nor the collected certificates: after a
  restore on another server the .p12 files are installed again. A restored
  mail account counts as not signed in until it next syncs. Decrypted mail is
  restored readable and a locked message stays locked until a key opens it.
  The raw message in the archive is the encrypted original: another mail
  program needs the .p12 file to read it.
- **The instance backup** holds everything, keys as ciphertext, and needs the
  same `ENCRYPTION_KEY` to use them, as for every stored secret.

## Routes

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /api/mail/accounts/:id/certificates` | the account's owner | Its certificates, without keys |
| `POST /api/mail/accounts/:id/certificates` | the owner | `{ file_base64, password }`: installs their own .p12; answers `installed` or `renewed` |
| `DELETE /api/mail/accounts/:id/certificates/:certificateId` | the owner | Removes one they installed |
| `GET /api/admin/smime` | `users.manage` | Tool state and version, every certificate with person and account, the mail servers, the trusted issuers, unknown issuers of installed certificates |
| `POST /api/admin/smime/import` | `users.manage` | `{ current_password, password, files: [{ name, data_base64, password?, install_anyway? }], sign_by_default, install_expired? }`, at most 50 files, 6 MB |
| `DELETE /api/admin/smime/certificates` | `users.manage` | `{ current_password, ids }`, at most 500 |
| `PUT /api/admin/smime/mail-servers` | `server.settings` | `{ current_password, mail_servers }`: the whole list |
| `POST /api/admin/smime/issuers` | `server.settings` | `{ current_password, certificate }`: a CA certificate, PEM or DER in base64 |
| `DELETE /api/admin/smime/issuers/:fingerprint` | `server.settings` | `{ current_password }` |
| `POST /api/mail/smime/recipients` | a person with Mail | `{ addresses }`, at most 100: per address in lower case `ok`, `none` or `expired`, nothing more |

`GET /api/mail/accounts` carries `smime: { can_sign, can_encrypt, expires_at }`
per account; the message answer carries `smime_signature`, `smime_encryption`,
`smime_detail` and `smime_earlier_signed`; the list and the offline copy carry
the columns too. A person cannot install or remove their own certificate while
their mail is being restored.

| Code | Status | Meaning |
| --- | --- | --- |
| `SMIME_UNAVAILABLE` | 503 (502 on send) | OpenSSL is not available |
| `SMIME_FILE_REQUIRED`, `SMIME_IMPORT_INVALID`, `SMIME_REMOVE_INVALID`, `SMIME_MAIL_SERVERS_INVALID` | 400 | The request is incomplete or out of bounds |
| `SMIME_WRONG_PASSWORD`, `SMIME_NOT_A_CERTIFICATE_FILE`, `SMIME_NO_KEY`, `SMIME_TOO_LARGE`, `SMIME_EXPIRED`, `SMIME_ADDRESS_MISMATCH` | 400 | A person's own file cannot be installed |
| `SMIME_ALREADY_INSTALLED`, `SMIME_BUSY` | 409 | Installed already; a file is still being read |
| `SMIME_ADMIN_INSTALLED` | 403 | An administrator removes this one |
| `SMIME_CERTIFICATE_NOT_FOUND`, `SMIME_ISSUER_NOT_FOUND` | 404 | |
| `SMIME_NOT_AN_ISSUER`, `SMIME_TOO_MANY_ISSUERS` | 400 | Not a CA certificate; more than 50 issuers |
| `SMIME_NO_CERTIFICATE` | 400 | A send to be signed without a usable certificate |
| `SMIME_SIGN_FAILED`, `SMIME_ENCRYPT_FAILED` | 502 | Signing or encrypting failed; nothing was sent |
| `SMIME_BCC` | 400 | An encrypted send with Bcc recipients |
| `SMIME_NO_RECIPIENT_CERTIFICATE` | 400 | An encrypted send to someone without a usable certificate; `details.addresses` names them |
| `SMIME_INVALID`, `SMIME_RECIPIENTS_INVALID` | 400 | `smime` is not an object; the lookup's list is not up to 100 addresses |

## Limits

- A signed or encrypted message inside another message is not checked.
- Mail stored before exact raw archives existed cannot be checked
  (`unchecked`).
- Revocation is not checked (above).
- A certificate installed by the administrator is not attached later by
  itself to a mail account added afterwards: import the file again.

## Encryption

**Received.** An encrypted message (`application/pkcs7-mime` that is not
`signed-data`) is decrypted when it is imported, with each key of the
account in turn, newest first: replaced and expired certificates too, which
is why they are kept. It is then **stored readable** like any other message,
so search, previews, notifications, conversations, attachments and offline
copies work; the encrypted original stays in the raw archive. Anyone who can
read the database or a backup can read it, as they can read all other mail,
and the server holds the key anyway.

| `emails.smime_encryption` | The reader shows | When |
| --- | --- | --- |
| `decrypted` | **Encrypted** | A key of the account opened it |
| `locked` | "Encrypted for a certificate that is not installed on this account", with a link to the certificates in Settings | No key fits, or OpenSSL is missing |
| `sent` | "Sent encrypted" | Your own Sent copy of a message UniHub encrypted |
| `requested` | nothing (the composer's choice) | A draft that is to be encrypted |

The lock stands beside the signature's badge, and the list marks an
encrypted message with a small lock.

A locked message offers no attachment: its encrypted original stays in the
raw archive (and backups), not in the reader or the offline copy.

A locked message opens later: right after a certificate is installed on its
account (the account's locked messages, newest first, at most 500, one at a
time, in the server process; a `mail.changed` hint follows), and otherwise
when it is opened.

Inside, one level down: a signed message is checked against the outer From
address as above, and its signature state is the message's. An encrypted
message inside is not decrypted again. `smime_detail.integrity` says whether
the content can have been changed on the way:

- `signed`: a `valid` or `unverified` signature inside covers it.
- `authenticated`: it was encrypted with AES-GCM, which detects any change.
- `none`: AES-CBC without a signature inside. Anyone can change such a
  message on the way without breaking the decryption. The reader says so and
  offers no "Load remote images".

**The EFAIL rules.** Only a whole message is decrypted, never a part inside
another message, and decrypted text is never joined with other parts.
Decrypted HTML is shown in the same sandbox as all mail, with no request
leaving it unless the person loads remote images, and that is not offered
for `integrity: 'none'`. OpenSSL's output is used only when it ends with
success: a failed decryption writes output before it fails. Each key is
tried against its own certificate (`-recip`), never with `-debug_decrypt`.
Nothing a sender can see depends on a decryption: no bounce, receipt, reply
or fetch, and the mailbox owner sees one text for every failure.

**Sending.** `POST /api/mail/send` and the draft routes take
`smime: { encrypt: true }`, which also signs; a draft keeps it as
`smime_encryption = 'requested'`. The message is signed as above, then
encrypted with AES-256-CBC and RSA key transport, the set every S/MIME
program reads, to every To and Cc recipient **and the sender**, so the copy
the provider keeps in Sent (Gmail, Microsoft) can be read. Before any
connection:

- a Bcc recipient: `400 SMIME_BCC`. Every recipient of an encrypted message
  is listed inside it, so Bcc would not stay hidden. Send to them
  separately.
- someone without a usable certificate, the sender's own account included
  (it needs one that can encrypt):
  `400 SMIME_NO_RECIPIENT_CERTIFICATE`, `details: { addresses }`. A scheduled
  send ends `failed` with these words.
- encrypting failed: `502 SMIME_ENCRYPT_FAILED`; nothing was sent.

**Who can be encrypted to.** A certificate that names the address, may
encrypt, is valid now and chains to today's trust list: a colleague's from
their mail account in UniHub, or one collected from a valid signature
(above). The latest issued is used. Removing a trusted issuer therefore stops
its certificates being used. A colleague's certificate from the
organisation's own CA is used for encrypting only after an administrator adds
that CA under **Trusted issuers** (or with **Trust this issuer**); until then
the composer shows `none` for them. `POST /api/mail/smime/recipients` tells the
composer per address `ok`, `none` or `expired` and nothing more.

**In the composer.** The Security button offers **Encrypt this message**
while the From account has a certificate that can encrypt; switched on, the
message is signed too. It starts on in a reply to or a forward of an
encrypted message. Changing From to an account that cannot encrypt switches
it off and says why. While it is on, the button names the recipients
without a usable certificate once typing pauses, and the refusal of a send
names them again; **Send signed, not encrypted** then sends the message
signed, which is the person's decision and never the composer's. An entry
without an address (an empty one, a name typed alone) is not a recipient:
it is left out of the lookup and of what is sent.

**Size.** Encrypting wraps the signed message in base64 once more: 25 MB of
attachments become about 47 MB on the wire, so a provider's size limit is
reached sooner, and its refusal is reported as for any send.
