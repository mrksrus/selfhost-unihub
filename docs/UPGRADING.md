# Upgrading UniHub

**ALPHA: backup and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

For a new installation, use [Installation](INSTALLATION.md). This page includes
version-specific upgrade guidance. Preserve existing data and keys when upgrading.

## 0.50.10 Long messages

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#05010-long-messages). The Android app window is now
0.50.10 back to 0.50.7; the 0.50.6 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.9 Certificate words

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0509-certificate-words). The Android app window is now
0.50.9 back to 0.50.6; the 0.50.5 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.8 Fixes from the server test

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0508-fixes-from-the-server-test). The Android app window is now
0.50.8 back to 0.50.5; the 0.50.4 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.7 Fixes

No database upgrade. On Android, allow **Full-screen call screens** once more
after this update of the app (Settings › Chat › **Calls on this phone**): it is
still installed the old way, which turns them off.

On a Sync account whose mail server does not mark its trash folder, the folder
UniHub uses as Trash now counts for **Trash & spam: keep the last** too: older
messages in it leave UniHub after that time (default 1 month) and stay on the
mail server. What changed is in the
[changelog](../CHANGELOG.md#0507-fixes). The Android app window is now
0.50.7 back to 0.50.4; the 0.50.3 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.6 Large messages

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0506-large-messages). The Android app window is now
0.50.6 back to 0.50.3; the 0.50.2 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.5 Fixes from the test run

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0505-fixes-from-the-test-run). The Android app window is now
0.50.5 back to 0.50.2; the 0.50.1 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.4 Screens and apps, fixes

No database upgrade. On an iPhone, install the new app from the release's files
([iPhone app](IOS.md)); the app of 0.49.6 goes on working. What changed is in the
[changelog](../CHANGELOG.md#0504-screens-and-apps-fixes). The Android app window is now
0.50.4 back to 0.50.1; the 0.50.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.3 Calendar, contacts and backups, fixes

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0503-calendar-contacts-and-backups-fixes). The Android app window is now
0.50.3 back to 0.50.0; the 0.49.7 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.2 Mail, fixes

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0502-mail-fixes). The Android app window is now
0.50.2 back to 0.49.7; the 0.49.6 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.1 AI access, fixes

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0501-ai-access-fixes). The Android app window is now
0.50.1 back to 0.49.6; the 0.49.5 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.50.0 AI access: files and recordings

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0500-ai-access-files-and-recordings). The Android app window is now
0.50.0 back to 0.49.5; the 0.49.4 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.7 AI access

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0497-ai-access). The Android app window is now
0.49.7 back to 0.49.4; the 0.49.3 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.6 Apps

No database upgrade. On an iPhone, install the new app from the release's files
([iPhone app](IOS.md)); the app of 0.46.0 goes on working. What changed is in the
[changelog](../CHANGELOG.md#0496-apps). The Android app window is now
0.49.6 back to 0.49.3; the 0.49.2 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.5 Black page in Admin

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0495-black-page-in-admin). The Android app window is now
0.49.5 back to 0.49.2; the 0.49.1 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.4 German and wording

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0494-german-and-wording). The Android app window is now
0.49.4 back to 0.49.1; the 0.49.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.3 People, administration, backups and AI access

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0493-people-administration-backups-and-ai-access). The Android app window is now
0.49.3 back to 0.49.0; the 0.48.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.2 Calendar and ToDo

One database upgrade (step 44), run at start: all-day events keep the time
zone they were written in, taken from their owner's **Time zone** under
Settings › Profile. All-day events made before by a person who has none saved,
or in another time zone than the one saved at the upgrade, go on by each
viewer's zone until their dates are saved again. The
first minute after the start prepares every coming reminder once more; with
many thousand events, notifications wait for it. What changed is in the
[changelog](../CHANGELOG.md#0492-calendar-and-todo). The Android app
window is now 0.49.2 back to 0.48.0; the 0.47.5 app leaves it. The minimum app stays
0.39.2 ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.1 Mail

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0491-mail). The Android app window is now
0.49.1 back to 0.47.5; the 0.47.4 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.49.0 Security

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0490-security). The Android app window is now
0.49.0 back to 0.47.4; the 0.47.3 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.48.0 Help

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0480-help). The image is about 50 MB larger: Help's
pictures in every look of the app, in English and German. The Android app
window is now 0.48.0 back to 0.47.3; the 0.47.2 app leaves it. The minimum app
stays 0.39.2 ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.5 Sharing into UniHub

No database upgrade. Sharing to UniHub from other Android apps needs the
0.47.5 Android app; older apps keep working without it. What changed is in the
[changelog](../CHANGELOG.md#0475-sharing-into-unihub). The Android app window is now
0.47.5 back to 0.47.2; the 0.47.1 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.4 Remote images

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0474-remote-images). The Android app window is now
0.47.4 back to 0.47.1; the 0.47.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.3 Reading and quiet hours

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0473-reading-and-quiet-hours). The Android app window is now
0.47.3 back to 0.47.0; the 0.46.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.2 Email links

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0472-email-links). The Android app window is now
0.47.2 back to 0.46.0; the 0.44.2 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.1 Event length

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0471-event-length). The Android app window is now
0.47.1 back to 0.44.2; the 0.44.1 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.47.0 Send delay

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0470-send-delay). The Android app window is now
0.47.0 back to 0.44.1; the 0.44.0 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.46.0 German

No database upgrade. What changed is in the
[changelog](../CHANGELOG.md#0460-german).

- **Language.** Nothing changes for a device until someone picks German in
  Settings › Profile › Language or the device's language is German: the
  default is "Same as this device". A device in neither English nor German
  takes the installation's default, English until an administrator changes
  it under Admin › Server settings ([Languages](LOCALISATION.md)).
- **Android app.** Update it for its German screens and notification
  channels; the earlier apps keep working. The app window is now 0.46.0 back
  to 0.44.0; the 0.43.0 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **iPhone app.** Update it for its German screens and Settings page
  ([iPhone app](IOS.md#language)).

## 0.44.2

No database upgrade and nothing to do. What changed is in the
[changelog](../CHANGELOG.md#0442). The Android app window is now 0.44.2 back
to 0.43.0; the 0.42.1 app leaves it. The minimum app stays 0.39.2
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.44.1

No database upgrade. What changed is in the
[changelog](../CHANGELOG.md#0441).

- **Chat after a session ended.** A browser whose session ended without a
  sign-out (it expired, or a password was changed) deletes its chat messages
  and keys when it next starts. Signing in again asks for the chat
  passphrase or an approval from another device and loads the history from
  the archive; messages it had not sent yet are lost
  ([Chat](CHAT.md)).
- **Reverse proxy with a sign-in of its own.** It must not answer
  `/api/start` with its own 401 while the UniHub session is valid
  ([Installation](INSTALLATION.md)).
- **Android and iPhone apps.** No update needed. The Android app window is
  now 0.44.1 back to 0.42.1; the 0.42.0 app leaves it. The minimum app stays
  0.39.2 ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.44.0 iPhone app

No database upgrade. What changed is in the
[changelog](../CHANGELOG.md#0440-iphone-app).

- **iPhone app.** Its own features (the Face ID lock, black screenshots,
  contacts on the iPhone, the widgets) need the server on 0.44.0 or later;
  an app connected to an older server works as a browser and says so
  ([iPhone app](IOS.md#browser-mode-and-app-mode)). Installing it is in
  [iPhone app](IOS.md#install-with-sideloadly).
- **Android app.** Update it for the lock fix and for notifications that
  open without a reload; the earlier apps keep working. The app window is now 0.44.0 back to 0.42.0; the 0.41.1 app leaves
  it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.43.0 AI access

One database upgrade (step 43), run at start. What changed is in the
[changelog](../CHANGELOG.md#0430-ai-access).

- **AI access is off by default.** Nothing changes until an administrator
  turns it on in Admin › Policies ([AI access](AI_ACCESS.md)).
- **Reverse proxy.** A proxy that forwards only chosen paths, or answers
  `/.well-known/` itself, must also pass `/.well-known/oauth-*` and `/api/mcp`
  to UniHub before AI access is turned on
  ([AI access](AI_ACCESS.md#reverse-proxy)). One that forwards everything
  needs no change.
- **Android app.** No update needed. The app window is now 0.43.0 back to
  0.41.1; the 0.41.0 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.42.1 Calendar collaboration and the ToDo board

One database upgrade (step 42), run at start. What changed is in the
[changelog](../CHANGELOG.md#0421).

- **Group calendars.** The upgrade raises the group's own share on every group
  calendar with ToDos (all group calendars made before 0.42.1) from "Can add
  subtasks" to "Can edit", which also lets members change and delete its
  events. Where a group should keep "Can add subtasks", a manager lowers it
  again in the calendar's sharing.
- **Android app.** No update needed. The app window is now 0.42.1 back to
  0.41.0; the 0.40.32 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.42.0 Backups

One database upgrade (step 41), run at start. What changed is in the
[changelog](../CHANGELOG.md#0420); how backups work is in [Backups and data
recovery](DATA_RECOVERY.md).

- **Before you upgrade, download any personal backup you still want**
  (Settings › Backup and restore in 0.41). 0.42 cannot restore a personal
  backup, and no later release will. The upgrade deletes no file: the old
  archives stay in `/app/uploads/backups` until an administrator chooses
  Admin › Backups › **Remove old personal backups…**, which deletes the files
  the old backups recorded and nothing else. 0.41 shows a personal backup's
  recovery password only once, on its first Download, and the upgrade drops
  the stored passwords: a file whose password was never shown and saved
  cannot be opened afterwards, even when copied from that folder. One made by
  0.28 or later whose password you saved opens in 7-Zip; its `Mail`,
  `Contacts` and `Calendars` folders hold ordinary `.eml`, `.vcf` and `.ics`
  files. The five backup rules (`backup.create`,
  `backup.restore`, `backup.delete`, `backup.download_mail`,
  `backup.server_retention_days`) are removed; if one was set, the rules
  notice shows once.
- **Backups switch on.** The daily backup is on unless the daily run was off
  in 0.41's saved settings (saving Admin › Instance backup with the daily run
  off kept it off). Unless a scheduled run already started since
  the last daily time (03:30 UTC unless set), the first one starts about a
  minute after the first start of 0.42, before anyone has saved the key.
  Without `INSTANCE_BACKUP_DIR` it writes to `/app/uploads/instance-backups`
  and keeps 14, so the uploads volume needs room for 14 backups beside the
  data; a run that would leave less than 1 GiB free, or 5 % of the disk if
  that is more, is refused and shown. Lower the number kept on Admin › Backups if needed. Backups stay off,
  and the page says why, when `/app/uploads` is not a mounted volume.
- **Save the backup key.** Without `INSTANCE_BACKUP_KEY` the server makes a
  key at the first start of 0.42; Admin › Backups and the bell ask an
  administrator to save it. An installation that set `INSTANCE_BACKUP_DIR` and
  `INSTANCE_BACKUP_KEY` keeps its folder, its key and its backups.
- **A backup no longer holds the Sync-mode mail the providers still hold.**
  After a restore it downloads again from the providers. To keep it in
  backups, switch on **Include synced mail** on Admin › Backups. Download-mode
  mail is always in.
- **Variables.** `BACKUP_MASTER_KEY` is no longer used: it sealed the
  passwords of personal backups. Remove `UNIHUB_BACKUP_MASTER_KEY` from `.env`,
  or the variable from the TrueNAS form, when convenient. `BACKUP_ARCHIVES_ROOT`,
  if you set it, still names the folder of the old personal backups: keep it
  until they are removed. `INSTANCE_BACKUP_DIR` and `INSTANCE_BACKUP_KEY` are
  optional now.
- **Large downloads through the reverse proxy.** Backups and exports download
  through `/api/files/tickets/`; a proxy that buffers responses stops a
  download of several GB. Nginx Proxy Manager needs the location in
  [Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address).
- **Restoring.** A new installation's first administrator restores a backup
  from its backup folder after signing in; the server then exits and the
  container's restart policy starts it again (Compose's
  `restart: unless-stopped`). The command in the image stays. A backup made by
  0.28 to 0.41 needs the old installation's `ENCRYPTION_KEY`: give it to the new
  installation **before** restoring, from the first-run page or by command.
  Switched afterwards, backups stay off until **Replace the key…**. A backup
  made by 0.42 carries that key itself.
- **A new rule, `data.export`** ([Export my data](DATA_EXPORT.md)), is allowed
  by default; set it on Admin › Policies to restrict exports.
- **Clients of the API.** `/api/backup/*`, the mail account's backup export and
  `/api/admin/users/:id/backups` are gone; an administrator lists and deletes
  a person's exports under `/api/admin/users/:id/exports`. Download tickets of
  the kind `backup-archive` are still accepted, for exports, until the next
  release.
- **Android app.** No update needed. The app window is now 0.42.0 back to
  0.40.32; the 0.40.31 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.41.1 Documentation

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0411).

- **Android app.** No update needed. The app window is now 0.41.1 back to
  0.40.31; the 0.40.30 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.41.0 Security and logs

One database upgrade, run at start; personal backups stay at data schema 10.
What changed is in the [changelog](../CHANGELOG.md#0410) and
[Security and logs](SECURITY_AND_LOGS.md).

- **Log collectors.** If a log collector or saved search reads the request id
  from UniHub's log lines, change `requestId` to `request_id`: from 0.41.0 the
  server's lines name it so, in the text format and with
  `UNIHUB_LOG_FORMAT=json`. The `requestId` in a server error's answer and the
  `X-Request-Id` header stay.
- **Android app.** No update needed. The app window is now 0.41.0 back to
  0.40.30; the 0.40.29 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.32 Download mode marked experimental

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04032).

- **Android app.** No update needed. The app window is now 0.40.32 back to
  0.40.29; the 0.40.28 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.31 Two small fixes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04031).

- **Android app.** No update needed. The app window is now 0.40.31 back to
  0.40.28; the 0.40.27 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.30 Calendar and ToDo fixes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04030).

- **Android app.** No update needed. The app window is now 0.40.30 back to
  0.40.27; the 0.40.26 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.29 Android app fixes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04029).

- **Android app.** Update it to get the fixes (the app offers the update
  itself). Older apps keep working: the app window is now 0.40.29 back to
  0.40.26; the 0.40.25 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.28 Mail folders, compose and chat

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04028).

- **Android app.** No update needed. The app window is now 0.40.28 back to
  0.40.25; the 0.40.24 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.27 Mail without the constant loading line

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04027).

- **Android app.** No update needed. The app window is now 0.40.27 back to
  0.40.24; the 0.40.23 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.26 Mail and Calendar open on what UniHub already has

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04026).

- **Android app.** No update needed. The app window is now 0.40.26 back to
  0.40.23; the 0.40.22 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.25 A faster inbox in large mailboxes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04025).

- **Android app.** No update needed. The app window is now 0.40.25 back to
  0.40.22; the 0.40.21 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.24 Calendar days in your own time zone

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04024).

- **Android app.** No update needed. The app window is now 0.40.24 back to
  0.40.21; the 0.40.20 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.23 Mail folders, moved and renamed

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04023).

- **Android app.** No update needed. The app window is now 0.40.23 back to
  0.40.20; the 0.40.19 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.22 Mail subfolders, shown

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04022).

