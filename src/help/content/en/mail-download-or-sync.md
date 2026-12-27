---
id: mail-download-or-sync
section: mail
title-user: Choose Download or Sync
title-admin: Download and Sync modes
search: mirror, two-way, local copy, like Outlook, like Thunderbird, same on all devices, deleted everywhere, retention, mail window, older mail missing, emails disappeared, emails gone, Gmail labels, switch mode, synchronise, synchronize
---

## user

- **Sync** works like your other mail apps. What you read, star, move or delete here changes at your email service too, and the other way round.
- **Download** keeps a copy of its own. What you read, star, move or delete here stays in UniHub, and an email deleted elsewhere stays here. A folder you create, rename, move or delete changes at your email service too. The app calls **Download** experimental and says it is not a backup.

Changing to **Sync** removes from UniHub every email your email service no longer has, also those you deleted there with another app. UniHub cannot bring them back. By default, trash and spam older than a month go too. Export them first if you need them.

1. Open **Mail** and press the pencil beside the account.
2. Under **How should UniHub handle this account?**, choose **Sync** or **Download**.
3. Read **Before you save**. It says how many emails will be removed from UniHub. Emails deleted with another app are not in that number: UniHub cannot count them beforehand.

![Before you save warns that 42 emails will be removed from UniHub and offers Export my mail first.](img:mail-download-or-sync-before)

4. To keep a copy of them, press **Export my mail first**.
5. Type the account's address into the field if UniHub asks for it.
6. Press **Save Changes**.

With **Sync**, **Keep mail from the last** sets how far back UniHub shows email. Older email stays at your email service.

### If it does not work

- A choice is grey with a lock: your administrator has set it.
- Older emails are missing in a **Sync** account: choose **All mail** under **Keep mail from the last**.
- **Save Changes** stays grey: wait for the count under **Before you save**, then type the account's address.

Related: [Add an email account](help:mail-add-account) · [Get back a deleted email, or delete it for good](help:mail-trash) · [Delete emails at your email service once UniHub has them](help:mail-server-deletion)

## admin

Per account: pencil › **Edit Mail Account** › **How should UniHub handle this account?**. Rules: Admin › Policies › Mail accounts.

### How it works

- **Download** imports and keeps. Read, star, move and delete stay in UniHub; read and star come from the server once, at import. Mail deleted on the server stays.
- **Sync** sends read, star, move and delete to the server (delete moves to the server's Trash) and follows changes made elsewhere. Mail proven gone from every server folder is removed locally with its files, in background batches of at most 200.
- Sync has two windows: **Keep mail from the last** (2 weeks to 1 year, or All mail; default All mail) and **Trash & spam: keep the last** (default 1 month). Mail outside a window is removed locally only. Its age is the server's receive date (INTERNALDATE).
- Creating, renaming, moving and deleting a folder change the server in both modes, and so does [server deletion](help:mail-server-deletion).
- **Before you save** counts what a change removes. Mail another app deleted on the server is missing from the count, because a Download account never checks which messages the server still has; Sync removes it too. The address is required when switching to Sync, when anything would be removed, when the count failed or when the server asks for it.
- Sync to Download deletes nothing and drops the Sync confirmation; switching back asks again.
- An older Sync account that is not confirmed yet shows "Turn on mail-client behavior for <address>" with **Export first** and **Confirm…**. The Attention tray counts it as "<n> mail account(s) need(s) a decision". Until then, mail deleted on the server stays in UniHub.

### What you can set

- **New accounts use**: Their choice, Download, Download and delete at the provider, Sync. Preselected and locked in the account dialog.
- **Download mode**, **Sync mode**: **Not allowed** refuses adding such an account or switching to it. Existing accounts keep working.

### When it fails

- "Couldn’t check how many emails would be removed: <reason>": **Try again**, or save after typing the address.
- Gmail with "All Mail" hidden from IMAP: UniHub cannot tell archived mail from deleted mail and keeps it. The account dialog and the sync panel show "In Gmail: Settings → Labels → All Mail → Show in IMAP."
