---
id: apps-iphone
section: apps
title-user: Get the UniHub app on your iPhone
title-admin: The iPhone app and the server
search: TestFlight, sideload, sideloading, IPA, AltStore, download for iPhone, native app, untrusted developer, developer mode, USB, Lightning, PC, laptop, without a computer, Apple Watch
---

## user

The app is not in the App Store yet, so you install it yourself.

**What you need**

- An iPhone with iOS 26 or newer. There is no app for the iPad.
- A Windows computer or a Mac, and the iPhone's cable.
- An Apple ID with two-factor authentication. A free one is enough.
- Time for the install guide. It is in English and has eight parts.

**What the 7 days mean**

With a free Apple ID, the app runs for 7 days at a time. After that it does not open until you install it again from the computer. Nothing is lost. See [Keep the iPhone app working after 7 days](help:apps-iphone-refresh).

**Install it**

1. Open UniHub in Safari on the iPhone.
2. Open **Settings** and choose **Offline reading**.
3. Under **Install**, find **iPhone app** and press **Install guide**.

![In Safari on an iPhone, the iPhone app row under Install, with Install guide and Open in app.](img:apps-iphone-install)

4. Follow the guide at the computer. It puts the file `UniHub.ipa` on the iPhone with the program Sideloadly and your Apple ID.
5. Back on the iPhone, open the same page in Safari and press **Open in app**.
6. Sign in.

UniHub now opens as an app.

### If it does not work

- **This server is older than 0.44**: the app works like a browser for now. Ask your administrator to update UniHub. Then close the app and open it again.
- Safari says the address is invalid at **Open in app**: the app is not on the iPhone yet.

Related: [Find out what the iPhone app can and cannot do](help:apps-iphone-use) · [Put UniHub on your phone or computer](help:start-install)

## admin

Nothing to set up beyond HTTPS: the app connects only to an `https://` address with a certificate the iPhone trusts. The server does not carry the app. Each build is on the project's GitHub releases; people install it from a Windows computer or a Mac with Sideloadly.

### How it works

- A thin shell around the same pages, like the Android app. Its own parts: the Face ID or Touch ID lock, black screenshots, files for other apps, contacts in the iPhone's contacts, two widgets.
- `GET /api/version` announces `ios` from UniHub 0.44, and the app then works fully. With an older server it works as a browser: no Face ID, no black screenshot, no contacts, no widgets. It says "This server is older than 0.44" once and checks again at each start.
- `UniHub.ipa` is the file to install. `UniHub-full.ipa` adds the Calendar and ToDo widgets and is experimental: with a free Apple ID it may install without them ("No shared data").
- With a free Apple ID an install runs out after 7 days and is refreshed from the computer: [Keep the iPhone app working after 7 days](help:apps-iphone-refresh). In the app, Settings › Offline reading › App › **This install** says "This install expires on <date>." or "An install made with a free Apple ID expires after 7 days."
- The app is a device of the kind "ios" under Settings › Security and devices.

### Limits

- iPhone with iOS 26 or later; no iPad app.
- The App Store app comes later under another identity. Moving to it is a fresh install: sign in, set the lock and approve the chat device again.
- What the app does and does not do on the phone: [The iPhone app: lock, contacts, notifications and limits](help:apps-iphone-use).

### When it fails

- "UniHub could not reach this server. …": besides what the message names, a certificate the iPhone does not trust.
- Settings › Offline reading › App says "The app connected before this server was updated and shows UniHub as a browser would. …": the person closes the app and opens it again once the server runs 0.44 or later.
