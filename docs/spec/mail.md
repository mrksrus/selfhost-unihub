# Mail

Covers the Mail page (accounts, list, reader, composer, sync panel), Settings › Mail and rules, and the mail parts of Admin › Policies and Admin › Server settings › Mail security.

## mail-add-account

**Mail accounts: adding, modes and sign-in**

- **Can do:** everyone adds their own mail accounts, by signing in at Google or Microsoft or with a password. An administrator can also add one for a person (Admin › People › the person › **Mail accounts**).
- **Where:** Mail › **+** beside **Accounts** (**Konten**), or **Add mail account**; on a phone first the name under the page title. Dialog **Add Mail Account** (**E-Mail-Konto hinzufügen**) › **Email Provider** (**E-Mail-Anbieter**): **Gmail (sign in with Google)** (**Gmail (mit Google anmelden)**), **Microsoft 365 (sign in with Microsoft)** (**Microsoft 365 (mit Microsoft anmelden)**), **Gmail (app password)** (**Gmail (App-Passwort)**), **Exchange (on-premises)** (**Exchange (lokal betrieben)**), **Other (Custom IMAP/SMTP)** (**Andere (eigenes IMAP/SMTP)**) and others; fields **Email Address**, **Username**, **Password**, **IMAP Server**, **SMTP Server**; mode **Sync** (**Abgleich**) or **Download**; **Add Account** (**Konto hinzufügen**).
- **Limits and messages:** a Google or Microsoft sign-in has to finish within 10 minutes in the browser that started it; the Android app finishes it in the phone's browser. No POP3. **Microsoft 365 (sign in with Microsoft)** and **Download** are marked experimental. "Failed to add mail account" with the cause. "Google sign-in is not set up on this server." An account line "Sign in again · edit the account": sign in again from the pencil; mail is kept. An unverifiable certificate opens **Confirm Mail Server Authenticity** (**Echtheit des E-Mail-Servers bestätigen**) with fingerprints.
- **How it works:** `POST /api/mail/accounts` tests the connection before it saves to `mail_accounts`. The provider entry only fills in hosts and ports (Exchange and Other: empty hosts, ports 993 and 587). Passwords and OAuth tokens are stored encrypted; a sign-in account keeps tokens and no password. An accepted fingerprint is kept per account (`trusted_imap_fingerprint256`, `trusted_smtp_fingerprint256`). OAuth runs through `/api/mail/oauth/google` and `/api/mail/oauth/microsoft`. A new account starts on Download unless a rule presets the mode. A password account on imap.gmail.com or outlook.office365.com can switch to sign-in with **Sign in with Google instead** or **Sign in with Microsoft instead**.
- **Rules:** `accounts.add` (**Adding mail and calendar accounts**), `mail.mode.new_accounts` (**New accounts use**, preselected and locked), `mail.mode.download`, `mail.mode.sync`, `mail.provider_delete`. The Google and Microsoft entries need the registration under Admin › Server settings › **Mail providers** (**E-Mail-Anbieter**).
- **More:** [Mail modes](../MAIL_MODES.md) · [Google](../GOOGLE.md) · [Microsoft 365](../MICROSOFT_365.md) · [Exchange](../EXCHANGE.md)

## mail-accounts

**Use more than one email account**

- **Can do:** everyone views one account or all together, chooses the account new mail comes from and renames an account.
- **Where:** Mail › **Accounts** (**Konten**) › an account or **All accounts** (**Alle Konten**). Settings › **Mail and rules** (**E-Mail und Regeln**) › **Writing** (**Schreiben**) › **Send from** (**Senden von**). The pencil beside an account › **Display Name** (**Anzeigename**) › **Save Changes** (**Änderungen speichern**).
- **Limits and messages:** "✓ Account updated successfully" ("✓ Konto aktualisiert"). "Choose a mail account in the sidebar before adding a folder." In All accounts a folder of another account is not offered under **Move**; select that account first.
- **How it works:** **Send from** is `default_mail_account_id`; it applies to new mail written in All accounts. A reply comes from the account that received the message. **Display Name** is `mail_accounts.display_name` and is the sender name recipients see. The chosen view is kept in this browser. In All accounts each folder name also shows its account.
- **Rules:** `accounts.add` greys **+** when forbidden.
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-write

**Write and send an email**

- **Can do:** everyone writes, sends and saves drafts from any of their accounts.
- **Where:** Mail › **Compose** (**Schreiben**); on a phone the pen icon. Fields **From** (**Von**; on a phone behind **Cc/Bcc, From:**), **To** (**An**), **Cc**, **Bcc**, **Subject** (**Betreff**), **Message** (**Nachricht**); **Send** (**Senden**), **Save draft** (**Entwurf speichern**). Closing with unsaved changes asks **Save this draft?** (**Diesen Entwurf speichern?**) with **Keep editing** (**Weiter bearbeiten**), **Discard** (**Verwerfen**) and **Save draft**. Enter in To, Cc or Bcc ends the address, in Subject it does nothing; only **Send** sends.
- **Limits and messages:** "✓ Email sent successfully" ("✓ E-Mail gesendet"); with a send delay "Sending in …" ("Wird in … gesendet") with **Undo** (**Rückgängig**). "Failed to send email" and "The email may have been sent": see `mail-not-sending`. **Discard** deletes a new message's whole draft with its attachments; on a draft opened from Drafts it drops only the changes since then.
- **How it works:** drafts are rows in `emails` (`is_draft`), saved by `POST`/`PUT /api/mail/drafts` and by an autosave a moment after typing stops. The autosave writes into an opened draft too, so **Discard** writes the draft back as it was when it was opened, with the files taken out of it since. A time to send that was set in this composer is taken back first, also when its answer was lost; one the draft had before is set again. While a send is on its way, **Discard** waits for its end, since a message that went out cannot be discarded; **Keep editing** or **Save draft** pressed in that time keeps the message. **Send** calls `POST /api/mail/drafts/:id/send` or `POST /api/mail/send`. UniHub keeps its own Sent copy; it never writes to the provider's Sent folder, so only providers that file sent mail themselves (Gmail, Microsoft 365) show it in other apps. Rich text or plain text: `compose_format` (default rich) and `compose_format_switch`.
- **More:** [Mail sync](../MAIL_SYNC.md)

## mail-reply-forward

**Reply to an email or forward it**

