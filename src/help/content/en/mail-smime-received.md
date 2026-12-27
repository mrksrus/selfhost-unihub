---
id: mail-smime-received
section: mail
title-user: Check whether an email is signed
search: genuine, real sender, fake, forged, spoofed, phishing, verified, green, padlock, cannot open, unreadable, S/MIME, smime.p7s, digital signature, encryption, tampered
---

## user

Open the email and look under its sender and date:

- **Signed**: the email was not changed after it was signed, and the certificate belongs to the sender's address. The subject is not covered.
- **Signed, sender not confirmed**: UniHub could not confirm who sent it. Press the words to read why.
- **Signature invalid**: the email was changed after it was signed, or the signature is damaged.
- **Signature not checked**: UniHub could not check the signature.
- **Not signed. Earlier mail from this address was signed.**: "earlier" means the last 90 days.
- A lock and **Encrypted**: only the recipients could read the email on its way.

Press **Signed** to see **Signed by**, **Issued by** and **Valid until**.

![Signed is expanded to show Signed by, Issued by and Valid until.](img:mail-smime-received-details)

### If it does not work

- **Encrypted for a certificate that is not installed on this account.**: add it under **Certificates in Settings**. See [Sign an email or protect it on its way to the recipient](help:mail-smime).
- **This server does not know the issuer**: ask your administrator to trust the issuer.

Related: [Sign an email or protect it on its way to the recipient](help:mail-smime) · [Show the pictures in an email](help:mail-pictures-links)
