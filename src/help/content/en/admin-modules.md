---
id: admin-modules
section: admin
title-admin: Modules for everyone and for groups
search: feature, features, apps, turn off a feature, disable Mail, disable Chat, switch off, hide a page, remove from menu, page missing, page disappeared, menu entry gone, grey switch, licence
---

## user

An administrator decides which parts of UniHub your organisation uses. If a page such as Mail or Chat is missing, ask yours. Your own switches are in [Change your name, time zone and pages](help:account-pages).

## admin

Admin › Policies › **Modules and pages**. There is no separate page for modules. Under **Rules for**, choose **Everyone** or a group and set a row to **Allowed** or **Not allowed**. Then press **Save changes…** and confirm with your password. A group can only turn a module off.

Rows: **Mail**, **Calendar and ToDo**, **Contacts**, **Recordings and Music**, **Chat** and **Music page**. The last row hides only the Music page and leaves Recordings on.

### How it works

- Nothing is deleted. The rule overrides each person's settings without changing them. Allow the module again and each person's previous settings apply.
- A module that is off leaves the navigation, More, the choice of start page and search. Its routes answer 403 `MODULE_DISABLED`.
- Its background work stops (mail sync and deletion, calendar sync, reminders), and so do its notifications. New offline copies leave it out, and an export offers only modules that are on. The server's backup still holds everything.
- Calendar and ToDo go off together, and so do Recordings and Music. Calls are part of Chat: with Chat off, a person neither calls nor can be called.
- With Contacts off, the person also loses the company directory, the shared books and their suggestions. Phones remove UniHub contacts at their next sync.
- A save applies at once, without a restart. It clears only the current browser's offline copy; other devices drop theirs when they are next online.
- Each person has their own switches under Settings › Pages and modules. A rule greys the switch with the reason, for example "Your administrator turned Mail off."
- Admin › Calendars and the Calendars section of a group's page need Calendar and ToDo on for you.

### When it fails

- "<module> is not available" with "Its data is kept.": a person opened the page by its address.
- "Chat is off for <name>": someone wrote to a person whose Chat is off.
- 403 `POLICY_FORBIDS`: a person tried to turn on a module that a rule forbids.