- **Can do:** everyone replies to the sender, replies to all or forwards a message.
- **Where:** an open message › **Reply** (**Antworten**), **Reply all** (**Allen antworten**), **Forward** (**Weiterleiten**). The original's files are attached to a forward; each can be removed as any attachment.
- **Limits and messages:** **Forward** takes the original's files along; one that does not fit the limits is left out and named ("Attachment not added"). The pictures in the text count towards the 25 MB. The earlier message is quoted, in rich text with its formatting and its own pictures (in a reply only up to 1 MB together, else their descriptions), in plain text as text, under **Original Message** (**Ursprüngliche Nachricht**) or **Forwarded Message** (**Weitergeleitete Nachricht**).
- **How it works:** **Reply** goes to the sender's From address or, when the message asks for replies elsewhere (Reply-To), to those addresses instead; the open message then shows them at **Reply to:** (**Antwort an:**). They are read from the message's raw source when it is opened, so older mail has them too; an unusable address is left out. **Reply all** adds To and Cc without the person's own address. A reply goes out from the account that received the message; on a phone **From** can be changed. With `mail_mark_read` = `reply` (**On reply**, **Beim Antworten**), the server marks the answered message read once the reply is sent (`markAnsweredRead` in `api/src/services/mail-send.ts`); a forward does not count. The quoted HTML goes through the reader's cleaning (`quotedHtml` in `src/lib/mail-compose.ts`); a remote image never comes along, whatever the setting for remote images. The composer names the original's files by id (`attachment_id`) and the server copies them (`filesFromStorage` in `api/src/services/mail-attachments.ts`). Pictures in the text are sent as parts of their own. A forward of encrypted mail starts encrypted, its files too; a signature does not come along; a message that is still locked has no text and no files to forward.
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-attachments

**Attachments: limits and the viewer**

- **Can do:** everyone attaches files to a message and opens or saves received files.
- **Where:** composer › **Add attachments** (**Anhänge hinzufügen**), or drag files onto the box; on a phone the paperclip. Remove with **X**, on a phone the square › **Remove attachment** (**Anhang entfernen**). Received: **Attachments** (**Anhänge**) › a file › **Download** (**Herunterladen**), **Open in new tab** (**In neuem Tab öffnen**); in the Android app **Save** (**Speichern**), **Open with…** (**Öffnen mit…**), **Share** (**Teilen**).
- **Limits and messages:** at most 20 files, 15 MB per file, 25 MB together, checked by the app and the server ("Too many attachments (max 20)", "Attachment "<name>" exceeds 15MB limit", "Total attachment size exceeds 25MB limit"; in the app "Attachment not added" with the file's name and its own wording; the files that fit are attached). No file type is blocked. "Could not be saved with the draft" with **Try again**. TIFF and HEIC: "Could not show this image". Text or HTML over 2 MB: "This file is too large to show here". "Could not load this attachment" with the cause. "Could not show this PDF". Android: "Could not save the file", "Could not hand over the file". Encryption makes 25 MB of attachments about 47 MB.
- **How it works:** limits in `api/src/services/mail-attachments.ts`. A file is stored with the draft when it is saved; the same file twice (name, size, date) is added once. Received attachments are stored at import (`email_attachments`, files under `/app/uploads`) and served by `GET /api/mail/attachments/:id`. Pictures the message shows in its text and `smime.p7s` are not listed; any other file is, also one with a Content-ID or an SVG (`filesNotShown`). The viewer shows images, PDF (50 % to 300 %), audio, video, and text, CSV, JSON, XML, ICS, VCF and Markdown as plain text; HTML is shown inert ("Shown without scripts, remote images or working links."). **Open in new tab** only for PDF, text and PNG, JPEG, GIF, WebP, AVIF, BMP.
- **More:** [Attachments](../ATTACHMENTS.md)

## mail-stop-sending

**Stop an email after pressing Send**

- **Can do:** everyone sets a send delay and stops a message during it.
- **Where:** **Undo** (**Rückgängig**) on the notice after **Send**; afterwards Mail › **Drafts** (**Entwürfe**) › **Cancel schedule** (**Planung abbrechen**). The delay: Settings › **Mail and rules** › **Optional compose features** (**Optionale Funktionen beim Schreiben**) › **Send delay** (**Sendeverzögerung**). One message at once: the arrow beside **Send** › **Send now** (**Jetzt senden**).
- **Limits and messages:** delays Off, 30 seconds, 1 minute, 5 minutes, 15 minutes. The notice with **Undo** lasts at most 60 seconds; a newer notice appears below it and does not replace it (the two newest waiting messages keep theirs). A message in **Sent** cannot be taken back; there is no recall.
- **How it works:** `compose_send_delay` (0, 30, 60, 300, 900 seconds; default 0). **Send** schedules the draft for the server's now plus the delay (the device's clock does not matter) through the same mechanism as Send later (`mail_scheduled_sends`, `api/src/services/mail-scheduled-send.ts`). **Undo** cancels the schedule (`DELETE /api/mail/drafts/:id/schedule`) and reopens the draft unless another message is open. While Mail's **Background work** (**Arbeit im Hintergrund**) is off, the delay is ignored and **Send** sends at once.
- **More:** [Mail modes](../MAIL_MODES.md) · [Modules](../MODULES.md)

## mail-send-later

**Send later and Send delay**

- **Can do:** everyone turns on Send later and schedules a message; the server sends it at that time with every device off.
- **Where:** Settings › **Mail and rules** › **Optional compose features** › **Send later** (**Später senden**). Composer › arrow beside **Send**: suggested times such as **Tomorrow morning** (**Morgen früh**) or **Pick a date and time…** (**Datum und Uhrzeit wählen…**) › **Date and time** › **Schedule** (**Planen**). In **Drafts**: **Edit time** (**Zeit ändern**), **Cancel schedule** (**Planung abbrechen**), **Send now**, **Reschedule** (**Neu planen**).
- **Limits and messages:** the picker refuses less than a minute ahead; the server refuses less than 10 seconds or more than 366 days. The arrow's menu is named "Send later" while Send later is on and "More send options" with only a delay; suggested times In 1 minute, In 15 minutes, In 1 hour, Tomorrow morning, and Monday morning on a Friday or Saturday. "Scheduled for" ("Geplant für"). A failed send: row "Not sent" ("Nicht gesendet") with the reason below it, notification "Scheduled email not sent". An unknown outcome: "May have been sent: check Sent" ("Vielleicht gesendet: Sieh unter Gesendet nach"), notification "Scheduled email may not have been sent"; UniHub does not retry, **Clear** removes the note.
- **How it works:** `compose_scheduled_send` (off by default) shows the feature. One row per draft in `mail_scheduled_sends` (`POST`/`DELETE /api/mail/drafts/:id/schedule`); the draft stays editable in Drafts until the send starts. The `SCHEDULED SEND` job in `api/src/services/background-work.ts` runs every 5 seconds and survives an API restart. A send-once key sends a message at most once. A waiting message is held while Mail or its **Background work** is off, while the person is deactivated and while a restore runs. An instance restore brings a scheduled draft back without its schedule. A locked installation row for the setting in `setting_policies` would grey it with "Set by your administrator"; no Admin page or route writes one, so in practice nobody can lock it.
- **More:** [Mail modes](../MAIL_MODES.md) · [Modules](../MODULES.md)

## mail-conversations

**Conversations in Mail**

