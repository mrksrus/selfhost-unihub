---
id: calendar-connect-account
section: calendar
title-user: Connect a calendar from Google, Microsoft or another service
title-admin: Calendar accounts and sync
search: Nextcloud, Office 365, Apple, link calendar, external calendar, work calendar, synchronise, synchronize, both ways, not syncing, not updating, how often, refresh, colleague calendar
---

## user

**The calendar of an email account you have in UniHub**

1. Open **Mail** and press the pencil beside the account.
2. Under **Calendar**, press **Connect calendar**.

![In the email account's settings, the section Calendar with the button Connect calendar.](img:calendar-connect-account-mail)

For Microsoft 365 and Exchange this is the only way. For Google, the email account has to be one you signed in to with Google.

**Another calendar service, for example iCloud or Fastmail**

1. Open **Calendar** and press **Add calendar account**. On a phone, first tap **All calendars** or the calendar count under the page title.
2. Under **Type**, choose **CalDAV server**.

![In Add calendar account, the open Type list has CalDAV server selected.](img:calendar-connect-account-type)

3. Enter your **Email** and **Password**. iCloud, Fastmail and Yahoo want an app password, not your usual one.
4. Press **Connect**.

The notice **Calendar connected** appears, and the events follow shortly.

What you change in UniHub changes at the service too, and the other way round. UniHub looks every 15 minutes. To look now, press **⋯** beside the account and choose **Sync now**.

### If it does not work

- UniHub does not find the calendar: enter the address your service gives you under **Server address (optional)**. In an email account's settings the field is **Calendar server address (optional)**.
- Outlook.com, or Gmail with an app password: these cannot be connected. [Subscribe to a calendar link](help:calendar-subscribe-import) instead.
- **Add calendar account** or **Connect calendar** is grey: your administrator does not allow it.

Related: [Add an email account](help:mail-add-account) · [Switch off calendars of a connected account, or remove the account](help:calendar-remove-account) · [Add, colour, hide or delete a calendar](help:calendar-your-calendars)

## admin

Calendar › **Add calendar account** (On this server, CalDAV server, Subscription), or Mail › the account's pencil › Edit Mail Account › Calendar › **Connect calendar** (CalDAV, Google, Microsoft 365, Exchange).

### How it works

- Kinds: local; CalDAV, two-way (a Google mailbox signed in with Google uses CalDAV with Google's token); Microsoft 365 (Graph) and Exchange on-premises (EWS), both two-way and experimental; ICS subscription, read-only.
- Microsoft 365 and Exchange calendars are turned on only in the mail account's settings and use the mailbox's sign-in.
- Schedule: every 15 minutes; 30 minutes after an error; 6 hours after a rejected login. **Sync now**, saving and connecting sync at once.
- Window: 365 days back, 730 ahead. A repeating server event is expanded to at most 1,000 dates.
- An object is removed only when the server answers 404 or 410. A failed sync removes nothing. A feed that is suddenly empty is an error (`ICS_FEED_EMPTY`) and keeps the events.
- Read-only: subscriptions, calendars the server marks read-only, meetings organised elsewhere, archived calendars.
- Removing an account or turning a calendar off deletes UniHub's copies with what UniHub added (ToDo state, subtasks). Nothing is deleted at the server.

### What you can set

- Admin › Policies: **Adding mail and calendar accounts** set to Not allowed greys **Add calendar account** and **Connect calendar**. **Removing accounts** set to Not allowed greys **Remove account**, the calendar switches and **Turn off**.
- A self-hosted CalDAV server needs HTTPS with a valid certificate. A private address needs `TRUSTED_MAIL_HOSTS`.

### Limits

- iCloud, Fastmail and Yahoo need an app password. Outlook.com has no CalDAV: use its published ICS link. Gmail with an app password has no CalDAV: use the secret iCal address.
- Google: "Calendars others share with you appear once you tick them at calendar.google.com/calendar/syncselect."

### When it fails

- "Could not resume sync" / "A Microsoft 365 calendar syncs with its mailbox's sign-in. Connect the mailbox again in Mail, then turn its calendar on there." Exchange: "Enter the mailbox's password in its mail account."
- "The mail account is disconnected": a disconnected mail account pauses its calendar.
- A rejected login asks for a new password; a raw 401 or 403 is never shown.
