---
id: admin-person-data
section: admin
title-admin: A person's accounts and data
search: on behalf of, impersonate, act as user, log in as user, set up mail for someone, someone's mailbox, clean up, purge, wipe, free space, former employee's mail, empty someone's bin, fix directory entry, wrong phone number
---

## user

An administrator can set up or remove your accounts for you. Ask yours. What they can see is in [Find out what your administrator can see and do](help:account-what-admin-sees).

## admin

Admin › People › the person's name › **Accounts and data**. What you do on this tab is done for the person as if they did it, each time with your password. A rule that forbids them an action does not apply to you here.

- **Mail accounts**: **Add mail account**. An account's menu has **Change settings or password**, **Disconnect, keep mail** and **Remove with its mail** (for a disconnected account **Delete UniHub's copy of the mail**).

![The ⋯ menu beside a mail account lets you change its settings or password, disconnect it and keep its mail, or remove it with its mail.](img:admin-person-data-menu)

- **Calendar accounts**: **Add calendar account**. An account's menu has **Change settings or password** and **Remove account**; the local account has neither.
- **Exports**: **Delete** removes an archive from the server.
- **Bin**: each item with its title and the day it goes for good; **Empty bin**, **Empty** for one module, **Delete for good** for one item.
- **Delete data**: **Delete all** for **Contacts**, **Calendar and ToDo**, **Mail accounts** or **Recordings**. Only a backup brings the data back.

The person's company directory entry is on **Overview** › **Company directory**: change the fields and press **Save correction**. That asks for no password.

### How it works

- **Disconnect, keep mail** stops the sync and removes the saved password. The mail stays in UniHub.
- Removing an account with its mail deletes UniHub's copy of the account, its mail, its attachments and its linked calendar. Mail at the provider is not touched.
- **Remove account** takes a calendar account's calendars and events out of UniHub. Nothing is deleted on the calendar server.
- Deleting in the bin is allowed whatever the bin rule says for the person.
- **Delete data** does the same as the person's own Settings › Delete data: [Delete your data or your account](help:account-delete).
- The tab's actions are security entries, under Admin › Security › Events, **Administration**, also while the Activity log is off.

### Limits

- You cannot read the person's mail on this tab or download their export. Only the person downloads it.
- An export's **Delete** is greyed while the export runs.
- A person's sync failures do not reach you; they show in the person's own bell. On this tab, each account's line shows its state, for example "Download · paused · synced <time>" or "disconnected, mail kept".
