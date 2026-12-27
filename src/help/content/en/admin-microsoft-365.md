---
id: admin-microsoft-365
section: admin
title-admin: Microsoft 365 sign-in for mailboxes
search: O365, Azure, Azure AD, Entra ID, OAuth, modern authentication, Microsoft login, callback URL, reply URL, API permissions, scopes, SMTP AUTH disabled, Hotmail, redirect mismatch
---

## user

If **Microsoft 365 (sign in with Microsoft)** is not set up, ask your administrator to set it up.

## admin

People connect a Microsoft 365 mailbox and its calendar by signing in at Microsoft. UniHub needs an app registration in your organisation's Microsoft Entra admin center for that.

**In UniHub, first**

1. Open UniHub at the HTTPS address people use, one from `ALLOWED_ORIGINS`.
2. Admin › Server settings › Mail providers › Microsoft 365 › **Set up** (later **Open**). If several addresses are offered, choose one under **UniHub's address**.
3. Press **Copy** under **Redirect address**.

**At Microsoft**

1. Sign in to the Entra admin center as Cloud Application Administrator, Application Administrator or Global Administrator.
2. Under App registrations, create a new registration. Add the platform **Web** with the copied address as redirect URI.
3. Create a client secret (at most 24 months) and copy its **Value** at once: Microsoft shows it only once.
4. Add the delegated permissions. Microsoft Graph: `offline_access`, `openid`, `profile`, `Calendars.ReadWrite`, `Calendars.ReadWrite.Shared`. Office 365 Exchange Online: `IMAP.AccessAsUser.All`, `SMTP.Send`. Then grant admin consent.
5. In the Microsoft 365 admin center, tick **IMAP** and **Authenticated SMTP** for each mailbox. Security defaults may block SMTP AUTH.

**Back in UniHub**

1. Enter **Application (client) ID** and **Directory (tenant) ID**, both from the registration's Overview, the **Client secret** and its date under **Secret expires on**.
2. Set **Who may sign in** to the registration's "Supported account types".

![Who may sign in with its list open: This organisation only, Any organisation, and Any organisation and private Microsoft accounts.](img:admin-microsoft-365-who)

3. Press **Save…**, enter **Your password** and press **Save registration**.
4. Press **Test**. It proves the client ID, secret and tenant ID. The first sign-in proves the redirect address.

Later changes: [Microsoft 365: client secret, test and removal](help:admin-microsoft-365-secret).

### Limits

- The page says: "Experimental: this connection has not been tested against a real Microsoft organisation yet."
- Not supported: private outlook.com accounts (the third choice under **Who may sign in** allows them, untested), shared mailboxes, national clouds, a certificate in place of a secret.

### When it fails

- "Microsoft only sends people back to an HTTPS address. …": UniHub was not opened as in the first step. Nothing can be saved until it is.
- `AADSTS50011` at Microsoft: the redirect URI at Microsoft is not exactly the **Redirect address**.
- `AADSTS50194`, `AADSTS50020`, `AADSTS700016` or "Need admin approval" at Microsoft: see "Messages and what they mean" in docs/MICROSOFT_365_SETUP.md. The page links it as **The steps at Microsoft**.
