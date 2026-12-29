---
id: apps-iphone-use
section: apps
title-user: Find out what the iPhone app can and cannot do
title-admin: The iPhone app: lock, contacts, notifications and limits
search: push, no notifications, missed call, phone does not ring, silent, widget, lock screen, caller ID, address book on iPhone, sync contacts, airplane mode, default mail app, share sheet, privacy screen, biometrics
---

## user

**What it adds**

- A lock with Face ID, Touch ID or the iPhone's passcode. See [Lock UniHub on this device](help:account-app-lock).
- A screenshot of **Chat** normally shows a black page. Do not rely on it.
- Your UniHub contacts in the iPhone's own contacts.

**Put your contacts on the iPhone**

1. In the app, open **Settings** and choose **Offline reading**.
2. Under **Contacts on this iPhone**, press **Turn on…**, then **Turn on**.

![Under Contacts on this iPhone, syncing with this iPhone is on.](img:apps-iphone-use-contacts)

3. Give full access when the iPhone asks.

The contacts are in a group named UniHub. What you change there is saved to UniHub. A contact you delete there comes back.

**What it cannot do**

- Notifications appear and calls ring only while UniHub is open. They come for chat messages and calls, not for email, events or tasks.
- It does not start without a connection.
- It cannot be the iPhone's email app, and other apps cannot share into it.

**Notifications while the app is closed**

1. Open UniHub in Safari and tap the share button.
2. Choose **Add to Home Screen**.
3. Open UniHub from the Home Screen, sign in and turn notifications on.

That is a second UniHub on the iPhone, with its own sign-in.

### If it does not work

- No **Turn on…**: your administrator does not allow UniHub contacts on phones.
- UniHub does not turn the contacts on: the iPhone keeps its contacts in an account without groups, for example Exchange.

Related: [Get the UniHub app on your iPhone](help:apps-iphone) · [Get notifications on this device](help:start-notifications)

## admin

What the iPhone app does on the phone itself. Installing it and what the server must offer: [The iPhone app and the server](help:apps-iphone).

### How it works

- App lock: Face ID, Touch ID or the iPhone's passcode; without a passcode, a UniHub PIN. A cover hides the app switcher. "Also when the phone is locked" is not offered.
- Screenshots: while the rule **Screenshots in the apps** forbids them, and always in Chat, a screenshot shows a black page.
- Contacts: Settings › Offline reading › **Contacts on this iPhone** › **Turn on…**; iOS then asks for full access. They sync both ways into a group "UniHub" in the iPhone's default account. If that is iCloud, the person's other Apple devices get them too.
- Nothing done on the iPhone deletes a contact or a photo in UniHub.
- Signing out takes UniHub's contacts off the iPhone. A card the person merged with one of their own in the Contacts app stays, outside the group, as long as it holds something UniHub has not taken over.
- A card from a book the person may only read, or from Company, goes back to what UniHub has at the next sync. If the person had added something to it, for example by merging it with a card of their own, that card stays as theirs and UniHub's comes beside it. Later changes in the book reach UniHub's card only.
- The rule **Contacts on the phone** covers the iPhone app too: with it off, **Turn on…** is hidden and the app's background sync is refused.
- The page follows Settings › Profile › Language. With **Same as this device** it takes the iPhone's language.

### Limits

- Notifications and ringing only while UniHub is open, for chat messages and calls. No mail, calendar or task notifications, no test notification, no CallKit. A running call continues when the iPhone locks.
- For notifications while it is closed, people also add the web app to the Home Screen from Safari: a second install with its own sign-in.
- No service worker in the app, so it does not start offline.
- Contacts sync only while UniHub is open, and only with a server from 0.44.
- An account without groups, such as Exchange, is refused as the place for the contacts.
- The black screenshot rests on behaviour Apple does not document and may not hold in every iOS version.
- UniHub cannot be the iPhone's mail app, and takes no shares.
- Widgets only with `UniHub-full.ipa`. Otherwise **This install** says "This install has no widgets."
