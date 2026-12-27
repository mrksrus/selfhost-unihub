---
id: mail-read-star-swipe
section: mail
title-user: Mark emails as read, unread or starred
title-admin: Read marks and "Mark messages as read"
search: mark all as read, mark all read, stays unread, read automatically, flag, flagged, favourite, important, filter, show new, bookmark, highlight, keep as new
---

## user

Opening an email marks it as read, unless you chose otherwise under **Mark messages as read**. An unread email has a dot and a bold sender in the list.

- In an open email, use the two icons right of the clock at the top. One changes read and unread, the other is the star.

![At the top right of the email, the envelope for read or unread sits between the clock and the star.](img:mail-read-star-swipe-icons)

- In the list, press the star beside an email. For several emails, tick them and press **Read**, **Unread** or **Star**.

**Starred** in the folder list shows every starred email. **Unread only**, beside **Search mail**, hides the emails you have read. It is off again the next time you open Mail.

On a phone you can also swipe an email: see [Swipe emails on a phone](help:mail-swipe).

**Choose when an email counts as read**

Open **Settings** › **Mail and rules**. Under **Reading**, set **Mark messages as read** to **On reply** or **Manual only**. With **On reply**, an email counts as read once your reply has gone out; forwarding does not count.

### If it does not work

- A small hollow dot on the email: your email service has not confirmed the change yet.
- Your other mail apps do not show the change: the account is on **Download**. See [Choose Download or Sync](help:mail-download-or-sync).

Related: [Move, archive or delete an email](help:mail-move-delete) · [Clear a change that waits for your email service](help:mail-pending-changes)

## admin

When a message counts as read is each person's choice: Settings › Mail and rules › Reading › **Mark messages as read**. It applies to all their mail accounts and devices. There is no rule for it.

### How it works

- **On open** (default): opening a message marks it read, also from a notification or unfolded in a conversation.
- **On reply**: opening marks nothing. Once a reply or reply-to-all has been sent, the server marks the answered message read, not its copies in other accounts, through the same writeback as **Read**. This holds for immediate, delayed and scheduled sends. A forward does not count. If the marking fails, the message stays unread.
- **Manual only**: nothing is marked by itself. The person uses **Read**, the icon in an open email or the read swipe.
- In Sync mode a mark is written to the provider; in Download mode it stays in UniHub. A small hollow dot means the provider has not confirmed a change yet.

### What people ask

- "An email stays unread after I opened it." The person's **Mark messages as read** is **On reply** or **Manual only**.