- **Android app.** No update needed. The app window is now 0.40.22 back to
  0.40.19; the 0.40.18 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.21 Calendars of an account

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04021).

- **Android app.** No update needed. The app window is now 0.40.21 back to
  0.40.18; the 0.40.17 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.20 Strips in Calendar's week

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04020).

- **Android app.** No update needed. The app window is now 0.40.20 back to
  0.40.17; the 0.40.16 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.19 The week with hours

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04019).

- **Android app.** No update needed. The app window is now 0.40.19 back to
  0.40.16; the 0.40.15 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.18 Pins and the directory

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04018).

- **Company directory.** A new policy, "Company directory shows", defaults to the
  whole organisation, so nothing changes until an administrator sets it
  (Admin › Policies).
- **Android app.** No update needed. The app window is now 0.40.18 back to
  0.40.15; the 0.40.14 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.17 ToDo states

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04017).

- **Android app.** No update needed. The app window is now 0.40.17 back to
  0.40.14; the 0.40.13 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.16 The look

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04016).

- **Calendar** gets two account settings for what it shows when you come back
  to it; by default it moves to today after 15 minutes away
  (Settings › Calendar).
- **Android app.** No update needed. The app window is now 0.40.16 back to
  0.40.13; the 0.40.12 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.15 Fixes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04015).

- **Android app.** No update needed. The app window is now 0.40.15 back to
  0.40.12; the 0.40.11 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.14 Post-quantum chat and calls

