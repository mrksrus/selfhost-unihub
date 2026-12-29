# Backups and data recovery

**ALPHA: backup and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

UniHub has one backup: the instance backup of the whole installation, which
an administrator restores on a new installation. A person's own copy of their
data in other programs' formats is [Export my data](DATA_EXPORT.md); it is
never loaded back into UniHub.

## Adding or changing saved data

`api/src/services/data-inventory.ts` declares every column of every table,
with the upgrade step that adds or drops it, and every table with its owner,
its data class, its module and what an instance restore does with it
(restored; restored and paused; cleared; left out and downloaded again).
Do not rely on `SELECT *` or add a field without deciding where it belongs.

`api/tests/data-inventory.test.cts` compares these declarations with the
production DDL, and startup checks the actual MariaDB inventory after the
upgrades have run. An undeclared column fails instead of being silently
omitted. The inventory proves accounting, not correct behaviour: when a
change touches relationships, files or what a restore resets, extend the
instance backup's real-database test
(`api/tests/instance-backup-mysql-integration.test.cts`) and, where the drill
compares the table, the drill. Feature visibility is separate from data
ownership: hiding a feature must never remove its data from the backup.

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

The instance backup copies the installation: the database and the stored
files, encrypted, into the backup folder. It is the disaster-recovery copy.
`api/src/services/instance-backup.ts` runs it, `instance-backup-scope.ts`
decides what it holds, `instance-backup-format.ts` defines the file,
`instance-backup-key.ts` keeps the generated key and the key ring, and
`instance-restore.ts` restores it.

### The folder

Backups go to `/app/uploads/instance-backups`, a folder of the uploads volume
beside the stored files, never among them: no backup copies it, and a restore
neither checks nor clears it. The API user makes it (mode 0700) and writes each
backup as mode 0600. The folder must be on a mounted volume: when
`/app/uploads` is only inside the container, backups are off, the page and the
bell say "Backups are off: /app/uploads is not a mounted volume, so a backup
would be lost with the container", and nothing runs. Compose's `uploads_data`
volume and the TrueNAS app's storage mount it.

A backup in this folder is lost together with that volume. Download one now
and then (below), or snapshot the volume to other storage.

`INSTANCE_BACKUP_DIR` names another folder instead: an absolute path inside
the container, for example a disk or share mounted at `/backup`. UniHub does
not create it; it must exist and be writable by uid 10001 (or the `user:` the
container runs as), so a missing mount fails the run instead of filling the
container. A path inside `/app/uploads` or a stored-file root other than the
default folder stops the start. A folder that is not on a mounted volume only
warns. Nothing else may write there: it is UniHub's alone.

### The key

Backups are encrypted with the instance key. Without it no backup can be
restored, by anyone; with it, everything in the backup can be read.

- **Made by the server.** Without `INSTANCE_BACKUP_KEY`, the server makes 32
  random bytes once the first run of the installation is over and keeps them in
  `system_settings`, sealed with `ENCRYPTION_KEY` like a mail password. Admin ›
  Backups asks an administrator to **save the backup key**: "Show the key…"
  asks for the password and shows the key once, with Copy and Save as file; the
  dialog closes only after "I have saved the key" is ticked. Keep it in a
  password manager, away from the server. The saved file is taken as it is
  wherever the key is asked for: by the restore command's `--key-file`, as
  `INSTANCE_BACKUP_KEY_FILE`, and pasted whole into the first run's field. The bell asks every administrator
  until it has been shown.
- **Replace the key…** (password) makes a new key and shows it once. Backups
  already written keep needing the earlier key and are marked "Needs the
  earlier key". Both actions are in the security log
  (`admin.instance_backup_key_shown`, `admin.instance_backup_key_replaced`),
  never the key.
- **From the environment.** `INSTANCE_BACKUP_KEY` or `INSTANCE_BACKUP_KEY_FILE`
  wins: at least 32 random bytes as hex or base64 (`openssl rand -base64 48`),
  never the value of `JWT_SECRET`, `ENCRYPTION_KEY` or
  `ENCRYPTION_KEY_PREVIOUS` (startup refuses it). The page then says "From the
  server's environment" and offers neither Show nor Replace.

The page shows the key's fingerprint, never the key. A file names the key
that opens it by that fingerprint.

### What a backup holds

