---
id: admin-server-settings
section: admin
title-admin: Server settings, storage and the environment
search: setup, options, disk usage, disk space, who uses space, storage limit, mailbox size, reboot, env file, variables, orphaned files, leftover files, short key, weak secret, post-quantum, PQ
---

## user

Only an administrator changes the settings that hold for everyone. Ask yours.

## admin

Admin › Server settings. Its sections, in order:

- **Sign-ups**: [Sign-ups and approval](help:admin-sign-ups)
- **Language**: [Languages and the default language](help:account-language)
- **Mail providers**: [Microsoft 365 sign-in for mailboxes](help:admin-microsoft-365), [Google sign-in for mailboxes](help:admin-google-sign-in)
- **Mail from UniHub**: [Server mail: the mail UniHub itself sends](help:admin-server-mail)
- **Mail security**: [S/MIME certificates and trusted issuers](help:mail-smime-certificates)
- **Calls**: [Calls: what the server and the reverse proxy need](help:admin-calls)
- **Chat encryption** (once someone has set Chat up), **Storage**, **Storage per person** and **Deployment secrets**: below

### How it works

- **Chat encryption** shows how many people have switched to encryption that also protects against quantum computers. There is no switch: each person enters their chat passphrase on one of their devices, and the section lists who has not. Once everyone has finished, make a new backup and remove the old ones.
- **Storage** shows the total, then one row each for mail attachments, the raw mail archive, recordings, generated exports and chat files. The scan walks the folders every time the page opens. There is no quota.
- **Storage per person** lists each person with size, share and number of files. "(inactive)" marks a deactivated person. "(no longer has an account)" marks files of a deleted person that could not be removed; the app log then has "Files of a deleted user remain on disk".
- **Deployment secrets**: UniHub checks only that `JWT_SECRET` and `ENCRYPTION_KEY` have at least 32 characters. Changing `ENCRYPTION_KEY` needs planning, because stored mail and calendar sign-ins depend on it.
- Nothing on the page needs a restart.
- The page cannot change what the environment sets (Compose `.env` or the YAML, or the TrueNAS form): `ALLOWED_ORIGINS`, `TRUSTED_PROXY_CIDRS`, `TRUSTED_MAIL_HOSTS`, `JWT_SECRET`, `ENCRYPTION_KEY`, `INSTANCE_BACKUP_*`, `LOG_LEVEL`, `NODE_EXTRA_CA_CERTS`.
- An environment value takes effect only when the container is recreated (`docker compose up -d`). A plain container restart does not apply an edited value.

### When it fails

- In red in a row of **Storage**: "The storage folder does not exist yet."
- "Storage overview is unavailable.": the scan failed.
- "<name>: too short": that secret has fewer than 32 characters. A new installation refuses such a key. Changing it can make stored passwords or old backups unreadable; read the upgrade notes for 0.40.11 first.
- The container stops at its start with "Configuration refused:" and a list: an environment value is invalid.
