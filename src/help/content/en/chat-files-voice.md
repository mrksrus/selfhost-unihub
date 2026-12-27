---
id: chat-files-voice
section: chat
title-user: Send files, pictures and voice messages in Chat
title-admin: Chat files: limits and how long they are kept
search: attachment, photo, image, screenshot, document, audio message, voice note, voice memo, file too large, size limit, save file, drag and drop, camera, share a file
---

## user

**A file or picture**

1. In the chat, press the paper clip beside the field and choose the files. Or drag them onto the chat, or paste a picture into the field.
2. Check them above the field. The X beside a file takes it out.

![Two attachments appear above the message field, each with an X on the right to remove it.](img:chat-files-voice-clip)

3. Press the arrow to send.

A message takes up to 10 files.

**A voice message**

1. Press the microphone beside the field and speak.
2. Press the arrow to send it at once, or the bin to discard it.

![The recording bar shows the bin on the left, the elapsed time and ten-minute limit, and the send arrow on the right.](img:chat-files-voice-recorder)

A voice message can be 10 minutes long. At 10 minutes the recording stops and waits above the field until you send it.

**What you receive**

Tap a picture or a PDF to open it. Other files have a download arrow beside their name.

UniHub fetches a file again each time you open it, so you need a connection. A file stays as long as its message. Someone added to a group chat later cannot open older files.

### If it does not work

- **Files in a chat can be at most 50 MB.**: your administrator sets the number. Your limit is under **Settings** › **Chat** › **Messages and files**.
- **Voice messages cannot be recorded in this browser**: use another browser.
- A large file fails although it is under the limit: tell your administrator.

Related: [Write to someone in Chat](help:chat-start) · [Start a group chat](help:chat-group) · [Record audio or import an audio file](help:media-recordings)

## admin

Admin › Policies: **Largest file in a chat** (10, 25, 50 or 100 MB; default 50) and **Delete chat messages after** (Never by default; 30, 90, 180 or 365 days).

### How it works

- Files are encrypted on the device; the server cannot open them. A device keeps only picture previews and fetches a file again at every opening.
- A file lives as long as its message. It goes when the sender deletes the message or when **Delete chat messages after** removes it. That time counts from sending; after a change to a shorter time, deleting starts 24 hours later.
- An upload that is never sent is deleted after a day. A file stays when its uploader's account is deleted.
- Someone added to a chat later cannot open older files.
- Admin › Server settings › Storage counts them under "Chat files". There is no quota.
- Android app: **Save** puts the file in Downloads. **Open with…** and **Share** hand over a copy that is deleted after six hours and at sign-out.

### Limits

- At most 10 files per message; voice messages at most 10 minutes.
- Before uploading, UniHub checks the file's own size; the server checks the encrypted file, which is a little larger. An upload is at most 101 MiB.
- A person reads their limit under Settings › Chat › Messages and files: "Files up to <n> MB".

### The reverse proxy

It must accept request bodies of at least 101 MB on `/api/chat/conversations/<id>/attachments`. Nginx Proxy Manager, Advanced tab:

- `client_max_body_size 110m;`
- `proxy_request_buffering off;`

### When it fails

- "Files in a chat can be at most 50 MB." (the policy's number): UniHub does not attach the file, and the server refuses a file that is too large with the same sentence.
- Large files fail below the limit: the reverse proxy refuses the body.
- "Could not start recording" with "UniHub may not use the microphone. …" or "No microphone was found on this device."
- "Voice messages cannot be recorded in this browser".
- "Could not open this file" with the reason and **Try again**.
