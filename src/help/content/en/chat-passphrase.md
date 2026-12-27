---
id: chat-passphrase
section: chat
title-user: Set or change your chat passphrase
title-admin: The chat passphrase: what an administrator can and cannot do
search: chat password, secret phrase, PIN, encrypted, E2EE, secure chat, set up chat, replace, rotate, strength, write down, password manager
---

## user

**Set it**

1. Open **Chat**. The first time, it says **Choose a chat passphrase**.
2. Under **Chat passphrase**, enter at least 12 characters. Several unrelated words work well. Do not use your sign-in password.
3. Enter it again under **Repeat the passphrase**.
4. Press **Set passphrase and open Chat**.

Chat opens, and people can write to you from now on.

Keep the passphrase where you will find it again. You need it for Chat on a new phone or browser, and each time you sign in again. Without it and without another signed-in device, a lost device means your earlier messages are lost. Nobody can restore them, not your administrator either.

**Change it**

1. On a device that shows your chats, open **Settings** and choose **Chat**.
2. Under **Chat passphrase**, press **Set a new passphrase…**.

![Settings › Chat, the section Chat passphrase with Set a new passphrase….](img:chat-passphrase-settings)

3. Enter the new passphrase twice. Under **Your password**, enter the password you sign in with. The old passphrase is not needed.
4. Press **Set new passphrase**.

The notice **The chat passphrase was changed** appears. The new one counts on all your devices.

### If it does not work

- **Too weak. Make it longer, or use several unrelated words.**: UniHub does not accept a weak new passphrase. Add words until the line below the field says "Fair" or "Strong". One you chose earlier still opens your chats.
- No **Set a new passphrase…**: this device does not have your earlier messages. Use a device that shows your chats.
- You forgot the passphrase: see [I forgot my chat passphrase](help:chat-forgot-passphrase).

Related: [Use Chat on a new phone or browser](help:chat-new-device) · [I forgot my chat passphrase](help:chat-forgot-passphrase) · [Write to someone in Chat](help:chat-start)

## admin

Each person chooses the passphrase at the first opening of Chat and changes it under Settings › Chat › **Chat passphrase**. An administrator has no part in either.

### How it works

- The passphrase never leaves the person's devices. The server holds only the backup of the person's history key, wrapped by the passphrase.
- At least 12 characters after Unicode normalisation, typed twice. A weak new one is refused; one chosen earlier still opens the chats. The passphrase cannot be skipped: Chat cannot be used before.
- **Set a new passphrase…** needs the account password and a device that holds the history, not the old passphrase. It replaces the passphrase on all the person's devices.
- **Start a new key…** is for someone without such a device. Only the earlier messages on the device that starts it are kept, sealed again under the new key. What that device does not hold is lost. Other people keep theirs. It is written to the security log as `chat.new_key`.

### What you cannot do

- Read, restore or recover anyone's chats.
- Set or reset a passphrase.
- Approve a device for someone.
- Use an organisation recovery key: there is none.

### What you can do

- Sign a person's devices out. That opens no chat.
- Set policies for retention, file size, presence, read receipts, reach and calls. None covers passphrases.

### Backups and exports

- An instance restore deletes every chat device: everyone enters their passphrase (or approves) again. Messages newer than the backup are lost.
- Chats are in no export: **Export my data** has no Chat.

### What people ask

- "Can you reset my passphrase?" No. With a device that shows their chats: **Set a new passphrase…**. Without one: **Start a new key…**.
- "Chat's encryption is being strengthened": the person enters their chat passphrase once, on any of their devices. Until then Chat sends nothing.
