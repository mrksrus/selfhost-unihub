---
id: account-devices
section: account
title-user: Check where you are signed in
title-admin: Devices and sign-in alerts
search: sessions, active sessions, logged in devices, log out other devices, remote logout, lost phone, stolen laptop, old phone, sold phone, suspicious login, strange login, unknown device, unknown location, IP address, hacked, compromised, someone else, was it you, login history, last login, security alert, account takeover, revoke access
---

## user

**A sign-in was not you**

1. Open **Settings** and choose **Security and devices**.
2. Under **Recent sign-ins**, find the sign-in and press **That wasn't me**.

![Recent sign-ins, with That wasn't me beside a sign-in from another device.](img:account-devices-recent)

3. Press **Sign it out**.
4. Choose a new password in the window that opens.

That device is signed out at once, and your administrators are told. The new password signs out every device, so sign in again.

**A device you lost or no longer use**

1. Open **Settings** and choose **Security and devices**.
2. Under **Devices**, press **Sign out** beside the device.
3. Press **Sign out** again to confirm.

The notice **Device signed out** appears. The device gets no more notifications. Its offline copy is removed the next time it opens UniHub.

If you do not recognise a device, sign it out and then change your password.

Signing a device out also empties Chat on it. After the next sign-in there, Chat asks for your chat passphrase or an approval.

UniHub can warn you with **New sign-in to your account**. **Look** takes you to this page.

### If it does not work

- No **That wasn't me** beside a sign-in: it is this device, or that device is signed out already.
- **No other device is signed in.**: only this device is. Its own **Sign out** is under your name, or in **More** on a phone.

Related: [Change your password, or replace one you forgot](help:account-password) · [Set up two-factor authentication](help:account-two-factor) · [Use Chat on a new phone or browser](help:chat-new-device)

## admin

A person's devices are on Admin › People › the person; **Sign out all** ends every session of theirs. People are told of a new sign-in only while the security checks are on (Admin › Security).

### How it works

- A device is a browser profile, an installed web app, or an Android or iPhone app installation. Each has its own sessions, push channel, app lock and offline copy.
- Settings › Security and devices › **Devices** shows for each device its last use, the day it signed in, its app lock, its notifications and the badges "This device", "Chat" or "Waiting for Chat". **Sign out** ends it at once. Its offline copy and app lock are removed the next time it opens UniHub. A Chat device also leaves the person's chats. Its chat store is deleted, as with any ended session; after the next sign-in it needs the chat passphrase or an approval again.
- **Recent sign-ins** lists the last 20 sign-ins and failed attempts ("Failed sign-in: wrong password", "Failed sign-in: wrong two-factor code", "Too many sign-in attempts"), with the badges "New device" and "New network".
- **That wasn't me** signs that device out, opens **Change password**, notifies the administrators ("Security: a sign-in was reported") and makes the finding **Reported by the person: “That wasn't me”** under Admin › Security › Review.
- "New sign-in to your account" needs a new device on a network that is neither known for the person nor marked **Allowed**. One of two checks must also match. **New device**: the check is on, the device is not the person's first, and no instance restore was in the last 7 days. **Failed sign-ins**: the check is on, and 5 or more failed attempts came in the 30 minutes before. The alert shows in the bell until the person opens Security and devices. UniHub keeps it for 7 days.
- An administrator signing out a person's devices is logged as `admin.device_removed` or `admin.devices_ended`.
- **Your activity** shows only while the Activity log is on, or while old entries remain.

### Limits

- With the security checks off, nothing is flagged automatically and nobody is told of a new sign-in. **That wasn't me** still makes a finding under Admin › Security › Review.
- **That wasn't me** is offered only for a sign-in whose device is still signed in and is not the one in use.
- A device without a session that was last used more than 30 days ago is removed by the hourly cleanup.
