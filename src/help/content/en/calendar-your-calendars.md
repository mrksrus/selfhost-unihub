---
id: calendar-your-calendars
section: calendar
title-user: Add, colour, hide or delete a calendar
title-admin: A person's calendars
search: second calendar, new calendar, change name, unhide, visible, invisible, private, work calendar, separate calendars, checkbox, tasks from calendar, palette
---

## user

**Add a calendar**

1. Open **Calendar**. On a phone, first tap **All calendars** or the calendar count under the page title.
2. Press **⋯** beside **Local Calendar** and choose **Add a calendar**.

![The ⋯ menu beside Local Calendar shows Add a calendar above Delete account, which is greyed out on the only account.](img:calendar-your-calendars-menu)

3. Enter a **Name**. You cannot change it later.
4. Choose a **Color** and press **Create calendar**.

The notice **Calendar created** appears.

**Show, hide and colour**

Untick the box in front of a calendar to hide its events. For your own calendars this counts on this device only.

For the rest, press the two sliders beside the calendar. With a mouse, point at the calendar to see them. Choose a **Colour**, or turn off **Show its events in ToDo**. That keeps its events out of ToDo and deletes nothing.

![In the settings for Personal, Show its events in ToDo is off below the colour and strip choices.](img:calendar-your-calendars-off)

**Delete**

Press the two sliders, then **Delete calendar**, and **Delete calendar** again. The calendar and its events go to the bin and can be restored from there.

### If it does not work

- You want another name: a calendar of your own cannot be renamed, so your first one stays **Default**. Add a calendar with the name you want.
- **Your last UniHub calendar cannot be deleted. Untick it to hide it.**: untick the calendar, or add another one first.
- **Cannot delete the last calendar in this account. Delete the account instead.**: untick the calendar to hide it. **Delete account** deletes the account with its calendars and their events for good.
- No **Delete calendar**: a calendar from elsewhere, for example Google, is deleted at that service.

Related: [Add, change or delete an event](help:calendar-add-event) · [Share a calendar](help:calendar-share) · [Get back something you deleted](help:account-bin)

## admin

Calendar › **⋯** beside the account › **Add a calendar**. A calendar's settings: the two sliders beside it, shown on hover and always on a touch screen.

### How it works

- Every person has the local account "Local Calendar" with the calendar "Default" (in German "Lokaler Kalender" and "Standard"), created when first needed. Each person reads the two names in their own language, the calendar's also after it comes back from the bin or is handed over; a second calendar somebody names "Default" themselves keeps its name.
- The tick box: for a person's own calendars it is the device's choice, also stored with the device on the server. For a shared calendar it is the person's view on every device.
- **Colour** is saved when the picker closes. A server calendar adds a note where the colour is kept, Outlook's nine colours as swatches, and **Use the server's colour**.
- **Show its events in ToDo** is on for a new UniHub calendar and off for new server calendars and imported ICS calendars. Off takes the events out of ToDo and deletes nothing.
- A deleted calendar goes to the bin as one group with its events and series.
- An archived calendar (your action) is read-only for everyone: "This calendar is archived. Nobody can change it." Only the colour and the person's own view remain.

### Limits

- No rename for a person's own calendar: its settings have no name field, so the first one stays "Default". Group and organisation calendars are renamed on the group's page or under Admin › Calendars, in **Name and color of <name>**.
- The last calendar of a person's only local account: "Your last UniHub calendar cannot be deleted. Untick it to hide it." On a further local account: "Cannot delete the last calendar in this account. Delete the account instead."
- **Delete account** is greyed out on a person's only local account: "Your only local account." Most people have only this one, so a person's last own calendar cannot be deleted.
- On any further local account, **Delete account** asks "All its calendars and their events are deleted. This cannot be undone." and does so.
- A server calendar: "Calendars of this account come from its server. Delete the calendar there, or remove the whole account here."
