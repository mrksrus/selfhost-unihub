---
id: mail-email-links
section: mail
title-user: Choose what opens when you press an email address
title-admin: Email links (mailto)
search: mailto, default mail app, default email program, email handler, open with, Outlook opens, Apple Mail opens, Thunderbird, Gmail opens, wrong app opens, click address, compose from link, contact link, protocol handler, nothing happens when I click an address
---

## user

Press an email address in **Contacts**, in an email or in **Chat**. A new email opens in UniHub with the address filled in. Nothing is sent by itself.

**Open your device's email app instead**

1. Open **Settings** and choose **Mail and rules**.
2. Under **Writing**, find **Email addresses** and choose **Open the device mail app**.

To go back, choose **Write in UniHub**.

**Email addresses on other websites**

1. In a browser, open **Settings** and choose **Mail and rules**.
2. Beside **Email links on other websites**, press **Use UniHub**.
3. Agree when the browser asks.

An email address on another website now opens a new email in UniHub. If you are signed out, you sign in first.

On an Android phone, the UniHub app can do this for the whole phone. UniHub cannot be the email app of an iPhone.

### If it does not work

- Your device's email app opens although **Write in UniHub** is chosen: add an email account in UniHub, or turn **Mail** on.
- **This browser cannot open email links from other websites in UniHub.**: Safari cannot do this, and nor can any browser on an iPhone or iPad. On a computer, use Chrome, Edge or Firefox.
- No **Email links on other websites**: you are in the Android or iPhone app.

Related: [Get the UniHub app on your Android phone](help:apps-android) · [Write and send an email](help:mail-write) · [Find a contact, call them or write to them](help:contacts-find-call)

## admin

Settings › Mail and rules › Writing › **Email addresses** is each person's own setting: **Write in UniHub** (the default since 0.47.2) or **Open the device mail app** (the default before).

### How it works

- It applies to an address in Contacts, to a `mailto:` link inside a message, and to addresses and `mailto:` links in Chat, where both are made clickable.
- A `mailto:` link inside a message opens UniHub's composer page; in the Android and iPhone apps it opens in the app itself.
- Without the Mail module, or without a mail account, a link always opens the device's mail app.
- Other websites: the row **Email links on other websites** with **Use UniHub** asks the browser to make UniHub its email app. The installed web app declares a `mailto` handler in Chromium browsers.
- Signed out, the person signs in first; then the composer opens.

### Limits

- Safari has no such feature, and nor has any browser on an iPhone or iPad. The row then says "This browser cannot open email links from other websites in UniHub."
- The row is not shown in the Android and iPhone apps.
- The Android app is the phone's email app once the person chooses UniHub with **Always** at the first link: [The Android app: download, signing and updates](help:apps-android).
- The iPhone app cannot be the phone's email app: email links in other apps open the email app set on the iPhone.

### When it fails

- "UniHub could not become this browser’s email app": the browser refused the registration, and its reason stands under the message. A person who only declined the browser's question sees no message and can press **Use UniHub** again.
