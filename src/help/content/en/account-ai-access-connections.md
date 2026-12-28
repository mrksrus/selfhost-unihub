---
id: account-ai-access-connections
section: account
title-user: Change what an AI app may do, or end its connection
title-admin: AI access: the administration connection, prompt injection and the logs
search: disconnect, remove access, unlink, cut off, permissions, scopes, read-only, MCP, connector, Claude, ChatGPT, Copilot, agent, chatbot, artificial intelligence, what can AI see, AI sent an email, audit, jailbreak, data leak, exfiltration
---

## user

Open **Settings** and choose **AI access**. Under **Connections**, each app shows what it may do, when it was last used and the day its connection ends. If a rule of your administrator stops it at the moment, "Blocked now" stands there too.

**"An AI app was connected to your account"**

Your other devices show this notification after each new connection. If it was not you, tap it, press **Revoke** beside the app and change your password.

**Change what it may do**

1. Press **Change** beside the app.
2. Choose **Off**, **Read** or **Read and write** for each kind of data.

Less access is saved at once. For more access, enter your **Password** and an **Authentication code** and press **Save**.

**End the connection**

Press **Revoke** beside the app, then **Revoke** again. The app is shut out at once. Nothing in UniHub is deleted, and what the app changed stays.

A connection also ends on its date, and when you change your password or sign out all devices.

**What Read and write covers**

- Mail: write drafts, send, mark as read, star, move, and move to Trash.
- Contacts, Calendar and ToDo: add, change and move to the bin. Tick off tasks.
- Recordings: change details and move to the bin.

An email the app sends starts with "An AI assistant sent this message on behalf of …". Your administrator can change that. A draft that you open and send yourself has no such line.

**Which attachments it can read**

With **Read** for Mail, an app reads attached text files and PDFs and sees pictures (PNG, JPEG, GIF, WebP). It cannot open Word or Excel files, ZIP files, scanned PDFs or PDFs with a password.

With **Read** for Recordings, an app gets the sound of your recordings, a long one in parts of ten minutes. Not every AI app can listen to sound; UniHub makes no text from it.

No app can delete for good, empty the bin or change your password.

Related: [Connect an AI app to your UniHub](help:account-ai-access) · [Get back something you deleted](help:account-bin)

## admin

### Prompt injection

- What an AI app reads goes to its AI provider.
- Mail and its attachments, events, contacts and recordings hold text that other people wrote. Such text can carry instructions, and the app may follow them with the person's rights. UniHub cannot prevent that.
- In practice: an incoming email can get an app with Read and write to change or bin things in the person's name, and to send mail where sending is allowed.
- To limit it, set Read instead of Read and write, allow drafts only and choose a short **Longest connection**. Tell people to approve only a connection they started themselves, to allow the least and to revoke when done.
- The Policies page says it too: the organisation must check that its use of AI follows the AI Act, the GDPR and local rules. UniHub does not check that.

### The administration connection

Needs the rule **Administrator AI access**. An administrator then chooses **Administration** instead of **Your own data** on the Connect page.

- Reads: health, people and groups, devices, security events, the Activity log, the App log, findings and network labels.
- Can: activate or deactivate a person, sign out devices, add or remove group members, acknowledge findings and change network label ranges.
- Cannot: delete anything, change roles, backups or policies, reach chat or anyone's personal data, or change the account or groups of the administrator who connected it.
- Use it only while an administrator keeps an eye on it.

### What people are told

A new connection shows "An AI app was connected to your account" on the person's other devices that have notifications on, not on the one that approved it. No setting turns it off. Once the connection is over, a notification not yet delivered is dropped.

### Files

- An attachment reaches the app as text or as a scaled-down picture, never as a file or a link. Limits: 30 MiB, 500 PDF pages, 40 megapixels.
- A recording over 8 MiB comes in parts of ten minutes, each an MP3 in speech quality (32 kbit/s).
- A connection gets at most 120 files, pages of them, recordings or parts of them an hour. The app is then told how many minutes to wait.

### What is logged

- The Activity log records every change with the source "AI assistant". Reads are not noted.
- The security log records `ai.connection_made`, `ai.connection_changed`, `ai.connection_revoked` (with a reason) and `ai.connection_refused`.
- Admin › Security › Events filters by "AI assistant".

### What ends a connection

- Its date, or a revoke: by the person under Settings › AI access, or by an administrator under Admin › People › the person, with the administrator's password.
- The end of the person's sessions: a password change or reset, two-factor authentication turned off, deactivation, **Sign out all**.
- Fewer **Connections per person**, and an instance restore.
- Revoked and expired connections are deleted once 30 days have passed, at the next registration of an AI app.

The app lock does not apply to AI connections.

More: [AI access: rules, sign-in and the reverse proxy](help:account-ai-access)
