---
id: account-delete
section: account
title-user: Delete your data or your account
title-admin: Delete data and delete account
search: close account, remove account, cancel account, leave, quit, wipe, erase, clear everything, start over, reset, delete all contacts, delete all emails, remove everything, right to be forgotten, GDPR, permanently, irreversible, undo delete, terminate membership, purge account
---

## user

What you delete here is gone for good. It does not go to the Bin, and you cannot bring it back. For a copy first, see [Download a copy of your data](help:account-export).

**Everything of one kind**

1. Open **Settings** and choose **Delete data**.
2. Press **Delete all** beside **Contacts**, **Calendar and ToDo**, **Mail accounts** or **Recordings**.

- **Calendar and ToDo** also deletes your calendars and calendar accounts.
- **Mail accounts** removes the accounts and their email from UniHub. The email at your email service stays.

3. Read in the window what will be deleted. Press **Delete all** only if all of it may go.

A notice such as **All contacts deleted** appears.

**Your account**

This deletes your account with all its email copies, contacts, calendars, tasks and recordings. UniHub calendars and lists you share with others stay with them. Calendars from Google, Microsoft 365 or another server are only removed from UniHub.

1. Open **Settings** and choose **Delete data**.
2. Under **Account**, press **Delete account**.
3. The window lists the calendars and lists you share. Enter your password and press **Delete account**.

UniHub then shows the sign-in page.

### If it does not work

- **Delete all** or **Delete account** is grey: your administrator does not allow it. Ask them.
- **That is not your password**: nothing was deleted. Check the password and try again.
- Things you deleted earlier are still in **Settings** › **Bin**. For one, press **⋯** beside it, choose **Delete for good**, then press **Delete for good** again. **Empty bin** deletes everything in the bin.

Related: [Get back something you deleted](help:account-bin)

## admin

People delete their own data under Settings › Delete data: **Delete all** per module, and **Delete account**. Admin › Policies can forbid either: **Settings › Delete data** (Bin and data) and **Deleting one's own UniHub account** (Accounts). You can still delete a person's account on Admin › People.

### How it works

- The four **Delete all** actions are the same service as the administrator's path. They do not go through the bin; what was in the bin before stays there.
- Clearing Calendar and ToDo deletes events and tasks with the person's calendars and calendar accounts, and leaves one new, empty UniHub calendar.
- Clearing Mail removes every mail account and UniHub's copy of its mail. Mail on the providers' servers is not touched.
- **Delete account** asks for the password. It deletes the person's row and, with it, their rows in every other table; then the files: mail attachments, raw mail, recordings and exports.
- When people delete their own account, every UniHub calendar or list they share becomes an organisation calendar; it keeps its shares, and you find it under Admin › Calendars. Their dialog lists them first. When you delete a person, the dialog asks for each shared calendar: hand it to someone, make it an organisation calendar, or delete it.
- Shared address books the person managed stay; they belong to the organisation.
- With any app lock on, the section asks for the unlock first.

### Limits

- Nothing here can be undone. Only the server's backup still holds the data.
- Every **Delete all** is greyed with "Your administrator does not allow deleting data." when the rules forbid deleting data or deleting from the bin for good. Clearing Calendar or Mail also needs **Removing accounts** allowed; Mail also **Deleting UniHub's copy of an account's mail**.
- With deleting the account forbidden, **Delete account** is greyed with "Your administrator does not allow deleting your UniHub account."

### When it fails

- "The owner cannot be deleted. Hand ownership to another administrator first."
- "Cannot delete the last active admin": another active administrator has to exist first.
- "Nothing deleted yet" on Mail: a change at the provider is not settled yet. The notice gives the server's reason.
- "Too many attempts": the password was wrong too often. Nothing was deleted.
