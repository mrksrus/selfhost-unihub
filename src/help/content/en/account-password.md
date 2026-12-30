---
id: account-password
section: account
title-user: Change your password, or replace one you forgot
title-admin: Passwords and resets
search: reset password, lost password, password recovery, recover account, locked out, can't sign in, cannot log in, password rules, password length, minimum length, too short, passcode, forgot login, no reset email, reset link expired, sign out everywhere
---

## user

**You forgot your password**

1. On the sign-in page, press **Forgot password?**.
2. Enter your **Email** and press **Send reset link**.
3. Open the link in the email that arrives. It works once, for 60 minutes.
4. Enter a **New password**, and the same under **New password again**.
5. Press **Change password**.

Sign in with the new password. Every device that was signed in is signed out. Chat then asks for your chat passphrase.

If the sign-in page has no **Forgot password?**, ask your administrator to set a new password for you.

**You know your password**

1. Open **Settings** and choose **Security and devices**.
2. Press **Change password**.
3. Enter your **Current password**, a **New password**, and the same under **New password again**.
4. Press **Change password**.

Every device is signed out, this one too. The sign-in page opens and says **Password changed**. Sign in again with the new password. Chat then asks for your chat passphrase.

### If it does not work

- No email arrives: check that you entered the address you sign in with. Then ask your administrator.
- **This reset link does not work**: it was used already, replaced by a newer one, or has expired. Press **Forgot password?** again.
- **Could not change the password**: read the reason shown with it, for example a wrong current password.

Related: [Sign in and sign out](help:start-sign-in) · [Check where you are signed in](help:account-devices)

## admin

A person cannot sign in and has no **Forgot password?**: Admin › People › the person › **Set a new password** (**Set a password** for someone not set up yet). Enter the password and your own, then **Set password**. The person is signed out everywhere and signs in with the password you tell them. Chat then asks them for their chat passphrase.

### How it works

- **Forgot password?** shows on the sign-in page only when server mail is set up and the rule **Resetting a forgotten password by email** (Admin › Policies › Sign-in) allows it for Everyone. By default the rule forbids it. A group's rule can forbid it again for its members: they get no mail but the same answer as everyone.
- The page answers the same for every address, so it tells nobody who has an account.
- The link carries 32 random bytes in its fragment; the server stores only a hash. It ends after 60 minutes, once used, when a newer one is asked for, or when the password is changed another way. Forbidding the reset again makes links already sent stop working.
- A reset ends every session of the person and sends a "password changed" mail. It signs nobody in. It leaves two-factor authentication, devices, the chat passphrase, the app-lock PIN and the passwords of mail and calendar accounts alone.
- **Change password** in Settings › Security and devices signs out every device, the current one included.
- Every session that ends empties the chat store on its device. After a reset, a changed password or a password you set, Chat shows earlier messages only once the person has entered their chat passphrase.
- The rule **Shortest password** (12, 14, 16 or 20 characters) applies to passwords set from now on. Existing ones keep working.

### Limits

- 10 reset requests per hour per address; 3 reset mails per person per hour.
- A person whose only mailbox is read inside UniHub cannot read the reset mail while locked out.
- For someone not set up yet, **New setup link** works as well.

### When it fails

- "This reset link does not work": the link was used, replaced by a newer one or has expired. The person asks for a new one. If the rule forbids the reset again, a new link does not help: allow it, or use **Set a new password**.
- "Passwords need at least <n> characters, as your administrator set.": the new password is shorter than **Shortest password** asks.
