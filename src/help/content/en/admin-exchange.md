---
id: admin-exchange
section: admin
title-admin: Exchange on-premises
search: on premise, own Exchange, local Exchange, Outlook Web Access, OWA, Exchange Web Services, internal mail server, private IP, self-signed, own CA, company certificate authority, root certificate, certificate error, Active Directory
---

## user

If your organisation's Exchange mailbox does not connect, ask your administrator.

## admin

There is nothing to set up in UniHub for Exchange on-premises. Each person connects their own mailbox: [Mail accounts: adding, modes and sign-in](help:mail-add-account). Two cases need a value in the environment, and the Exchange server has to offer EWS.

**In UniHub's environment**

- The server is on a private address: put its host name into `TRUSTED_MAIL_HOSTS` in the Compose YAML; in `.env` alone it does nothing.
- Its certificate comes from your organisation's own authority: mount a PEM file into the container and point `NODE_EXTRA_CA_CERTS` at it.

Recreate the container afterwards (`docker compose up -d`). A plain container restart does not apply an edited value.

**On the Exchange server**

- EWS at `/EWS/Exchange.asmx`, over HTTPS.
- Basic or Windows (NTLM) authentication.
- EWS allowed for the mailbox. UniHub's requests carry the User-Agent `UniHub/<version>`.

### Limits

- Calendars have no "trust this certificate" for a single account. Only `NODE_EXTRA_CA_CERTS` makes a certificate of your own authority count.
- Microsoft 365 is set up differently: [Microsoft 365 sign-in for mailboxes](help:admin-microsoft-365).
