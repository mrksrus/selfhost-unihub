# Export my data

Settings › Export my data makes a copy of a person's own data in formats other
programs read: their mail, contacts, calendars and tasks, recordings and music.
It is one way: an export cannot be loaded back into UniHub. The installation
is protected by the administrator's [backup](DATA_RECOVERY.md).

## What an export holds

The person chooses the sections (Mail, Contacts, Calendar and ToDo,
Recordings and Music; only those of the modules they have on). One file,
`unihub-export-<date>.zip`, holds:

```text
Mail/<account address>/<folder>/<NNNNN> <date> <subject>.eml
Contacts/Contacts.vcf
Calendars/<calendar>.ics
Recordings/<title>.<ext>
Music/<title>.<ext>
README.txt
```

- **Mail:** each message as the original UniHub stored, in a folder per
  account and folder. A message without a stored original is written from
  what UniHub stored of it (text, HTML and attachments), and README.txt counts
  those.
- **Contacts:** the person's own contacts as one vCard 4.0 file, with photos.
- **Calendars:** each calendar the person owns as an iCalendar file: events
  as VEVENT, with their repeats (a repeating event of a calendar synced from
  a provider as the dates UniHub holds, each an event of its own); ToDo-only
  items as VTODO with their status;
  checklist points as VTODO related to their task, with their status and due
  day.
- **Recordings and music:** each stored file as it was uploaded or recorded.
- **README.txt:** what is in this export and what is not.

**Mail and calendar entries a provider also holds** are left out unless the
person ticks "Include mail and calendar entries my providers also hold": the
Sync-mode mail the provider holds, and the calendars synced from a provider.
Download-mode mail is always in, as UniHub may hold its only copy.

**Never in an export:** chats (end-to-end encrypted; the server cannot read
them), what others share with the person (a shared address book, a group's or
the organisation's calendar), settings, the bin, and the security and Activity
logs.

Names inside are safe on Windows, macOS and Linux: characters those systems
refuse and reserved names are replaced, and two names that one of them would
treat as the same get a number.

## The password

Every export is encrypted. When it is ready, UniHub shows its password once,
and Download waits until "I have saved the password" is ticked. The server
then forgets the password: an export whose password was lost cannot be opened
by anyone; delete it and make a new one. The password is 256 random bits.

## Opening an export

The file is a standard ZIP with two entries: `README.txt`, which says how to
open it, and `unihub-export.zip`, encrypted with AES-256 (WinZip AE-2), which
also hides the names inside. Open it with 7-Zip (Windows, Linux), Keka
(macOS), Ark (KDE), WinRAR or `7z x <file>`, enter the password, then open
`unihub-export.zip` inside as an ordinary ZIP. The built-in ZIP support of
Windows Explorer and the macOS Archive Utility cannot open AES-encrypted
entries; they show only `README.txt`.

Thunderbird's ImportExportTools NG add-on imports a folder of `.eml` files;
contacts and calendars import with File › Import in most programs.

Personal backups of releases before 0.42 made by 0.28 or later have the same
shape (`unihub-backup.zip` inside, with the recovery password), so the same
programs open them.

## On the server

- One export is made at a time for the whole installation; others wait in the
  queue. A running export shows its progress and can be stopped. One the server
  was making when it stopped is made again at its next start.
- A ready export stays on the server for 7 days, then the file and its row
  are removed. **Delete** removes it at once. Deleting a person removes their
  exports.
- Exports are kept in `/app/uploads/exports/<person>/` (folders 0700, files
  0600; `DATA_EXPORT_ROOT` moves them). They are never in a backup, and a
  restore removes the list.
- The download is a ticket bound to the person and the session that asked
  for it (kind `export-archive`), so the Android app saves the file without
  the session cookie, and a dropped download resumes. A proxy in front of
  UniHub must pass `/api/files/tickets/` unbuffered for a large export
  ([Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address)).
- Large exports are written as ZIP64 when a size, an offset or the number of
  entries passes the old ZIP limits; smaller ones are plain ZIP. The list of
  entries is held in memory while the file is written: about 300 bytes a
  file, 60 MB for 200,000 messages.

## Rules and the administrator

The rule `data.export` ("Settings › Export my data" on the rules pages),
allowed by default, can forbid new exports for the installation or for a
group; the strictest rule wins. A forbidden person sees the section greyed,
with the reason, and can still download and delete their existing exports.

Admin › People › a person lists their exports (count, size, dates; never a
password or a download), and an administrator can delete one with their
password (security log `admin.export_deleted`).

## API

| Route | Does |
| --- | --- |
| `GET /api/export` | what the person may export: the rule, the sections |
| `GET /api/export/jobs`, `GET /api/export/jobs/:id` | the person's exports |
| `POST /api/export/jobs` | a new export: `sections`, `provider_copies` (refused by the rule) |
| `POST /api/export/jobs/:id/password` | the password, once; then `410 EXPORT_PASSWORD_SHOWN` |
| `POST /api/export/jobs/:id/cancel` | stops a running export |
| `DELETE /api/export/jobs/:id` | removes an export that is not running |
| `GET /api/admin/users/:id/exports`, `DELETE /api/admin/users/:id/exports/:jobId` | the administrator's list and delete (password) |

Every query carries the person's id: another person's export is `404`. The
code is `services/data-export.ts` (what is inside), `export-zip.ts` (the ZIP
and its envelope) and `export-jobs.ts` (the queue).
