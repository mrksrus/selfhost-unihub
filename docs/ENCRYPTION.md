# UniHub encryption and privacy

[Back to UniHub](../README.md) · [Limitations](LIMITATIONS.md) · [Security policy](../.github/SECURITY.md)

What UniHub protects today, and how:

| What | How | Who can still read it |
| --- | --- | --- |
| Between your devices and your server | HTTPS from your reverse proxy (UniHub speaks plain HTTP inside the deployment); sign-in cookies are `HttpOnly`, `Secure` and `SameSite=Strict` in production | Your proxy and server |
| Mail to and from other servers | IMAP and SMTP with strict TLS certificate checks, unless you confirm a specific certificate. S/MIME signs your mail, checks received signatures and encrypts to recipients whose certificate UniHub knows; encrypted mail it receives is stored readable on the server (experimental, [S/MIME](SMIME.md#encryption)). No OpenPGP | Your mail provider and every server on the way |
| Mail, contacts, calendars, tasks and recordings on the server | Stored as ordinary data in MariaDB and the uploads volume. Use disk or volume encryption on the host | Whoever runs the server or holds its disks |
| Saved mail and calendar passwords, subscription addresses, authenticator keys, the push key | AES-256-GCM with your `ENCRYPTION_KEY` | Whoever holds the database and that key |
| UniHub passwords | bcrypt | Plaintext is not stored; someone with the hashes can try password guesses |
| Notifications | Encrypted for each device as Web Push does (RFC 8291), in the browser and the Android app; how much they show is set on the server and by the app lock | The device; the push service sees that a notification was sent, when and how large, but not its content |
| Whole-server backup (ALPHA) | AES-256-GCM with a backup key of its own: one the server makes, kept sealed with `ENCRYPTION_KEY` and shown once to an administrator to save, or one set in the deployment. The backup carries `ENCRYPTION_KEY` inside, so the backup key alone restores the stored passwords too; downloading one needs an administrator's password and is logged ([Backups](DATA_RECOVERY.md#the-key)) | Whoever holds the backup key, and the server itself while it holds the generated key |
| Export my data | AES-256 ZIP (WinZip AE-2) with a random 256-bit password, shown once and then forgotten by the server ([Export my data](DATA_EXPORT.md#the-password)) | You with the password |
| Chat messages, files and voice messages | End-to-end encrypted on the devices with MLS (OpenMLS), with a post-quantum method beside the classical one ([how safe](../.github/SECURITY.md#what-is-encrypted-and-how-safe-it-is)); each file with a key of its own that travels inside the message. The server stores ciphertext and sees who is in which chat, the names of group chats, who was mentioned, the size of each file, and when ([what the server sees](CHAT.md#what-the-server-sees)). The history is kept under a key protected by each person's chat passphrase | The devices of the people in the chat. Not the server's database, backups or administrators, as long as the chat passphrase is not easy to guess; no recovery key exists. It does not protect against a server someone changed to attack its users, because every client loads its code from the server ([Chat](CHAT.md#what-the-encryption-protects)) |
| Calls | Every sound frame is encrypted by the devices themselves, with keys they agree over X-Wing (post-quantum and classical together): between two devices inside the browser's own call encryption (DTLS-SRTP), and between networks and in a group call through UniHub, which only passes the frames on ([how safe](../.github/SECURITY.md#what-is-encrypted-and-how-safe-it-is)). The server sees who calls whom (in a group chat who joined and left), when and for how long, and the devices' network addresses until the call ends ([Calls](CHAT.md#calls)) | The devices in the call. As for Chat, not protected against a server someone changed to attack its users |
| On a phone or computer | The offline copy and Chat's messages sit in the browser's or app's storage; the app lock is a gate, not encryption | The device; rely on its own encryption |

**Honest self-rating.** UniHub keeps your data on hardware you control and
keeps Google and Apple out of notifications on Android, which most hosted
services cannot offer. Chat is end-to-end encrypted, with OpenMLS, whose
protocol code was audited independently; the audit did not cover the parts
around it or UniHub's own code ([Chat](CHAT.md#mls-and-the-library)).
Everything else on the server (mail, contacts, calendars, recordings) is
readable by whoever runs it, backup and restore are still
experimental, it is pre-1.0, and it is AI-written without an independent
security audit (see the [security policy](../.github/SECURITY.md)). Treat it as a strong privacy step for
a self-hoster, not yet as audited infrastructure for confidential company data.
