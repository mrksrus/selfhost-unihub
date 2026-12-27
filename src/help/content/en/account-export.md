---
id: account-export
section: account
title-user: Download a copy of your data
title-admin: Export my data
search: takeout, backup my data, back up, save my data, GDPR, data portability, leave UniHub, move to another app, migrate, eml, vcf, ics, vCard, iCalendar, cannot open zip, export password, lost export password, download emails, download contacts, data dump, switch services
---

## user

1. Open **Settings** and choose **Export my data**.
2. Under **What to export**, choose what the copy should hold.
3. If the copy holds email or calendars, turn on **Include mail and calendar entries my providers also hold**. Without it, email and calendars that Gmail or another service also keeps can be missing.
4. Press **Create export**. It appears under **Exports on this server**.
5. When it is ready, press **Download** and then **Show the password**.
6. Press **Save as file**, or press **Copy** and paste the password somewhere safe. UniHub shows it only once.

![The Export password window shows an example password above Copy and Save as file.](img:account-export-password)

7. Press **Download export**.

You get one ZIP file. Open it with 7-Zip, Keka, Ark or WinRAR and the password.

Chats, what others share with you, your settings and the Bin are not in it. It cannot be loaded back into UniHub. Download it within 7 days.

### If it does not work

- You see only README.txt: use one of the four programs above instead of Windows Explorer or the macOS Archive Utility.
- **The password was already shown and cannot be shown again.**: press **Close**. If you no longer have the password, press **Delete** beside the export and create a new one.
- **Create export** is grey and says your administrator does not allow it: ask them.
- **Create export** is grey and no reason shows: choose something under **What to export**.

Related: [Delete your data or your account](help:account-delete) · [Get back something you deleted](help:account-bin)

## admin

Each person: Settings › Export my data › **Create export**. A rule under Admin › Policies can forbid it. On Admin › People › the person you see their exports (count, size, dates) and can delete one; you never see the password or the file.

### How it works

- An export is one file, `unihub-export-<date>.zip`: an AES-encrypted ZIP that holds an ordinary ZIP. Inside: `Mail/<account>/<folder>/… .eml`, `Contacts/Contacts.vcf` (vCard 4.0, with photos), `Calendars/<calendar>.ics` (events, repeats, tasks as VTODO, subtasks), `Recordings/` and `Music/` (the files as uploaded) and `README.txt`.
- With **Mail** chosen, mail of Download-mode accounts is in either way. **Include mail and calendar entries my providers also hold** adds the mail of Sync-mode accounts and the calendars of calendar servers.
- The password is 256 random bits. It is sealed until it is shown once, then forgotten.
- Files are kept in `/app/uploads/exports/<person>/`, or under `DATA_EXPORT_ROOT`, never in a backup, and removed 7 days after they are ready.
- One export per person at a time. The installation makes exports one after another; the others show "Waiting".
- The download is a ticket bound to the person and the session. A dropped download resumes.
- With any app lock on, the section asks for the unlock first.

### Limits

- Never in an export: chats, what others share with the person (a shared book, a group's or the organisation's calendar), settings, the Bin, the security log and the Activity log.
- It is not a backup and cannot be loaded back into UniHub.
- Windows Explorer and the macOS Archive Utility cannot open the AES-encrypted file; they show only README.txt.
- For large exports the reverse proxy has to pass `/api/files/tickets/` unbuffered.

### When it fails

- **Create export** greyed with "Your administrator does not allow exporting your data.": the rule. Exports made before can still be downloaded and deleted.
- "An export is already being made. Wait for it to finish, or stop it, before starting another.": **Stop** ends the running one.
- "The password was already shown and cannot be shown again.": the export cannot be opened without it. The person deletes it and creates a new one.
