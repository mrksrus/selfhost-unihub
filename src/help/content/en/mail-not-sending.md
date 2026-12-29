---
id: mail-not-sending
section: mail
title-user: Find out why an email does not send
title-admin: Send failures
search: outgoing, stuck, hangs, error, undelivered, bounce, cannot send, won't send, sent twice, duplicate, double, SMTP AUTH, relay, queue, waiting to send
---

## user

UniHub has no outbox. An email leaves when you press **Send**, or after the **Send delay** if you set one. A notice tells you if it did not.

- **Failed to send email**: the email did not go out and stays open.
- **The email may have been sent**: look in **Sent**, or ask a recipient. Send it again only if it did not arrive, or it can go out twice.
- **Still sending**: wait a moment, then look in **Sent**.
- **No answer from UniHub yet**: the connection broke. Press **Send** again when it is back. The email goes out only once.
- **This message is no longer in Drafts**: it was sent or deleted meanwhile, for example on another device. Look in **Sent** first. What you wrote is still open, as a new message: press **Send** again only if the email did not go out.

**The line under "Failed to send email"**

- **Mail account is inactive or disconnected** or **No password configured for this account**: open **Mail** and press the account's pencil. Enter the password and press **Save Changes**, or press **Sign in again** if it shows.
- It only repeats **Failed to send email**: your email service refused the email or did not answer. Check the addresses and try again. See [Find out why email does not arrive](help:mail-not-arriving).
- It starts with **Microsoft refused sending** or **Google refused sending**: something has to be switched on at Microsoft or Google. Show the whole message to whoever looks after those accounts.

**An email you planned for later**

It waits in **Drafts** until its time. If it says **Not sent** there, the reason stands below. For that and for **May have been sent: check Sent**, see [Send an email later](help:mail-send-later).

### If it does not work

- **Not sent: it cannot be encrypted for everyone**: see [Sign an email or protect it on its way to the recipient](help:mail-smime).
- Sent, but your other mail apps do not show it: see [Write and send an email](help:mail-write).

Related: [Stop an email after pressing Send](help:mail-stop-sending) · [Find out why email does not arrive](help:mail-not-arriving)

## admin

A send is one request to the server. There is no outbox; only a scheduled or delayed send waits. See [Send later and Send delay](help:mail-send-later).

### How it works

- UniHub sends through the account's SMTP server, with the same host and TLS checks as the account. The From name is the account's Display Name.
- SMTP delivery and saving the Sent copy are separate. A failed copy never causes a second send.
- UniHub keeps its own Sent copy and never writes to the provider's Sent or Drafts folder. A provider that files sent mail itself (Gmail, Microsoft 365) has its own copy. Other providers' Sent folders do not get mail sent from UniHub.
- Sending goes on while Mail's **Background work** is off.

### When it fails

- "Failed to send email" (8 s) with "Mail account is inactive or disconnected" or "No password configured for this account": the person reconnects the account in its edit dialog.
- "Failed to send email" with the same text under it: the mail server refused the message or could not be reached. Its answer is not shown, because it can name recipients.
- "Failed to send email" with "Microsoft refused sending from this mailbox. "Authenticated SMTP" has to be switched on for it at Microsoft (Microsoft 365 admin center, Mail, Manage email apps)."
- "Failed to send email" with "Google refused sending from this mailbox. In an organisation, IMAP and SMTP have to be allowed for it."
- "The email may have been sent" (20 s, with **Send again**) and "The connection to the mail server was lost after the message was handed over, so it may have been sent. Check Sent, or ask a recipient, before sending it again."
- The same notice with "This message was already sent, or may have been, with different content. Check Sent before sending again."
- "Still sending" with "This message is still being sent. Wait a moment, then check Sent."
- "Not sent" with "The message was closed before it was sent."
- "No answer from UniHub yet" (20 s): the answer to **Send** or **Send later** was lost on the way. The app asks the server again when the connection returns or the person presses **Send**, and then says what became of the message: sent, scheduled or still a draft.
- "This message is no longer in Drafts": it was sent, deleted or replaced elsewhere meanwhile. The text stays open and goes on as a new message; files stored only with the old draft are named and are gone.
- "The draft was changed elsewhere": another window or device saved it meanwhile. Nothing was sent or overwritten; the text goes on as a new message beside that draft.
- Before sending: "Please select an account", "Add at least one recipient", "Please enter a message or add an attachment".
- Delivery worked but the Sent copy failed: the server answers "Message sent, but the local Sent copy failed. Do not resend the message." The app shows only "✓ Email sent successfully".
- Signed or encrypted mail: see [S/MIME: signing and encryption](help:mail-smime).
