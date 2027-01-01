---
id: apps-android
section: apps
title-user: Get the UniHub app on your Android phone
title-admin: The Android app: download, signing and updates
search: APK, Play Store, Google Play, F-Droid, sideload, unknown sources, install unknown apps, install from browser, native app, new version, upgrade app, default mail app, mailto, set as default, open with, Samsung, Pixel, tablet, app is outdated, signature, keystore
---

## user

1. Open UniHub in the phone's browser.
2. Open **Settings** and choose **Offline reading**.
3. Under **Install**, press **Get the app** below **Android app**.

![On a phone, the Android app row under Install, with its version and Get the app.](img:start-install-get-app)

4. Press **Download · …** and open the file. If Android asks, allow your browser to install apps.

![The Android app row after Get the app: the three steps, Download with the file size, and Open in app.](img:apps-android-download)

5. Go back to the browser and press **Open in app**.
6. Sign in.

The app needs Android 10 or newer. It comes from your UniHub, not from an app store.

**Update the app**

In the app, open **Settings** › **Offline reading**. When **Update to …** shows under **App**, press it. Android asks once whether UniHub may install apps. Then Android's installer opens. If it does not, tap the notification **UniHub update downloaded**. UniHub closes while Android installs the update; open it again yourself.

![In the Android app, the App row with the installed version, Update to 0.47.5 and Change server.](img:apps-android-update)

**Make UniHub your email app**

Press an email address in another app or in the browser. When Android asks which app to use, choose UniHub and **Always**. A new email opens in UniHub. Nothing is sent by itself.

### If it does not work

- No **Get the app** beside **Android app**: the phone's Android is older than 10, and the app does not run on it. If **Android app** is missing altogether, your UniHub offers none.
- The app cannot reach UniHub: press **Retry**, or **Change server** to enter another address.
- "The certificate of … is not valid": the line below says why. In a Wi-Fi with a sign-in page of its own, sign in there first. Otherwise tell your administrator, then press **Retry**.
- Email addresses open another app: open Android's settings › Apps › that app › Open by default, and clear its default. Then choose UniHub with **Always**.

Related: [See your UniHub contacts on your Android phone](help:contacts-phone) · [Get calls on your Android phone](help:calls-android) · [Share something from another app into UniHub](help:apps-share-into-unihub)

## admin

Nothing to set up: the app is built into the server's image and people download it from their own server.

### The download

- Built in by default (`UNIHUB_ANDROID=1`). `--build-arg UNIHUB_ANDROID=0` builds an image without it.
- Served publicly at `/downloads/unihub.apk`.
- `GET /api/version` names it under `android`: url, versionName, versionCode, size, sha256. Without the app it is `null`, and Settings › Offline reading › Install offers only the web app.
- On a phone with Android 10 or later, the row **Android app** says "Version <version>, <size>." with **Get the app**. On a computer, and on an older Android, it says "For Android phones. Open UniHub in the phone’s browser to install it there." with **Download**.
- The app (minSdk 29) does not install below Android 10.

### Connecting

- **Open in app** opens `unihub://connect?server=…`. The app asks before it switches servers.
- The address must be HTTPS and is checked against `GET /api/version`.
- The app has a session of its own: 21 days from last use.
- When the server cannot be reached, the app offers **Retry** and **Change server**.
- "The certificate of … is not valid": it has expired, is not valid yet, is not trusted by Android, or is for another address. The app never connects past it. Renew or replace it at your reverse proxy.

### Updates

- The app's version follows the server's. When the server carries a newer app, Settings › Offline reading › App shows **Update to <version>**, which downloads `/downloads/unihub.apk`.
- The app then opens Android's installer itself, or offers it through its notification "UniHub update downloaded". Android asks once to allow UniHub to install apps. UniHub closes while Android installs the update, and the person opens it again.
- Only a copy signed with the installed app's key, in a version no older, is installed. Anything else is deleted, and the app says that nothing was installed.
- An image built with a throwaway key therefore cannot update apps that came from another image.

### Email links and sharing

- An email link in a browser or another app opens the composer with to, cc, bcc, subject and body. Nothing is attached, nothing is sent by itself.
- Android has no setting for a default email app: the first link asks, and **Always** with UniHub makes it the one.
- The row **Email links on other websites** is not shown in the app.
- "UniHub" is in Android's share sheet: [Share something from another app into UniHub](help:apps-share-into-unihub).

More: [Versions, updates and the health address](help:admin-updates) · [Contacts on the phone (Android app)](help:contacts-phone)
