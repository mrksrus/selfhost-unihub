# Security

UniHub is AI-written and maintained by **[mrksrus](https://github.com/mrksrus)**,
a non-developer without formal software-development qualifications. Prior coding
experience was a tic-tac-toe game and a webpage about 15 years ago. Development,
maintenance and security/function reviews are done with Anthropic's Claude models:
Claude Opus 5.5 for development and independent reviews, Claude Fable 5.2 for
frontend and design. Earlier releases were written with OpenAI/GPT models, which
are no longer used. AI review and automated tests are
not an independent professional security audit.

The project treats security findings as engineering work: review the affected paths, implement a focused correction, and verify the behavior with appropriate tests. Feedback and reproducible reports are welcome.

## Review and verification

The 0.10 refactor and 0.10.2 security update included AI review of authentication and user isolation, request parsing, mail/CalDAV host validation, notification subscriptions and delivery, offline storage ownership, and backup/import consistency.

Release CI runs API and frontend tests, lint, TypeScript checks and a production build. MariaDB integration tests exercise the database, and the built-container smoke test covers startup, authentication cookies and CSRF, user isolation, file upload/download/ranges and recording conversion. Regression coverage includes two-user backup restores, checked outbound connection targets, CalDAV origin boundaries, proxy/account login limits, atomic 2FA sessions and supervised service shutdown. Release notes identify checks performed and device behavior that still needs validation.

## What is encrypted, and how safe it is

Two questions decide how safe a piece of data is: who holds the key, and
whether the method would survive a large quantum computer. Such a computer
does not exist yet, but traffic and backups recorded today could be opened
with one later. Symmetric methods (AES-256, HMAC, a passphrase) are not
threatened by it. The classical public-key methods (RSA, and the elliptic
curves P-256, X25519 and Ed25519) are. Since 0.40.14 UniHub pairs them with
a post-quantum method wherever it can ("hybrid": both would have to be
broken), and this table says where it cannot.

| What | How it is protected | Against a quantum computer |
| --- | --- | --- |
| Stored mail and calendar passwords, provider tokens, two-factor secrets, S/MIME keys, instance backups, exports, sign-in sessions | Symmetric: AES-256 and HMAC with the installation's keys. An instance backup is encrypted with a backup key of its own, which the server keeps sealed with its own key when it made it; an export with a password the server forgets once it was shown. The server holds the keys, so this protects a stolen disk or backup, not against the server itself | Safe |
| Chat messages, each person's chat history on the server, the approval of a new device, calls through UniHub | End-to-end between the devices. Hybrid: X-Wing (ML-KEM-768 together with X25519), then AES | Protected by two methods; breaking one is not enough |
| The signatures on chat messages | ML-DSA-44 | Post-quantum, but not hybrid: the library has no suite with a hybrid signature. A break of ML-DSA would let one member of a chat write as another; it would not let anyone read |
| Direct calls (device to device) | Every sound frame is encrypted by UniHub with hybrid-agreed keys, inside the browser's own call encryption (DTLS-SRTP) | UniHub's layer is protected by two methods. The outer layer is the browser's own: a page can neither tell nor set how it agrees its keys, so UniHub's encryption is inside it and does not rely on it |
| Chat history of a person who has not entered their chat passphrase since the update to 0.40.14; instance backups made before they did | P-256, as before 0.40.14, until that person's device has sealed the history again, or the backup is removed | Not protected until then. The server has no key to do it for them. [What to do](../docs/UPGRADING.md#04014-post-quantum-chat-and-calls) |
| New messages in a chat with a device that has not opened UniHub since the update | The classical method (X25519, Ed25519), for at most 30 days after the update; then that device is left out until it opens UniHub | Not protected during those days |
| A notification on its way through a browser's push service (Web Push) | P-256, the format browsers require; no browser offers another yet | Not protected. It carries no chat text: a chat notification says who wrote, or "New message". For mail and calendar it carries what your notification detail allows |
| The Android app's own notification connection | P-256 sealing inside the HTTPS connection to your server | As strong as the connection to your server (next row). It carries no chat text either |
| Browser and app to your server | The TLS of the reverse proxy in front of UniHub, which is yours to configure | Protected when the proxy offers the hybrid key exchange `X25519MLKEM768`; [how to check](../docs/INSTALLATION.md#1-prepare-your-server-and-browser-address) |
| UniHub to mail, calendar and push providers | TLS with each provider's server | Hybrid where the provider offers it (UniHub asks for it by default); otherwise classical. The provider decides |
| S/MIME signed and encrypted mail | RSA or elliptic-curve certificates | Not protected: no authority issues post-quantum S/MIME certificates yet |
| The Android app's signature | RSA 4096 | Classical. It protects against a forged app, not anything stored, so a later quantum computer cannot use it on what is recorded today |
| The chat passphrase and the key backup it wraps | Symmetric (PBKDF2, AES) | As strong as the passphrase, with or without a quantum computer: choose a long one |
| Who is in which chat, who writes or calls whom and when, and how large messages and files are | Not encrypted: the server needs it to deliver | Visible to the server by design ([Chat](../docs/CHAT.md#what-the-server-sees)) |

What none of this protects against, with or without a quantum computer:

- **A server that someone has changed to attack its users.** Every UniHub
  client runs the page the server hands it, the Android app included. A
  changed server could serve a page that sends chat text elsewhere, add a
  device of its own to a person's devices, or tell the devices of a chat to
  use the classical method; the devices trust the server's lists and do not
  check them against each other. There are no safety numbers. End-to-end
  encryption here protects against someone who reads the server's database,
  backups, disks or logs, an administrator included, not against the server
  as an active attacker ([Chat](../docs/CHAT.md#what-the-encryption-protects)).
- **The code when a new device is approved.** A person compares nine digits
  on two devices. They are what ties the key being approved to the device
  in front of them; a server changed to attack would have to find a key of
  its own with the same nine digits within the ten minutes a request lives.
- **An unlocked device.** Someone who can use a person's unlocked, signed-in
  device that is in Chat can read that person's chats. Until that person's
  history key has been changed to the new kind, they could also set a new
  chat passphrase from that device once, without knowing the old one; the
  owner sets it again from the same device with their account password.
  Lock your devices, and remove a lost one under Settings › Security and
  devices.
- **A weak chat passphrase.** Someone with a copy of the database can try
  passphrases offline.

The post-quantum methods are young. The implementations UniHub uses
(RustCrypto's `ml-kem`, `ml-dsa` and `x-wing`, through OpenMLS) have had no
independent audit that UniHub knows of, and the suite and X-Wing are still
Internet drafts. That is the reason for the hybrid: the classical method
stays beside the new one. [Chat](../docs/CHAT.md#mls-and-the-library) has the
details.

## Reporting a vulnerability

Report it privately through **[GitHub private vulnerability reporting](https://github.com/mrksrus/selfhost-unihub/security/advisories/new)** (repository **Security** tab, **Report a vulnerability**) with the affected version, a description of the issue, reproduction steps and its impact. Use a private report for exploitable issues so a correction can be prepared before public disclosure.

Use sample data in reports. Keep passwords, session cookies, encryption keys, mail content and other personal data out of public issues.

## Operating UniHub

Use the latest stable release and follow the [upgrade guide](../docs/UPGRADING.md). Serve browser traffic over HTTPS, configure the actual allowed origin, and keep the deployment's database credentials and encryption keys private and persistent.

UniHub stores sensitive mail and account data. Maintain recoverable backups of both the database and uploads, together with the keys needed to restore them. Offline reading stores a user-approved copy on that device; clearing the saved copy is available in Settings.

Operational settings and current feature limits are documented in the [README](../README.md), [authentication guide](../docs/AUTH_ADMIN_SETTINGS.md), [PWA guide](../docs/PWA.md), and [backups guide](../docs/DATA_RECOVERY.md).
