---
id: account-two-factor
section: account
title-user: Set up two-factor authentication
title-admin: Two-factor authentication
search: 2FA, MFA, two-step, 2-step verification, second factor, multi-factor, passkey, security key, YubiKey, Google Authenticator, Microsoft Authenticator, Aegis, Authy, OTP, TOTP, one-time code, one-time password, six digits, QR code, backup codes, security code, SMS code, verification code, safer login, protect account
---

## user

With two-factor authentication, signing in takes your password and a code from an app on your phone.

1. Install an authenticator app on your phone.
2. Open **Settings** and choose **Security and devices**.
3. Beside **Two-factor authentication**, press **Set up**.
4. Scan the code with the authenticator app. On the phone itself, press **Open in authenticator app** instead.

![The setup window shows the QR code on the left and Open in authenticator app on the right.](img:account-two-factor-scan)

5. Enter your **Current password** and the 6-digit **Authenticator code** from the app.
6. Press **Turn on**.
7. Save the ten recovery codes somewhere safe, then press **Done**. UniHub does not show them again.

Your other devices are signed out. From now on UniHub asks for an **Authentication code** after your password.

A recovery code signs you in once when you do not have your phone. **New recovery codes** asks for a code from the app and replaces the old ones.

To stop using two-factor authentication, press **Turn off**. Enter your password and a code, then press **Turn off** again.

### If it does not work

- **Invalid authentication code**: wait for the app's next code. Each code works once.
- **Turn off** is grey: your administrator requires two-factor authentication.
- **Set up two-factor authentication to continue**: the time your administrator gave has ended. Install an authenticator app. In UniHub, press **Set up two-factor authentication** and go on from step 4.

Related: [Sign in without your authenticator app](help:account-two-factor-lost-phone) · [Check where you are signed in](help:account-devices)

## admin

To require it: Admin › Policies › Sign-in › **Two-factor authentication**, set to **Required**, for Everyone or a group. To help someone who is locked out, see [Reset a person's two-factor authentication](help:account-two-factor-lost-phone).

### How it works

- TOTP: 6-digit codes from any authenticator app. The secret is stored encrypted with `ENCRYPTION_KEY`; the QR code is drawn in the browser. A code works once.
- Ten recovery codes per set, stored as hashes. Each signs in once, in the same field as the code. **New recovery codes** asks for an authenticator code and ends the unused old ones.
- Turning it on or off signs out every other device of the person.
- Everyone without it sees the strip "Two-factor authentication is off" with **Set up** in Settings.
- Under the rule a person has 7 days from the first time it applies to them; a reset starts 7 new days, leaving and rejoining a group does not. During them a bar says "Your administrator requires two-factor authentication." with **Set up now**.
- After the 7 days the server answers only set-up, sign-out, settings and background work (403 `TWO_FACTOR_REQUIRED`), administrators included. The app shows "Set up two-factor authentication to continue" with **Sign out**.
- While the rule applies, **Turn off** is greyed and the server refuses it, also with a recovery code. A person who lost their phone then needs **Reset 2FA**.
- A password reset by mail leaves two-factor authentication alone.

### Limits

- 10 second-factor checks per account in 10 minutes.

### When it fails

- "Invalid authentication code": a wrong code, or the same 6 digits a second time.
- "Authenticator codes cannot be checked because the server encryption key changed. Turn two-factor authentication off with a recovery code and set it up again.": `ENCRYPTION_KEY` changed without the old key. **New recovery codes** is not offered then.
