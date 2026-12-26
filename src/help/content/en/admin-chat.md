---
id: admin-chat
section: admin
title-admin: Chat: retention and what an administrator cannot read
search: delete old messages, auto-delete, disappearing messages, message history, chat archive, compliance, e-discovery, legal hold, read employees' chats, monitor chat, moderation, privacy, E2EE, end-to-end, upload limit
---

## user

Your administrator cannot read your chats on their pages or in a backup. An administrator decides how long chat messages are kept. What else they can do: [Find out what your administrator can see and do](help:account-what-admin-sees).

## admin

Admin › Policies › **Chat**. Beside retention, the area holds **Presence**, **Read receipts**, **Largest file in a chat** (10, 25, 50 or 100 MB), **Who members may add to a group chat** and **Calls** ([Calls: what the server and the reverse proxy need](help:admin-calls)). How values resolve: [Rules for everyone and for groups](help:admin-rules).

**Shorten how long messages are kept**

A shorter time deletes older messages and their files for everyone in the chat, also where people may not delete for good. Only a server backup made before still holds them, encrypted, for as long as it is kept.

1. Under **Delete chat messages after**, choose 365, 180, 90 or 30 days in place of **Never** (default).
2. Read the count of messages and files older than that.
3. Type DELETE into the field **Type DELETE to confirm**.
4. Press **Save changes…** and confirm with your password.

Deleting starts 24 hours after the save. Until then **Undo** on this page stops it. Only the owner can skip the wait with **Apply now…**; old messages are then deleted within the hour.

### How it works

- A chat follows the shortest time among its active members. The deletion runs hourly. A device that is switched off deletes its copies when it is next opened.
- An administrator cannot read message text, quotes, file names, types and contents, previews, voice messages, chat history or call sound; no role, policy, backup or restore changes that. One path remains: an administrator who sets a person's password (and resets their 2FA) can sign in as them and choose **Start a new key**. That deletes the person's chat history copies; the administrator reads what is sent from then on. Earlier messages stay unreadable to the administrator and are lost to the person: the server refuses a new key while another chat device of the person is signed in, and every device deletes its chat store once its session has ended. The person is signed out everywhere; the security log has `admin.password_reset` and `chat.new_key`.
- The server sees who is in which chat, a group chat's name, when and by whom each message was sent and its size, file sizes, mentions, presence, and who called whom, when and how long.
- Chats are in no export.

### When it fails

- "Could not count what this deletes.": press **Count again**.
- A large chat file fails: the reverse proxy limits request bodies below 101 MB. See [Troubleshooting: the reverse proxy and the server's start](help:admin-troubleshooting-proxy).