Everything only UniHub holds: people, groups, rules and settings, calendars
and tasks, contacts, recordings and music, chats (as ciphertext), S/MIME
certificates and keys, the push identity, the security log, its findings and
the Activity log, and the stored files of all of it. Mail:

- **Download and Download-and-delete accounts:** all their mail, with its
  originals and attachments, whatever the provider still holds.
- **Sync accounts:** their own mail (drafts, mail missing at the provider,
  changes not yet settled, mail filed elsewhere) is in; the copies the
  provider holds are left out with their files and download again after a
  restore. **Include synced mail** (Admin › Backups, with the password) puts
  those copies in too: larger backups, and the mail is there at once after a
  restore.
- **Calendars synced from a provider** are in, with their entries.

Never in a backup: `JWT_SECRET`, the instance key, exports
(`/app/uploads/exports`), the old personal backup files, the app log files,
and work in progress by the exact names its writers use (a raw message being
written, a recording being converted or uploaded in chunks, a contact photo
being written, an unfinished export, spooled request bodies, partial files).
A stored file is data whatever its name: an attachment called `report.tmp` is
in.

**The server's own keys are inside.** Each backup carries, in `keys.json`
inside the encrypted file and never in its manifest, `ENCRYPTION_KEY`,
`ENCRYPTION_KEY_PREVIOUS` when set, and any key ring of an earlier restore. So
the instance key alone restores stored mail and calendar passwords, sign-in
tokens, two-step sign-in secrets and S/MIME keys on a new installation with
keys of its own (see [the key ring](#after-an-instance-restore)).

**Secret files.** A configured secret file (`NAME_FILE`) inside `/app/uploads`
or a stored-file root stops the start, also through a symbolic link or an
aliased path. Compose `.env` files are left out. Beyond that the server
remembers, by size and SHA-256 and never the bytes, every version of each
secret file it has read: at its start, and at the start and end of each run,
also of a run that fails (a file larger than 64 KiB is no secret and is not
read past that), until it stops. A stored file with the same bytes (a hard
link, a copy, a second mount of a secret, also of a version rotated away since)
is left out, and the log names the setting. A run that cannot read a
configured secret file at its start does not run and says which. A run during
which a secret file changed does not count and says which; the next run knows
the new version and leaves it out.

This is a second line of defence for the versions UniHub has seen, not a
guarantee. A version that comes and goes within one run is never seen. The
setup that keeps secrets out:

- keep every `*_FILE` secret outside `/app/uploads` and outside the backup
  folder; startup refuses the first;
- Docker and Compose secrets and secrets given as environment variables are
  fine as they are;
- on Kubernetes, give UniHub's own secrets a projected volume of their own.
  A projection shared with something that changes on its own (a rotating
  service-account token, a certificate) replaces every file in it when that
  changes, so a long backup sees its secret files change and fails again and
  again.

### The schedule

The daily run is on unless an administrator switched it off: at 03:30 UTC,
and the newest 14 succeeded backups are kept. Admin › Backups › Change
schedule… sets whether it runs, its time and how many are kept (1 to 1000),
with the password (security log `admin.instance_backup_settings_changed`); it
takes effect without a restart. `INSTANCE_BACKUP_TIME` (`HH:MM`, UTC) and
`INSTANCE_BACKUP_KEEP` replace the defaults until an administrator saves
values on the page. The daily run waits while the first run of a new
installation is open. **Back up now** runs one at once
(`POST /api/admin/instance-backup/run`, security log
`admin.instance_backup_started`).

### A run

The worker owner runs one at a time: daily while the daily run is on, once
the set time has passed without a scheduled run (a server that was down at
that time catches up when it starts), again after one that failed, and on Back up now. Each run is a row of
`instance_backups`.

1. It checks the folder and its free space: about 1.1 times the larger of the
   last backup and what it copies of the database and the stored files, plus
   64 MiB, and in the default folder also 1 GiB or 5 % of the disk, whichever is
   more, left free for the installation. Synced mail it leaves out does not
   count, the mail it keeps counts by its size, and a last backup made before
   **Include synced mail** was changed is not compared. A run that does not fit is refused
   before it writes anything and the page shows the numbers. In the default
   folder a run that would write into that room while it runs (the disk
   filled meanwhile) stops, fails and removes its partial file. It checks the
   secret files again.
2. It closes the file removal gate (`file-removal-gate.ts`), then streams the
   database dump and then the stored files into
   `unihub-instance-<UTC time>-<version>-<run id>.uhib.partial`, encrypted as
   it is written. Nothing is staged in `/tmp` or elsewhere. With synced mail
   left out the dump is four `mariadb-dump --single-transaction` runs, each one
   snapshot: the schema, the kept messages with their attachments and scores
   (one snapshot, so a draft's text and attachments are of the same save),
   their folder recovery rows, then every other table. With synced mail in it
   is one.
3. It opens the gate again, writes `keys.json` and the manifest and seals the
   file.
4. It reads the whole file back with the key and checks every hash, and
   checks that no configured secret file changed during the run. Only then
   is it published as `.uhib`, with a link that never replaces a file already
   there. On a folder without hard links (`EOPNOTSUPP`, `EPERM` or `ENOSYS`,
   as on some NAS shares, FUSE mounts and FAT) it checks that the name is free
   and then renames the file to it; the name holds the run id, and the folder
   is UniHub's alone.
5. In one transaction it records the run as succeeded with the next
   completion number (`completion_seq`) and marks the oldest succeeded backups
   beyond the kept count removed, then removes their files. Newest means the
   higher completion number, never a time, so a clock set back does not make
   the kept count remove the latest backup.

A failed run (no space, a missing mount, a dump error, a stop) removes its
partial file and records the reason; it never counts, and nothing is removed
for it. A run that a stopped process left running is recorded as failed, and
its partial file removed, when the next worker owner starts. A run is stopped
after 12 hours. A failed or interrupted scheduled run is tried again an hour
after it ended, up to three times before the next day's time, and the page
names that moment as the next run. Each UTC day whose time has come has one
daily backup: a retry, or a run made up for after a start, counts for the day
whose time it belongs to, also after midnight UTC and when the time is changed
in between (`system_settings` `instance_backup_day`). Back up now runs one at once and changes
nothing about the retries.

**The bell** tells every administrator "No backup for more than two days" while
the last success, scheduled or by hand, is older than that (`overdue` of
`GET /api/admin/instance-backup`), until the next one succeeds. A new
installation has two days for its first; nothing shows while the daily backup
is switched off, and "Backups are off" says it when the folder or the key is
missing.

**Consistency.** Each dump is one snapshot; the files are copied after them.
The snapshots of a run that left synced mail out are minutes apart on a large
installation; the restore's repair pass joins them (below). A file whose row
is deleted after the dump is still needed by the backup, so file removals pass
through the gate: while it is closed, removals by user deletion, removing a
mail account with its mail, Sync-mode pruning and folder deletion, contact
photos, mail attachments and the raw file a re-import replaces are queued and
run, in order, when the copy ends, and the contact sweeps skip their turn. A
removal never waits at the gate: until the queue has drained, a new one joins
it. The queue lives in the server's memory; if the server stops while a backup
runs, the removals queued so far never run and their files stay as orphans
(never a row without its file), copied by later backups. Files added during
the copy may be in the backup without a row; they are harmless. A file that
changes while it is read (rare: stored files are written once) is marked in
the index and left out by a restore. For a very large installation a volume
snapshot stays the faster copy.

**The file** (`instance-backup-format.ts`): the magic `UNIHUBIB1`, a JSON
header (backup id, time, app version, upgrade step, key fingerprint, salt),
then AES-256-GCM frames of 1 MiB under a key derived with HKDF-SHA256 from the
instance key and the header's random salt. Each frame's nonce and additional
data carry its index, the header's hash and whether it is the last, so a
changed byte, reordered frames, a cut-off file or bytes after the end are
refused. The plaintext is a POSIX tar: `db/NNNNNN.sql` (the dumps in 8 MiB
parts), `files/<root>/<path>` with `index/NNNNNN.ndjson` parts (size and
SHA-256 of each file), `keys.json`, and `manifest.json` (versions, the scope,
table row counts, file counts and the hashes of the dump and the index).

### Download

Each kept backup has **Download…** on Admin › Backups. The administrator's
password, a security log entry (`admin.instance_backup_downloaded`, with the
file and its size) and a one-hour download ticket of the kind
`instance-backup` are one step (`POST
/api/admin/instance-backup/runs/:id/download`); the ticket resumes a dropped
download, and redeeming it checks again that its holder may manage the
server. The file opens only with the key, which never travels with it. A
backup of several GB needs an unbuffered location with long timeouts in an
outer proxy ([Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address)).

### Restore on a new installation

A backup restores into an empty installation: the same UniHub version or a
newer one, with a database volume and an uploads volume of its own. The
database server must be the same MariaDB version or a newer one: a backup made
on MariaDB 13 does not load into 11.8. The new installation has its own
`ENCRYPTION_KEY` and `JWT_SECRET`; the backup brings the old installation's
keys with it.

**From the first-run page.** Start the new installation as usual, with a
restart policy (Compose's `restart: unless-stopped`),
and copy the `.uhib` file into its backup folder, readable by uid 10001. Its
first administrator signs in and sees "Set up this installation" instead of
the app: **Start with an empty installation**, or **Restore from a backup**,
which says that a backup file brings its own owner account, people and rules,
so only a file you trust should be restored, and lists the backups in the folder (date, version, size, the key's
fingerprint; one from a newer UniHub is listed but cannot be chosen) and asks
for the backup key and the administrator's password.

1. The whole file is read and checked with the key while the server keeps
   running ("Checking the whole backup…"). A wrong key answers at once, with
   the fingerprints of both keys; a damaged file keeps the form with the
   reason. Nothing has changed.
2. Then background work stops, every request but `/health` and `/api/version`
   answers 503 (`RESTORE_IN_PROGRESS`), the new installation is checked again
   (its owner alone, no stored file, first run still open), its tables are
   dropped and the backup is restored.
3. The outcome goes to `.last-restore.json` in the backup folder and the
   server process exits. The restart policy starts the restored installation,
   which runs the upgrades of an older backup. The page keeps asking for the
   restore's state, also after an answer that is lost, and opens the sign-in
   page once the restored server answers (401: it knows no session of the new
   installation): sign in with an account from the backup.

After a failure in step 2 the database is empty again and the next start is a
first start; the first-run page and Admin › Backups show "The restore of
<file> did not finish" with the reason until it is dismissed. Without a restart policy the container stays
stopped: start it again. The key goes in the request body only; it is never
logged, stored or written to the security log.

The page is shown only while the first run is open: on a database this start
created, until its owner chooses, a second person exists or a file is stored.
It is never on the public sign-in page.

**By command.** The image has the restore command too, for a backup kept
elsewhere or a server that should not run before the restore:

```bash
docker compose up -d unihub-db          # the database only, not the app
docker compose run --rm --no-deps unihub \
  node /app/api/src/instance-restore.js \
  --file /app/uploads/instance-backups/unihub-instance-20261220T033000Z-0.42.0-019a3d6e-1f40-7000-8000-000000000000.uhib \
  --key-file /run/secrets/unihub_instance_backup_key
docker compose up -d                    # the app migrates an older backup on start
```

The command checks the whole file with the key first and writes nothing on a
mismatch. It refuses a database with tables and storage with files. It loads
the dump with the `mariadb` client and writes the files (owned by the API
user), then makes the changes listed in [After an instance
restore](#after-an-instance-restore). It needs the new installation's
`ENCRYPTION_KEY` in its environment (the `docker compose run` above has it) to
seal the backup's keys, and refuses without it. A failure during the load
drops the tables and removes the files it wrote, leaving the installation
empty for another try. `--verify-only` only checks a backup with the key. From
a checkout, `node api/scripts/instance-restore.cts` runs the same code after
`npm --prefix api run build`, with `MYSQL_*` and the storage roots pointing at
the empty installation.

**A backup from before 0.42** (0.28 to 0.41) has no keys inside and holds
everything, synced mail included. Give the new installation the old
installation's `ENCRYPTION_KEY` **before** restoring it, from the first-run
page or by command, or its stored passwords, two-step sign-in and S/MIME keys
cannot be read. The first-run restore restarts the server with the key it
has; a key switched afterwards cannot open the backup key made at that start,
and backups stay off until **Replace the key…**. The files of its
old personal backups are not written back.

**The drill.** Restore a recent backup on a spare machine or a second Compose
project now and then, and sign in. The release gate runs the same restore:
`api/tests/instance-backup-mysql-integration.test.cts` restores into an
emptied test database and empty storage, and [the
drill](RELEASE_CONTRACT.md#what-the-instance-backup-drill-proves)
(`scripts/instance-backup-drill.mts`) runs the restore command of the image
under test into an empty installation and compares it with the source.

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
the [server mail](SERVER_MAIL.md#stored-data-and-backups) settings.
Ids are kept, so nothing that names a group or a person needs remapping, and
an item in a bin can be restored from it as before.

**The key ring.** The keys the backup carries, less the new installation's
own `ENCRYPTION_KEY` and `ENCRYPTION_KEY_PREVIOUS`, are stored as
`restored_encryption_keys` in `system_settings`, sealed with the new
`ENCRYPTION_KEY`. Reading a stored secret tries the installation's own keys,
then the ring; every write uses the installation's own key. A generated
instance key that came with the backup is read through the ring and sealed
again with the new key at the next start, so the restored installation goes
on with the same backup key. Removing `ENCRYPTION_KEY_PREVIOUS` later loses
nothing.

**A backup without synced mail** gets a repair pass first, which prints what
it changed:

- every foreign key is enforced until nothing changes: rows whose parent is
  not in the backup are deleted, or their link set to empty where the key says
  so. This is what the old installation would have done had the left-out
  messages been deleted, and it also removes what changed between the
  snapshots (mail of an account deleted while the backup ran);
- a folder made while the backup ran that holds a kept message is listed
  again under its name;
- tasks made from a message that is not in the backup keep the message's
  summary; their link opens nothing until the message is downloaded again.
  They are counted, as is mail of a removed folder waiting for a folder that
  is not in the backup;
- the Sync accounts read every mailbox again (their mailbox positions are
  reset), and a kept message of a Sync account whose original is missing is
  fetched again. Download accounts keep their positions and come back whole.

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
- **Known sign-in networks** are deleted with the devices, and the security
  log does not flag new devices for 7 days
  ([Security and logs](SECURITY_AND_LOGS.md)).
- **Setup and reset links** (`invites`) are deleted. A link is a credential
  and is never resurrected: the administrator makes a new setup link for
  anyone who had not set up their account yet, and a reset is asked for
  again.
- **Sign-in attempt budgets** (`login_attempts`) are deleted; the limits
  count afresh.
- **Download tickets** and **two-step sign-in challenges** are deleted.
- **Exports** (`data_export_jobs`) are deleted: their files are not in a
  backup.
- **Mail worker leases** (`mail_engine_accounts`, `mail_engine_jobs`) are
  cleared.
- **Instance backup runs**: the run that wrote this backup shows as
  succeeded with this file; any other run still marked running shows as
  failed. A backup whose file is not in this server's backup folder shows as
  "file removed" and is not offered for download. The security log gains
  `admin.instance_backup_restored`, with no person of the old installation as
  its actor.
- **Old personal backups** (`legacy_personal_backups`): recorded files that are
  not on this server go from the list, and so does the count of files the last
  clean-up left.
- **The first run** is over.

Provider work the old installation had accepted is never replayed: it may
have been done, changed or cancelled after the backup. Every person's mail is
paused (`pauseMailRestore`), and the queues are retired:

- **Mail accounts are paused.** Each is inactive (`is_active` off), deletion
  at the provider is off (`delete_emails_on_server` off, its enable time and
  grace period cleared), and the confirmation of its mail policy
  (`sync_policy_confirmed_at`) is cleared. Its owner reconnects it, which
  signs in at the provider and resumes sync; a Sync account then downloads the
  mail the backup left out and removes no local copy until its owner confirms
  the policy again. A mailbox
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
  empty for a run from before 0.40.14). Admin › Backups writes
  "Holds chat history under the old encryption" under such a backup while
  its file is kept, and "From before 0.40.14: chat history in it is under
  the old encryption" under one made before the count existed.
- **They go by themselves.** The folder keeps a number of backups (14
  unless changed), so with the daily run on, the last marked backup is
  removed that many days after the last person finished. With only manual
  runs it stays until that many newer ones exist.
- **Removing them at once.** When older backups are marked, the page offers
  to remove them: every marked backup but the newest succeeded one, which
  always stays, marked or not; with the administrator's password, written
  to the security log (`admin.instance_backup_legacy_removed`). So: wait
  until Server settings › Chat encryption shows that everyone has finished,
  run Back up now, then remove the older ones (`POST
  /api/admin/instance-backup/remove-legacy`; `409
  INSTANCE_BACKUP_NOTHING_TO_REMOVE` when only the newest is left).
- **Copies outside UniHub's folder** are the administrator's to delete:
  downloaded and off-site copies of `.uhib` files, storage snapshots of the
  uploads or backup volume and of the database volume, and database dumps
  made by hand hold the same old copies. UniHub cannot see or remove them.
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

## Old personal backups

Releases before 0.42 let each person make their own backup on the server.
0.42 removed them with their import and restore (upgrade step 41) but deleted
no file: the step recorded every file the old backup jobs named in
`legacy_personal_backups` before it dropped their tables. Admin › Backups ›
Old personal backups shows them while any are left. **Remove old personal
backups…** (password, security log `admin.personal_backups_removed` with the
counts; `POST /api/admin/personal-backups/remove`) removes only those recorded
files and the spooled uploads of the old import, inside
`/app/uploads/backups` (or `BACKUP_ARCHIVES_ROOT` when set), never through a link, and empty folders without
removing anything else. It counts what it removed, what was already gone,
what it left (not recognised, or a link) and what failed; a failed file stays
recorded for another try. Nothing can restore these files into 0.42. One made
by 0.28 or later opens in 7-Zip with its recovery password, which 0.41 showed
only once, on its first Download; step 41 dropped the stored passwords, so a
file whose password was never shown cannot be opened
([Export my data](DATA_EXPORT.md#opening-an-export)).

## Focused verification

Run `npm --prefix api run test:recovery` before releasing a data/recovery
change. It checks connectivity, MariaDB and an empty disposable `_test`
database, forces historical upgrade checks on, runs the instance backup, old
personal backup, inventory, migration and startup tests sequentially, and
fails if any check is skipped. It refuses non-empty schemas. The command does
not provision MariaDB or start the app. GitHub's API-test step uses
`test:ci`, which applies the same preflight and no-skipped-checks gate to the
full API suite in one pass.

Use an empty disposable MariaDB database whose name ends in `_test`. Set
`MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_DATABASE`, `MYSQL_TEST_USER` and
`MYSQL_TEST_PASSWORD`. Use separate databases for parallel test processes.

- `instance-backup-mysql-integration.test.cts`: the folder and its mount
  check, the generated key, the scope, a backup with changes between its
  snapshots restored under another `ENCRYPTION_KEY`, the download and the
  first-run restore.
- `instance-restore-step25-mysql-integration.test.cts`: a backup of the
  oldest shape, without keys.
- `data-inventory.test.cts`, `database-migrations.test.cts`: missing
  declarations, ordered completion, interrupted DDL and invalid history.
- `database-startup-mysql-integration.test.cts`, with `MYSQL_TEST_SCHEMA_SMOKE=1`:
  fresh-install inventory and repeated startup.
- `data-export-mysql-integration.test.cts`: what an export holds and who may
  make, read and delete it.
- `personal-backups-migration-mysql-integration.test.cts`: upgrade step 41
  keeps and records the old personal backup files, and the administrator's
  clean-up removes only those.

The release gate adds [the instance backup
drill](RELEASE_CONTRACT.md#what-the-instance-backup-drill-proves) and [the
upgrade check](RELEASE_CONTRACT.md#what-the-upgrade-check-proves).

## Built-in modules

`module-catalog.ts` binds optional modules to their request paths;
`module-settings.ts` reads per-user preferences and module order. Visibility
and feature/background pause never narrow the backup. Search and offline
snapshots filter disabled modules separately.

## Removing a module

Removing a module must not break older databases or backups. Notes (0.14.0) is
the reference:

- A new migration drops the tables and files. Earlier migrations stay frozen.
  (Notes was created in step 4 and removed in step 11; since 0.19.0 both are
  part of the 0.16.0 baseline, which never creates the Notes tables.)
- The data inventory keeps the removed tables under `REMOVED` with that
  migration.
- `RETIRED_MODULE_IDS` makes saved preferences, saved module order and the
  start page ignore the removed ID.
- An instance backup from before the removal restores, and the migration
  removes the tables at the next start.

`module-settings.test.cts`, `module-search.test.cts` and the startup MariaDB
test cover these contracts.
