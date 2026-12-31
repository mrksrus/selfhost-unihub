---
id: mail-folders
section: mail
title-user: Create, rename and delete email folders
title-admin: Mail folders
search: nested, organise, tidy, directory, favourite, order, sticky, not showing, remove
---

## user

1. Open **Mail** and press the account the folder is for.
2. Press the folder icon with a cog beside **Folders**. The window **Mail folders** opens.

![The folder icon with a cog beside Folders, above the folder list.](img:mail-folders-manage-icon)

3. Enter the name under **New folder name**. For a folder inside another one, choose that one under **Inside**.
4. Press **Add**.

The notice **Folder created for this account** appears. Your email service gets the folder too, so your other mail apps show it.

To rename a folder of your own, press the pencil beside it in **Mail folders**. **Move** puts it into another folder.

**Keep a folder at the top**

Press the pin icon on the folder in the list. It then shows above **More folders**.

**Delete a folder**

A folder that your email service also has is deleted there too, with the emails in it. This cannot be undone.

1. In **Mail folders**, press the bin icon beside the folder.
2. Tick **Delete it on the mail server as well, with its messages**.

![The question Delete Garden club? with Delete it on the mail server as well, with its messages ticked.](img:mail-folders-delete-server)

3. Press **Delete on server and in UniHub**.

For a folder that exists only in UniHub, press **Delete folder**. Its emails move back to **Inbox**.

### If it does not work

- **Add** is grey: you are in **All accounts**. Press one account first.
- Everything is grey: there is no connection. Folders can only be changed online.
- An icon is grey: **Inbox**, **Sent** and UniHub's other own folders cannot be renamed, moved or deleted.

Related: [Move, archive or delete an email](help:mail-move-delete) · [Sort email from a sender into a folder](help:mail-sender-rules) · [Use more than one email account](help:mail-accounts)

## admin

Mail › folder icon with a cog beside **Folders** (accessible name "Manage folders", no tooltip) › **Mail folders**. Creating needs one account selected; in All accounts and Legacy, **Add** is grey.

### How it works

- A folder created in UniHub is created on that account's mail server, in Download mode too. Renaming, moving and deleting a folder also act on the server in both modes.
- Folders that exist on the server are connected during sync. Gmail labels show as folders; folders under Gmail's "[Gmail]" level cannot be moved or renamed in UniHub.
- The system folders (Inbox, Sent, Drafts, Archive, Trash and the others) are UniHub views. The server's special folders (Sent, Drafts, Trash, Junk, Archive, All Mail) are mapped onto them by the server's own markers, or by their usual names where the server sets none.
- Deleting a folder that is only in UniHub moves its messages, and the sender rules filing into it, back to Inbox.
- Deleting a folder on the mail server deletes the server copy and its messages. A message the server still has elsewhere, a draft or a local copy stays and is filed again. Subfolders have to be deleted first.
- Pins belong to the mail account, at most 100, not offline. **Reset folders** unpins every folder of the account and touches no folder and no message.

### When it fails

- "Failed to create folder" with the server's reason: "A folder name cannot contain "<delimiter>" on this mail server.", "The folder name is too long" (over 255 characters), "Folder already exists", "This provider folder is already represented, possibly under Legacy shared. Choose a different name." or "The mail server did not create the folder: <reason>".
- "Saved locally. The mail provider could not create the folder; provider sync is not established yet.": the folder exists in UniHub only.
- Rename or move is grey, and the tooltip says why: "System folders cannot be moved or renamed", "A folder of this account is still being moved", "Rename or move this folder at your mail provider" (folders the server marks special, such as Junk), "Only a folder on a mail server can be moved".
- "Waiting for the mail server. If this stays, sync the account.": the server has not answered a folder change yet.
- "<name> was deleted on some servers only" or "<name> may not have been deleted": the dialog lists the result per server.
