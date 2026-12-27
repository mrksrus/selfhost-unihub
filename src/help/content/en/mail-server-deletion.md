---
id: mail-server-deletion
section: mail
title-user: Delete emails at your email service once UniHub has them
title-admin: Server deletion after download
search: free up space, mailbox full, quota, storage full, remove from server, delete on server, keep only in UniHub, leave on server, POP3, archive locally, clear mailbox, only copy, over capacity
---

## user

Ten minutes after you turn this on, UniHub starts to delete email at your email service (for example Gmail). It deletes every email it has already copied, not only new ones. Each new email follows once UniHub has copied it.

UniHub's copy can then be the only one you have. The app calls this experimental and says Download is not a backup. It works only for an account on **Download**.

1. Open **Mail** and press the pencil beside the account.
2. Under **How should UniHub handle this account?**, check that **Download** is chosen.
3. Tick **Delete emails on server after download**.

![Delete emails on server after download is ticked, with the notice Experimental under it.](img:mail-server-deletion-tick)

4. Press **Save Changes**. The ten minutes start now.

Under the account's name you see **Server delete queued until** and the time the deleting starts.

To stop, take the tick away and press **Save Changes**. Nothing is deleted before the ten minutes are over. Changing the account to **Sync** or disconnecting it turns the deleting off too.

### If it does not work

- **Save Download mode first.** shows in place of the box: press **Save Changes** and open the account again.
- The box is grey with a lock: your administrator has set it.
- Nothing is deleted: open **Settings** › **Pages and modules** and check that **Background work** is on for **Mail**. Gmail may archive an email instead of deleting it.

Related: [Choose Download or Sync](help:mail-download-or-sync) · [Remove an email account](help:mail-remove-account)

## admin

Pencil › **Edit Mail Account** › **Delete emails on server after download**. Download mode only, off by default.

### How it works

- Saving with the box ticked starts one 10-minute grace for the account and queues every completely imported message that has a stored raw `.eml` archive. After the grace, the queued messages are deleted on the server. Each later import is queued when it arrives; there is no grace per message.
- Each message is deleted by IMAP UID in its source folder. UniHub refuses to expunge without UID-scoped expunge.
- The account's setting is checked again before each message.
- Deleting waits while a sync runs and while Mail's **Background work** is off.
- Switching modes turns it off. Disconnecting turns it off and marks every pending deletion "skipped".
- On a Sync account that is switching to Download, the checkbox is replaced by "Save Download mode first. Server deletion stays off; you can turn it on afterward in these settings."
- The dialog warns: "The local copy may become your only remaining email. Backups then always include this account's mail."
- State under the account's name: "Server delete enabled", "Server delete queued until <time>", "Server delete running", "<n> server deletes pending", "<n> server delete failed".

### What you can set

Admin › Policies › Mail accounts:

- **Deleting downloaded mail at the provider**: **Their choice**, **Not allowed** or **Required for new accounts**. Not allowed: accounts that delete at the provider stop deleting there. Required: ticks and locks the checkbox, on a new Download account only.
- **New accounts use** › **Download and delete at the provider** ticks and locks it in the same way.

### Limits

- Gmail may archive instead of delete.
- Download mode is experimental: "Not a backup, and UniHub has no reliable export yet. Use it only for mail you can afford to lose."

### When it fails

- "Automatic server deletion is unavailable in Sync mode.": the account is on Sync.
- "Save Download mode first, then explicitly enable server deletion if wanted.": save the mode, then tick the checkbox.
- A locked checkbox reads "Your administrator does not allow deleting mail at the provider." or "New mail accounts delete downloaded mail at the provider, as your administrator requires."
