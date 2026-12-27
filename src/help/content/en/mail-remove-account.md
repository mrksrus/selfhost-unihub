---
id: mail-remove-account
section: mail
title-user: Remove an email account
title-admin: Disconnecting and removing mail accounts
search: delete mailbox, unlink, log out of mailbox, sign out of mailbox, stop receiving, get rid of, old address, close mailbox, local data, wipe
---

## user

Either way, your email stays at your email service (for example Gmail). You decide what happens to UniHub's copy:

- **Disconnect and keep mail**: UniHub stops fetching and sending for this account and forgets its password. The emails, attachments and linked calendar stay in UniHub.
- **Remove the account with its mail**: UniHub deletes its copy of the emails, attachments and linked calendar. This cannot be undone, and nothing goes to the Bin.

1. Open **Mail**. On a phone, tap the name under the page title.
2. Press the **X** beside the account. With a mouse, it shows when you point at the account.

![Pointing at Work reveals the circled X to the right of the pencil.](img:mail-remove-account-x)

3. Choose **Disconnect and keep mail** or **Remove the account with its mail**.

![The window Disconnect mail account? with Disconnect and keep mail and Remove the account with its mail.](img:mail-remove-account-choice)

4. To remove, type the account's address and press **Remove account and mail**.

A disconnected account stays in the list as **Disconnected · local mail retained**. To use it again, press its pencil. To delete its email from UniHub later, press the bin icon beside it.

### If it does not work

- A choice is grey: your administrator does not allow it.
- **Removal blocked:** or **Delete blocked:** because Calendar is off: open **Settings** › **Pages and modules** and turn on **Calendar and ToDo**. Then try again.
- Blocked because of an unresolved outcome: your email service has not confirmed a change yet. Connect the account again, then see [Clear a change that waits for your email service](help:mail-pending-changes).

Related: [Add an email account](help:mail-add-account) · [Use more than one email account](help:mail-accounts) · [Delete your data or your account](help:account-delete)

## admin

Mail › **X** beside the account › **Disconnect mail account?**. On a disconnected account the X is a bin icon that opens the confirmation at once.

A person's account: Admin › People › the person › **Mail accounts** › **⋯** › **Disconnect, keep mail** or **Remove with its mail**; once disconnected, **Delete UniHub's copy of the mail**. Your password stands in for the typed address, and the rules below do not apply. Audit: `admin.mail_account_removed`, `admin.mail_account_reset`.

### How it works

- **Disconnect and keep mail** sets the account inactive, deletes the stored password, cancels its sync, turns server deletion off and marks every pending server deletion "skipped". Mail, attachments, S/MIME certificates and the operation history stay. Security log: `mail.account_disconnected`.
- A linked calendar that uses the mail login (CalDAV, Microsoft, Exchange) stops with it. A calendar subscription goes on.
- **Remove the account with its mail** disconnects, then purges. One database transaction deletes the account, its mail rows, the linked calendar account with its calendars and events, and the S/MIME certificates. Attachment and raw `.eml` files are deleted afterwards; while a backup is copying files, that waits. The security log records the counts.
- Neither deletes anything at the provider. Mail does not go to Settings › Bin.
- The confirmation counts what goes and asks for the account's address. Case is ignored.

### What you can set

Admin › Policies › Accounts. Changing a rule deletes nothing.

- **Removing accounts**: **Not allowed** greys the X and **Disconnect and keep mail**.
- **Deleting UniHub's copy of an account's mail**: **Not allowed** greys the bin icon and the confirmation's button.
- **Remove the account with its mail** is grey when either is **Not allowed**.

### When it fails

The preview says "Removal blocked:" or "Delete blocked:" and one of these:

- "This account has a linked calendar and Calendar is turned off. Turn Calendar on to delete it with the account.": the person turns on **Calendar and ToDo** under Settings › Pages and modules.
- "This account is the source of mail retained in another account."
- "Provider changes have an unresolved outcome. Reconnect and reconcile them before purging.": the person reconnects, then settles the lines under **Changes not applied** in the panel **Mail sync**. See [Changes waiting for the mail server](help:mail-pending-changes).

After the choice:

- "The account was disconnected and its local mail kept: …": the disconnect worked and the purge was refused, for the reason that follows.
- "Could not verify the purge preview.": the preview could not be read.
