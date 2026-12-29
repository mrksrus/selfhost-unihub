---
id: account-bin
section: account
title-user: Get back something you deleted
title-admin: The Bin
search: recycle bin, wastebasket, recently deleted, undelete, recover, recovery, deleted by mistake, accidentally deleted, lost contact, lost event, missing task, empty trash, permanently delete, purge, retention
---

## user

1. Open **Settings** and choose **Bin**.
2. Find the item under **In the bin**.
3. Press **Restore**.

The notice **Restored** appears and the item is back.

The Bin holds deleted contacts, events, tasks, recordings and calendars. A deleted email is not here: look in the **Trash** folder of its email account. Chat messages do not go to the Bin.

Right after you delete something, **Undo** on the notice **Moved to the bin** brings it back too.

**How long items stay**

Under **Keep deleted items for**, choose **7 days**, **30 days**, **90 days** or **Until I delete them**. After that time an item is deleted for good. A shorter time also counts for items already in the bin.

**Delete for good**

This cannot be undone. For one item, press **⋯** beside it, choose **Delete for good**, then press **Delete for good** again. For all of them, press **Empty bin**, then **Delete for good**.

![The Bin item’s ⋯ menu shows “Delete for good” below the Restore button.](img:account-bin-menu)

### If it does not work

- UniHub asks for another calendar or list: the item's own calendar or list is gone or cannot be changed. Choose one that is not grey and press **Restore there**, or press **Not now**.
- **Delete for good** and **Empty bin** are grey: your administrator does not allow deleting from the bin.
- The Bin does not load: it needs a connection.

Related: [Delete your data or your account](help:account-delete) · [Download a copy of your data](help:account-export)

## admin

Settings › Bin holds a person's deleted items of every module; Contacts, Calendar and Recordings show the same list for their own items. Admin › Policies › Bin and data: set **Users may empty the bin or delete for good** to **Not allowed**; only then **Deleted items are kept at least** applies (30 days, 90 days or Until restored).

### How it works

- Into the bin go contacts (also those deleted from the phone), events, tasks, recordings, calendars and a shared book's contacts. The whole item is kept. Mail uses its Trash folders; chat messages have no bin.
- Each person chooses 7, 30 (default) or 90 days, or forever. A shorter time also shortens the wait of items already in the bin.
- A purge runs every hour. It deletes what is past its time, never while the module is off, and never what your minimum still keeps.
- The bin of a shared book, a group calendar or an organisation calendar keeps items 30 days, or your minimum. Everyone who can edit it sees that bin. An item deleted from a person's calendar is also in the owner's bin, under the owner's time.
- A restored event comes back with its subtasks, attendees and the owner's order, and for everyone who can still see the event with their own reminders. Restoring a synced calendar item creates it on the calendar server again. If its calendar is gone or read-only, a dialog asks for another calendar or list.
- ToDo has no bin entry of its own: deleted tasks are in Calendar's bin and in Settings › Bin.
- The bin is in the server's backup and not in **Export my data**.

### Limits

- With deleting for good forbidden, **Delete for good** and **Empty bin** are greyed with "Your administrator does not allow deleting items from the bin for good." The shorter times are greyed with "Your administrator keeps deleted items at least <n> days." or "… until they are restored."
- While deleting for good is not allowed, people also cannot delete from the Trash of a Download-mode mail account.
- **Delete all** under Settings › Delete data does not go through the bin.
- In the bin of another person's calendar, deleting for good needs the owner's rule too: "The rules for this calendar's owner do not allow deleting its items for good."
- A locked module's bin asks for the unlock. The bin needs a connection.

### When it fails

- "Emptying stopped" / "<n> items were deleted before your administrator stopped deleting from the bin. The rest stays in the bin.": the rule changed while the bin was being emptied.
- "Nothing restored": the notice gives the reason.
