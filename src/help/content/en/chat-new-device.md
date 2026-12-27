---
id: chat-new-device
section: chat
title-user: Use Chat on a new phone or browser
title-admin: Chat devices and the chat passphrase
search: passphrase, chat password, new device, new laptop, new computer, transfer chats, restore chat history, lost phone, approve device, pairing, code, security code, verification code, nine digits, verify, encryption, E2EE, old messages missing, history missing, chat empty, WhatsApp backup, recovery key, PIN
---

## user

1. Open **Chat** on the new device. It says **This device is not in Chat yet**.

![On the new device, Chat shows the Chat passphrase field and the alternative Ask for approval.](img:chat-new-device-ways)

**With your chat passphrase**

2. Enter your **Chat passphrase**. It is not your sign-in password.
3. Press **Let this device in**.

**With another device that shows your earlier messages**

2. Press **Ask for approval** on the new device. It shows a nine-digit code.
3. Look at the other device. A window says **A device asks to join your chats**.

![The window “A device asks to join your chats” shows a nine-digit code above This was not me and Approve.](img:chat-new-device-approve)

4. Press **Approve** there only if you asked for this and both devices show the same code.

Your chats and earlier messages now appear on the new device.

When you sign in to UniHub again, also on a device you used before, Chat asks for this once more.

### If it does not work

- No window on the other device: open UniHub there and unlock **Chat** if it is locked. After ten minutes, press **Ask again** on the new device.
- You did not ask, or the codes differ: press **This was not me**. If you do not know the device, choose **Sign that device out**.
- Only new messages arrive: press **Enter passphrase**, enter your chat passphrase and press **Get my earlier messages**.

Related: [I forgot my chat passphrase](help:chat-forgot-passphrase)

## admin

Only the person can let a device in or change the chat passphrase. An administrator can do neither, and cannot restore anyone's messages.

### How it works

- Chat is end-to-end encrypted with MLS. Each device has its own keys, kept in the browser's or app's storage.
- A signed-in device is waiting or joined. A waiting device gets no messages, no hints and no notifications; the server answers its chat requests with 403 `CHAT_DEVICE_WAITING`.
- The server stores the history encrypted to the person's history key. The private half of that key is on the server only in a backup that the chat passphrase protects. The passphrase has at least 12 characters and never leaves the devices.
- With the passphrase, the new device answers a challenge that only a holder of the history key can open. Approval needs another device that has the history and has Chat unlocked; the nine-digit code comes from the new device's one-time public key, and the request expires after 10 minutes.
- A joined device without the history already receives new messages. **Enter passphrase** › **Get my earlier messages** brings the rest.
- Signing out, any other end of a session (expiry, a changed password) and every sign-in delete the device's chat store. The device then starts like a new one: passphrase or approval, history from the server. Messages it had not sent yet are lost.

### When the passphrase is lost

- If one of the person's devices still shows the history: Settings › Chat › **Set a new passphrase…** on that device. It asks for the account password, not the old passphrase. Nothing is lost.
- Otherwise: **Start a new key…**, with the account password and a new passphrase; recorded in the security log as `chat.new_key`. Only the earlier messages on the device that starts it are kept, under the new key; nobody can read the rest again. Other people keep their messages.
- "A new key cannot be started while a device of yours is in Chat: <names>. If one of them is lost, sign it out first." in Chat, or "Another of your devices is still in Chat. Enter your passphrase there or approve this device from it, or sign it out first." from Settings › Chat (409 `CHAT_DEVICE_SIGNED_IN`): another joined device is still signed in. The person uses that device, or signs it out under Settings › Security and devices.

### What people ask

- "Can you reset my chat passphrase?" No. The person uses one of the two ways above.
- "Chat is locked." That is the app lock (PIN or fingerprint), not the passphrase.
- Rules cover how long messages are kept, file size and calls, not the passphrase.
