# Backup and Restore Guide

> [!CAUTION]
> **ALPHA: account backup, import and restore are experimental and need substantially more testing. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

Since 0.12.0 (Games removed), Tetris scores in older archives are skipped
with a warning.

Unknown sections, data tables/fields, file kinds and missing schema-3 file content
are errors. Conflicting folder ownership or a merge that would hide restored
mail rolls back instead of reporting success. Missing optional historical
account references become null with a warning; live references remain required.

Uploaded archives are removed after a successful restore, on deletion, or
seven days after the upload, never while a restore validates or runs from
one. Backups people make stay until they delete them; an administrator's
rule can keep each one for a minimum time first (see
[Administrator rules](#administrator-rules)).

See [Recovery contracts](DATA_RECOVERY.md) for developer requirements and
[Backup format](BACKUP_FORMAT.md) for historical compatibility.



New backups use data schema 10; imports read schemas 1 to 10 automatically.
See [Backup Format](BACKUP_FORMAT.md) for which release wrote which schema and
the compatibility contract.

## Purpose

UniHub backups are application-level, restorable archives. They preserve the
selected UniHub data and stored files so they can be merged into the same or a
different UniHub installation.

They are not a replacement for infrastructure backups. A complete recovery
strategy should include:

1. Downloaded UniHub backups stored away from the UniHub server.
2. A backup of the MariaDB volume.
3. A backup of the uploads volume.
4. Copies of the deployment configuration and required secrets.

A backup retained only inside `/app/uploads/backups` is convenient for account
restoration, but it is lost if that server or volume is lost. Account restore
merges selected data; it is not a complete server rollback.

## Supported Backup Types

The Backup and restore section can create:

- Full backup, with **Create full backup**
- A backup of the selected sections: choose any of Settings, Contacts,
  Calendar/ToDo, Mail, Recordings and Account settings, then press **Backup**

Every backup uses the same canonical restore structure. Section backups include
only the selected rows and files.

### Account Settings Backup

**Account settings** saves only the mail and calendar account connections:
server addresses, usernames, credentials, Sync or Download mode, and the sync and
trash windows. It contains no emails, folders, attachments, calendars, events,
tasks or local calendars. CalDAV, Microsoft 365 (Graph), Exchange (EWS) and
calendar subscription (ICS) accounts are included; local calendar accounts are
calendar content and are not.

Restoring it is like signing in to each account again:

- each account that is not already connected is added and signed in
  (active) when its credentials could be restored and its server passes the
  network policy; otherwise it is added inactive with a warning
- mail accounts keep their mode and windows. A Sync account's policy is
  confirmed, because nothing was imported that a provider sync could delete
- after the restore, mail sync starts and downloads mail per the account's
  settings, as for a newly added account, also when background sync is off.
  If Mail is turned off, the download waits and starts when Mail is turned on;
  calendar sync discovers the calendars again and downloads events
- an account that is already connected (same email address or ID) is left
  unchanged and reported as a warning. Other accounts are not paused

When Mail or Calendar/ToDo is selected as well, that section is backed up and
restored completely, as before. Use an encrypted backup to restore the
credentials on another server; see [Portable Account Credentials](#portable-account-credentials).

Every backup is encrypted; there is no unencrypted mode. Restore still reads
the archives earlier releases made:

| Made by | Extension | Credentials | Portability |
| --- | --- | --- | --- |
| 0.28 and later | `.zip`, AES-encrypted | Portable protected credential bundle | Any UniHub server, and 7-Zip and similar programs, with the recovery password |
| 0.27 | `.unihub-backup` | Portable protected credential bundle | Any UniHub server with the recovery password |
| Before 0.27, unencrypted | `.zip` | Existing server-encrypted values only | Data/files are portable; credentials may require the original `ENCRYPTION_KEY` |

## What Is Included

### Full Backup

A full backup includes all supported sections for the current user. It holds
UniHub's own data, never a provider's copy: what a provider holds downloads
again once its account is connected
([Backup versions](DATA_RECOVERY.md#backup-versions-and-restore-behavior)).

- profile display metadata and user settings
- contacts and all supported contact fields
- calendar accounts and calendars; local events and ToDos with their subtasks
  and attendees; and UniHub's own state on synced items (ToDo state,
  subtasks, replies). Events of CalDAV and subscription calendars are left out
- mail accounts, folders, account-specific provider-folder mappings, sender
  rules, and the mail UniHub holds itself, with scores, attachments, raw
  `.eml` archives and each message's S/MIME state: Download-mode mail while
  **Include downloaded mail** is on (the default; a policy or an account that
  deletes mail at the provider keeps it on), and Sync-mode messages the
  provider no longer has. Sync-mode mail the provider still has is left out
- recordings, tags, tag links, and recording files
- the items of these sections still in the person's bin, with the time they
  have left

It does not restore:

- password hashes
- roles or admin privileges
- active/inactive user state
- sessions, JWTs, or CSRF tokens
- device push subscriptions, delivery state or the server's VAPID identity
- browser theme choices or the device's offline snapshot
- 2FA secrets or recovery codes
- S/MIME certificates and private keys; install them again from their `.p12`
  file ([S/MIME](SMIME.md))
- mail server-deletion queue rows
- chats, calls and chat devices, which are in no personal backup
  ([Chat](CHAT.md#backups))
- unrelated users
- infrastructure configuration or Docker volumes

### Files

Since 0.28.0 the archive inside the encrypted ZIP (see
[Opening a backup outside UniHub](#opening-a-backup-outside-unihub)) contains:

```text
Mail/<account>/<folder>/00001 2030-01-02 Subject.eml
Contacts/Contacts.vcf
Calendars/<calendar>.ics
Recordings/<title>.wav
UniHub restore data/manifest.json
UniHub restore data/backup.json
UniHub restore data/checksums.json
UniHub restore data/files/...
```

`backup.json` and the stored files are the authoritative restore data: the
`.eml` messages and the recordings are the stored files themselves, kept once.
The vCard and iCalendar files are copies for other programs; restore does not
read them. `checksums.json` contains SHA-256 checksums for validation. Archives
of earlier releases keep `manifest.json`, `data/backup.json` and
`checksums.json` at the root and the files under `files/`; they still restore.

`manifest.json` already serves as the version file: it records the data schema,
ZIP format, producing application version, selected sections and counts. There
is no version selector in the import UI. The manifest and data payload must
agree on a supported version.

New backup creation fails if a mail attachment, a raw message or a recording
in the selected sections is missing, unreadable or changes while being
archived. A contact photo whose stored picture is missing or damaged, and a
recording in the bin whose file is missing, are left out with a warning. Selected recordings must
also pass the same supported-audio signature check used by restore; an
unsupported original is left unchanged and the export reports the problem.
A contacts-only backup is
not blocked by a missing recording. Older archives that already describe missing
files remain readable with warnings; those missing bytes cannot be recovered
from the archive. Replacement must not remove a good existing file reference
because the older backup lacks its file. Checksum-invalid or structurally invalid
files fail restore validation.

When an older backup lacks attachment bytes, restore keeps a matched existing
attachment or creates only its metadata with a warning. When it lacks recording
audio, restore keeps a matched existing recording; otherwise it skips that
recording and its tag links with a warning. Other available sections can still
be restored. Check the result warnings before treating such a restore as
complete recovery.

## Encryption Model

Every backup is encrypted. Since 0.28.0 a backup is a standard ZIP file
encrypted with AES-256 (WinZip AES, AE-2) that 7-Zip, Keka, Ark, WinRAR and
`7z` open with the recovery password:

- a plain `README.txt` that says how to open the file
- one encrypted entry, `unihub-backup.zip`, the archive itself, so names and
  sizes inside stay hidden
- a generated 256-bit base64url recovery password per backup
- PBKDF2-HMAC-SHA1 key derivation (1000 iterations, as the format fixes it; the
  password's 256 random bits make that enough) and HMAC-SHA1 authentication
  of the encrypted entry's ciphertext; the `README.txt` and the ZIP comment
  (which names the backup's UUID) are not authenticated

The file is self-contained and portable: another UniHub installation, or any
of those programs, opens it with only the file and the recovery password.
[Backup format](BACKUP_FORMAT.md#the-encrypted-zip-0280-on) describes the
details.

Backups made by 0.27 are `.unihub-backup` files: a UniHub container with
AES-256-GCM chunks and an `scrypt`-wrapped data key. They still restore, with
their recovery password or automatically on their source server; other
programs cannot open them.

### Server Automatic Unlock

The source server also stores a separately wrapped copy of the recovery
password (of the data key, for a 0.27 container). This allows a retained
server backup to be validated or restored without entering the recovery
password. The server could decrypt the backup anyway: it made it.

The server-side key is protected by:

```text
BACKUP_MASTER_KEY
```

If `BACKUP_MASTER_KEY` is unset, UniHub falls back to `ENCRYPTION_KEY`.
`JWT_SECRET` is never used for backup encryption.

Deleting a generated backup removes its server-wrapped key only when no other
backup or retained restore archive for that user references the same backup UUID.
Once that key is removed, the downloaded file requires its recovery password.

### Recovery Password

The generated password is shown once, before the first encrypted download:

1. Select Download.
2. Read the unrecoverable-password warning.
3. Reveal the password.
4. Copy it or download the password text file.
5. Confirm that it was saved.
6. Start the backup download.

The copy the server keeps for showing the password is deleted when it is
revealed, so it cannot be shown again. The separately wrapped copy for
[automatic unlock](#server-automatic-unlock) stays.

If the password is lost:

- a retained backup can still be restored automatically on its source server
  while its backup record and server-wrapped key exist
- a downloaded backup cannot be restored elsewhere
- deleting the last backup or retained restore archive referencing that backup
  removes the remaining automatic-unlock key

Store the backup and password separately where practical.

## Opening a backup outside UniHub

A backup is meant to be readable without UniHub, for example to move mail into
Thunderbird or to keep contacts and calendars in another program.

1. Open the downloaded `.zip` with 7-Zip (Windows, Linux), Keka (macOS), Ark
   (KDE), WinRAR, or run `7z x unihub-backup-….zip`. The ZIP support built into
   Windows Explorer and the macOS Archive Utility cannot open AES-encrypted
   ZIP files; they show only `README.txt`.
2. Enter the recovery password. Inside is `unihub-backup.zip`, an ordinary ZIP
   archive: open or extract it as usual.
3. `Mail/` holds one `.eml` file per message the backup holds with its raw
   message, by account and folder; the files are the messages exactly as
   UniHub stored them. `Contacts/Contacts.vcf`
   holds the contacts (vCard 4.0), `Calendars/` one iCalendar file per local
   calendar with its events, tasks and subtasks, and `Recordings/` the original
   audio files. `UniHub restore data/` is what UniHub reads to restore.

Thunderbird:

- Mail: install the ImportExportTools NG add-on, then on a folder choose
  **ImportExportTools NG → Import all messages from a directory** and pick a
  folder under `Mail/`; or drag `.eml` files onto a Thunderbird folder.
- Contacts, calendars and tasks: **File → Import**, choose to import from a
  file, then **Address Books** with `Contacts.vcf` or **Calendars** with a
  `.ics` file.

To restore into UniHub, upload the downloaded file unchanged, not
`unihub-backup.zip` or the extracted files.

Short text for the backup screen (for the download and the backup list):

> This backup is a password-protected ZIP file. Open it with 7-Zip, Keka or
> WinRAR and the recovery password. Inside are your mail as .eml files,
> contacts as a .vcf file, calendars as .ics files and your recordings, ready
> for programs such as Thunderbird. To restore into UniHub, upload the file
> unchanged.

### Portable Account Credentials

For encrypted backups, UniHub decrypts stored mail and calendar credentials only
in process while building the protected payload. It places them in a credential
bundle encrypted with a key derived from the recovery password (the backup data
key of a 0.27 container).

During restore on another server:

1. The backup is unlocked with its recovery password.
2. The credential bundle is decrypted in memory.
3. Credentials are encrypted again with the destination server's
   `ENCRYPTION_KEY`.
4. Plaintext credentials are not written to a persistent intermediate file or
   returned to the browser.

Legacy or unencrypted ZIP backups contain only source-server ciphertext. If the
destination server cannot decrypt it, affected newly restored accounts are
created inactive and require credentials to be entered again.

## Creating and Managing Backups

Backup creation runs as a background job. The browser may navigate away after
the job starts.

Database rows are collected through one read-only, consistent MariaDB snapshot,
so related records reflect the same database state. Stored files are checked
against their collected byte lengths and SHA-256 hashes during ZIP creation. A
changed file causes the export to fail and its partial output to be removed;
retry after the changing operation finishes.

Job states include:

- `queued`
- `running`
- `cancelling`
- `cancelled`
- `ready`
- `failed`

The Backup and restore section shows the phase, progress, file size, encryption state,
start time, finish time, and errors.

Backup-job API responses expose `recovery_password_available`,
`recovery_password_revealed`, and `server_unlock_available` separately so clients
do not infer one-time password state from a missing ciphertext value.

Stop requests are cooperative. UniHub checks cancellation while collecting
files, hashing, writing the ZIP, and encrypting chunks. Partial output is
removed.

Generated backups remain on the server until manually deleted. A ready backup
can be:

- downloaded
- validated and restored directly from server storage
- deleted

The app resumes interrupted queued/running backup jobs after restart.

## Upload and Validation

Import accepts:

- the encrypted `.zip` of 0.28 and later
- the `.unihub-backup` container of 0.27
- the unencrypted restorable `.zip` of earlier releases

The upload happens once. UniHub retains the archive, creates a restore job, and
validates it in the background.

For encrypted uploads:

- the same user on the source server may be auto-unlocked while the matching
  retained key record exists
- all other uploads require the recovery password
- the entered password is checked against the file's password verifier;
  the encrypted archive is then authenticated when it is opened for
  validation, so a changed archive fails there (the `README.txt` and the ZIP
  comment are not: [Encryption Model](#encryption-model))
- after unlock, UniHub retains the password (or a 0.27 container's data key)
  only wrapped with the server key, for that restore job

Validation checks:

- authentication of the encrypted archive inside an encrypted backup
  ([Encryption Model](#encryption-model))
- ZIP structure and safe paths (no absolute, drive-letter or `..` names)
- supported UniHub app/format versions
- matching version metadata in the manifest and data payload
- required manifest and data files
- JSON shape
- file sizes
- SHA-256 checksums
- selected-section row counts
- likely conflicts
- protected credential-bundle integrity

An invalid upload is removed when the failure establishes that the archive
itself is malformed or corrupted.

Original checksums are verified before translating an older payload into the
current in-memory shape. Unknown future versions fail with an upgrade message
before importing rows or writing restored files. Readers and translation rules
are described in [Backup Format](BACKUP_FORMAT.md).

## Restore Options

Options are fixed when the archive is uploaded or a retained backup is selected
for validation. Changing them requires a new validation job.

### Conflicts

| Mode | Behavior |
| --- | --- |
| Keep existing | Default. Leave matched rows unchanged and add missing rows/files |
| Replace matching | Update matched rows from the backup without deleting unrelated data |
| Keep both | Create new IDs and remap children where the schema allows copies |

### Local Calendars

| Mode | Behavior |
| --- | --- |
| Merge same name | Default. Merge same-name local calendars, including `Local` |
| Create restored copies | Create renamed restored calendars where possible |

### Account Credentials

| Mode | Behavior |
| --- | --- |
| Keep current | Default. Matched existing accounts keep their current credentials |
| Use backup | Replace matched account credentials with available backup credentials |

New accounts use portable backup credentials when available.

## Matching and Merge Rules

All matches are restricted to the restoring user's data. An imported ID is a
reference inside the backup, never permission to update a row belonging to
someone else. New objects receive fresh IDs; child references are remapped to
their restored parents. Updates include the owner in their database condition.
Missing, foreign or inconsistent parent references reject the restore and roll
back its changes. This applies to all three conflict modes.

Restored mail and CalDAV settings are checked against the destination server's
network policy. An account with blocked or unresolved hosts is restored inactive
with a warning. Configure an administrator-approved private host in
`TRUSTED_MAIL_HOSTS`, or correct the account settings, before enabling it.

### Settings and Profile

- settings match by `setting_key`
- profile restore is limited to display metadata
- role, password, active state, and 2FA data are never restored
- duplicate setting keys are not created

### Contacts

Contacts match by:

1. ID
2. UID, or a UID merged into a contact
3. an email address in common
4. the same first and last name, with a phone in common when the archived
   contact has a phone

All supported names, emails, phones, company, job title, notes, the stored
photo, and favorite state are included.

### Calendar and ToDo

- local accounts match by provider `local`
- CalDAV accounts match by provider plus account identity
- calendar subscriptions match by their feed URL; subscriptions without a
  readable URL are restored as new accounts
- calendars match by their stable UID, then ID, then external ID or
  same-name local calendar rules
- events match by their stable UID in any of the person's local calendars (a
  task moved to another list after the backup is still the same task), then
  ID, then local event identity
- subtasks, attendees, and external references are remapped to restored events
- ToDo fields and completion timestamps are preserved

### Mail

- accounts match by email address, then ID
- folders match by slug
- provider-folder mappings remap both their folder and mail-account IDs;
  an existing mapping is never silently reassigned to a different local folder
- rules match by account, match type/value, and target folder
- emails match by ID, then IMAP folder/UID/UIDVALIDITY identity, then Message-ID
- separate source email rows remain separate even when their Message-ID repeats
- attachments match by ID, content ID, or email/filename/size
- separate source attachments are not merged merely because a name or size repeats
- attachment and raw-email paths are rewritten to restored files
- saved HTML attachment URLs follow the new attachment IDs; raw `.eml` bytes
  remain unchanged

Schema-1 exports did not include `mail_folder_remote_boxes`. The older reader
preserves local folders, each email's account identity and source-folder name,
and leaves existing provider mappings unchanged. It cannot reconstruct mappings
that were never exported and does not guess them from folder names. Schema 2
adds those mappings without changing how the application's folders behave.

A restore of mail content, a full backup's Mail section or one mail
account's backup alike, pauses **every** mail account of the person, not only
the restored ones, and they stay paused until each is reconnected on its own
in Mail settings. For each account it:

- sets it inactive and pauses its sync jobs
- turns deletion at the provider off:

  ```text
  delete_emails_on_server = false
  server_delete_enabled_at = null
  server_delete_grace_until = null
  ```

  (a restored account also starts with `server_delete_last_run_at = null`)
- clears the Sync confirmation, so restored local copies are not removed
  before the person confirms again ([Download and Sync](MAIL_MODES.md#confirmation-before-anything-is-removed))
- marks its accepted provider changes that are not done as needing
  attention; none is replayed

A restore of [account settings](#account-settings-backup) only adds accounts
and pauses none.

`mail_server_messages` is never restored. If server deletion is enabled later,
the queue is regenerated only from messages with reliable IMAP identity and a
present raw archive.

### Recordings

- recordings match by their stable UID, then ID, then title, date and size,
  then original filename and size when the restored file is available
- separate source recordings remain separate when filename and size repeat
- tags match by normalized name
- tag links are remapped
- recording files must exist and pass checksum validation
- recording signatures must identify supported audio; restored content types
  are derived from those bytes, not trusted from backup metadata

## Background Restore and Safety

Restore starts with a short API request and continues independently of the
browser or reverse-proxy connection.

Restore jobs are processed one at a time globally. A user can have only one
queued/running restore.

Job phases include:

- decrypting
- hashing
- validating
- waiting for active mail work
- files
- settings
- contacts
- calendar
- mail
- recordings
- commit

Database rows are restored inside one transaction. Job completion is written in
the same transaction as restored rows. If the database connection is lost while
confirming commit, UniHub retains restored files and checks the durable job
status before deciding whether the restore committed. It does not assume that
a lost response means the database rolled back. If confirmation is unavailable,
it retains the files and job state for recovery after reconnection/restart.

Restored files are written under deterministic job-specific directories.
Failures or cancellation before commit roll back database changes and remove
files created by that job.

Cancellation is unavailable once the final commit phase begins. The database
update also checks the current phase and status, so a delayed cancellation
cannot turn a completed restore back into an interrupted job.

On startup UniHub:

- returns interrupted validation jobs to the validation queue
- returns interrupted restore jobs to the restore queue
- cleans incomplete temporary and restored-file directories
- resumes processing automatically

## Read-Only Behavior During Restore

Only affected sections become read-only for that user:

- mail
- calendar/ToDo
- contacts
- recordings
- settings

Reads and unaffected sections remain available. Affected writes return:

```text
409 Restore in progress
```

The JSON body carries `code: "RESTORE_IN_PROGRESS"`, so clients can tell this
temporary answer from a lasting conflict. Waiting recording uploads stay queued
and try again after the restore.

Account deletion is blocked during any active restore, whether the user or an
administrator requests it.

During mail restore:

- automatic mail sync is paused
- manual mail writes/sync are rejected
- mail server-deletion processing is paused
- restore waits for already-running mail sync/deletion work to finish

Afterwards every mail account of the person stays paused until it is
reconnected ([Mail](#mail)).

## Retention and Cleanup

| Archive type | Retention |
| --- | --- |
| Generated backup | Until manually deleted; while `backup.server_retention_days` is set, its owner cannot delete it before that many days after it was made (a failed or cancelled one can go at once). Nothing removes it automatically |
| Uploaded backup, not being validated or restored | Seven days after the upload; after that it can no longer be unlocked or started, and the hourly cleanup removes it |
| Successful uploaded restore | Archive deleted after completion |
| Restore-job history | Retained until manually deleted |

Deleting a restore job removes its retained uploaded archive. Its unlock key is
removed when no other backup or retained restore archive for that user still
references the same backup UUID. Running jobs must be stopped before deletion.

### Administrator rules

The [data-safety policies](AUTH_ADMIN_SETTINGS.md#data-safety-policies) an
administrator sets apply to backups on the server, which refuses with `403
POLICY_FORBIDS` and the rule's reason before anything changes:

| Policy | Effect |
| --- | --- |
| `backup.create` | `forbidden`: no new backup (`POST /api/backup/jobs`) |
| `backup.restore` | `forbidden`: no upload, no restore from a retained backup and no start of a restore (`POST /api/backup/import`, `/jobs/:id/restore`, `/restore-jobs/:id/start`) |
| `backup.delete` | `forbidden`: no deleting a backup or a restore job (`DELETE /api/backup/jobs/:id`, `/restore-jobs/:id`) |
| `backup.download_mail` | `always`: "Include downloaded mail" is checked and greyed with the reason; a backup holds Download-mode mail whatever the request says |
| `backup.server_retention_days` | 30, 90 or 365: deleting a backup younger than that, or one still being made, is refused with the date from which it can go (`services/backup-policy.ts`); it is read again in the transaction that deletes the row |

An administrator can still delete a person's backup, also before its minimum
age, on Admin > Users with their password; the security log records it
([the administrator's path](AUTH_ADMIN_SETTINGS.md#the-administrators-path-for-a-person)).

## API Reference

All endpoints require authentication. State-changing endpoints require CSRF.

### Backup Jobs

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/backup/jobs` | List generated backup jobs |
| `POST` | `/api/backup/jobs` | Start a full/section backup, always encrypted |
| `GET` | `/api/backup/capabilities` | Sections for import (`sections`) and backup creation (`export_sections`) |
| `GET` | `/api/backup/jobs/:id` | Get backup status |
| `GET` | `/api/backup/jobs/:id/download` | Stream a ready backup with range support |
| `POST` | `/api/backup/jobs/:id/recovery-password/reveal` | Reveal the generated password once |
| `POST` | `/api/backup/jobs/:id/restore` | Create a validation job from a retained backup |
| `POST` | `/api/backup/jobs/:id/cancel` | Request cooperative cancellation |
| `DELETE` | `/api/backup/jobs/:id` | Delete backup file and row; remove its unlock key when no references remain |

### Restore Jobs

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/backup/import` | Upload a backup once and create a validation job |
| `GET` | `/api/backup/restore-jobs` | List restore jobs |
| `GET` | `/api/backup/restore-jobs/:id` | Get durable status, progress, and results |
| `POST` | `/api/backup/restore-jobs/:id/unlock` | Submit a recovery password |
| `POST` | `/api/backup/restore-jobs/:id/start` | Start restore or retry retained validation/restore |
| `POST` | `/api/backup/restore-jobs/:id/cancel` | Request cancellation |
| `DELETE` | `/api/backup/restore-jobs/:id` | Delete a non-running job and retained upload |

Uploads use `application/zip`, `application/octet-stream`, or
`application/vnd.unihub.backup`. Downloads are `application/zip` (a 0.27
container keeps `application/vnd.unihub.backup` and its extension).

`POST /api/backup/jobs` takes `{"sections": "full" | [...],
"include_download_mail": true}`; leaving out `include_download_mail` includes
the mail, and an older client's `encrypt` is ignored.
Section IDs are `settings`, `contacts`, `calendar`, `mail`, `recordings` and
`accounts` (Account settings). `accounts` applies to Mail and Calendar/ToDo only
when they are not also selected. The job's `requested_sections` keeps
`accounts`, for example `["settings", "accounts"]`. Validation and restore
results list account-only sections in `account_only_sections`.

## Storage and Database

Filesystem:

```text
/app/uploads/backups/<userId>/              generated backups (<jobId>.zip)
/app/uploads/backups/restores/<userId>/     retained uploads
/app/uploads/backups/restores/work/<jobId>/ temporary decrypted ZIPs
```

Important tables:

| Table | Purpose |
| --- | --- |
| `data_export_jobs` | Generated backup state and file metadata |
| `backup_restore_jobs` | Upload, validation, restore, progress, result, and retention state |
| `backup_archive_keys` | The server-wrapped recovery password (a 0.27 container's data key) and temporary one-time password ciphertext |

Uploaded/generated archive files are created with owner-only filesystem
permissions where the host filesystem honors POSIX modes.

## Operational Guidance

- Use HTTPS. Recovery passwords and backup uploads pass through the authenticated
  web connection.
- Set a dedicated `UNIHUB_BACKUP_MASTER_KEY` for new deployments.
- Do not change `UNIHUB_BACKUP_MASTER_KEY` while relying on server-retained
  automatic restore. Downloaded encrypted backups remain recoverable with their
  passwords.
- Keep recovery passwords outside UniHub.
- Periodically test validation and restore on a separate installation.
- Download important backups off-server.
- Back up MariaDB and `/app/uploads` independently.

The upload request cap is **3900 MiB** (about 3.81 GiB), including encryption
overhead. Export does not mark a larger archive ready. The current inner archive
is stored ZIP32, without compression or ZIP64 support. It also limits individual
entries and total ZIP size/offsets to 4 GiB minus one byte, and allows at most
65,534 entries including metadata.

Metadata limits are the same for export and import:

| ZIP entry | Maximum size |
| --- | --- |
| `manifest.json` | 16 MiB |
| `checksums.json` | 64 MiB |
| `backup.json` | 512 MiB |

Use section backups if a full backup exceeds a limit. A single section can also
exceed these limits; automatic splitting within a section is not implemented.
For such datasets, retain consistent MariaDB/uploads backups instead of relying
on an account archive that cannot be created or uploaded.

## Compatibility Test Coverage

The regression suite exercises production export and restore jobs against MariaDB
with synthetic data and isolated uploads directories. It covers all sections,
file-byte preservation, repeated conflict modes, encrypted recovery under a
different server key, legacy server-bound credentials, integrity failures and
restore transaction failure paths.

Frozen plain and encrypted fixtures were produced by the actual exporter from
tag `v0.9.23.0`, rather than by changing a version number on a current export.
Their [provenance and expected contents](../api/tests/fixtures/backups/v1-0.9.23.0/README.md)
are checked in alongside the fixtures. This is representative automated
coverage, not verification of every historical version or a particular live
installation. CI results establish whether the suite passed for a given commit.

## Troubleshooting

### Recovery password is rejected

The password is wrong or the encrypted container was damaged. UniHub deliberately
uses the same error for both cases.

### Recovery password cannot be shown again

This is intentional. The server deletes the copy it keeps for showing the
password when it is first revealed. Use the saved password or restore the retained backup directly on the
source server while its unlock key still exists.

### Restore appears to stop after closing the browser

Reload Backup and restore and inspect the durable restore job. Browser and proxy
connections are not required after a job starts.

### Restore is waiting for mail

An IMAP sync or provider-side deletion command was already running. UniHub waits
for it to finish before restoring mail rows.

### Account restores inactive

The backup did not contain portable credentials, or legacy ciphertext could not
be decrypted with the destination `ENCRYPTION_KEY`. Enter the account
credentials again.

### Existing data was not overwritten

The default conflict mode is Keep existing. Validate again using Replace
matching if backup values should update matched rows.

### A server backup is not disaster recovery

Generated backups and their automatic-unlock keys live in UniHub's database and
uploads volume. Download important backups and store them independently.
