---
id: start-sign-in
section: start
title-user: Sign in and sign out
title-admin: Sign-in, sessions and sign-up
search: log in, login, log on, log out, logout, log off, session, stay signed in, remember me, kicked out, keeps logging me out, logged out again, expired, timeout, sign up, register, registration, new account, Google login, sign in with Google, single sign-on, SSO, sign out everywhere, log out all devices, pending approval, disabled account, locked out, can't sign in
---

## user

1. Open UniHub. The sign-in page appears.
2. Enter your **Email** and **Password**.
3. Press **Sign in**.
4. If UniHub asks for an **Authentication code**, enter the 6-digit code from your authenticator app. Then press **Verify and sign in**.

UniHub opens. A browser where you do not open UniHub for 3 weeks is signed out. Your administrator can set a shorter time.

**Sign out**

On a computer, press your name at the bottom left and choose **Sign out**. On a phone, open **More** and press **Sign out** at the bottom.

![The account menu beside your name at the bottom left shows Sign out.](img:start-sign-in-menu)

That signs out this device only. No button signs out every device at once; changing your password does.

Signing out also empties Chat on this device. When you sign in again, Chat asks for your chat passphrase or an approval.

UniHub has no sign-in with a Google account. You sign in with your email and password.

### If it does not work

- **Invalid email or password. Please try again.**: check both. If your administrator sent you a setup link, open that link first.
- **Your account is not active. Ask an administrator.**: your new account is not activated yet, or it was deactivated. Your administrator can activate it.
- **Too many attempts. Try again in … seconds.**: wait that long, then sign in again.

Related: [Change your password, or replace one you forgot](help:account-password) · [Start with a setup link or a first password](help:start-first-sign-in) · [Check where you are signed in](help:account-devices)

## admin

Sign-in is email and password, plus a TOTP code or an unused recovery code where two-factor authentication is on. To end every session of a person: Admin › People › the person › **Sign out all**.

### How it works

- A sign-in is a database session. It lasts 21 days from last use and is renewed at most once a day. The Android app's notification connection and contact sync count as use, so the app stays signed in while either is on.
- The rule **Longest time signed in** (No limit, 30 days, 14 days, 7 days or 1 day) counts from the sign-in and applies on top of the 21 days. An existing session already over the limit ends at its next request. The person reads, for example, "You sign in again at least every 30 days, as your administrator set."
- Cookies are HttpOnly. The browser keeps no password.
- **Sign out** ends that device's session only. It removes from the browser the offline copy, the app-lock PIN, Chat's messages and history key, and the device's notifications. Recordings not uploaded yet stay. A session that ends any other way empties Chat there too; after the next sign-in Chat asks for the passphrase or an approval.
- Without a connection **Sign out** works too: the browser stays signed out, also after a reload, and ends the session on the server as soon as UniHub is open there with a connection. In the apps, contacts, notifications and widgets stop at once too. Until then the session still shows under Devices.
- A person has no "sign out everywhere" button. **Change password** and a password reset by mail end every session, the current one included. Turning two-factor authentication on or off ends every other one. One other device: Settings › Security and devices › Devices › **Sign out**.
- Two days before an unused session ends, a device with notifications gets "Notifications will stop soon". In a browser with notifications on, Settings › Notifications shows "Signed in here until <date, time>. Opening UniHub extends this."
- Who may create an account: [Sign-ups and approval](help:admin-sign-ups).

### Limits

- No single sign-on and no "Sign in with Google" for UniHub itself. That button exists only in Mail, to connect a Gmail mailbox.
- 10 password checks per account in 10 minutes; 60 public requests per minute per address.

### When it fails

The toast reads "Sign in failed" (after the password) or "Verification failed" (after the code), with one of these:

- "Invalid email or password. Please try again.": wrong email or password. The API answers with the code `INVALID_CREDENTIALS`. A person added with a setup link who has not set a password yet gets the same text.
- "Your account is not active. Ask an administrator.": the account waits for approval, or it is deactivated.
- "Too many attempts. Try again in <n> seconds.": the limit above.
- "Database connection error. Please try again.": the API could not reach the database.
- "Invalid authentication code": a wrong two-factor code, or the same 6 digits a second time.
- "UniHub cannot check your sign-in right now. Try again in a moment." (503 `SESSION_CHECK_FAILED`), also while signed in: the session check could not reach the database. Nobody is signed out by it.