- **Can do:** everyone groups a message and its replies into one row.
- **Where:** Settings › **Mail and rules** › **Reading** (**Lesen**) › **Conversations** (**Unterhaltungen**). In the list, ticked rows: **Delete** (**Löschen**), **Move** (**Verschieben**), **Read** (**Gelesen**), **Unread** (**Ungelesen**); **Previous** (**Zurück**) and **Next** (**Weiter**) replace page numbers.
- **Limits and messages:** an open conversation shows at most the newest 200 messages. A subject match looks back 60 days. Offline, only messages in the offline copy (latest 100) show.
- **How it works:** `mail_threaded_view` (off by default), saved with the account, so it applies on every device. `api/src/services/mail-threading.ts` groups per person by a hash of the root Message-ID from References or In-Reply-To. Without them, a subject starting "Re:", "AW:" or "Fwd:" joins an earlier message with the same subject and a shared correspondent from the last 60 days; this can group unrelated mail. A list row (`GET /api/mail/threads`) covers one folder and account; the open conversation (`GET /api/mail/emails/:id/thread`) spans every folder and account, Sent included. Row actions change the conversation's messages in the current view only; the row's star is filled when any is starred and changes only the newest. In an open conversation the buttons act on the opened message.
- **More:** [Mail sync](../MAIL_SYNC.md)

## mail-search

**Mail search: what it matches**

- **Can do:** everyone filters the open mail list by words.
- **Where:** Mail › **Search mail** (**E-Mails durchsuchen**) above the list; **Unread only** (**Nur ungelesene**) beside it. Wider scope: **All accounts** (**Alle Konten**) and **All mail** (**Alle E-Mails**). The field is hidden while messages are ticked.
- **Limits and messages:** "No search results" ("Keine Suchergebnisse"). 50 results to a page, newest first, without a count.
- **How it works:** a case-insensitive substring match on subject, sender name, sender address and the plain body text. The whole input is one string: no operators, and two words match only where they stand together. Scope is the open view: folder (or All mail), account (or All accounts) and Unread only. Snoozed messages are listed too. In the conversation view a conversation is listed when one message matches. The request (`GET /api/mail/emails` with the search filter, `src/hooks/use-mail-list-view.ts`) goes out 0.25 s after typing stops. Offline, the same four fields are matched in the offline copy. Not matched: To, Cc, Bcc, attachment names and contents. The global search (`start-search`) matches the same fields across all folders and accounts but lists at most 6 messages.
- **More:** [Offline](../OFFLINE.md)

## mail-read-star-swipe

**Read marks and "Mark messages as read"**

- **Can do:** everyone marks messages read, unread or starred, and chooses when opening counts as read.
- **Where:** an open message, the two icons right of the clock; the list's star; ticked rows › **Read**, **Unread**, **Star** (**Stern setzen**). Folder **Starred** (**Mit Stern**); **Unread only** (**Nur ungelesene**). Settings › **Mail and rules** › **Reading** › **Mark messages as read** (**Nachrichten als gelesen markieren**): **On open** (**Beim Öffnen**), **On reply** (**Beim Antworten**), **Manual only** (**Nur von Hand**).
- **Limits and messages:** a small hollow dot: "Read change waiting for the server" and the like. **Unread only** is off again at the next opening of Mail.
- **How it works:** `mail_mark_read` (`open` default, `reply`, `manual`), one choice for all accounts and devices. **On open** marks on opening, also from a notification or unfolded in a conversation. **On reply** marks the answered message, not its copies in other accounts, once a reply or reply-all is sent, immediate, delayed or scheduled, through the same writeback as **Read**; a forward does not count, and a failed marking leaves it unread. Marks go through `PUT /api/mail/emails/:id/read` and `/star`; in Sync mode they are written to the provider (`mail_writebacks`), in Download mode they stay in UniHub.
- **More:** [Mail modes](../MAIL_MODES.md) · [Mail sync](../MAIL_SYNC.md)

## mail-swipe

**Swipe emails on a phone**

- **Can do:** everyone swipes a message in the phone list and chooses what each direction does.
- **Where:** the mail list on a phone. Settings › **Mail and rules** › **Swipe** (**Wischen**) › **Swipe left** (**Nach links wischen**) and **Swipe right** (**Nach rechts wischen**): **Read or unread** (**Gelesen oder ungelesen**), **Delete** (**Löschen**), **Add task** (**Aufgabe hinzufügen**).
- **Limits and messages:** a swipe of about a third of the width acts. **Undo** (**Rückgängig**) on the notice brings a deleted message back. No swipe while offline, while a message is ticked, or in **Trash** (**Gelöscht**). A swipe cannot archive or move.
- **How it works:** `mail_swipe_left` (default `read`) and `mail_swipe_right` (default `delete`), values `read`, `delete`, `task`; saved with the account, so they follow the person to every phone. Delete is the same move to Trash as the toolbar's; **Add task** is the same as making a task from a message (`todo-from-email`).
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-move-delete

**Moving and deleting mail**

- **Can do:** everyone moves messages to a folder, archives them by moving to Archive, and deletes them to Trash.
- **Where:** tick rows › **Move** (**Verschieben**) or **Delete** (**Löschen**); in Trash also **Delete for good** (**Endgültig löschen**). Right-click or drag onto a folder with a mouse; swipe on a phone. The reader has no Move, Delete or Archive button.
- **Limits and messages:** 1 to 500 messages per action ("Select between 1 and 500 messages."). **Undo** for 8 s on "Moved to Trash" ("In Gelöscht verschoben"); a message moved out of Trash has no Undo. "Waiting for the server" ("Wartet auf den Server"). "Could not move", "Could not move to Trash", "No answer from UniHub yet". "Could not delete for good" with "Some selected emails are unavailable", "Only messages in Trash of a Download account can be deleted for good." or "UniHub is still downloading this folder from the server. Delete the message for good in a few minutes."
- **How it works:** `POST /api/mail/emails/bulk-move` and `bulk-delete`. Delete is a move to Trash in both modes; on a Sync account it is the server's Trash. A move to a folder moves on the server for a Sync account if the folder exists there, and stays in UniHub for Download, local copies and Legacy. The list changes at once; acceptance and the server's confirmation follow. Moves need IMAP MOVE; there is no copy-and-delete fallback. A Download account's Trash keeps messages until **Delete for good**, which deletes UniHub's copy only. A Sync account's Trash and Spam drop messages older than **Trash & spam: keep the last** (default 1 month) from UniHub; they stay on the server. Mail never goes to Settings › **Bin** (**Papierkorb**).
- **Rules:** `bin.delete` (Policies › **Bin and data** › **Users may empty the bin or delete for good**, **Papierkorb und Daten** › **Personen dürfen den Papierkorb leeren oder endgültig löschen**); **Not allowed** removes **Delete for good**, enforced by the server.
- **More:** [Mail modes](../MAIL_MODES.md) · [Mail sync](../MAIL_SYNC.md)

## mail-trash

**Get back a deleted email, or delete it for good**

