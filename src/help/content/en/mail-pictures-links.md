---
id: mail-pictures-links
section: mail
title-user: Show the pictures in an email
title-admin: Remote images, links and what UniHub removes from mail
search: photos not showing, display, external content, tracking pixel, spy pixel, read receipt, privacy, phishing, suspicious, always show, trusted sender, whitelist, dark mode, plain view, logo, layout broken, looks wrong, newsletter, proxy, invisible
---

## user

When UniHub loads pictures from outside the email, the sender can tell that you opened it. They cannot see your internet address or your device.

1. Open the email.
2. If it shows only text under **Reading view** or **Dark reading view**, press **Original email appearance**.
3. If the box says **Remote images are blocked for this email.**, press **Load remote images**.

![The box that says remote images are blocked for this email, with Block suspected tracking images ticked and Load remote images.](img:mail-pictures-links-blocked)

The pictures appear. **Block suspected tracking images** keeps pictures blocked if their only purpose seems to be to report that you opened the email. Untick it if a picture you need is missing.

What you press in an email lasts until you leave it.

**Set it for every email**

Open **Settings** › **Mail and rules** and look under **Reading**.

- **Remote images**: UniHub starts with **Load, except trackers**. **Load all** also loads suspected tracking pictures. **Block** loads no remote pictures. You cannot choose for one sender.
- **Message appearance**: **Simplified** always opens the reading view with text only. **Original appearance** always opens the email as its sender designed it.

**Links**

A web link opens in a new tab. UniHub does not warn you when it leads somewhere other than its text says. In the reading view, the address of a link follows its text, so you see where it leads before you press it.

### If it does not work

- **Remote images stay blocked** and no button shows: the pictures of this email cannot be loaded.
- **(No text content. Open the original email to view it.)**: press **Original email appearance**.

Related: [Send and open attachments](help:mail-attachments) · [Check whether an email is signed](help:mail-smime-received) · [Choose what opens when you press an email address](help:mail-email-links)

## admin

There is no server setting and no rule for any of this. Each person chooses under Settings › Mail and rules › Reading: **Remote images** and **Message appearance**. The same rules apply in Download and Sync mode.

### How it works

- Removed from every message: scripts, styles, frames, objects, embeds, SVG, forms and form fields, `<link>`, `<meta>`, `<base>`, audio and video. Only formatting attributes and formatting CSS stay, and no CSS that loads anything.
- The reading view shows text only, with its web, email and phone links working and each link's address written after its text and a bar between the cells of a table. It leaves out the page title and text the sender hid in the element itself, as the original appearance does, unless the message holds nothing else. The original appearance shows the HTML in a sealed frame.
- **Remote images**: **Load, except trackers** (default), **Load all** or **Block**. The setting is the person's own, not per mail account.
- Remote images show only in the original appearance. UniHub's server fetches each one when the message is shown; nothing is fetched when mail arrives, and nothing is kept. The sender's server never sees the reader's address, device or cookies, but can tell that the message was opened, and when.
- The fetch: http and https only, on ports 80 and 443; never a private address, also after a redirect, at most 3 redirects; 10 s and 5 MB per image; PNG, JPEG, GIF, WebP, AVIF and BMP only; 4 at a time per person; no cookies, no Referer. Each image needs a 30-minute ticket for the session and message. The frame's Content-Security-Policy allows images only from UniHub's attachment and remote-image addresses, and inline `data:` images.
- The box in a message says "Remote images are loaded through UniHub for this email.", "Remote images are blocked for this email." or "Remote images could not be loaded right now.", with **Block remote images again** or **Load remote images**. "These choices reset when you leave this message."
- A picture attached to the message (Content-ID) shows while remote images are blocked.
- Suspected trackers are tiny or hidden images, and addresses with words such as track, pixel, beacon or open. The tick **Block suspected tracking images** starts on with **Block** and **Load, except trackers**, and off with **Load all**. An image of 2 by 2 pixels or less is never shown: the server answers its request with 422 `REMOTE_IMAGE_TRACKER`.
- Links: only `http(s):`, `mailto:` and `tel:` stay. Web links open in a new tab without a referrer. `mailto:` links: [Email links (mailto)](help:mail-email-links).
- **Message appearance**: **Match the app’s theme** (default), **Simplified**, **Original appearance**, **Decide per message**. The last opens designed mail (layout tables, backgrounds, more than 2 images) in its original appearance. A switch while reading stays for that message.
- An HTML attachment is shown without remote images and without working links. An SVG is only drawn as a picture.

### Limits

- No choice per sender.
- "Blocking them again cannot undo a request already made."
- Offline, remote images are not available.
- No warning when a link's text differs from its address.
- Encrypted mail without a confirmed signature has no **Load remote images**: "Remote images stay blocked: this message was encrypted but not signed, so its content could have been changed on the way."
