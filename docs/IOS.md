# iPhone app

The iPhone app is a thin shell around the UniHub web pages, like the
[Android app](ANDROID.md). It opens the person's own server in a web view
(WKWebView), so its screens always match the server's version and every
feature is written once in `src/`. Native code (`ios/`, Swift with Apple's own
frameworks only) covers what Safari cannot do: the Face ID lock, black
screenshots, files for other apps, contacts in the iPhone's own contacts and
two widgets.

It needs **iOS 26 or later** on an **iPhone** (not an iPad), and the native
screens are in English. It is not in the App Store yet: each build is
published on the project's
[GitHub releases](https://github.com/mrksrus/selfhost-unihub/releases) and
installed from a computer with Sideloadly, as the
[install guide](#install-with-sideloadly) below describes.

Read this page before you start. In short:

- Notifications appear and calls ring **only while UniHub is open**. For
  notifications while it is closed, add UniHub to the Home Screen from Safari
  as well ([Notifications](#notifications)).
- With a free Apple ID the install **runs out after 7 days** and must be
  refreshed from the computer ([Refreshing](#refreshing-before-the-7-days-end)).
- The server needs **HTTPS** with a certificate the iPhone trusts, and
  **UniHub 0.44 or later** for anything beyond what a browser does
  ([Browser mode and app mode](#browser-mode-and-app-mode)).
- The App Store app will come later under another identity, so moving to it
  is a fresh install: you sign in again, set your lock again and approve the
  chat device again with your chat passphrase.

## The two files

Every build has two files and a checksum list:

| | `UniHub.ipa` | `UniHub-full.ipa` |
| --- | --- | --- |
| What it is | The app alone | The app and its widget extension |
| Signature | None; Sideloadly signs it with your Apple ID | Ad hoc, with one entitlement: the App Group the widgets share with the app |
| Widgets | None | Calendar and ToDo |
| Status | The file to install | **Experimental.** Whether a free Apple ID can sign the App Group is not confirmed yet; it may fail to install or show no widgets |
| Everything else | The same | The same |

Take **`UniHub.ipa`** unless you want to try the widgets. Both files carry
the same app with the same bundle ID, so one can later be installed over the
other and the app keeps its data.

With a free Apple ID, Sideloadly may install `UniHub-full.ipa` without its
App Group. **Widgets** in the iPhone's Settings → Apps → UniHub then says "No
shared data", and the widgets cannot show anything
([When something goes wrong](#when-something-goes-wrong)).

The pre-release builds are published as "UniHub for iPhone" with a build
number, such as 0.44.0-b5; a release attaches the same three files to its release page. A pre-release
build also has **Device check** on its connect screen: a page bundled in the
app that tries the Face ID prompt, the lock cover, the black screenshot, the
file sheet and a notification without a server. A release build has none.

## Install with Sideloadly

[Sideloadly](https://sideloadly.io/) is a free program for Windows and macOS
that signs an `.ipa` file with your Apple ID and installs it on an iPhone
connected to the computer. These steps were written for Sideloadly 0.80 and
iOS 26. Apple and Sideloadly change details between versions; when a screen
looks different, the wording on it wins.

### Before you start

- An iPhone with iOS 26 or later, its passcode and a cable.
- A computer with Windows 10 or 11 or a current macOS.
- An Apple ID with two-factor authentication. A free Apple ID works; what it
  allows is in [step 4](#4-sign-in-with-an-apple-id). Sideloadly signs in to
  Apple with this Apple ID and its password, so you may prefer a second Apple
  ID made only for installing apps.
- Your UniHub server's address, reachable over HTTPS.

There is nothing to switch on beforehand: the Developer Mode switch of
[step 6](#6-turn-on-developer-mode) appears only after the first install.

### 1. Download the file and check it

1. Open the [releases page](https://github.com/mrksrus/selfhost-unihub/releases),
   open the newest release (every one since `v0.49.0` has the current files,
   also when the iPhone app did not change; the "UniHub for iPhone …" entries
   are test builds) and
   download `UniHub.ipa` (or `UniHub-full.ipa`) and `SHA256SUMS` into one
   folder.
2. Check that the file arrived unchanged. The line for your file in
   `SHA256SUMS` must show the same checksum as the command prints:
   - **macOS** (Terminal, in that folder): `shasum -a 256 UniHub.ipa`
   - **Windows** (PowerShell, in that folder):
     `Get-FileHash .\UniHub.ipa -Algorithm SHA256` (upper and lower case do
     not matter)

   For `UniHub-full.ipa`, put its name in the command instead.

   A different checksum means a broken or altered download: delete it and
   download it again.

### 2. Install Sideloadly

**Windows.** Sideloadly needs Apple's iTunes and iCloud in their **web
versions**, not the ones from the Microsoft Store:

1. If iTunes or iCloud came from the Microsoft Store, uninstall them first
   (Windows Settings → Apps).
2. Install iTunes and iCloud from the links on [sideloadly.io](https://sideloadly.io/)
   ("Web iTunes" for your Windows, 64-bit on almost every computer, and "Web
   iCloud"). Apple's own iTunes page offers the same 64-bit download; Apple's
   iCloud page now offers only the Microsoft Store version, so use
   Sideloadly's link for iCloud.
3. Download Sideloadly for Windows from [sideloadly.io](https://sideloadly.io/)
   and install it.

**macOS.** Download Sideloadly for macOS from
[sideloadly.io](https://sideloadly.io/), open the `.dmg` and move Sideloadly
to Applications. If macOS says the developer cannot be verified, open
System Settings → Privacy & Security and choose **Open Anyway**. Current
versions need no Mail plug-in; Sideloadly may ask to control "System Events",
which only serves the older Mail plug-in method and can be refused.

### 3. Connect the iPhone and trust the computer

1. Unlock the iPhone and connect it to the computer with the cable.
2. The iPhone asks **Trust This Computer?** Tap **Trust** and enter the
   iPhone's passcode. On Windows, iTunes may ask first whether the computer
   may access the iPhone: choose **Continue**. On a Mac, Finder may show the
   iPhone with a **Trust** button.
3. Open Sideloadly. The iPhone appears under "iDevice".

If the iPhone does not appear, see [When something goes wrong](#when-something-goes-wrong).
Sideloadly can also install over Wi-Fi once the cable has connected the
iPhone once; that is only needed for [automatic refresh](#refreshing-before-the-7-days-end).

### 4. Sign in with an Apple ID

Enter the Apple ID's email address in Sideloadly's "Apple account" field.
When you start the install, Sideloadly asks for its password and then for the
two-factor code Apple sends to your devices. Do not use an app-specific
password: Sideloadly accepts one only for a paid developer account.

A **free Apple ID** (Apple's "personal team") allows:

- **7 days.** The signature, and with it the app, runs out 7 days after the
  install. The app then does not open until it is refreshed; its data stays
  on the iPhone meanwhile.
- **3 apps** installed this way on one iPhone at a time.
- **10 App IDs in 7 days.** Each bundle ID an install registers counts, and
  each App ID expires after 7 days. `UniHub.ipa` uses one, `UniHub-full.ipa`
  two (the app and its widgets). Installing the same app again with the same
  bundle ID registers nothing new.
- **3 iPhones** per Apple ID, each counted for 7 days.

### 5. Choose the options

Drag `UniHub.ipa` onto Sideloadly's IPA field (or click it and choose the
file). Then check the options. Sideloadly explains each one when you hold
the pointer over it.

| Option | For UniHub |
| --- | --- |
| Signing mode | **Apple ID Sideload**, the default. The other modes do not sign the app with your Apple ID, and an unsigned app does not install. |
| Auto-refresh (on by default) | Leave on if you want Sideloadly to refresh UniHub before the 7 days end ([below](#refreshing-before-the-7-days-end)). |
| **Advanced options:** | |
| Change bundle ID | Leave off. Turn it on only if Sideloadly reports that the bundle ID is not available; then enter one of your own, such as `io.example.unihub`, and use that same ID for every later install. |
| Change app name, app icon | Leave as they are. |
| Change the minimum iOS version | Leave as it is. UniHub needs iOS 26. |
| Remove limitation on supported devices | Leave off. UniHub runs on iPhones only. |
| App file sharing (`UIFileSharingEnabled`) | Leave off. It would show the app's own folder in the Files app; UniHub hands each file over through its own sheet. |
| Remove app extensions | `UniHub.ipa` has none. With `UniHub-full.ipa`, removing the widget extension makes it the same as `UniHub.ipa`. |
| Tweak injection (dylibs, frameworks, Sideload Spoofer) | **Never.** Code added to UniHub runs with your sign-in and your chat keys. |
| Anisette, logs, hide sensitive info | Leave at their defaults. |

Click **Start**. Sideloadly signs in to Apple, signs the app and installs it;
the log ends with "Done". UniHub's icon appears on the iPhone.

### 6. Turn on Developer Mode

iOS runs an app signed with an Apple ID only in Developer Mode. You turn it
on once per iPhone; the switch appears only after such an app is installed.

1. On the iPhone open **Settings → Privacy & Security**, scroll down to
   "Security" and tap **Developer Mode**.
2. Turn **Developer Mode** on. iOS warns that it lowers the iPhone's
   security; tap **Restart**.
3. After the restart, unlock the iPhone. iOS asks once more whether to turn
   on Developer Mode: tap **Enable** and enter the passcode.

### 7. Trust the developer

iOS opens an app signed with an Apple ID only once that Apple ID is trusted
as a developer on this iPhone. Opening UniHub before this shows "Untrusted
Developer".

1. Open **Settings → General → VPN & Device Management**.
2. Under "Developer App", tap your Apple ID's email address.
3. Tap **Trust "Apple Development: …"** and confirm with **Trust**.

The iPhone needs an internet connection for this, because Apple checks the
developer. The trust stays for later installs with the same Apple ID.

### 8. Start UniHub and connect to your server

1. Open UniHub. The connect screen asks for your server's address: enter the
   address you open UniHub at in your browser, such as `unihub.example.com`
   (HTTPS is assumed), and tap **Connect**.
2. For a server on your home or office network, iOS asks whether UniHub may
   find and connect to devices on your local network. Tap **Allow**. If you
   refused, allow it under Settings → Privacy & Security → Local Network.
3. Sign in as in the browser, with your two-factor code if you use one.
4. With a server older than 0.44, UniHub says "This server is older than
   0.44" and works as a browser ([below](#browser-mode-and-app-mode)).

From a browser instead: open UniHub in Safari on the same iPhone, then
Settings → Offline reading → Install → **Open in app**. The app asks before it
connects to the server the link names. Without the app installed, Safari says
the address is invalid, so install the app first.

### Refreshing before the 7 days end

Settings → Offline reading → App inside UniHub shows the day the install
runs out ("This install expires on …"), when the app can read it.

- **By hand.** Connect the iPhone, open Sideloadly, choose the same `.ipa` (or
  a newer one) with the same Apple ID and click **Start**. This installs over
  the app and keeps its data: you stay signed in.
- **Automatically.** With Auto-refresh on, Sideloadly's background service
  refreshes the app before it runs out whenever it finds the iPhone, over the
  cable or over Wi-Fi. The computer must be on with Sideloadly's service
  running, and for Wi-Fi the iPhone must be on the same network and shown to
  the computer over Wi-Fi: on Windows, iTunes → the iPhone → Summary → "Sync
  with this iPhone over Wi-Fi"; on a Mac, Finder → the iPhone → General →
  "Show this iPhone when on Wi-Fi". After three failed attempts Sideloadly
  tells you to look.

If the app has run out, it does not open; refresh it the same way. Its data
is still there. Do not delete the app to "fix" it.

### Installing a newer build

Install the new `.ipa` over the old one exactly like a refresh: **the same
Apple ID** and **the same bundle ID** (leave Change bundle ID as it was the
first time). The app keeps its server, its sign-in, its lock settings and
its chat keys. You can move between `UniHub.ipa` and `UniHub-full.ipa` the
same way.

Deleting the app instead removes all of that: you sign in again, set the lock
again, and Chat must approve the iPhone again with your chat passphrase or
from another device ([Chat](CHAT.md#devices)). Contacts UniHub put on the
iPhone stay there after a deletion ([Contacts](#contacts-on-the-iphone)).

### With a paid developer account

With an Apple ID in the Apple Developer Program, Sideloadly signs the same
way, but:

- the install runs for up to a year instead of 7 days;
- the limit of 3 apps per iPhone does not apply;
- the App Group of `UniHub-full.ipa` can be signed, so its widgets work
  (to be confirmed on a device).

Developer Mode and trusting the developer stay the same. The later App Store
or TestFlight app needs none of this.

### When something goes wrong

| What you see | What to do |
| --- | --- |
| Sideloadly shows no iDevice (Windows) | Uninstall the Microsoft Store iTunes and iCloud, install the web versions ([step 2](#2-install-sideloadly)), open iTunes once so it shows the iPhone, then Sideloadly. Try another cable or port and restart the computer with the iPhone connected. |
| `LOCKDOWN_E_INVALID_HOST_ID` | The iPhone does not trust this computer (any more). Unplug, unlock the iPhone, plug in and tap **Trust**. To be asked again: Settings → General → Transfer or Reset iPhone → Reset → Reset Location & Privacy. |
| `NP_E_CONN_FAILED`, `AFC_E_MUX_ERROR` (Windows) | The Microsoft Store iTunes is installed: replace it with the web version. |
| "This device has reached the maximum number of installed apps using a free developer profile" | Three apps installed with free Apple IDs are on the iPhone. Delete one you do not need (not UniHub, if you want to keep its data). |
| "Your maximum App ID limit has been reached. You may create up to 10 App IDs every 7 days." | Wait until older App IDs expire (at most 7 days). Another Apple ID or a new bundle ID installs a second, empty UniHub next to the first (or fails), so keep both the same as the first time ([Installing a newer build](#installing-a-newer-build)). |
| The bundle ID is not available | Turn on Change bundle ID and enter one of your own ([step 5](#5-choose-the-options)). Keep it for every later install: a new bundle ID is a new, empty app. |
| "The identity used to sign the executable is no longer valid" or "A valid provisioning profile for this executable was not found" | The install ran out, or the clock of the computer or the iPhone is wrong. Set both to the right time and refresh. |
| "Developer Mode Required" when opening UniHub | Turn on [Developer Mode](#6-turn-on-developer-mode). |
| "Untrusted Developer" | [Trust the developer](#7-trust-the-developer). |
| `InstallProhibited` | Installing apps is restricted on the iPhone: under Settings → Screen Time → Content & Privacy Restrictions, set Installing Apps (among the App Store purchases) to Allow. |
| `DeviceNotSupportedByThinning` or the app needs a newer iOS | UniHub needs iOS 26 on an iPhone. Update iOS; do not change the supported devices or the minimum version. |
| Sign-in to Apple fails with a session or environment message | Update Sideloadly to its newest version and try again. Sideloadly's [FAQ](https://sideloadly.io/faq) lists further messages. |
| UniHub: "This address is not a UniHub server" | Check the address; it is the one you open UniHub at in a browser, without a path. |
| UniHub: "UniHub could not reach this server" | Check the connection and the address. For a server on your local network, allow UniHub under Settings → Privacy & Security → Local Network. A server with a certificate the iPhone does not trust cannot be reached ([below](#what-the-server-needs)). |
| UniHub: "This server needs a newer UniHub app" | The server is newer than the app allows: install the newest `.ipa`. |
| UniHub: "This server is older than 0.44" | Not an error: the app works as a browser until the server is updated ([below](#browser-mode-and-app-mode)). |
| A widget says "Open UniHub and sign in" although UniHub is signed in | Open UniHub once, then look at **Widgets** in the iPhone's Settings → Apps → UniHub. "No shared data" means the install's signature has no App Group, so the widgets cannot read what the app writes. "Shared data available" means the app has the group, but the widgets may have got none or another one; report it with the widget's text. |

## Browser mode and app mode

The app decides at each start, from the server's public `GET /api/version`
([Version handshake](#version-handshake)), how it works with that server:

- **App mode**, with a server that announces `ios` (UniHub 0.44 and later):
  the page uses the app's bridge for everything on this page.
- **Browser mode**, with any older UniHub server: the page sees a browser.
  Signing in, every page, the page's own PIN lock, calls in the page and the
  browser's downloads work. Nothing native with a meaning on the server runs:
  no Face ID lock, no black screenshots, no contacts and no widgets. The app
  says so once after connecting ("This server is older than 0.44"); the
  iPhone's Settings → Apps → UniHub shows "Works as: A browser", and a widget
  says "Widgets need UniHub 0.44 or later on the server".

The app checks the server again at every start, so after the server is
updated to 0.44, close UniHub and open it again. Until then Settings →
Offline reading → App says that the app shows UniHub as a browser would. The
app never presents itself as the Android app, and a page in browser mode
takes every web path even with the iPhone app's user agent.

## Connecting to a server

- **The connect screen** checks the address with `GET /api/version` before it
  is saved. It refuses an address that is not a UniHub server, a server
  speaking another handshake `protocol` ("needs another version of the UniHub
  app") and one whose `ios.minApp` is newer than the app. Plain HTTP works
  only for `localhost` and `127.0.0.1` (development).
- **Open in app** opens `unihub://connect?server=<this server>`. Because any
  website could send such a link, it never switches by itself: with no server
  set, the app asks "Connect to …?"; with a server in use, a link to another
  one only fills in the connect screen, which names the server in use and
  offers to stay on it. A link takes only HTTPS addresses.
- **The session** is the app's own, separate from Safari's, and lasts like
  any device's: 21 days from the last use, at most the session lifetime an
  administrator set ([Sign-in policies](AUTH_ADMIN_SETTINGS.md#sign-in-policies)).
  The app's own requests keep it in use the same way.
- **Changing server**: Settings → Offline reading → App → **Change server** in
  the page, or the switch "Change server" under Settings → Apps → UniHub in
  the iPhone's Settings, which takes effect the next time UniHub opens.
  Connecting to another server ends the session and deletes the previous
  server's sign-in and page data, its chat keys included.
- **When the server does not answer**, also with a proxy's 502, 503 or 504
  page while UniHub restarts, the app shows "UniHub cannot reach …" with
  **Try again** and **Change server**.
- **Signing out without a connection.** Until the server has heard of it the
  web view keeps the session cookie; contacts, widgets and a widget's tick use
  that session no more ([Android](ANDROID.md#signing-out-without-a-connection)
  does the same).
- **Backups.** The app keeps its files, the web view's session and the chat
  keys out of iCloud and computer backups, so an iPhone restored from a
  backup starts signed out (to be confirmed on a device).

### What the server needs

- **HTTPS** with a certificate the iPhone trusts, as Safari needs. A
  certificate from your own certificate authority works once its profile is
  installed on the iPhone and turned on under Settings → General → About →
  Certificate Trust Settings. "Open in app" also needs HTTPS.
- **UniHub 0.44 or later** for app mode. Its `GET /api/version` carries
  `ios: { minApp }`, the oldest iPhone app it supports.
- For contacts on the iPhone, the features `contacts-vcard` and
  `contacts-books` (every 0.44 server has them).
- A reverse proxy that passes WebSockets, for calls, as for every device
  ([Calls](CHAT.md#calls)).

## What the app does natively

`src/lib/platform.ts` is the only place in the web code that knows about the
app (`iosApp()`, `iosBridge()`). The app adds
`Mobile/15E148 UniHubIOS/<version> (<build>) UniHubBridge/1` to the user
agent; the server takes the device kind `ios`, the app version and the bridge
level from it, never from the page. In app mode the server's own top-level
page (not other sites, not frames such as a displayed email), after it has
loaded, gets a `window.UniHubIOS` object of the same shape as Android's
`UniHubAndroid`. An answer for a session that ended since the question is
dropped.

| Message | What the app does |
| --- | --- |
| `theme`, `haptic`, `openExternal`, `changeServer` | As on [Android](ANDROID.md#what-the-app-does-natively): the status bar and background colour follow the page; a light tap of touch feedback; a link opened outside the app; forget the server. |
| `saveFileStart`, `saveFileChunk`, `saveFileEnd`, `saveFileAbort`, `fileAction`, `download` | [Files](#files), with Android's shapes. |
| `appLock` | The [app lock](#app-lock-and-screenshots), with Android's actions. |
| `notifications` (`status`, `enable`, `disable`) | Notifications while open; the state has `delivery: "open"` and no `endpoint`. |
| `notify` (`title`, `body`, `url`, `thread`) | Shows one local notification ([Notifications](#notifications)). iPhone only. |
| `contacts` (`status`, `enable`, `disable`, `remove`) | [Contacts on the iPhone](#contacts-on-the-iphone); the state is `enabled`, `access` (`full`, `limited`, `undecided`, `denied`), `count`, `lastSync`, `problem` and `message`. iPhone only. |
| `install` (`action: info`) | What this install is: `channel` (`sideload`, `full`, later `store`; `simulator` for a build from Xcode), `expires` (the signature's end, or null when unreadable) and `widgets`. iPhone only. |

Not on the iPhone: `call`, `callSetup` and the APK update.

**A tapped notification or widget** opens its page without a reload when the
page is ready: a signed-in page exposes `window.UniHubOpen(path)`, which goes
there through the router, so a running call and unsaved text stay. A page
still loading, the sign-in page or one that does not answer loads the
address. A page that guards unsaved work (a running recording, an unsaved
backup key) first asks "Leave this page? What is not saved yet may be lost.";
**Cancel** stays where it is. The Android app does the same.

**Also native:** a swipe from the left edge asks the page first
(`window.UniHubBack`, which closes the top dialog), then goes back in the
server's history, never back to a sign-in page. Other sites, `mailto:` and
`tel:` open outside the app; a Microsoft or Google mailbox sign-in opens in
Safari ([Google](GOOGLE.md#signing-in)). `alert`, `confirm` and `prompt`
show native panels. File inputs use iOS's own picker (photos, camera, Files).
A web page process that iOS ends is reloaded instead of leaving a white
page. The microphone and camera are granted to the server's own page only,
and iOS asks once for each.

## App lock and screenshots

The page decides what is locked and draws the lock screen; the app keeps the
time while the page cannot run, covers the page until it has shown its lock
screen, and asks the iPhone ([App lock](APP_LOCK.md) has the person's view).

- **Unlocking** uses Face ID or Touch ID, with the iPhone's passcode as the
  alternative. An iPhone without a passcode answers `pin`, and the page asks
  for a UniHub PIN instead. A PIN set while the server was older than 0.44 is
  asked at the first start after its update too.
- **Time away** counts from the moment UniHub goes to the background, on a
  clock that keeps counting while the iPhone sleeps and that changing the
  clock cannot skip. The Face ID sheet is no time away. A new start locks
  while the lock is on; the page's lock settings are kept per server, so a
  cold start covers the page before it loads. Time on the connect screen is
  not measured: going back to a page, the same server's too, asks again,
  once. A Face ID question still open when the app locks or shows the
  connect screen closes and unlocks nothing.
- **"Also when the phone is locked"** is not offered: iOS tells only a
  running app that the iPhone locked, and an app in the background is
  suspended within seconds.
- **The cover** is the page's colour with the UniHub mark, in a window above
  the app. It goes up whenever UniHub stops being active with the lock on or
  with screenshots forbidden, so the app switcher shows nothing, and at a
  cold start or a due return until the page releases it. Its own **Unlock**
  appears after three seconds, for a page that failed to load. An open file
  sheet closes when the lock falls due.
- **Screenshots.** While the administrator forbids screenshots, and always
  while the page is in Chat (under `/chat`), the page is shown inside iOS's
  secure layer: a screenshot is taken but shows a black page, and while the
  screen is recorded or mirrored the cover is up. This rests on behaviour
  Apple does not document and may not hold in every iOS version; the app
  reports `secureWindow: false` where the layer is missing, and the page then
  does not promise it.
- **Files over the lock.** A file asked for before the lock fell due is not
  shown after it: with Mail or the whole app locked, an attachment whose
  download arrives late is refused, and the app says why.
- **Notifications** show what the page sent; the lock hides nothing of them
  ([App lock](APP_LOCK.md#while-unihub-is-locked)). While the whole app is
  locked, the page sends no chat notification ([Notifications](#notifications)).

## Files

One native sheet for every file: Quick Look with **Share** and **Save to
Files**; a type Quick Look cannot show goes straight to the share sheet,
which also offers saving a picture to Photos. Files come three ways:

- **A server file** (an attachment, a recording) by a
  [download ticket](ARCHITECTURE.md#download-tickets) (`fileAction`): the app
  fetches the ticket URL with no cookie and follows no redirect, so the
  session never travels with the file.
- **A large download** (an export, an administrator's backup) by a ticket
  (`download`), into a temporary file, then Save to Files.
- **A file the page made**, such as a chat file it decrypted, in pieces
  (`saveFile*`), each confirmed before the next, so a large file never sits
  in memory.

Links the page downloads itself (an attachment the server sends as one) go
to the same sheet. Names are made safe (one file name, no path), a cancelled
or failed transfer leaves no file, and ticket URLs are never logged. Copies
are deleted six hours after they were made and all at once when the session
ends. Uploads use iOS's picker: Photos, the camera and Files.

## Contacts on the iPhone

The app can keep the person's UniHub contacts in the iPhone's own contacts,
so Phone, Messages and other apps find them. It syncs **both ways**, with one
rule above all others: **nothing that happens on the iPhone deletes a contact
or a photo in UniHub.** A change to a card, including removing one of its
numbers or addresses, does reach UniHub.

- **Turning it on.** In UniHub, Settings → Offline reading → **Contacts on
  this iPhone** → **Turn on…**. The question says where the contacts go, that
  someone may then appear twice, that edits on the iPhone reach UniHub but
  deletions do not, and that the contacts stay when the app is deleted. iOS
  then asks for access to contacts; UniHub needs **full access**. Nothing is
  sent before **Turn on**. It works in app mode only.
- **Where.** A group "UniHub" in the iPhone's default contacts account. If
  that is iCloud, the contacts also reach the person's other Apple devices
  signed in to it. iOS gives an app no contacts account of its own. An
  account without groups, such as Exchange, is refused with a sentence that
  says to choose another default account.
- **Which cards.** Every card UniHub writes carries a mark (a web address
  `unihub://contact/<scope>/<id>`, the scope a hash of the server and the
  person). Only marked cards of this server and person are ever changed or
  removed as a whole. When the Contacts app's Merge has put the person's own card
  into a marked one, or an edit has not reached UniHub yet, the card is not
  removed: it stays, without the mark and outside the group (how iOS merges is
  to be confirmed on a device). Once a sync has taken the person's own number or
  email over into UniHub and nothing else of theirs is left on the card, it is
  removed like any other. Two iPhones on one iCloud account can leave such unmarked
  copies when one of them signs out before it has seen the other's changes. A reinstall or a second iPhone on the same iCloud account
  recognises them instead of adding copies. The person's own cards are never
  joined, uploaded or removed because an email or number matches.
- **UniHub → iPhone.** New, changed and deleted contacts, with the fields of
  the Android app ([Android](ANDROID.md#contacts-on-the-phone)). Notes stay in
  UniHub. A field changed on both sides takes UniHub's value; lists merge
  value by value. At most 200 photos move in one sync.
- **The shared books** the person keeps "On my phones" come too, Company
  included. A card of a book the person may edit syncs both ways like their
  own; a card of a book they may only read, and Company, is put back as
  UniHub has it at the next sync. When such a card holds something UniHub did
  not write (the same rule as at sign-out), that sync leaves it to the person:
  it loses the mark and the group and keeps every value, and UniHub's card is
  made anew beside it. The iPhone then shows two cards. Later changes in the
  book reach UniHub's card only. A picture the person put in place of UniHub's
  on such a card is still put back, and so is one they put on a card without a
  picture when the book gives that contact its first picture before the next sync.
- **iPhone → UniHub.** An edit of a marked card, and a new card the person
  puts into the "UniHub" group (it becomes their own UniHub contact). Photos
  set on the iPhone upload with `source=ios`.
- **Never iPhone → UniHub: a deletion.** A marked card deleted on the iPhone,
  or a photo removed there, comes back at the next sync. The app has no
  request that deletes a contact in UniHub, so Android's "Too many deletions"
  question does not exist here.
- **When.** When UniHub opens and when it is left. iOS gives the app no time
  in the background, so a change made in UniHub reaches the iPhone the next
  time UniHub is opened.
- **Stops and changes nothing** while access is "limited" or taken away, when
  the group or its account is gone, or when a listing fails; the page then
  shows why and how to fix it.
- **Turning it off** stops the sync and leaves the cards. **Remove UniHub's
  contacts from this iPhone** deletes the marked cards on the iPhone only
  (and so from the iCloud account); nothing is deleted in UniHub. Every end
  of the session also removes them from the iPhone: signing out, a session
  that expired or was signed out from another device, another person signing
  in, a change of server, and the rule that forbids phone contacts. Without
  access to contacts at that moment they go at the next start that has it. After the app is
  deleted the cards stay, and UniHub can no longer remove them: remove them
  in UniHub first, or delete them by hand in the Contacts app.

## Notifications

**Only while UniHub is open.** A web view has no Web Push and no service
worker, and the app has no Apple push in this version. While UniHub is on
screen, for the few seconds after it is left and during a call, it shows:

- **Chat messages** from someone else, outside the chat on screen, with the
  words the server's chat notifications use ("New message" under the sender,
  by the person's detail setting and the chat's own notification setting),
  not older than five minutes. The page decrypts each message anyway, so
  nothing new leaves the server. While the whole app is locked no chat
  notification is shown; the messages stay unread, and those younger than
  five minutes are announced after the unlock.
- **A ringing call.**

Mail, calendar and task notifications are not shown. A notification shows
also while UniHub is in front; a tap opens the chat through the lock, and
one of an ended session opens nothing. Settings → Notifications in the app
turns them on (iOS then asks to allow notifications) and off; it has no test
notification.

**While UniHub is closed: nothing.** To get notifications while it is closed,
add UniHub to the Home Screen from Safari (Share → Add to Home Screen, then
open it there and sign in) and turn notifications on in that web app
([PWA](PWA.md)). That is a second install with its own sign-in, its own
UniHub PIN lock and no contacts on the iPhone. Notifications while the app is
closed need an Apple push service and a notification server of UniHub's,
which come with a paid developer account ([Road to 1.0](ROADMAP.md)).

## Calls

The page runs calls itself, as in Safari: the ring, answering and the call
screen are the page's ([Calls](CHAT.md#calls)). The app adds the microphone
and camera for the server's own page, sound without a tap so the ring can
play, and the `audio` background mode.

- **A call rings only while UniHub is open.** Settings → Chat says so.
- **A running call continues** when the iPhone locks or another app is opened,
  through the `audio` background mode (to be confirmed on devices, with a
  mobile call in between).
- **Not on the iPhone:** the iPhone's own call screen (CallKit), a ring while
  closed, hanging up from the lock screen and choosing speaker or earpiece
  (the iPhone decides).

## Widgets

Only **`UniHub-full.ipa`** (and the later App Store app) has widgets; without
the extension and its App Group, iOS offers none, and Settings → Offline
reading → App says "This install has no widgets."

- **Calendar** (the next 14 days) and **ToDo** (open tasks with a tick), each
  medium or large, from the iPhone's Home Screen editor. What they show is
  the server's `GET /api/widgets`, as on [Android](ANDROID.md#home-screen-widgets),
  titles cut to the person's notification detail.
- **Data.** The app fetches the answer with its session and writes only what
  the widgets show into the App Group folder; the widget extension reads that
  file, holds no cookie and makes no request.
- **Refreshed** when UniHub opens, when it is left and after a tick, never in
  the background. Calendar moves on by itself through its 14 days; ToDo's due
  words ("Today", "Tomorrow") come from the server, so from the next midnight
  ToDo, and any widget after a day, says "Last updated on …. Open UniHub to
  update."
- **The tick** marks a task done (`PUT /api/calendar/events/:id/todo-status`)
  once or not at all, only where the person may tick it; it works while the
  app is locked. A failed tick keeps the task and says "That task could not be
  marked done. Open UniHub to check it."
- **Taps** open the event (`/calendar?event=`) or the task (`/todo?task=`)
  through the lock.
- **Emptied** at sign-out, on an ended session and on a change of server, also
  when an answer from before arrives later; one
  line and "Open UniHub" when the server refuses (Calendar turned off,
  two-factor set-up or the app lock required).

## Devices

Settings → Security and devices → Devices shows the app as the device kind `ios` with its
version ([when it is refreshed](APP_LOCK.md#devices)), and the Activity and
security logs show its requests, its contacts sync included, as "iPhone app"
(source `ios`).

## Version handshake

`GET /api/version` is public, so the app recognises a server before signing
in. From 0.44.0 it carries:

```json
{ "app": "unihub", "protocol": 1, "ios": { "minApp": "0.44.0" }, "…": "…" }
```

The app reads `app`, `protocol` and `ios.minApp` and ignores Android's
`minApp`. No `ios` key means browser mode. `ios.minApp` is raised by hand,
only after the apps that need the old behaviour are gone (add first, remove
later), because the App Store app will have to outlive several servers.
Rules for the handshake are in `api/src/services/app-version.ts`.

## Language

The app's own screens (connecting, the lock, the widgets and UniHub in the
iPhone's Settings) follow the iPhone's language: German on an iPhone set to
German, else English. The page follows Settings › Profile › Language as in a
browser; with "Same as this device" it takes the iPhone's language too, since
the web view reports only the languages the app has texts in. Where the texts
live is in [Languages](LOCALISATION.md).

## Limits

- Notifications and calls only while UniHub is open; no mail or calendar
  notifications at all ([Notifications](#notifications)).
- No service worker in the app (WebKit gives one only to domains fixed in the
  app when it is built), so UniHub cannot start without a network; a page
  already open still reads what it holds.
- The black screenshot rests on behaviour Apple does not document.
- Contacts sync only while UniHub is open or being left, cannot be removed by
  UniHub after the app is deleted, and two iPhones on one iCloud account
  share the same cards.
- No widgets in `UniHub.ipa`; `UniHub-full.ipa` is experimental.
- UniHub cannot be the iPhone's mail app, and nothing can be shared into it
  from other apps.
- iPhone only, iOS 26 or later.
- With a free Apple ID: 7 days per install, and refreshing needs the computer.

## Building

CI builds the app (`.github/workflows/ios.yml`); nobody needs a Mac or Xcode
to work on it. The project in `ios/UniHub.xcodeproj` uses folders that Xcode
keeps in step by itself, so a new Swift file needs no change to the project
file.

- **`ios`** (pull requests that touch `ios/`, `src/lib/platform.ts` or the
  workflow; a branch push starts no run) runs the unit and UI tests on the
  newest iOS simulator, builds the app for devices once, makes
  both files with `ios/scripts/build-ipa.sh` and checks them with
  `ios/scripts/check-ipa.sh` (contents, Info.plist, no signature or
  entitlement in `UniHub.ipa`, the one App Group entitlement and a re-signing
  rehearsal for `UniHub-full.ipa`). The two files and `SHA256SUMS` are the
  run's artifact `ipa-<tree>`, named after the tested merge's git tree.
- **`ios-26`** runs the same tests on an iOS 26 simulator.
- **`ios-e2e`** (pull requests into `main` and those labelled `ios-e2e`)
  tests the app against a real server on the runner.
- **`publish-ipa`** (a tag `ios-v*` only) builds nothing: it refuses a tag
  that does not name `MARKETING_VERSION`, takes the
  `ipa-<tree>` artifact of the tagged commit's tree from a green pull request
  run whose head has that tree and in which all three suites passed, checks
  the checksums, and for a release the server's version and that Device check
  is gone, and publishes them (on Linux: the `ios` job checked these very
  files on a Mac), as a
  pre-release "UniHub for iPhone …" or, for `ios-v<version>`, onto the
  release `v<version>`.

The version is `MARKETING_VERSION` in `ios/Config/Version.xcconfig`; the build
number is the CI run's. The public project carries only the Sideloadly
bundle IDs (`io.github.mrksrus.unihub.sideload`, its `.widgets` and the group
`group.io.github.mrksrus.unihub.sideload`); the App Store app will use other
IDs, kept outside the repository. What a release needs from these jobs is in
the [release contract](RELEASE_CONTRACT.md#iphone-app).