- **Can do:** everyone moves a message back out of Trash, and deletes a Download account's message for good.
- **Where:** Mail › **Trash** (**Gelöscht**) › tick › **Move** (**Verschieben**) › **Inbox** (**Posteingang**) or a folder. **Delete for good** (**Endgültig löschen**), confirmed with **Delete for good** again. The window: pencil › **Trash & spam: keep the last** (**Gelöscht und Spam: behalten aus den letzten**).
- **Limits and messages:** **Undo** for 8 seconds after deleting. **Delete for good** cannot be undone and shows only when every ticked message belongs to a Download account and the rule allows it.
- **How it works:** a Sync account's Trash is the provider's Trash; the provider decides how long it keeps mail, and UniHub shows only what is inside `trash_window_days` (default 1 month). A Download account's Trash is UniHub's copy and is never emptied by itself. **Delete for good** deletes UniHub's copy only (`api/src/services/mail-trash.ts`); the provider's copy is not changed. Mail never goes to Settings › **Bin** (**Papierkorb**); UniHub's bin is for contacts, events, tasks and recordings.
- **Rules:** `bin.delete` (**Users may empty the bin or delete for good**).
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-folders

**Mail folders**

- **Can do:** everyone creates, renames, moves, pins and deletes folders of one account.
- **Where:** Mail › the folder icon with a cog beside **Folders** (**Ordner**; accessible name "Manage folders", no tooltip) › **Mail folders** (**E-Mail-Ordner**): **New folder name**, **Inside** (**Innerhalb von**), **Add** (**Hinzufügen**), pencil, **Move**, bin icon, **Reset folders** (**Zurücksetzen**). Pin icon on a folder in the list. Delete: **Delete it on the mail server as well, with its messages** (**Auch auf dem E-Mail-Server löschen, samt Nachrichten**) › **Delete on server and in UniHub** (**Auf dem Server und in UniHub löschen**), or **Delete folder** (**Ordner löschen**) for a UniHub-only folder.
- **Limits and messages:** **Add** is grey in All accounts and Legacy. Names up to 255 characters. "Folder created for this account" ("Ordner für dieses Konto erstellt"). "Failed to create folder" with "A folder name cannot contain "<delimiter>" on this mail server.", "The folder name is too long", "Folder already exists", "This provider folder is already represented, possibly under Legacy shared. Choose a different name." or "The mail server did not create the folder: <reason>". "Saved locally. The mail provider could not create the folder; provider sync is not established yet." Greyed rename or move with a tooltip: "System folders cannot be moved or renamed", "A folder of this account is still being moved", "Rename or move this folder at your mail provider", "Only a folder on a mail server can be moved". "Waiting for the mail server. If this stays, sync the account." "<name> was deleted on some servers only", "<name> may not have been deleted". At most 100 pins per account.
- **How it works:** `mail_folders`, routes `/api/mail/folders`. Creating, renaming, moving and deleting act on the server in Download and Sync mode; none is offered offline, and none is held for later. Server folders are connected during sync; Gmail labels show as folders, and those under "[Gmail]" cannot be moved or renamed. Inbox, Sent, Drafts, Archive, Trash and the others are UniHub views onto the server's marked special folders. Deleting a UniHub-only folder moves its messages, and the sender rules filing into it, to Inbox. Deleting on the server deletes its messages there; a message the server still has elsewhere, a draft or a local copy is filed again. Subfolders go first. Pins are `pinned_folders` per account, not offline; **Reset folders** unpins and changes nothing else.
- **More:** [Mail sync](../MAIL_SYNC.md)

## mail-snooze

**Set an email aside until later**

- **Can do:** everyone hides a message until a chosen time, when it returns with a notification.
- **Where:** an open message › the clock icon **Snooze** (**Zurückstellen**) › **In 1 hour** (**In 1 Stunde**) or **Pick a date and time…**; on a phone also tick › Move icon › **Snooze until…** (**Zurückstellen bis…**). Folder **Snoozed** (**Zurückgestellt**) › **Unsnooze** (**Zurückstellen beenden**). Settings › **Mail and rules** › **Snooze**: **Choices** (**Auswahl**), **Snoozed messages** (**Zurückgestellte Nachrichten**) › **Keep in the folder** (**Im Ordner behalten**).
- **Limits and messages:** at least 1 minute and at most 366 days ahead. **Undo** on "Snoozed until" ("Zurückgestellt bis"). **Snooze** is grey offline. A draft cannot be snoozed.
- **How it works:** `emails.snoozed_until`, set by `POST`/`DELETE /api/mail/emails/:id/snooze` (`api/src/services/mail-snooze.ts`). The `SNOOZE` job returns due messages every 30 seconds, 200 at a time, and sends the notification. It is held while Mail's **Background work** is off. `snooze_choices` lists the offered times (default 1 hour, 1 day, 1 week; also 3 hours, tomorrow, 2 days, next week, 2 weeks, 1 month). `snoozed_messages` = `hide` (default) or `keep`. Mail search lists snoozed messages too.
- **More:** [Modules](../MODULES.md)

## mail-sender-rules

**Sender rules**

- **Can do:** everyone makes rules that move mail from a sender or a domain into a folder, applied when they press **Sort now**.
- **Where:** Settings › **Mail and rules** › **Rules** (**Regeln**) › **Sender rules** (**Absenderregeln**) › **Open rules** (**Regeln öffnen**) opens **Mail rules** (**E-Mail-Regeln**): **Your rules** (**Deine Regeln**) with **Add rule…** (**Regel hinzufügen…**) and **Sender or domain** (**Absender oder Domain**), **Frequent domains** (**Häufige Domains**), **Frequent senders** (**Häufige Absender**), **Add rule** (**Regel hinzufügen**), **Move to** (**Verschieben nach**), **For** (**Für**), **Priority** (**Priorität**), **Active** (**Aktiv**), **Edit rule**, **Delete rule**; **Sort the inbox** (**Posteingang sortieren**) › **Sort now** (**Jetzt sortieren**).
- **Limits and messages:** **Your rules** lists every rule, paused ones and those for one account too; the other two lists suggest the 20 most frequent senders and domains. One rule per sender or domain and account: "There is already a rule for this sender." ("Für diesen Absender gibt es schon eine Regel."). "Enter an email address or a domain.". At most 5000 messages per press: "Sorted part of the inbox" ("Teil des Posteingangs sortiert") with **Continue sorting** (**Weiter sortieren**), then "Inbox sorted" ("Posteingang sortiert") counting "<moved> of <scanned> inbox emails moved.", "<n> also move on the mail server." and "<n> skipped because they changed meanwhile or the folder is not on that server.". "This folder requires a rule for its own mail account". "Nothing yet. Senders appear here once mail has synced.". "Could not save the rule", "Could not delete the rule", "Could not sort the inbox", "Could not load senders".
- **How it works:** `mail_sender_rules`, listed by `GET /api/mail/sender-rules`; suggestions from `GET /api/settings/mail-sender-candidates`; **Sort now** is `POST /api/mail/sender-rules/backfill`. Rules apply only then, only to messages in Inbox at that moment; nothing applies a rule while mail is fetched. Domain rules match exactly that domain, no subdomains. The only action is a move. On a Sync account each match queues a server move. Order: a rule for the account beats All accounts; an email rule beats a domain rule; then the lower **Priority** (default 100); then the older rule. The dialog's "When rules overlap, the lower number wins." holds only within the same scope and kind. Deleting a folder points its rules to Inbox.
- **More:** [Mail sync](../MAIL_SYNC.md)

## mail-templates

