# Android app

The Android app is a thin shell around the UniHub web pages. It opens the
user's own server in a WebView, so its screens always match the server's
version and every feature is written once in `src/`. Native code only covers
what a browser tab cannot do. Each server image carries the matching app and
offers it for download; there is no app store. How the page starts and loads
(0.37.0, [How a start runs](ARCHITECTURE.md#how-a-start-runs)) needed no app
update: the page the app loads starts as in a browser.

Status (0.22.1): the app connects to a server, shows UniHub, can put the
user's contacts on the phone and shows UniHub's notifications, received over
its own connection to the server (no push service; see
[Notifications](#notifications)). Apps before 0.22.1 have no notifications.

## Getting the app

- **Install card.** On an Android phone, UniHub's install card offers the
  **Android app** next to the **Web app** (where the browser can install it).
  Choosing the Android app shows **Download** and three steps: open the file,
  allow the browser to install apps if Android asks, then come back and tap
  **Open in app**. The app needs Android 10 or newer; phones that report an
  older version are not offered it. On a computer the card offers only the web
  app, as before.
- **Settings → Offline reading → Install** offers the same at any time. On a computer it
  links the download and says to open UniHub on the phone.
- Downloading counts as installing: the card stops appearing in that browser.
  **Later**, **No** and the once-a-day rule work as described in
  [PWA](PWA.md#install-prompt).

## Connecting to a server

- **Open in app** opens `unihub://connect?server=<this server>`. Because any
  website could send such a link, it never switches by itself. With no server
  set yet, the app asks before connecting, then checks the address like a typed
  one; nothing is saved before. With a server in use, a link to
  another one only fills in the connect screen, which names the server in use
  and offers to stay on it; Connect there checks the new address like a typed
  one. A link takes only HTTPS addresses: the plain-HTTP development hosts
  must be typed. The question or screen stays until it is answered, also when
  Android recreates the activity (for a change an app cannot take itself,
  such as the theme overlays a phone applies a minute or two after it starts,
  or after ending the app in the background); an answered link is not asked
  again (B-33, from the 0.27.1 app). A check that runs meanwhile, of a link's
  or a typed address, starts again by itself. Without the app installed, the link downloads it.
- Opening the app directly shows a connect screen. The address is checked
  against `GET /api/version` (below) before it is saved: from 0.23.0 a server
  speaking another handshake `protocol`, or whose `minApp` is newer than the
  app, is refused with a hint to install the app from that server. A name with
  other letters (`müller.example`) is kept as the browser writes it
  (`xn--mller-kva.example`). HTTPS is required;
  plain HTTP only works for `localhost`, `127.0.0.1` and the emulator's
  `10.0.2.2` (development).
- You sign in inside the app as in the browser, including two-factor codes.
  The app has its own session, separate from the phone's browser, which lasts
  like any device's: 21 days from the last use, and no longer than the
  session lifetime an administrator set
  ([Sign-in policies](AUTH_ADMIN_SETTINGS.md#sign-in-policies)).
- If the server cannot be reached, the app offers **Retry** and **Change
  server**. The app never connects past a certificate Android refuses: the
  same screen then says that it has expired, is not valid yet, is not trusted
  or is for another address. Where the offline copy is open, it stays open.
  Inside the app, Settings → Offline reading → App shows the app version,
  the server, an update when the server carries a newer app, and **Change
  server**.

## What the app does natively

`src/lib/platform.ts` is the only place in the web code that knows about the
app. The app adds `UniHubAndroid/<version> (<code>) UniHubBridge/<level>` to the
user agent and gives
the server's own top-level page (not other sites, not frames such as displayed
email) a `UniHubAndroid` object that takes JSON messages:

| Message | What the app does |
| --- | --- |
| `saveFileStart`, `saveFileChunk`, `saveFileEnd`, `saveFileAbort` | Saves a file the page made (an attachment, an export, a recording) to Downloads, in pieces of 1.5 MB that the app confirms one by one. A WebView cannot download `blob:` links. From bridge level 4 (0.34.0) `saveFileStart` takes a `target`: `save` (Downloads, also when it names none), or `open` and `share`, which hand the finished file to Android's Open with or Share sheet as [below](#files-for-other-apps); any other target is refused. |
| `download` | Downloads a file the server streams (backups, the app update) with Android's download manager, which never gets the app's session. From the 0.28.0 app the request it starts with must be a [download ticket](#files-for-other-apps) URL or the public app update (`/downloads/unihub.apk` exactly: no query, fragment, user info or encoded alias) of the server's own address; anything else is refused with "Could not save the file". The download manager follows redirects without asking the app, so this check covers the first request only and relies on those two endpoints never redirecting, which they do not; a redirect would still carry no cookie, and an update is installed only when it is signed by the installed app's signers. Earlier apps add the session cookie to the ticket URL; the server ignores it. For the app update (`/downloads/unihub.apk`) the app starts the installation itself when the download completes, at once while it is on screen, otherwise from its "UniHub update downloaded" notification or when it is next opened (`AppUpdate.kt`). Opened from the download manager's own notification, Android would count the download manager as the source and refuse it. Android asks once to allow UniHub to install apps (`REQUEST_INSTALL_PACKAGES`). Only a copy in the app's cache is installed that is this app, signed with the installed app's key, in a version not older than the installed one (`UpdateCheck.kt`); anything else is deleted, also from Downloads, and the app says that nothing was installed. The app hands the copy to Android in an install session of its own (`PackageInstaller`), and Android asks the person to confirm it. The session names no permission, so every switch stays as the person set it; Android's installer, given the file (from a browser or the Files app, and by apps up to 0.50.6), turns full-screen call screens off with every install. Android closes the app to install the update and does not open it again. Cancel ends it without a word; when Android fails to install it, the app says so. |
| `fileAction` (`action`: `open`, `save`, `share`; `url`, `name`, `mime`, with an `id`) | "Open with…", "Save to Downloads" and "Share" for a server file, by a [download ticket](#files-for-other-apps) URL; answers with the same `id` and `ok` or an `error` once Android has the file. From bridge level 2 (0.25.0). |
| `shared` (`action`: `list`, `read`, `done`; with an `id`) | What another app [shared to UniHub](#sharing-to-unihub): `list` answers the shared `title` and `text` and the `files` (`name`, `type`, `size` where the other app states it) or `empty`; `read` (`index`, `offset`) answers the next piece of one file, at most 1.5 MB, as base64 `data` with `done` at its end. `done`: the new email it went into was sent or closed, so the next share is not added to it (earlier apps answer that they do not know it). From bridge level 7. |
| `changeServer` | Forgets the server and shows the connect screen. |
| `theme` | Colours the status and navigation bars like the page (UniHub's own light/dark setting, not the phone's). |
| `haptic` | One tick of touch feedback on the page's view, sent when a swiped mail row starts to count: `GESTURE_THRESHOLD_ACTIVATE` from Android 14, `CONTEXT_CLICK` below. Needs no permission and follows the phone's own touch-feedback setting. From the 0.40.3 app; earlier apps ignore a message they do not know, so the page sends it to every app and the bridge level stays 6. |
| `notifications` (`action`: `status`, `enable`, `disable`, `background`; with an `id`) | Settings → Notifications: reads or changes this phone's notifications and answers with the same `id`, `ok`, an `error` or the `state` (`enabled`, `endpoint`, `permission`, `background`, `connected`). From 0.22.1; the page sends it only to apps with version code 22001 or later. |
| `appLock` (`action`: `method`, `authenticate`, `configure`, `state`, `release`, `lock`; with an `id`) | The [app lock](#app-lock): `method` answers how the phone can unlock (`biometric`, `device_credential` or `pin` when it has no screen lock) and what the app can do; `authenticate` asks the phone's own lock and answers `ok`, `cancelled`, `lockout`, `unavailable` or `pin`; `configure` takes the page's lock settings and the screenshot policy, sent at every start; `state` answers whether a return is due and whether the cover is up; `release` takes the cover down once the page shows its lock screen or (`unlocked: true`) what it unlocked; `lock` locks at once. The app also tells the page `{type: "appLock", event: "locked" \| "unlocked"}` without an id. From bridge level 3 (0.29.0). |

The bridge level says which messages the app understands: apps up to 0.24
send none and count as level 1 (everything above except `fileAction`,
`appLock` and the `target` of `saveFileStart`), 0.25.0 is level 2, 0.29.0
level 3, 0.34.0 level 4, 0.35.0 level 5 (calls), 0.36.0 level 6 (group
calls placed from the app) and 0.47.5 level 7 (sharing to UniHub). The page offers a feature only to apps whose level has it, so a
development build needs no version number of its own.

**System Back** walks back one layer per press, like a browser's history of
what the person opened in UniHub: the app first asks the page
(`window.UniHubBack`, `systemBack` in `src/lib/platform.ts`), which closes the
top dialog, sheet or menu as Escape does, else a screen's open detail (the mail
reader, as its own back arrow; a chat opened from a notification shows the
chats first) and answers `true`. Otherwise, also with a server that has no
such function or no answer within a second, the app goes to the previous page
of this server in its WebView's history, never to a sign-in page, and leaves
the app only when there is none.

Links to other sites, `mailto:` and `tel:` open in the matching phone app
(a `mailto:` link in UniHub's composer when UniHub is that app, below). The
sign-in at Microsoft or Google for a mailbox of either opens in the phone's browser
through the bridge's `openExternal`, which every version of the app has, while the
page waits for its result ([Google](GOOGLE.md#signing-in)). File
inputs open Android's file picker; from 0.25.0 the app gives the page its own
copy of each picked file (WebView 133 on Android 16 reads the picker's
addresses as empty files), kept and deleted like the copies for other apps
below. A pick is copied up to 3.9 GB in all (the largest upload the server
accepts, a backup import) and only while the phone keeps 256 MB free; a file
over that, or one that cannot be read, is left out, and the app names it and
the reason in a dialog. Only another app's `content://` file is read: a
picker that answers with a `file://` address, or one of the app's own, gets
the file named as unreadable. Copies still being made when the session ends stop
and are deleted, and the page gets none of them. Recordings ask for the
microphone through Android's permission prompt.

### Email links

From 0.31.0 UniHub can be the phone's email app: an email link (`mailto:`,
through Android's `SENDTO` or `VIEW`) in a browser or another app opens
UniHub's composer with the link's to, cc, bcc, subject and body, as plain
text (`Mailto.kt`). Other headers are ignored, nothing is attached and
nothing is sent by itself. An app that adds the fields as extras of
`SENDTO` (`EXTRA_EMAIL`, `EXTRA_CC`, `EXTRA_BCC`, `EXTRA_SUBJECT`,
`EXTRA_TEXT`) gets them added too. The link waits while the app connects to
its server and while the person signs in, and opens behind the app lock until
it is unlocked. Sharing to UniHub is described [below](#sharing-to-unihub).

Android has no "default email app" setting: the first link asks which app to
use, and **Always** with UniHub makes it the one. To change it later, clear
the choice of the app used now (Android's Settings → Apps → that app → Open
by default → Clear default preferences, the same on GrapheneOS), then pick
UniHub with **Always** at the next link. A server
before 0.31.0 opens the composer without the cc and bcc.

### Sharing to UniHub

From 0.47.5 UniHub is one target, "UniHub", in Android's share sheet for
text, links and any file (`SEND`, `SEND_MULTIPLE`), and opens a calendar or
contact file (`VIEW` of `text/calendar`, `text/vcard` or `text/x-vcard`, as
the Files app or a browser's download does). Android's Contacts app shares a
contact as such a vCard. The app keeps only the other app's `content://`
addresses with the read permission that came with the intent, and the
shared text and subject, and opens the page `/share`. The page reads the
files through the bridge's `shared` message in pieces and uses its usual
paths; the app copies, uploads and keeps nothing itself, and the session
never leaves the page. A `file://` address, one of the app's own, or an entry
of the phone's contacts other than such a vCard is not read, shared or
picked. The page offers:

- **Text, links and files: a new email.** The text is the start of the
  message, a shared subject its subject, and the files are attached. Nothing
  is sent by itself. The composer's limits apply (20 files, 15 MB each,
  25 MB together); when one file is over them, none are attached and the
  composer says why.
- **One calendar file: Add to Calendar** (the default) **or Attach to a new
  email.** The import is the same as Calendar's: a new calendar of its own,
  at most 100 events and 512 KiB, no replies, reminders or updates.
- **One contact file: Add to Contacts** (the default) **or Attach to a new
  email.** Contacts' import opens with the file and shows what it holds;
  nothing is written before the person confirms there.

A file counts as calendar or contact by its name or type and by its first
line (`BEGIN:VCALENDAR`, `BEGIN:VCARD`); anything else goes into an email.
At most 64 MB come in from one share (the contact import's limit) and at
most 20 files; the page names what it did not take. The server checks every
limit again as it does for a picked file.

The share waits while the app connects to its server and while the person
signs in, as an email link does, and opens behind the app lock until it is
unlocked. A share that arrives before the page has asked for the one before
it, or within 10 seconds after, is added to it: both texts and all files
come in together. Once its new email is sent or closed, nothing is added to
it any more. What was shared counts as written, text like files: the new
email is saved as a draft by itself, and closing it before that asks. It is offered once: when the page leaves `/share`, the app forgets
it. A calendar or contact file left on its choice when the person signs out
is offered to whoever signs in next on that phone. With Mail, Contacts or Calendar and ToDo turned off, or without a mail
account for an email, the page says so and nothing is imported or written.
A server before 0.47.5 shows its "This page does not exist" page instead.

### Files for other apps

From 0.25.0 the attachment viewer in the app offers **Open with…**, **Save to
Downloads** and **Share** instead of Download and Open in new tab. The page
asks the server for a download ticket (`POST /api/files/tickets`, see
[architecture](ARCHITECTURE.md#download-tickets)) and passes its URL to the
app, which:

- fetches the file with the ticket alone, no cookie: the app's session never
  goes to another app or to Android's download manager;
- for Open with and Share, keeps a copy in its own cache and gives the app
  chosen in Android's sheet read access to that copy only (a FileProvider
  `content://` address), with the type the server named, or the extension's
  when the server only said "binary";
- for Save, writes it to Downloads (MediaStore), like a saved export.

Copies for other apps are deleted six hours after they were made (an app
may read a shared file some time later, a mail app when it sends; the app
cleans up whenever it is opened or comes back to the front, and refuses an
older copy at once) and all at once whenever the page shows the sign-in page
(signing out, a session ended elsewhere) or the app leaves the server. A ticket works once, so a download
that breaks off is started again from the page.

A chat file has no ticket: only the page can decrypt it ([Chat](CHAT.md)).
From 0.34.0 the app offers **Open with…** and **Share** beside Save on a
chat's file, its picture and PDF viewer and a voice message the page cannot
play. The page decrypts the file and sends it through the bridge as it sends
a file to Downloads, with the target `open` or `share`; the session never
leaves the page and the app decrypts nothing. The name and the type are
the sender's choice: the app makes the name one file name of at most 200
characters with no path in it, writes the copy only into its cache folder
for shared copies, and hands Android's sheet the type if it is well formed
(else the extension's). Open with never names an app package: such a file, a
mail attachment too, goes to the sheet as a plain file, so Android's
installer is not offered for a file someone sent. The copy is kept and deleted like the copies above,
and a hand-over that is cancelled, fails or ends with the session leaves none.
UniHub leaves itself out of the sheet, although it takes shares from other
apps, and the chosen app gets read access to that one copy. Chat's
screenshot block stays on; handing a file to another app is the person's
own act. An app before 0.34.0 saves chat files and shows them in the page's
viewers only.

Exports (Settings → Export my data) and an administrator's backups (Admin ›
Backups) download the same way: the page asks for an `export-archive` ticket
(an app before 0.42 asks with the old name `backup-archive`, still accepted
until the next release) or an `instance-backup` ticket and passes its URL to
the `download` message, and Android's download manager fetches it without the
session cookie. Its first use opens a download grant: for an hour the same URL
fetches this one file again, with ranges, so the download manager can resume a
large file on a flaky network. The file is encrypted and useless without its
password or key, which never travels with the link; ending the session ends
the grant. The app update
(`/downloads/unihub.apk`) is public and needs no ticket.

### Keyboard

The app draws behind the status and navigation bars on every Android version
and makes room for them, a display cutout and the on-screen keyboard itself.
The WebView therefore ends exactly at the top of the keyboard, as a browser
page does when it resizes for it, and the page's own keyboard handling
(`visualViewport`) finds nothing covered. Before 0.25.0 this was so only from
Android 15; older versions resized the window themselves.

## Contacts on the phone

From 0.22.0 the app can keep the signed-in user's UniHub contacts in the
phone's own contacts, so the Phone app's caller name, WhatsApp, Messages and
other apps find them. From 0.22.3 this works both ways. From 0.26.0 the app
syncs every field both sides have with a server that lists `contacts-vcard`
in `GET /api/version` (0.26.0 and newer). From 0.40.2 the app does not sync
contacts with an older server; the apps up to 0.40.1 synced its 3+3 fields.

- **Turning it on.** Once signed in, with at least one contact or a shared
  address book for the phone, the app asks once per server: **Show contacts** or **Not now**. Android then asks for
  access to contacts. Later, Android's Settings → Accounts (Passwords &
  accounts on some phones) → Add account → UniHub asks again.
- **What is shared (0.26.0 servers).** The name with all its parts (prefix,
  given, middle, family, suffix), every phone number, email address, postal
  address, web address, messaging and SIP address, relation and nickname with
  its label, the organisation, department and job title, the birthday and
  anniversary (also without a year), the favourite star and the photo.
  Android's types are UniHub's labels, as in Android's own vCard export: all
  twenty phone types, custom labels as custom labels, and relations Android
  has no type for ("Colleague") as a custom label that comes back as that
  label. Messaging addresses are IMPP addresses (`xmpp:`, `skype:`, `sip:`
  for SIP addresses, a custom protocol's name otherwise). A value UniHub has
  no label for gets the phone's default (mobile for numbers). A name UniHub
  knows only as a display name ("Example Labs Reception") is the given name
  on the phone.
- **What is shared (older servers).** Each contact's first and last name,
  three phone numbers, three email addresses, company and job title. New
  numbers from UniHub are labelled mobile, like the vCard export of those
  versions.
- **What stays in UniHub.** Notes (every app allowed to read the phone's
  contacts could read them), categories and the details kept from imports. A write from the phone sends them back unchanged. A UniHub contact
  with nothing to show (no name, organisation, email or number) is left off
  the phone.
- **What stays on the phone.** Phonetic names, the organisation's job
  description, symbol, office and phonetic name, a second organisation, events
  other than the birthday and anniversary, the phone's own notes, group
  memberships and ringtones, and a value too long for UniHub (a number over 64
  characters, for example). Removing the UniHub account removes these with it (see Removal). A
  contact added on the phone with only a postal address, say, stays the
  phone's own until it gets a name, organisation, email or number.
- **Both ways.** The contacts belong to a "UniHub" account on the phone, named
  after the server. Contacts apps can add, edit and delete contacts there; the
  next sync does the same in UniHub, and UniHub's changes come to the phone.
  Contacts that Android moves into the account count as added, for example
  when the phone offers to move its own contacts after you pick UniHub as the
  place to save them. A contact added on the phone that has the same email
  address or phone number as one in UniHub is joined to it instead of being
  added twice. Each side then fills in what the other lacks. A field changed
  on both sides since the last sync takes UniHub's value; the name counts as
  one field. Lists (numbers, addresses, ...) are merged value by value, so
  adding one on each side keeps both; a value is the same when UniHub's key
  for it is ("+1 555 0100" and "+15550100"), and a number written
  differently on the phone is no change. A changed label or preferred value
  counts as a change of the value.
- **Photos.** A photo set or removed on one side follows on the other (UniHub's
  when both changed). UniHub converts a photo from the phone and Android
  scales one from UniHub; neither counts as a change, so a photo never goes
  back and forth. At most 200 photos move in one sync, and none on a metered
  network (mobile data, a metered Wi-Fi); the rest follow at later syncs. With
  an older server photos stay where they are.
- **Merges in UniHub.** A contact merged into another in UniHub (also "Merge
  all") leaves the phone, and the contact it was merged into brings every
  value. If the phone had changed the merged-away contact since the last
  sync, that change goes to the contact it was merged into first. These are
  UniHub's deletions, so they never ask "Too many deletions". Undoing a merge
  brings the contact back to the phone.
- **Deleting.** A contact deleted on the phone is deleted in UniHub, unless
  UniHub changed it since the last sync, even only its note; then it comes
  back with the change.
  Deleting ten or more contacts at once (and at least a quarter of them) is
  not passed on unasked. Android shows its "Too many deletions" notification
  instead, where they can be deleted in UniHub or brought back on the phone.
  A contact deleted in UniHub disappears from the phone, unless it was changed
  on the phone since; then it is added to UniHub again.
- **Keeping up.** Android syncs the account about every six hours and shortly
  after a contacts app changes it. The app also asks for a sync each time it is
  left (the moment edits or a sign-out most likely happened). Turning off sync
  for the account in Android's settings stops all of these and keeps the
  phone's copy as it is. A sync that fails or gets an incomplete listing
  changes nothing; a contact UniHub refuses is tried again at the next sync.
  A sync never writes over a contact that was edited on the phone while it
  ran; that edit goes with the next sync. With a 0.26.0 server a change is
  written with the contact's version: if it changed in UniHub meanwhile,
  UniHub refuses the write and the next sync merges both. Deletions, and
  every write to an older server, go to UniHub only if the contact is still as
  UniHub listed it a few seconds before; otherwise the next sync merges the
  newer version first. Those have no conditional write, so an edit made in
  UniHub in that very moment can still be overwritten, as between two open
  web pages.
- **Session.** The sync asks `GET /api/auth/me?background=1`,
  `GET /api/version` and `GET /api/contacts` (with `include=merged` on a
  0.26.0 server), and writes with `POST /api/contacts`, `PUT` and
  `DELETE /api/contacts/<id>` and the photo routes
  (`GET`, `PUT ?source=android` and `DELETE /api/contacts/<id>/photo`) like the
  contacts page, using the app's own WebView session cookie and its CSRF token.
  It needs no password of its own. A sync uses the session like the open app
  does, so while syncing is on the app's session keeps being renewed (21 days
  from the last use, up to the longest session lifetime; see
  [authentication](AUTH_ADMIN_SETTINGS.md#authentication-model)). The app
  passes a renewed cookie on to its pages, except while a page is signing in
  (the `/auth` page and five minutes after), so it never replaces a new
  session.
- **Removal.** Signing out in the app (also
  [without a connection](#signing-out-without-a-connection)), a session that ended (for example
  signed out on every device), or the Contacts module turned off removes
  UniHub's contacts from the phone at the next sync; signing in again brings
  them back. A contact the phone had not sent yet, or one holding something
  UniHub does not keep (see above), stays and syncs again when the same user
  signs in. Another
  user signing in replaces the contacts with theirs; what stayed of the
  previous user is never sent to the other user. Contacts saved on the phone
  belong to the user who last used the app (recorded when contacts are turned
  on). Contacts saved while no user was known (an app from 0.22.0 or 0.22.1
  that was signed out when it was updated) stay on the phone and are sent to
  no one. Connecting the app to another server,
  removing the UniHub account in Android's settings, or uninstalling the app
  removes the account and Android deletes its contacts, including what only
  the phone kept.
- **Shared address books (0.31.0 app and server).** With a server that
  lists `contacts-books`, the shared books the person keeps on their phones
  come to the phone too, Company included: each book is a read-only group of
  the UniHub account, named after the book, and its contacts are read-only
  copies in it (Company: name, email, the directory phone, job title and
  department). The choice of books is made in UniHub ("On my phones" per
  book) and applies to every phone of the person; every book is on by
  default. The books come one way, from the server: a copy edited or deleted
  on the phone (some contacts apps ignore the read-only flags) is written
  again from UniHub's at the next sync, keeping a star, ringtone or
  "send to voicemail" set on the phone, and nothing is sent to UniHub. A book
  switched off, no longer shared with the person (also after leaving the
  group that holds the share), deleted, or forbidden with the Contacts module
  or phone contacts leaves the phone at the next sync with its copies, which
  never ask "Too many deletions" and never become the person's own contacts;
  the phone is not told at once. Book copies are told apart from personal
  contacts by their own mark (`SYNC1` `book`, `SOURCE_ID`
  `<book id>:<contact id>`), so a book contact with the same UID as a personal
  one stays separate. Photos follow the same per-sync limits as personal
  ones. The sync reads `GET /api/address-books/phone`, then each book's
  `GET /api/address-books/<id>/contacts` and its photos. An app before 0.31.0
  shows no books; a 0.31.0 app with an older server shows none either.
- **Updating from an app before 0.26.0.** From 0.40.2 a contact the old
  3+3 sync linked is joined at the first sync as if it were new: each side
  keeps what the other lacks, a value both have stays once, and nothing is
  removed. One deleted on the phone before that sync is deleted in UniHub
  (to its bin): the old format has no record of UniHub's side to bring it
  back for.

Android keeps the contacts on the phone and other apps with the contacts
permission can read them (WhatsApp, for example, uploads phone numbers to find
its users). That is the reason it is a question, not a default. Those apps can
also change or delete the UniHub contacts on the phone, and such changes sync
to UniHub like your own; the deletion guard above still holds many deletions
for an answer.

## Notifications

From 0.22.1 the app shows UniHub's notifications (new mail, new events and
tasks, reminders, recording and sign-in notices) like any phone app, also
while it is closed. The server is the app's own push server: the app keeps one
connection to it, and no Google, Apple or other push service sees anything.

- **Turning them on.** Once signed in, the app asks once per server: **Turn
  on** or **Not now**. Settings → Notifications turns them on and off at any
  time and shows the state, as in a browser. Android then asks to allow
  notifications (Android 13 and newer) and whether UniHub may run in the
  background. Without the second, Android may pause the connection while the
  phone sleeps and notifications arrive late; Settings shows **Allow in
  background** until it is allowed.
- **The connection.** A foreground service holds
  `GET /api/notifications/android/stream`. Android requires it to show an
  ongoing notification, "Connected to <server>", in a silent channel; it can be
  hidden in Android's notification settings, and its **Turn off** action turns
  notifications off. The server sends a heartbeat every 45 seconds. The app
  replaces a connection that is silent for two minutes or changes network,
  reconnects with a growing pause after failures (at most five minutes), and
  at least every twelve hours. It starts again after the phone restarts and
  after an app update; a check every 15 minutes starts it if the phone ended
  it, which Android only allows to an app that may run in the background.
- **Encrypted for this phone.** Turning them on makes a key pair on the phone
  and registers its public half with the server (`POST
  /api/notifications/android/devices`), bound to the app's session like a
  browser's push subscription. The server encrypts every notification for it
  exactly as Web Push does (RFC 8291), so the same message could later travel
  through another route, such as a UnifiedPush distributor, without anything
  in it being readable on the way. The private key never leaves the phone.
- **Delivery.** The app shows a notification and acknowledges it (`POST
  /api/notifications/android/ack`); one not acknowledged within two minutes is
  sent again, and the app shows each one once. While the phone is offline its
  notifications wait on the server until they expire (a day for mail, two hours
  after a reminder was due) and are sent as soon as it connects, up to 200 at a
  time every 30 seconds. They are marked private: when the phone is set to
  hide sensitive content on the lock screen (Android's setting, not UniHub's),
  it shows only "New notification" there until unlocked. Channels
  for mail, reminders and events, recordings, and account notices can each be
  silenced in Android's settings. Tapping one opens its page in the app:
  from 0.44.0, when the page is already signed in and ready, through its
  router (`window.UniHubOpen`) without a reload, so a running call and
  unsaved text stay; a page that guards unsaved work (a running recording,
  an unsaved backup key) first asks whether to leave it. Otherwise the app
  loads the page's address, as before. A widget's tap takes the same way.
- **Several at once** form UniHub's own group, so Android does not make one,
  whose tap would clear them all. A tap on the folded group opens UniHub and
  clears nothing; unfolded, each opens its page and clears itself. The group's
  line goes with the last of them.
- **Session.** The connection uses the app's WebView session cookie, like
  [contacts](#contacts-on-the-phone), and its requests keep that session in use,
  so the app stays signed in while notifications are on, up to the longest
  session lifetime. Signing out in the
  app (also [without a connection](#signing-out-without-a-connection)), signing out every device, or an ended session closes the connection
  within a heartbeat, removes the shown notifications and stops the service;
  signing in again as the same user resumes it. Another user on the same phone
  gets them only after turning them on.
- **Another server.** Notifications belong to a server: connecting the app
  to another server stops them, and connecting back resumes them.
- **Chat messages** (0.33.0, [Chat](CHAT.md#notifications)) arrive over the
  same connection, in a channel of their own ("Chat messages"). The server
  cannot read them, and since 0.40.14 nothing of a message's text is sent
  with a notification: the app shows "New message" under the sender's name,
  and no name at the level **none**. (Until 0.40.13 the sender sealed the
  message's start to this phone's notification key; the app still opens
  such a preview from an older server.) Each conversation has one notification, replaced (and sounding
  again) by its newest message; tapping it opens the conversation.

## App lock

From 0.29.0 the app locks with the phone's own unlock ([App lock](APP_LOCK.md)
has the user's view and the limits). The page decides what is locked and draws
the lock screen; the app keeps the time while the page cannot run, covers the
page until it has shown its lock screen, and asks the phone.

- **Unlocking.** On Android 11 and newer the app uses BiometricPrompt with a
  fingerprint or face (`BIOMETRIC_WEAK`) or the phone's PIN, pattern or
  password (`DEVICE_CREDENTIAL`). On Android 10 it uses the phone's credential
  screen (KeyguardManager), because Android 10's BiometricPrompt cancels as soon
  as "Use PIN" is tapped. A phone without a screen lock answers `pin`, and the
  page asks for a UniHub PIN instead. The app declares `USE_BIOMETRIC`.
- **Time away** is measured on the monotonic clock from the moment the
  activity stops or the screen turns off. Rotating the phone is no time away,
  and neither are the screens the app opens itself: the file picker,
  permission questions, battery and notification settings, the share and open
  sheet, the installer and the unlock prompt (each counts for the one stop that
  follows it, ends when the screen turns off and expires after 15 minutes). A
  new process starts locked. The page's settings are kept per server, so a
  cold start covers the page before it loads.
- **The cover** is the page's background with the UniHub mark over the
  WebView. It goes up every time the app pauses with the lock on, so the
  recent-apps picture shows nothing, and at a cold start or a due return
  until the page releases it. Its own **Unlock** button appears after three
  seconds, for a page that failed to load. The app's contacts and
  notification questions wait until it is down, and a tapped notification's
  page loads behind it. From Android 13 the recents screenshot is also turned
  off while the lock is on.
- **Screenshots.** The window is secure (`FLAG_SECURE`) while the
  administrator forbids screenshots, also with the lock off, and always while
  the page is in Chat (under `/chat`, 0.33.0): Android then refuses
  screenshots and screen recording and shows the app blank in recent apps.
  Leaving Chat releases it. Apps before 0.33 do not block Chat and refuse a
  lock setting that names Chat: the page then gives them the setting without
  Chat, so they lock the other modules, and says "Update the UniHub app to
  lock Chat."
- **Files over the lock.** From 0.44.0 a file for Open with or Share that is
  ready only after the lock fell due is not handed to another app: the app
  says "UniHub locked before the file was ready. Unlock and open it again."
  and keeps no copy. A file that finishes while the app is already in the
  background no longer postpones the lock.
- **Notifications** show what the server sent, also while the lock covers
  their module: the person's detail decides ([App lock](APP_LOCK.md#while-unihub-is-locked)).
- **Contacts sync** keeps working while the device falls short of a required
  lock: its requests carry `X-Background-Sync: 1`, as every request of the
  app's own does, and the contacts routes stay open to them. Should an
  `APP_LOCK_REQUIRED` answer come anyway, the 0.29.0 app postpones the sync,
  as for `MODULE_DISABLED`, instead of skipping a contact.
- **Apps before 0.29** have no native lock: the page offers them the UniHub PIN
  and says that an update unlocks with the fingerprint.

## Calls

From bridge level 5 the app takes voice calls ([Chat](CHAT.md#calls) has the
server's side) through Android's own call handling, with Jetpack's
Core-Telecom library: Android counts a UniHub call like a phone call (one at a
time with the mobile network, headsets, cars and watches). The sound and its
connection are the page's own WebRTC code, in a WebView that belongs to the
call.

**What is native.** `Calls.kt` and `CallService.kt` hold the call in Telecom,
post the ring (a call-style notification, full screen over the lock screen,
with the phone's ringtone), run the answered or placed call in a foreground
service of the types `phoneCall` and `microphone`, and take the audio routes
and the mute of a car or headset from Telecom. `CallActivity.kt` is the call
screen: the server's `/call` page in its own WebView (its user agent says
`UniHubCallScreen`), shown over the lock screen for as long as the call lasts.
The proximity sensor turns the screen off at the ear while the earpiece
carries the call.

**One path for every call.** The main page of an app that takes calls (its
user agent says `UniHubCalls`) runs no call of its own: a call it hears of
first (the hint `chat.call`; the only ring while the app's notifications are
off) is handed to the app, which ignores a call it already knows; "Call" asks
the app to place one. No address places or answers a call: `/call?id=…` shows
a call, and what the person did natively (Answer on the notification, the lock
screen or a headset; a call placed with "Call") reaches the call page as a
message over its bridge. The page reports the call's state back; the app
makes the call active, ends it when the page does and words its notification
from it. Whatever the app ends by itself (Decline, Hang up on the
notification, Back, Telecom, a call that never connects) it also tells the
server with the app's session (`POST /api/chat/calls/:id/end`), so a page
that died leaves nobody ringing; offline, the server's own time limits end
the call.

**Rules.** The ring stops by itself 45 seconds after it began, at the
server's `end`, or when the open page sees the call stop ringing. A second
ring while a call rings or runs, a call Telecom refuses (a mobile call, the
person switched UniHub's calls off in Android's settings) or one Telecom does
not take within 10 seconds ends at the server as failed. A call answered here
that has not connected within 30 seconds ends as failed. When Telecom asks to
hold the call (a mobile call answered), the UniHub call ends: there is no
hold. "Open chat" and "Open UniHub" on the call screen ask Android to unlock,
then open the app there, which locks as always; the call screen and its call
stay behind it, and the call's notification brings them back. While UniHub
is locked, answering shows only the call, with the name hidden. The call
screen asks the app how the lock stands; without an answer the name stays hidden.

**Permissions.** `MANAGE_OWN_CALLS` (the app's own calls in Telecom),
`USE_FULL_SCREEN_INTENT` (the ring over the lock screen; without it Android
shows a banner), `FOREGROUND_SERVICE_PHONE_CALL` and
`FOREGROUND_SERVICE_MICROPHONE` (the call keeps running with the screen
off), all granted at install. The microphone (`RECORD_AUDIO`) is asked
before the first call, at "Call" or from Settings › Chat › "Calls on this
phone", because Android cannot ask over the lock screen. The library's
`BLUETOOTH_CONNECT` and its mute receiver are removed from the manifest:
Android 14 and later name Bluetooth routes themselves, and the library reads
names only after checking the permission.

**Set-up.** Settings › Chat › "Calls on this phone" shows the microphone,
full-screen call screens, notifications (calls ring while the app is closed
only while UniHub's notifications are on here) and "Allow in background"
(reliable rings while the phone sleeps), each with "Allow…" opening Android's
question or setting. While full-screen call screens are off (Android 14 and
later, where an app can lose them), Chat says so above the chats with the same
"Allow…". The app keeps no flag for them: it reads Android's grant whenever the
app comes back to the front and never opens Android's page by itself, so a switch found off
after an app update was turned off by Android or its installer, not by UniHub.
An update from inside the app leaves the switch as it was; installing the APK
from a browser or the Files app turns it off (the `download` message
[above](#what-the-app-does-natively)).

**Group calls.** A group chat's call is one Telecom call, named as the
server's notification is ("<starter> in <chat>"); Telecom is not told of the
people, the call screen's page shows them. It rings by the same `call`
notification and Answer joins it, so an app of bridge level 5 rings for
group calls and answers them. From bridge level 6 the app also places one:
"Call" or "Join" in a group chat sends `place` with the chat's
`conversationId` in place of `userId`, and the call screen's page starts or
joins the chat's call. In an older app those buttons are greyed: "Update
the UniHub app to start group calls." The "started a call" notification
(`call_started`) is an ordinary one in the Chat channel and only opens the
chat. A phone that cannot
take a group call's ring (a mobile call, Telecom refusing) reports it
failed, which changes nothing for the call: the person's other devices go
on ringing, and they can join from the chat afterwards. When Telecom takes
the call away for an answered mobile call, the phone leaves the group call,
which goes on for the others.

**Capability.** The app reports `calls: true` in its lock report only where
it can take a call: Android 11 or later, a WebView with the web-message
feature, and Android's call handling on the phone. Only then does the server
ring it by its notification connection.

**What does not work.**

- **A headset or car answering with nothing of the app on screen** (full-screen
  call screens off, or another app in front): Android gives the app neither
  its call screen nor the microphone then. The call is not answered at the
  server yet; the notification says "Not connected yet" with "Open UniHub to
  talk", which opens the call screen, answers and brings the sound. If the
  caller gives up first, it ends here and is a missed call.
- **No hold**, transfer or adding a person to a call between two people;
  nothing in the phone's own call list (the history is in the chat); no
  UniHub screen in the car ([In the car](#in-the-car)).
- **Android 10** has no calls in the app: the app rings like a browser while it
  is open.

### In the car

A UniHub call is a call in Android's call handling, so with the phone
connected to Android Auto it shows in Android's own call view on the car
screen: it rings there, and it is answered, muted and hung up from the car,
with the sound through the car. This needs nothing of its own in the app
(Android 11 and later, as every call) and has not yet been checked in a real
car.

- **At the Chat detail `none`**, the car shows "Incoming call" without the
  caller's name, as the phone does.
- **With the phone unlocked and another app in front**, an answer from the
  car is not answered at the server yet: the call waits for "Open UniHub to
  talk" on the phone (see "What does not work" above).
- **No UniHub screen in the car.** Starting a call from the car, with lists
  of chats and contacts, would need a car app, and Android Auto shows a car
  app only when it was installed from Google Play. UniHub's app comes from
  the server, so there is none.

## Signing out without a connection

Only the server can end a session, so without a connection the page notes the
sign-out and the WebView keeps the session cookie until the server has been
told. The app sees that note on the sign-in page (a server from 0.49.0) and its own
parts stop using that session at once: UniHub's contacts leave the phone at the
next sync, the notification connection closes and its notifications go, the
widgets are emptied, and nothing is sent for a call. The next sign-in is a new
session, which they use again.

## Home-screen widgets

From 0.32.0 the app has two widgets: **Calendar** (the next 14 days) and
**ToDo** (the open tasks, with a tick). Both read one answer,
`GET /api/widgets` (`api/src/contracts/widgets.ts`), and only from a server
that lists `calendar-widgets` in its [handshake](#version-handshake); an
older server gets "The server needs an update for widgets". The app keeps
that one answer app-private (`Widgets.kt`), together with the server and a
hash of the session it came from.

- **What they show** is the server's decision. Calendar lists the events of
  every calendar the person has on (their own, those shared with them, group
  and organisation calendars), at most 50, each date of a repeating event as
  its own row; a free/busy calendar shows "Busy". ToDo lists at most 50 open
  tasks of the lists the person has on, in their own order, with the date in
  words and an overdue mark; a repeating task appears once among those not
  yet due (once per list, as on the ToDo page). The titles follow the person's notification detail and the
  administrator's least detail: at "none" events read "Event" and tasks have
  no title and no tick. The app lock does not hide the widgets; the
  notification detail is the setting for that.
- **The tick** marks a task done through the app's own session
  (`PUT /api/calendar/events/:id/todo-status`), only where the person may
  edit the list; it works while the app is locked. It is sent at once or not
  at all, and the task stays when it fails: without a connection the app
  says to check it, and when the server says no (the task is gone, changed
  or no longer the person's to tick) it says to open UniHub. The circle is a
  48dp target; it is faint where the person cannot tick.
- **Taps**: the header opens the widget's page, an event its dialog in
  Calendar (`/calendar?event=`), a task ToDo at that task (`/todo?task=`),
  through the way a tapped notification takes.
- **Times** are in one zone in both widgets: the zone the server wrote the
  tasks' dates in (`time_zone` of the answer), which is the person's own
  zone as on UniHub's pages, or the phone's when they set none.
- **Refresh**: every 30 minutes (a `JobScheduler` job while a widget is
  placed), when the app comes to the front or goes to the back, after a
  tick, and when a calendar or ToDo notification arrives. Without a
  connection the last answer stays, with "No connection. Updated 14:05"
  under the rows; when the server answers with an error, "Server error.
  Updated 14:05".
- **Look and sizes**: a widget is a small UniHub page in the phone's light
  or dark theme (the page colour, a border, the app's blue for the one
  action), resizable from 3 by 2 cells to the whole screen. From about 300dp
  wide the type is larger and a title takes two lines; the size comes from
  the widget's options on every Android version. Calendar groups events
  under their day (one that began earlier and still goes on under today) with start and end beside the calendar's colour; ToDo
  shows the count of open tasks, the date in words and overdue in the
  warning colour. The widget picker shows a picture of each
  (`res/drawable-nodpi/widget_*_preview.png` and its night twin, cut from
  the emulator test's pictures). The checks and approved pictures are W-01
  to W-05 of [UI acceptance](UI_ACCEPTANCE.md).
- **Emptied** before anything is fetched when the person signs out, another
  person signs in or the app changes server; and with one line and "Open
  UniHub" when the server refuses the answer: Calendar turned off
  (`MODULE_DISABLED`), two-factor sign-in due (`TWO_FACTOR_REQUIRED`) or the
  app lock required (`APP_LOCK_REQUIRED`).
- Android 10 and 11 use the same list service as newer versions
  (`RemoteViewsService`).

## Version handshake

`GET /api/version` is public, so the app can recognize a server before signing
in:

```json
{ "app": "unihub", "server": "0.40.13", "protocol": 1, "minApp": "0.39.2",
  "features": ["android-notifications", "contacts-vcard", "contacts-books", "calendar-widgets"],
  "android": { "url": "/downloads/unihub.apk", "versionName": "0.40.13", "versionCode": 40013, "size": 117323, "sha256": "…" } }
```

`android` is `null` when the image was built without the app. Rules for
changing the handshake are in `api/src/services/app-version.ts`: add features
instead of raising the protocol, and remove something only after `minApp` has
moved past every app that uses it. The app's version follows the server's:
0.21.0 is version code 21000.

## Building

The Dockerfile's `android-1` stage builds the APK with the Android SDK
and Gradle (`android/scripts/build-apk.sh`) and copies it to
`/app/downloads/unihub.apk`; Nginx serves it at `/downloads/unihub.apk`. Build
an image without the app with `--build-arg UNIHUB_ANDROID=0`; the page then
offers only the web app.

The app's libraries are AndroidX's `webkit`, `core` and `core-telecom` (calls
through Android's call handling) with the Kotlin libraries they need; none
talks to the network or needs Google Play services
([THIRD_PARTY_NOTICES.md](../licenses/THIRD_PARTY_NOTICES.md#android-app)).

Gradle checks dependencies and build plugins against `android/gradle/verification-metadata.xml`.
For dependency updates, including Dependabot pull requests, use an empty
`GRADLE_USER_HOME` so Gradle fetches parent metadata too. From `android/`, run
`./gradlew --write-verification-metadata sha256 testReleaseUnitTest assembleRelease assembleDebug lint`
without a release key. Check new hashes against the publishers' artifacts before
committing the XML with the update. Investigate any changed hash for an unchanged version.

Android's build tools run only on x86-64 Linux, so this stage always builds as
`linux/amd64`. On an ARM machine (Apple silicon, a Raspberry Pi) Docker needs
x86-64 emulation: Docker Desktop has it; on Linux install it once with
`docker run --privileged --rm tonistiigi/binfmt --install amd64`. Images built
without the app need no emulation.

### Signing key

Android installs an update only when it is signed with the same key as the
installed app. Losing the key means every user must uninstall the app, and lose
its local data, to get the next version. Back it up like the database
encryption key.

- **Official images** are signed with the key in the repository secrets
  `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. CI refuses to
  publish an image without them. Create the key once:

  ```sh
  keytool -genkeypair -keystore unihub-release.jks -alias unihub \
    -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=UniHub"
  base64 -w0 unihub-release.jks   # the value of ANDROID_KEYSTORE_BASE64
  ```

  Use one password for the keystore and the key; it is
  `ANDROID_KEYSTORE_PASSWORD`. A PKCS12 file works as well
  (`openssl pkcs12 -export -name unihub`, alias `unihub`). Keep the key file
  out of the repository.
- **Images built without a key** (pull requests from forks, local builds) get a
  throwaway key. Such an app cannot be updated from another image: uninstall
  it first.
- **Self-built images** can use their own key:

  ```sh
  base64 -w0 my-key.jks > /tmp/keystore.b64
  docker build --secret id=android_keystore,src=/tmp/keystore.b64 \
    --secret id=android_keystore_password,src=/tmp/keystore-password \
    --build-arg UNIHUB_ANDROID_SIGNER=my-key .
  ```

  `UNIHUB_ANDROID_SIGNER` is any name for the key; the build stops without it.
  Docker's build cache does not notice a changed secret, so use a new name
  whenever the key changes, or a cached app signed with the old key ends up in
  the image.

## Development

Develop features in the browser as usual. To try the app:

1. Open `android/` in Android Studio, or build with `cd android && ./gradlew assembleDebug`
   (needs JDK 17 or newer and the Android SDK).
2. Start the API and `npm run dev`, then `adb reverse tcp:8080 tcp:8080` so
   the phone reaches the dev server as `localhost`, which keeps service workers
   and cookies working without certificates.
3. Connect the app to `http://localhost:8080`. In the emulator,
   `http://10.0.2.2:8080` reaches the computer as well.

CI starts the built app on Android emulators (`android/scripts/launch-test.sh`):
a first start, "Open in app" with the app closed, connecting by the typed
address, and a start with a saved server whose page reported a theme. For the candidate app (`--candidate`) the
question to connect must also come back after a font size change recreates
the activity. It fails on any crash. To run it locally, start an emulator and
pass the APK. `tools/e2e/android/connect-link.test.mjs` cold-starts the debug
app from the link ten times (`UNIHUB_E2E_CONNECT_STARTS`), with and without a
saved server, and recreates it while the question is open and while the
server is being checked.

`android/scripts/notifications-test.sh` checks notifications against a stub
server that encrypts like UniHub with its own implementation: the question
after signing in, turning them on from the page (or from the question where
the WebView has no message bridge, as on the Android 10 emulator), a
notification shown with its text, a locked phone set to hide sensitive content
showing only "New notification" (Android 11 and newer; the Android 10 image
cannot unlock again after a PIN),
acknowledged, opened by a tap, not shown twice, received with the app in the
background, a reconnect after an app update, sign-out removing them, signing in
again, and turning off from the page and from the ongoing notification.

`android/scripts/contacts-test.sh` checks contacts on the phone against a
stub server with synthetic contacts that also takes writes like the contacts
API: accepting the question, the phone's number lookup (what the Phone app
uses) finding the names, notes staying off the phone, changes and deletions
on the server, contacts added, edited and deleted on the phone reaching the
server with its notes kept, a phone contact joined to the same person in
UniHub, many deletions waiting for an answer (undone, then confirmed), a
contact not yet sent surviving a sign-out, a sync started by Android with the
app closed, another user, a session that ended, signing in again and moving
to another server. Then the phone's own address, birthday, middle name, web
address and fourth number reach it without duplicates (also a number
it already had, written differently), every kind and label goes both ways,
a photo comes to the phone and goes again, an edit in UniHub during a write is
not overwritten (409), "Merge all" of twelve groups leaves the phone without
"Too many deletions", a merged-away contact changed on the phone gives that
change to the survivor, and an undone merge comes back. Given the previous
release's app, both parts start there and update to the candidate. CI runs it
on every emulator after the support window.

`tools/e2e/android/contacts.test.mjs` runs the debug app against a real
server (the e2e stack): a contact with five numbers and
four emails shown with its labels and every kind going both ways, photos both
ways (the debug build's `TestContactPhoto` sets a phone photo, which adb
cannot), and "Merge all" of twelve groups plus an undo.

`scripts/android-server-check.mts` runs the release-built apps against real
servers on the Android 16 emulator: the image the run built and the earlier
releases' images, each with an empty database and synthetic people. It drives
the app through Android's accessibility tree, since a release build's WebView
cannot be inspected, and confirms each step through the API: connecting,
signing in with and without a two-factor code, reopening, an upload from the
document picker, a recording after the microphone permission, the download of
that recording's bytes, and signing out. To run it against a local
`tools/e2e/stack.sh` with an emulator:
`UNIHUB_ANDROID_ADMIN=admin@example.com:<password> node scripts/android-server-check.mts --local <stack url> --apk <apk>`.

Every CI run keeps the app it built under **Artifacts** (`unihub-android-app`)
for trying it on a phone without publishing an image. Runs from this
repository are signed with the release key, so that app updates an installed
one.

Debug builds allow inspecting the WebView from `chrome://inspect`. To see the
install offer in development, point `UNIHUB_DOWNLOADS_DIR` at a folder with
`unihub.apk` and `unihub-android.json` before starting the API (the Vite dev
server does not serve the file itself).

Test on real phones (at least two brands) before a release that changes the
app.
