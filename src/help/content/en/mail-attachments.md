---
id: mail-attachments
section: mail
title-user: Send and open attachments
title-admin: Attachments: limits and the viewer
search: enclosure, add document, send photo, send PDF, paper clip, drag and drop, too big, size limit, maximum size, how many files, preview, save file, share file, zoom, cannot open, blocked file type
---

## user

**Add a file to an email**

1. Write your email.
2. Press **Add attachments** under the message, or drag files onto the box. On a phone, tap the paperclip.
3. Choose one or more files.

Each file then shows under the message, on a phone as a small square with its file type. To take one out, press the **X** beside it. On a phone, tap the square and choose **Remove attachment**.

An email takes up to 20 files, each up to 15 MB and all together up to 25 MB. A file that does not fit is left out and named; the others are attached.

**Open a file you received**

1. Open the email and find **Attachments**.
2. Press a file to look at it.
3. Press **Download** to keep it. In the Android app, press **Save**, or **Open with…** to use another app.

On a phone these buttons show only icons. A file UniHub cannot show is downloaded when you press it. In the list, a paperclip marks an email with files. Pictures inside the text do not count. An older email that has only such pictures loses its paperclip when you open it.

### If it does not work

- **Could not be saved with the draft**: tap the file and press **Try again**.
- **Could not show this image**: press **Download** and open the file in another app.

Related: [Write and send an email](help:mail-write) · [Show the pictures in an email](help:mail-pictures-links)

## admin

The app and the server check the same limits.

### How it works

- Per message: at most 20 files, 15 MB per file, 25 MB together.
- No file type is blocked, for sending or receiving.
- A file is stored with the draft on the server when the draft is saved. One that failed can be tried again from its chip.
- Choosing the same file twice (same name, size and date) adds it once, without a message.
- Received attachments are stored at import. Pictures the message shows in its text and `smime.p7s` are not listed. Every other file is, also an SVG picture that the text leaves out.
- The viewer shows images, PDF (its own viewer, 50 % to 300 %), audio and video (the browser's player), and text, CSV, JSON, XML, ICS, VCF and Markdown as plain text. HTML is shown inert: "Shown without scripts, remote images or working links."
- **Open in new tab** is offered only for PDF, text and PNG, JPEG, GIF, WebP, AVIF and BMP images.
- The Android app has **Open with…**, **Save** (to Downloads) and **Share** instead.

### Limits

- TIFF and HEIC images are not shown: "Could not show this image".
- Text or HTML over 2 MB is not shown: "This file is too large to show here".
- **Forward** attaches the original's files. The server copies them; they do not pass through the browser. The pictures in the text count towards the 25 MB.
- A draft holds about 12 MB of pictures in its text: "The text with its pictures is too large for a draft. Take some pictures out."
- Encrypting makes a message larger: 25 MB of attachments become about 47 MB.
- An encrypted message that could not be opened offers no attachments.

### When it fails

- "Attachment not added" with the file's name and "You can attach at most 20 files.", "Larger than the 15 MB attachment limit.", "Attachments exceed the 25 MB total limit." or "The file is empty.". The server's own wording for the limits: "Too many attachments (max 20)", "Attachment “<name>” exceeds 15MB limit", "Total attachment size exceeds 25MB limit".
- "The file “<name>” is no longer in UniHub. Remove it from the message to go on.": the email being forwarded was deleted for good meanwhile.
- "Attachment error" / "Failed to prepare attachments": a file could not be read.
- "Could not load this attachment" with the cause: "Session expired. Please sign in again and retry.", "Attachment not found (it may not be available on disk).", "Server error while loading the attachment." or "Check your connection and try again."
- "Could not show this PDF": damaged, or it uses features the viewer does not support.
- Android app: "Could not save the file", "Could not hand over the file".
