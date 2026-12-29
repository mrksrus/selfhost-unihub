# Release contract

A UniHub release promises four things: existing data survives, supported
clients keep working, an open app updates without losing work, and a failed
update has a recovery path. Each promise below names its required evidence.
A release is published only by `.github/workflows/docker-image.yml`, after
the required automated checks and the manual acceptance checks below pass.
A green workflow is necessary but does not establish checks it cannot run.
A missing required check blocks release; it never counts as passed.

The checks run on the pull request, before merging: a release is prepared
there (version, changelog, support window) so that the tested content is the
released content. A run builds the image once and pushes it under a tag of
that run only (`candidate-run-<run>-<attempt>`); every check below that needs
the image pulls exactly that digest, in jobs that run side by side. Only when
every one of them passed does the `publish` job tag the digest
`candidate-<content>`, and the push to `main`
and the release tag publish that image unchanged under `latest`, the version
and the commit, without building or testing again. The content is the
tested merge's files without `docs/` and `ios/`
(`scripts/image-content.sh`): the image does not get them (`.dockerignore`)
and no check here reads them, except `ios/Tests/Fixtures`, which the web tests
share and which stays in. A pull request whose content already has a proven
image (a change only to `docs/` or `ios/`) builds and tests nothing. When no tested image has
exactly the released content (a direct push, or `main` moved after the
pull request's run), the release run builds and runs every check itself
before publishing. The release run's summary names the published digest and the run
that tested it (the image's `io.github.mrksrus.unihub.tested-run` label);
that run holds the release evidence (`unihub-release-evidence-attempt<n>` of
its newest complete attempt, kept 30 days, and the emulator logs). Record what the release needs from it with the
release.

The workflows name every third-party action by its full commit SHA (the
version in a comment), so a moved or compromised tag cannot change what a
release runs. `node scripts/check-action-pins.mts` checks that each SHA is the
commit its version comment names upstream; run it when a pull request changes
a pin (including Dependabot's). Dependabot (`.github/dependabot.yml`) proposes updates to the
actions, both npm packages, the interface check, the Docker base images and
the Android build as ordinary pull requests that pass the same checks. Each
run reports `npm audit` findings for shipped dependencies without blocking.
`prune-candidates.yml` deletes, monthly, `candidate-*` images (run tags
included) older than 30 days that no release adopted. It keeps any image a
release tag or `latest` names, directly or inside an index (releases up to
0.26.0 are an index around their tested image). It does nothing while a push,
release tag or manual run of `docker-image.yml` has not ended (asked of the
server per event and status, every page read), checked before it starts and
before each deletion, reads each image's tags again just before
deleting it, and stops at any error. It holds up no release: no job of
`docker-image.yml` shares its concurrency group. It needs the package to grant
this repository the Admin role; a manual run lists without deleting by
default, and only a dry run may look at candidates younger than 30 days.

Feature details stay in their own documents; this page lists what must be
shown before publishing and how.

## How CI runs the checks

A run uses only standard `ubuntu-latest` runners of the free plan, up to the
20 a free account runs at once, and takes about 18 to 21 minutes.
`api-tests`, `frontend`, `build` and `android-window` start together; once
`build` has pushed the image, `container`, `android-10`, `android-16` (one
job per script), `android-16-servers` (the real-server pairings over four
emulators, `--part k/4`), `upgrade` (one job per previous release), `e2e`
(one job per target; desktop in four: the scheduled-send and snooze files,
which wait on server timers, each alone, and every other file split in two
by turns) and `android-e2e` (the flows under `tools/e2e/android/` over four
emulators, the files split by their measured times) start together.
`android-e2e` runs the stack in its local mode from the pull
request's source, with only the nginx `mime.types` read from the image under
test, and runs each file that fails again on its own, up to twice; the run
summary lists every attempt and its logs are kept 3 days. Its only caches are npm's downloads and one
GreenMail entry, shared by the jobs that run the test providers.

`evidence` gathers the evidence of `container`, the four server parts and the
three upgrade parts, and checks that every part is present and records a pass
(`scripts/collect-release-evidence.mts`); `publish` needs that check. Each
part is uploaded per attempt (`unihub-evidence-part-<part>-attempt<n>`, kept
up to 7 days), so re-running jobs replaces the parts they re-ran and keeps the
others, from their uploads or from the bundle an earlier attempt kept. Only
complete evidence is stored, as `unihub-release-evidence-attempt<n>` (30 days,
with a `manifest.json` naming each part's attempt and files); only after that
upload is listed are the parts and earlier bundles deleted
(`scripts/release-evidence.sh`), and not for a pull request from a fork, whose
token cannot delete (its parts expire). A failed listing or download fails the
job. An incomplete attempt stores and deletes nothing: an earlier complete
bundle stays, and its parts stay for a re-run.

`publish` first reads the run tag back and checks that it still names the
tested digest, then re-tags that digest without building (a carbon copy, so
every tag names it), and reads every tag it wrote back from the registry,
failing loudly unless each names the tested digest and the digest still
resolves (`scripts/verify-image-tags.sh`). On a pull request,
`candidate-<content>` is the run's very last write. `promote` does not take the
tag as proof: the image's `tested-run` label must name a run of this workflow
whose latest `publish` job concluded success and whose log shows the
read-back of exactly that tag and digest (`scripts/check-candidate-run.sh`).
Otherwise (a failed publish, an older candidate, an expired log, any API
error) the release run builds and tests itself. `promote` reads its release
tags back the same way. Neither job waits for a lock.

Between jobs only small artifacts travel (the Android app and the support
window's earlier apps, kept a day; the release-signed app is also kept 14 days
for trying it on a phone; the evidence parts, a few kilobytes each); the image
travels only through the registry. The earlier releases' images come from the
registry by their version tags. A pull request from a fork cannot push, so its
test jobs build the same commit themselves; nothing from it is kept or
published.

## Required for every release

| Promise | Check (CI step) | Run it locally |
| --- | --- | --- |
| API, database and recovery tests pass with no skipped test | `npm --prefix api run test:ci` (`api-tests`, once on MariaDB 13.1 and once on 11.8; this CI step is the promise, PROJECT-PREFERENCES P-34; the instance backup's test runs the MariaDB client tools of the database container) | focused files with `scripts/local-db.sh test <file>`; the whole suite with `npm run test:db` ([development](DEVELOPMENT.md)) |
| Frontend tests, lint and production build | Run frontend checks | `npm test -- --run && npm run lint && npm run build` |
| The release checks' own logic (evidence, release window, provider log) | Test the release checks | `npm run typecheck:scripts && node --test scripts/release-checks.test.mts` |
| Pinned interface reference pictures and browser behavior | Verify the pinned interface | `npm --prefix tools/ui-regression run verify` ([setup](UI_BASELINES.md#commands)) |
| The image starts as in production, serves the app and the Android download, isolates users, makes and downloads an export through nginx, and survives a stop and an API crash | `scripts/container-smoke.sh` | needs Docker and a disposable `_test` database |
| An instance backup at the default scope, with the key UniHub makes and the file downloaded as an administrator does, restores the whole installation into a new one with keys of its own, in the app through the first run and with the command in the image; the provider copies it leaves out come back from the providers. A backup made while data changes between its snapshots restores without a broken reference | `scripts/instance-backup-drill.mts --image unihub:ci` (`container`; again with `UNIHUB_DB_IMAGE=mariadb:11.8`, the image's client tools against an older server); the changing backup is `instance-backup-mysql-integration.test.cts` in `api-tests` | `npm --prefix api run build && node scripts/instance-backup-drill.mts --local` (needs `bwrap`); `scripts/local-db.sh test api/tests/instance-backup-mysql-integration.test.cts` |
| A person's export opens outside UniHub and holds their data | `scripts/export-check.mts --image unihub:ci` (`container`) | `npm --prefix api run build && node scripts/export-check.mts --local` (without `bwrap`: `UNIHUB_LOCAL_WITHOUT_SANDBOX=1`; needs 7-Zip) |
| The three previous releases upgrade to this one with their data, their old personal backups and their instance backups | `scripts/upgrade-check.mts --previous k` (`upgrade`, k = 1 to 3) | needs Docker: `node scripts/upgrade-check.mts --from <version> --image <image>` |
| An open web app updates without losing work, and earlier releases in the support window update to this one | `scripts/pwa-update-check.mts` | `npm run build && node scripts/pwa-update-check.mts --local` |
| The Android apps of the support window behave as recorded on Android 10, 16 and 17 (17 on a real phone while its emulator image is broken, see [Android compatibility](ANDROID_COMPATIBILITY.md)), and updating keeps the saved server | `scripts/android-support-window.mts`, then `android/scripts/window-test.sh` on each emulator | an emulator and `adb` ([Android compatibility](ANDROID_COMPATIBILITY.md)) |
| The candidate app's contacts sync both ways with the server (added, edited, joined and deleted on either side, many deletions held for an answer), survive the update from the previous release's app, and follow a session end and a server change | `android/scripts/contacts-test.sh` on each emulator | an emulator and `adb` ([Android](ANDROID.md#contacts-on-the-phone)) |
| The candidate app receives, shows, acknowledges and opens notifications over its own connection, survives an app update and stops on sign-out | `android/scripts/notifications-test.sh` on each emulator | an emulator and `adb` ([Android](ANDROID.md#notifications)) |
| The Android apps work against real servers: the candidate app against this image and each earlier server release in the window, and each earlier app against this image. Connecting, signing in with and without a two-factor code, staying signed in after the app is ended, an upload through Android's document picker, a byte-identical download, the microphone permission and a recording, Open with, Share and Save to Downloads for a mailed file (app and server from 0.25.0), and signing out, each confirmed on the server (Android 16) | `scripts/android-server-check.mts --part k/4` on four Android 16 emulators (`android-16-servers`; each part's table is in its log and the run summary) | an emulator and `adb`; `--local <url> --apk <apk>` against `tools/e2e/stack.sh` ([below](#what-the-android-server-check-proves)) |
| A published image carries the release-signed Android app | Check and keep the Android app | — |
| Every user flow covered by the end-to-end suite works through the image (its nginx and API, production settings), MariaDB and synthetic mail and CalDAV providers, on desktop, phone and Android-app targets, and a warm start stays within the [start budget](../tools/e2e/README.md#start-budget) (phone) | `e2e` job, one per target: `tools/e2e/stack.sh up` with `UNIHUB_E2E_IMAGE`, then `npx e2e run --exclude-tag providers --target <target>` | `tools/e2e/stack.sh up`, then `npm test` in `tools/e2e` ([e2e](../tools/e2e/README.md)); real providers (`npm run test:providers`) only locally |
| The candidate Android app's debug build passes the flows under `tools/e2e/android/` against the candidate server (attachments in the phone composer) | `android-e2e`: `tools/e2e/stack.sh up` (local mode), then `npm run android`'s files on an Android 16 emulator, the 0.25.1 debug app as `UNIHUB_E2E_PREVIOUS_APK` | `tools/e2e/android.sh up`, then `npm run android` in `tools/e2e` |

`scripts/pwa-update-check.mts` exits with 75 when headless Chrome itself stops
answering (a browser-level DevTools command times out), which says nothing
about the app; CI then runs that check once more. Any other failure, or a
second 75, fails the step.

## Required acceptance beyond the current CI

Until these scenarios are automated, the release owner must record their
results for the exact candidate and artifacts. Missing evidence blocks release.
This is a workflow requirement; the present CI does not enforce these manual
rows. Do not describe a green CI run as full release acceptance.

- **Android/server pairings, every release.** CI runs the pairings (the
  candidate app against the candidate server and the three previous server
  releases, each supported earlier app in the window against the candidate
  server) on the Android 16 emulator for sign-in, two-factor sign-in, session
  reload, upload/download bytes, file picker, microphone and logout. The
  release owner still records deep links and theme chrome for those pairings,
  and the candidate app against the candidate server on a real phone, with
  app version/hash, server version/image digest and OS/WebView. An
  explicitly known-broken historical app uses its documented installation
  upgrade path instead, and is reported as an exception, never as compatible.
  Next release's candidate supplies the forward pairing; unknown future
  server versions cannot be tested today.
- **Pinned interface behavior, for UI changes.** Run the relevant scenarios
  in [UI acceptance](UI_ACCEPTANCE.md), including desktop/phone and dark/light.
  A source check or launch stub cannot substitute for those results.

`--local` runs use the built API from `api/dist`, MariaDB from the tarball that
`scripts/local-db.sh` uses (`UNIHUB_DB_HOME`) and `bwrap` to give each
installation its own `/app/uploads`. Without `bwrap`,
`UNIHUB_LOCAL_WITHOUT_SANDBOX=1` points every storage root into the
installation's own directory and resolves the providers' name in the API
process only, where the sandbox gives each installation its own `/etc/hosts`.
The API still names `/app/uploads` itself: the instance backup's default
folder and its list of data folders, and the expiry of uploads that 0.28.0
kept in its fixed restore folder. Only the export check has been shown to
hold up that way, so only it accepts the setting; the other checks, and
every check when `CI` is set, refuse it. They create and delete their own
databases and directories and never touch `unihub_dev` or a live server.

## The test providers

The instance backup drill, the export check and the upgrade check reach mail and calendar providers that exist only for the
check (`scripts/test-providers.mts`): GreenMail for IMAP and SMTP and Radicale
for CalDAV, the providers of the [end-to-end suite](../tools/e2e/README.md),
on loopback ports of their own. Each sits behind a proxy of the check with a
certificate from a test CA only the installations trust, under the name
`peer.unihub.test`. Only the installations' traffic passes the proxies, so
their log is what an installation sent: IMAP command names (never their
arguments), each sign-in and whether the provider accepted it, and CalDAV
requests. A command that changes or removes mail at the provider (STORE, MOVE,
COPY, EXPUNGE, APPEND, DELETE, RENAME) is recorded as destructive. A proxy can
also answer as a provider that is temporarily down. They need
`UNIHUB_E2E_GREENMAIL_JAR`, `UNIHUB_E2E_RADICALE` and `JAVA`, as the
end-to-end stack does; CI installs them with
`scripts/install-test-providers.sh`.

## What the instance backup drill proves

`scripts/instance-backup-drill.mts` runs the instance backup the way an
administrator does ([data recovery](DATA_RECOVERY.md#instance-backup)), with
the settings a new installation starts with: the default folder
`/app/uploads/instance-backups`, the key UniHub makes once the first run is
over, and the default scope. The source has three people: the owner and a
second person get the synthetic data of `scripts/recovery-data.mts`, each with
a Download-and-delete, a Sync-mode and a Download-mode mail account whose mail
has originals and files, a draft of the Sync account that only UniHub holds,
and a CalDAV account; a second administrator, promoted by the owner, gets a
contact. The installation gets a policy that is not the default
(`data.export` forbidden, locked), which must apply to the second person, two
earlier backup runs, mail upgrade progress other than a new database's (one
value past 2^53), and the organisation's groups, shared books and calendars
and chats of `api/tests/helpers/instance-drill-state.cts`. The test providers
stay down, so nothing changes the data. The daily time of the backup is set
half a day before the drill starts, and the drill waits until the schedule's
catch-up run for that slot has succeeded: no scheduled run can then start
before the backup.

1. **Back up.** The status says backups are on in the default folder with
   the generated key, the default scope and the daily run; the
   administrator reveals the key (a second reveal is refused) and presses
   Back up now. The drill follows that run by its id until it has succeeded
   and nothing else runs, then downloads the file with the password through
   its ticket (the generic ticket route refuses the kind), once whole and
   once with a range. The file holds no password or key in plain text, the
   revealed key included. Every person's tables are unchanged by the run.
2. **The source goes**, with its database and storage.
3. **In-app restore.** A new installation with an `ENCRYPTION_KEY` and JWT
   secret of its own; the file is put into its backup folder. Its first
   administrator sees the first run, the backup is offered, a wrong key is
   refused, and the restore runs with the revealed key; the process ends and
   the drill starts it again. The first administrator of the new
   installation can no longer sign in.
4. **Compare.** What belongs to the whole installation must equal the
   source. The people come back with their roles, passwords and two-step
   sign-in. Every table the data inventory of the release under test
   declares as owned by the installation or an organisation is compared row
   by row, every column of every row (`scripts/instance-drill-compare.mts`):
   the security log and the Activity log, the findings and network labels,
   the installation settings and policies, the push identity, the backup
   runs, the database upgrade history, the mail upgrade progress, the
   organisation, shared books and calendars, and chats. Nothing may be
   added, and a newly declared table fails the drill until it gets a rule
   there. The rules allow only what the restore is documented to change
   ([after an instance restore](DATA_RECOVERY.md#after-an-instance-restore)):
   the restore's own security entry, the first run over, the source's
   `ENCRYPTION_KEY` kept as the restored key ring and the generated backup
   key sealed again under the new key, and the run that wrote the backup
   finished at a time within the restore; the push identity's reminder scan
   cursors may move, as on any running server. Each mail account row must be
   the source's except for the pause: inactive, deletion at the provider off
   and its policy confirmation cleared. Nothing of the old installation's
   running life is left: sessions, devices, file tickets, sign-in
   challenges, worker leases, runnable mail engine jobs, provider changes
   that could run, pending calendar moves, scheduled sends and provider
   deletions. For each person, every recovery table holds the source's rows
   under the same IDs, minus exactly the Sync account's provider copies the
   scope leaves out (counted on the source with the release's own rule) and
   the rows that go with them: the Sync draft and all Download mail come
   back. No foreign-key orphan is left, every kept file has its bytes (owned
   by the API user in the image) and the left-out files are not there,
   every kept original message has its exact bytes, the stored passwords
   are the same ciphertexts and read under the new key, and no session is
   left. Each person signs in again and sees what they saw on the source but
   the provider copies; the policy still applies to the second person, and
   the second administrator still reaches the backup settings. The restored
   installation reports the restore, keeps the source's key (same
   fingerprint) and its first run is over.
5. **Mail comes back.** The providers come up holding what the source's
   providers held. The owner turns the mail accounts back on and confirms
   the Sync account's policy; every restored mail password signs in, none is
   wrong, and the provider's messages arrive once each with their exact
   originals. No restored message changes and the draft is still one draft.
   A calendar sync succeeds with the restored calendar password, and no
   destructive IMAP command reaches the providers.
6. **By command.** The same file into a second new installation with keys of
   its own, prepared without starting the app: the restore command of the
   image (`node /app/api/src/instance-restore.js --key-file`, run as `docker
   compose run` would) must refuse a wrong key, pass `--verify-only`,
   restore, and refuse a second restore into the now full installation. The
   app starts and is compared as in step 4.
7. **MariaDB 11.8.** CI runs the whole drill once more against MariaDB 11.8:
   the image's client tools dump and load an older server.

A restore of a backup made while data changes between its snapshots is
proven in `api-tests` (`instance-backup-mysql-integration.test.cts`): no
foreign-key violation, every kept message in a listed folder, nothing of a
deleted account, provider copies absent, a binned contact restorable from the
bin.

With `UNIHUB_INSTANCE_DRILL_EVIDENCE=<file>` it writes the backup's name,
size, hash and key fingerprint and what was restored and left out; CI keeps
it with the release evidence (`container` part).

## What the export check proves

`scripts/export-check.mts` makes "Export my data" in the image, downloaded
through its nginx, as a person does. The person has the synthetic data of
`scripts/recovery-data.mts` (Download-and-delete, Sync and Download mail with
originals and files, a Sync draft, contacts with a photo, local and CalDAV
calendars, recordings); a second person has data of their own with a marker
in its names and contents.

1. With the default settings: the ticket is refused until the password has
   been shown; the password is shown once (410 after); the second person
   gets 404 for the job, its password and its ticket; the ticket downloads
   the archive whole and with a range, and the `backup-archive` ticket name
   of earlier releases downloads the same file.
2. The system's 7-Zip refuses another password and opens the archive with
   its own, then the export inside. The `.eml` files are every message but
   the Sync account's provider copies (counted on the server), every
   Download message is there, the vCard file holds every contact, there is
   one `.ics` per local calendar with entries, and every recording is there
   as audio.
3. Once more with provider copies: every message, the provider copies with
   their exact originals, and the CalDAV calendar too.
4. In both: no file name or content of the second person, and no stored
   password, in the archive or any file inside.

With `UNIHUB_EXPORT_CHECK_EVIDENCE=<file>` it writes the counts of both
exports; CI keeps it with the release evidence (`container` part).
`export-zip.test.cts` in `api-tests` opens a sealed archive with 7-Zip too,
and reads back an entry past 4 GiB and one after it.

## What the upgrade check proves

`scripts/upgrade-check.mts --previous k` takes the k-th newest published
release up to the candidate's version: release tags whose image is in the
registry, so a release run starts at the release before it, and a candidate
whose version is not bumped yet also upgrades from the release of that
version. CI runs k = 1, 2 and 3 side by side (`upgrade`), each with its
release's image from the registry, the image under test by digest, MariaDB
13.1 containers (11.8 for k = 1) on private networks and the [test providers](#the-test-providers)
(SMTP on 465, where the API uses implicit TLS).

1. The earlier release starts as in production with its own database, storage
   and keys (and from 0.28.0 the instance backup set up as step 5 says), and gets synthetic data through its own API: contacts with a
   photo, local tasks with done state and subtasks (from 0.27.0 one moved to
   another list), a local event, a recording, a Sync-mode and a
   Download-mode mail account that download their mail from the providers
   (MIME messages with a text part and a binary attachment), a CalDAV account that syncs an event, and UniHub's state on that event (done,
   a subtask).
2. Its app stops, and the database and storage are copied with the database
   stopped: a snapshot to go back to, since an earlier release cannot undo a
   database upgrade (kept until the check ends).
3. The candidate starts on the same database, storage, keys and settings.
   Every upgrade step must have run and the data inventory check must pass on
   the upgraded database. The session from before the upgrade still works,
   and everything the person saw reads the same (contacts with photo bytes,
   events and tasks with state and subtasks, recordings with their bytes,
   accounts, and each message by folder with its body, its attachments' bytes
   and its original as the server keeps it). Every seeded message must be
   there once, in full: its text, its attachment's exact bytes and its original
   as the provider's exact octets, before the upgrade and after it, so mail
   that keeps its subject but loses its contents fails. Writes work: a contact, an event, a task with a
   subtask, a recording, and a message sent through the Sync-mode account that
   arrives at the provider and in the Download-mode account.
4. Before the upgrade the earlier release made a personal backup through its
   own routes (the policy allowed). After it, the backup's file is still
   there and recorded, the administrator's page counts it, and "Remove old
   personal backups" with the administrator's password removes it and no
   other file. An export completes, opens in 7-Zip with its password and
   holds no stored password. The upgrade leaves the administrator no
   security finding and no notice under Backups or Server.
5. From 0.28.0, the earlier release also ran with the instance backup set up
   as before 0.42 (`INSTANCE_BACKUP_DIR` and a key file) and made a backup,
   copied off before the upgrade. The upgraded installation is removed; a
   new candidate installation with the earlier release's `ENCRYPTION_KEY`
   (which a backup without keys needs) restores it in the app through its
   first run. Everything the person saw reads as before the upgrade, and
   reconnecting the mail accounts and syncing the calendar sign in with the
   restored passwords. For an older release the evidence says the step was
   skipped.

With `--evidence <file>` it writes the release and its image digest, the image
under test, the upgrade steps before and after and the last one the
candidate knows, the snapshot's size, what was seeded, the steps with their durations
and the result. CI keeps one per release
(`unihub-evidence-part-upgrade-<k>-attempt<n>`, 7 days) in the release
evidence; the evidence check requires all three, each passed and each from a
different release.

## What the update check proves

`scripts/pwa-update-check.mts` serves one web build, deploys another the way
Nginx would, and forwards `/api` to a disposable installation. In Chromium:
tab A (signed in, controlled by the old service worker) has a server request
that never finishes; tab B has a new contact typed but not saved and a
recording upload in flight. After the deployment tab A must show
"UniHub update ready", and its **Refresh now** must load the new version. Tab B
must not reload, must keep the typed contact, must hear about the update, must
finish its upload, and must save the contact.

- Without options the old build is this release's `dist/` and the new one is
  the same build with a changed page, which is what the next release deploys.
  This tests the update path this release ships.
- `--old <version> --new dist` starts from an earlier release's published web
  build. Builds up to 0.21.2 route API requests through their worker, so the
  hanging request blocks their update; for those the check expects the failure
  notice and then that closing the tabs, as the notice says, opens the new
  version still signed in. Identical builds are reported as not run.

## What the Android server check proves

`scripts/android-server-check.mts` runs on Android 16 emulators of its own,
the pairings split over four jobs (`--part k/4`: every fourth pairing from
the k-th on); together they run each pairing once. For each pairing it starts a
server from scratch: the image on the host network as in the container smoke
test (production settings, Secure cookies), with an empty `_test` database,
its own uploads volume and `ALLOWED_ORIGINS` naming the app's address, as an
installation behind a proxy would. Through the API it creates two synthetic
people, one of them with two-factor sign-in. The earlier server releases are
their published images; the earlier apps are the ones the support window
collected and checked.

The app is installed fresh and reaches the server as `http://127.0.0.1:8098`
through `adb reverse`: the app allows plain HTTP only for development hosts,
and `127.0.0.1` is a secure context, so cookies, service workers and the
microphone behave as over HTTPS. The release-built app cannot be inspected
from outside, so the check reads and taps Android's accessibility tree
(uiautomator), WebView content included, as a person would. Each step is
confirmed on the server, not on the screen alone:

1. **Install and connect:** the server's address typed on the app's connect
   screen (a link takes only HTTPS), the server's sign-in page.
2. **Sign in:** email and password; the server lists a session with the app's
   user agent. The app's own questions about contacts and notifications are
   answered Not now.
3. **Reopen:** the app is left with Home, ended and started again, and is still
   signed in.
4. **Upload:** a synthetic WAV file is picked in Android's document picker on
   the Recordings page; the server holds exactly its bytes.
5. **Microphone:** Record asks for Android's microphone permission, which is
   granted; the recording reaches the server with content.
6. **Download:** that recording's Download saves the server's bytes in
   Downloads.
7. **Files for other apps** (an app and a server from 0.25.0; otherwise shown
   as `·`, not offered): a message with a synthetic PDF and photo is planted
   on the server (CI has no mail provider), as `fresh-install-seed.cts` plants
   mail. In the attachment viewer, **Open with…** on the PDF and **Share** on
   the photo bring Android's sheet over the app, handed `application/pdf` and
   `image/jpeg` (the app logs the type, never the name); **Save to
   Downloads** saves the photo under its name with the server's bytes.
8. **Sign out:** the app shows the sign-in page, and the server no longer
   lists the app's session.
9. **Two-factor sign-in:** password, then a current authentication code; the
   server lists the app's session.

Connecting, signing in and signing out end a pairing when they fail; after
another failed step the app is started again and the next step runs. A
failure that is known is recorded in the script's `KNOWN` list (step, Android
level, app versions, symptom), as broken apps are recorded in the support
window: the step must still fail with exactly that symptom and shows as `k`,
the pairing as `known`, never as passing; a listed step that passes, or fails
otherwise, fails the check until the record is updated.

It prints a table (one row per pairing, one mark per step), adds it to the
run's summary and keeps it, with a screenshot of any failed step, under
`release-evidence/android-server/` (`android-36-part<k>of4.json` per part). Any failed pairing fails the step. With
`--local <url> --apk <apk>` and `UNIHUB_ANDROID_ADMIN=<email>:<password>` it
runs one app against a server that is already running, such as
`tools/e2e/stack.sh` (sign-ups are rate-limited per address, so restart its
API after a few runs).

## Android

The support window and its checks are described in
[Android compatibility](ANDROID_COMPATIBILITY.md). An app in the window that is
known to be broken on some Android versions stays listed with its symptom and
upgrade path; the emulators confirm the recorded failure instead of counting it
as working.

## iPhone app

The iPhone app has its own workflow, `.github/workflows/ios.yml`, which never
builds or publishes the server image ([iPhone app](IOS.md#building)).

| Job | Runs on | Proves |
| --- | --- | --- |
| `ios` | pull requests that touch `ios/`, `src/lib/platform.ts` or the workflow (branch pushes start no run) | Unit and UI tests on the newest iOS simulator; one device build made into `UniHub.ipa` and `UniHub-full.ipa`; `ios/scripts/check-ipa.sh` on both. The files and `SHA256SUMS` are the artifact `ipa-<tree>`, after the tested merge's git tree |
| `ios-26` | the same pull requests | The same tests on the oldest supported iOS (26) |
| `ios-e2e` | of those, pull requests into `main` and pull requests labelled `ios-e2e` (a label starts nothing until the next push) | The app in the iOS 26 simulator through the real pages of a server on the runner ([tools/e2e](../tools/e2e/README.md#iphone-app-tests)): connect and sign in, the widgets' snapshot gone at sign-out, a mailed attachment in the file sheet, the app lock and its Face ID unlock, a chat notification while open and its tap without a reload, Chat black in a screenshot while Mail is not, contacts onto the iPhone and off again |
| `screenshots` | a tag `ios-shots-*` only | The App Store's pictures on the 6.9-inch iPhone with synthetic data, as the artifact `ios-screenshots` |
| `testflight` | by hand only, with `vars.IOS_SIGNING` set to `true`, in the environment `apple-release` | An App Store build uploaded to TestFlight. It does nothing until the environment holds the distribution certificate, a profile for the app and one for the widgets, and an App Store Connect key |
| `publish-ipa` | a tag `ios-v*` only | Builds nothing: refuses a tag other than `ios-v<MARKETING_VERSION>` or `ios-v<MARKETING_VERSION>-<name>`, takes the `ipa-<tree>` artifact of the tagged commit's tree, by its ID, from a green `ios.yml` pull request run of a branch of this repository whose head has that tree and in which exactly one `ios`, `ios-26` and `ios-e2e` job each passed, checks the checksums, then publishes the three files. On Linux: the `ios` job ran `check-ipa.sh` on these very files |

Every GitHub release carries the current iPhone files. One that did not change
the iPhone app takes them, with `SHA256SUMS`, from the release before
([the version flow](agents/version-flow.md), step 4). A release with a new
iPhone app needs:

- A run of the release pull request that is green as a whole (`ios`,
  `ios-26` and `ios-e2e`), whose head has the tree the tag gets: the branch
  contains `main`, so its head, the tested merge and the merge commit share
  one tree. A pre-release tag on that head finds the same files. If `main`
  moved, merge it into the branch: a rerun tests the old merge again.
  Without such a run, `publish-ipa` fails and publishes nothing.
- The release build settings: `UNIHUB_PRE_RELEASE = NO` and
  `MARKETING_VERSION` equal to `package.json`'s version in
  `ios/Config/Version.xcconfig`. On a tag `ios-v<version>`, `publish-ipa`
  refuses a bundle that still has Device check or another version.
- The GitHub release `v<version>` first; the tag `ios-v<version>` on the same
  tree then attaches the files to it. Any other `ios-v*` tag makes a
  pre-release of its own that is never marked latest.
- The real-iPhone checks that CI cannot make, reported as such: that
  Sideloadly installs the file and the app starts, Face ID, the black
  screenshot and the cover during a recording, a call's sound with the iPhone
  locked, contacts on the iPhone, and for `UniHub-full.ipa` the widgets and the
  tick.

## Evidence for a release

Report, for the exact commit and image:

- the CI run and its result for each step above, the image digest and its
  newest `unihub-release-evidence-attempt<n>` artifact, which names the three
  releases the upgrade check started from;
- the Android table printed by each emulator job, and the real-server
  tables of the four `android-16-servers` parts;
- for the iPhone app, the checksums of the published files and, when the app is
  new, the `ios`, `ios-26`, `ios-e2e` and `publish-ipa` runs;
- anything verified outside CI (a real phone, a real mail provider), named as
  such and kept separate from CI results;
- every check that did not run, as not run.

A source review without findings, or a passing focused test, does not replace
any of these.

## Known gaps

These are not covered yet; do not report them as passing.

- **Android with a real server.** On the Android 16 emulator (WebView 133) a
  file picked in the 0.24.x apps reaches the page empty, from Downloads and
  from the device's storage alike, so their upload step is recorded as a
  known failure there (it works on Android 15 with WebView 124); 0.25.0's app
  copies the picked file first and must upload it. Whether phones with a
  current WebView were affected is checked on a real Android 16 phone. The
  real-server check runs on Android 16
  only: the Android 10 emulator image's WebView (74) cannot run the web app,
  which needs a current WebView, as on any phone that updates it, and the
  Android 17 image does not boot. Android 10 and 17 with a real server rely on
  real phones. Deep links into pages and the theme colours of the system bars
  are checked against a stub page only. The app's contacts and notifications
  are checked against stub servers on the emulators and the real server's
  side by `android-notifications-mysql-integration.test.cts`, not the app and
  the real server together, nor battery-saving behaviour of real phones
  (Doze, manufacturer task killers).
- **Upgrades from further back.** The upgrade check starts from the three
  previous releases only; an installation more than three releases behind
  follows [the upgrade guide](UPGRADING.md) release by release.
- **Providers.** The instance backup drill, the export check and the upgrade check use GreenMail and Radicale,
  not real providers; Gmail labels, provider quotas and other providers'
  CalDAV dialects stay with [live mail testing](LIVE_MAIL_TESTING.md) and the
  maintainer's real accounts.
- **The instance backup's schedule.** The drill uses Back up now; the daily
  run at its set time, the number kept and a destination on another
  machine are checked on the live server.
- **Real devices and providers.** Manufacturer-specific Android behaviour and
  live mail or calendar providers stay manual ([live mail testing](LIVE_MAIL_TESTING.md)).
