---
id: mail-pending-changes
section: mail
title-user: Clear a change that waits for your email service
title-admin: Changes waiting for the mail server
search: needs your attention, pending, stuck, unconfirmed, badge, number on the arrow, amber dot, give up, jumped back, out of sync, conflict, mismatch, other app
---

## user

You marked, starred or moved an email, and your email service has not confirmed it yet.

1. Open **Mail** and press the small arrow beside the circle arrow at the top right (**Sync details**).
2. In **Mail sync**, look below the list of accounts.
3. If it says **changes waiting for the server**, wait. Your email already shows what you asked for.
4. If it says **Changes not applied**, choose on each line what should happen:

- **Retry**: UniHub tries again.
- **Check outcome** (shown in place of **Retry**): UniHub checks whether your email service has moved the email.
- **Discard**: UniHub drops your change. The email shows again what your email service has.
- **Accept server state**, then **Stop tracking and sync**: the email stays where your email service has it.

![Under Changes not applied, Retry and Discard appear below the failed folder move.](img:mail-pending-changes-failed)

When nothing is left, it says **All your changes are confirmed by the server.**

### If it does not work

- A line says **Retry after the next sync**: press **Sync now** beside the account. Then press **Retry**.
- **Check your connection and try again.**: once your connection is back, press the same button again.

Related: [Find out why email does not arrive](help:mail-not-arriving) · [Move, archive or delete an email](help:mail-move-delete)

## admin

Panel **Mail sync** (**Sync details**), below the accounts. The section has no visible heading; its accessible name is "Server changes". Only a Sync account sends reads, stars and moves to the mail server.

### How it works

- A change shows in the list at once. UniHub's acceptance and the server's confirmation come afterwards. A flag write changes only that one flag.
- A failed change backs off for up to an hour. A sent move is never sent again on a guess.
- Until confirmed, the row and the reader show a small hollow dot: "Read change waiting for the server", "Star change waiting for the server" or "Read and star changes waiting for the server".
- The Attention tray says "<n> mail change(s) need(s) your attention" with **Review**.
- A button shows only when the server allows the action: **Retry** (for a sent move **Check outcome**), **Discard**, **Accept server state**.
- **Accept server state** asks: "UniHub will stop tracking this move and sync the account again. The message stays wherever the provider has it; nothing is sent to the provider." The buttons are **Stop tracking and sync** and **Keep tracking**.

### What a line says

Headings: "All your changes are confirmed by the server.", "<n> changes waiting for the server", or "<n> change(s) need(s) your attention" over "Changes not applied". Each line is "Read status change", "Star change" or "Folder move" and one state:

- "waiting for the server.", "sending to the server.", "confirming with the server."
- "checking what happened at the provider."
- "server busy; retry in <time>." or "retrying soon."
- "request rejected; no provider confirmation."
- "outcome uncertain; do not send this move again."
- "the message was moved on the server, perhaps by another app, and UniHub has not found it yet. Retry after the next sync, or discard."
- "the message changed on the server. Retry after the next sync, or discard."
- "the server reset this folder. Retry after the next sync, or discard."
- "provider change needs review."

### When it fails

- "Outcome check could not be requested. Check your connection and try again."
- "The change could not be discarded. Check your connection and try again."
- "The server state could not be accepted. Check your connection and try again."
- "Server change status is unavailable. Accepted changes may still be waiting."
