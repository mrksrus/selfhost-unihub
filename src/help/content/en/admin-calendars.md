---
id: admin-calendars
section: admin
title-admin: Organisation calendars: sharing, handing over and archiving
search: company calendar, company-wide, team calendar, department calendar, staff calendar, office calendar, central calendar, common calendar, master calendar, holiday calendar, public holidays, rota, room calendar, resource calendar, orphaned calendar, former employee's calendar, transfer ownership, change owner, reassign, take over a calendar, freeze, lock a calendar, undelete, recover a calendar
---

## user

An organisation calendar belongs to your organisation, not to one person, and only an administrator creates one. When one is shared with you, you find it in **Calendar** under **Organisation**. For your own calendars, see [Add, colour, hide or delete a calendar](help:calendar-your-calendars) and [Share a calendar](help:calendar-share).

## admin

Admin › Calendars lists the organisation's and the groups' calendars. **Shared by people** lists each person's calendar that is shared with someone, by name and numbers only, never its events.

**New calendar**: enter **Name** (at most 100 characters), leave **For** on **The organisation**, choose a **Color** and press **Create calendar**. For a group: [Group calendars and group ToDo lists](help:groups-take-task).

The **⋯** menu at the end of a row:

- **Name and color**: for everyone; each person can still pick their own colour.
- **Share**: [Sharing calendars](help:calendar-share). Until you share it, for example with **Everyone**, nobody sees it in **Calendar**, you included.
- **Hand over…**: under **New owner**, choose a person or, for a group's or a person's calendar, **Make it an organisation calendar**. Enter **Your password** and press **Hand over**. It applies at once.
- **Archive**, later **Unarchive**, with your password: read-only for everyone, its owner and you included. While it is archived, only **Hand over…** and **Unarchive** work.
- **Delete** › **Delete calendar**: the calendar moves to **Deleted**, where **Restore** brings it back with its events and shares.

### How it works

- Organisation and group calendars belong to no person, so they stay when people leave. The owner and administrators manage them, a group's managers also their group's.
- An organisation calendar's events also show in ToDo, and whoever can edit it adds tasks there; it has no switch for that.
- Handing over keeps the shares, and a former owner keeps **Can edit**. A group calendar leaves its group and keeps the group's share. Only a person who owned the calendar is told, never the new owner. See [Handing a calendar over](help:calendar-hand-over).
- Archiving tells only the owner of a person's calendar: "<calendar> is read-only now".
- Deleting hides the calendar for everyone at once and tells nobody. After 30 days, or your bin minimum if that is longer ([The Bin](help:account-bin)), it is deleted for good with its events and shares.
- A deleted group's calendars stay here as organisation calendars, without the group's share ([Groups: members, managers and deleting](help:admin-groups)). A leaver's shared calendars: [Sign out, deactivate or delete a person](help:admin-person).
- Hand over, Archive, Unarchive and Restore are in the security log. The server's backup holds these calendars with their shares and bins; a person's export never does.

### Limits

- A person's calendar has only **Hand over…** and **Archive**. You cannot open, rename, share or delete it here.
- An organisation calendar cannot become a group calendar. Share it with the group instead.
- No room or resource booking: an organisation calendar is an ordinary calendar that belongs to nobody.

### When it fails

- "Could not change the calendar" with "This person does not use Calendar.": Calendar and ToDo are off for the new owner.
- "Could not change the calendar" with a text that begins "Only the owner can deactivate, activate or delete another administrator": it is the owner's or another administrator's calendar, and you are not the owner.