**Use a template for emails you write often**

- **Can do:** everyone saves texts as templates and inserts them into a new message or reply.
- **Where:** Settings › **Mail and rules** › **Optional compose features** › **Templates** (**Vorlagen**); **Templates** › **New template** (**Neue Vorlage**): **Name**, **Text**, **Subject** (**Betreff**), **Save** (**Speichern**); **Edit** (**Bearbeiten**), **Delete template** (**Vorlage löschen**). In the composer, the **Templates** icon › a template, or **Save as template…** (**Als Vorlage speichern…**) › **Save template** (**Vorlage speichern**).
- **Limits and messages:** "Template added" ("Vorlage hinzugefügt"). A saved template keeps the subject and the text above the signature, not recipients or attachments.
- **How it works:** `compose_templates` (off by default) shows the icon. Templates are rows of `mail_templates` (`/api/mail/templates`), the person's own, for every account. In an untouched message the text goes above the signature, otherwise at the cursor; the subject is filled only when **Subject** is empty. Changing or deleting a template does not change messages written from it.
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-signature

**Add a signature to your emails**

- **Can do:** everyone writes one signature per mail account.
- **Where:** Settings › **Mail and rules** › **Signatures** (**Signaturen**) › **Add signature** (**Signatur hinzufügen**) beside the account › **Save** (**Speichern**); **Edit** (**Bearbeiten**) › **Remove** (**Entfernen**).
- **Limits and messages:** "Signature saved" ("Signatur gespeichert"). "Add a mail account to write a signature for it." ("Füge ein E-Mail-Konto hinzu, um eine Signatur dafür zu schreiben."). A disconnected or paused account is not listed.
- **How it works:** stored with the account (`mail_accounts.signature_html` and `signature_text`), set by `PUT /api/mail/accounts/:id/signature`. It goes under every new message, reply and forward from that account; changing **From** before typing swaps it. A plain-text message carries it without formatting. It is not an S/MIME signature (`mail-smime`).
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-pictures-links

**Remote images, links and what UniHub removes from mail**

- **Can do:** everyone chooses whether remote images load and how messages are shown, for all mail and per message. There is no server setting and no rule.
- **Where:** a message: **Original email appearance** (**Ursprüngliches Aussehen der E-Mail**) beside **Reading view** (**Leseansicht**) or **Dark reading view** (**Dunkle Leseansicht**); the box with **Load remote images** (**Externe Bilder laden**), **Block remote images again** (**Externe Bilder wieder blockieren**) and the tick **Block suspected tracking images** (**Mutmaßliche Tracking-Bilder blockieren**). Settings › **Mail and rules** › **Reading**: **Remote images** (**Externe Bilder**: **Load, except trackers** **Laden, außer Tracker**, **Load all** **Alle laden**, **Block** **Blockieren**) and **Message appearance** (**Aussehen von Nachrichten**: **Match the app’s theme** **Wie das Design der App**, **Simplified** **Vereinfacht**, **Original appearance** **Ursprüngliches Aussehen**, **Decide per message** **Je Nachricht entscheiden**).
- **Limits and messages:** per image: http and https only, on ports 80 and 443, never a private address (also after a redirect), at most 3 redirects, 10 s, 5 MB; PNG, JPEG, GIF, WebP, AVIF, BMP; 4 at a time per person; no cookies, no Referer. An image of 2 by 2 pixels or less is refused (422 `REMOTE_IMAGE_TRACKER`). Box texts: "Remote images are loaded through UniHub for this email.", "Remote images are blocked for this email.", "Remote images could not be loaded right now.", "These choices reset when you leave this message.", "Blocking them again cannot undo a request already made." Encrypted unsigned mail: "Remote images stay blocked: this message was encrypted but not signed, so its content could have been changed on the way." "(No text content. Open the original email to view it.)".
- **How it works:** every message loses scripts, styles, frames, objects, embeds, SVG, forms, `<link>`, `<meta>`, `<base>`, audio and video; only formatting attributes and non-loading CSS stay. The reading view is text only; web, email and phone links work there as in the original appearance, each with its address after its text. The original appearance is a sealed frame whose Content-Security-Policy allows images only from UniHub's attachment and remote-image addresses and `data:`. Remote images show only there: the server fetches each when the message is shown (`api/src/services/mail-remote-images.ts`, `GET /api/mail/remote-image` with a 30-minute ticket per session and message); nothing is fetched at arrival or kept. The sender sees that, and when, the message was opened, never the reader's address or device. Suspected trackers are tiny or hidden images and addresses with words such as track, pixel, beacon or open. Settings keys `mail_remote_images` (`except_trackers` default, `allowed`, `blocked`) and `reading_format` (`theme` default, `simplified`, `original`, `auto`); **Decide per message** opens designed mail (layout tables, backgrounds, more than 2 images) in the original. Links: only `http(s):`, `mailto:` and `tel:` stay; web links open in a new tab without a referrer, with no warning when text and address differ. A picture with a Content-ID shows while remote images are blocked. Not offline.
- **More:** [Offline](../OFFLINE.md) · [Attachments](../ATTACHMENTS.md)

## mail-email-links

**Email links (mailto)**

- **Can do:** everyone chooses whether an email address opens UniHub's composer or the device's mail app, and can make UniHub the browser's handler for email links on other websites.
- **Where:** Settings › **Mail and rules** › **Writing** (**Schreiben**) › **Email addresses** (**E-Mail-Adressen**): **Write in UniHub** (**In UniHub schreiben**) or **Open the device mail app** (**Die E-Mail-App des Geräts öffnen**). **Email links on other websites** (**E-Mail-Links auf anderen Websites**) › **Use UniHub** (**UniHub verwenden**); not shown in the Android and iPhone apps.
- **Limits and messages:** Safari and every browser on an iPhone or iPad: "This browser cannot open email links from other websites in UniHub." ("Dieser Browser kann E-Mail-Links von anderen Websites nicht in UniHub öffnen."). "UniHub could not become this browser’s email app" with the browser's reason; declining the browser's question shows nothing.
- **How it works:** `email_link_behavior` = `internal` (default since 0.47.2) or `mailto`. It applies to addresses in Contacts, `mailto:` links inside messages, and addresses and `mailto:` links in Chat, which are made clickable. A `mailto:` link opens the composer page; in the Android and iPhone apps inside the app. Without the Mail module or without a mail account a link always opens the device's mail app. **Use UniHub** calls the browser's protocol-handler registration; the installed web app declares a `mailto` handler in Chromium browsers. Signed out, the person signs in first. The Android app becomes the phone's mail app when the person picks UniHub with **Always** (**Immer**) at the first link; the iPhone app cannot.
- **More:** [PWA](../PWA.md) · [Android](../ANDROID.md)

## mail-smime

**S/MIME: signing and encryption**

