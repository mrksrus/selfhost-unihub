---
id: mail-move-delete
section: mail
title-user: Move, archive or delete an email
title-admin: Moving and deleting mail
search: file, put away, bulk, select all, remove, rubbish, tidy inbox, clean up, keyboard
---

## user

1. Tick the email in the list: press the square at its left. Tick more to change several at once.
2. Press **Move** and choose a folder, or press **Delete**. On a phone the buttons show only icons.

A notice such as **Moved to Trash** appears. Press **Undo** on it within 8 seconds to put the email back where it was.

- To archive, move the email to **Archive**. There is no separate button for it.
- An open email has no buttons to move or delete it. Go back to the list.
- With a mouse you can also right-click an email, or drag it onto a folder.
- On a phone you can also swipe: see [Swipe emails on a phone](help:mail-swipe).

A deleted email is in **Trash**, not under **Settings** › **Bin**. To get it back, see [Get back a deleted email, or delete it for good](help:mail-trash).

### If it does not work

- **Waiting for the server** on the notice: your email service has not confirmed the change yet. If it stays that way, see [Clear a change that waits for your email service](help:mail-pending-changes).
- A folder is missing under **Move** in **All accounts**: press the folder's account first, then move the email.
- **Archive** is missing under **Move**: your email service has no such folder. Create one named "Archive" there; it appears here after the next sync.

Related: [Create, rename and delete email folders](help:mail-folders) · [Sort email from a sender into a folder](help:mail-sender-rules)

## admin

Ticked rows get the toolbar buttons **Read**, **Unread**, **Star**, **Move** and **Delete**, and in Trash **Delete for good**. The reader has no Delete, Move or Archive button.

### How it works

- Delete is a move to Trash in both modes; on a Sync account that is the server's Trash. If the server marks none, UniHub takes a folder with a usual name, such as "Papierkorb" or "INBOX.Trash". Where there is none, the first delete creates it (not on Gmail).
- If UniHub has shown that folder as an ordinary one before, it stays one. Deleted mail then goes there, not to **Trash**, and messages in it cannot be deleted again.
- A message moved into a folder moves on the server for a Sync account, if the folder exists there. For a Download account, a local copy and Legacy mail the move stays in UniHub.
- A move changes the list at once; UniHub's acceptance and the server's confirmation come afterwards. Moves need native IMAP MOVE; there is no copy-and-delete fallback.
- **Undo** is offered for 8 s and moves each message back to where it was. A message moved out of Trash has no Undo.
- Trash of a Download account: kept until **Delete for good**. Nothing empties it automatically.
- Trash of a Sync account: messages in the server's Trash and Spam whose receive date is older than **Trash & spam: keep the last** (default 1 month) leave UniHub and stay on the server. Emptying the server's Trash is the provider's business; UniHub cannot delete a Sync message for good.
- **Delete for good** shows only when every ticked message belongs to a Download account and the rule allows it. It deletes UniHub's copy; the copy on the mail server is not changed.
- Mail never goes to Settings › Bin.
- One action takes 1 to 500 messages.

### What you can set

Admin › Policies › Bin and data › **Users may empty the bin or delete for good**. While it is **Not allowed**, people cannot delete from the Trash of a Download account. The server enforces it.

### When it fails

- "Could not move" or "Could not move to Trash", with the reason. "No answer from UniHub yet": the answer was lost.
- "The mail server of … has no folder "Trash". Create it there, sync the account and try again.": the server refused to create it, or it is a Gmail account that hides its Trash from IMAP.
- "Could not delete for good" with "Some selected emails are unavailable", "Only messages in Trash of a Download account can be deleted for good." or "UniHub is still downloading this folder from the server. Delete the message for good in a few minutes."
- A move that a Sync account's server did not confirm is listed in the sync panel. See [Changes waiting for the mail server](help:mail-pending-changes).
