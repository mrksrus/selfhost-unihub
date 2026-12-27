---
id: account-two-factor-lost-phone
section: account
title-user: Sign in without your authenticator app
title-admin: Reset a person's two-factor authentication
search: lost phone, lost mobile, stolen phone, broken phone, changed phone, phone reset, deleted the app, no code, codes not working, 2FA, two-step, locked out, can't sign in, backup code, reset 2FA, Google Authenticator, move authenticator, transfer authenticator, replacement handset, TOTP, OTP
---

## user

1. On the sign-in page, enter your **Email** and **Password**.
2. Press **Sign in**.
3. Under **Authentication code**, enter one of your recovery codes.
4. Press **Verify and sign in**.

You are signed in. The notice **Recovery code used** says how many codes you have left.

**No recovery code left, or Turn off is grey?**

Ask your administrator to reset your two-factor authentication. After the reset, sign in with your password alone.

**Set it up on your new phone**

1. Open **Settings** and choose **Security and devices**.
2. If **Two-factor authentication** is still on, press **Turn off**. Enter your password and a second recovery code, then press **Turn off** again.
3. Press **Set up**. With an authenticator app on your new phone, go on from step 4 of [Set up two-factor authentication](help:account-two-factor).

### If it does not work

- **Invalid authentication code**: check the recovery code, or enter another one. Each works once.
- **Set up two-factor authentication to continue** fills the screen: press **Set up two-factor authentication** there and go on from step 4 of [Set up two-factor authentication](help:account-two-factor).

Related: [Change your password, or replace one you forgot](help:account-password)

## admin

Check first that the request really comes from the person. Then: Admin › People › the person › **Reset 2FA**, enter **Your password** and press **Reset 2FA**. It is for someone who has lost the authenticator app and cannot turn two-factor authentication off alone: too few recovery codes, or a rule requires it.

### How it works

- **Reset 2FA** turns two-factor authentication off and signs the person out everywhere. They sign in with their password and can set it up again.
- Signed out and without the app, a person needs two unused recovery codes to change phones alone: one in the **Authentication code** field to sign in, one to turn two-factor authentication off. With fewer they need **Reset 2FA**.
- A password reset by mail leaves two-factor authentication alone, so it does not help here.
- Under the rule **Two-factor authentication** › **Required**, the server refuses turning it off, also with a recovery code. The person then needs **Reset 2FA** even with recovery codes left.
- A reset gives the person 7 new days under that rule, counted from their next sign-in. After them they can only set it up or sign out.
- Only the owner resets another administrator's. Nobody resets the owner's or their own: one's own is turned off in Settings.
