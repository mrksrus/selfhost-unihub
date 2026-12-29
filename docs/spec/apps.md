# Apps

Covers the Android app and the iPhone app (install, connect, update, what they add), Settings › Offline reading › Install and App, and sharing into UniHub from other apps.

## apps-android

**The Android app: download, signing and updates**

- **Can do:** everyone with an Android 10 phone installs the app from their own server, keeps it updated and makes it the phone's mail app. Nothing to set up for an administrator.
- **Where:** in the phone's browser, Settings › **Offline reading** (**Offline lesen**) › **Install** (**Installieren**) › **Android app** (**Android-App**) › **Get the app** (**App holen**) › **Download · …** (**Herunterladen · …**) › **Open in app** (**In App öffnen**). In the app: Settings › **Offline reading** › **App** › **Update to <version>** (**Auf <Version> aktualisieren**), **Change server** (**Server wechseln**). Connect screen: **Retry** (**Erneut versuchen**), **Change server**.
- **Limits and messages:** Android 10 or later (`minSdk 29`). On a phone with Android 10 or later the row says "Version <version>, <size>." with **Get the app**; on a computer or an older Android "For Android phones. Open UniHub in the phone’s browser to install it there." with **Download**. No app store. The update notification "UniHub update downloaded" ("UniHub-Update heruntergeladen") opens Android's installer when it did not open by itself; Android asks once to allow UniHub to install apps.
- **How it works:** the APK is built into the image by default (`UNIHUB_ANDROID=1`; `--build-arg UNIHUB_ANDROID=0` leaves it out) and served publicly as `/downloads/unihub.apk` (`api/src/services/app-version.ts`). `GET /api/version` names it under `android` (url, versionName, versionCode, size, sha256), or `null` without it; Install then offers only the web app. **Open in app** opens `unihub://connect?server=…`; the app asks before switching servers, accepts only HTTPS and checks the address against `GET /api/version` before saving it, the first one too. The app has its own session, 21 days from last use. Its version follows the server's; a newer APK on the server shows **Update to <version>**. Only a copy signed with the installed app's key, in a version no older, is installed; anything else is deleted and the app says nothing was installed, so an image built with a throwaway key (`UNIHUB_ANDROID_SIGNER`) cannot update apps from another image. Email links in other apps open the composer with to, cc, bcc, subject and body, nothing attached or sent; the first link asks, and UniHub with **Always** (**Immer**) makes it the phone's mail app. The row **Email links on other websites** is not shown in the app. UniHub is in Android's share sheet (`apps-share-into-unihub`).
- **More:** [Android](../ANDROID.md) · [Android compatibility](../ANDROID_COMPATIBILITY.md) · [Installation](../INSTALLATION.md)

## apps-iphone

**The iPhone app and the server**

- **Can do:** everyone with an iPhone on iOS 26 installs the app from a Windows computer or a Mac with Sideloadly. The server needs nothing beyond HTTPS with a certificate the iPhone trusts.
- **Where:** in Safari on the iPhone, Settings › **Offline reading** (**Offline lesen**) › **Install** › **iPhone app** (**iPhone-App**) › **Install guide** (**Anleitung**), later **Open in app** (**In App öffnen**). In the app: Settings › **Offline reading** › **App** › **This install** (**Diese Installation**).
- **Limits and messages:** iOS 26 or later; no iPad app. An Apple ID with two-factor authentication; a free one runs an install for 7 days ("An install made with a free Apple ID expires after 7 days." or "This install expires on <date>."). The guide is in English, in eight parts. "This server is older than 0.44" ("Dieser Server ist älter als 0.44"): the app works as a browser. "UniHub could not reach this server. …", also for an untrusted certificate. "The app connected before this server was updated and shows UniHub as a browser would. …": close and reopen once the server runs 0.44 or later. Safari calls the address invalid at **Open in app** while the app is not installed.
- **How it works:** a thin shell around the same pages. The server does not carry it; every GitHub release since 0.49.0 has the current files, also when the app did not change. `UniHub.ipa` is the file to install; `UniHub-full.ipa` adds the Calendar and ToDo widgets and is experimental (with a free Apple ID it may install without them, "No shared data"). `GET /api/version` announces `ios` (`minApp` 0.44.0); with it the app uses its own parts (Face ID or Touch ID lock, black screenshots, files for other apps, contacts, widgets); without it, it works as a browser and checks again at each start. The app connects only to `https://`. It is a device of kind `ios` under Settings › Security and devices. The App Store app will come under another identity; moving to it is a fresh install (sign in, set the lock, approve the chat device again).
- **More:** [iPhone](../IOS.md)

## apps-iphone-refresh

**Keep the iPhone app working after 7 days**

