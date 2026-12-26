---
id: calendar-share
section: calendar
title-user: Share a calendar
title-admin: Sharing calendars
search: permissions, access, give access, visibility, invite, delegate, free/busy, availability, busy times, read-only, viewer, editor, stop sharing, unshare, revoke, shared with me, team calendar, let someone see my calendar
---

## user

1. Open **Calendar**.
2. Press the two sliders beside your calendar. With a mouse, point at the calendar to see them. On a phone, first tap **All calendars** or the calendar count under the page title.

![Pointing at Personal reveals the two sliders on the right.](img:calendar-share-sliders)

3. Under **Sharing**, press **Share**.
4. Under **Add people or groups**, type a name.
5. Choose a level from the list beside the name field:

- **Sees busy times**: only when you are busy.
- **Times and titles**: also what each entry is called.
- **Can read**: every detail.
- **Can add subtasks**: can also add subtasks and change their own.
- **Can edit**: can add, change and delete entries.
- **Can manage**: can also share the calendar.

![The list beside Blair's name is open, with Sees busy times selected.](img:calendar-share-levels)

6. Press **Add** beside the name.
7. Press **Done**.

Tell the person to look under **Calendar** › **Shared with me**. UniHub sends no notice.

To stop, open **Share** again and press **Remove** beside the name. The person may still see the calendar through a group.

### If it does not work

- **Shared at its provider** instead of **Share**: share the calendar at that service, for example Google.
- A name is missing: ask your administrator if the person is outside your groups.
- Someone sees less than their group: change or remove their own level under **Share**.

Related: [Give your calendar to someone else](help:calendar-hand-over) · [Take a task from your group's list](help:groups-take-task)

## admin

A person's own calendar: Calendar › the calendar's settings › Sharing › **Share**. A group or organisation calendar: the group's page or Admin › Calendars › the calendar's menu › **Share**.

### How it works

- A share is a grant on the calendar to a person, a group or Everyone, at one of six levels: Sees busy times, Times and titles, Can read, Can add subtasks, Can edit, Can manage.
- The highest level from a person's groups and Everyone applies, unless the person has a level of their own: that one replaces the others, also when it is lower. Removing it brings the group's level back. Older personal grants marked **Adds to what their groups give** still add to it. Owners and managers keep their rights.
- Without any grant: owners manage their own calendars, a group's managers the group's calendars, administrators the group and organisation calendars. Administrators do not reach a person's calendar that is not shared with them.
- Reach: members share with their groups and the people in them. The rule **Who members may share calendars and task lists with** set to **Anyone in the organisation** widens this to every active person, for shares made from then on. Only administrators share with **Everyone**.
- For **Sees busy times** and **Times and titles**, the server filters the details at every read, also for the offline copy, widgets, notifications and search.
- A change applies at once. The people it reaches get no notice.
- An organisation calendar starts unshared. Administrators manage it; everyone else needs a share to see it.

### Limits

- Only UniHub's own calendars are shared here. A calendar from CalDAV, Google, Microsoft 365 or Exchange says "Shared at its provider", a subscription "Read-only, from its address" (400 `CALENDAR_NOT_SHAREABLE`).
- The primary calendar of a Google or Microsoft 365 account is shared at the provider from UniHub: **Share my primary calendar at <provider>**, set **Recipient** and the access, then **Grant access at <provider>**.
- An archived calendar is read-only for everyone.
- An event moves only between calendars of one owner.
