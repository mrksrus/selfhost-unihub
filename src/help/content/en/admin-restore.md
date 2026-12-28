---
id: admin-restore
section: admin
title-admin: Restore a backup, or move to a new server
search: disaster recovery, recover, rebuild, reinstall, migrate, migration, new hardware, change host, server crashed, lost server, roll back, rollback, downgrade, undo an update, restore failed, everyone signed out, mail paused, chat empty
---

## user

After your administrator restores UniHub from a backup, sign in again and enter your chat passphrase. Connect each email account again; for a Microsoft or Google mailbox choose **Sign in again**. Chat messages written after the backup are gone.

## admin

A restore goes onto a new, empty installation with its own volumes; a running installation cannot be restored over. Moving to a new server is this restore.

Chat messages newer than the backup are lost, also on the devices that held them.

A backup file brings its own owner account, people and rules. Restore only a file you trust.

The steps on the page, with the `.uhib` file and its backup key, are in [Backups and restore](help:admin-backups).

**By command**

1. `docker compose up -d unihub-db`
2. `docker compose run --rm --no-deps unihub node /app/api/src/instance-restore.js --file /app/uploads/instance-backups/<file>.uhib --key-file <key file>`
3. `docker compose up -d`

`<key file>` is the file from **Save as file**, or one with only the key in it. The command runs only with `ENCRYPTION_KEY` in its environment. It refuses a database with tables or storage with files. `--verify-only` only checks a backup with the key.

### How it works

- Back as they were: people, roles and the owner, data, groups, shares, chats (still encrypted), policies, the security and Activity logs, server mail, network labels.
- Sessions and devices are deleted. Everyone signs in again, and every browser and app joins Chat again with the chat passphrase or an approval.
- Every mail account is paused, with deletion at the provider off. Its owner reconnects it; a Microsoft or Google mailbox only with **Sign in again**. A reconnected Sync-mode account downloads the mail the backup left out.
- Scheduled sends are cancelled and their drafts come back unscheduled. Queued moves and flag changes need attention. Queued deletions at the provider are dropped.
- Setup links, reset links and exports are deleted. Make a new setup link for anyone not yet set up.
- The new-device check is quiet for 7 days.
- The new installation has its own `ENCRYPTION_KEY` and `JWT_SECRET`. Backups from 0.42 onwards include the old `ENCRYPTION_KEY`, not the old `JWT_SECRET`. For backups from 0.28 to 0.41, set the old `ENCRYPTION_KEY` on the new installation before restoring.

### When it fails

- "Made by a newer UniHub; update first.": the new installation needs the same or a newer UniHub. MariaDB too: a backup from MariaDB 13 does not load into 11.8.
- "The restore of <file> did not finish: <reason>. This installation is empty again.": start again.
- 503 `RESTORE_IN_PROGRESS` on every request except `/health` and `/api/version`: a restore is running.
- The container stays stopped after the restore: it has no restart policy. Start it.
