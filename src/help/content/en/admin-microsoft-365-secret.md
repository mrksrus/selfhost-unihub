---
id: admin-microsoft-365-secret
section: admin
title-admin: Microsoft 365: client secret, test and removal
search: secret expired, expiring, expiry warning, rotate, new key, 24 months, Microsoft mailboxes stopped, Outlook mail stopped, all mailboxes paused, reconnect everyone, new app registration, change tenant, Azure, Entra, Office 365
---

## user

Only an administrator can renew UniHub's sign-in at Microsoft. Ask yours if your Microsoft 365 mailbox has stopped.

## admin

Admin › Server settings › Mail providers › Microsoft 365 › **Open**.

**Enter a new client secret**

1. At Microsoft, create a new client secret in the registration and copy its **Value**.
2. In UniHub, enter it under **Client secret** and its date under **Secret expires on**.
3. Press **Save changes…**, enter **Your password** and press **Save registration**.
4. Press **Test**.

After a new secret, nobody has to sign in to their mailbox again.

### How it works

- UniHub cannot read the expiry date at Microsoft; it warns from the date you enter. Every administrator gets the notification "Microsoft 365 sign-in" 30 and 7 days before, on the day, and at most once a day while Microsoft refuses the secret.
- Without a date the page reads "No expiry date entered: UniHub cannot warn before it expires."
- If Microsoft refuses the secret or it has expired, the mailboxes stay connected but pause. They resume once you save a new secret.
- **Test** asks Microsoft for an app token with the saved client ID, secret and tenant ID.
- Another **Application (client) ID** makes everyone sign in to their connected mailbox again; their mail is kept. The save shows a yellow box and asks you to confirm.
- **Remove…**, confirmed with your password: nobody can sign in with Microsoft until a registration is entered again. Connected mailboxes keep their mail but stop syncing and sending until a registration with the same client ID is entered.
- The secret is stored encrypted and never shown again; leave the field empty to keep it.
- Save and remove are the security entries `admin.microsoft_registration_changed` and `admin.microsoft_registration_removed`.

### When it fails

- After **Test**, "Microsoft refused the client secret. Copy its Value (not its ID) again.": if Microsoft no longer shows the Value, create a new secret.
- After **Test**, "Microsoft does not know this application in this directory. Check the client ID and tenant ID.": both are on the registration's Overview at Microsoft.
- "The saved address, <address>, is no longer one of this server's. …": `ALLOWED_ORIGINS` no longer holds it. Save, and change the redirect URI at Microsoft. Connected mailboxes are not affected.
