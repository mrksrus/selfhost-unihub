---
id: chat-group
section: chat
title-user: Start a group chat
title-admin: Group chats
search: team chat, channel, room, group conversation, department chat, add someone to a chat, kick, leave a group, rename a chat, mention, at sign, ping, tag someone, group admin, broadcast, WhatsApp group, Teams
---

## user

1. Open **Chat** and press **New group**.
2. Enter a **Name**.
3. Under **Name or email**, search for the people and tick them.

![Alex Example and Blair Example are ticked below Name or email, with Create chat at the bottom right.](img:chat-group-new)

4. Press **Create chat**.

New members read only what is written after they join. Whoever has not set up Chat yet reads only what is written after they have.

To get someone's attention, type **@** and choose them.

**Add or remove people, or leave**

Press the people icon at the top of the chat.

![The top of the group chat Warehouse planning; the people icon between the phone and the bell is ringed.](img:chat-group-people)

- **Rename**, **Add people** and **Remove** are for the chat's manager: whoever made the chat or, once they are gone, the member who has been in it longest.
- **Remove**: the person reads nothing written from now on, and the chat goes from their devices.
- **Leave chat**: the chat and its messages go from your devices. Only a manager can add you again, and you then read only what is written after that.

**A chat for a whole group**

A group's managers can choose **The members of a group** in place of **People I choose**. The chat then always has exactly the group's members. Nobody is added or removed by hand, and nobody can leave.

### If it does not work

- **You can add only people who share a group with you.**: your administrator decides whom you may add.
- No **Add people**, **Remove** or **Leave chat**: the chat follows a group. Its people change with the group.
- **A chat can have at most 100 people.**: remove someone first, or start another chat.

Related: [Write to someone in Chat](help:chat-start) · [Start or join a group call](help:calls-group) · [See your groups](help:groups-your-groups)

## admin

Chat › **New group**. For a group's managers also: the group's page › Chat › **New group chat**, which asks only for the name.

### How it works

- A chat of chosen people (**People I choose**): whoever made it manages it, adds and removes people and renames it. Anyone can leave.
- A chat that follows a group (**The members of a group**; for administrators also **Everyone on this server**): its people are the group's members. Nobody is added or removed by hand and nobody leaves. Only the group's managers and administrators can make one; the group's managers and the administrators in it manage it.
- **Stop following** keeps the people the chat has and makes it a chat of chosen people. Deleting the organisation group does the same.
- There is no "make manager". When all managers are gone or deactivated, the longest-standing active member manages the chat.
- At most 100 people, checked when the chat is made and when people are added. A followed group that grows past 100 keeps its chat. A name has 1 to 80 characters.
- New members never read older messages or files. Someone without a device in Chat reads from the first message after one of their devices joins.
- The server sees a chat's name and who is in it, not what is written.
- A chat cannot be deleted for everyone. The hourly job deletes a chat that nobody is in.
- An administrator who makes a following chat for a group they are not in does not see it.

### What you can set

- Admin › Policies › **Who members may add to a group chat** (`chat.reach`): people who share an organisation group with the member (default), or **Anyone in the organisation**. Administrators can add anyone.
- **Delete chat messages after**: when someone with a shorter time joins, the chat deletes older messages for everyone, starting 24 hours after they are added.

### When it fails

- "You can add only people who share a group with you.": `chat.reach` is set to the member's own groups.
- "This chat follows a group: its people change with the group.": change the group's members, or use **Stop following**.
