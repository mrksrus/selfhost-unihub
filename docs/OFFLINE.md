# Offline reading and appearance

## Save this device for offline use

Open **Settings → Offline reading → Enable offline reading** while signed in and connected. Wait for the saved timestamp and counts before relying on the snapshot. This stores the latest **100 non-draft emails across all accounts**, including full text/HTML bodies, plus **all contacts and calendar entries** (including to-dos, attendees and subtasks, and each task's place in your order).

Company and the shared address books you see are saved too, each with its contacts, within the same budget; a book no longer shared with you leaves at the next refresh. A device that never connects again keeps its last copy.

Contacts are saved with every email, number, address and other value, so offline search finds a contact by any of them (numbers also by their digits). Contact photos are not saved: offline, contacts show their initials. Photos stay outside the 32 MiB budget on purpose, so a large address book with photos still fits.

Attachments, raw email files, remote images, recordings and backup archives are not downloaded. Attachment metadata remains visible, but the files require a connection. Search and folder counts offline describe the saved messages, so an older message outside the latest 100 is unavailable. Snoozed messages are hidden from the offline lists or kept there as the account's **Snoozed messages** setting was when the snapshot was saved. Saving all contacts and events is deliberate; a snapshot that cannot fit the 32 MiB budget fails with an explanation instead of silently omitting records.

The snapshot refreshes while an authenticated UniHub window is open, visible and connected, once the open page has shown: it is checked every minute and on focus/reconnect, and asked for once it is five minutes old. The page sends the hash of the copy it holds (`If-None-Match`); when nothing changed the server answers 304 without the copy, nothing is downloaded or stored, and the saved time shows when the server last confirmed the copy. **Refresh offline data** requests a fresh snapshot immediately. Replacement is atomic: a failed download, quota error or oversized response retains the previous complete snapshot and its timestamp. Successful refreshes reflect additions, changes and deletions.

## Use it offline

After one completed save and application-shell installation, launch the installed PWA without connectivity. UniHub can reopen the last signed-in account's local snapshot and shows an offline banner with the saved time; it says that some changes are sent when the connection returns, because a few task changes (such as Mark done) wait and are sent then. Viewing a message does not mark it read. Editing, sending, deleting, importing, uploading and other server mutations require a connection and authenticated server session.

The cached profile is only a local viewing identity. A network failure can open saved data; a confirmed 401/403 invalid session removes it. Reconnect revalidates the session before enabling writes.

A request that fails in the network while the app is open also switches it to offline, read-only mode when the snapshot can answer it. The next answer from the API (any status except a proxy's 502–504) ends it: a request that failed before that answer does not switch offline mode on again; with a live session the app continues directly, a saved identity from a cold start runs the full session check (at most every 30 seconds). A write refused in offline mode checks the connection once through a public route without side effects, so retrying shortly after works. **Retry connection** in the banner still checks immediately. A server 500 error during startup does not masquerade as authenticated offline access.

With the [app lock](APP_LOCK.md) on, an offline start asks for the unlock before any saved view shows; the lock's settings and the UniHub PIN are kept in this browser, so this works without a connection. While the administrator requires a lock this device does not have, the server refuses the snapshot refresh with 403 `APP_LOCK_REQUIRED`: that is an answer from the API, not a network failure, so it neither opens offline mode nor replaces the saved copy, and the page asks to set up the lock.

**Clear device data**, explicit logout and switching accounts invalidate offline access, including other open tabs. Late downloads cannot restore a cleared snapshot or publish the previous account's data. Browser storage limits, manual site-data removal and browser eviction can remove the snapshot; it is a convenience copy, not a backup.

Recordings that are not uploaded yet are kept apart from the snapshot, for their own account only, and are not removed by logout or **Clear device data**, because they may be the only copy. Discard them under **Recordings → On this device**. See [Recordings on the device](RECORDINGS.md#recordings-on-the-device).

## The last view on the device

Separate from offline reading, every signed-in browser and app keeps the lists its last start showed, so the next start shows them at once and refreshes them behind (`src/lib/kept-view.ts`). Nothing is to turn on. Clearing the offline copy (offline reading's **Clear**, or the `offline.copies` rule deleting a copy) clears it too, and the next start keeps it again.

- **What is kept.** The first-screen lists only: Mail's accounts, folders, unread counts and the first page of a message or conversation list without a search or the unread filter; Calendar's and ToDo's accounts, calendars and events; the contacts and the address book list. No message bodies, searches, attachments, recordings, bins, administration pages or Chat (Chat's own store keeps its chat list). Each list at most 2 MB (a larger one loads as before), together at most 60 lists and 12 MB, the least recently updated dropped first, each for at most 7 days. While the session lasts the same lists also stay in memory, so going back to a section shows them at once.
- **Sealed.** Each list is its own AES-GCM record in the offline database, under the current offline epoch; a record's name shows only its module, the rest of it is named with the key below, so no account, folder or calendar can be read from it. Its key is the `view_key` of `GET /api/start`: the server derives it from `ENCRYPTION_KEY` for this person and this device, stores it nowhere and hands it only to a live session of that person on that device; the page holds it in memory only. So the kept lists cannot be read offline, after sign-out, after the device was signed out from elsewhere or by another person. Over plain HTTP (no WebCrypto) nothing is kept.
- **When it opens.** Only after this start's answer is for the signed-in person, the record is that person's and of the current epoch, and the [app lock](APP_LOCK.md) is open; the record is not decrypted before. A module that is off, taken away by a rule or behind a closed module lock is left out. The open page's lists are opened first, the rest once the start is over. Opened lists are stale, so each one refreshes at once; a list that already answered is not replaced.
- **From the second start.** The device must hold its device key before anything is kept. A sign-in gives it at once, so the first start after a sign-in writes the lists and the second shows them; a session from before the device key (0.29) needs one start more.
- **Written** list by list after a kept list changed, at most every 10 seconds in an idle moment and at once when the page is hidden, and only while the session and the epoch are still the ones it was opened for.
- **Cleared** with the offline data: sign-out, a confirmed invalid session, another person signing in, a module switched off on this browser, offline reading's **Clear**, an offline copy deleted by the rule and **Forgot PIN? Sign out** remove it, and a late writer can only reach an epoch nothing reads. A record that does not open (a changed `ENCRYPTION_KEY`, damage) is dropped and replaced.
- **What it can show.** Only what this person already saw on this device, and only until the refresh answers. After a share is revoked, that book's contacts or that calendar's events can show from the kept view at the next start until the refresh answers.
- **Also where offline copies are forbidden.** The `offline.copies` rule keeps readable copies of the data off devices. The kept view is not one: it cannot be read offline or after sign-out, only by a live session of the same person on the same device, which would load the same lists from the server a moment later. What lies on the device is ciphertext of the last lists.

## Black, white and blue

New installations default to **Dark**: black page backgrounds, white text and blue accents. **Settings → Appearance** also provides Light and System, saved on this browser. Each theme has alternative **looks** (OLED black, Dim, High contrast, Colour-safe, Neon; Paper, High contrast, Colour-safe for light), also saved on this browser (`unihub:theme:dark` / `unihub:theme:light`); the accent colour is an account preference and applies on top of any look. Existing calendar colors remain user data; newly created calendar defaults use blue. Success/warning/destructive colors remain meaningful.

Dark mode displays HTML mail in a readable text view by default. **Original email appearance** opens the existing sandboxed HTML view for messages whose formatting matters. Remote-content permission is scoped to that message. HTML email artwork may have its own white backgrounds in the original view.

## Email privacy

Remote images load through UniHub: the reader's browser never contacts the sender's or image host's servers. UniHub's server fetches each image when the message is shown in **Original email appearance** and hands it to the page, so the sender does not see the reader's IP address, device or cookies. The sender can still tell that the message was opened, and when, from UniHub's server. Nothing is fetched when mail arrives, and nothing is kept on disk.

**Settings › Mail › Reading › Remote images** decides how a message opens: **Load, except trackers** (the default) loads the images except suspected trackers, **Load all** loads every image, and **Block** loads none until **Load remote images** is pressed. The choice is saved with the account. In a message, **Load remote images** and **Block remote images again** change it for this visit to this message.

**Block suspected tracking images** starts on with Block and Load, except trackers, and off with Load all. It uses tiny dimensions, hidden elements and tracking URL patterns to skip images before anything is fetched. These heuristics can miss trackers and block useful images. You can turn the filter off for the current message. Once fetched, an image of 2 by 2 pixels or smaller is a tracking pixel and is never shown, whatever the choice. **Block remote images again** prevents further image loading but cannot undo earlier requests. Navigation away, revisiting a message and reloading the app reset the choices made in a message.

The server's fetch has limits: http and https addresses only, never a private, loopback, link-local or other non-public network address (also after a redirect, at most three), 10 seconds and 5 MB per image, PNG, JPEG, GIF, WebP, AVIF and BMP only (never SVG), checked by the image's own bytes, and four images at a time per person. It sends no cookies, no Referer and a generic browser name. Each image address carries a 30-minute ticket for the person's session and message (`GET /api/mail/emails/:id/remote-images`, then `GET /api/mail/remote-image`), so UniHub fetches only addresses that are images of that person's message, and only while the session, Mail and any required app lock allow it. A decrypted message without a signature inside gets no ticket ([S/MIME](SMIME.md)). The message frame's own content security policy allows images only from UniHub itself.

The HTML display keeps basic formatting, safe inline styles, embedded raster images and UniHub's inline attachment image routes. Inline attachments still require their saved files and a connection. Stylesheets, CSS image/background URLs, alternate image sources such as `srcset`, SVG, embedded documents and media are removed from this display, even with image permission. Some messages therefore look different from the sender's layout. Script blocking, the iframe sandbox, a restrictive content security policy and no-referrer links remain in place. Clicking a link is separate from image permission and may disclose information through the destination URL.

Filtering only changes the displayed copy. Saved HTML, raw email and attachment files remain unchanged, as do Download/Sync behavior and offline snapshot contents.

## Updates

A new application version displays **UniHub update ready**. Save drafts and calendar edits and finish uploads before choosing **Saved — refresh now**. The update notice does not itself reload an active editor. Refresh consent applies to this tab; other open tabs keep their current input and can refresh later. A failed update keeps the notice available for retry.

## Implementation and tests

The API snapshot uses a single repeatable-read transaction, explicit safe field projections, size preflights and an exact serialized-size check. The browser uses a versioned IndexedDB snapshot and cross-tab epoch tokens; only a complete snapshot with the current account and epoch becomes reachable.

Run the frontend test suite with npm test and the API tests with npm --prefix api test. Optional MariaDB tests use MYSQL_TEST_* configuration. Validate cold launch, minimized/closed/locked-screen notifications and update prompts on the actual target device; unit and CI tests cannot reproduce every browser/OS policy.

Email privacy checks are in `src/test/email-privacy.test.ts`, `src/test/safe-email-content.test.tsx` and `src/test/dark-email-content.test.tsx`. Run `node scripts/email-privacy-browser-check.mts` with Chromium installed for a synthetic network check. It uses a disposable profile and intercepted fixture responses, without a server or live account. It verifies default blocking, permitted images with tracker filtering, the explicit filter override, re-blocking, inline attachments and absent referrers. This fixture check does not prove that heuristics identify every tracker in real mail.
