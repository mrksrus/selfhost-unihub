---
id: mail-not-arriving
section: mail
title-user: Find out why email does not arrive
title-admin: Mail sync: states, triggers and background work
search: not receiving, inbox empty, not updating, stuck, refresh, check mail, pull to refresh, sync error, push, re-authenticate, token expired, Google disconnected, Microsoft disconnected, password changed, late, delayed
---

## user

1. Open **Mail** and press the circle arrow at the top right. UniHub fetches new email at once. If **Mail sync** opens instead, go on with step 3.
2. If nothing comes, press the small arrow beside it (**Sync details**).

![The circle arrow and the small arrow at the top right, with Mail sync open: a line under each account, and Background sync.](img:mail-not-arriving-details)

3. In **Mail sync**, read the line under each account.

- **Not connected**: the account list says why, under the account's name.
- **Sign in again · edit the account** there: press the account's pencil, then **Sign in again**. Your email is kept.
- **Paused · edit the account to reconnect** there: press the account's pencil, then **Save Changes**.
- **Disconnected · local mail retained** there: press the account's pencil. Press **Sign in again** if the window shows it; otherwise enter the password and press **Save Changes**.
- **Sync failed** or **Waiting**: the line says why. Check the account's settings behind its pencil, then press **Sync now**.
- **Background sync** is off: turn it on. While it is off, new email comes only when you press the circle arrow.

Two small bars on the circle arrow also mean that **Background sync** is off.

### If it does not work

- New email is fine, but old email is missing: see [Choose Download or Sync](help:mail-download-or-sync).
- An email you wrote does not go out: see [Find out why an email does not send](help:mail-not-sending).
- A message says sign-in **is not set up on this server**: ask your administrator.

Related: [Clear a change that waits for your email service](help:mail-pending-changes) · [Get notifications on this device](help:start-notifications) · [Add an email account](help:mail-add-account)

## admin

Mail header, right end: the circle arrow syncs every account in view while idle and opens the panel otherwise. The chevron (**Sync details**) opens the panel **Mail sync**.

### How it works

- IMAP IDLE on the Inbox brings new mail within seconds; a server without IDLE is checked every 30 s. Folders are discovered at most every 5 minutes. **Sync now** is immediate and complete. Up to three accounts sync at once.
- **Background sync** in the panel is the same switch as Settings › Pages and modules › Mail › **Background work**. Off stops the checks and IDLE (no new mail, no "New Email" notification), scheduled sends, the return of snoozed messages and server deletion. **Sync now**, reads, stars, moves and sending go on.
- A Google or Microsoft mailbox whose access the provider ended becomes inactive, without a password, until the person signs in again. Changes made meanwhile wait. The person gets the notification "Sign in to <address> again".
- After a restore, a password account is "Paused · edit the account to reconnect" until the person saves it.

### What the button and the panel show

- Tooltip: "Sync mail", "Syncing" or "Requesting mail sync", then what applies of "<n> changes waiting", "<n> changes need attention", "sync failed", "status unavailable", "background sync paused".
- The circle arrow looks the same while a sync runs; the panel shows what it does.
- Badge: the number of waiting changes. Amber dot: attention, failure or unknown state. Two small bars: background sync paused.
- Running: "Queued · <phase> · <x of y>", "Syncing · <phase> · <x of y>", with "Cancelling at the next safe point" after **Cancel**.
- Stopped: "Waiting · <reason>" (default "provider or credentials needed"), "Sync failed · <error>" (default "check the account and try again"), "Folder not moved · <reason>", "Sync cancelled · last sync <time ago>".
- At rest: "Up to date · <time ago>", "Not syncing · last sync <time ago>", "Not synced yet", "Not connected" (inactive account).
- Coverage: "Inbox current", "Older mail not fully covered", "Bodies still downloading", "Flag coverage pending".

### When it fails

- "Mail sync status is unavailable. An accepted sync may still be running."
- "You are offline. Sync status and actions return when you reconnect."
- Attention tray: "Sign in to <address> again" (**Sign in**), "Mail sync failed for <address>" (**Open sync details**).
- "<Google/Microsoft> sign-in is not set up on this server.": see [Google sign-in for mailboxes](help:admin-google-sign-in).
- A row "Local copy · provider presence unverified": not found on the server at the last complete sync.
