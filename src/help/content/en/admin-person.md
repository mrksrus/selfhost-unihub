---
id: admin-person
section: admin
title-admin: Sign out, deactivate or delete a person
search: offboarding, leaver, employee left, former employee, suspend, disable account, lock out, block user, kick, remove user, log out everywhere, lost phone, stolen laptop, reactivate, unblock, erase, GDPR erasure, right to be forgotten
---

## user

Only an administrator deactivates or deletes another person's account. To delete your own, see [Delete your data or your account](help:account-delete).

## admin

Admin › People › the person's name. Their mail accounts, bin and stored data: [A person's accounts and data](help:admin-person-data).

**Sign out**

Sign-in and devices › **Sign out all** signs the person out everywhere; **Sign out** beside a device ends that one. Both ask for your password. Their data stays; the person signs in again and enters their chat passphrase on each device that was signed out.

**Deactivate**

1. Open **Deactivate or delete** and press **Deactivate**.
2. Under **Calendars they share**, choose for each calendar: **Leave it as it is** (default), **Make it an organisation calendar**, **Hand it to** or **Delete it to their bin**.

![The open list for Support rota lets you leave the calendar as it is, make it an organisation calendar, hand it to Ada or Grace Example, or move it to the person's bin.](img:admin-person-deactivate)

3. Enter **Your password** and press **Deactivate**.

The person is signed out everywhere and cannot sign in. Their data, groups and manager roles stay. **Activate** asks for no password; a calendar you handed over, made an organisation calendar or deleted to their bin stays that way.

**Delete**

Deleting removes the account with all of its data for good. Only a backup of the server brings it back. To keep the data, deactivate instead.

1. Open **Deactivate or delete** and press **Delete person**.
2. Under **Calendars they share**, choose **Make it an organisation calendar** (default), **Hand it to** or **Delete it with the person**. A calendar deleted with the person is gone for everyone it is shared with.
3. Enter **Your password** and press **Delete person**.

### How it works

- Deactivating also withdraws pending calendar offers to and by the person and hides their company directory entry. Their scheduled emails are not sent. In chats they cannot read what is written while they are away.
- Deleting also removes the person's shares, the shares on their calendars and their files.
- Their chat messages and chat files stay for the others, with the sender emptied. Shared address books they created stay; administrators keep managing them.
- Both are in the security log (Admin › Security › Events, **Administration**); a deletion is `admin.user_deleted`.

### When it fails

- "Cannot deactivate the last active admin", "Cannot delete the last active admin": make someone else an administrator first.
- Greyed buttons: the person is the owner, or another administrator and you are not the owner.
- "Could not load the calendars and address books they share": press **Try again**. The button stays grey until the list is there, so that no shared calendar is missed.
- A calendar handed over before a refusal stays handed over. The dialog lists what is left.
