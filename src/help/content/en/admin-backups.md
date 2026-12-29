---
id: admin-backups
section: admin
title-admin: Backups and restore
search: backup, restore, disaster recovery, snapshot, nightly, offsite, backup key, encryption key, lost key, move to a new server, migrate, uhib, schedule, retention
---

## user

Ask your administrator about backups of UniHub. For a copy of your own data, see [Export your data](help:account-export).

## admin

Admin › Backups. The default is one backup a day at 03:30 UTC, the newest 14 kept. Check under **Status** that it is on and what **Last run** says, or press **Back up now**. After a failed run, **Last success** names the last good one.

![Under Status, Last run shows when the backup succeeded, with Back up now at the top right.](img:admin-backups-status)

**Save the key first**

1. Press **Show the key…** and enter your password.
2. Choose **Copy** or **Save as file**, and keep the key apart from the server.
3. Tick **I have saved the key.**

A key that comes from the server's environment is not shown here; keep a copy of that one. Every backup needs the key it was made with. Without it nobody can restore the file.

**Restore**

1. Prepare a new, empty installation, with the same or a newer version of both UniHub and MariaDB.
2. Copy the `.uhib` file into its backup folder.
3. Sign in as its first administrator and choose **Restore from a backup**.
4. Pick the file and enter the **Backup key** and your password. UniHub checks the whole file, restores it and restarts.

### How it works

- A run writes the database and the stored files, encrypted, to `/app/uploads/instance-backups`, or to `INSTANCE_BACKUP_DIR`.
- In a backup: people, groups, rules, settings, calendars and tasks, contacts, recordings, chats (still encrypted), S/MIME certificates, the logs, Download-mode mail and the server's `ENCRYPTION_KEY`. A backup made with 0.42 or later therefore restores without the old `ENCRYPTION_KEY`; one made with 0.28 to 0.41 needs the old `ENCRYPTION_KEY` set on the new installation before the restore.
- Not in a backup: Sync-mode mail that the provider still holds, unless **Include synced mail** is on; `JWT_SECRET`; the backup key itself; people's exports; old personal backups; the app log.
- After the first run of the installation, UniHub makes a key of 32 random bytes and stores it encrypted with `ENCRYPTION_KEY`. With `INSTANCE_BACKUP_KEY` or `INSTANCE_BACKUP_KEY_FILE` set, **Show the key…** and **Replace the key…** are not offered.
- After **Replace the key…**, earlier files are marked "Needs the earlier key".
- A daily run that fails or is interrupted is tried again an hour later, up to three times before the next day's run. Such a run after midnight still counts for the day before.
- **Download…** asks for your password and is recorded in the security log. An interrupted download can be resumed for an hour.
- **Change schedule…** switches the daily run on or off and sets its time (UTC) and how many are kept (1 to 1000). `INSTANCE_BACKUP_TIME` and `INSTANCE_BACKUP_KEEP` replace the defaults only until values are saved on the page.

### Limits

- Backup and restore are experimental. Keep an independent copy.
- **Export my data** is not a backup: one person's mail, contacts, calendars and recordings in a password-protected ZIP, without chats, what others share with them and settings. UniHub deletes it after 7 days and cannot load it back.

### When it fails

- "Backups are off: /app/uploads is not a mounted volume, so a backup would be lost with the container.": mount a volume at `/app/uploads`.
- The folder cannot be written: give it to uid 10001.
- "Backups start when the first run of this installation is over; the key is made then.": finish the first run.
