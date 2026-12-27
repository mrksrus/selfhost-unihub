---
id: mail-smime-certificates
section: mail
title-admin: S/MIME certificates and trusted issuers
search: bulk import, roll out, certificate authority, root certificate, company certificate, PKI, issuer unknown, digital signature, encryption
---

## user

Only an administrator installs certificates for other people and decides which issuers count. Ask yours. For your own certificate, see [Sign an email or protect it on its way to the recipient](help:mail-smime).

## admin

Admin › Server settings › Mail security › **S/MIME certificates** › **Open**. It needs the `users.manage` permission; the mail servers and the issuers also need `server.settings`. Every change asks for your password and writes a security-log entry.

1. Under **Organisation mail servers**, enter the host names, one per line (at most 50), and press **Save…**.
2. Under **Install certificates**, press **Choose files…** and pick up to 50 .p12 or .pfx files.
3. Enter the **Password for all files**.
4. Decide on **Sign new messages by default on these accounts** (on by default).
5. Tick **Also install expired certificates** to open older encrypted mail. They never sign.
6. Press **Install…**. **Result** lists every file; **Try again…** takes a file that has another password.

### How it works

- A file installs by itself only when all three hold: the certificate names the account's login, the account has signed in to its server since it was added or restored, and its IMAP host is on the organisation's list.
- Every other match waits under **Address not confirmed** for **Install for selected…**.
- **Installed certificates** lists them; **Remove selected…** removes them. A person cannot remove a certificate an administrator installed.
- **Trusted issuers**: a signature counts as confirmed when a trusted issuer vouches for the sender's certificate. The public authorities the server already knows need no entry. Add your organisation's own or a partner's, at most 50 CA certificates.
- An unknown issuer of installed certificates is offered with **Trust this issuer…**.
- The server learns other people's certificates, for encrypting to them, from signed mail whose issuer is trusted.

### Limits

- S/MIME is experimental: not yet tested against Outlook, Thunderbird or a real organisation's certificates.
- Revocation is not checked.

### When it fails

- A person sees "Signed, sender not confirmed" with "This server does not know the issuer, <issuer>. An administrator can trust it under Server settings, S/MIME certificates.": add the issuer's CA certificate under **Trusted issuers**.
- A file stays under **Address not confirmed**: one of the three conditions above does not hold.
