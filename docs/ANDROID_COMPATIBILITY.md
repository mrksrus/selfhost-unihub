# Android compatibility

Which Android apps a release supports, how that is checked, and what happens
with an app that is too old or known to be broken. How the app works is in
[Android](ANDROID.md).

## Support window

A release supports its own Android app and the apps of the three releases
published before it. Phones update the app only when the user installs a
newer one, so an older app can stay in use for a while.

[`android/support-window.json`](../android/support-window.json) lists exactly
these releases, newest first:

| Field | Meaning |
| --- | --- |
| `version` | The release; the first entry is the version in `package.json`. |
| `apk` | Version code, SHA-256 and signing of the app published in that release's image. The current release's hash is recorded once it is published. |
| `shell` | `supported`; `broken` with `fromApi`, `symptom`, `fixedIn` and `upgrade`; or `unavailable` with the reason no app was published. |
| `note` | Optional: what changed at the device boundary with that app that the server must keep serving for the apps around it. |
| `emulators` | The Android versions every app is started on, with the system image name. |
| `handshake.shellReads` | Which fields of `GET /api/version` the apps in the window read. |

App version, server release and handshake `protocol` are separate numbers. The
apps in today's window read `app` from the handshake, and the 0.22.1 app also
`features` (it offers notifications only while they list
`android-notifications`), so the server must keep answering `app: "unihub"`,
keep listing that feature while such an app is in the window, and `minApp`
must not refuse the oldest app in the window. From 0.26.0 the app also looks
for `contacts-vcard`: only then does it sync every contact field, with
version-checked writes, photos and merges; without it (0.24.3 to 0.25.1
servers) it syncs the 3+3 fields as those apps do. From 0.26.0 the server
keeps the 3+3 projection and applies the old apps' flat writes as a diff (a
fourth number and labels stay). The 0.25.1 app, the last one that needs it,
left the window with 0.27.2, but the bridge stays: retiring it is a separate
compatibility decision, not a side effect of the window moving. Removing
support for an app is a product decision: change the window and `minApp`
together, on purpose.

## Checks

`node scripts/android-support-window.mts --candidate <dir> --out <dir>` (needs
`npm --prefix api run build` and the release tags):

- fails unless the window lists this version and the three releases tagged
  before it, so a release cannot forget to move the window;
- reads every earlier app from its published image
  (`ghcr.io/mrksrus/selfhost-unihub:<version>`, `/app/downloads`), without
  Docker, and fails if it differs from its own metadata, from the recorded hash
  or is not release-signed;
- fails if the built server's handshake would refuse an app in the window;
- writes the apps and `plan.tsv`, the expected result of each app on each
  emulator.

`android/scripts/window-test.sh <dir> <candidate.apk> <candidate metadata>`
runs on a booted emulator and prints a table:

- `launch`: the full [launch test](../android/scripts/launch-test.sh) with that
  app: first start, "Open in app" asking before it connects, and a start with
  the saved server whose page reports a theme. The server is a stub page.
- `crash`: an app recorded as broken from this Android version must still close
  on start. If it does not, the record is wrong and the check fails.
- update: the previous release's app is installed and, where it starts,
  connected to a server; installing the candidate over it must be accepted and
  start with the saved server. A candidate signed with a throwaway key (pull
  requests from forks) cannot update a release-signed app; the table shows this
  row as not run.

CI runs both for Android 10 (API 29), 16 (API 36) and 17 (API 37, system image
`android-37.0`). Any unexpected row fails the build before an image is
published.

