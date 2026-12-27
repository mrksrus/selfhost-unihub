---
id: start-install
section: start
title-user: Put UniHub on your phone or computer
title-admin: Installing: the web app and the Android app
search: add to home screen, PWA, desktop app, shortcut, icon, APK, download app, Play Store, Google Play, iOS, mobile, tablet, new version, server address, sideload, unknown sources, Chrome, Edge, Windows, macOS, Mac, MacBook, Linux, pin to taskbar, launcher
---

## user

**Android phone**

1. Open UniHub in the phone's browser.
2. Open **Settings** and choose **Offline reading**.
3. Under **Install**, press **Get the app**.

![On a phone, the Android app row under Install, with its version and Get the app.](img:start-install-get-app)

4. Press **Download** and open the file.
5. If the phone asks, allow your browser to install apps.
6. Go back to the browser and press **Open in app**.

The app needs Android 10 or newer. It is not in an app store: it comes from your UniHub. To update it later, open **Settings** › **Offline reading** in the app and press **Update to …**.

**Computer**

1. Open **Settings** and choose **Offline reading**.
2. Under **Install**, press **Install** beside **Web app**.

UniHub is now on this device like an app.

**iPhone or iPad**

1. Open UniHub in Safari and press the share button.
2. Choose **Add to Home Screen**.
3. Open UniHub from the Home Screen.

For an iPhone there is also an app. You install it from a computer: see [Get the UniHub app on your iPhone](help:apps-iphone).

On an Android phone or a computer, you can also install from the card **Install UniHub** when it appears. **Later** brings it back after a day. **No** hides it for good in this browser.

### If it does not work

- No **Web app** under **Install**: this browser cannot install UniHub from the page. Use the browser's own menu.
- No **Android app** under **Install** on your phone: your UniHub offers no Android app. Ask your administrator.
- The app asks for an address: enter the one you open UniHub with in the browser.

Related: [Get notifications on this device](help:start-notifications) · [Read without a connection](help:start-offline)

## admin

Nothing to set up: the server carries both apps. People install from the card **Install UniHub** or from Settings › Offline reading › **Install**. The iPhone app is not on the server: see [The iPhone app and the server](help:apps-iphone).

### How it works

- The Android app (the APK) is built into the server's image. The server offers it at `GET /api/version`; the download is `unihub.apk`. There is no app store.
- The app is a thin shell around the same pages. It adds its own notifications without Google's push service, contacts in the phone's Contacts app, fingerprint unlock, and UniHub as the phone's email app.
- Opened directly, the app shows a connect screen that asks for the server's address (HTTPS). In the app, Settings › Offline reading › **App** has **Change server**. When a new server image carries a newer app, **Update to <version>** appears there; the person presses it to update.
- The web app is offered only where the browser fires `beforeinstallprompt` (Chromium-based browsers). Elsewhere neither the card nor Settings offers **Web app**; on an Android phone the card still offers the **Android app**.
- On an iPhone, Settings › Offline reading › **Install** offers **iPhone app** (its steps, with **Install guide** and **Open in app**; iOS 26 or newer, installed from a computer) and **Web app on the Home Screen** (the Safari steps). The card offers the same two as **iPhone app** and **Home Screen**.
- The card comes back after a day when a person presses **Later** or ignores it; **No** ends it in that browser. Downloading the Android app or installing the web app ends it too. The choice is kept in the browser, so clearing site data resets it. The card never shows inside the Android app or an installed web app.

### Limits

- A phone that reports an Android below 10 is not offered the app (minSdk 29).
- iPad, Safari on a computer and Firefox: the app shows no install instructions; the browser's own menu installs it. The only hint is in Settings › Notifications: "On iPhone or iPad, add UniHub to the Home Screen and open it there." The iPad gets no app.
