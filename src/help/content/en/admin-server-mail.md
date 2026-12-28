---
id: admin-server-mail
section: admin
title-admin: Server mail: the mail UniHub itself sends
search: SMTP, SMTP server, outgoing mail, system mail, mail relay, smarthost, from address, no-reply, noreply, invitation email, welcome email, password reset email, forgot password missing, notification email, email alerts, mail not delivered, self-signed certificate, port 25
---

## user

An administrator sets up the emails UniHub itself sends, such as a setup link. Ask yours if one does not arrive.

## admin

Admin › Server settings › Mail from UniHub › Server mail › **Set up** (later **Open**). Only the owner saves and removes; every administrator can send the test mail.

1. Open UniHub over HTTPS at an address from `ALLOWED_ORIGINS`.
2. Under **Mail server**, enter **Host** and choose **Security**: TLS (usually port 465) or STARTTLS (usually port 587).
3. Enter **User name** and **Password**. Leave both empty for a relay that takes mail without a sign-in.
4. Under **What the mails say**, enter **Sender address**, an address this mail server may send from, and **Organisation's name** (at most 80 characters).
5. With several addresses, choose **UniHub's address in the links**.
6. Press **Save…**, enter **Your password** and press **Save server mail**.
7. Under **Status**, press **Send a test mail**. It goes to your own address.

### How it works

- UniHub sends plain text, only to a stored sign-in address: the invitation with a setup link, the password reset link (works once, for 60 minutes), "Your UniHub password was changed" and the test mail. Each goes out in the person's language: their own choice; with **Same as this device**, the language a device of theirs last used; before any device was seen, the default language.
- It sends no alerts. Security findings and an expiring or refused client secret reach administrators in the bell and as notifications; "No backup for more than two days" shows in the bell, a single failed run only on Admin › Backups.
- A reset link also needs the rule **Resetting a forgotten password by email** (Admin › Policies › Sign-in), off by default.
- Without server mail, **Also send the link by email** is greyed, the sign-in page has no **Forgot password?**, and only an administrator resets a password.
- UniHub connects encrypted or not at all. At most 6 mails an hour go to one address.
- The password is stored encrypted and never shown again; leave the field empty to keep it.

### When it fails

The Server mail row reads "The last mail was not sent. <reason>" until the next mail goes out.

- "The mail server is not allowed.": a server on a private address needs its name in `TRUSTED_MAIL_HOSTS`, set in the Compose YAML (not `.env`).
- "The mail server's certificate could not be verified.": compare the SHA-256 fingerprint under **Status** with your mail server's, then press **Trust this certificate…** (owner only). UniHub stops sending when the server shows another certificate that cannot be verified.
- "The mail server could not be reached.": no answer within 15 seconds.
