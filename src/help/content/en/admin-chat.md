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
2. Press **Save changes…**.
3. In the window, read the count of messages and files older than that.
4. Type DELETE into the field **Type DELETE to confirm** and confirm with your password.

![Below the deletion warning, the confirmation field contains DELETE and the password field is empty.](img:admin-chat-retention)

Deleting starts 24 hours after the save. While you are still on the page, **Undo** there stops it. Later, set a longer time or **Never** before the 24 hours are up: a longer time keeps what is younger than it, **Never** keeps everything. Only the owner can skip the wait with **Apply now…**; old messages are then deleted within the hour.

### How it works

- A chat follows the shortest time among its active members. The deletion runs hourly. A device that is switched off deletes its copies when it is next opened.
- No role, policy, backup or restore gives an administrator access to message text, quotes, file names, types or contents, previews, voice messages, chat history or call audio.
- One path remains: an administrator who sets a person's password (and resets their 2FA) can sign in as them and choose **Start a new key**. From then on the administrator reads what is sent, never earlier messages.
- The person is signed out everywhere and loses the earlier messages. **Start a new key** deletes their copies of the chat history, and each device deletes its chat store once its session has ended. The server refuses a new key while another chat device of the person is signed in.
- The security log has `admin.password_reset` and `chat.new_key`.
- The server sees who is in which chat, a group chat's name, when and by whom each message was sent and its size, file sizes, mentions, presence, and who called whom, when and how long.
- Chats are in no export.

### When it fails

- "Could not count what this deletes.": press **Count again**.
- A large chat file fails to upload: the reverse proxy limits request bodies below 101 MB. See [Troubleshooting: the reverse proxy and the server's start](help:admin-troubleshooting-proxy).