- **Can do:** everyone with a free Apple ID reinstalls the app over itself every 7 days, by hand or with Sideloadly's auto-refresh.
- **Where:** on the computer, Sideloadly › the same `.ipa` and the same Apple ID › **Start**; the iPhone's **Trust** (**Vertrauen**) prompt. In the app, Settings › **Offline reading** › **This install** (**Diese Installation**) names the day.
- **Limits and messages:** after 7 days the app does not open until it is installed again. Sideloadly's "Auto-refresh" refreshes before the 7 days end while the computer is on and finds the iPhone, also over Wi-Fi as the guide shows.
- **How it works:** a free Apple ID signs the app for 7 days. Installing over the app keeps its data and the sign-in; deleting the app loses them. The steps are the same before and after the 7 days. Nothing on the server is involved.
- **More:** [iPhone](../IOS.md)

## apps-iphone-use

**The iPhone app: lock, contacts, notifications and limits**

- **Can do:** everyone with the iPhone app locks it with Face ID, Touch ID or the passcode, syncs UniHub contacts into the iPhone's contacts and gets chat and call notifications while it is open.
- **Where:** Settings › **App lock** for the lock. Settings › **Offline reading** › **Contacts on this iPhone** (**Kontakte auf diesem iPhone**) › **Turn on…** (**Einschalten…**) › **Turn on** (**Einschalten**), then full access in iOS. For notifications while closed, Safari › share › **Add to Home Screen** (**Zum Home-Bildschirm**) and turn notifications on there.
- **Limits and messages:** notifications and ringing only while UniHub is open, for chat messages and calls only; no mail, calendar or task notifications, no test notification, no CallKit; a running call continues when the iPhone locks. No offline start (no service worker in the app). Not the iPhone's mail app; takes no shares. Contacts sync only while UniHub is open and only with a server from 0.44. An account without groups, such as Exchange, is refused as the place for the contacts. Widgets only with `UniHub-full.ipa`, else "This install has no widgets." The black screenshot rests on behaviour Apple does not document.
- **How it works:** the app lock uses Face ID, Touch ID or the passcode, and a UniHub PIN without a passcode; a cover hides the app switcher; "Also when the phone is locked" is not offered. While **Screenshots in the apps** forbids them, and always in Chat, a screenshot shows a black page. Contacts sync both ways into a group "UniHub" in the iPhone's default account; with iCloud the person's other Apple devices get them too. Nothing done on the iPhone deletes a contact or photo in UniHub: a contact deleted there comes back. Signing out or **Remove** takes the cards off the iPhone; a card that also holds data of the person's own which UniHub has not taken over (merged in the Contacts app) stays there and leaves the group. A card of a book the person may only read does so at the next sync already, and UniHub's card comes anew beside it. After a sign-out without a connection contacts and widgets stop too. The page follows Settings › Profile › Language; with **Same as this device** (**Wie dieses Gerät**) the iPhone's language. The Home Screen web app is a second install with its own sign-in.
- **Rules:** `contacts.phone_sync` (**Contacts on the phone**, **Kontakte auf dem Telefon**): off hides **Turn on…** and refuses the app's background sync. `app_lock.screenshots` (**Screenshots in the apps**, **Screenshots in den Apps**).
- **More:** [iPhone](../IOS.md) · [App lock](../APP_LOCK.md)

## apps-share-into-unihub

**Share something from another app into UniHub**

- **Can do:** everyone with the Android app, or the web app installed from a Chromium browser, shares text, links and files into a new email, a calendar file into Calendar or a contact file into Contacts. Not on an iPhone.
- **Where:** the other app's share sheet › **UniHub**. Then a new email (sent only with **Send**, **Senden**), or **Add to Calendar** (**Zum Kalender hinzufügen**), **Add to Contacts** (**Zu Kontakten hinzufügen**), **Attach to a new email** (**An neue E-Mail anhängen**). On Android a calendar or contact file can also be opened with UniHub.
- **Limits and messages:** at most 20 files and 64 MB per share; an email still takes at most 15 MB per file and 25 MB together. "Not taken: <names>. A share brings in at most 20 files and <size> MB in all, and only files UniHub can read." "Nothing was shared" ("Es wurde nichts geteilt"): a share opens once, and in the web app only within ten minutes. "Sign in, then share again" ("Melde dich an und teile es dann noch einmal"): the web app keeps nothing while nobody is signed in; offline, a share waits unless this browser has seen that nobody is signed in. A post from another website is refused; one without a known origin asks first: "Open this in a new email?" ("In einer neuen E-Mail öffnen?") with **Open in a new email** (**In neuer E-Mail öffnen**) and **Discard** (**Verwerfen**). "This cannot be shared to UniHub" ("Das lässt sich nicht mit UniHub teilen") with the missing module or mail account and **Module settings** (**Moduleinstellungen**).
- **How it works:** the installed web app declares a share target; the service worker (`workers/sw-custom.ts`) keeps the shared items for `src/pages/SharePage.tsx`; the Android app hands its share intent to the same page, and two shares right after one another together. **Add to Calendar** puts the events into a new calendar of their own; **Add to Contacts** shows what the file holds before anything is saved, as the contact import does. Text and files go into a new draft with the files attached.
- **More:** [PWA](../PWA.md) · [Android](../ANDROID.md)
