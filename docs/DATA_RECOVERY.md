# Data recovery contracts

**ALPHA: account backup, import and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

## Adding or changing saved data

`api/src/services/backup-catalog.ts` declares recovery sections, explicit archive
columns, key ownership and field treatment. `data-inventory.ts` declares remaining
security-only, temporary, rebuilt or deliberately excluded fields with reasons.
Every database column must be accounted for. Do not rely on `SELECT *` or add a
new field without deciding its import, ownership and file behavior.

`api/tests/data-inventory.test.cts` compares these declarations with production
DDL. Startup checks the actual MariaDB inventory after the upgrades have run.
An undeclared column fails instead of being silently omitted. Catalog coverage
proves accounting, not correct behavior: extend representative restore assertions
when changing relationships, files or field meaning.

Sections drive export, import, restore locks and the Backup and restore choices
through `GET /api/backup/capabilities`. New routes and background writers must also
participate in their section's write protection. Feature visibility is separate
from data ownership: hiding a feature must never remove its data from recovery.
This is an internal catalog, not a dynamically installable plugin system.

The catalog also declares parent references, file kinds and background
writers. Startup and tests reject a table missing from its section, unhandled
file fields or remapped IDs without parent declarations. Actual MariaDB
foreign keys are compared with the restore parent mapping. HTTP write
protection is declared on each route's spec (`restoreSection`,
[Request handling](ARCHITECTURE.md#request-handling)), including
section-specific destructive settings actions.
Background-writer declarations are an audit inventory; developers must still
verify that each worker observes restore locks and respects in-flight operations.

## Database upgrades

`database-migrations.ts` serializes upgrades with a database advisory lock and
records completed IDs/names in `schema_migrations`. `database.ts` lists the
steps. Every installation since 0.16.0 started with an empty MariaDB database,
so steps 1 to 11 never upgrade existing data: `database-baseline.ts` creates
their result in one step and records the same eleven IDs/names, the history of
every database created earlier. Never change the baseline. Completed steps are
skipped. Unknown/out-of-order history and required failures
stop startup. MariaDB DDL can commit independently; each new step must tolerate
partial completion and verify its result before recording success.

Append a new ID; never change a completed step's meaning. Declare future fields'
`introducedIn` migration IDs so baseline verification does not require a later
step's columns. Keep bootstrap/runtime work distinct from historical repairs.
The authenticated MariaDB readiness wait remains 300 seconds maximum and ends as
soon as a connection succeeds.

## Instance backup

The instance backup (0.28.0) copies the whole installation: the database and
every stored file, encrypted, to a destination the administrator mounts. It is
the disaster-recovery copy; the account backups below move one person's data.
`api/src/services/instance-backup.ts` runs it, `instance-backup-format.ts`
defines the file, `instance-restore.ts` restores it.

**Configuration.** The destination and the key come from the environment
only (`api/src/config.ts`). The admin page (Admin → Instance backup) shows
the destination and the key's fingerprint, never the key, and can start a run; it cannot change them, and no
backup file is ever offered for download, so a stolen admin session can
neither redirect the backups nor read them. The schedule, whether the daily
run is on (it is off until an administrator turns it on, as the instance
backup is experimental; "Back up now" works either way), its time and how many
backups are kept, is an installation setting the
administrator changes on that page with their password
(`PUT /api/admin/instance-backup/settings`, security log entry
`admin.instance_backup_settings_changed`); until then the variables below
apply. It takes effect without a restart.

| Variable | Meaning |
| --- | --- |
| `INSTANCE_BACKUP_DIR` | An absolute directory inside the container on a volume or mount of its own (another disk, a NAS share). Unset: the backup is off. Inside `/app/uploads` or a stored-file root: startup refuses it. It must exist and be writable by uid 10001 (or the `user:` the container runs as); UniHub never creates it, so a missing mount fails the run instead of filling the container. Nothing else writes there: it is UniHub's alone. |
| `INSTANCE_BACKUP_KEY` or `INSTANCE_BACKUP_KEY_FILE` | At least 32 random bytes as hex or base64 (`openssl rand -base64 48`). Unset: the backup is off. Shorter, or the value of `JWT_SECRET`, `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS` or `BACKUP_MASTER_KEY`: startup refuses it. Never derived from another key. |
| `INSTANCE_BACKUP_TIME` | The daily run, `HH:MM` in UTC, until the administrator sets one on the page; default `03:30`. |
| `INSTANCE_BACKUP_KEEP` | How many succeeded backups stay, 1 to 1000, until the administrator sets a number on the page; default 14. |

Without a destination and a key the server runs normally and the admin page
says what is missing. The defaults are `INSTANCE_BACKUP_DEFAULT_TIME_UTC` and
`INSTANCE_BACKUP_DEFAULT_KEEP` in `config.ts`.

**A run.** The worker owner runs one at a time: daily while the daily run is on, once the set time has
passed without a scheduled run (so a server that was down at that time catches
up when it starts), and on "Back up now" (`POST /api/admin/instance-backup/run`,
permission `server.settings`, security log entry `admin.instance_backup_started`).
Each run is a row of `instance_backups`.

1. It checks the destination and its free space (about the last backup's size,
   or the database's before the first, plus 64 MiB), and again the start's
   checks of the secret files (see what is in the file).
2. It closes the file removal gate (`file-removal-gate.ts`), then streams
   `mariadb-dump --single-transaction --routines --triggers --hex-blob` (one
   consistent snapshot) and then the stored files into
   `unihub-instance-<UTC time>-<version>-<run id>.uhib.partial`, encrypted as
   it is written. Nothing is staged in `/tmp` or elsewhere.
3. It opens the gate again, writes the manifest and seals the file.
4. It reads the whole file back with the key and checks every hash, and
   checks that no configured secret file changed during the run. Only then
   is it published as `.uhib`, with a link that never replaces a file already
   there (a run that finds one fails and leaves it alone). On a destination
   without hard links (the link fails with `EOPNOTSUPP`, `EPERM` or `ENOSYS`,
   as on some NAS shares, FUSE mounts and FAT) it checks that the name is
   free and then renames the file to it. The name holds the run id, so no
   other run uses it; the check and the rename are two steps, so this relies
   on the destination being UniHub's alone (anything else that writes there
   could create the name in between, and could change the backups anyway).
5. In one transaction it records the run as succeeded with the next
   completion number (`completion_seq`) and marks the oldest succeeded
   backups beyond `INSTANCE_BACKUP_KEEP` removed (`removed_at`), then removes
   their files. Newest means the higher completion number, never a time, so
   a clock set back does not make retention remove the latest backup. The run
   counts as running until those files are gone.

A failed run (no space, a missing mount, a dump error, a stop) removes its
partial file and records the reason; it never counts, and nothing is removed
for it. A run that a stopped process left running is recorded as failed, and
its partial file removed, when the next worker owner starts. A run is stopped
after 12 hours. A failed scheduled run is not tried again until the next
day's time; "Back up now" runs one at once.

**Consistency.** The dump is one snapshot; the files are copied after it. A
file whose row is deleted after the dump is still needed by the backup, so
file removals pass through the gate: while it is closed, removals by user
deletion, removing a mail account with its mail, Sync-mode pruning and folder
deletion, contact photos, mail attachments and the raw file a re-import
replaces are queued and run, in order, when the copy ends, and the contact
sweeps skip their turn. A removal never waits at the gate (its caller may hold
a lock a queued removal needs): until the queue has drained, a new one joins
it. The queue lives in the server's memory. If the server stops while a
backup runs, the removals queued so far never run, and their files stay on
the disk as orphans, never a row without its file: the files of a deleted
person or a removed mail account, mail files Sync-mode pruning or a folder
deletion gave up, deleted attachments, the raw file a re-import replaced and
released contact photos. The contact-photo sweep removes those photos later;
the others stay in their storage roots, with no row referring to them, and
are copied by later backups. Files added during the copy may be in the backup without a row;
they are harmless. A file that changes while it is read (stored files are
written once, so this is rare) is marked in the index and left out by a
restore. For a very large installation a volume snapshot stays the faster
copy.

**What is in the file.** Every table, including users, policies, the
security and Activity logs, the push identity and the runs of `instance_backups`, and the
stored files: mail attachments and originals, recordings, contact photos and
the account backups kept on the server, chat files (the root `chat`, as
ciphertext; a backup made before 0.34.0 has no such root and restores with
it empty), under any name a person gave them
(an attachment called `report.tmp` is data). Not in it: the app's own work in
progress, by the exact names its writers use (a raw message being written,
a recording being converted or uploaded in chunks, a contact photo being
written, an unfinished export, backup uploads being received and uploaded
restore archives), and **no key**. A configured secret file (`NAME_FILE`)
inside `/app/uploads` or a stored-file root stops the start, also through a
symbolic link or an aliased path. Compose `.env` files are left out. Beyond
that the server remembers, by size and SHA-256 and never the bytes, every
version of each secret file it has read: at its start, and at the start
and end of each run, also of a run that fails (a file larger than 64 KiB is
no secret and is not read past that), until it stops. A stored file with the same bytes (a hard
link, a copy, a second mount of a secret, also of a version rotated away
since) is left out, and the log names the setting. A run that cannot read a
configured secret file at its start (it was removed) does not run and says
which. A run during which a secret file changed (another file or other bytes
at the end than at the start) does not count and says which; the next run
knows the new version and leaves it out.

This is a second line of defence for the versions UniHub has seen, not a
guarantee. A version that comes and goes within one run is never seen: a
secret rotated to a new version and back again while a backup runs, with a
hard link of the new version among the stored files, can end up in that
backup. Whoever can arrange that can read the secret anyway. The setup that
keeps secrets out:

- keep every `*_FILE` secret outside `/app/uploads` and outside the backup
  destination; startup refuses the first;
- Docker and Compose secrets and secrets given as environment variables are
  fine as they are;
- on Kubernetes, give UniHub's own secrets a projected volume of their own.
  A projection shared with something that changes on its own (a rotating
  service-account token, a certificate) replaces every file in it when that
  changes, so a long backup sees its secret files change and fails again and
  again.
`ENCRYPTION_KEY`,
`ENCRYPTION_KEY_PREVIOUS`, `BACKUP_MASTER_KEY`, `JWT_SECRET` and the instance
key stay outside, so no single key opens everything (F10). Keep them in a
password manager: without `ENCRYPTION_KEY` a restored installation cannot read
stored mail and calendar passwords, two-step sign-in or S/MIME keys, without
`BACKUP_MASTER_KEY` (or `ENCRYPTION_KEY` when it is unset) not the account
backups' server unlock.

**The file** (`instance-backup-format.ts`): the magic `UNIHUBIB1`, a JSON
header (backup id, time, app version, upgrade step, key fingerprint, salt),
then AES-256-GCM frames of 1 MiB under a key derived with HKDF-SHA256 from the
instance key and the header's random salt. Each frame's nonce and additional
data carry its index, the header's hash and whether it is the last, so a
changed byte, reordered frames, a cut-off file or bytes after the end are
refused. The key fingerprint is the key version: a file names the key that
opens it. The plaintext is a POSIX tar: `db/NNNNNN.sql` (the dump in 8 MiB
parts), `files/<root>/<path>` with `index/NNNNNN.ndjson` parts (size and
SHA-256 of each file), and `manifest.json` (versions, table row counts at the
dump's start, file counts and the hashes of the dump and the index).

**Restore** is a command in the image, never the web. Into an empty
installation: the same image version or a newer one, its own new database
volume and uploads volume, the old installation's `ENCRYPTION_KEY` and
`BACKUP_MASTER_KEY`, and the destination mounted to read the file. The
database server must be the same MariaDB version or a newer one: a backup
made on MariaDB 13 does not load into 11.8.

```bash
docker compose up -d unihub-db          # the database only, not the app
docker compose run --rm --no-deps unihub \
  node /app/api/src/instance-restore.js \
  --file /backup/unihub-instance-20261101T033000Z-0.28.0-019a3d6e-1f40-7000-8000-000000000000.uhib \
  --key-file /run/secrets/unihub_instance_backup_key
docker compose up -d                    # the app migrates an older backup on start
```

The command checks the whole file with the key first and writes nothing on
a mismatch. It refuses a database with tables and storage with files. It loads
the dump with the `mariadb` client and writes the files (owned by the API
user), then changes what belonged to the old installation's running life, as
listed in [After an instance restore](#after-an-instance-restore). A failure
during the load drops the tables and removes the files it wrote, leaving the
installation empty for another try. `--verify-only` only checks a backup with
the key. From a checkout, `node api/scripts/instance-restore.cts` runs the
same code after `npm --prefix api run build`, with `MYSQL_*` and the storage
roots pointing at the empty installation.

### After an instance restore

The restore changes these rows in the same transaction, after the load
(`services/instance-restore.ts`). Everything else comes back as the dump had
it: users with their roles and the owner, their data, groups with their
members and managers, shared address books with their shares, contacts and
bins, the directory's fields, shared, group and organisation calendars with
their shares, views, personal reminders, offers, archive marks and bins,
chats with their messages, archive copies and key backups (as ciphertext),
the policies for everyone and for each group, the
security and Activity logs, the push identity (the VAPID keys; subscriptions go with the
devices below, and with the same keys a browser or app registers again once
it is signed in again, [Notifications](PWA.md)), and
the [server mail](SERVER_MAIL.md#stored-data-and-backups) settings, whose
password reads with the same `ENCRYPTION_KEY`.
Ids are kept, so nothing that names a group or a person needs remapping.

The old installation's sessions and credentials of the moment:

- **Sessions** and **devices** are deleted: everyone signs in again, and
  each browser and app becomes a device of the restored installation.
  Deleting the devices removes every chat device. Each browser and app
  empties its chat store at its next start and enrols for Chat again like
  any new device: with the chat passphrase, or an approval once one device
  of the person has joined; the next message of each chat makes a new
  group. Messages from the archive come back with the passphrase; **messages
  newer than the backup are lost**, also on the devices that held them
  ([Chat](CHAT.md#backups)). A backup from before a person's history was
  sealed again restores too
  ([below](#chat-history-in-instance-backups-from-before-04014)).
- **Setup and reset links** (`invites`) are deleted. A link is a credential
  and is never resurrected: the administrator makes a new setup link for
  anyone who had not set up their account yet, and a reset is asked for
  again.
- **Sign-in attempt budgets** (`login_attempts`) are deleted; the limits
  count afresh.
- **Download tickets** and **two-step sign-in challenges** are deleted.
- **Mail worker leases** (`mail_engine_accounts`, `mail_engine_jobs`) are
  cleared.
- **Account restores** that had not finished fail: their archives are not in
  an instance backup.
- **Instance backup runs**: the run that wrote this backup shows as
  succeeded with this file; any other run still marked running shows as
  failed.

Provider work the old installation had accepted is never replayed: it may
have been done, changed or cancelled after the backup. The restore applies
the account restore's policy (`pauseMailRestore` in
`services/backup-mail-engine.ts`) to every person with a mail account, and
retires the queues an account restore never brings back:

- **Mail accounts are paused.** Each is inactive (`is_active` off), deletion
  at the provider is off (`delete_emails_on_server` off, its enable time and
  grace period cleared), and the confirmation of its mail policy
  (`sync_policy_confirmed_at`) is cleared. Its owner reconnects it, which
  signs in at the provider and resumes sync; a Sync account removes no local
  copy until its owner confirms the policy again. A mailbox
  connected by signing in at Microsoft or Google reconnects only by **Sign
  in again** ([Microsoft 365](MICROSOFT_365.md#what-is-stored),
  [Google](GOOGLE.md#what-is-stored)). An Exchange calendar restores as
  every linked calendar does, with no secret of its own: it uses its mail
  account's password once that account is reconnected
  ([Exchange on-premises](EXCHANGE.md#what-is-stored)).
- **Mail engine work is paused.** The account's engine generation moves on
  with a pause reason; queued, running and failed engine jobs are paused and
  cancelled.
- **Accepted mail operations need attention.** Moves and read or star
  changes not yet done are taken off the queue (`needs_attention`, not current) with
  evidence that the provider must be checked. Only a read-only check of the
  provider follows; nothing is sent again by itself.
- **Pending calendar moves are cleared.** The journal of moves between
  calendars (`calendar_event_moves`) is deleted. A copy a move left at a
  server shows with the next sync as an event of its own; nothing is deleted
  at a server.
- **Scheduled sends are cancelled.** A scheduled send is removed, so its
  draft comes back unscheduled; a send that had started is marked `unknown`
  and is never sent again.
- **Queued deletions at the provider are dropped**
  (`mail_server_messages` still pending). Once deletion is on again, the next
  pass queues afresh.

**The drill.** Restore a recent backup on a spare machine or a second Compose
project now and then, and sign in. The release gate runs the same restore:
`api/tests/instance-backup-mysql-integration.test.cts` restores into an
emptied test database and empty storage and compares every table and file,
and [the drill](RELEASE_CONTRACT.md#what-the-instance-backup-drill-proves)
(`scripts/instance-backup-drill.mts`) runs the restore command of the image
under test into an empty installation, compares the people, the mail
accounts and every installation-owned table with the source, allowing only
the changes [after an instance restore](#after-an-instance-restore), and signs
in.

### Chat history in instance backups from before 0.40.14

Since 0.40.14 each person's devices seal their chat history again, to a
post-quantum key ([Chat](CHAT.md#the-change-to-post-quantum-encryption)).
A backup cannot be changed once it is written, so an instance backup made
before a person's history was sealed again still holds their archive copies
in the old format (sealed to a P-256 key), the Welcomes of the classical
groups, and for about a month the notification previews queued before the
update. All of it is ciphertext; the old format is what a quantum computer
could one day open.

- **Marked.** Each run records how many archive copies in the old format
  the database held as the run started (`instance_backups.legacy_chat_copies`;
  empty for a run from before 0.40.14). The Instance backup page writes
  "Holds chat history under the old encryption" under such a backup while
  its file is kept, and "From before 0.40.14: chat history in it is under
  the old encryption" under one made before the count existed.
- **They go by themselves.** The destination keeps a number of backups (14
  unless changed), so with the daily run on, the last marked backup is
  removed that many days after the last person finished. With only manual
  runs it stays until that many newer ones exist.
- **Removing them at once.** When older backups are marked, the page offers
  to remove them: every marked backup but the newest succeeded one, which
  always stays, marked or not; with the administrator's password, written
  to the security log (`admin.instance_backup_legacy_removed`). So: wait
  until Server settings › Chat encryption shows that everyone has finished,
  run "Back up now", then remove the older ones (`POST
  /api/admin/instance-backup/remove-legacy`; `409
  INSTANCE_BACKUP_NOTHING_TO_REMOVE` when only the newest is left).
- **Copies outside UniHub's folder** are the administrator's to delete:
  off-site copies of `.uhib` files, storage snapshots of the backup folder
  and of the database volume, and database dumps made by hand hold the same
  old copies. UniHub cannot see or remove them.
- **Restoring such a backup works.** A backup from before 0.40.14 brings
  back everyone's P-256 history key; upgrade step 39 runs at the first
  start after the restore, and the 30 days for devices count from that
  moment. A backup made since holds the upgrade history as it was: the 30
  days still count from the original update and do not start again, a
  person who had finished keeps their new key, and the others have their
  P-256 key. Every device enrols again as after any instance restore. For
  a person whose key is still P-256, the first passphrase they enter joins
  the device with the old key, then makes the new key and seals the
  history again, exactly as after the update. The page keeps reading the
  old format for this; it never writes it.
- **People who never finish** (deactivated, or away for good) keep their
  copies in the old format in the database and in every backup; nothing
  deletes them. While such a person has a chat account, Server settings ›
  Chat encryption does not reach "Everyone has finished", and while their
  earlier messages are still under the old encryption, every new backup is
  marked. The administrator can activate them until they have
  entered their passphrase, or delete them, which deletes their archive
  copies with the rest of their data. Otherwise remove the older backups
  once every active person has finished: the offer stays after every later
  run, and each press removes every backup but the newest.

Personal backups hold no chats, so there is nothing to do for them.

## Backup versions and restore behavior

New exports write data schema 10, always encrypted. Readers for schemas 1 to 9 remain; the manifest
selects automatically. ZIP layout and encrypted framing remain version 1.
Database upgrade IDs, data schema and application release are separate numbers.
Preserve historical readers and frozen fixtures when evolving the format. Starting
with 1.0, retain imports for every released stable backup format throughout 1.x.
A later major release must retain old readers or provide a maintained conversion
path before retiring one. Do not silently omit unsupported modules from a full restore.

0.30.0 keeps data schema 7. The organisation is not one person's data, so a
personal backup never carries it: groups and memberships (`org_groups`,
`org_group_members`, class `org`) and the policies for everyone and for groups
(`setting_policies`) travel only in the instance backup, with their ids.
Setup links and sign-in attempt budgets (`invites`, `login_attempts`, class
`installation`) are never in a personal backup and never restored: the
instance backup's dump holds them, and its restore deletes them.
Of the new columns, `users.two_factor_required_since` (when a person's 7 days
to set up two-factor authentication began) is security-only like the 2FA
secret, `users.owner_marker` is generated from the role, and
`policy_notices.rules_hash` stays with the installation like the rest of the
notice confirmations. A personal restore therefore needs no remapping, and a
person restored onto another installation starts in no group: the rules for
everyone apply until an administrator adds them. The rule for later versions:
principal and group ids never appear in a personal archive; grants of shared
resources are organisation data and follow the same path.

0.31.0 keeps data schema 7 and the personal backup format unchanged. Shared
address books, their grants and the company directory's fields
(`address_books`, `grants`, `directory_entries`, class `org`) travel only in
the instance backup, with their ids. A book's contacts, values, kept
properties, photos and bin items share the person's tables (upgrade step 29)
but have `address_book_id` instead of `user_id`; the personal export and
restore read and write only `user_id` rows, so a book's rows never enter or
leave a personal backup (`address_book_id` is declared deliberately
excluded). The instance backup's dump and files carry them as they are, book
photos under `contact-photos/books/<book id>/`. See
[Contacts](CONTACTS.md#shared-address-books).

0.32.0 writes data schema 8 (upgrade step 30): the Calendar section adds the
repeating events of UniHub calendars (`calendar_series` with each date's
`series_id` and `recurrence_id`) and a bin item's `calendar_id`; older
archives import unchanged ([Backup format](BACKUP_FORMAT.md)). A person's
own calendar stays their data whether or not it is shared: it is in their
backup with its series, and comes back unshared and not archived. Shares of
calendars (`grants`), each person's view of a calendar and their own
reminders on it (`calendar_views`, `calendar_reminders`), the archive mark
and the pending offer, and the calendars no person owns (group and
organisation calendars, `user_id` NULL) with their events, series,
subtasks, attendees and bin items travel only in the instance backup, with
their ids; the personal export reads only `user_id` rows, so they never
enter or leave a personal backup. See
[Calendar](CALENDAR.md#shared-group-and-organisation-calendars).

0.33.0 keeps data schema 8. Chat's nine tables (upgrade step 31,
[Chat](CHAT.md#tables)) are in no personal backup: the server cannot read
the messages, so it cannot write a copy that opens outside UniHub, and a
chat names another person, who does not exist in another installation. Chat
has its own recovery, the archive and the passphrase. The data inventory
declares the tables left out of personal backups, and every new personal
backup says "Chats are not in this backup. They are restored with your chat
passphrase." The instance backup's dump carries them as stored: messages,
archive copies and key backups stay ciphertext, and no key that opens them
is in the backup. The drill seeds two people with chat accounts, devices,
key packages, a chat with its grants and marks, a group with its Welcome,
messages (one edited, one deleted) and archive copies, compares every chat
table and requires every chat device to come back removed.

0.34.0 adds `chat_attachments` (upgrade step 32), also in no personal
backup, and the instance backup's file root `chat`. A chat file is
removed after its row, through the file removal gate: with its message,
by retention, with a chat nobody is in and when an upload was never sent.
Retention ([Chat](CHAT.md#retention)) deletes messages, copies and
files after its 24-hour wait even while deleting for good is forbidden;
instance backups made before still hold them as ciphertext until they are
removed. The drill also seeds a group chat with a retention and a file, and
compares the file's bytes.

0.40.14 keeps data schema 10 and adds columns only (upgrade step 39,
[Chat](CHAT.md#tables)): on `chat_accounts` the old history key while old
copies remain (`history_old_public`, `history_old_sealed`) and when the
account changed (`upgraded_at`), `chat_archive.format`, the `suite` of
`chat_key_packages` and `chat_groups`, and
`instance_backups.legacy_chat_copies`. None is in a personal backup; the
instance backup carries each as stored, and an instance backup from before
restores unchanged, with the old values filled in by the upgrade step. The
drill seeds an account that has changed and one that has not, an open
approval with an X-Wing key, key packages and a group of the post-quantum
suite, and archive copies of all three formats, and compares them.

0.39.2 writes data schema 10 (upgrade step 37): a message's S/MIME state
(`emails.smime_signature`, `smime_encryption`, `smime_detail`) travels and is
validated on restore, so a restored message keeps its badge and a draft its
choice to be signed. A mail account's certificates and keys
(`smime_certificates`) are never in a personal backup: the .p12 files are
installed again. Correspondents' certificates (`smime_peer_certificates`) are
the organisation's and are collected again from signed mail. The instance
backup carries both, keys as ciphertext, and the drill compares the collected
certificates. A personal restore leaves a mail account's `last_synced_at`
empty, so a restored login installs no certificate by itself until its mail
server has accepted it ([S/MIME](SMIME.md#backups)).

0.36.0 adds the table `chat_call_members` (step 35), the people of a group
chat's call, also only in the instance backup. A group call going on when
the backup was made ends as failed at the restored installation's first
start. The drill compares who was in an answered group call and who missed
it.

0.35.0 adds to `chat_devices` when each device joined and its open approval
(upgrade step 33), and the tables `chat_calls` and `chat_call_signals`
(step 34); none is in a personal backup. The instance backup carries the
calls with their outcome and their line in the chat. A call that was
ringing or going on when the backup was made ends as failed at the
restored installation's first start. A call's signals are deleted when it
ends, so an installation at rest has none. The drill compares the calls
and requires the signals table to be empty on both sides. Open approvals go
with the devices.

0.39.1 writes data schema 9 (upgrade step 36): a subtask carries whether it
is in progress and its due day; older archives import unchanged
([Backup format](BACKUP_FORMAT.md)). Who a task or subtask is given to and
who gave it (`assignee_id`, `assigned_by`) is organisation data like a
share: declared deliberately excluded, never in a personal backup, carried
by the instance backup. See
[Calendar](CALENDAR.md#team-tasks-assigning-projects-and-boards).

0.28.0 writes data schema 7: a backup holds data by class (local,
configuration, Download-mode mail by choice or policy), never a provider's
copy, and matches local items by their stable `uid` (see
[Backup format](BACKUP_FORMAT.md)). Older archives import only what that
rule keeps. A table's class is declared in `data-inventory.ts`; a new table
or column decides its class there, with `backup-classes.ts` filtering export
and old imports alike.

Sync mail a backup kept comes back with its provider address and is linked
when the server shows that exact address again ([Mail sync](MAIL_SYNC.md)).
When the server reset the mailbox's UIDVALIDITY between the backup and the
restore, nothing links: the restored message and the server's copy both stay
visible. A duplicate is the safe outcome; linking by a guess could attach the
restored message to another one, and removing it could lose data only it held.

An export job stages its data in the person's backup directory and records
`keep_until` (from `backup.server_retention_days`) and `contents`. A ready
archive leaves the server by the browser download or a `backup-archive`
ticket (F9, `file-tickets.ts`), issued only after its recovery password was
revealed. The ticket's first use opens a 60-minute grant with Range for that
archive, bound to the session that asked for it.

0.27.0 writes data schema 6: the calendar section adds `task_order`, the hand
order of tasks, an overlay keyed by the item's identity (event id for a task
UniHub holds; calendar, UID and recurrence id for a synced one), and the
settings section the calendar references `default_task_list_id` and
`default_calendar_id`, remapped with the calendar id map (never the mail
account map). The move journal `calendar_event_moves` is installation state
and never archived. Older archives restore without an order.

A calendar restore settles the destination's unfinished moves of tasks in
its own transaction, which holds the person's moves from its start (none
commits or starts meanwhile). A move whose task the restore writes over
(Replace) while its new copy is still being created ends as a cancel does:
the task is as archived, nothing is deleted at any server, and a copy a
server took after all shows once with the next sync, as that calendar's own
item. Keep existing and Keep both leave the task, and its move goes on. A move
only removing an old copy had already moved the task: the restore matches it
where it now is, so the removal goes on, and a row an older archive brings
back in the old calendar goes with the removed copy. A move whose calendar
(old or new) the restore points elsewhere ends without deleting anything,
whatever its state: the restore compares where and as whom each move writes,
before and after it writes accounts and calendars, derived as the move's
requests derive it: the new copy's address and the old copy's address, each
resolved against its account's server (so an absolute collection address does
not hide a changed server), the collection the new copy is to be in, the kind
of account, the login name as the requests choose it (a linked mail
account's login, else the username, else the account's address; never the
password), what would make the requests choose another login (the link to a
mail account, the marks that make an account look for its mail account by
address, and that address), and where the password may be sent (the
credential scope). An account restored to another server, login or mail link
counts too.
A change holding a task when a calendar restore begins
writes nothing more (`409 RESTORE_IN_PROGRESS`).

0.28.0 adds the bin (`services/bin.ts`, D13) and the synced-task overlay
(`services/calendar-overlays.ts`), upgrade step 25:

- A bin item is a verbatim, versioned snapshot of the rows a delete
  removed (`payload`, `payload_version` 1), with the files it keeps on disk
  in `file_refs`: a contact's photo hashes, a recording's file in the
  person's recordings `bin/` folder. Each kind restores its own rows with
  only known columns, for the person restoring, under the old ids and
  identities unless they are taken; nothing in a payload is trusted. A
  contact or UniHub event whose own id is the person's again (a backup
  restore brought it back) stays in the bin, so no copy is added: the rest
  of its group comes back, and when nothing else is left the restore is
  refused with `409 BIN_ITEM_ALREADY_BACK`.
- The list (`GET /api/bin`, and the administrator's
  `GET /api/admin/users/:id/bin`) is newest first, a page at a time: up to
  2000 items in whole groups, so items deleted together are always on the
  same page (a single group larger than that is a page of its own). `next_cursor` is the `before` of the next page, null on the
  last; it holds only a position, and every page reads only that person's
  items. Emptying the bin takes every item, whatever was listed.
- Archives from data schema 7 carry the bin with its module's section
  (`bin_items`; a recording's file as `recording_bin`, see
  [Backup format](BACKUP_FORMAT.md)). The import writes them with `restoreBinItems(connection, { userId,
  section, items, exportedAt, calendarIds, recordingFiles })`: new bin ids,
  the remaining time kept, groups kept together, an item already there not
  added twice, a merged contact as an ordinary deleted one (`contact_merges`
  is not archived), a recording only with its staged file.
  `exportableBinItems` lists a section's items with their files for export.
- A synced CalDAV item in the bin was deleted at its provider. Restoring it
  from the bin creates it there again through the move journal
  (`calendar_event_moves.bin_item_id`, never archived); a backup restore
  only writes bin rows and never writes to a provider. A calendar restore
  that relocates such a journal row ends it like any move; the item stays in
  the bin.
- The purge (`bin.purge`, worker owner) deletes per person and module only
  past `purge_after` and the retention as the settings and policies resolve
  it at that moment, never while the module is off or its section is being
  restored, and never an item whose re-creation at a server is under way.
  It reads due items from a cursor over (`purge_after`, id) that passes
  every item a batch looked at, so items that must wait never hold back
  later ones. Each batch locks in the order of the other writers of bin
  rows: the person's `users` row (shared; a retention change takes it
  exclusively before it saves, so one saved while the purge runs is either
  seen by it or applied after it), then the items' restore journals, then
  the items by primary key. Every restore from the bin takes the same order
  (`lockBinOwner`): its inserts need the `users` row for their foreign key
  anyway, so taking it first keeps a restore and a retention change from
  each holding what the other needs.
  Recording files are removed after the rows, only inside the person's own
  folder and only when no recording uses them. The recordings folder and its
  `bin/` are refused (`RECORDING_FOLDER_UNSAFE`) when a part of the path is a
  link or leads outside the recordings root; a restore locks its bin row, so
  two restores of one recording cannot both move its file. A recording's
  file gets its new name (a hard link, or a copy) inside the transaction and
  loses the old one only after the commit, so a stop at any point leaves the
  file where the committed rows name it. A recording's delete, its restore
  and every removal of one of its names hold the recording's file lock, and
  a name is removed only if, checked under that lock at removal time, no
  recording and no bin item names it; a removal decided earlier or run later
  from a queue never takes a name another change adopted.
- Names can be left behind: a stop between a commit and the removal of the
  old name, an interrupted fallback copy, or a removal whose lock stayed
  busy leaves a file name in the person's recordings folder or its `bin/`
  that no row names. The listing shows rows only, so it shows nothing; no
  sweep removes such a name yet, and the admin storage total counts it (an
  extra hard link is counted again, though it shares the bytes; a leftover
  copy takes real space).
- `calendar_overlay_restores` holds a synced item's own state (ToDo state,
  done time, source email, subtasks) until its row exists: by calendar,
  exact UID (`utf8mb4_nopad_bin`, never trimmed) and recurrence id, or by
  title and start for archives without UIDs, only when exactly one stateless
  row matches (expiring). It keeps every subtask, however many. A row's UID
  counts for matching only when its server copy has the same one. Step 25
  also gives synced UIDs that 0.27 stored altered (trimmed, or cut to 500
  UTF-16 code units, so two items could share one) the server's own back,
  from each object's stored ICS (`calendar-uid-upgrade.ts`): the object's
  rows, and the hand order and open moves of its calendar unless another
  object there could own them. A UID longer than the 500 characters the
  columns hold is not kept at all: the object has none and its rows are
  keyed by their own ids, as the sync keys them; the state on each row stays
  on it. A backup keys such a row's state by the row's id as a `row` key
  (`match_kind`), so a restore into the same installation brings it back to
  that row, and never to another item whose real UID equals the id; a `uid`
  key never reaches a row keyed by its own id. The pass is one-time and linear: seconds when few
  UIDs need it, but a calendar where nearly every task's UID needs repair
  can make the 0.28 upgrade take minutes per 100,000 objects (about 13 in a
  synthetic benchmark); the server finishes starting afterwards. Meanwhile
  `/health` does not answer, so Docker marks the container unhealthy after
  its 360-second start period, but nothing restarts it for that unless a
  tool that restarts unhealthy containers runs. A stop during the pass
  rolls the pass back, and the next start runs step 25 again. Where autoheal,
  Swarm or another controller restarts unhealthy containers, suspend that
  for the 0.28 upgrade or give the container a start grace longer than the
  pass (30 minutes for the benchmark's 13); otherwise each restart rolls the
  pass back and it never finishes. The restore writes it with
  `insertOverlays` and applies those whose rows exist with
  `applyOverlaysToLiveRows`; the sync that creates a row takes the rest. It
  goes with its calendar and never applies to another person's calendar.
- An archive made before 0.28 holds the UIDs as 0.27 stored them, with
  surrounding spaces cut, and step 25 cannot repair it later: it carries no
  server copy to compare with. Restored from such an archive, an item whose
  provider UID really begins or ends with spaces (rare) is not matched by
  its overlay or its hand rank. The task then shows as its provider has it,
  without UniHub's own state (done, subtasks, source email) or its place in
  the list; that overlay stays pending. UIDs are not matched trimmed instead,
  because that could give one item's state to another.

A synced task's order is removed only on evidence that the provider deleted
it: a verified deletion of its server object. An object or occurrence that
leaves the sync window (the expansion is bounded) keeps its order and gets
its place back when it returns. Nothing expires by date: an occurrence's
recurrence id is its original date, not where it shows now. The rank of a
hand-placed occurrence that has passed, or that its series no longer has (an
EXDATE, a shorter rule, a new series time), stays until its object is
deleted at the server or its calendar or account is removed; only
hand-placed occurrences have such a row.

0.26.0 writes data schema 5 for the contacts model; the readers for schemas 1
to 4 convert older contacts as upgrade step 22 does (see
[Backup format](BACKUP_FORMAT.md)). Validation holds each archive to the
fields of its own schema (`ARCHIVE_FIRST_STEPS` in `backup-format.ts` names
the first upgrade step each schema carries), so a field an archive of that
version never wrote is refused rather than imported. Content-addressed files
(`CONTENT_FILE_POLICIES` in the catalog, today the contact photos) are written
under their SHA-256 name before the restore's transaction and verified on the
way; the photo rows may only name a file that was written. Their writes, the
commit and the release of files nothing references any more run under the
per-user photo lock; a known rollback releases the files the restore added, a
lost commit outcome keeps them all, and the daily sweep skips users with a
running contacts restore. Child rows of contacts are restored only with their
contact from the same archive and get the restored contact's id.

Mail restoration remaps both provider-source and local filing account IDs,
folder ownership, routing overrides and recovery journals. It records translated
completion state in the same transaction, preventing migration replay on the
next provider listing. A kept target message keeps its own journal. Missing
optional historical account references produce a warning and null; live account
and folder references must remain valid. Incompatible folder scopes and final
destinations that would hide new messages fail and roll back.

Migration 5 adds `mail_writebacks`, the durable command queue. Applying a mail
restore keeps the destination's accepted commands and, in the same transaction,
marks every one not yet done as no longer current and needing attention; none
is replayed. Mail workers including outbound commands are paused before
restore.

Provider deletion is disabled on restored mail accounts. Restore must not replay
source-server deletion queues, sessions or notification delivery attempts.
Completed recording transcripts are preserved; pending/failed transcription jobs
are excluded. Tetris scores from the removed Games module are neither exported
nor restored.

Strict schema-3 validation rejects unknown sections/tables/fields/file kinds and
missing or corrupt required files before writes. Historical readers retain their
older missing-file warnings because absent bytes cannot be invented. Files are
staged, IDs are owner-checked, and the result is committed with the restore job.
Ambiguous commit outcomes retain staged files until the durable result is known.

Uploaded restore archives expire seven days after their upload: an expired one
can no longer be unlocked or started, and the hourly cleanup removes it unless
a restore validates or runs from it. Completed restores and explicit deletions
clean uploads at once. Keep important backups and passwords off
this server. User-data recovery does not replace a consistent MariaDB/uploads/config
snapshot for whole-server recovery or rollback.

## Focused verification

Every release also runs the [fresh-install recovery gate](RELEASE_CONTRACT.md#what-the-recovery-check-proves):
`node scripts/recovery-fresh-install.mts --image unihub:ci` in CI, or
`npm --prefix api run build && node scripts/recovery-fresh-install.mts --local`
locally. It exports all supported sections, destroys the source installation,
imports into a separate database/storage/key set, restarts, compares restored
files and ownership, and reconnects credentials to test providers, from which
the provider data the backup left out comes back. The
[upgrade check](RELEASE_CONTRACT.md#what-the-upgrade-check-proves) restores the
exports of the three previous releases the same way. The integration tests
below remain required; they do not substitute for these gates.

Run `npm --prefix api run test:recovery` before releasing a data/recovery change.
This gate checks connectivity, MariaDB and an empty disposable `_test` database,
forces historical upgrade checks on, runs backup/inventory/migration tests
sequentially, and fails if any check is skipped. It refuses non-empty schemas.
The command does not provision MariaDB or start the app. Keep test credentials
restricted to disposable data and stop the temporary server afterward.
GitHub's API-test step uses `test:ci`, which applies the same preflight and
no-skipped-checks gate to the existing full API suite in one pass.

Use an empty disposable MariaDB database whose name ends in `_test`. Set
`MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_DATABASE`, `MYSQL_TEST_USER` and
`MYSQL_TEST_PASSWORD`. Use separate databases for parallel test processes.

- `data-inventory.test.cts`, `database-migrations.test.cts`: missing policies,
  ordered completion, interrupted DDL and invalid history.
- `database-startup-mysql-integration.test.cts`, with `MYSQL_TEST_SCHEMA_SMOKE=1`:
  fresh-install inventory and repeated startup.
- `backup-roundtrip-mysql-integration.test.cts`: real export/encryption/restore,
  module relationships/files, conflicts and migration replay protection.
- `backup-v2-mysql-integration.test.cts`: frozen actual 0.10.3 exporter archive.
- `backup-contacts-mysql-integration.test.cts`: frozen actual 0.25.1 contacts
  archive, the schema 5 contacts section with photo files between two people,
  restoring twice, Replace matching, Keep both, damaged photo files, an
  interrupted restore and a lost commit outcome.
  The existing round-trip also imports frozen plain/encrypted 0.9.23 fixtures.
- `backup-restore-cancellation-mysql-integration.test.cts` and
  `backup-ownership-mysql-integration.test.cts`: interruption and cross-user safety.
- Mail filing/offline tests when identity or destination behavior changes.

Normal CI already discovers these test files. The restored container smoke test
exercises encrypted HTTP creation, download, upload, validation and restoration.
Never regenerate a historical fixture merely to make a changed reader pass.


## Built-in modules

`module-catalog.ts` binds optional modules to their recovery sections and request
paths; `module-settings.ts` reads archived per-user preferences and module order.
Visibility and feature/background pause do not narrow full exports.
Settings/recovery remain available. Search and offline snapshots filter disabled
modules separately.

## Removing a module

Removing a module must not break older archives or databases. Notes (0.14.0) is
the reference:

- A new migration drops the tables and files. Earlier migrations stay frozen.
  (Notes was created in step 4 and removed in step 11; since 0.19.0 both are
  part of the 0.16.0 baseline, which never creates the Notes tables.)
- The data inventory keeps the removed tables with `removedIn` set to that
  migration and marks them `deliberately_excluded`.
- `RETIRED_MODULE_IDS`, `RETIRED_SECTIONS` and `RETIRED_FILE_KINDS` make the
  readers skip the removed data with a warning and import everything else.
- Saved preferences, saved module order and the start page ignore the removed ID.

`module-settings.test.cts`, `module-search.test.cts`, `backup-schema3.test.cts`
(older archives that contain Notes) and the HTTP/full roundtrip and startup MariaDB
tests cover these contracts. Updating module preference validation also requires
checking archived settings and legacy offline defaults.