- **Can do:** everyone with a certificate for their address signs and encrypts mail from that account. An administrator can install certificates for people (`mail-smime-certificates`).
- **Where:** Settings › **Mail and rules** › **Signing and encryption (S/MIME)** (**Signieren und Verschlüsseln (S/MIME)**) › **Add certificate** (**Zertifikat hinzufügen**): **Certificate file (.p12 or .pfx)** (**Zertifikatsdatei (.p12 oder .pfx)**), **The file's password** (**Passwort der Datei**), **Install** (**Installieren**); **Sign new messages by default** (**Neue Nachrichten standardmäßig signieren**); **Remove…** (**Entfernen…**). Composer › shield icon **Security** (**Sicherheit**; tooltip "Security: this message is …") › **Sign this message** (**Diese Nachricht signieren**), **Encrypt this message** (**Diese Nachricht verschlüsseln**).
- **Limits and messages:** files up to 64 kB. Install errors: "The password does not open this file.", "This is not a .p12 or .pfx file.", "The file holds no private key for its certificate.", "The file is larger than 64 kB.", "This certificate has expired.", "The certificate does not name this account's address.", "This certificate is already installed." "Certificate installed" ("Zertifikat installiert"). Sending: "Not sent: it cannot be encrypted for everyone" with "No certificate to encrypt to for <addresses>." and **Send signed, not encrypted** (**Signiert senden, nicht verschlüsselt**); "This account has no valid certificate to sign with."; "OpenSSL is not available on this server, so the message was not signed or sent."; "The message could not be signed, so it was not sent."; "The message could not be encrypted, so it was not sent."; "An administrator installed this certificate; an administrator removes it." Encrypted mail cannot have Bcc. Marked experimental; revocation is not checked; the subject and headers are not signed.
- **How it works:** `smime_certificates` holds an account's certificates, keys encrypted with `ENCRYPTION_KEY` (`/api/mail/accounts/:id/certificates`). `smime_sign` per account (off by default). The shield shows only while the From account has a certificate. A message to be signed is never sent unsigned; an encrypted one is always signed; a reply to or forward of encrypted mail starts encrypted. Recipients' certificates are learned from received mail with a confirmed signature (`smime_peer_certificates`, shared by the organisation; `POST /api/mail/smime/recipients`). Received mail is checked and decrypted at import in both modes and stored readable, so search and previews work; anyone who can read the database or a backup can read it. Removing a certificate deletes its key at once. Disconnecting keeps keys; removing the account with its mail deletes them.
- **More:** [S/MIME](../SMIME.md) · [Encryption](../ENCRYPTION.md)

## mail-smime-received

**Check whether an email is signed**

- **Can do:** everyone sees whether a received message was signed or encrypted and by whom.
- **Where:** an open message, under sender and date: **Signed** (**Signiert**), **Signed, sender not confirmed** (**Signiert, Absender nicht bestätigt**), **Signature invalid** (**Signatur ungültig**), **Signature not checked** (**Signatur nicht geprüft**), **Not signed. Earlier mail from this address was signed.** (**Nicht signiert. Frühere E-Mails von dieser Adresse waren signiert.**), a lock with **Encrypted** (**Verschlüsselt**). **Signed** opens **Signed by** (**Signiert von**), **Issued by** (**Ausgestellt von**), **Valid until** (**Gültig bis**).
- **Limits and messages:** "Encrypted for a certificate that is not installed on this account." with **Certificates in Settings** (**Zertifikate in den Einstellungen**). "This server does not know the issuer, <issuer>. An administrator can trust it under Server settings, S/MIME certificates." A revoked certificate still shows **Signed** until it expires.
- **How it works:** the check runs at import. **Signed** means the content and attachments are unchanged and a public CA or a trusted issuer vouches for a certificate naming the sender's address; the subject is not covered. "Earlier" is a confirmed signed message from that address within the last 90 days (`smime_peer_certificates.last_seen_at`, computed in `api/src/routes/mail-messages.ts`); not shown for drafts, Sent or mail that is signed or encrypted.
- **More:** [S/MIME](../SMIME.md)

## mail-smime-certificates

**S/MIME certificates and trusted issuers**

- **Can do:** an administrator with `users.manage` installs certificates for many accounts at once; the organisation's mail servers and the trusted issuers also need `server.settings`. A person can only ask.
- **Where:** Admin › Server settings › Mail security › **S/MIME certificates** (**Servereinstellungen** › **E-Mail-Sicherheit** › **S/MIME-Zertifikate**) › **Open** (**Öffnen**): **Organisation mail servers** (**E-Mail-Server der Organisation**) › **Save…** (**Speichern…**); **Install certificates** (**Zertifikate installieren**) › **Choose files…** (**Dateien wählen…**), **Password for all files** (**Passwort für alle Dateien**), **Sign new messages by default on these accounts** (**Neue Nachrichten auf diesen Konten standardmäßig signieren**), **Also install expired certificates** (**Auch abgelaufene Zertifikate installieren**), **Install…** (**Installieren…**), **Result** (**Ergebnis**), **Try again…** (**Erneut versuchen…**); **Address not confirmed** (**Adresse nicht bestätigt**) › **Install for selected…** (**Für Ausgewählte installieren…**); **Installed certificates** (**Installierte Zertifikate**) › **Remove selected…** (**Ausgewählte entfernen…**); **Trusted issuers** (**Vertrauenswürdige Aussteller**), **Trust this issuer…** (**Diesem Aussteller vertrauen…**).
- **Limits and messages:** up to 50 host names, 50 files per run and 50 trusted CA certificates. Every change asks for the administrator's password and writes a security-log entry. Expired certificates never sign. Marked experimental; revocation is not checked.
- **How it works:** routes under `/api/admin/smime` (`api/src/routes/smime.ts`); hosts and issuers are kept in `system_settings` (`smime_mail_servers`, `smime_trusted_issuers`). A file installs by itself only when the certificate names the account's login, the account has signed in to its server since it was added or restored, and its IMAP host is on the list; otherwise it waits under **Address not confirmed**. A person cannot remove a certificate an administrator installed. The system's public CAs need no entry. The server learns other people's certificates from signed mail whose issuer is trusted.
- **More:** [S/MIME](../SMIME.md)

## mail-download-or-sync

**Download and Sync modes**

