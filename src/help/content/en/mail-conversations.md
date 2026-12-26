---
id: mail-conversations
section: mail
title-user: See an email and its replies together
title-admin: Conversations in Mail
search: thread, threads, threading, threaded view, conversation view, group replies, ungroup, email chain, reply chain, like Gmail, stacked, bundle, group by subject, collapsed, number on the row, grouped emails
---

## user

1. Open **Settings** and choose **Mail and rules**.
2. Under **Reading**, turn on **Conversations**.

A number on a row shows how many emails belong together. Open the row to read the newest one. Press a folded line to read that email.

![Two earlier emails are folded above the sender's name in the open email.](img:mail-conversations-open)

- Tick a row in the list to use **Delete**, **Move**, **Read** or **Unread** on it. They change the conversation's emails in the current folder and account only. Deleting a row in **Inbox** leaves your replies in **Sent** alone. On a phone, the buttons show only icons.

![On a phone, with one row ticked, the bar above the list shows the icons Read, Unread, Star, Move and Delete.](img:mail-conversations-phone)

- The row's star changes only the newest email. In an open conversation, the buttons at the top act only on the email you opened.

To see every email on its own row again, turn **Conversations** off. The setting applies on all your devices.

## admin

Settings › Mail and rules › Reading › **Conversations**. Off by default, stored with the account, lockable by an administrator.

### How it works

- UniHub groups mail per person by a hash of the root Message-ID, taken from the References or In-Reply-To header.
- Without those headers, only a subject starting with "Re:", "AW:" or "Fwd:" can match: it joins an earlier message with the same subject and a shared correspondent from the last 60 days.
- A list row covers the messages of one folder and account. The open conversation shows messages from every folder and account, Sent included, at most the newest 200.
- Delete, Move, Read and Unread on a row affect its messages in the current view. The row's star is filled when any of them is starred; pressing it changes only the newest one.
- With Conversations on, **Previous** and **Next** replace the page numbers.

### Limits

- Offline, a conversation shows only the messages saved on the device; the offline copy holds the latest 100 emails.
- The subject match can group unrelated mail. Turning **Conversations** off shows the messages apart.
