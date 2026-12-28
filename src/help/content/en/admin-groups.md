---
id: admin-groups
section: admin
title-admin: Groups: members, managers and deleting
search: team, department, division, team lead, supervisor, organisational unit, security group, distribution list, create a team, group admin, disband, dissolve, group calendar gone, calendar disappeared
---

## user

Only an administrator creates and deletes groups. Ask yours. If you manage a group, you find it under **Settings** › **Your groups**.

## admin

Admin › Groups › **New group**. Enter **Name** (at most 100 characters) and **Description** (at most 500), then press **Create group**.

On the group's page:

- **Add people**: tick the people and press **Add** (with several, **Add 2 people** and so on). The group's rules apply to them at once.
- **Manager**, the switch in a member's row: a manager adds and removes members and renames the group.
- **Remove** in a member's row: the group's rules stop applying to them at once.
- **Rules**: [Rules for everyone and for groups](help:admin-rules).
- **New calendar or list** (shown while Calendar and ToDo is on for you) and **New group chat** (while Chat is on for you): [Group calendars and group ToDo lists](help:groups-take-task).

**Delete a group**

Deleting cannot be undone. With the group go:

- its rules and memberships. Its members keep only the rules for everyone and of their other groups, which may be looser.
- every share given to the group. Its former members lose the group's calendars and ToDo lists, and every calendar and address book that was shared with the group. Nothing in them is deleted: a group calendar or group ToDo list becomes an organisation calendar with all its events. You find it under Admin › Calendars and can share it again there. The window says so before you confirm; the members are not told.
- the tie to a group chat. The chat keeps its people, each as an ordinary member.

1. On the group's page, press **Delete group** in the row **Delete this group**.

![The Delete group button is on the right of the Delete this group row.](img:admin-groups-delete)

2. Enter **Your password** and press **Delete group**.

### How it works

- The owner and administrators create and delete groups and switch managers. Only deleting asks for the password.
- A member gets a group calendar's level on joining the group and loses it on leaving.
- A chat follows the group when it was made with **New group chat** on the group's page, or in Chat with **The members of a group**. Whoever is added to the group joins the chat; whoever is removed leaves it.
- Groups have no address book of their own; a shared book is shared with a group as with a person.

### When it fails

- "Only an administrator can remove a manager from a group.": a manager who is no administrator tried it.
- Adding a person is refused with a text that names the group or person: their groups' rules cannot hold together (400 `POLICY_CONFLICT`).