- **Can do:** everyone chooses per account between Sync (follow the mail server) and Download (keep a copy of its own). An administrator restricts the modes.
- **Where:** Mail › pencil › **Edit Mail Account** (**E-Mail-Konto bearbeiten**) › **How should UniHub handle this account?** (**Wie soll UniHub mit diesem Konto umgehen?**): **Sync** (**Abgleich**) or **Download**; **Before you save** (**Vor dem Speichern**) with **Export my mail first** (**Zuerst meine E-Mails exportieren**); **Keep mail from the last** (**E-Mails behalten aus den letzten**); **Trash & spam: keep the last** (**Gelöscht und Spam: behalten aus den letzten**); **Save Changes**.
- **Limits and messages:** **Keep mail from the last**: 2 weeks to 1 year, or **All mail** (default). **Trash & spam: keep the last**: default 1 month. Local removal runs in background batches of at most 200. "Couldn’t check how many emails would be removed: <reason>" with **Try again**. Gmail with All Mail hidden from IMAP: "In Gmail: Settings → Labels → All Mail → Show in IMAP." An older unconfirmed Sync account: "Turn on mail-client behavior for <address>" with the number of emails that will be removed, **Export first** (**Zuerst exportieren**) and **Confirm…** (**Bestätigen…**); the dialog says that these are no longer on the server, older than the mail window or extra copies; the Attention tray counts "<n> mail account(s) need(s) a decision". A grey choice with a lock is set by a rule. Download is marked experimental and not a backup.
- **How it works:** `mail_accounts.sync_mode`, `sync_window_days`, `trash_window_days`, `sync_policy_confirmed_at`. Download imports and keeps; read and star come from the server once, at import; changes stay in UniHub; mail deleted on the server stays. Sync writes read, star, move and delete back (delete moves to the server's Trash) and follows changes made elsewhere; mail proven gone from every server folder is removed locally with its files. Mail outside a window is removed locally only; age is the server's receive date (INTERNALDATE). Folder changes and server deletion act on the server in both modes. **Before you save** counts what goes (`GET /api/mail/accounts/:id/mode-impact`) and names the emails of which UniHub has the only copy. Mail another app deleted on the server cannot be counted, because a Download account never checks for it; the box says that it goes too and cannot be brought back; the address is asked when switching to Sync, when anything would be removed, when the count failed or when the server asks. Sync to Download deletes nothing and drops the confirmation (`POST /api/mail/accounts/:id/confirm-sync-policy`).
- **Rules:** `mail.mode.new_accounts` (**New accounts use**, **Neue Konten verwenden**: Their choice, Download, Download and delete at the provider, Sync), `mail.mode.download` (**Download mode**, **Download-Modus**), `mail.mode.sync` (**Sync mode**, **Abgleich-Modus**); **Not allowed** refuses adding or switching, existing accounts keep working.
- **More:** [Mail modes](../MAIL_MODES.md) · [Mail sync](../MAIL_SYNC.md)

## mail-server-deletion

**Server deletion after download**

- **Can do:** everyone with a Download account lets UniHub delete mail at the provider once it has a copy.
- **Where:** Mail › pencil › **Edit Mail Account** › **Delete emails on server after download** (**E-Mails nach dem Download auf dem Server löschen**) › **Save Changes**. State under the account's name, for example **Server delete queued until** (**Löschen auf dem Server eingereiht bis**).
- **Limits and messages:** a 10-minute grace from saving; then every completely imported message with a stored raw `.eml` is deleted, and each later import as it arrives. "Save Download mode first." ("Speichere zuerst den Download-Modus.") replaces the box while switching from Sync: "Save Download mode first. Server deletion stays off; you can turn it on afterward in these settings." "Automatic server deletion is unavailable in Sync mode." "Save Download mode first, then explicitly enable server deletion if wanted." The dialog warns: "The local copy may become your only remaining email. Backups then always include this account's mail." States: "Server delete enabled", "Server delete queued until <time>", "Server delete running", "<n> server deletes pending", "<n> server delete failed". Gmail may archive instead of delete.
- **How it works:** `mail_accounts.delete_emails_on_server` and `server_delete_grace_until`; the `SERVER DELETE` job (`api/src/services/mail-server-delete.ts`) runs every minute, 100 messages a batch. Each message is deleted by IMAP UID in its source folder; UniHub refuses to expunge without UID-scoped expunge. The setting is checked again before each message. It waits while a sync runs and while Mail's **Background work** is off. Switching mode turns it off; disconnecting turns it off and marks pending deletions "skipped". Unticking before the 10 minutes are over deletes nothing.
- **Rules:** `mail.provider_delete` (**Deleting downloaded mail at the provider**, **Heruntergeladene E-Mails beim Anbieter löschen**: **Their choice** **Eigene Wahl**, **Not allowed** **Nicht erlaubt**, **Required for new accounts** **Für neue Konten erforderlich**). Not allowed stops deleting on every account; Required ticks and locks the box on new Download accounts. `mail.mode.new_accounts` = **Download and delete at the provider** (**Herunterladen und beim Anbieter löschen**) does the same. Locked texts: "Your administrator does not allow deleting mail at the provider." and "New mail accounts delete downloaded mail at the provider, as your administrator requires."
- **More:** [Mail modes](../MAIL_MODES.md)

## mail-not-arriving

**Mail sync: states, triggers and background work**

- **Can do:** everyone syncs at once, reads each account's state and turns background sync on or off.
- **Where:** Mail header, right end: the circle arrow syncs every account in view while idle and otherwise opens the panel; the chevron **Sync details** (**Abgleichdetails**) opens **Mail sync** (**E-Mail-Abgleich**) with a line per account, **Sync now** (**Jetzt abgleichen**), **Cancel** (**Abbrechen**) and **Background sync** (**Abgleich im Hintergrund**).
- **Limits and messages:** account lines: "Not connected" ("Nicht verbunden"), "Sign in again · edit the account" ("Erneut anmelden · Konto bearbeiten"), "Paused · edit the account to reconnect" ("Pausiert · Konto bearbeiten, um erneut zu verbinden"), "Disconnected · local mail retained" ("Getrennt · lokale E-Mails behalten"). Running: "Queued · <phase> · <x of y>", "Syncing · <phase> · <x of y>", "Cancelling at the next safe point". Stopped: "Waiting · <reason>", "Sync failed · <error>", "Folder not moved · <reason>", "Sync cancelled · last sync <time ago>". At rest: "Up to date · <time ago>", "Not syncing · last sync <time ago>", "Not synced yet". Coverage: "Inbox current", "Older mail not fully covered", "Bodies still downloading", "Flag coverage pending". Button badge: waiting changes; amber dot: attention, failure or unknown; two small bars: background sync paused. "Mail sync status is unavailable. An accepted sync may still be running.", "You are offline. Sync status and actions return when you reconnect.". Attention tray: "Sign in to <address> again" (**Sign in**), "Mail sync failed for <address>" (**Open sync details**). "Local copy · provider presence unverified".
- **How it works:** IMAP IDLE on the Inbox (`api/src/services/mail-idle.ts`) brings new mail within seconds; the `SYNC` job checks every 30 s where there is no IDLE; folders are discovered at most every 5 minutes; up to three accounts sync at once (`api/src/services/mail-sync-scheduler.ts`). `POST /api/mail/sync` is **Sync now**; `GET /api/mail/sync/status` feeds the panel. **Background sync** is the same switch as Settings › Pages and modules › Mail › **Background work** (**Arbeit im Hintergrund**): off stops checks and IDLE, new-mail notifications, scheduled sends, snooze returns and server deletion; **Sync now**, marks, moves and sending go on. A Google or Microsoft mailbox whose access the provider ended becomes inactive until the person signs in again; changes wait. After a restore a password account is paused until the person saves it.
- **More:** [Mail sync](../MAIL_SYNC.md) · [Modules](../MODULES.md)

## mail-not-sending

**Send failures**

- **Can do:** everyone reads why a message did not go out and what to do.
- **Where:** the notice after **Send** (**Senden**); for planned mail the row in **Drafts** (**Entwürfe**).
- **Limits and messages:** "Failed to send email" ("E-Mail konnte nicht gesendet werden", 8 s) with "Mail account is inactive or disconnected" ("Das E-Mail-Konto ist inaktiv oder getrennt") or "No password configured for this account" ("Für dieses Konto ist kein Passwort hinterlegt"); with the same text under it when the mail server refused the message or could not be reached. With "Microsoft refused sending from this mailbox. "Authenticated SMTP" has to be switched on for it at Microsoft (Microsoft 365 admin center, Mail, Manage email apps)." or "Google refused sending from this mailbox. In an organisation, IMAP and SMTP have to be allowed for it." "The email may have been sent" ("Die E-Mail wurde vielleicht gesendet", 20 s, **Send again** **Erneut senden**) with "The connection to the mail server was lost after the message was handed over, so it may have been sent. Check Sent, or ask a recipient, before sending it again." or "This message was already sent, or may have been, with different content. Check Sent before sending again." "Still sending" ("Wird noch gesendet"): "This message is still being sent. Wait a moment, then check Sent." "Not sent": "The message was closed before it was sent." Before sending: "Please select an account", "Add at least one recipient", "Please enter a message or add an attachment". "Message sent, but the local Sent copy failed. Do not resend the message." is shown only as "✓ Email sent successfully".
- **How it works:** a send is one request (`api/src/services/mail-send.ts`) through the account's SMTP server with the account's host and TLS checks; the From name is the Display Name. There is no outbox; only delayed and scheduled sends wait (`mail-send-later`). Delivery and the Sent copy are separate, and a failed copy never causes a second send. UniHub keeps its own Sent copy and never writes to the provider's Sent or Drafts folder. Sending goes on while Mail's **Background work** is off.
- **More:** [Mail modes](../MAIL_MODES.md) · [Microsoft 365](../MICROSOFT_365.md) · [Google](../GOOGLE.md)

## mail-pending-changes

**Changes waiting for the mail server**

- **Can do:** everyone with a Sync account sees reads, stars and moves the mail server has not confirmed and decides what happens to a failed one.
- **Where:** Mail › **Sync details** (**Abgleichdetails**) › **Mail sync** (**E-Mail-Abgleich**), below the accounts (no visible heading; accessible name "Server changes"). Lines under **Changes not applied** (**Änderungen nicht übernommen**) with **Retry** (**Erneut versuchen**) or **Check outcome** (**Ergebnis prüfen**), **Discard** (**Verwerfen**), **Accept server state** (**Serverstand übernehmen**) › **Stop tracking and sync** (**Nicht mehr verfolgen und abgleichen**) or **Keep tracking** (**Weiter verfolgen**).
- **Limits and messages:** headings "All your changes are confirmed by the server." ("Alle deine Änderungen sind vom Server bestätigt."), "<n> changes waiting for the server", "<n> change(s) need(s) your attention". Each line is "Read status change", "Star change" or "Folder move" with a state such as "waiting for the server.", "sending to the server.", "confirming with the server.", "checking what happened at the provider.", "server busy; retry in <time>.", "retrying soon.", "request rejected; no provider confirmation.", "outcome uncertain; do not send this move again.", "the message was moved on the server, perhaps by another app, and UniHub has not found it yet. Retry after the next sync, or discard.", "the message changed on the server. Retry after the next sync, or discard.", "the server reset this folder. Retry after the next sync, or discard.", "provider change needs review.". Failures: "Outcome check could not be requested. Check your connection and try again.", "The change could not be discarded. Check your connection and try again.", "The server state could not be accepted. Check your connection and try again.", "Server change status is unavailable. Accepted changes may still be waiting.". Attention tray: "<n> mail change(s) need(s) your attention" with **Review**.
- **How it works:** changes are rows of `mail_writebacks` run by the `MAIL WRITEBACK` job every second (`api/src/services/mail-writebacks.ts`); a flag write changes only that flag. A change shows in the list at once; until confirmed the row and the reader show a small hollow dot. A failed change backs off for up to an hour; a sent move is never sent again on a guess. Buttons appear only when the server allows the action: `POST /api/mail/writebacks/:id/retry`, `/cancel`, `/accept-server-state`. **Accept server state** stops tracking the move and syncs the account; nothing is sent to the provider. Download accounts send no flags or moves.
- **More:** [Mail sync](../MAIL_SYNC.md)

## mail-remove-account

**Disconnecting and removing mail accounts**

- **Can do:** everyone disconnects an account and keeps its mail, or removes it with its mail. An administrator does the same for a person.
- **Where:** Mail › **X** beside the account › **Disconnect mail account?** (**E-Mail-Konto trennen?**): **Disconnect and keep mail** (**Trennen und E-Mails behalten**) or **Remove the account with its mail** (**Konto mit seinen E-Mails entfernen**), then the address and **Remove account and mail** (**Konto und E-Mails entfernen**). A disconnected account shows "Disconnected · local mail retained" and a bin icon. Administrator: Admin › People › the person › **Mail accounts** (**E-Mail-Konten**) › **⋯** › **Disconnect, keep mail** (**Trennen, E-Mails behalten**), **Remove with its mail** (**Mit seinen E-Mails entfernen**), **Delete UniHub's copy of the mail** (**Kopie der E-Mails in UniHub löschen**); the administrator's password replaces the address and the rules do not apply.
- **Limits and messages:** the address is compared without case. The preview says "Removal blocked:" ("Entfernen blockiert:") or "Delete blocked:" ("Löschen blockiert:") with "This account has a linked calendar and Calendar is turned off. Turn Calendar on to delete it with the account.", "This account is the source of mail retained in another account." or "Provider changes have an unresolved outcome. Reconnect and reconcile them before purging." After the choice: "The account was disconnected and its local mail kept: …", "Could not verify the purge preview.". Removing cannot be undone; nothing goes to the Bin.
- **How it works:** `DELETE /api/mail/accounts/:id` with the preview `GET /api/mail/accounts/:id/purge-preview` (`api/src/services/mail-account-lifecycle.ts`). Disconnect sets the account inactive, deletes the stored password, cancels its sync, turns server deletion off and marks pending deletions "skipped"; mail, attachments, S/MIME certificates and history stay (security log `mail.account_disconnected`). A linked calendar using the mail login (CalDAV, Microsoft, Exchange) stops with it; a subscription goes on. Remove disconnects, then one transaction deletes the account, its mail rows, the linked calendar account with calendars and events, and the certificates; attachment and `.eml` files follow, waiting while a backup copies files. Nothing is deleted at the provider. Audit for administrators: `admin.mail_account_removed`, `admin.mail_account_reset`.
- **Rules:** `accounts.remove` (**Removing accounts**, **Konten entfernen**) greys the X and **Disconnect and keep mail**; `accounts.reset` (**Deleting UniHub's copy of an account's mail**, **Die Kopie der E-Mails eines Kontos in UniHub löschen**) greys the bin icon and the button; either forbidden greys **Remove the account with its mail**. Changing a rule deletes nothing.
- **More:** [Mail modes](../MAIL_MODES.md) · [Data recovery](../DATA_RECOVERY.md)