**Make a database backup first**, as before every upgrade. Update the image
as usual; nothing else changes on the server: no new environment variable,
port, volume or container. One automatic database upgrade runs at the first
start: **step 39** adds columns to the chat tables and to
`instance_backups` and changes no existing row. Going back to 0.40.13 means
restoring that backup: 0.40.13 does not know step 39 and refuses to start.
Personal backups stay at data schema 10. What changed is in the
[changelog](../CHANGELOG.md#04014); how it works is in
[Chat](CHAT.md#the-change-to-post-quantum-encryption).

What people do:

- **Reload or reopen UniHub on every device after the update**: each
  browser tab left open since before, and the Android app. A page from
  before cannot send once its person has entered the passphrase elsewhere
  (the message shows the browser's error text until the reload, and
  nothing is lost), and in a group call it hears nothing and is not heard,
  without a word to anyone.
- **Everyone enters their chat passphrase**, the next time they open
  Chat, on any one of their devices. Until then their Chat sends nothing.
  Tell people before you update, so the prompt is expected. Their other
  devices then ask for it once more, with "Not now", and only the
  passphrase gives those devices the earlier messages back, not an
  approval: tell people to enter it on each device they keep, so that
  losing one device loses nothing. Someone who
  forgot the passphrase chooses "I forgot it" on a device that shows the
  prompt and holds their chats, and sets a new one with the account
  password.
- **Everyone opens UniHub on each of their devices within 30 days**: a
  browser tab or the Android app, signed in, is enough; the app itself
  needs no update. A chat with a device that has not opened UniHub since
  the update keeps the earlier encryption for new messages during those 30
  days. After them, such a device is left out of its chats until it opens
  UniHub, and its person cannot read what was sent meanwhile
  ([what exactly is lost](CHAT.md#the-change-to-post-quantum-encryption)).
  The 30 days start when the update first starts.

What an administrator does:

1. Update the image.
2. Watch **Server settings › Chat encryption**: it lists who has not
   entered their passphrase yet and how many chats have not switched.
3. If you use the instance backup: once everyone has finished, run **Back
   up now** on the Instance backup page and remove the older backups the
   page marks ("Holds chat history under the old encryption"). They would
   also leave by themselves as newer backups replace them. A deactivated
   person with a chat account never finishes, so while one exists the card
   does not reach "Everyone has finished", and while their earlier messages
   are still under the old encryption, every new backup is marked:
   activate them until they have entered their passphrase, or delete them,
   which deletes their chat history with the rest of their data. Otherwise
   remove the older backups once every active person has finished, and
   leave the offer alone after later runs: each press removes every older
   backup.
4. Delete your own copies from before: off-site copies of `.uhib` files,
   storage snapshots of the backup folder and the database volume, database
   dumps made by hand. UniHub cannot reach those
   ([Data recovery](DATA_RECOVERY.md#chat-history-in-instance-backups-from-before-04014)).
5. Optional, for the connection between browsers and your server: let the
   reverse proxy offer the hybrid key exchange `X25519MLKEM768`
   ([Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address)).

Also:

- **Chat notifications no longer show the message's text**, only who it is
  from or "New message". A person whose setting was "Sender and message"
  now gets the sender.
- **Calls** work between devices that have loaded the new version. A call
  with a tab left open since before the update ends at once, and the
  updated device says "<name> needs to reload UniHub before you can call.";
  reloading that tab is enough. In a group call nobody is told: that tab
  hears nothing and is not heard.
- **Restoring an instance backup from before the update** works; people
  then enter their passphrase once more, and the 30 days start again.
- **Android app.** No update needed. The app window is now 0.40.14 back to
  0.40.11; the 0.40.10 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.13 Server efficiency

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04013).

- **Old mail job rows.** A minute after the first start, UniHub deletes the
  finished mail background jobs older versions kept for 7 days: a few minutes
  of database work on a large installation. The database file does not shrink
  by itself; the freed space is reused.
- **Android app.** No update needed. The app window is now 0.40.13 back to
  0.40.10; the 0.40.9 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.12 Security fixes

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 38** adds the empty column
`users.two_factor_last_step`, so an authenticator code works only once; it
changes no existing row. Going back to 0.40.11 means restoring that backup:
0.40.11 does not know step 38 and refuses to start. Personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04012).

- **Android app.** No update needed. The app window is now 0.40.12 back to
  0.40.9; the 0.40.8 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.11 Security fixes

No database upgrade; personal backups stay at data schema 10. What changed is
in the [changelog](../CHANGELOG.md#04011).

- **Keys of at least 32 characters.** UniHub no longer starts with a
  `JWT_SECRET` shorter than 32 characters. Replace a short one with
  `openssl rand -hex 32` before upgrading; everyone signs in again, nothing
  else is lost. A short `ENCRYPTION_KEY` or `BACKUP_MASTER_KEY` keeps working
  on an existing installation, with a warning in the server log and in Server
  settings. Do not just replace them: stored mail and calendar passwords and
  old backups depend on them. Change `ENCRYPTION_KEY` as described in
  [Changing the encryption key](INSTALLATION.md#changing-the-encryption-key).
  A new installation refuses all three when they are short.
- **Android app.** Install 0.40.11's app when it is offered: it has two
  security fixes (the file picker and "Open in app" links). The app window is
  now 0.40.11 back to 0.40.8; the 0.40.7 app leaves it. The minimum app stays
  0.39.2 ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.10 Security fixes

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#04010).

- **npm in the container.** The image no longer contains npm, npx or other
  package managers. If a script of yours runs `npm` inside the UniHub
  container, run it in a separate Node.js image instead.
- **Android app.** No update needed. The app window is now 0.40.10 back to
  0.40.7; the 0.40.6 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.9 MariaDB 13.1

No database upgrade by UniHub and nothing you have to do; personal backups
stay at data schema 10. What changed is in the [changelog](../CHANGELOG.md#0409).

- **MariaDB.** `docker-compose.yml` now installs `mariadb:13.1`, the version
  the TrueNAS catalog app uses; UniHub's checks run on 13.1 and on 11.8. An
  existing installation keeps the MariaDB in its own Compose file, and 11.8
  stays supported.
- **Moving an existing database from 11.8 to 13.1** is optional and one-way:
  MariaDB cannot move a data directory back, and an instance backup made on
  13.1 does not load into 11.8. Take a consistent backup of the database and
  the uploads first, stop the stack cleanly (`docker compose stop -t 120`,
  so MariaDB has time to shut down), then change `image: mariadb:11.8` to
  `mariadb:13.1` and start the stack with `docker compose up -d`;
  `MARIADB_AUTO_UPGRADE` updates the system tables on the first start.
  UniHub's checks do not cover this move itself.
- **A new copy of `docker-compose.yml`** (from `git pull` or a fresh
  download) says `mariadb:13.1` and moves an 11.8 database on its next
  start. To stay on 11.8, set `image: mariadb:11.8` back in your copy before
  `docker compose up -d`.
- **Android app.** No update needed. The app window is now 0.40.9 back to
  0.40.6; the 0.40.5 app leaves it. The minimum app stays 0.39.2
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.8 Android app built with current tools

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0408).

- **Android app.** No update needed; the 0.40.8 app installs over an older one
  as usual. The app window is now 0.40.8 back to 0.40.5; the 0.40.4 app leaves
  it. The minimum app stays 0.39.2, below the oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.7 Updated building blocks

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0407).

- **Android app.** No update needed. The app window is now 0.40.7 back to
  0.40.4; the 0.40.3 app leaves it. The minimum app stays 0.39.2, below the
  oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.6 Mail without the long waits

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0406).

- **Android app.** No update needed. The app window is now 0.40.6 back to
  0.40.3; the 0.40.2 app leaves it. The minimum app stays 0.39.2, below the
  oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.5 Sections open at once

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0405).

- **Last view on the device.** The copy kept for offline reading is stored
  anew, one record per list. The copy from before the update is not read and
  is removed, so the first start after the update waits for the server once.
- **Android app.** No update needed: the change is in the server's pages, and
  every app in the window gets it. The app window is now 0.40.5 back to
  0.40.2; the 0.40.1 app leaves it. The minimum app stays 0.39.2, below the
  oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.4 Fixes for moving things

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0404).

- **Android app.** No update needed: the fixes are in the server's pages, and
  every app in the window gets them. The app window is now 0.40.4 back to
  0.40.1; the 0.40.0 app leaves it. The minimum app stays 0.39.2, below the
  oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.3 Moving things

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. What changed is in the [changelog](../CHANGELOG.md#0403).

- **Android app.** Update to the 0.40.3 app (offered under Settings →
  Offline reading → App) for the tick when a swiped mail row starts to count;
  older apps swipe the same, without the tick. The app window is now 0.40.3
  back to 0.40.0; the 0.39.3 app leaves it. The minimum app stays 0.39.2,
  below the oldest app in the window
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.2 A smaller, cleaner codebase

No database upgrade; personal backups stay at data schema 10. What changed is
in the [changelog](../CHANGELOG.md#0402).

- **Android app.** Apps older than 0.39.2 are no longer supported: update
  them from the server's app download. Until then an app from 0.24.3 to
  0.25.1 shows its UniHub contacts empty on the phone; nothing is lost on the
  server. The app window is now 0.40.2 back to 0.39.3; the 0.39.2 app
  leaves it ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **Operators.** Nothing to do, unless you still use `mail-rollout.js`: it
  is gone. An account it left on hold is released when its owner turns the
  Mail module off and on again, or reconnects the account.

## 0.40.1 Notifications show what you chose

No database upgrade and nothing to do on the server; personal backups stay at
data schema 10. With the app lock on, notifications now show what each
person's detail setting allows
([App lock](APP_LOCK.md#while-unihub-is-locked)). What changed is in the
[changelog](../CHANGELOG.md#0401).

- **Android app.** Update to the 0.40.1 app (offered under Settings →
  Offline reading → App) for the notification change on the phone. Older
  apps keep showing only the generic text ("New Email", "Incoming call")
  while their app lock is on. The app window is now 0.40.1 back to 0.39.2;
  the 0.39.1 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.40.0 The new look

No database upgrade and nothing to do; personal backups stay at data schema
10. Settings has new sections: Install and App (version, change server) are
now under Settings → Offline reading, and an old `?section=general` address
opens Pages and modules. Older notes below that point to Settings → General
or Settings → Modules mean these sections. What changed is in the
[changelog](../CHANGELOG.md#0400).

- **Android app.** No update needed. The app window is now 0.40.0 back to
  0.39.1; the 0.39.0 app leaves it.

## 0.39.3 S/MIME encryption

No database upgrade and nothing to do; S/MIME stays experimental. Personal backups stay at data schema
10. Encrypted mail that arrived before opens once its certificate is
installed ([S/MIME](SMIME.md#encryption)). Mail locked under 0.39.2 for an
account whose certificate is already installed opens the next time it is
read, or at the next certificate install; until then search and previews
miss it. What changed is in the
[changelog](../CHANGELOG.md#0393).

- **Android app.** No update needed. The app window is now 0.39.3 back to
  0.39.0; the 0.38.2 app leaves it.

## 0.39.2 S/MIME signing

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 37** adds the tables
`smime_certificates` and `smime_peer_certificates` and three empty columns
for a message's S/MIME state to `emails`; it changes no existing row. Going
back to 0.39.1 means restoring that backup: 0.39.1 does not know step 37 and
refuses to start ("Database upgrade history is unknown or out of order").
Personal backups move to **data schema 10**: 0.39.1 and older refuse a backup
made by 0.39.2, which still reads every older one
([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).
Nothing else is required: the image brings the `openssl` command S/MIME
uses, S/MIME is experimental, and nothing signs until certificates are installed
([S/MIME](SMIME.md)). What changed is in the
[changelog](../CHANGELOG.md#0392).

- **Android app.** No update needed. The app window is now 0.39.2 back to
  0.38.2; the 0.38.1 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.39.1 Team tasks

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 36** adds who a task or
subtask is given to and by whom to `calendar_events` and
`calendar_event_subtasks`, and a subtask's In progress and due day. It
changes no existing row; MariaDB copies those two tables once. Going back to
0.39.0 means restoring that backup: 0.39.0 does not know step 36 and refuses
to start ("Database upgrade history is unknown or out of order"). Personal
backups move to **data schema 9**: 0.39.0 and older refuse a backup made by
0.39.1, which still reads every older one
([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).
What changed is in the [changelog](../CHANGELOG.md#0391).

- **Android app.** No update needed. The app window is now 0.39.1 back to
  0.38.1; the 0.38.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.39.0 Server mail

No database upgrade and nothing to do. Server mail stays off until the owner
sets it up in Server settings › Server mail, and the password reset by email
until an administrator allows it in Policies; no environment variable is
needed ([Server mail](SERVER_MAIL.md)). What changed is in the
[changelog](../CHANGELOG.md#0390).

- **Android app.** No update needed. The app window is now 0.39.0 back to
  0.38.0; the 0.37.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.38.2 Exchange on-premises

No database upgrade and nothing to do. Exchange on-premises calendars are
experimental and are turned on per mail account
([Exchange on-premises](EXCHANGE.md)). What changed is in the
[changelog](../CHANGELOG.md#0382).

- **Android app.** No update needed. The app window is now 0.38.2 back to
  0.37.0; the 0.36.1 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.38.1 Google sign-in

No database upgrade and nothing to do. Google sign-in is experimental and
stays off until an administrator enters the server's OAuth client
([Setting up Google sign-in](GOOGLE_SETUP.md)). What changed is in the
[changelog](../CHANGELOG.md#0381).

- **Android app.** No update needed. The app window is now 0.38.1 back to
  0.36.1; the 0.36.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.38.0 Office 365

No database upgrade and nothing to do. Microsoft 365 sign-in is experimental
and stays off until
an administrator enters an app registration
([Setting up Microsoft 365 sign-in](MICROSOFT_365_SETUP.md)). What changed is
in the [changelog](../CHANGELOG.md#0380).

- **Android app.** No update needed. The app window is now 0.38.0 back to
  0.36.0; the 0.35.1 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.37.0 Loading

No database upgrade. What changed is in the
[changelog](../CHANGELOG.md#0370).

- **Browsers.** Chat's encryption runs in a module worker, so Chat needs
  Firefox 114 or later (before: 102). Firefox 102 to 113 keep everything else;
  Chat says its encryption stopped. Chrome, Edge and Safari are unchanged.
- **Android app.** No update needed. The app window is now 0.37.0 back to
  0.35.1; the 0.35.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.36.1 Fixes

No database upgrade and nothing to do. The fixes are in the
[changelog](../CHANGELOG.md#0361). The Android app window is now 0.36.1 back
to 0.35.0; the 0.34.0 app leaves it
([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.36.0 Group calls

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 35** adds the empty table
`chat_call_members` (the people of a group chat's call). It takes moments.
Going back to 0.35.x means restoring that backup: 0.35.x does not know step
35 and refuses to start ("Database upgrade history is unknown or out of
order").

- **The reverse proxy must pass WebSockets.** The relay for calls was
  removed, so UniHub's own web connection is now the only way a call's
  sound crosses networks, and a group call always goes that way. Server
  settings › Calls says "Calls between networks: working" once the proxy
  passes them; what each proxy needs is in
  [0.35.1](#0351-calls-between-networks).
- **Remove the relay's settings.** The image no longer contains coturn and
  no longer exposes ports 3478 and 49160 to 49200. Remove `UNIHUB_TURN_*`
  from `.env` and the `TURN_*` lines, `TURN_SECRET_FILE` included, and the
  three relay port lines from your Compose file, then close or stop
  forwarding ports 3478 and 49160 to 49200 on the router and firewall.
  Delete the relay's secret file only together with `TURN_SECRET_FILE` or
  after it: an instance backup does not run while a configured secret file
  cannot be read. While one of `TURN_SECRET`, `TURN_SECRET_FILE`,
  `TURN_URLS` or `TURN_EXTERNAL_IP` is still set, UniHub starts normally,
  the log says so once per start and Server settings › Calls shows "Relay
  for calls: removed".
- **Calls that went through the relay** over UDP now go over the web
  connection (TCP), which can stall where a poor mobile link drops packets.
- **Android app.** Apps of 0.35.0 and later ring for group calls and answer
  them; starting or joining one from the app needs the 0.36.0 app (offered
  under Settings → General → App). An older app says "Update the UniHub app
  to start group calls." The app window is now 0.36.0 back to 0.34.0; the
  0.33.0 app leaves it ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.35.1 Calls between networks

No database upgrade runs, and there is no new port or variable. Going back
to 0.35.0 needs no restore.

- **The reverse proxy must pass WebSockets** for `/api/`. When two devices
  cannot connect directly, each opens a WebSocket to UniHub
  (`/api/chat/calls/<id>/media`) and the call's sound goes through it,
  encrypted on the devices. A proxy that does not pass WebSockets leaves
  such calls to connect directly (in 0.35.1 also through a configured
  relay), or to end with "The call could not go through UniHub: the
  reverse proxy in front of it does not pass WebSockets."
  - **Nginx Proxy Manager:** switch on "Websockets Support" on UniHub's
    proxy host. It is off by default.
  - **Nginx:** in the `location` that proxies to UniHub:

        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

  - **Caddy, Traefik and Cloudflare** pass WebSockets without a setting.

  The server pings each socket every 25 seconds, so a proxy's usual idle
  timeout of a minute or more keeps it open. UniHub's own Nginx inside the
  image already passes them.
- **Check it.** Server settings › Calls says "Calls between networks:
  working" once the proxy passes WebSockets. Until then it says "blocked by
  the reverse proxy": "The reverse proxy in front of UniHub does not pass
  WebSockets, so calls between networks connect only directly." (In 0.35.1
  it went on "or through a configured relay".) The check runs in your own
  browser, through the same proxy; load the page again after changing the proxy. "could not be
  checked" says "This browser could not complete UniHub's check. Load the
  page again to check once more; if it stays so, check that Chat is on for
  you."
- **The relay for calls stayed optional** in 0.35.1: an installation that
  set it up kept it, and one without it needed nothing for calls between
  networks. 0.36.0 removed it ([above](#0360-group-calls)).
- **Android app.** Calls through UniHub need no new app: the app's call
  screen runs the server's page. The 0.35.1 app (offered under Settings →
  General → App) adds only the fix for calling someone at the moment they
  call you. The app window is now 0.35.1 back to 0.33.0; the 0.32.0 app
  leaves it ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **Browsers.** A browser without WebCodecs audio (Firefox on Android,
  Safari before 26) still calls directly only; the call says so when it
  cannot connect.

## 0.35.0 Calls

0.36.0 removed the relay for calls ([above](#0360-group-calls)); the relay
steps below are what 0.35.x needed.

**Make a database backup first**, as before every upgrade. Two automatic
database upgrades run at the first start: **step 33** adds to
`chat_devices` when each chat device joined Chat and the state of an open
approval, and marks every existing chat device as joined; **step 34** adds
the tables `chat_calls` and `chat_call_signals`, empty, and lets a chat
entry have no group (a call's line in the chat). They take moments, not
minutes. Going back to 0.34.x means restoring that backup: 0.34.x does not
know steps 33 and 34 and refuses to start ("Database upgrade history is
unknown or out of order"). Personal backups stay **data schema 8** and
still carry no chats; the instance backup carries calls as it carries
chats ([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).

- **A new device waits for Chat.** Devices that were in Chat before the
  upgrade stay in their chats. A phone or browser signed in afterwards gets
  nothing of Chat until its person enters the chat passphrase on it or
  approves it on another of their devices. Tell people to keep one device
  in Chat, or the passphrase, before they sign in somewhere new
  ([Chat](CHAT.md#devices)).
- **A colleague must set Chat up before they can be written to.** Someone
  who never opened Chat or never chose a passphrase cannot be written to or
  called until they have; their chat says "<name> has not set up Chat yet."
- **The relay for calls is optional.** Without it, calls connect only where
  the two devices reach each other directly: the same network, an office or
  a VPN. For calls between different networks, set `TURN_URLS` and
  `TURN_SECRET` (or `TURN_SECRET_FILE`), and `TURN_EXTERNAL_IP` (Docker's
  network is behind NAT, also on a server with a public address);
  publish and forward 3478 UDP and TCP and 49160 to 49200 UDP to the
  server (the 0.35.0 installation guide had the steps; 0.36.0 removed the
  relay, [above](#0360-group-calls)). Nothing runs and no port opens until
  the secret is set.
- **Compose.** The relay's three `ports:` lines in `docker-compose.yml` are
  commented out; uncomment them when you switch the relay on. Copy the four
  `UNIHUB_TURN_*` lines from `.env.example` into `.env` to set it.
- **TrueNAS.** The catalogue app gets the relay's fields and ports in an
  update after this release. Until then calls there connect only where the
  devices reach each other directly ([TrueNAS](TRUENAS_INSTALLER.md)).
- **Reverse proxy.** Nothing new: a call's set-up uses the ordinary API and
  the live update stream, and its sound does not pass through the proxy.
  Only if your proxy sets its own `Permissions-Policy` must it allow
  `autoplay=(self)` and `microphone=(self)`, as UniHub's own header does, or
  a call cannot ring or be heard.
- **Android app.** Calls that ring while the app is closed or the phone is
  locked need the 0.35.0 app (offered under Settings → General → App) on
  Android 11 or later. Older apps ring only while they are open and say so
  under Settings › Chat. The app window is now 0.35.0 back to 0.32.0; the
  0.31.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **Browsers.** A call needs a browser with WebRTC and the microphone,
  which the browser asks for at the first call.
- **API clients.** The new routes are under `/api/chat/calls` and
  `/api/chat/devices/`. A chat route answers `403 CHAT_DEVICE_WAITING` to a
  device that has not joined Chat; a device in `GET /api/devices` carries
  `chat_waiting`; the lock report (`PUT /api/devices/current/lock`) can
  carry `calls: true`.

## 0.34.0 Group chats

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 32** adds the table
`chat_attachments`, empty, and new columns to two chat tables (a group
chat's name and retention, each person's notification choice per chat). It
changes no existing row and takes moments, not minutes. Going back to
0.33.x means restoring that backup: 0.33.x does not know step 32 and
refuses to start ("Database upgrade history is unknown or out of order").
Personal backups stay **data schema 8** and still carry no chats; the
instance backup gains the file root `chat` for chat files.

- **Reverse proxy.** A file sent in a chat is one upload of up to 100 MB. A
  proxy in front of UniHub must allow request bodies of at least 101 MB on
  `/api/chat/conversations/<id>/attachments`, or larger chat files fail,
  and should pass them on unbuffered so the progress shown while sending is
  right
  ([Installation](INSTALLATION.md#1-prepare-your-server-and-browser-address)
  has the two lines for Nginx Proxy Manager). UniHub's own Nginx needs no
  change.
- **Android app.** Open with and Share for a chat file need the 0.34.0 app;
  an older app keeps working and saves chat files to Downloads. The app
  window is now 0.34.0 back to 0.31.0; the 0.30.3 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.33.0 Chat

**Make a database backup first**, as before every upgrade. One automatic
database upgrade runs at the first start: **step 31** adds Chat's nine
tables, empty. It changes no existing table or row and takes moments, not
minutes. Going back to 0.32.x means restoring that backup: 0.32.x does not
know step 31 and refuses to start ("Database upgrade history is unknown or
out of order"). Personal backups stay **data schema 8** and carry no chats;
the instance backup carries them as ciphertext
([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).

- **Chat is on for everyone after the upgrade.** Everyone sees the Chat page,
  and anyone who has opened UniHub since the upgrade can be written to. To
  keep Chat off for everyone or for some groups, an administrator sets
  **Chat** to not allowed under Admin → Policies → Modules and pages right
  after the first start; nothing is deleted, and allowing it later brings it
  back. Presence and read receipts are each person's choice until an
  administrator locks them there too ([Chat](CHAT.md#presence-and-read-receipts)).
- **Each person chooses a chat passphrase** the first time they open Chat.
  Tell people that nobody, an administrator included, can restore their
  chats without it or without another of their signed-in devices: there is
  no recovery key ([Chat](CHAT.md#history-and-the-passphrase)).
- **Android app.** Message text in chat notifications, screenshots blocked
  while Chat is open, and Chat under the app lock need the 0.33.0 app
  (offered under Settings → General → App). Older apps keep working with
  Chat but show "New message" without text, do not block screenshots in
  Chat and cannot lock Chat; where an administrator requires the app lock on
  Chat, update the app first ([App lock](APP_LOCK.md#limits)).
  The app window is now 0.33.0 back to 0.30.3; the 0.30.2 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **Browsers.** Chat needs WebAssembly: Chrome and Edge 97, Firefox 102,
  Safari 16 or later, with WebAssembly not switched off. Older or locked-down
  browsers keep everything else; the Chat page says it cannot start there.
- **Reverse proxy.** Nothing to change. Chat uses ordinary requests and the
  existing live update stream (`/api/events`), which must stay unbuffered
  as before; there is no WebSocket. Only if your proxy sets its own
  `Content-Security-Policy` must its `script-src` also allow
  `'wasm-unsafe-eval'`, as UniHub's own header now does
  ([Architecture](ARCHITECTURE.md#runtime-topology)).
- **The image.** Nothing to do with the published image. Building the image
  yourself now also builds Chat's encryption module in a Rust stage of the
  Dockerfile, a few minutes longer, with no setting to change.
- **API clients.** The new routes are under `/api/chat/`. A device in
  `GET /api/devices` carries `chat`; `default_start_page` can be `chat`, and
  the app lock's areas can include `chat`.
- **No new configuration.** No environment variable, port, container or
  volume is added.

## 0.32.0 Shared calendars

**Make a database backup first.** One automatic database upgrade runs at the
first start: **step 30** adds what shared, group and organisation calendars,
repeating events, each calendar's bin and each person's reminders need:
three tables (`calendar_series`, `calendar_reminders`, `calendar_views`) and
new columns in `calendar_calendars`, `calendar_events`,
`calendar_event_subtasks`, `calendar_event_attendees`, `bin_items` and
`notification_reminders`, whose key now names the person. It changes no
row's meaning, but MariaDB copies each of those six tables once, and the
server does not answer until it is done. It took about 20 seconds per
100,000 events (19.4 and 19.9 seconds in two runs, with 30,000 subtasks,
20,000 attendees and 50,000 queued reminders) on a NAS with an Intel Xeon
E3-1230 v3 and MariaDB 11.8; the Docker health check's 360-second start
period covers about 1.8 million events on such a machine. A start stopped
part-way runs the step again safely.

Going back to 0.31.x means restoring that backup: 0.31.x does not know step
30 and refuses to start ("Database upgrade history is unknown or out of
order"). Personal backups are now **data schema 8**, which carries repeating
events; 0.31.x and older refuse a backup made by 0.32.0, and 0.32.0 imports
every older one. Shared, group and organisation calendars are in the
instance backup only
([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).

- **Nothing is shared after the upgrade.** Every calendar keeps its owner,
  there are no group or organisation calendars yet, and notifications of
  other people's changes are off until each person switches them on.
  Administrators and the owner have the new permission `calendars.manage`
  (Admin › Calendars) with their role.
- **API clients.** `GET /api/calendar/calendars` and `/api/calendar/events`
  now also return calendars and events others share with the person; a
  script that treats every listed calendar as the person's own checks
  `owner` and `permission` ([Calendar](CALENDAR.md#shared-group-and-organisation-calendars)).
  A `recurrence` value a script wrote into a UniHub event before stays
  ignored: the event stays single, and repeating events are made with
  `repeat`.
- **Android app.** The Calendar and ToDo widgets need the 0.32.0 app (offered
  under Settings → General → App); older apps keep working without them.
  The app window is now 0.32.0 back to 0.30.2; the 0.30.1 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).
- **No new configuration.** No environment variable, port, container or
  volume is added.

## 0.31.0 Shared address books

**Make a database backup first.** One automatic database upgrade runs at the
first start: **step 29** adds the tables of shared address books, their
shares and the company directory, and lets a book own rows in `contacts`,
`contact_values`, `contact_properties`, `contact_photos` and `bin_items`. It
changes no row, but MariaDB copies each of those five tables once, and the
server does not answer until it is done. It took 12 to 14 seconds per
100,000 contact values (with 20,000 contacts, their kept details, photos and
bin items) on a NAS with an Intel Xeon E3-1230 v3 and MariaDB 11.8; the
Docker health check's 360-second start period covers about 2.5 million
values on such a machine. A start stopped part-way runs the step again
safely.

Going back to 0.30.x means restoring that backup: 0.30.x does not know step
29 and refuses to start ("Database upgrade history is unknown or out of
order"). Personal backups stay data schema 7 and never hold shared books or
the directory; the instance backup carries them
([Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior)).

- **Everyone sees the company directory.** After the upgrade, everyone with
  Contacts on finds every active account's name and email under Contacts ›
  Company. An administrator who does not want that for some people turns
  Contacts off for them under Policies. Phone, job title and department
  stay empty until each person fills them in.
- **Android app.** Shared books on the phone and email links need the
  0.31.0 app (offered under Settings → General → App). Older apps keep syncing
  personal contacts and simply show no shared books. The app window is now
  0.31.0 back to 0.30.1; the 0.30.0 app leaves it
  ([Android compatibility](ANDROID_COMPATIBILITY.md#current-window)).

## 0.30.3 Backups off by default

No database upgrade. **Personal backups are off** (Settings → Backup:
creating and restoring), as they are experimental; completed backups stay
downloadable, and everyone sees the rules notice once. An administrator who
wants them turns them back on in Admin → Policies.

**The daily instance backup is off**, also where its destination and key are
set: turn it on in Admin → Instance backup → Change schedule. "Back up now"
and the restore command work as before.

## 0.30.0 Organisation

**Make a database backup first.** Two automatic database upgrades run at the
first start. **Step 27** adds groups and their members, setup links and the
stored sign-in limits, the owner role, the start of a person's two-factor
grace and the record of which rules a person confirmed; it changes no row.
**Step 28** chooses the **owner**: the earliest-created active administrator
(on a new installation, the bootstrap administrator). Both are quick and run
again safely if the first start is stopped part-way. Nobody is signed out.

Going back to 0.29.x means restoring that backup: 0.29.x does not know steps
27 and 28 and refuses to start ("Database upgrade history is unknown or out of
order"). Personal backups stay data schema 7 and never hold groups. An
instance backup carries groups, members and group rules; an instance restore
deletes setup links and stored sign-in attempts (see
[Data recovery](DATA_RECOVERY.md)).

- **Check who became owner.** Server → People shows **Owner** on one
  row. Only the owner makes or removes administrators (also deactivating,
  activating or deleting one, or changing an administrator's password,
  two-factor authentication or setup link) and changes the owner's own
  sign-in; nobody can demote, deactivate or delete the owner. An
  administrator who used to manage other administrators' accounts now asks
  the owner (`403 ADMINS_OWNER_ONLY`). If the wrong person was chosen, that person
  hands ownership to another active administrator on their person page
  (**Hand over ownership**, with their password). The other administrators
  keep every other right.
- **Roles keep their stored names.** "User" is shown as **Member**; the
  database and the API still say `user`. Scripts that read `role` see
  `owner` for one person, and `GET /api/auth/me` adds `permissions` and
  `manages_groups`. A tab opened before the update shows the owner's Server
  pages again after a reload.
- **Nothing gets stricter until an administrator changes a rule.** The new
  policies start at their defaults: two-factor authentication optional,
  12-character passwords, no session limit beyond the 21-day idle rule, every
  module and the Music page allowed, full notification detail, contacts on the
  phone and offline copies allowed. Existing installation rules are now the
  rules of **Everyone** and keep their values; there are no groups yet.
- **Requiring two-factor authentication gives 7 days.** When an administrator
  sets it for Everyone or a group, each person it reaches without two-factor
  authentication gets 7 days from then, with a reminder at every start, then
  can only set it up or sign out until they do. Administrators are included.
  The Policies page shows how many people lack it before saving. A script or
  other API client signed in with a session cookie is such a person: set its
  account up with two-factor authentication first, or require it per group
  and keep that account out of those groups.
- **A session lifetime applies at once.** A limit on the longest time signed
  in also ends existing sessions older than it, at their next request.
- **Sign-in limits survive a restart.** The limits are unchanged (for
  example 10 password checks per account in 10 minutes), but they are now kept
  in the database, so a restart no longer clears them. The counts held before the
  upgrade are lost once, at its restart.
- **New answers.** `403 TWO_FACTOR_REQUIRED` after the grace,
  `400 OWNER_PROTECTED` for an action on the owner, `403 ADMINS_OWNER_ONLY`
  for one on another administrator, `404 GROUP_NOT_FOUND` and
  `403 GROUP_FORBIDDEN` on group routes, and `404 INVITE_INVALID` for a
  setup link that is unknown, used, revoked or expired.
- **No new configuration.** No environment variable, port, container or
  volume is added.
- **Android app.** The 0.30.0 app changes nothing at the device boundary; the
  window is 0.30.0, 0.29.0, 0.28.4 and 0.28.3, so update a phone that still
  has the 0.28.2 app. If an administrator forbids contacts on the phone, every
  app in the window removes UniHub's contacts from the phone at its next sync;
  edits made on the phone and not yet synced are lost.

## 0.29.0 App lock

**Make a database backup first.** One automatic database upgrade runs at the
first start: **step 26** adds the `devices` and `device_settings` tables and a
`device_id` on sessions and push subscriptions, and gives every existing
session a device of its own, so **nobody is signed out** and every
notification channel keeps working. Where one session had registered two push
channels of the same kind (a replaced browser subscription that was kept),
only the one used last stays; that browser or app registers again at its next
start. The step is quick (one row per session) and runs again safely if the
first start is stopped part-way.

Going back to 0.28.x means restoring that backup: 0.28.x does not know step 26
and refuses to start ("Database upgrade history is unknown or out of order").
The backup format does not change: personal backups are data schema 7 as in
0.28, and devices are never in them. An instance restore deletes the devices
together with the sessions, so everyone signs in again as before.

- **Nothing is locked until someone turns it on.** The app lock is off on
  every device, and the three policies (Admin → Policies → App lock) start
  as "not required", "no limit" and "screenshots allowed".
- **A required lock refuses clients that do not lock.** Once an administrator
  requires the lock, every device that does not report it gets `403
  APP_LOCK_REQUIRED` for the locked parts until it is set up, administrators'
  own devices included. A script or other API client using a session cookie
  is such a device: give it its own account, or leave the requirement off,
  until groups arrive. The exempt routes are listed in
  [App lock](APP_LOCK.md#required-by-the-administrator).
- **Pages from before 0.29.** A tab opened before the update has no device
  key; its session keeps the device step 26 gave it, and the new page joins
  it after a reload. Settings → Security now lists devices
  (`GET /api/devices`); `GET /api/auth/sessions` stays for older pages.
- **No new configuration.** No environment variable, port, container or
  volume is added. The web PIN never reaches the server.
- **Android app.** Install 0.29.0's app when it is offered for the
  fingerprint and face unlock; the 0.28.x apps keep working and use a UniHub
  PIN for the lock. The window is 0.29.0, 0.28.4, 0.28.3 and 0.28.2: the
  0.28.1 app leaves it, so update a phone that still has it.

## 0.28.4 MariaDB 13

No database upgrade and no configuration change. Going back to 0.28.3 is
possible, unless `UNIHUB_HTTP_PORT` is 4000 or an `ALLOWED_ORIGINS` entry
only works as 0.28.4 reads it (see below).

- **Existing installations** keep the MariaDB they have. The Compose file
  stays on `mariadb:11.8`, the LTS release MariaDB maintains until June 2028.
- **MariaDB 13.** UniHub's release checks now also run on MariaDB 13.0, the
  version the TrueNAS catalog installs: all database tests, and a backup and
  restore of a whole installation with the image's own tools. MariaDB 13.0
  is a quarterly release, maintained only until the next one, so it suits
  an installation whose database is updated for it, as the catalog does.
- **Instance backups between the two.** Restore an instance backup onto the
  same MariaDB version or a newer one. A backup made on MariaDB 13 (a
  TrueNAS app) does not load into 11.8: 13 names foreign keys in a way 11.8
  refuses.
- **Port 4000.** `UNIHUB_HTTP_PORT=4000`, which 0.28.3 refused, now works:
  the API inside the container moves from 4000 to 4001 in that case.
- **Origins.** An `ALLOWED_ORIGINS` entry written with capital letters,
  `:443`, a trailing slash or a path now works; nothing to change if
  sign-in already works.
- **Changing an existing database from 11.8 to 13** is not part of these
  checks. MariaDB cannot move a data directory back to an older version;
  take a consistent backup of the database and the uploads first.
- **Android app.** 0.28.4's app is 0.28.3's app with the new version number;
  install it when it is offered. The window is 0.28.4, 0.28.3, 0.28.2 and
  0.28.1: the 0.28.0 app leaves it, so update a phone that still has it.

## 0.28.3 Any user, any port

No database upgrade and no configuration change. Going back to 0.28.2 is
possible.

- **Existing installations** start exactly as before: as root with the
  Compose file's capabilities, Nginx on port 80, the API as uid 10001.
- **Another user.** Starting the container as a user of your choice
  (`user: "568:568"` in Compose, `docker run --user`) is now supported:
  everything in it runs as that user, and the `cap_add` list can go. The
  container can then no longer change ownership itself, so `/app/uploads`,
  an instance backup folder and secret files must already be usable by that
  user. To switch an existing installation, stop it, give the uploads volume
  to the new user (`chown -R`), then start it with `user:`. Before starting
  it as root again or going back to 0.28.2, remove `user:` and give the
  uploads back (`chown -R 10001:10001`): the marker of the 0.11.1 handover
  is still there, so the container does not do it.
- **Another port.** `UNIHUB_HTTP_PORT` sets Nginx's port inside the container
  (80 unless set); map the published port to it. A user other than root is
  not allowed to open port 80 everywhere, so set it together with `user:`.
  The Compose file's health check follows the port; a copy from before
  0.28.3 asks port 80 and needs that line from the new file.
- **`TRUST_PROXY_HEADERS`** is `true` in the image itself. The Compose file
  already set it; a deployment that left it out now tells visitors apart by
  address for the sign-in limits.
- **Android app.** 0.28.3's app is 0.28.2's app with the new version number;
  install it when it is offered. The window is 0.28.3, 0.28.2, 0.28.1 and
  0.28.0: the 0.27.2 app leaves it, so update a phone that still has it.

## 0.28.2 Folder delete across servers

No database upgrade and no configuration change. Going back to 0.28.1 is
possible.

- **Mail folders.** Deleting a folder at the mail server now names the copy
  of the folder the person saw on each server (UIDVALIDITY, and MAILBOXID
  where the server advertises OBJECTID), and UniHub reads each copy's current
  generation with STATUS before its DELETE. A folder created again under the
  same name is refused with `409 FOLDER_CHANGED` and nothing is sent; a
  DELETE answered "does not exist" without the `NONEXISTENT` code is no
  longer counted as deleted. A browser tab opened before the update gets
  `400 FOLDER_COPIES_REQUIRED` and is asked to reload; reloading picks up
  0.28.2's page. A folder UniHub has not read on the server yet (no
  UIDVALIDITY known) waits for the account's next sync.
- **Android app.** 0.28.2's app is 0.28.1's app with the new version number;
  install it when it is offered. The window is 0.28.2, 0.28.1, 0.28.0 and
  0.27.2: the 0.27.1 app leaves it, so update a phone that still has it.

## 0.28.1 Fixes after 0.28.0

No database upgrade and no configuration change. Going back to 0.28.0 is
possible.

- **Mail.** A Download account keeps read and star as set in UniHub; another
  mail app's later changes on the server no longer switch them back. Settings
  > Delete data > Mail accounts now also deletes each message's original file
  from the uploads. Files that an earlier clear left behind stay where they
  are: no row names them any more, and Admin > Server settings > Storage
  counts them under the person's raw mail.
- **Administrators.** The last active administrator can no longer be deleted
  (also not by themselves in Settings), demoted or deactivated, also when two
  administrators act at the same moment. Resetting a person's password,
  changing a role, deactivating and deleting a person are refused when the
  administrator was signed out, lost the role or changed their password while
  the change waited (`401 SESSION_ENDED`, `403 ADMIN_REQUIRED`,
  `403 PASSWORD_CHANGED`); those routes now answer such refusals with their
  status instead of a 500.
- **Files.** Uploaded backup archives and restores use the folders under
  `BACKUP_ARCHIVES_ROOT`, and restored recordings `RECORDINGS_ROOT`, when
  those are set. Unset (the image's default), every path is as before.
  Uploads that 0.28.0 kept in `/app/uploads/backups/restores` while
  `BACKUP_ARCHIVES_ROOT` was set stay usable there and are still deleted
  from there when they expire.
- **Android app.** 0.28.1's app is 0.28.0's app with the new version number;
  install it when it is offered. The window is 0.28.1, 0.28.0, 0.27.2 and
  0.27.1: the 0.27.0 app leaves it, so update a phone that still has it.

## 0.28.0 Data safety

**Make a database backup first.** One automatic database upgrade runs at the
first start: **step 25** gives every event, calendar and recording a stable
identity (a synced event takes its UID from the calendar server, every other
item its id), and adds the tables of the bin's purge, the policies' notices,
the instance backup's runs and the ToDo state of synced tasks waiting after a
restore, and the columns of the move journal that let the bin create a synced
item at its server again. Synced UIDs that 0.27 stored altered (surrounding
spaces cut, or cut short, which could give two items one UID) take the
server's own back, from each object's stored calendar data; one longer than
UniHub stores leaves its item keyed by its own row. Modification dates are kept. The first start takes longer on large
calendars: about 17 seconds for 100,000 events, during which the server does
not answer yet. Where nearly every synced task's UID needs that repair, it
takes minutes per 100,000 objects instead (about 13 in a synthetic
benchmark). Docker then marks the container unhealthy after its 360-second
start period, which restarts nothing by itself. **Where autoheal, Swarm or
another controller restarts unhealthy containers, suspend that for the
upgrade, or give the container a start grace longer than the pass (30
minutes for the benchmark's 13):** a stop during the pass rolls it back and
the next start runs it again, so with each restart it never finishes. See
[Data recovery](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/DATA_RECOVERY.md#backup-versions-and-restore-behavior) for the
details.

Going back to 0.27.x means restoring that backup: 0.27.x does not know step
25 and refuses to start ("Database upgrade history is unknown or out of
order"). Backups made by 0.28.0 use **data schema 7** and are always
encrypted. An older UniHub cannot read them; 0.28.0 reads every older backup.

- **Every backup is a password-protected ZIP.** The "Encrypt backups"
  switch is gone and an API client's `encrypt: false` is ignored. Each
  backup's recovery password is shown once, before its first download; keep
  it with the file. 7-Zip and similar programs open the file with it. The
  0.27 `.unihub-backup` files and the unencrypted ZIPs from before still
  restore.
- **Uploaded restore archives are removed seven days after the upload,**
  never while a restore validates or runs from one; after that, upload the
  backup again. Before, they stayed until deleted. Backups people made are
  never removed automatically.
- **Data-safety rules, as UniHub behaved before until you change them.**
  Admin > Policies lets an administrator require
  downloaded mail in backups, keep backups for a minimum time, and stop
  people from deleting their account, backups, accounts or data, or from
  deleting from the bin for good (the bin then keeps items for a minimum
  time).
  Nothing changes until a rule is set, and setting one deletes nothing.
  When an administrator changes what the rules say, everyone sees the rules
  once at the next start and confirms them with OK; the sign-up form lists
  them too. Rules are installation data: no person's backup carries them.
  Saving them, an administrator's change for a person and the instance
  backup's schedule ask for the administrator's password, and deleting
  one's own account asks for one's own (`current_password` in
  `DELETE /api/settings/account` for API clients).
- **The instance backup's schedule is set on its page.**
  `UNIHUB_INSTANCE_BACKUP_TIME` and `UNIHUB_INSTANCE_BACKUP_KEEP` are its
  starting values; once an administrator saves a time and a count in Admin >
  Instance backup, those apply and the variables no longer do. The
  destination and the key stay in the environment only. A lower count
  removes the oldest backups at the next verified run.
- **Still one API process.** A person's account changes now take turns
  through a lock inside the API process, one more reason to run UniHub as
  one app container with MariaDB. A change that waits longer than the
  database allows answers 503 "Another change is in progress. Try again in a
  moment."
- **Instance backup, off until you set it up.** UniHub can now back up the
  whole installation itself: the database and every stored file, encrypted,
  daily to a disk or share you mount. Mount a destination of its own (not
  inside `/app/uploads`, writable by uid 10001) and set
  `UNIHUB_INSTANCE_BACKUP_DIR` and `UNIHUB_INSTANCE_BACKUP_KEY` (a new random
  key, `openssl rand -base64 48`, never one of your other keys); see
  [Installation, section 5](INSTALLATION.md#5-keep-storage-and-startup-defaults)
  and [Data recovery](DATA_RECOVERY.md#instance-backup). Without them nothing
  changes. Store the instance key, `ENCRYPTION_KEY` and `BACKUP_MASTER_KEY` in
  a password manager: the backup holds none of them and cannot be used
  without them.
- **Secrets as files.** Each secret may now be a file, `NAME_FILE` (Compose
  `secrets:`, shown in `docker-compose.yml`). Nothing to do if you keep the
  variables. If you move a secret to a file, remove its variable or keep both
  equal: different values stop the start, as does an unreadable file. Files
  must be readable by uid 10001 and lie outside `/app/uploads`.
- **After restoring an instance backup**, mail accounts are paused until
  each person reconnects theirs; nothing the old server still had to do at
  a provider is replayed.
- **Startup refuses an instance backup set up wrongly**: a key shorter than
  32 bytes or equal to `JWT_SECRET`, `ENCRYPTION_KEY`,
  `ENCRYPTION_KEY_PREVIOUS` or `BACKUP_MASTER_KEY`, a destination inside the
  stored files, or a bad `INSTANCE_BACKUP_TIME`/`_KEEP`. The log names the
  setting.
- `BACKUP_MASTER_KEY` still falls back to `ENCRYPTION_KEY` when it is blank,
  as before.
- **Android app.** Install 0.28.0's app when it is offered: its downloads
  (backups, the app update) no longer give Android's downloader your session.
  The 0.27.2, 0.27.1 and 0.27.0 apps keep downloading backups from a 0.28.0
  server, and the 0.28.0 app keeps downloading backups from a 0.27 server: it
  saves them to Downloads itself, without the download manager's progress
  notification; keep the app open until it says the file was saved. The window is 0.28.0, 0.27.2, 0.27.1 and 0.27.0: the
  0.26.0 app leaves it, so update a phone that still has it.

## 0.27.2 Send later and Save as template

No database upgrade and no configuration change. Going back to 0.27.1 is
possible.

- **Mail.** Confirming a time in Send later, or saving a message as a
  template, no longer also sends the message. Nothing to do; a message
  already sent too early by 0.27.0 or 0.27.1 cannot be called back.
- **Android app.** 0.27.2's app is 0.27.1's app with the new version number;
  install it when it is offered. The window is 0.27.2, 0.27.1, 0.27.0 and
  0.26.0: the 0.25.1 app leaves it, so update a phone that still has it.

## 0.27.1 Follow-up fixes

No database upgrade and no configuration change. Going back to 0.27.0 is
possible.

- **Server.** Saving calendar items or tasks, marking, starring or moving
  mail, disconnecting or deleting a mail account, and committing a contacts
  import each held a database connection while waiting for a second one.
  With as many of them at the same moment as the server has connections (50),
  they waited for each other forever and UniHub stopped answering until it
  was restarted. They now use the connection they hold. A restore, too,
  could leave UniHub not answering for up to 50 seconds when many changes
  accepted just before it waited for the items it was writing; its progress
  and cancellation checks now have a few connections of their own (four
  more database connections per API process). Nothing to do.
- **Android app.** Install 0.27.1's app when it is offered: "Open in app"
  from UniHub's page then always asks to connect to that server, also in the
  first minutes after the phone has started. The window is 0.27.1, 0.27.0,
  0.26.0 and 0.25.1: the 0.25.0 app leaves it, so update a phone that still
  has it.

## 0.27.0 ToDo and calendar: order and defaults

**Make a database backup first.** One automatic database upgrade runs at the
first start: **step 24** adds the task order (`task_order`), the move journal
(`calendar_event_moves`) and an order key on events. Nothing existing is
changed: every task keeps its date's place until you move it.

Going back to 0.26.0 means restoring that backup: 0.26.0 does not know step
24 and refuses to start ("Database upgrade history is unknown or out of
order"). Backups made by 0.27.0 use **data schema 6** (with the task order
and the default list and calendar). An older UniHub cannot read them; 0.27.0
reads every older backup.

No configuration change is needed. Worth knowing:

- **Android app.** Nothing changed in the app; install 0.27.0's app when it
  is offered. The window is 0.27.0, 0.26.0, 0.25.1 and 0.25.0: the 0.24.3 app
  leaves it, so update a phone that still has it.
- **Defaults stay as they were.** "New tasks go to" and "New events go to"
  start on "Let UniHub choose", which is the previous behaviour.
- **The order stays in UniHub.** Other calendar apps do not see it.
- **Reload open pages** (or reopen the app) after updating, so the handles
  and the list chooser load.

## 0.26.0 Contacts: complete fields and duplicate handling

**Make a database backup first** (and of the uploads volume). Two automatic
database upgrades run at the first start:

- **Step 22** moves contacts to the new model: every email and phone number
  of the three fields each is copied, unchanged and in its place, into the
  new table of labelled values; every contact gets a vCard UID and a version.
  The copy is then checked contact by contact; if the check fails, the start
  stops with an error before step 23, and the old columns stay as they were.
- **Step 23** then removes the old `email`…`email3` and `phone`…`phone3`
  columns and the never-used `avatar_url`.

Going back to 0.25.1 means restoring that backup: 0.25.1 cannot read the
upgraded contacts. Backups made by 0.26.0 use **data schema 5** (contacts with
their values, photos and kept details). An older UniHub cannot read them;
0.26.0 reads every older backup.

No configuration change is needed. Worth knowing:

- **Contact photos** are stored as files under the uploads volume
  (`/app/uploads/contact-photos`, about 100 KB per contact with a photo), so
  the usual uploads backup covers them. The image converts them itself,
  HEIC included; nothing is installed for it.
- **Android app.** Install 0.26.0's app to sync every field (labels,
  addresses, birthdays, more than three numbers, photos) and merges. The
  0.25.1, 0.25.0 and 0.24.3 apps keep working as before: they show and edit
  the first three emails and numbers, and what they cannot show (a fourth
  number, labels) stays in UniHub when they save. The window is 0.26.0,
  0.25.1, 0.25.0 and 0.24.3.
- **Merging is new.** The old "Merge duplicates" button is gone; an open page
  of 0.25.1 offers its update instead of merging. Duplicates are now
  reviewed under Contacts → Possible duplicates, and every merge can be
  undone for 30 days under Recently merged.
- **Reload open pages** (or reopen the app) after updating, so the new
  contacts screens load.

## 0.25.1 Follow-up fixes

No database upgrade and no configuration change. Going back to 0.25.0 is
possible.

- **Android app.** Install 0.25.1's app. From this app on, the app opens
  Android's installer for a downloaded update itself (Android asks once to
  allow UniHub to install apps). The 0.25.0 app and older cannot do that yet,
  so this one update is installed by hand: tap the update offer in the app,
  then open the downloaded `unihub.apk` from the Files app (Downloads). The
  splash screen follows UniHub's light or dark theme with this app (Android
  13 and later). The window is 0.25.1, 0.25.0, 0.24.3 and 0.24.2.
- **The other fixes** (interrupted sends, the start screen, the phone
  composer, notification settings) come with the server's pages. Reload an
  open page or reopen the app after updating.

## 0.25.0 Mail on the phone: composer and attachments

One automatic database upgrade (step 21) adds the table of download links
(`file_tickets`), which the Android app uses for Open with, Save to Downloads
and Share. It holds only short-lived links and is not part of backups. Make a
database backup first; to go back to 0.24.3, restore it.

No configuration change is needed. Worth knowing:

- **Android app.** Install 0.25.0's app (the update offer appears in the
  app). On Android 16 the earlier apps hand a picked file to the page empty,
  so attachments and recording imports fail there; 0.25.0's app fixes that,
  makes room for the keyboard on every Android version and adds Open with,
  Save to Downloads and Share to the attachment viewer. Older apps keep
  working otherwise and keep Download. The window is 0.25.0, 0.24.3, 0.24.2
  and 0.24.1.
- **The phone composer and snooze** come with the server's pages. Reload an
  open page or reopen the app after updating. Snoozed messages stay hidden
  until due unless Settings > Mail > Snooze says otherwise.

## 0.24.3 Follow-up fixes

No database upgrade and no configuration change. Going back to 0.24.2 is
possible.

- **Android app.** Install 0.24.3's app (the update offer appears in the app)
  so files picked in Android's picker are attached; the other fixes come with
  the server's pages. Reload an open page or reopen the app after updating.
  The window is 0.24.3, 0.24.2, 0.24.1 and 0.24.0.
- **Behind a reverse proxy.** While the container restarts, `/api/` now
  answers 502 with a short JSON message instead of a 404 page. A proxy that
  shows its own error page for 502 keeps doing so.

## 0.24.2 Phone attachments

No database upgrade and no configuration change. Going back to 0.24.1 is
possible.

- **Android app.** Nothing changed in the app; the composer comes with the
  server's pages, so installing 0.24.2's app is optional. An app or browser
  that was open during the update shows the new composer once it has loaded
  the new version (reload the page, or close and reopen the app).
  The window is 0.24.2, 0.24.1, 0.24.0 and 0.23.3.

## 0.24.1 Phone composer

No database upgrade and no configuration change. Going back to 0.24.0 is
possible.

- **Android app.** Nothing changed in the app; the composer comes with the
  server's pages, so installing 0.24.1's app is optional. An app or browser
  that was open during the update shows the new composer once it has loaded
  the new version (reload the page, or close and reopen the app).
  The window is 0.24.1, 0.24.0, 0.23.3 and 0.23.2.

## 0.24.0 Notifications, settings and mail essentials

One automatic database upgrade (step 20) adds the settings of each mail
account and calendar, installation policies, signatures, templates, scheduled
sends, and the threading and snooze columns of messages. Make a database
backup first and restore it instead of going back to 0.23.x: 0.23.x does not
know scheduled sends and would leave them unsent, and snoozed messages would
show again.

No configuration change is needed. Worth knowing:

- **Conversations of older mail** are built in the background after the
  upgrade, a few hundred messages every 15 seconds; until a message is reached
  it is a conversation of its own. Large mailboxes take a while, and nothing
  needs to wait for it.
- **Mail notifications** now follow each account's settings: on or off, which
  folders, and how much they show. The default leaves out Sent, Drafts, Trash
  and Archive as before, and now Junk too. The detail level is applied on the server, so
  a phone never receives more than the setting allows.
- **Settings keep their values.** The existing preferences (start page, mail
  links, default account, accent colour) move into the new settings registry
  unchanged; the old settings address keeps answering for older apps.
- **Android app.** Nothing in the app changed for these features; they come
  with the server's pages, so installing 0.24.0's app is optional. Older apps
  keep working. The window is 0.24.0, 0.23.3, 0.23.2 and 0.23.1.

## 0.23.3 Security update

Install this update promptly. No database upgrade and no configuration change.
The image now runs on Node.js 26.12.1, which no longer trusts the compromised
eMudhra certificates for the server's mail, calendar and push connections (see
the [changelog](../CHANGELOG.md#0233)). Going back to 0.23.2 is possible but
restores the old trust; do so only briefly. If the server's connections to
your mail or calendar providers could have been intercepted, change the
passwords UniHub stores for them after updating.

- **Android app.** Nothing changed in the app; installing 0.23.3's app is
  optional. Phones get the certificate change from their own system updates.
  The window is 0.23.3, 0.23.2, 0.23.1 and 0.23.0.

## 0.23.2 Mail fixes

No database upgrade and no configuration change. Going back to 0.23.1 is
possible. A read or star change that 0.23.1 left in "needs your attention"
because another mail app had moved the message can be retried after the
update: Retry now finds the message where it is.

- **Android app.** Nothing changed in the app; installing 0.23.2's app is
  optional. The window is 0.23.2, 0.23.1, 0.23.0 and 0.22.4.

## 0.23.1 Fixes

No database upgrade and no configuration change. Going back to 0.23.0 is
possible; a message whose sending 0.23.1 recorded as "may have been sent" is
then reported as still being sent, never as sent. Worth knowing:

- **Background work starts 15 seconds after the server starts** (mail sync,
  notifications, calendar sync), so a process that takes over from another
  never runs it at the same time as the old one.
- **A send cut off after the message was handed over** is reported as "may
  have been sent" instead of failed; check Sent before choosing "Send again".
- **Deleting or deactivating a user** asks for the admin's password, like role,
  password and two-factor changes.
- **Android app.** The composer fix comes with the server's pages, so every
  app in the window gets it; installing 0.23.1's app is optional. The window
  is 0.23.1, 0.23.0, 0.22.4 and 0.22.3.

## 0.23.0 Hardening

Two automatic database upgrades: step 18 replaces each stored session token
with its hash (everyone stays signed in) and step 19 adds the activity log.
Make a database backup first. After the upgrade, going back to 0.22.x signs
everyone out, and secrets saved after the update use a format 0.22.x cannot
read, among them mail and calendar passwords, calendar subscription addresses
and the authenticator key of two-factor authentication turned on after the
update (those users then sign in with a recovery code, or an admin resets
their two-factor authentication). Restore the backup instead of going back.

No configuration change is needed. Worth knowing:

- **Confirmed mail servers.** An account whose server certificate you
  confirmed earlier keeps the certificate its first connection after the
  update sees. If that server later presents another certificate that cannot
  be verified, the account stops connecting until you edit it and confirm the
  new certificate ([Mail sync](MAIL_SYNC.md#confirmed-certificates)).
- **HSTS.** The bundled Nginx sends `Strict-Transport-Security` (one year) on
  requests that reached your proxy over HTTPS (`X-Forwarded-Proto: https`).
  Browsers then use HTTPS only for that host name. A proxy that adds its own
  HSTS header does no harm.
- **Fonts** come with the app now; a Content-Security-Policy in your proxy no
  longer needs to allow Google Fonts.
- **Stopping the container** lets running requests and mail jobs finish for up
  to 8 seconds. The supplied Compose file allows 15 seconds
  (`stop_grace_period`); Docker's default of 10 is enough too.
- **Optional settings:** `UNIHUB_LOG_FORMAT=json` for a log collector, and
  `UNIHUB_ENCRYPTION_KEY_PREVIOUS` only when you change the encryption key
  ([Installation](INSTALLATION.md#changing-the-encryption-key)).
- **Android app.** Older apps keep working. Install 0.23.0 from Settings →
  General → Install for the server version check on connect.

## 0.22.4 New mail is announced again

No database upgrade, no configuration change and no app update. Pull and
restart. Mail that arrives from then on is announced on every device with
notifications turned on; mail already in UniHub is not announced after the
update.

## 0.22.3 Contacts on the phone sync both ways

No database upgrade and no server change. Pull and restart, then install the
app again from Settings → General → Install. At the first sync after the
update, the contacts the previous app put on the phone become ordinary synced
contacts; nothing is sent to UniHub for them until they are changed on the
phone. From then on, contacts added, edited or deleted in the phone's UniHub
account change in UniHub too ([Android](ANDROID.md#contacts-on-the-phone)).
Contacts the 0.22.0 or 0.22.1 app deleted after Android moved them into the
UniHub account cannot be recovered by the update; restore them from a backup
of the phone's contacts.

## 0.22.2 Streams behind your own reverse proxy

No database upgrade and no configuration change. Pull and restart. UniHub's
Nginx now passes `X-Accel-Buffering: no` on `/api/events` and
`/api/notifications/android/stream`, so an Nginx-based reverse proxy in front
(Nginx Proxy Manager, plain Nginx) no longer buffers them and needs no custom
location for them; one added for 0.22.1 does no harm. Another kind of proxy
must still pass these two paths unbuffered, with a read timeout above 45
seconds.

## 0.22.1 Notifications in the Android app

One automatic database upgrade (step 17 adds a `transport` column to
`push_subscriptions`); browser notifications keep working unchanged. Pull and
restart, then install the app again on each phone from Settings → General →
Install. If another reverse proxy sits in front of UniHub's Nginx, let
`/api/notifications/android/stream` through unbuffered with a read timeout
above 45 seconds, as for `/api/events`
([Android notifications](ANDROID.md#notifications)).

## 0.22.0 Contacts on the phone

No database upgrade and no configuration change. Pull and restart. On the
phone, download the app from the install card or Settings → General → Install
and install it over the old one. It then offers to show your contacts in the
phone's contacts ([Android](ANDROID.md#contacts-on-the-phone)).

## 0.21.4 The Android app opens again

No database upgrade and no configuration change. Pull and restart. On an
Android phone, download the app again from the install card or Settings →
General → Install and install it over the old one; the 0.21.0 app closes
right away on Android 12 and newer.

## 0.21.3 The in-app update applies again

No database upgrade and no configuration change. Pull and restart. The first
update to 0.21.3 may still end in "The update could not be applied", because
the service worker already installed in each browser has the old behaviour.
Close every UniHub tab and the Android app, or restart the browser, and open
UniHub again. Later updates apply normally.

## 0.21.2 Recipients keep their display name

No database upgrade and no configuration change. Pull and restart.

## 0.21.1 Looks, Cc and Bcc, selectable contacts

No database upgrade and no configuration change. Pull and restart. Mail
downloaded before 0.21.1 has no stored Cc; mail downloaded from now on keeps it.

## 0.21.0 The Android app

No database upgrade and no configuration change. The image now serves the
Android app at `/downloads/unihub.apk`; a reverse proxy that passes every
path to UniHub needs no change. Images
you build yourself take longer (the Android SDK is downloaded once per build
cache); add `--build-arg UNIHUB_ANDROID=0` to leave the app out. On an ARM build
machine the app's build needs x86-64 emulation. See [Android app](ANDROID.md).

## 0.20.0 Tasks from email

Database upgrade 16 runs at startup. It adds `source_email_id` and
`source_email_json` to `calendar_events` and an index; existing rows are not
changed. No configuration change. Backups made with 0.20.0 carry the new
fields; older backups restore as before.

## 0.19.4 Following moved mail

No database upgrade and no configuration change. Pull and restart.

## 0.19.3 Mail stays in step with the server

No database upgrade and no configuration change. Pull and restart. On the
first sync after the upgrade, folders that no longer exist on the mail server
leave the folder list views (their mail stays in All mail), and the next
read/star check covers mail that earlier checks missed, so a few messages
may change their read or starred state to match the server.

## 0.19.2 A new layout

Database upgrade 15 runs at startup. It creates the notification tables and
the mail list indexes only where they are missing; installations that have
run 0.10 or later already have them, so nothing changes for their data. No
configuration change. Keep the same database, uploads volume and encryption
keys. Links to `/settings?tab=…` from earlier versions still open the matching
section. Earlier versions only logged a failure to create a mail list index;
step 15 creates any missing index and stops startup if that fails (for
example, when the disk is full), so free space and restart.

## 0.19.1 Tests and tools are written in TypeScript

The application code, database schema, backup format and deployment
configuration are unchanged from 0.19.0. A completed 0.18.2 installation can
upgrade directly to 0.19.1; no intermediate installation or new database step
is needed. Keep the same database, uploads volume and encryption keys.
Development and test commands require Node.js 26, as in 0.19.0.

## 0.19.0 The API is written in TypeScript

No database upgrade or configuration change. The image now runs on Node.js 26;
pull and restart. 0.19.0 no longer contains the upgrade steps for databases
older than 0.16.0; every supported MariaDB installation was created by 0.16.0
or later, so this changes nothing for it. A database whose first setup by an
earlier release stopped partway is refused: start 0.18.2 once to finish it. When you run the API from source instead of the image, use
Node.js 26 and install the API's development dependencies
(`npm --prefix api ci`), because `npm --prefix api start` compiles it first.

## 0.18.2 Linked calendars use the mail login directly

Database upgrade 14 runs at startup; no configuration change. It removes the
copies of mail passwords that calendars linked to a mail account kept, and
turns on again calendars that were switched off only because their mail
account was disconnected. They sync once the mail account is connected.

## 0.18.1 Delete local account data, reconnect restored accounts

No database upgrade or configuration change. Mail accounts that a restore
paused stay paused until you open their settings and **Save**; when the backup
restored their password, the field can stay empty and the saved password is
used. Do not disconnect them first, because Disconnect deletes the saved
password.

## 0.18.0 Selective backups

No database upgrade or configuration change. Backups made with 0.18.0 that use
**Account settings** restore on older versions as a normal mail or calendar
restore, with mail accounts paused.

## 0.17.4 Recordings on the device and separate pages

No database upgrade or configuration change. Page choices are stored as new
user settings. Modules hidden before the upgrade keep all their pages hidden.
The Recordings module is now labelled **Recordings and Music**.

## 0.17.3 Two-factor authentication fixes

No database upgrade or configuration change. Users who turn on 2FA after the
upgrade are signed out on their other devices.

## 0.17.2 Connect calendar

No database upgrade or configuration change.

## 0.17.1 Calendar sync fixes

The database upgrade runs at startup (migration 13,
`calendar-mail-link-marker`): calendar accounts linked to a mail account are
marked `mailLinked` in their configuration, so a restore from a backup links
them again. No data is removed.

A calendar account that 0.17.0 linked to a mail account by address alone, although it was added on the Calendar page, stays linked;
turn the calendar off in the mail account and add the account again on the
Calendar page if it should be separate.

## 0.17.0 Calendar sync

The database upgrade runs at startup (migration 12, `calendar-sync`): new
columns on the calendar tables and a new `calendar_remote_objects` table. No
data is removed by the upgrade.

- **Calendars imported by 0.16 or earlier start syncing.** They are linked to
  the mail account with the same address when its settings are opened. Their
  first sync replaces the imported events, so the ToDo status and subtasks of
  those events start empty.
- **Gmail, Outlook and Exchange accounts** have no CalDAV with a password. To
  see their calendar, paste the calendar's secret or published ICS address in
  the mail account's Calendar section (read-only).
- **Outbound network.** Calendar servers are contacted every 15 minutes per
  account. Servers at private addresses still need `TRUSTED_MAIL_HOSTS`.
- **Service worker.** Reload UniHub or accept the update prompt.

## 0.16.0 MariaDB

**UniHub now runs on MariaDB instead of MySQL. There is no in-place upgrade.**
0.16.0 is meant for new installations. MariaDB cannot open a MySQL data
directory, and UniHub 0.16.0 refuses to start when it finds a MySQL server:

```
✗ UniHub needs MariaDB 10.11 or later, but the database server reports "8.4.x". ...
```

The supplied Compose file uses `latest` with `pull_policy: always`, so **a restart
of an existing 0.15.x installation pulls 0.16.0 and the app stops there**. Your
data is not touched: the check runs before any database change. Choose one:

1. **Stay on MySQL for now.** Set the image to
   `ghcr.io/mrksrus/selfhost-unihub:0.15.1` in your current `docker-compose.yml`
   and run `docker compose up -d`. 0.15.1 keeps working with your current files.
2. **Move to a new 0.16.0 installation.** In 0.15.1, sign in as each user and
   download a full account backup (Settings → Data Management) and keep its
   recovery password. Then set up 0.16.0 in a **new folder** following
   [Installation](INSTALLATION.md), sign in and restore each backup there (see
   [Backup and restore](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md)). Account backup and restore are
   **alpha**: check the restored data before you remove the old installation,
   and keep the old folder and volumes until then. Mail accounts can always be
   added again and download mail from the provider.

Copying a MySQL dump into MariaDB is not supported and not tested.

What changed for new installations:

- The database service is `unihub-db` (`mariadb:11.8`, MariaDB 11.8 LTS) with the
  volume `mariadb_data`. The `.env` fields are now `UNIHUB_DB_PASSWORD` and
  `UNIHUB_DB_ROOT_PASSWORD`; `UNIHUB_MYSQL_*` is no longer read.
- `docker-compose.yml` is the only file needed. The MySQL configuration file
  `docker/mysql/conf/custom.cnf` is gone; its settings are command-line options
  of the database service.
- The app container still uses `MYSQL_HOST`, `MYSQL_USER` and the other
  `MYSQL_*` names; MariaDB speaks the same protocol. Any MariaDB 10.11 or later
  works if you run your own database server.

## 0.15.1 Sliding sessions

No database upgrade.

- **Sessions now slide.** A sign-in lasts 21 days from its last use instead of
  from sign-in. Existing sessions start sliding on their first use after the
  update, including ones whose JWT is older than 21 days. The session row in
  the database decides expiry; the JWT signature is still checked. To sign out
  devices you no longer have, change your password (this signs out every
  device, this one included) or ask an admin to deactivate and reactivate the
  account.
- **Your own reverse proxy** must pass `Set-Cookie` on normal API responses,
  not only on sign-in (most do by default). The renewed cookies are sent there.
- **Service worker.** Reload UniHub or accept the update prompt to get the
  generic fallback for pushes that cannot be shown.
- **Install card.** Earlier "Not now" choices are not carried over, so the card
  may appear once more. Answer No to stop it for good.

## 0.15.0 Downloads and Sort now

No database upgrade.

- **Service worker.** After updating, reload UniHub or accept the update prompt.
  Downloads bypass the service worker only once the new worker is installed.
- **Your own reverse proxy.** If another proxy sits in front of UniHub, it should
  pass the `Range` and `If-Range` request headers and the `ETag` and
  `Last-Modified` response headers unchanged (most do by default). Buffering
  large downloads to disk is not needed; UniHub's own nginx streams them.
- **Sort now on Sync accounts** now changes the mail server. Each matched
  message is moved on the server as if you moved it by hand. Check your sender
  rules before pressing Sort now on a Sync account.

## 0.14.0 Notes removed

**Database upgrade 11 permanently deletes all Notes**: the `notes`,
`note_revisions`, `note_attachments` and `note_links` tables and the attachment
files under `/app/uploads/notes`. Before updating, download every note you want
to keep (**Download Markdown** in 0.13.x) or keep a 0.13.x backup. That backup
still imports in 0.14.0, but its Notes are skipped. Downgrading to 0.13.x does
not bring them back.

If the Notes folder cannot be deleted, for example because it is a separate
mount, the log shows `[DB] Could not remove old note attachments in ...` and
startup continues. Delete that folder by hand.

A Notes start page falls back to the default start page. The mobile bar now
shows Mail, Calendar, ToDo and Contacts by default; reorder modules in
Settings → Modules.

## 0.13.0 Sync follows the server

Download and Sync are now two clearly different modes (see
[Download and Sync](MAIL_MODES.md)). Download behaves as before. Sync makes the
server the source of truth: mail deleted on the server is removed from UniHub,
and optional windows limit how much old mail and Trash/Spam UniHub keeps.

Database upgrade 10 (`mail-sync-policy`) adds three columns to `mail_accounts`
(`sync_window_days`, `trash_window_days`, `sync_policy_confirmed_at`), the
INTERNALDATE of each provider occurrence and the account of an account backup
job. It changes no existing rows and is quick.

**Nothing is deleted until you confirm, per account.**

- Accounts that are already in Sync mode keep all their local mail after the
  upgrade. They keep importing new mail and following read/star and moves, but
  UniHub removes nothing, does not merge Gmail copies and applies no window
  until you confirm. Mail the server no longer has stays visible in All mail.
- **Back up first.** The confirmation dialog (sync panel or account settings,
  *Turn on mail-client behavior*) offers a backup of just that account's mail
  (`POST /api/mail/accounts/:id/backup-export`); save its recovery password and
  download it under Settings › Backup. Keep your independent MySQL and uploads
  backup as well.
- **Then confirm.** The dialog shows how many local messages confirmation would
  remove (mail the server no longer has, mail outside the windows and duplicate
  Gmail copies). Confirm by typing the account's email address
  (`POST /api/mail/accounts/:id/confirm-sync-policy` with `confirm_address`). The
  removal runs in the background in small batches; the server is not changed.
  An account with nothing to remove still needs this confirmation before later
  server deletions are followed.
- **Gmail:** keep *All Mail* visible in IMAP (Gmail settings → Labels → All Mail
  → Show in IMAP). If it is hidden, UniHub cannot tell archived mail from
  deleted mail; it keeps such mail in Archive and shows a warning on the account.
- Switching an account from Download to Sync now asks for the account address
  and shows the same counts first. Switching from Sync to Download deletes
  nothing.
- Restoring a backup resets the confirmation of every Sync account of that user;
  confirm again afterwards.
- Older UniHub releases cannot read the new account fields in backups made by
  0.13.0; keep using 0.13.0 or later to restore them.

## 0.12.0 IMAP IDLE for INBOX

No migration runs. Each mail account with background sync on now keeps **one
long-lived IMAP connection** to its provider (an IDLE session on INBOX) in
addition to the short-lived sync connections, so new mail shows up within
seconds.

- **Provider connection limits.** Most providers allow 10 or more simultaneous
  connections per account, so this normally needs no action. If a provider
  reports too many connections, or you run many accounts against one small
  server, lower or disable IDLE with `UNIHUB_MAIL_IDLE_MAX_SESSIONS` in the app's
  Compose environment (default `50` per UniHub instance; `0` turns IDLE off and
  restores the 30-second INBOX check for every account).
- **Firewalls and proxies** between UniHub and the mail server must allow an
  idle TLS connection for about 10 minutes; UniHub re-issues IDLE every 10
  minutes and reconnects with backoff when a connection drops.
- **Turning background sync off** for Mail in a user's module settings closes
  that user's IDLE connections.

## 0.12.0 Games removed

The Games module was removed. No migration runs and no data is deleted.

- **Tetris scores stay in the database.** The `tetris_scores` table is kept as it
  is but is no longer used, exported or restored. You can drop it yourself once you
  no longer need it; UniHub does not depend on it.
- **Older backups still import.** Archives that contain Tetris scores, or restores
  that request the old `games` section, are accepted; the scores are skipped and
  the review shows a warning.
- **Saved module settings are kept.** A `games` entry in module preferences is
  ignored; other module choices are unchanged.
- **Browser-only game saves** (Tamagotchi, AI game, best times) remain in each
  browser's local storage until site data is cleared; UniHub no longer reads them.

## 0.11.1 non-root API

The Node API now runs as the unprivileged `unihub` user (uid/gid **10001**) inside
the container. Nginx and the small process supervisor keep their current model.
No database migration is required.

- **First start changes ownership of uploads.** Volumes created by older images
  are owned by root. On start, the container checks `/app/uploads` and, if any
  entry is not owned by 10001, runs `chown -R` once (symlinks themselves are
  changed, never their targets). This can take a moment on a large volume.
  Since 0.23.0 a completed handover leaves the marker file
  `/app/uploads/.owned-by-10001`, and later starts skip the scan while it
  exists (the API creates its files as its own user). Delete the marker to
  scan again, for example after copying files into the volume as root.
- **Keep the capability list.** The supplied Compose file already grants
  `CHOWN`, `DAC_OVERRIDE`, `SETGID` and `SETUID`; the start script needs `CHOWN`
  and `DAC_OVERRIDE` for the handover and the supervisor needs `SETGID`/`SETUID`
  to start the API as 10001. `no-new-privileges` stays on.
- **Bind mounts must be writable by uid 10001.** If `/app/uploads` is a host
  directory (instead of the `uploads_data` named volume) and the container
  cannot change its ownership, for example on NFS with root squash, prepare it
  on the host: `sudo chown -R 10001:10001 /path/to/uploads`. Otherwise the
  container logs a warning and uploads, recordings, backups and mail archives
  fail with permission errors.
- **Running with `--user`.** If you start the container as a non-root user
  yourself, the supervisor starts the API as that user and skips the handover.
  Nginx runs as that user too since [0.28.3](#0283-any-user-any-port); before
  that this was not a supported setup.

## 0.10.13 durable mail engine (0.11 preview)

Migrations 6 and 7 add mailbox occurrences, bounded jobs/cursors, operation attempts,
request receipts and explicit raw-archive provenance. Backfill commits progress in
bounded transactions and quarantines ambiguous old identities. It must not reset
existing pending commands, infer remote success from a timeout, or silently merge
independent copies. Historical uncertain operations can remain attention-required.

Before updating, take an independent **consistent** backup of MySQL, uploads and
configuration/keys, preserve the exact old image, and read [mail modes](MAIL_MODES.md).
Do not run old and new provider writers against the same database. Leave a progressing
migration running; an HTTP startup failure while schema initialization is incomplete
is not proof of corruption. Diagnose the actual migration error before restarting.
No additional production volume or credential is required relative to 0.10.12.

Application backups now use data schema 4. Old supported schemas remain readable,
but older application versions cannot read a schema-4 archive. Mail restore retains
intent history and quarantines imported provider evidence; accounts and deletion
remain paused until explicit reconnection/revalidation. Disconnect now retains data
and clears account credentials; permanent local purge is separate and guarded.

**An image-only downgrade is not a safe rollback.** Preserve a matching database,
uploads, configuration and image recovery point. If the new writer has already sent
provider commands, restoring an older database cannot reverse those remote effects.
Preserve the new operation/attempt journal, keep the restored old writer disabled,
and reconcile provider state before enabling writes. Do not blindly restart an old
pending queue or discard the newer journal to manufacture a clean rollback.

### MySQL 8.4 LTS

The bundled `docker-compose.yml` now uses `mysql:8.4` (MySQL 8.0 reached end of
life in April 2026). On first start with an existing 8.0 data volume, MySQL
upgrades the data dictionary in place. **MySQL cannot downgrade that volume back to
8.0**, so take the consistent MySQL backup above before changing the image. Update
the application first and confirm it is healthy on 8.0, then switch the database
image as a separate step. If you keep your own MySQL configuration, replace
`innodb_log_file_size` with `innodb_redo_log_capacity` and remove
`skip-symbolic-links`, which 8.4 deprecates or no longer needs.

### Staged Sync-account cutover

The `mail-rollout` operator command for this cutover was removed in 0.40.2.

After upgrading, refresh the browser/PWA and verify provider-confirmed flag changes,
a MOVE out and back, fresh incoming mail, operation settlement and retained message
bytes. Acceptance and provider confirmation are different. Missing COPYUID, changed
UIDVALIDITY or genuinely ambiguous identities can require attention; no native MOVE
means no remote move fallback. See the [0.11.0 release candidate notes](RELEASE_0.11.0.md)
for the current validation boundary.

## 0.10.12 provider writes and independent mail jobs

Corrects the actual conditional IMAP command format, adds bounded per-account
sync jobs and independent writeback retries, and accepts message actions without
waiting for a full provider scan. The UI reports queue/progress/failure honestly
and keeps unrelated actions available. Verified new messages persist even when
a later inventory change prevents safe location/missing-state reconciliation.

No new schema, volumes, secrets, or Compose changes are required relative to
0.10.11. Existing **pending** intents can resume; failed/conflicting operations
and uncertain moves are not force-replayed. Do not clear queues as an upgrade
step. Keep a consistent backup and refresh the browser/PWA after updating.

See [release notes](../CHANGELOG.md#01012) for behavior and limits, and
[live mail testing](LIVE_MAIL_TESTING.md) for provider-confirmed acceptance tests.

## 0.10.11 mail flag and responsiveness fixes

Fixes incorrect read/starred values in mail lists and details caused by MySQL's
string-valued computed flags. Single-message actions keep list and reader state
consistent, prevent duplicate clicks, and roll back the affected flag on failure.
Bulk flag failures are reported without presenting a rejected batch as applied.

An account already syncing now rejects a competing mutation immediately instead
of leaving the request waiting indefinitely: nothing is changed and the action
can be retried. IMAP commands have bounded waits, and cancelling a sync closes
its pending transport before the account lock is released.

No new database migration, volume, secret or Docker configuration is required
relative to 0.10.10. Keep existing data and keys; refresh the browser/PWA after
updating. See the [release notes](../CHANGELOG.md#01011) for scope and validation.

## 0.10.10 pending mail state and retry fix

Read/unread actions update the visible mail list immediately. Accepted read/star
changes remain visible across reloads, filters and unread badges while awaiting
provider confirmation. Failed or conflicting changes fall back to confirmed
state. The provider-change Retry action now reaches its API handler.

No new database migration, volume, secret or Docker configuration is required
relative to 0.10.9. Keep existing volumes and keys. See the
[release notes](../CHANGELOG.md#01010) for the failed build diagnosis and checks.

## 0.10.9 two-way message sync

Migration 5 adds a separate durable `mail_writebacks` table. It does not rewrite
existing mail or change account modes. For accounts already in Sync, only new
read/star/move actions made after upgrading send provider updates; old local state
is never uploaded. Download remains unchanged. Existing storage/configuration and
Docker YAML work without changes. See [mail modes](MAIL_MODES.md) for conflict,
retry, local-copy and provider-capability limits. Account backup/import remain
ALPHA; queued provider commands are never exported or replayed through restore.

## 0.10.8 container startup permissions

Update the `unihub` service's `cap_add` list to match the supplied Compose file:
`CHOWN`, `DAC_OVERRIDE`, `NET_BIND_SERVICE`, `SETGID`, `SETUID`. Keep
`cap_drop: ALL` and `no-new-privileges`. Nginx needs these capabilities to prepare
its owned paths and start workers under its own user/group. A deployment retaining
only `NET_BIND_SERVICE` can fail with Nginx permission errors.

**Pulling a newer image alone does not update your saved custom-app YAML.** Apply
the Compose capability change too, preserving all existing volumes and secrets.
No database, archive-format or application-data changes are introduced.

## 0.10.7 ALPHA labels

Backup creation, import and restore remain available but are explicitly marked
ALPHA in Data Management and the server-deletion setting. This is a wording and
documentation update; no new database migration, archive format, credentials or
storage changes are required. Upgrade from 0.10.6 using the same volumes and keys.
Earlier versions still follow the upgrade requirements below.

## 0.10.6 recovery, account modes and upgrade ledger

Migration 3 adds mail mode and separate current provider identifiers without
rewriting original identity or deleting messages. Migration 4 adds Notes tables
and recovery policies. Module controls default to enabled, preserving access to
existing features. Existing accounts remain in
Download. Mode changes are opt-in; see [mail modes](MAIL_MODES.md).

Read [0.10.6 release notes](../CHANGELOG.md#0106) before upgrading. Direct 0.10.3+
updates preserve the approved folder migration. The new ledger records completed
steps, and an unknown data field or required upgrade failure stops startup.
Backups are re-enabled with schema 3 and automatic readers for 1/2; older apps
cannot import the new format. Incompatible folder ownership during a restore
fails rather than hiding mail. Retain a complete pre-update server snapshot for
rollback. Refresh device offline snapshots after upgrading.


## Compatibility

An existing **0.9.23.0 installation is intended to upgrade in place** to 0.10.x,
using the same MySQL database, uploads volume and deployment keys. A reinstall
or account export/import is not required. The 0.10 schema changes add tables,
columns and indexes; they do not intentionally remove existing mail, contacts,
calendar data or account credentials.

The upgrade regression uses the actual v0.9.23.0 schema, populated with synthetic
user, mail, calendar and related records, and runs the current initializer twice
against MySQL 8. It checks preservation and the new schema. The release notes
record the validation result. This is representative migration coverage, not a
test of every provider or every existing installation.

**Earlier 0.9.x versions have not all been exercised as populated upgrades.**
For an older or locally modified installation, rehearse the upgrade on a copy
of its database and uploads before updating the live instance. Keep that copy
isolated from live mail accounts and provider-deletion jobs. The latest 0.9 tag
is the verified schema baseline; an intermediate upgrade is not a substitute
for checking your own data.

## Before replacing the image

1. Record the running image tag/digest and keep the existing Compose file and
   environment configuration.
2. Take a consistent backup of **both MySQL and uploads**, plus the keys needed
   to recover them. Use your database backup procedure, or stop writers and
   MySQL before a filesystem snapshot. Copying a live MySQL data directory is
   not a consistent backup. A downloaded UniHub account backup is useful too,
   but does not contain all users, sessions or deployment configuration.
3. Retain `ENCRYPTION_KEY`, `JWT_SECRET`, database passwords and any separate
   `BACKUP_MASTER_KEY`. With the supplied Compose file these come from the
   corresponding `UNIHUB_*` environment values. Changing `ENCRYPTION_KEY` makes
   existing stored credentials and 2FA secrets unreadable and affects backup
   unlocking. The new Web Push private key also uses this key.
4. Keep the same Compose project name and existing volume mappings. Running
   Compose from a different project directory/name can create fresh volumes
   that make an existing installation appear empty. Do not use `down -v` as an
   upgrade step.

## Startup settings to merge

Update older explicit settings in the **unihub application service**:

```yaml
environment:
  MYSQL_STARTUP_MAX_WAIT_SECONDS: "300"
  MYSQL_STARTUP_CHECK_INTERVAL_SECONDS: "5"
healthcheck:
  start_period: 360s
```

Merge these into your current configuration, keeping its other environment and
health-check fields. The database can take up to five minutes to become ready;
the wait ends as soon as an authenticated probe succeeds. This is a maximum,
not a fixed startup sleep. The app health grace is six minutes. Pulling the new
image cannot override a timeout explicitly set by an older Compose file.

No new service, port, volume or required secret is needed. The API and image use
Node 24; installations running the API outside Docker need Node 24 or newer.
Keep browser access over HTTPS and preserve your actual `ALLOWED_ORIGINS` and
mail-host trust configuration.

## Replace and verify

For a running Compose deployment, set the app image to the desired version,
for example `ghcr.io/mrksrus/selfhost-unihub:0.10.11`, then run from the existing
deployment directory:

```bash
docker compose pull unihub
docker compose up -d --no-deps unihub
docker compose logs --tail=100 unihub
docker compose ps
```

The database service must already be running for this app-only update. Wait for
authenticated MySQL readiness, schema initialization and a healthy application.
Then verify sign-in, existing mail bodies/attachments, contacts, calendar data,
mail synchronization and a representative backup/restore using disposable data.
Backups are enabled in 0.10.6; they were suspended in 0.10.4 and 0.10.5.

The first upgraded mail sync establishes per-folder UID progress and revalidates
existing imports. It can take longer and read provider history again; subsequent
syncs reuse the checkpoints. First imports, UIDVALIDITY resets and repairs do
not produce a notification for every historical email. Existing calendar colors
and customized system-folder names/order are preserved.

Refresh the browser/PWA after the server is ready and accept its update prompt.
Enable notifications and test them on each device. Enable offline reading
separately and wait for its saved timestamp. Old automatic private API caches
are retired; they are replaced by explicit device snapshots.

## Backups and rollback

The 0.9.23.0 encrypted backup container and restorable ZIP format remain
supported. Keep recovery passwords for downloaded encrypted backups. An account
restore is a merge operation, not a complete server rollback.

There is no automatic down-migration or verified image-only downgrade after
0.10.x has written data. To return to an older version, stop the app and restore
the **matching pre-upgrade database, uploads and configuration**, then start the
recorded old image. Do not point old and new apps at the same writable data.

Version 0.10.1 also introduces the [licensing policy](../licenses/LICENSING.md): free
noncommercial use and separately agreed paid commercial use. Earlier releases
retain the permissions supplied with them.

## 0.10.2 security update

Upgrade existing 0.10.x installations in place with the same database, uploads
and keys. This patch adds no database migration and does not rewrite existing
recordings or IDs. The populated 0.9.23.0 upgrade regression remains part of CI.

Configure `UNIHUB_TRUSTED_PROXY_CIDRS` if an extra HTTPS proxy sits in front of
UniHub; see [Authentication](AUTH_ADMIN_SETTINGS.md#trusted-proxies). An image
pull alone does not add a new environment variable to an existing container.
Mail/CalDAV servers resolving to private addresses need the administrator's
existing `TRUSTED_MAIL_HOSTS` exception. Failed DNS lookups now stop a connection.
CalDAV discovery will not send credentials to another origin; providers that
redirect across origins require an explicitly configured final server URL.

Legacy backup formats remain supported. Newly imported rows receive fresh IDs
unless matched to existing data owned by the restoring user. Foreign or
inconsistent parent references are rejected instead of being linked. Restored
mail/calendar settings that cannot pass network policy are kept inactive with
a warning, so a restore does not silently initiate an unsafe connection.

New audio uploads/restores accept recognized WAV, MP3, M4A/MP4 audio, Ogg, WebM,
FLAC, AAC and AIFF signatures; arbitrary file types labeled as audio are rejected.
Existing stored originals are retained. MP3 export is bounded and may ask you to
retry when another conversion is busy. See [0.10.2 release notes](../CHANGELOG.md#0102).

## 0.10.3 backup reliability update

UniHub 0.10.3 adds automatic backup-data version dispatch and
writes **schema-2 backups**. This is a backup-file change, not a database
migration. It does not reorganize existing mail folders, rewrite live mail,
change Docker configuration or change the five-minute MySQL readiness wait.
Keep the same database, uploads and deployment keys when updating.

This reader accepts schema-1 and schema-2 data. **Released 0.10.2 and earlier
readers cannot import new schema-2 backups.** Keep an older backup or your
consistent pre-update MySQL/uploads/configuration copy if you need recovery
onto an older release. New backup files do not make an image-only downgrade a
supported rollback method.

The ZIP format and encrypted container remain version 1. `manifest.json`
identifies the data version and producer; UniHub selects its reader
automatically, verifies original checksums before translation, and rejects
unknown versions instead of guessing.

Schema 2 includes the existing account-specific provider-folder mapping table.
Schema-1 backups never contained those mappings: importing one preserves the
local folders, email account identities and source-folder names it does contain,
leaves any existing provider mappings unchanged and reports that limitation.
No importer can recover data that was omitted from the original archive.

The added regression coverage includes frozen archives produced by the actual
`v0.9.23.0` exporter and production MySQL export/restore jobs with every supported
section. Check the CI result for the commit being installed; representative
fixtures do not verify your own live backup. See [Backup and Restore](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md)
for safe testing, file limits and missing-file handling, and
[Backup Format](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_FORMAT.md) for the version contract.

## 0.10.4 account folders and backup suspension

An in-place upgrade from 0.10.3 is supported. This release adds nullable account
and special-use metadata to `mail_folders`; existing rows are not reassigned.
No Dockerfile, Compose, volume or secret changes are required for this release.
The existing five-minute MySQL readiness wait still ends as soon as a connection succeeds.

Old custom folders appear in **Legacy shared**. Expand that section to find
existing mail, select a specific account to create new folders, and move mail
manually if desired. An email's source account is never inferred from its To address.
There are no automatic provider moves, folder deletions or conversions of legacy folders.

**Breaking availability change:** backup creation, upload/import and restore
return HTTP 503 and are disabled in Settings. Old cached clients cannot bypass
this. Completed generated archives remain downloadable; keep their recovery
passwords. Interrupted jobs are marked failed with a suspension explanation;
archive files are retained and automatic upload expiry is paused. Do not update
while a backup or restore is in progress. Protect the database, uploads volume
and configuration with an infrastructure backup before updating.

Do not downgrade after creating account-scoped folders: older app versions do
not understand their scope. To roll back safely, restore the complete pre-upgrade
infrastructure snapshot together with its matching application version.

## 0.10.3 → 0.10.5 folder reconciliation

Upgrade directly using the same database, uploads and keys; 0.10.4 is not a
prerequisite. On the first successful folder listing for each account, exact
server matches connect, uniquely addressed local-only mail goes to its receiving
Inbox, and uncertain messages retain their folders in the Legacy view. The
migration does not create provider folders. Local Important/Archive filing is
included when no server link exists; Inbox/Sent/Drafts/Trash are excluded.
See [0.10.5 release notes](../CHANGELOG.md#0105) for the rules, manual recovery,
source-account ownership, auditing and rollback limits. Preserve a complete
infrastructure snapshot before updating; application backups remain suspended.
