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

With **Use this device's time zone**, each device goes by its own clock. Two devices set to different zones then show different times for the same event. Reminders then say in how many hours an event starts, not the day and time.

On a trip, your calendar keeps the times of the zone you saved. To see local times, choose the zone of the place you are in.

**People in other time zones**

Everyone sees an event at the same moment, in their own time: 09:00 in Berlin is 03:00 in New York.

An all-day event has a date, not times. It is on the same date for everyone.

### If it does not work

- A repeating event moves an hour for someone abroad: it keeps its time where it was made across clock changes.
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
- An all-day event has dates: midnight to midnight in the zone it was written in, which UniHub keeps with it. For a UniHub event that is the zone of whoever last set its dates, for a series the series' zone.
- Synced, subscribed and imported all-day events are written in the account's zone, which floating times use too: the person's saved zone, or without one the browser's at the moment the calendar was connected or the file imported.
- Every view puts an all-day event on its own dates and an event with times on the days it covers in the viewer's zone. An all-day event from before 0.49.2 whose owner had no saved zone at the upgrade, or another one than it was written in, keeps going by the viewer's zone until its dates are saved again.
- **Week starts on** is a separate setting under Settings › Calendar and ToDo.

### When it fails

- "Could not save the profile" with the server's text.
- "Choose a valid time zone.": a series was sent with a zone the server does not know.

### What people ask

- "My phone and my laptop disagree." No zone is saved; the devices' clocks are set to different zones.
- "An all-day event is a day off for a colleague abroad." It was made before 0.49.2 by someone without a saved time zone, or in another zone than the one saved at the upgrade. Saving it with other dates and back gives it its dates.
- "The series moved by an hour for me." It keeps its creator's zone; the viewer's zone changed its clocks on another date.
