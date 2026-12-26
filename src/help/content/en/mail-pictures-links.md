---
id: mail-pictures-links
section: mail
title-user: Show the pictures in an email
title-admin: Remote images, links and what UniHub removes from mail
search: photos not showing, display, external content, tracking pixel, spy pixel, read receipt, privacy, phishing, suspicious, always show, trusted sender, whitelist, dark mode, plain view, logo, layout broken, looks wrong, newsletter
---

## user

UniHub blocks pictures that an email fetches from the internet. Loading them can tell their sender when you opened the email, and your internet address.

1. Open the email.
2. If it shows only text under **Reading view** or **Dark reading view**, press **Original email appearance**.
3. In the box **Remote images are blocked for this email.**, press **Load remote images**.

The pictures appear. **Block suspected tracking images** stays ticked, so pictures that seem to be there only to watch you stay blocked. Take the tick away if a picture you need is missing.

UniHub blocks the pictures again when you leave the email. You cannot allow them for good, not for one sender either.

**Choose how emails open**

Open **Settings** › **Mail and rules**. Under **Reading**, find **Message appearance**. **Simplified** always opens the reading view with text only. **Original appearance** always opens the email as its sender designed it.

**Links**

In the original appearance, a link opens in a new tab. UniHub does not warn you when it leads somewhere other than its text says. In the reading view, a link cannot be pressed; its address follows its text.

### If it does not work

- **Remote images stay blocked** and no button shows: the pictures of this email cannot be loaded.
- **(No text content. Open the original email to view it.)**: press **Original email appearance**.

Related: [Send and open attachments](help:mail-attachments) · [Check whether an email is signed](help:mail-smime-received)

## admin

There is no server setting for any of this. Each person chooses under Settings › Mail and rules › Reading › **Message appearance**. The same rules apply in Download and Sync mode.

### How it works

- Removed from every message: scripts, styles, frames, objects, embeds, SVG, forms and form fields, `<link>`, `<meta>`, `<base>`, audio and video. Only formatting attributes and formatting CSS stay, and no CSS that loads anything.
- The reading view shows text only, with a link's address written after its text. The original appearance shows the HTML in a sealed frame.
- The frame's Content-Security-Policy blocks every request except UniHub's own attachment address. Remote images are allowed only after **Load remote images**, for that visit to that message.
- A picture attached to the message (Content-ID) shows while remote images are blocked.
- Suspected trackers are tiny or hidden images, and addresses with words such as track, pixel, beacon or open. The tick **Block suspected tracking images** is on by default. The box says: "Detection can miss trackers or block useful images. Clicked links may still track you."
- Links: only `http(s):`, `mailto:` and `tel:` stay. They open in a new tab without a referrer.
- **Message appearance**: **Match the app’s theme** (default), **Simplified**, **Original appearance**, **Decide per message**. The last opens designed mail (layout tables, backgrounds, more than 2 images) in its original appearance. A switch while reading stays for that message.
- An HTML attachment is shown without remote images and without working links. An SVG is only drawn as a picture.

### Limits

- No "always load images", neither per sender nor for everyone. The choice ends when the message is left.
- "Re-blocking cannot undo requests already sent."
- No warning when a link's text differs from its address.
- Encrypted mail without a confirmed signature has no **Load remote images**: "Remote images stay blocked: this message was encrypted but not signed, so its content could have been changed on the way."
