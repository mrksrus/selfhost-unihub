---
id: mail-smime
section: mail
title-user: Sign an email or protect it on its way to the recipient
title-admin: S/MIME: signing and encryption
search: digital signature, PKCS12, secure email, confidential, padlock, PGP, GPG, proof of sender, digital ID
---

## user

For both you need a certificate file (.p12 or .pfx) for your email address. Your administrator may already have installed one for you.

**Add your certificate**

1. Open **Settings** and choose **Mail and rules**.
2. Under **Signing and encryption (S/MIME)**, press **Add certificate** for the account.
3. Choose the **Certificate file (.p12 or .pfx)** and enter **The file's password**.
4. Press **Install**.

The notice **Certificate installed** appears. To sign every new email, turn on **Sign new messages by default**.

Keep the file. If you press **Remove…** later, emails that arrive afterwards and need this certificate cannot be opened.

**Sign or protect one email**

1. Write your email and press the shield icon (**Security**).

![In the menu below the shield, Sign this message is on and Encrypt this message is off.](img:mail-smime-security)

2. Turn on **Sign this message**. Recipients can then check that it comes from your address and that its text and attachments were not changed. The signature does not cover the subject.
3. Turn on **Encrypt this message**. Nobody can read the email on its way to the recipients. UniHub keeps its own copy readable: whoever runs UniHub, or has a backup and its key, can read it.

Step 3 needs a certificate for every recipient. UniHub takes it from an email of theirs that shows **Signed**. If one is missing, choose **Send signed, not encrypted**: the email then goes to all recipients without the protection of step 3.

### If it does not work

- No shield icon: the account under **From** has no certificate.
- The file is refused: the red text in the window says why.

Related: [Check whether an email is signed](help:mail-smime-received) · [Add a signature to your emails](help:mail-signature)

## admin

Each person: Settings › Mail and rules › **Signing and encryption (S/MIME)**. For many accounts at once and for trust, see [S/MIME certificates and trusted issuers](help:mail-smime-certificates).

### How it works

- An account signs with a certificate that names its address. The same certificate opens mail that was encrypted for it.
- The composer's shield icon (tooltip "Security: this message is …") shows only while the From account has a certificate.
- **Sign new messages by default** is a switch per account, off by default.
- A message that is to be signed is never sent unsigned. An encrypted message is always signed. A reply to or a forward of encrypted mail starts encrypted.
- To encrypt, the server needs a certificate for every recipient. It learns one from received mail whose signature is confirmed ("Signed": a public CA or a trusted issuer). Learned certificates serve the whole organisation.
- Received mail is checked at import, in both modes. Encrypted mail is decrypted then and stored readable, so search and previews work. Anyone who can read the database or a backup can read it.
- Keys are stored encrypted with the server's `ENCRYPTION_KEY`. Disconnecting an account keeps them; removing the account with its mail deletes them.
- A person removes only a certificate they installed. Its key is deleted at once: mail encrypted for it that arrives later cannot be opened.

### Limits

- Experimental: not yet tested against Outlook, Thunderbird or a real organisation's certificates.
- Revocation is not checked. A revoked certificate still shows "Signed" until it expires.
- The subject and the other header lines are not part of a signature.
- Encrypted mail cannot have Bcc recipients.

### When it fails

- "Not sent: it cannot be encrypted for everyone" with "No certificate to encrypt to for <addresses>.": the notice offers **Send signed, not encrypted**.
- "This account has no valid certificate to sign with."
- "OpenSSL is not available on this server, so the message was not signed or sent."
- "The message could not be signed, so it was not sent." or "The message could not be encrypted, so it was not sent."
- Installing a file, in red in the dialog: "The password does not open this file.", "This is not a .p12 or .pfx file.", "The file holds no private key for its certificate.", "The file is larger than 64 kB.", "This certificate has expired.", "The certificate does not name this account's address.", "This certificate is already installed."
- "An administrator installed this certificate; an administrator removes it."
