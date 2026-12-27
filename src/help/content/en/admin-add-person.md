---
id: admin-add-person
section: admin
title-admin: Add a person
search: add user, new user, create login, invite, invitation, onboarding, staff induction, provisioning, new employee, new account, setup link, initial password, roles, reset password, forgot password, reset 2FA, deactivate, suspend, offboarding, leaver, delete user
---

## user

Only an administrator adds people. Ask yours.

## admin

Admin › People › **Add person**.

1. Enter **Email** and **Name**, and choose **Role** and **Groups**. Only the owner can choose **Administrator**.
2. Under **How they get in**, choose **Setup link** (the person chooses their own password) or **Initial password**: type it under **Their password** (at least the length the rules set) and tell the person.

![Under How they get in, Initial password is selected and the field Their password is visible.](img:admin-add-person-how)

3. With a setup link, tick **Also send the link by email** if server mail is set up.
4. Enter **Your password** and press **Add person**.
5. If you chose **Setup link** and UniHub has not mailed it, press **Copy link** now and send it to the person. UniHub does not show it again.

The account exists at once, so you can put it in groups and set up its mail before the person arrives.

### How it works

- A setup link works once, for 7 days. The server stores only a hash of it. A new link replaces the old one, and a restore of the server's backup deletes all links.
- The list shows "Invited" while a link is waiting, and "Not set up" when the person has neither a password nor a working link.
- Only the owner gives or removes administrator rights, hands over ownership, or changes another administrator's sign-in or data. Members have no administrative rights.
- A person's row menu, and their page, also have **New setup link**, **Set a password** (later **Set a new password**), **Reset 2FA**, **Make administrator** (owner only), **Deactivate** and **Delete person**.
- **Deactivate** signs the person's devices out. Their data, their groups and their role as a group's manager stay. **Delete person** removes the person and their data.
- Before either, you decide for each calendar the person shares: make it an organisation calendar, hand it to someone, or delete it; before deactivating, also leave it.
- UniHub sends at most 6 setup mails an hour to one address.

### When it fails

- "Server mail is not set up (Server settings › Server mail).": set it up, or copy the link and send it yourself.
- "The mail could not be sent.": copy the link and send it yourself.
- The person sees "This setup link does not work": the link was used, replaced, revoked or is older than 7 days. If their status is "Invited" or "Not set up", choose **New setup link** in their row menu and send only the new one. If they have a password already, use **Set a new password**.
