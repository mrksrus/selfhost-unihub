---
id: start-offline
section: start
title-user: Read without a connection
title-admin: Offline reading
search: no internet, no signal, no network, no Wi-Fi, airplane mode, aeroplane mode, flight mode, flight, train, tunnel, offline mode, offline copy, cache, download for offline, available offline, read-only, snapshot
---

## user

1. While you have a connection, open **Settings** and choose **Offline reading**.
2. Beside **This device**, press **Turn on**.

The row now says how many emails, contacts and events are saved, and when.

Without a connection, UniHub opens this saved copy, also when the connection drops while you use it. A banner shows when it was saved. Without a copy, what you had open in UniHub stays on the screen.

In the copy are your latest 100 emails (no drafts), all your contacts, and all your events and tasks. Older emails, files attached to emails, recordings and Chat are not in it.

You can read the copy. Sending, editing, deleting and ticking off a task need a connection. When it is back, UniHub goes on by itself.

UniHub updates the copy while it is open on your screen and connected. **Refresh now** does that at once, for example before a flight. **Clear** removes the copy from this device, and so does signing out.

### If it does not work

- **Turn on** is grey: check your connection, then read what the row says.
- **Not available on this server.**: your administrator does not allow offline copies.
- UniHub asks for your PIN or fingerprint first: the app lock is on.

Related: [Put UniHub on your phone or computer](help:start-install) · [Lock UniHub on this device](help:account-app-lock)

## admin

Each person turns it on per device: Settings › Offline reading › **This device** › **Turn on**. A rule under Admin › Policies can forbid offline copies.

### How it works

- The copy is kept in the browser's IndexedDB, per person: the latest 100 non-draft emails of all accounts with full text, all contacts (Company and shared books included, every value, no photos), and all calendar entries and tasks with subtasks. Up to 32 MiB.
- It refreshes about every 5 minutes while UniHub is open, visible and connected, and downloads only when something changed.
- Offline, UniHub opens the copy read-only, with a banner that shows the saved time and **Try again** for the connection. Changes are refused, not kept for later; only a Chat message and a recording not uploaded yet wait. A page the copy does not hold says that it could not be loaded. Opening a message offline does not mark it read.
- Cleared by sign-out, **Clear**, another person signing in, **Forgot PIN? Sign out**, and the rule.
- Under the rule the row is greyed with "Your administrator does not allow offline copies." Each browser and app deletes its own copy the next time it is online. One that never comes online keeps it.
- With the app lock on, an offline start asks for the unlock first.
- Separately, every device keeps its last lists sealed, so the next start shows them at once. That store cannot be read offline or after sign-out and has no switch.

### Limits

- Not offline: attachments' files, raw mail, remote images, recordings, Chat (it keeps its own store), Admin pages, search across the server, and mail older than the latest 100.
- A copy that would pass 32 MiB fails with an explanation; nothing is left out silently.
- Browser storage limits or clearing site data can remove the copy. It is a convenience copy, not a backup.

### When it fails

- "Offline data was incomplete." or "Offline sync failed.": no new copy was saved. Try again with **Refresh now**, or with **Turn on** if there was no copy yet.
- "Could not clear offline data.": the copy is still in the browser.
