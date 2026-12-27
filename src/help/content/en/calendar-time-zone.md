---
id: calendar-time-zone
section: calendar
title-user: Set the time zone of your calendar
title-admin: Time zones
search: timezone, wrong time, one hour off, hour early, hour late, daylight saving, summer time, winter time, DST, travelling, jet lag, GMT, CET, different day, colleague in another country
---

## user

1. Open **Settings** and choose **Profile**.
2. Under **Time zone**, choose the zone you live in.
3. Press **Save profile**.

The notice **Profile saved** appears. Calendar and ToDo now show every time in this zone, on all your devices.

With **Use this device's time zone**, each device goes by its own clock. Two devices set to different zones then show different times for the same event.

On a trip, your calendar keeps the times of the zone you saved. To see local times, choose the zone of the place you are in.

**People in other time zones**

An event has no time zone of its own. Everyone sees it at the same moment, in their own time: 09:00 in Berlin is 03:00 in New York.

An all-day event can show on the day before for someone west of you. If it repeats, or comes from Google or another service, one hour west is enough. If the day matters, give the event times instead of **All day**.

### If it does not work

- A repeating event moves an hour for someone abroad: it keeps its time where it was made across clock changes.
- All-day events show a day early on a trip west: choose the zone you live in under **Time zone**.
- The week starts on the wrong day: change **Week starts on** under **Settings** › **Calendar and ToDo**.

Related: [See your calendar by day, week or month](help:calendar-views) · [Change your name, time zone and pages](help:account-pages) · [Add, change or delete an event](help:calendar-add-event)

## admin

Each person: Settings › Profile › **Time zone** › **Save profile**. An event has no time-zone field.

### How it works

- Times are stored as instants (UTC). Each viewer sees an instant in their own zone.
- With a zone saved, Calendar and ToDo show and take times in it on every device. Today, the days of Month, Week and Day, and the period fetched follow that zone, not the device's.
- **Use this device's time zone** saves nothing (`null`). Each device then uses its clock's zone.
- The list holds every zone the browser knows.
- A UniHub series keeps its creator's zone: 09:00 stays 09:00 there across daylight-saving changes.
- An all-day event is two instants plus a flag. A single UniHub event keeps the dialog's times (09:00 to 10:00 unless changed; they stay in the fields when **All day** is on). The dates of a UniHub series run from midnight to midnight in the series' zone.
- Synced, subscribed and imported all-day events run from midnight in the account's zone, which floating times use too. That is the browser's zone at the moment the calendar was connected or the file imported.
- Every view puts an event on the day its start instant falls on in the viewer's zone. A midnight start therefore shows on the day before for any viewer west of that zone, and the week with hours shows it on both days.
- **Week starts on** is a separate setting under Settings › Calendar and ToDo.

### When it fails

- "Could not save the profile" with the server's text.
- "Choose a valid time zone.": a series was sent with a zone the server does not know.

### What people ask

- "My phone and my laptop disagree." No zone is saved; the devices' clocks are set to different zones.
- "My all-day event is a day off for a colleague abroad." A repeating or synced one starts at midnight in its zone, so anyone in a zone west of it sees it a day early, its creator too after a change of zone. Giving it times avoids that.
- "The series moved by an hour for me." It keeps its creator's zone; the viewer's zone changed its clocks on another date.
