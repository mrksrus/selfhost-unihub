---
id: account-app-lock
section: account
title-user: Lock UniHub on this device
title-admin: App lock
search: passcode, pin code, face unlock, Face ID, Touch ID, biometric, biometrics, privacy, hide mail, lock chat, screenshot, forgotten PIN, wrong PIN, reset PIN, locked out, auto-lock, timeout, shared computer, borrowed phone, pattern lock, PIN retries
---

## user

**Forgot your PIN?**

On the lock screen, press **Forgot PIN? Sign out** and then **Sign out**. This removes the PIN and your offline copy from this device. Sign in with your password and set a new PIN.

**Turn the lock on**

1. Open **Settings** and choose **App lock**.
2. Under **Lock**, choose **Whole app**, or **Chosen modules** and tick what to lock.

![Under Lock, Chosen modules is selected, with Mail and Contacts ticked.](img:account-app-lock-modules)

3. In a browser, UniHub asks for a PIN: enter the same 6 to 12 digits twice and press **Set PIN**. In the Android app, confirm with your fingerprint, face or the phone's PIN. In the iPhone app, confirm with Face ID, Touch ID or the iPhone's passcode.
4. Under **Ask again**, choose when UniHub locks again.

UniHub now asks you to unlock before it shows what is locked. Set the lock on each device you use.

Notifications still show what you chose for them, also while UniHub is locked.

### If it does not work

- **That is not the PIN.**: from the sixth wrong try you have to wait before the next. The tenth signs this device out.
- **Set a screen lock in Android settings, or use a UniHub PIN instead.**: your phone has no screen lock yet.
- A choice is grey, or says **Required**: your administrator requires the lock.

Related: [Get notifications on this device](help:start-notifications) · [Read without a connection](help:start-offline)

## admin

Admin › Policies › App lock has three rules: require the lock for the whole app or for chosen modules; cap the time in the background before UniHub locks again (15, 5 or 1 minute, or every time it opens); block screenshots in the Android and iPhone apps (**Screenshots in the apps**). Within these rules each person sets the lock per device under Settings › App lock.

### How it works

- Per device: a browser profile, an installed web app and each Android or iPhone app installation have their own lock. The choice is kept with the device on the server, so the server can enforce a requirement. The PIN or fingerprint never leaves the device.
- A browser uses a UniHub PIN of 6 to 12 digits. The Android app uses fingerprint, face or the phone's PIN. The iPhone app uses Face ID, Touch ID or the iPhone's passcode; an iPhone without a passcode uses a UniHub PIN.
- The lock covers a locked module's page, its sections on Today, its search results, its counts in the navigation and the Settings sections that reach its data (Export my data, Delete data, Bin). One unlock opens all of it on that device.
- Wrong PINs: no wait after tries 1 to 5. Tries 6 to 9 bring waits of 30 seconds, 1 minute, 2 minutes and 4 minutes. From the 7th the screen says how many tries are left. The 10th signs the device out.
- If a device lacks a required lock, it shows "Your administrator requires the app lock" in place of the locked parts, with **Turn on the app lock** and **Sign out**. The server refuses that device those parts (`APP_LOCK_REQUIRED`), and its notifications carry only the generic text for that module.
- Weakening the lock asks for the unlock first: Off, fewer modules, a longer time, or **Also when the phone is locked** switched off (the iPhone app does not offer that choice). Turning the lock off removes the browser's PIN.
- The Android app hides its preview in the recent-apps list while the lock is on, and always blocks screenshots while Chat is open. The iPhone app hides its preview in the app switcher while the lock is on. Under the screenshot rule, and always in Chat, it hides that preview without the lock too, and a screenshot shows a black page: [The iPhone app: lock, contacts, notifications and limits](help:apps-iphone-use).

### Limits

- On an unlocked device, the lock keeps someone else out of the whole app or only out of the modules the person chose. It does not protect the server, data on its way, or the device's storage against someone who can copy it.
- Not covered: notifications (their content follows the person's notification choices), contacts synced into the phone's Contacts app, and screenshots in a browser. A call rings over the lock; answering does not unlock.
- Nobody can reset a PIN. **Forgot PIN? Sign out** removes the offline copy and the PIN; the person signs in with the password and sets a new one. Recordings not uploaded yet stay.

### When it fails

- "The PIN kept in this browser is gone. Sign out, then sign in again to set a new one." (in an app: "on this phone" or "on this iPhone"): the person presses **Forgot PIN? Sign out**, then **Sign out**.
- "The phone has locked fingerprint and face unlock after too many tries. Try again later, or use the phone's PIN.": Android's own limit, not UniHub's.
- "Update the UniHub app to unlock with your fingerprint." or "Update the UniHub app to lock Chat.": the installed Android app is too old.
