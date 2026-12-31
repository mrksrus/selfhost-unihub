---
id: start-notifications
section: start
title-user: Get notifications on this device
title-admin: Notifications
search: push, alerts, alert, pop-up, banner, no notification, not getting notifications, not working, ringtone, badge, mute, silence, do not disturb, night, sleep, bedtime, off hours, battery optimisation, battery saver, delayed, preview, hide sender, privacy, lock screen, standby, notification tone
---

## user

On an iPhone or iPad, first add UniHub to the Home Screen from Safari and open it from there. The iPhone app has no **Send a test**: it notifies only while it is open, and only about chat messages and calls.

1. Open **Settings** and choose **Notifications**.
2. Beside **This device**, press **Turn on**.
3. If your browser or phone asks, allow notifications.
4. Press **Send a test**.

The test arrives shortly. Do this on every device that should notify you.

Further down the page, for all your devices:

- **New mail**: for each email account, turn **Notifications** on or off. Under **Folders**, a tick turns notifications on with **Only these folders** and off with **All folders except**. Under **What it shows**, choose how much a notification says.
- **Reminders**: turn each calendar on or off. Under **What a reminder shows**, choose whether it shows title and time.

For Chat, **What a notification shows** is under **Settings** › **Chat**.

For hours without email notifications, turn on **Quiet hours** for an account under **New mail** and set **From and until**. For Chat, calls and reminders, use your device's do-not-disturb setting. UniHub has no choice of sound.

![Quiet hours are on from 22:00 to 07:00.](img:start-notifications-quiet)

A browser where you do not open UniHub for 3 weeks is signed out, and its notifications stop.

### If it does not work

- **Notifications are blocked.**: allow them for UniHub in your browser's or device's settings. Then press **Turn on** here.
- No **Turn on** or no **Send a test** on an iPhone or iPad: open the UniHub you added to the Home Screen.
- Late or missing in the Android app: if **Allow in background** shows beside **In the background**, press it.

Related: [Put UniHub on your phone or computer](help:start-install) · [Lock UniHub on this device](help:account-app-lock) · [Find out what the iPhone app can and cannot do](help:apps-iphone-use)

## admin

Each person turns notifications on per device: Settings › Notifications › **This device**. A rule under Admin › Policies can cap what a notification shows; choices that show more are then greyed with "Set by your administrator".

### How it works

- Browsers and installed web apps use Web Push through the browser's push service (Google, Mozilla, Microsoft, Apple). The Android app keeps its own connection to the server, without Google's push service, and shows a quiet ongoing notification for it.
- The server decides what a notification shows before it leaves; the device never receives more. Mail: "<sender>: <subject>" or less. Reminders: title and time, or "Event reminder" / "ToDo reminder". Chat: never the text, only "New message" with or without the sender.
- The choices for mail and reminders are saved with the account. A device's subscription belongs to its session and ends with it. Signing in again as the same person turns notifications back on, unless they were turned off there.
- Quiet hours: a switch per mail account under **New mail**, off by default. **From and until** is preset to 22:00 to 07:00 and counts in the person's time zone (the server's until they choose one under Settings › Profile). An end before the start runs over midnight. Only that account's mail notifications are held back; the mail still arrives.
- Timing: new Inbox mail within seconds to about 30 s, other folders within about 5 minutes, reminders checked every 30 s.
- Android folds several notifications into one line. A tap on the line opens UniHub and keeps them; unfolded, each opens its own page.

### Why one does not arrive

- **This device** is off, or the browser or Android blocks notifications. When blocked, Settings shows the strip "Notifications are blocked on this device".
- The device was signed out: a browser unused for 21 days, signed out from another device, password changed, or the rule **Longest time signed in**. The Android app stays signed in while its notifications are on.
- Mail: the account's **Notifications** is off, its **Quiet hours** cover the time, the folder is quiet (by default Junk, Sent, Drafts, Trash and Archive), the message was already read, or it came with a first import. With Mail's **Background work** off (Settings › Pages and modules), nothing new arrives.
- Calendar: the calendar's switch is off, or **Background work** of Calendar and ToDo is off. A new item is announced only when it arrives from a synced calendar server; others' changes to a UniHub calendar only with **Notify me of others' changes** on in that calendar's settings.
- Android: **In the background** is restricted, the app was force-stopped, or the phone's Focus mode is on.
- iPhone and iPad: only the web app on the Home Screen notifies while it is closed. The iPhone app (row **This iPhone**, no **Send a test**) notifies only while it is open, and only for chat messages and calls.
- "You have a new notification" without content: the account is not signed in on that device, or the worker could not read the notification.

### Limits

- No choice of sound, no separate switch for reminders and for new items.
- A browser needs HTTPS and support for notifications.

### When it fails

- "The server has no registration for this phone. Turn notifications off and on again.": on that phone, Settings › Notifications › **This device** › **Turn off**, then **Turn on**.
