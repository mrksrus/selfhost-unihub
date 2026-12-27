---
id: mail-add-account
section: mail
title-user: Add an email account
title-admin: Mail accounts: adding, modes and sign-in
search: mailbox, connect email, link inbox, set up email, setup, add mailbox, Gmail, Google Workspace, GMX, Proton, Outlook, Hotmail, Office 365, Yahoo, iCloud, Exchange, IMAP, SMTP, POP3, app password, wrong password, login failed, second account, another address, several accounts, multiple inboxes, unified inbox, synchronise, synchronize, synchronisation, synchronization
---

## user

1. Open **Mail**.
2. Press **+** beside **Accounts**, or **Add mail account**. On a phone, first tap the name under the page title.

![The circled + is to the right of Accounts above All accounts.](img:mail-add-account-plus)

3. Open **Email Provider**.

![In Add Mail Account, the Email Provider list is open.](img:mail-add-account-services)

**Sign in at Google or Microsoft**

4. Choose **Gmail (sign in with Google)** or **Microsoft 365 (sign in with Microsoft)**.
5. Choose **Sync** to see the same changes in your other mail apps. An email you delete here is then deleted in those apps too.

![In the Add Mail Account window, Sync is selected under How should UniHub handle this account, with Download beside it.](img:mail-add-account-mode)

6. Press **Sign in with Google** or **Sign in with Microsoft**.
7. Sign in on the page that opens. At Google, leave mail ticked. In the Android app, finish in your phone's browser, then come back to UniHub.

**Use a password**

4. Choose your email service, or **Other (Custom IMAP/SMTP)** if it is not listed.
5. Enter your **Email Address**, **Username** (usually your email address) and **Password**. If **IMAP Server** or **SMTP Server** is empty, ask your email service what to enter there.
6. Choose **Sync** to see the same changes in your other mail apps. An email you delete here is then deleted in those apps too.
7. Press **Add Account**.

Your account appears under **Accounts**. The first emails can take a while. For another account, repeat the steps. **All accounts** shows all your mail together.

### If it does not work

- **Google sign-in is not set up on this server**: ask your administrator. Or choose **Gmail (app password)**.
- Password refused: Gmail needs an app password, and Yahoo may need one. You create it in your Google or Yahoo account.
- **+** or **Sync** is grey: your administrator does not allow it. Ask them.

Related: [Choose Download or Sync](help:mail-download-or-sync) · [Remove an email account](help:mail-remove-account)

## admin

People add their own accounts: Mail › **+** beside **Accounts** › **Add Mail Account**.

### How it works

- The provider entry only fills in host names and ports; nothing is detected from the address. **Exchange (on-premises)** and **Other (Custom IMAP/SMTP)** leave the hosts empty, with ports 993 and 587.
- UniHub tests the connection before it saves anything. A certificate it cannot verify opens **Confirm Mail Server Authenticity** with the fingerprints; an accepted fingerprint is kept for that account.
- Passwords and tokens are stored encrypted. An account that signs in at Google or Microsoft stores tokens and no password.
- The two "sign in" entries need the provider's OAuth registration under Admin › Server settings › Mail providers. A sign-in has to finish within ten minutes, in the browser that started it. The Android app opens the phone's browser for it.
- **Sync** follows the mail server and sends reads, stars, moves and deletions back to it; a deletion moves the message to the mailbox's Trash. **Download** keeps a copy of its own and leaves the emails on the server as they are, unless **Delete emails on server after download** is ticked; that deletes ten minutes after the download.
- A new account starts on Download unless a rule presets the mode. Changing the mode later asks for the account's address as confirmation.
- A password account on imap.gmail.com or outlook.office365.com can change to sign-in in its edit dialog: **Sign in with Google instead**, **Sign in with Microsoft instead**.
- **Disconnect and keep mail** keeps UniHub's copy; **Remove the account with its mail** deletes it. The mail at the provider stays either way.

### What you can set

Admin › Policies: whether people may add, remove and reset accounts, which modes are allowed, the mode of new accounts (chosen and locked for the person), and whether downloaded mail has to be deleted at the provider. A control a rule forbids is grey and shows the reason.

### Limits

- **Microsoft 365 (sign in with Microsoft)** is experimental: not yet tested against a real Microsoft organisation. The dialog says so.
- **Download** is experimental and no backup.
- No POP3. Password accounts use IMAP and SMTP.

### When it fails

- "Failed to add mail account": read the message that comes with it, then check user name, password, hosts and ports. Gmail with a password needs an app password; Yahoo may need one.
- "Google sign-in is not set up on this server.": enter the OAuth client. See [Google sign-in for mailboxes](help:admin-google-sign-in).
- The account's line says "Sign in again · edit the account": the person presses the pencil beside the account and signs in again. The mail is kept.