`scripts/android-server-check.mts` then runs the apps against real servers on
the Android 16 emulator: the current app against the image being built and
against the published image of every earlier release in the window, and every
earlier app in the window against the image being built. Each pairing
connects, signs in with and without a two-factor code, reopens, uploads a file
from Android's document picker, records with the microphone, downloads the
recording, hands a mailed file to Android's Open with and Share sheets and
saves it to Downloads (an app and a server from 0.25.0) and signs out, each
confirmed on the server ([what it
proves](RELEASE_CONTRACT.md#what-the-android-server-check-proves)). An app
recorded as broken or unavailable is listed as not run; a supported app that
was not collected fails the check. On this emulator a
file picked in the 0.24.x apps reaches the page empty (WebView 133); that
upload step is recorded as a known failure, shown as such in the table. The Android 10
emulator is left out: its system WebView (74) cannot run the web app, which
needs a current WebView; phones update theirs through the Play Store.

## Current window

As recorded in `android/support-window.json` for 0.39.3. The CI table is the
evidence; this table is what it is checked against.

| App | Android 10 | Android 16 | Android 17 |
| --- | --- | --- | --- |
| 0.39.3 | starts and connects | starts and connects | starts and connects |
| 0.39.2 | starts and connects | starts and connects | starts and connects |
| 0.39.1 | starts and connects | starts and connects | starts and connects |
| 0.39.0 | starts and connects | starts and connects | starts and connects |

All four apps put contacts on the phone and sync them both ways, put the
shared books on the phone (read-only, one way) when the server lists
`contacts-books`, and open `mailto:` links in the composer. All four have the
Calendar and ToDo home-screen widgets, which read `GET /api/widgets` only from
a server that lists `calendar-widgets`, show a chat message's text in its
notification, refuse screenshots while Chat is open and can lock Chat
([Chat](CHAT.md#the-android-app)).
In all four apps Android's download manager starts only from download
tickets and the public app update, never with the session cookie (it follows
redirects by itself, so the server keeps both endpoints free of redirects).
The pages of servers before 0.28 pass a backup address
that needs the session (`/api/backup/jobs/<id>/download`): each app
fetches exactly that address inside its own process with the WebView's
cookie and saves it to Downloads, and refuses any other address that needs
the session; the cookie never goes to the download manager or another app.
All four apps speak bridge level 6; all four lock with the
phone's own unlock ([App lock](APP_LOCK.md)), and the page offers the UniHub
PIN only to apps below level 3, which have left the window. All four hand a
chat file the page decrypted to Android's Open with and Share sheets (level
4). All four take calls through Android's call handling (level 5,
[below](#calls-by-android-version)), so a call also rings in Android Auto's
call view ([In the car](ANDROID.md#in-the-car)), and start and join group
calls (level 6).
All four send a Microsoft 365 or Google sign-in to the phone's browser
through the bridge's `openExternal`, so 0.38.0 to 0.38.2 need no new app
([Microsoft 365](MICROSOFT_365.md#signing-in), [Google](GOOGLE.md#signing-in)). Every app's contacts sync sends
`X-Background-Sync: 1`, and the contacts routes stay open to it while a device
falls short of a required lock or of required two-factor authentication.
When an administrator forbids contacts on the phone, the server answers the
sync with that same `MODULE_DISABLED`, so every app in the window removes
UniHub's contacts from the phone at its next sync without an app update; they
stay in UniHub, and edits on the phone not yet synced are lost.
All four apps keep the "Connect to <server>?" question when Android rebuilds their screen (the 0.27.0 app could lose it), and `android/scripts/launch-test.sh --candidate` checks that for the candidate only.
From 0.23.0 the app also reads the handshake `protocol` and `minApp` when
connecting to a server.
`android/scripts/contacts-test.sh` checks that on each emulator against a stub
server, starting from the previous release's app and updating to the
candidate. The apps from 0.22.1 on also show notifications;
`android/scripts/notifications-test.sh` checks that the same way. Older apps
have neither; Settings → Notifications tells someone in an older app to update
it.

**Android 17 emulator: not run.** The current Android 17 system image
(`android-37.0`, google_apis x86_64, revision 6) crashes its own
surfaceflinger right after boot with every GPU mode, so the system restarts
and no app can be installed or started. The CI step runs only when the
repository variable `UNIHUB_ANDROID17` is `true` (to try a new image) and does
not block a release; until a working image ships, the Android 17 column above
is confirmed on a real Android 17 phone and recorded with the release, not by
the emulator.

0.21.1 to 0.21.3 close on Android 12 (API 31) and newer: the app set the status
bar icon colour before its window existed (CHANGELOG 0.21.4; the emulators
confirm it on 16 and 17, not on 12 to 15). Users of those apps install the
current app from the install card or Settings → Offline reading → Install in the
browser; it installs over the old one, and a server saved on Android 10 or 11
is kept. Releases before 0.21.0 have no app.

## Releasing

1. Move the window: the new version first, then the three releases before it.
   Copy each earlier app's `versionCode` and `sha256` from its published
   `unihub-android.json` (the check prints the hash it found).
2. Keep a broken app's entry until it leaves the window, with its upgrade path.
3. If an app starts reading more of the handshake, record that in
   `handshake.shellReads` and extend the check before raising `protocol` or
   `minApp`.

## Calls by Android version

From bridge level 5 the app takes calls through Android's call handling
([Android](ANDROID.md#calls)); what it can do depends on the phone:

| Android | Calls in the app |
| --- | --- |
| 10 | None: no capability is reported, so no server rings the closed app; the open app rings and holds a call in its page, as a browser does. |
| 11 to 13 | Through Core-Telecom's own call service; the ring is an ordinary high-priority notification with Answer and Decline on 11, a call-style one from 12. |
| 14 and later | Through Telecom's call API, which names the audio routes (Bluetooth included) itself. |

The 0.34.0 app (level 4) gets no `call` message from any server: it
rings in the page while the app is open, holds the call there, gets the
missed-call notification, and Settings › Chat says "Update the UniHub app to
get calls while it is closed." The level-5 app against a server before 0.35.0
sees no call routes and rings for nothing.

## Not covered

- Real server flows on Android 10 and 17 (see above), and deep links into
  pages and theme colours against a real server; the launch test checks those
  against a stub page.
- Native handling of `protocol` and `minApp` before 0.23.0: older apps do not
  read them, so an unsupported server is not reported in those apps.
- Physical phones and manufacturer changes, and WebView versions other than the
  emulator images'. Record real-phone checks separately from CI.
