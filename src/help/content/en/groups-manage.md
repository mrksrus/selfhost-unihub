---
id: groups-manage
section: groups
title-user: Add people to your group or remove them
title-admin: Group managers
search: team lead, team leader, group admin, new member, invite to group, kick out, take out, group name, team calendar, team list, team chat, create group, delete group, second manager, deputy
---

## user

Only a group's managers can do this in **Settings**. Your administrator can add and remove people too.

1. Open **Settings** and choose **Your groups**. On a phone, **Settings** is under **More**.
2. Choose the group.
3. Under **Members**, press **Add people** and choose them.

![In the window Add people to Support, Casey Example and Jo Example are ticked above Add 2 people.](img:groups-manage-members)

The new members get the group's calendars, lists and chat at once. UniHub does not tell them, so tell them yourself.

To take someone out, press **Remove** beside their name. They lose what the group gave them; nothing is deleted. To change the group's name, press **Rename**.

**Give the group a calendar, a ToDo list or a chat**

- Under **Calendars and task lists**, press **New calendar or list**. Under **Create**, choose **Group calendar** for dates everyone should know. Choose **Group ToDo list** for tasks the members share out and take.
- Under **Chat**, press **New group chat** and give it a name. It always has exactly the group's members.

### If it does not work

- You cannot remove another manager: **Only an administrator removes a manager.**
- **Calendars and task lists** or **Chat** is missing on the group's page: that page of UniHub is turned off for you. Turn it on under **Settings** › **Pages and modules**.
- You want a new group, another manager or other rules for the group: ask your administrator.

Related: [See your groups](help:groups-your-groups) · [Take a task from your group's list](help:groups-take-task) · [Start a group chat](help:chat-group)

## admin

A manager's page of a group: Settings › **Your groups** › the group, with **Members** (**Add people**, **Remove**, **Rename**), **Calendars and task lists** (**New calendar or list**) and **Chat** (**New group chat**).

### How it works

- Groups are flat. A membership is member or manager; a manager is not a role. "Everyone" is the built-in group of every active person.
- A manager adds and removes members, renames the group and makes its calendars, its ToDo lists and its chat.
- A manager cannot create or delete a group, name a manager, remove another manager or change the group's rules. Administrators do that under Admin › **Groups**.
- A member's page shows the managers and whether the group has rules of its own. The server returns the member list and the group's rules only to those who manage the group.
- A membership change takes the rules lock and is checked for policy conflicts (400 `POLICY_CONFLICT`). It reaches the person's modules, address books and calendars at once.
- Calendars, address books and chats reach members through grants to the group. Joining gives the group's level at once; leaving takes it away and deletes nothing.
- A group chat that follows the group has exactly its members: whoever is added joins it, whoever is removed leaves it.
- Nobody is told that they were added. If the group's rules change a person's rules, the dialog "Your administrator changed the data rules" opens at their next start.

### Limits

- **Calendars and task lists** shows only while Calendar is on for the manager, **Chat** only while Chat is on.
- A group without a manager tells its members: "This group has no manager. An administrator looks after it."
- What members may do in a group calendar and in a group ToDo list: see [Take a task from your group's list](help:groups-take-task).

### What people ask

- "How do I join a group?" A manager of the group or an administrator adds the person.
- "I was removed. Is my work gone?" No. The access ends; nothing is deleted.
- "Our group was deleted. Where is its calendar?" It became an organisation calendar, with everything in it. An administrator finds it under Admin › Calendars and can share it again. [Groups: members, managers and deleting](help:admin-groups)
- "No such group" / "It was deleted, or you are no longer in it.": the person opened a group that was deleted or that they left.
