# Calendar and ToDo Technical Documentation

## Calendar collaboration

The 0.42.1 draft separates three actions in the interface while retaining the
existing event storage and older combined calendars.

- **Publish a date.** A new group calendar starts with automatic ToDos off.
  No event type, invitation or RSVP is required. Managers can enable change
  notifications for current members when creating the calendar. Each member
  can adjust their own setting. This initial value does not follow future
  membership changes.
- **Give out work.** Choose a group ToDo list at creation. A member with
  read access can take an available task or hand their own back. Starting
  a task or subtask nobody holds gives it to them in one write (a
  subtask's task stays unassigned), and moving their own item from In
  progress back to To do frees it. The server checks membership and the
  current assignee under the task lock; an item someone else holds stays
  theirs.
  A list reuses calendar storage and the task board. Hiding a page does
  not itself finish tasks, remove assignments or reply to invitations.
- **Invite people.** Create a single timed meeting on an eligible connected
  Microsoft 365 calendar or primary Google calendar. Sending uses the
  selected account, optionally requesting Teams or Meet. Check invitation
  reads the current meeting from the provider. A matching invited mailbox
  can accept, tentatively accept or decline. Microsoft can also receive a
  proposed time with Maybe or Decline when the organiser allows it. Ordinary
  edit and delete controls remain locked. Refresh after submission, including
  before retrying an uncertain send. No automatic fallback to a local reply.
  Recurring meetings and delegated responses remain with the provider.
- **Share at the provider.** `POST /api/calendar/calendars/:id/provider-share`
  requests a new individual grant on the connected mailbox's primary calendar.
  Only use this to give access outside the UniHub permission system. Microsoft
  limited read includes location. Change or revoke at the provider. Acceptance,
  discovery and sync depend on the receiving account and organisation policy.
- **Bring in dates.** `POST /api/calendar/import` creates a private calendar
  for one ICS file (512 KiB, up to 100 individual events, no alarms or replies).
  HTML discovery accepts one explicit calendar link for review before
  connecting. A subscription stays read-only. Copying a date creates an
  independent snapshot. Neither action sends a meeting response.

## Overview

Calendar and ToDo share the `calendar_events` table. A dated event and a
standalone to-do are the same record with different flags and query semantics.

Current capabilities:

- multiple calendar accounts per user
- multiple calendars per account
- local calendar creation through the Calendar API
- two-way CalDAV sync, connected from a mail account's login or added directly
- read-only iCalendar (ICS) subscriptions
- automatic calendar server discovery from an email address
- recurring events, time zones, and notifications for new server events
- day, work week, week and month views in the frontend; the week shows the hours of the day
- standalone to-dos, subtasks, reminders, attendees, RSVP state
- per-calendar visibility, color, primary flag, and auto-ToDo settings
- repeating events in UniHub's own calendars (0.32.0)
- sharing UniHub's own calendars and task lists with people and groups at
  six levels, group and organisation calendars, each shared calendar's own
  bin, a calendar's change of owner and its archive (0.32.0)

## Provider Model

| Provider | How it is created | Behavior |
| --- | --- | --- |
| `local` | Calendar account API, or as each user's default calendar | Fully local to UniHub |
| `caldav` | Mail account setup or edit page, or **Add account → CalDAV server** on the Calendar page | Two-way sync with the calendar server; for a Google mail account at Google's CalDAV, with the mailbox's sign-in at Google ([Google](GOOGLE.md#calendars)) |
| `graph` | The calendar section of a Microsoft 365 mail account | Two-way sync with Microsoft Graph, with the mailbox's sign-in at Microsoft ([Microsoft 365](MICROSOFT_365.md)) |
| `ews` | The Exchange address in the calendar section of a mail account, or under **Sync the calendar too** | Two-way sync with an organisation's own Exchange server over Exchange Web Services, with the mail account's name and password; experimental ([Exchange on-premises](EXCHANGE.md)) |
| `ics` | Subscription address in the mail account settings, or **Add account → Subscription** | Read-only; the feed is downloaded again on every sync |

CalDAV and subscriptions work with the login the user already has. Microsoft
365 calendars need the server's app registration at Microsoft, which an
administrator enters once ([setup](MICROSOFT_365_SETUP.md)); Google calendars
need the server's OAuth client at Google ([setup](GOOGLE_SETUP.md)).
Exchange calendars need nothing set up: the person types the Exchange
address.

### Connecting a calendar

The **Calendar** section of a mail account's edit dialog turns the calendar of
that account on or off, shows the sync status, the last sync, the server that
was found and the synced calendars, and has **Sync now**. An address typed
there replaces the found server; an empty address with **Find automatically**
runs discovery again. While the calendar is off, **Connect calendar** (or
Enter in the address field) turns it on with the typed address, or finds the
server when the field is empty. These changes apply right away; saving the mail
account does not change the calendar. A failed attempt keeps its error message
below the section until the next attempt. Turning the calendar off removes the imported calendars,
their events and their local ToDo state from UniHub. Nothing is changed on the
server. The section and both requests need the Calendar module.

A calendar account belongs to a mail account through `mail_account_id`. A
personal backup of a release before 0.42 did not keep that link, so opening the settings links an unlinked calendar
account with the same address, but only one that belonged to a mail account:
one marked `mailLinked` in its configuration, or a CalDAV account from 0.16 or
earlier (those could only be created together with a mail account). A calendar
account added on the Calendar page is never taken over by looking alone.
Turning the calendar on in the mail account's settings takes over an unlinked
account with the same server and login in place, keeping its events and their
ToDo state; this also relinks one restored from a 0.17.0 backup, which kept
neither the link nor the mark. One that another mail account has (two mail
accounts or aliases with the same calendar login) moves to this mail account
the same way, with its calendars, events, ToDo state and the synced-task
state waiting or set aside for them; the other mail account's calendar is
then off.

A linked CalDAV account has no password of its own: each sync and event
change reads the mail account's login at that moment. A new mail password or
login therefore applies right away, and a reconnect or login change starts a
sync of the linked calendar. While the mail account is disconnected (or paused
by a restore) the calendar waits: it is listed as paused with "The mail account
is disconnected", its sync is skipped, and an event change or move is refused
before anything is sent (a move before the target calendar is changed).
Disconnecting also stops any sync or event change of it that is running: reads
are aborted, a change already sent to the server is completed and kept.
Pausing the calendar yourself is separate and stays as you set it. Purging the
mail account deletes the calendar with its calendars and events in the same
transaction; it is refused while Calendar is turned off.

A calendar restored from a personal backup of a release before 0.42 carries the `mailLinked` mark but no link
and no password. Opening the mail account's settings links it as described
above; if it is used first (by its sync), it finds the mail account with its
address itself. Without a mail account of that address it waits, listed as
paused with "This calendar belongs to a mail account it is not linked to";
adding the mail account in Mail resumes it. When that mail account already
has another calendar, the note says so: remove one of the two. A calendar
connected from mail before 0.17 and never linked finds its mail account the
same way, and so does one whose mail account was deleted: clearing all mail
accounts keeps the calendars and removes their links. Up to
0.18.1 a linked account kept a copy of the mail password; upgrading to 0.18.2
removes those copies (also from mail calendars not linked yet while a mail
account with their address exists) and turns calendars that were switched
off only by a mail disconnect back on. Only a calendar from before 0.17
whose mail account is gone keeps its password, as its own.

New mail accounts try the calendar by default (**Sync the calendar too**). The
mail account is created even when no calendar is found; the result says why.

Discovery, in order, stops at the first server that accepts the login:

1. an address typed by the user (a server root also tries
   `/.well-known/caldav` on it)
2. a known provider, matched by IMAP host or email domain
3. DNS `_caldavs._tcp` SRV and TXT records of the email domain (RFC 6764)
4. `https://<domain>/.well-known/caldav`, also for the IMAP host and the IMAP
   host without its first label

Then UniHub follows the principal to the calendar home and lists the
calendars. Basic and Digest authentication are supported.

| Server or provider | Result |
| --- | --- |
| Stalwart, Nextcloud, Radicale, Baïkal, SOGo, mailcow, Synology, other CalDAV servers | Found through SRV or `.well-known` when the domain publishes it; otherwise type the address once |
| iCloud | Built in; needs an app-specific password |
| Fastmail, Yahoo | Built in; need an app password |
| mailbox.org, Posteo | Built in |
| Gmail / Google Workspace | Add the mailbox with **Sign in with Google**; its calendars sync both ways, shared ones once ticked at Google (experimental, [Google](GOOGLE.md#calendars)). With an app password there is no CalDAV: paste the calendar's secret iCal address (Google Calendar → Settings → your calendar → Integrate calendar); read-only |
| Microsoft 365 | No CalDAV. Add the mailbox with **Sign in with Microsoft**; its calendars sync both ways (experimental, [Microsoft 365](MICROSOFT_365.md)) |
| Exchange on its own server | No CalDAV. Add the mailbox with the preset **Exchange (on-premises)** and type the Exchange address; its calendars, and colleagues' calendars added by address, sync both ways (experimental, [Exchange on-premises](EXCHANGE.md)). A published ICS link still works as a read-only subscription |
| Outlook.com | No CalDAV. Publish the calendar in Outlook on the web (Settings → Calendar → Shared calendars) and paste the ICS link; read-only |

A self-hosted server must serve CalDAV over HTTPS with a certificate valid for
the name UniHub connects to. A host that only receives mail (the MX record) is
not enough: Stalwart, for example, serves CalDAV from its HTTP listener under
`/dav/` and `/.well-known/caldav`, so publish those paths under an HTTPS
hostname, then type `https://<that host>/` or let discovery find it through the
domain, the IMAP host or an SRV record. A server on a private address also
needs `TRUSTED_MAIL_HOSTS`.

The account shows how its server was found: typed, built-in provider, DNS, or
`.well-known`. Error messages never pass a raw server 401/403 to the browser;
a rejected login says to update the password.

## Data Model

Core tables:

- `calendar_accounts`
- `calendar_calendars`
- `calendar_events`
- `calendar_event_subtasks`
- `calendar_event_attendees`
- `calendar_event_external_refs`
- `calendar_remote_objects`
- `calendar_overlay_restores` (a synced task's own state waiting for its sync, see [Synced tasks keep their own state](#synced-tasks-keep-their-own-state))
- `calendar_series` (a repeating event of a UniHub calendar, see [Repeating events](#repeating-events-in-unihubs-calendars))
- `calendar_views`, `calendar_reminders` and `grants` of kind `calendar` (see [Shared calendars](#shared-group-and-organisation-calendars))

Important fields:

| Table | Field | Notes |
| --- | --- | --- |
| `calendar_accounts` | `provider` | `local`, `caldav` or `ics` |
| `calendar_accounts` | `encrypted_password` | CalDAV password, or the full ICS subscription address (it grants read access) |
| `calendar_accounts` | `mail_account_id` | Mail account whose settings own this calendar, if any |
| `calendar_accounts` | `provider_config` | Found server (`server.url`, `server.source`, `server.label`), credential scope, time zone |
| `calendar_accounts` | `sync_status`, `sync_error`, `last_synced_at`, `next_sync_at` | `pending`, `syncing`, `ok`, `error` or `paused`; schedule of the next sync |
| `calendar_calendars` | `read_only` | Set for subscriptions and server calendars without write access |
| `calendar_calendars` | `remote_ctag`, `remote_expanded_on` | Change marker of the server calendar; day the recurrences were last expanded |
| `calendar_remote_objects` | `href`, `etag`, `ics` | Server copy of each calendar object (one UID with its exceptions) |
| `calendar_calendars` | `is_visible` | Used by visible-only event queries |
| `calendar_calendars` | `auto_todo_enabled` | Controls projection into ToDo queries |
| `calendar_events` | `calendar_id` | Calendar ownership boundary |
| `calendar_events` | `uid` | The item's identity across moves, restores and installations: a synced event's iCal UID (shared by a series' occurrences), else its id or a new UUID. UIDs compare byte for byte |
| `calendar_events` | `is_todo_only` | Standalone ToDo item |
| `calendar_events` | `all_day_zone` | The zone an all-day event's start and end are midnights in; NULL when not known or not all day |
| `calendar_events` | `todo_status` | `done`, `changed`, `time_moved`, `cancelled`, `in_progress` (UniHub's own lists only), or null; `in_progress` counts as open |
| `calendar_events` | `reminders` | JSON array of reminder offsets in minutes; NULL or empty is none. The dialogs send them only when the person changed them, so a server's alarms UniHub cannot show stay |
| `calendar_events` | `source_email_id`, `source_email_json` | The email a task or event was made from (0.20.0): the id (no foreign key) and a snapshot of its header, see [Tasks from email](#tasks-from-email) |
| `calendar_event_external_refs` | `remote_object_id`, `recurrence_id` | Links each local occurrence to its server object; `recurrence_id` is UTC `YYYYMMDDTHHMMSSZ` |
| `calendar_calendars` | `user_id`, `account_id`, `group_id` | The owner: a person with their local account; both NULL for a calendar no person owns, a group calendar when `group_id` is set (deleting the group sets it NULL, which makes it an organisation calendar) |
| `calendar_calendars` | `archived_at`, `deleted_at`, `offer_to`, `offer_by` | Archived by an administrator; a deleted group or organisation calendar waiting for its purge; the one pending ownership offer |
| `calendar_events`, `calendar_event_subtasks`, `calendar_event_attendees` | `user_id` | The calendar owner's, whoever wrote the row; NULL in a calendar no person owns |
| `calendar_events` | `series_id`, `recurrence_id` | A date of a repeating UniHub event and its original time (the same key format as above); unique together |
| `calendar_event_subtasks` | `created_by` | Who added the subtask; a contributor changes only their own |
| `calendar_events`, `calendar_event_subtasks` | `assignee_id`, `assigned_by` | Who a task or subtask is given to and who gave it ([Team tasks](#team-tasks-assigning-projects-and-boards)); set and cleared together; each set to NULL when its person is deleted |
| `calendar_event_subtasks` | `in_progress`, `due_date` | A subtask in progress (never while `is_done`) and its due day, a date without a time |
| `calendar_series` | `calendar_id`, `uid`, `ics` | The series as one iCalendar text: the rule, the creator's time zone, removed dates (`EXDATE`) and changed ones (`RECURRENCE-ID`). It has no owner column: it belongs to its calendar |
| `calendar_views` | `calendar_id`, `user_id`, `is_visible`, `color`, `notify_changes` | A person's own view of a calendar they reach; no row means on, the calendar's colour, no change notifications. For the owner `notify_changes` counts, and on a calendar of a server account their own [colour](#colour) |
| `calendar_reminders` | `user_id`, `event_id` or `series_id`, `reminders` | A person's own reminders on an event, or on every date of a series, of a calendar they do not own |
| `bin_items` | `calendar_id` | The calendar whose bin shows the item (no foreign key, so a deleted calendar does not take its bin with it) |

## Default Calendar

Every user has one local calendar account with one default local calendar
(`ensureDefaultLocalCalendarForUser`). The bootstrap admin gets them when the
database is created; other users when the calendar routes first need them.

## Date and Time Handling

- MariaDB `DATETIME` values are treated as UTC.
- The MariaDB pool uses `timezone: '+00:00'`.
- Incoming values are normalized with `toMysqlDatetime`.
- Datetime strings without an explicit timezone are interpreted as UTC.
- Serialized API responses convert `Date` instances to ISO strings.
- All-day events are stored as datetimes with `all_day = true`, from midnight
  to midnight in the zone they were written in (`all_day_zone`: the series'
  zone, the account's for a synced one, else the saving person's Settings zone
  or the `time_zone` sent). Their dates are read in that zone for everyone:
  every event answer has them as `start_date` and `end_date` (`YYYY-MM-DD`,
  both inclusive), and every view, the event's window and a reminder's text
  use them. A row without a known zone has no dates and falls on the viewer's
  days; so does one whose start is no midnight in the zone kept with it
  (`allDayZone` in `calendar-ical.ts`), as after the upgrade when the owner had
  another zone saved than the event was written in. Changing the dates writes them in the zone of whoever changes them; a
  series and a server's copy keep their own. A reminder is due by the stored
  instant. Their length is a number of days, never of hours, wherever a new
  start keeps it: a day on which the clocks change has 23 or 25 hours.
- A time the clocks skip goes forward by the gap, on the page as on the
  server; a day without a midnight (Santiago, Havana) begins at 01:00.
- Every view puts an event on each day it covers, by one helper (`eventDays` in
  `src/lib/calendar-api.ts`); one that ends at midnight does not reach that day.

### The week with hours

In a window from 768 px wide, Week and Work week show the hours of the day
(`src/components/calendar/WeekHours.tsx`). The week fills the height the page
has and never scrolls; how it draws follows from that height alone
(`layoutStrips` in `src/lib/calendar-strips.ts`), measured on the page and
never taken from the screen or the zoom:

| Look | When | Shows |
| --- | --- | --- |
| Hours | An hour is at least 8 px high | Events at their time. 06:00 to 22:00 while an hour has 28 px, otherwise 08:00 to 20:00. An hour line every 1, 2, 3, 4 or 6 hours, never closer than 40 px. |
| Compact | Below that, while two lines per day fit | Each day's events as lines of time (on the day it starts) and title, all-day ones first, then "n more". |
| Ribbon | Below that | One bar per day from 06:00 to 22:00 with the events as blocks. |

The shown hours do not depend on the week's events, so the scale does not jump
between weeks. The function takes a list of strips (the same week for a stack
of calendars); one strip with every shown calendar is the ordinary week, and
[more strips](#strips-and-the-layout-of-a-device) are the same week several
times, lower.

- **Days and times** are those of the account's time zone. An event is on each
  day it touches; one that lasts 24 hours or longer counts as all-day and
  stands in the row at the top, with its start time on its first day only. That
  row shows at most three lines per day, fewer in a low window, then "n more".
- **Blocks.** A block is as high as the event lasts, at least 18 px (16 px
  below 20 px an hour), and stays inside the grid. Blocks that overlap as
  drawn stand side by side, each in the first free column, three at most; the
  rest of such a group is "n more".
- **Outside the shown hours.** An event wholly before or after them is named
  at the day's upper or lower edge ("05:00 Morning run", "2 later"); one that
  crosses an edge is cut there and reads "from 05:30". The time of an event
  that began on an earlier day is not this day's: the edge names it by its
  title alone, as Month does, and a block reads "from Wed 22:00", as the
  day's list names a start on another day.
- **Now.** Today's column is tinted and a line stands at the time now, while
  it lies in the shown hours.
- **Clicks.** A day's name picks the day. An event opens. "more" picks the day
  and, below 1280 px where no list stands beside the week, opens the Day
  view. An empty place opens New event at that time, rounded down to the half
  hour and one hour long, in a calendar of the strip that was clicked: the
  default calendar if the strip holds it, otherwise the strip's first calendar
  that takes events.
- **Work week.** Monday to Friday with their hours; Saturday's and Sunday's
  events are lines in one narrower column.
- **Phone** (below 768 px). The week is its seven days under each other, each
  with its events and "Add"; the view switch has no Work week there.

From 1280 px the picked day's list stands beside the week and "New event"
floats under it; below, "New event" is the "+" in the page's header.

### Strips and the layout of a device

A strip is the week of one stack of calendars. Week and Work week draw every
strip that has a ticked calendar, top to bottom, each with the same hours and
with its calendars' names at its left edge; Day and Month show all ticked
calendars together. The strips share the page's height as the table above
says. A strip without an event with a time in the shown week is drawn low (its
all-day lines only) and leaves its room to the others; when no strip has one,
all show their hours. Where even one bar per strip does not fit, the last bar
stands for the strips that are left ("3 strips").

A calendar is in exactly one strip (`CalendarLayout` in
`src/lib/calendar-strips.ts`):

| By dragging (mouse) | By menu |
| --- | --- |
| A calendar from the list, or its name at a strip's edge, onto a strip: it joins that strip | The calendar's settings: "Shown in" lists the strips and "A strip of its own" |
| Between two strips, above the first or below the last (the gap and up to 20 px into each strip): a strip of its own there | "Strips…" under the calendar list: Move up, Move down |
| A strip's last calendar moved away: the strip is gone | "Strips…": "Join with the strip above", "Give each calendar its own strip", "One strip for everything" |

A calendar that is in no strip (new, or newly shared) joins the first one and
is ticked, unless its account shows it hidden. A calendar moved to a strip is ticked. A strip whose calendars are
all unticked is not drawn and keeps its place. An event whose calendar no
strip names stands in the first strip.

On a phone the week shows one strip at a time: chips above the days choose
it, each named by its first calendar ("Office move +1"), and "All" shows every
ticked calendar. The chip is not kept.

**The layout** is the strips in order with their calendars, and which of the
person's own calendars are ticked. A calendar others share is ticked in the
person's view of it (`calendar_views`), on every device. The layout belongs to
the device:

- The browser keeps it (`calendar_layout:<person>`) and draws from it, so
  Calendar opens without another request and offline.
- Every change is also written to the device's settings on the server
  (`calendar_layout` of the [device scope](AUTH_ADMIN_SETTINGS.md#device-scope)),
  where it stays with the device's record: it goes when the device is removed
  or cleaned up, and an instance restore deletes it with the devices. A write that fails is made
  again with the next change or start. Writes go one after the other, so the
  last change is the one kept. The server keeps at most 64 strips of at most
  256 calendars each; a larger layout stays on the device, and Calendar says
  once that it cannot be copied.
- Before 0.40.20 the browser kept only which calendars were ticked
  (`calendar_selected_ids`); that choice counts until the device keeps a
  layout.

**Copying.** `GET /api/calendar/layouts` answers the person's other devices
that keep a layout, by last use, each with the fields that name it (kind, app
version, user agent), when it was last used and its layout; a calendar the
person neither owns nor reaches is left out, and so is a device with no strip
left. "Strips…" › "Copy from another device…" lists them; the chosen layout
replaces this device's, as it is at that moment. A device without a layout
asks once a day whether another device has more than one strip and then
offers them in the calendar list ("Use them here", "Not now") until the person
answers.

### What Calendar opens on

The view (day, work week, week, month), the period shown and the day picked are kept in
the browser; the strips and the ticked calendars are the
[device's layout](#strips-and-the-layout-of-a-device). Two user settings, which follow the account (Settings, Calendar
and ToDo), decide what the page shows when it comes back on screen:

- `calendar_return`: `stay` keeps the place; `period` shows the current week,
  or the current month in the month view, and keeps the picked day if it lies
  in it, otherwise picks today; `today` shows it and picks today.
- `calendar_return_after`: the minutes Calendar has to be out of sight first,
  `0` for every time. Out of sight means another page is open, or UniHub is
  in the background or closed; the time it was last on screen is kept in the
  browser.

The default is today after 15 minutes. The rule runs once each time the page
comes back; a day chosen meanwhile (a notification's event) is left alone,
and so is the place while the settings are not known (offline).

## Calendar-to-ToDo Projection

ToDo visibility is query-based and non-destructive.

An event appears in ToDo-oriented views when:

- `include_todos=true` is used where needed, and
- the event is either `is_todo_only=true` or otherwise selected by the frontend, and
- `respect_auto_todo=true` allows only calendars with `auto_todo_enabled=true`, and
- cancelled/done items are excluded when `include_done=false`.

Turning off `auto_todo_enabled` hides existing events from ToDo projections
without deleting the events.

**A repeating item in "Later".** ToDo's "Later" shows a repeating item once,
at its next date: the first open date per series (`series_key`) and calendar.
"Overdue" and "Today" keep every date, so a missed date stays until it is
ticked, and ticking a date brings the next one. This holds for UniHub's own
series and for synced ones; the view and list counts follow it, the ToDo
widget does the same ([Android](ANDROID.md#home-screen-widgets)), and the
calendar still shows every date.

### Moving a task to another date section

In ToDo's Open view the sections Overdue, Today, Later and No date are one
drag area with ToDo's lists in the sidebar
([P-33](agents/PROJECT-PREFERENCES.md#p-33-tasks-keep-their-date-sections-the-order-inside-a-section-is-the-users)).
A drop within a section is the person's own order. A drop in another section
changes the date with the routes an edit uses; the server has nothing of its
own for it:

| Dropped on | Request | Result |
| --- | --- | --- |
| Today | `PUT /api/calendar/events/:id` with `is_todo_only`, `start_time`, `end_time`, `all_day` | Due today: its time of day while that is still ahead, otherwise all day today, so a task from Overdue does not land there again; a task without a date becomes all day today |
| Later | `PUT …/:id/todo-status` with `time_moved` and a start, after the dialog | Opens "Move to another time"; Cancel changes nothing. No target for a task without a date |
| No date | `PUT /api/calendar/events/:id` with `is_todo_only: true`, `reminders: null` | The date and its reminders go. No target where the list keeps dated tasks only ("Tasks without a date stay in UniHub") or for a repeating task ("A repeating task keeps its date") |
| Overdue, Done | | No target |

- The row's menu has **Do today** and **No date** for the same, beside
  "Move to another time". Both are greyed with the reason while a move to
  another list waits; No date also where a drop on No date would be refused.
  Under the mouse the row's sun is Do today, and on a task due today it
  stays, lit, and is No date.
- A task moves to another section only for a person who edits it ("Can edit"
  or more) and while no list move of it waits; any other task reorders
  within its section. Offline, also when the connection drops on an open
  page, there are no handles and no Do today. A drop counts only with the pointer inside a section
  or on a list; the keyboard's arrows move into the next section too.
- Empty Today, Later and No date sections stay drawn while the list can be
  reordered, as a low card ("Drop here to do it today").
- The new date clears the task's hand rank, so it stands at its date's place.
  The write waits in the task queue behind a placement of the same task,
  shows at once, and a refusal puts the task back with the server's words.
  Writing back to a CalDAV list and its refusals are those of any edit
  ([Writeback](#writeback)).
- A task dropped on a list in the sidebar moves as "Move to another list"
  does ([Moving events](#sharing)); a list lights up only where the move can
  work.
- The notice's Undo writes the earlier date fields back, reminders included;
  the task comes back at its date's place, not its hand place. After "Move
  to another time" it then sets the state the task showed before, so the
  "Moved" mark goes too. Undo after a
  move to another list moves it back, and while the calendar server has not
  confirmed the move the notice offers "Cancel move" instead.

## Repeating events in UniHub's calendars

From 0.32.0 an event or task in a UniHub calendar can repeat. Calendars synced
from a provider keep getting their repeating events from the provider
([Sync](#sync), [Writeback](#writeback)). The request and response shapes,
with every error code, are in `api/src/contracts/calendar-series.ts`.

- **Storage.** A series is one `calendar_series` row holding the iCalendar
  text, with one `calendar_events` row per date from 365 days back to 730
  days ahead (at most 1,100 dates), the same window and the same engine
  (`calendar-ical.ts`) as synced series. `services/calendar-series.ts`
  applies the series to its rows in place by recurrence key: a date found
  keeps its row and id, with its ToDo state, subtasks, attendees, order and
  reminders; a new date is inserted. Every reader (the calendar, ToDo,
  widgets, offline, search, reminders, free/busy) reads rows, so each date
  behaves like a single event there; search shows each date.
- **Daily extension.** Once a day per calendar with series, from the
  calendar sync pass, the dates that came into the window are added; nothing
  is changed or removed, and a date that falls out of the window keeps its
  row as history. A calendar whose owner has Calendar off waits a day.
- **Rules.** Daily; weekly on any weekdays; monthly on one day (months
  without that day are skipped, as RFC 5545 says) or on one ordinal weekday
  (first to fourth, or last); yearly. Interval 1 to 99; ending never, after 1
  to 999 dates, or on a date (the end of that day in the series' zone). The
  week starts on the person's `week_start`. Anything else is refused
  (`RRULE_UNSUPPORTED`); hourly rules, extra dates (`RDATE`) and "this and
  following" are not offered.
- **Time zone.** A series keeps its creator's time zone (`time_zone`, an IANA
  name; the person's own when left out), so 09:00 stays 09:00 across a
  daylight-saving change there, and people elsewhere see the same instants.
  An all-day series repeats dates in that zone and is on those dates for
  everyone.
- **One date or all.** `PUT` and `DELETE` of a date take `scope`
  (`occurrence`, the default, or `series`). One date is changed as an
  exception in the series and its row; a changed date keeps its own time when
  the series' time moves later. All dates changes the series and every date
  in the window, keeping ids and each date's state; a move of the series'
  time moves every date's key with it. Attendees are each date's own, also
  when all dates change. Switching all dates between all-day and timed, or
  changing the rule, treats the dates as new: a date that leaves the rule and
  holds something of its own (a ToDo state, subtasks or attendees) goes to
  the bin as a single event, one that holds nothing is removed. `repeat:
  null` keeps the edited date as a single event and puts the series in the
  bin; `repeat` on a single event makes it the first date of a series.
- **Deleting.** One date adds an `EXDATE` to the series and moves its row to
  the bin; restored, it comes back as a single event with what it held (the
  series keeps the gap). All dates go to the bin as one item with the series
  and every row, and come back as the series with the same ids. A calendar
  deleted to the bin takes its series with it.
- **Moving.** A series moves only whole, to a UniHub calendar of the same
  owner; one date never moves to another list (`409 SERIES_MOVE_REFUSED`).
- **Reminders.** The event's reminders are the series' `VALARM`s on every
  date (one date's in its exception). Anyone else's own reminders are for the
  whole series or for one date, which wins ([Reminders](#each-persons-reminders)).
- **Who.** `edit` creates, changes and deletes series and dates;
  `contribute` adds subtasks to one date; `read` sets its own reminders.
- **Old values.** A local event that held a `recurrence` value written by
  an API client before 0.32.0 stays a single event; that value was never
  expanded and still is not. The repeat mark and the "This event" or "All
  events" choice follow `series_id` for local events.
- **Backups.** The instance backup carries series as stored; [Export my
  data](DATA_EXPORT.md) writes each series once in its `.ics`, as it is
  stored.

## Shared, group and organisation calendars

From 0.32.0 a calendar kept in UniHub can be shared with people and groups.
Calendars synced from a provider (CalDAV, subscriptions) are shared at the
provider, never through UniHub (`400 CALENDAR_NOT_SHAREABLE`; a grant on one
reaches nobody). A task list is a calendar, so the same holds for ToDo
lists. The request and response shapes, with every error code, are in
`api/src/contracts/calendar-shares.ts` and
`api/src/contracts/calendar-ownership.ts`.

**Three kinds of calendar.** A person's calendar belongs to them (`user_id`).
An organisation calendar belongs to nobody: an administrator makes it, for
example for holidays or a support rota. A group calendar is a calendar
nobody owns that names a group (`group_id`); deleting the group turns it
into an organisation calendar and keeps everything in it. Every row of a
calendar (events, subtasks, attendees, settings, bin items) carries its
owner's `user_id`, NULL without a person, whoever wrote it; that keeps a
person's backup, Delete data, deletion and a hand-over correct.

### Levels

A person's level on a calendar is one of six; each includes the ones
before. The access service (`services/access.ts`, kind `calendar`) answers it
from the grants to the person, to their groups and to Everyone, at the most
any of them gives. A grant made to one person (stored as `only:<level>`)
replaces their groups' and Everyone's in either direction; removing it
restores those. A person's grant made before 0.42.1 stays additive, also
when its level is changed (as does the edit grant a hand-over leaves the
previous owner), and the share dialog marks it. Ownership,
mandatory management (owner, administrator, group manager) and archive
limits still apply.

| Level | Shown as | May |
| --- | --- | --- |
| `freebusy` | Sees busy times | Start, end and all-day of each event as "Busy"; no tasks, no titles |
| `titles` | Times and titles | As busy times, with the title. No notes, location, task details or undated tasks |
| `read` | Can read | Everything; their own reminders and change notifications. A task or subtask given to them: its state (To do, In progress, Done) and handing it back |
| `contribute` | Can add subtasks | Read, and add subtasks to events and tasks; the subtasks they added are theirs to change, tick and remove. Not: create, change the time, title or any other field, tick the item, touch another person's subtask, reorder, delete. Their own subtasks: also give them to someone and set their due day |
| `edit` | Can edit | Create, change, tick and delete events and tasks (one date or all), every subtask, the calendar's bin; give tasks and subtasks to people |
| `manage` | Can manage | Edit, and share within their reach (also while giving a task), rename and set the default colour |

Without a grant:

- The owner of a person's calendar manages it. Deleting it is the owner's
  alone, and so is offering it, apart from a group manager's
  [hand-over](#change-of-owner-and-archive).
- A manager of a group manages that group's calendars.
- Administrators (`calendars.manage`: administrators and the owner of the
  installation) manage organisation and group calendars. A person's calendar
  shared with someone they see only by name and counts under Admin ›
  Calendars, where they hand it over or archive it; its content only through
  a share of their own. A person's calendar nobody shares is out of their
  reach.
- An **archived** calendar caps every level, the owner's too, at `read`
  (`freebusy` stays `freebusy`).

Free/busy holds everywhere: the event list, an event by id, the offline
copy, widgets and notifications carry only the times and "Busy", tasks
without a date are left out, and search leaves such a calendar out. Each
date of a series is redacted like any event.

### Sharing

Anyone with `manage` gives a person, a group or Everyone a level, changes it
or removes it (`PUT /api/calendar/calendars/:id/shares`). Reach is as for
[shared address books](CONTACTS.md#who-may-do-what): an administrator
shares with anyone, a group or Everyone; anyone else only with the groups
they are in and the active people in those groups (any active person under
the policy `calendar.reach`, [Team tasks](#team-tasks-assigning-projects-and-boards)),
never Everyone (`403
SHARE_OUT_OF_REACH`). Raising a share counts as sharing; lowering or
removing one is open to anyone who manages. The owner holds no share
(`SHARE_IS_OWNER`).

Access is asked on every request, and every write asks it again inside its
transaction after locking the calendar's row in share mode, so a share
removed while a write waits refuses the write. A write to another person's
calendar is refused while that person has Calendar off, as their own writes are. A calendar the person
cannot see answers `404 CALENDAR_NOT_FOUND`, one they see but may not change
that way `403 CALENDAR_FORBIDDEN`. After a share, a group membership, a
group calendar created, renamed, deleted or restored, a hand-over, an
archive or a deactivation, the people concerned get the hint
`calendar.shares` and their pages refetch; a write sends `calendar.changed`
to everyone who reaches the calendar, the writer's other devices included. A device's offline copy loses a
calendar no longer shared at its next refresh, a widget at its next refresh.

**Where shared calendars appear.** `GET /api/calendar/calendars` lists the
person's own calendars, then those others share with them (directly, through
a group or Everyone) and the group calendars of the groups they manage, each
with `permission`, `owner_kind`, `owner`, `group`, `archived`, the person's
`view` and a pending `offer`. A calendar offered to the person and not shared
with them is listed too, at `freebusy` with its offer and nothing else, until
they answer. Administrators find every other calendar under Admin ›
Calendars only. The events of reached calendars the person has on are in
`GET /api/calendar/events`, ToDo, search, the offline copy and the widgets.

**The person's view.** Each person turns a calendar they reach on or off,
picks their own colour for it and switches "Notify me of others' changes"
(`PUT /api/calendar/calendars/:id/view`), on every device. For the owner the
on/off and colour stay the calendar's own settings; only the notification
switch is in the view. The order of tasks is each person's own.

**Moving events.** An event moves only between calendars of the same owner:
a person's own calendars (UniHub and synced alike, also when one of them is
shared), or calendars no person owns. Anything else is refused (`409
CALENDAR_MOVE_SHARED`). A new event or task goes into any calendar the person
may edit. RSVP and `POST /api/calendar/events/:id/move` stay for one's own
events.

### Group and organisation calendars

- **Creating.** An administrator makes an organisation calendar, or a group
  calendar for any group (Admin › Calendars); a group's manager makes one for
  their group (the group's page, Calendars). A group may have several. A
  group calendar starts with a `contribute` share to the group, so every
  member sees it and adds subtasks; a group ToDo list starts with `edit`, so
  every member changes its tasks. A manager raises or lowers that share and
  shares further like anyone who manages. An organisation calendar starts
  unshared: it reaches people once an administrator shares it, for example
  with Everyone.
- **Members.** Joining the group gives its level at once; leaving takes it
  away, and the person's own reminders there stop (nothing is deleted).
- **No approval.** Changes take effect at once.
- **Deleting.** A group's manager or an administrator deletes a group
  calendar, an administrator an organisation calendar
  (`DELETE /api/calendar/shared-calendars/:id`). It is hidden at once and
  deleted nothing for good; administrators restore it with its events and
  shares under Admin › Calendars › Deleted. After the shared bins' time (as
  for [a book's bin](CONTACTS.md#deleting-a-book-and-each-books-bin): 30
  days, or longer while a bin minimum applies) the hourly purge deletes it
  with its events, bin and shares.

### A calendar's bin

An event or task deleted from a calendar goes to the bin with the calendar
named on it (`bin_items.calendar_id`). For a person's calendar it is also in
the owner's own bin, under the owner's retention. Everyone who may edit the
calendar lists it (`GET /api/bin?calendar=<id>`; `403` below edit), restores
items into that calendar under the same checks as a write, deletes them for
good and empties it (`POST /api/bin/empty` with `{ "calendar": "<id>" }`),
each under their own Calendar switch and `bin.delete` rule. Deleting for good
and emptying need the owner's `bin.delete` rule as well: the stricter of the
two holds (`403 POLICY_FORBIDS`). A calendar nobody owns keeps its items as a book's bin does (above).

A restored event comes back with its row, subtasks, attendees and the
owner's ToDo order. The bin also keeps [each person's own
reminders](#each-persons-reminders), of a series those for all dates and for
single ones, and gives them back, whoever deletes or restores, to those who
may still read the calendar it comes back to; no answer and no list tells
anyone of another's. Other people's place for it in their own task order
starts afresh.

### Each person's reminders

The event's reminders (its column, a series' `VALARM`s) are the calendar
owner's. Anyone else with `read` or more sets their own through the event
route (`calendar_reminders`), for one event or for every date of a series.
One rule everywhere: a person's own row wins (one date's before its
series'); without one, the owner gets the event's reminders and nobody else
gets any. Someone creating an event in another person's calendar gets the
reminders they send as their own. When the repeat is taken off an event, the
date that stays keeps everyone's own reminders for all dates, unless they set
others for that date. Events of group and organisation
calendars have only personal reminders. The scheduler queues reminders per
person and checks the person's access again when one is queued and when it
is delivered, so a person whose access ended gets nothing; nothing is
deleted when access ends. It reads only events written since its last pass
and schedules them for everyone; whether Calendar is on, the calendar shown
and a device registered is asked when a reminder is due, so changing those
schedules nothing again. One's own reminders mark the event as written, and
so do a hand-over and coming back from the bin.

### Notifications of others' changes

The kind `calendar-change`, off until the person switches "Notify me of
others' changes" on for a calendar (their own calendars too). It tells them
that someone else created, changed, ticked, added a subtask to or deleted an
event or task there, never about their own changes: "<name> changed
<title>", or "A shared calendar changed" at the notification detail none.
There is at most one per event (or series) and person in ten minutes; a
change to all dates of a series is one. It expires after a day, and access
and the switch are checked again at delivery. See [PWA](PWA.md) for the
detail levels and the app lock.

### Change of owner and archive

A person's UniHub calendar can change its owner at any time. Calendars
nobody owns are handed over by administrators only; synced calendars have
no owner change.

- **Offer.** The owner offers the calendar to one active person within their
  reach who has the Calendar module
  (`POST /api/calendar/calendars/:id/hand-over` with `to`). There is one
  pending offer per calendar (`409 OFFER_PENDING`) and no expiry. The
  recipient accepts (`POST …/hand-over/accept`; reach, activity and the
  module are checked again) or declines; the offerer withdraws
  (`DELETE …/hand-over`). Deactivating either person, or archiving the
  calendar, ends the offer.
- **A group's manager.** A manager of a group that holds `read` or more on a
  person's calendar offers it, or with `now: true` hands it over at once, to
  an active member of that group, themselves included. Free/busy is not
  enough. Never an administrator's calendar, never to the organisation,
  never archive.
- **Administrators** (`calendars.manage`, with their password) hand over at
  once any calendar on Admin › Calendars to an active person, to the
  organisation, or into its owner's bin
  (`POST /api/admin/calendars/:id/hand-over` with `to`: a person's id,
  `organisation` or `bin`), and archive or unarchive it
  (`PUT /api/admin/calendars/:id/archive`). An administrator's calendar is
  the installation owner's alone to act on (`403 ADMINS_OWNER_ONLY`).
- **What a hand-over does**, in one transaction under the calendar's row
  lock: the calendar goes to the new owner's local account (or to nobody),
  and its events, subtasks, attendees, bin items and settings follow (to the
  organisation the settings are deleted). The shares stay, the new owner's
  own share goes, and the old owner keeps `edit`, which the new owner may
  remove. The events' reminders become the new owner's; the old owner gets a
  copy as their own, for a repeating event also for its later dates, and
  anyone's own reminders keep winning. An event in the bin at that time comes
  back with them as the old owner's own only; the new owner has none on it
  until they set some. A group
  calendar handed to a person or the organisation loses its group link; the
  group's share stays. It is refused while a move of one of its events is
  pending.
- **Told and recorded.** The kind `calendar-ownership` tells the recipient of
  an offer, the old owner after an accept or a hand-over at once ("<calendar>
  now belongs to <name>"), and the owner after an archive; never the person
  who acted, "A calendar's owner changed" at the detail none. A hand-over at
  once and every administrator action leave a security log entry
  ([Auth and admin](AUTH_ADMIN_SETTINGS.md#security-log)).
- **Archive.** Read-only for everyone, the owner included: no event,
  subtask, tick, share, offer, move into or out of it, RSVP or delete.
  Everyone it is shared with still sets their own reminders on its events,
  which are theirs, not the calendar's; the owner's reminders belong to the
  event and are refused like any other change. Removing the calendar account that holds it, and
  Settings › Delete data for Calendar, are refused (`403 CALENDAR_FORBIDDEN`)
  until an administrator unarchives it or hands it over. Reading and the
  person's own view go on; the owner of a person's calendar still changes
  its name and colour, nothing else (on/off stays the browser's own choice).
  Its series keep growing daily. Only
  administrators unarchive; the administrator's `bin` target still bins an
  archived calendar, and deleting the person removes it with their data.
- **When a person leaves**, an administrator decides for each of their
  shared calendars before Deactivate or Delete; who deletes their own account
  leaves every shared one to the organisation
  ([Auth and admin](AUTH_ADMIN_SETTINGS.md#deactivate-delete-and-devices)).
- **A change at the moment of any hand-over** is refused with
  `409 CALENDAR_EVENT_CHANGED` when the event's owner changed under it; the
  page reloads and the person tries again. A new event goes to the new owner.

## Team tasks: assigning, projects and boards

From 0.39.1 a task or a subtask in one of UniHub's own task lists can be
given to one person, and a subtask can have a due day. These are for a UniHub
calendar with "Show its events in ToDo" on; a calendar answers
`takes_assignees` and the screens follow it. A list synced from a provider,
or a calendar with tasks off, refuses both (`400 TASK_NOT_ASSIGNABLE`,
"Assignees and due dates are for UniHub's own task lists."), and the screens
show the controls greyed with that reason. In progress is allowed on every
list, provider lists included (below).
The service is `api/src/services/task-assign.ts`; the shapes and errors are
in `api/src/contracts/tasks.ts`.

- **A project is a task with subtasks.** There is no flag. Its progress
  ("3 of 7 done") counts its done subtasks; finishing every subtask does not
  finish the task, its owner ticks it.
- **States.** A task is To do (`todo_status` null), `in_progress` or `done`;
  `in_progress` counts as open in the list, ToDo's sections, reminders, the
  order and the widgets. Saving an edit or "Move to another time" keeps a
  task in progress, done or cancelled, with the time it was done. A subtask
  answers `state` (`open`, `in_progress`,
  `done`); a done subtask is never in progress. A subtask that becomes in
  progress makes its task in progress in the same write, unless the task is
  done or cancelled. The subtask's answer does not carry the task, so the
  pages fetch the lists again after it.
- **Three clicks.** On the screens a click on a task's mark or a subtask's
  box takes it to the next state: to do, in progress, done, and a done one
  opens again. The subtask's box sends `state`, not `is_done`. "Mark done" in
  a row's menu, "Move to Done" in a board line's and a drag on the board
  finish in one step. Who may click is who may set the state (below), on any
  list.
- **In progress is a note kept in UniHub**, not a record of time: nothing
  but the state is stored, and it is never sent to a provider. On a list
  synced from a calendar server a sync rewrites only the event's own fields,
  so the state stays until the provider deletes the event or it leaves the
  sync window, when the row goes with it. The copy UniHub keeps of its own
  additions to such a task does not hold In progress, so the bin does not
  keep it; after the bin it reads To do.
- **"Assigned to me" and the boards** are views of the list ToDo already
  loads; there is no read route of their own. "Assigned to me" lists the open
  tasks and subtasks given to the person in date order, without a hand
  order. The Board shows the chosen list or every list shown in ToDo, lists
  from a calendar server included, or one project, in three views
  ([UI acceptance](UI_ACCEPTANCE.md) T-10 and T-11). By project, the
  default, has a card per task with subtasks and "Single tasks" for the
  rest. By state has what is in progress and the newest done in its first
  column and what waits as project cards beside it. By person has "Free to
  take" and a card per person who holds an open item. Each item takes its
  rights and its assignee picker from its own list and, where the board
  holds several lists, names its list in its colour; an item of a list that
  takes no assignees stands under "Free to take" with "Assign…" greyed under
  the reason, and giving an item to a person who does not see its list is
  refused with the server's words. Every circle and state entry sends the
  flags of the table below as the item's list and holder ask for. A drop on
  another state or person changes only that; within a state it changes the
  person's own hand order (a project's subtasks share theirs, which only
  those who may edit the list change).
- Calendar's event dialog offers no assignee for the event itself; its
  subtasks have the controls. The ToDo widget does not list subtasks given
  to the person.

**What the API answers.** An event and a subtask carry `assignee: { id,
name, sees } | null` and `assigned_by_name`. `sees` is false when that person
no longer reads the list (their share removed, out of the group, Calendar
off for them, deactivated); it is asked of the access service on every
read, and nothing is rewritten when access ends. A subtask also carries
`state` and `due_date` (`YYYY-MM-DD` or null; `is_done` stays for older
pages). At free/busy all of it is empty.

### Who may do what

| Action | Needs |
| --- | --- |
| Give, change or remove a task's assignee | `edit` on the list |
| Give, change or remove a subtask's assignee; set its due day | `edit`, or `contribute` and a subtask the person added |
| Set a task to To do, In progress or Done | `edit`, or being its assignee |
| Set a subtask's state | `edit`, `contribute` and a subtask the person added, or being its assignee |
| Start a subtask (set it In progress) | as for its state; the same write sets its task to In progress, whatever the caller may do to the task itself, unless the task is done or cancelled |
| Take an item by starting it (`claim: true` with In progress): an open task or subtask nobody holds on a group's list | being a member of the group, `read` or more; the same write makes the caller its assignee, its task's assignee unchanged. Not a member, held by someone else or closed (a subtask of a done or cancelled task is closed with it): `409 TASK_UNAVAILABLE` and nothing changes. The list's `group.member` says whether the page sends it |
| Free an item by moving it back (`release: true` with To do: a task's `todo_status` null, a subtask's `state` `open`) | being its assignee while it is In progress: the same write clears the assignee and tells whoever gave it. Someone else's item, or one not In progress (a stale board): `409 TASK_UNAVAILABLE` and nothing changes. With another state, with `claim` or with `assignee_id`: `400`. A state write with neither flag never changes an assignee |
| Give a free item from the board (`if_free: true` with `assignee_id`: "Give a free item" and a drag out of Free in By person) | the right to assign it, as above; it goes through only while nobody holds the item and it is open. Held by someone else or closed (a stale board): `409 TASK_UNAVAILABLE` and nothing changes. With no person or with `claim`: `400`. Without the flag an assignment replaces the holder, as before |
| Hand an item back (remove oneself) | being its assignee |
| Be given an item | active, Calendar on, `read` or more on the list |
| Share the list while giving an item | `manage`, and the person within the caller's [reach](#sharing) |

Everything else about a task (title, date, cancel, delete, move, reorder
subtasks) keeps its [level](#levels). A subtask counts as the person's own
only while they hold `contribute` or more: someone lowered to `read` changes
a subtask they added only as its assignee.

**The assignee's write** is the one path below `edit`. Inside the write's
transaction the calendar is locked and the level asked again at `read`, the
an archived calendar refuses it, and the locked
row's assignee must be the caller. The assignee sends only To do, In
progress or Done for a task, a subtask's state, or `assignee_id: null` for
the item; anything else answers `403 CALENDAR_FORBIDDEN`. The ToDo widget
lets the assignee tick the task (`can_tick`), unless the calendar is
archived.

**Giving an item to someone who cannot see the list.** With `share:
'contribute'` the person first gets a "Can add subtasks" share, in the same
transaction and through the share dialog's own checks (`manage`, a UniHub
list, not the owner, reach); a refusal leaves neither the share nor the
assignment. Without `share`, such a person answers `409
ASSIGNEE_CANNOT_SEE` with `details.can_share`: true when the caller manages
the list, otherwise the screens tell them to ask its owner. `share` for such a person from a caller below `manage` answers `403
CALENDAR_FORBIDDEN`. The policy
`calendar.reach` ([Auth and admin](AUTH_ADMIN_SETTINGS.md#data-safety-policies))
decides whom a member may share with, and so give tasks to: people in their
own groups (default) or any active person in the organisation. It lifts only
the test for a person; a group still needs membership, Everyone an
administrator, and address books are not affected. It applies to the share
dialog and its candidates too.

### Notices

One kind, `task-assigned`, addressed to one person and never to whoever
acted:

- "Task for you" to the person an item is given to;
- "Task done" to whoever gave it, when someone else sets it done;
- "Task handed back" to whoever gave it, when its assignee hands it back.
  On a group's ToDo list the menu of a task one holds offers "Hand back task",
  beside "Take task" for a free one; on a person's list the screens offer
  none, though the server lets an assignee clear their own assignment.

Taking an item from someone tells them nothing; the new assignee is told. A notice is delivered only
while its recipient still reads the list (and, for "Task for you", is still
the assignee), under the Calendar module, the calendar's notification switch
and the person's reminder detail (at none without the title). "Notify me of
others' changes" does not apply to it; the person who gets a notice of their
own is left out of that write's change notice. It expires after 7 days.

### What happens later

| Event | Result |
| --- | --- |
| The share is removed, the person leaves the group, Calendar is turned off for them, they are deactivated | The item stays given to them. They no longer get it, their write answers 404 and a notice to them is not delivered; editors see the initials greyed with "no longer sees this list" and give it to someone else or leave it. When access returns, so does the item. |
| The person is deleted | The foreign key sets the assignee to nobody on tasks and subtasks. Nobody is told. |
| The list is handed to a new owner or to the organisation | Assignments stay. |
| The list is deleted to the bin and restored | It comes back with its assignments but unshared, like any list from the bin: the people its items are given to see them again once it is shared again. |
| A task goes to the bin and comes back | With its assignee, state and due days; an assignee or giver who no longer exists comes back as nobody. A date of a series that leaves the rule goes to the bin when it has an assignee. |
| The task moves to another list of the same owner | The assignment moves with it; `sees` says whether the assignee reaches the new list. |
| The task is to move to a provider's calendar | Refused while it is assigned or has a subtask with an assignee or a due day: `409 TASK_PLANNED`, "A task that is assigned or has planned subtasks stays in UniHub's lists." In progress moves with it. |

### Routes and errors

Both new routes use the task routes' spec (`routes/calendar-tasks.ts`: the
Calendar module, a small body).

| Method | Path | Does |
| --- | --- | --- |
| PUT | `/api/calendar/events/:id/assignee` | Body `{ assignee_id, share? }`: gives, changes or (`null`) clears the task's assignee; answers `{ event }` |
| GET | `/api/calendar/calendars/:id/assignees?q=` | At `contribute` or more: the people who read the list now (matching `q`); with a search text also at most 20 people within the caller's reach who cannot see it, each with `sees: false` and `offer: 'share'` (the caller manages the list) or `'ask_owner'` |
| PUT | `/api/calendar/events/:id/todo-status` | Also `in_progress`; the assignee's write below `edit` |
| POST, PUT | `/api/calendar/events/:id/subtasks…` | Also `assignee_id` (with `share`), `due_date` and `state` |
| GET | `/api/calendar/calendars` | `takes_assignees` on each calendar |

Errors: `404 TASK_NOT_FOUND`, `403 CALENDAR_FORBIDDEN`, `400
TASK_NOT_ASSIGNABLE`, `409 ASSIGNEE_CANNOT_SEE`, `403 SHARE_OUT_OF_REACH`,
`404 USER_NOT_FOUND` (no such active person), `409 ASSIGNEE_UNAVAILABLE`
(Calendar and ToDo are off for that person). Every write ends like any
other event write: everyone who reaches the list refetches, so a board
follows another person's move without a reload.

**Elsewhere.** The offline copy carries the state, due days and assignees,
read-only. The instance backup carries all of it. [Export my
data](DATA_EXPORT.md) writes `STATUS:IN-PROCESS` and a subtask's `DUE`, never
who an item is given to or by whom.

## API Endpoints

All endpoints require an authenticated session. Write endpoints require
`X-CSRF-Token`.

### Accounts

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/calendar/accounts` | List accounts |
| POST | `/api/calendar/accounts` | Create a `local` account with a default calendar, connect a `caldav` account (`username`, `password`, optional `url`), or add an `ics` subscription (`url`) |
| PUT | `/api/calendar/accounts/:id` | Update account email/display name; `is_active` pauses or resumes sync |
| POST | `/api/calendar/accounts/:id/sync` | Sync now |
| GET | `/api/calendar/accounts/:id/calendars` | The server's calendars now, each in UniHub or taken out ([Calendars of an account](#calendars-of-an-account)) |
| PUT | `/api/calendar/accounts/:id/calendars` | `{ external_id, in_unihub, confirm? }`: take a calendar out of UniHub or back in |
| DELETE | `/api/calendar/accounts/:id` | Delete account, its calendars, and linked events (nothing is deleted on a server) |
| GET | `/api/mail/accounts/:id/calendar` | Calendar of a mail account: status, server, calendars, event count |
| PUT | `/api/mail/accounts/:id/calendar` | `enabled` turns it on or off; `caldav_url` sets the address (`''` finds it again, omitted keeps it). For a Microsoft 365 mail account it connects the `graph` account, for a Google mail account a `caldav` account at Google's CalDAV with the mailbox's sign-in; either replaces another calendar the account had. `ews_url` (in place of `caldav_url`) connects an `ews` account at that Exchange address and `shared` sets its colleagues' calendars ([Exchange on-premises](EXCHANGE.md#what-is-stored)) |

The backend refuses to delete the last local calendar account for a user; the
account's menu greys **Delete account** out with the reason.
Calendars of server accounts are created at their server through UniHub;
they are not renamed or deleted in UniHub.

### Calendars

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/calendar/calendars` | List own calendars with account metadata, then the calendars the person reaches, each with its [access fields](#sharing) |
| POST | `/api/calendar/calendars` | Create calendar under an account; under a server account at its server |
| PUT | `/api/calendar/calendars/:id` | Update name/color/visibility/auto-ToDo/primary of an own calendar; a server calendar's colour goes to its server first ([Colour](#colour)) |
| DELETE | `/api/calendar/calendars/:id` | Move an own UniHub list and its events (and series) to the bin, as one group; its shares go. Refused while archived |

| GET | `/api/calendar/layouts` | The [layouts](#strips-and-the-layout-of-a-device) of the person's other devices, for copying to this one |

The backend refuses to delete the last calendar in an account, and names
**Delete account** as the way out only where the person has another UniHub
account: their only one cannot be deleted either. When the last one is handed
over, the person's next request makes a new Default in the account they have.

An entry of `attendees` that is no address is refused by name
(`400 ATTENDEE_INVALID`) before anything is written, here or at a calendar
server.

### Sharing, group and organisation calendars, owner

These routes need the Calendar module, except the administrator's.

| Method | Path | Purpose |
| --- | --- | --- |
| GET, PUT | `/api/calendar/calendars/:id/shares` | The shares; give, change or (`permission: null`) remove one (manage) |
| GET | `/api/calendar/calendars/:id/share-candidates?q=` | People and groups within the caller's reach without the calendar's owner, at most 20 each (manage) |
| GET | `/api/calendar/calendars/:id/assignees?q=` | Who its tasks can be given to ([Team tasks](#team-tasks-assigning-projects-and-boards); contribute) |
| PUT | `/api/calendar/calendars/:id/view` | The caller's own on/off, colour (`null`: the calendar's) and `notify_changes` (any level; for the owner only `notify_changes`) |
| POST | `/api/calendar/shared-calendars` | An organisation calendar (`calendars.manage`), or with `group_id` a group calendar (`calendars.manage` or a manager of that group) |
| PUT, DELETE | `/api/calendar/shared-calendars/:id` | Name and default colour (manage); delete a group or organisation calendar (a manager of its group, or `calendars.manage`) |
| POST, DELETE | `/api/calendar/calendars/:id/hand-over` | Offer (`to`; a group's manager also `now`); withdraw or decline |
| POST | `/api/calendar/calendars/:id/hand-over/accept` | The recipient accepts |
| GET | `/api/admin/calendars` | Admin › Calendars: every calendar no person owns (deleted ones too) and every person's calendar shared with someone, by name and counts (`calendars.manage`) |
| POST | `/api/admin/calendars/:id/restore` | A deleted group or organisation calendar back with its events and shares (`calendars.manage`) |
| POST | `/api/admin/calendars/:id/hand-over` | At once to a person, `organisation` or `bin`, with the administrator's password (`calendars.manage`) |
| PUT | `/api/admin/calendars/:id/archive` | `archived: true \| false`, with the administrator's password (`calendars.manage`) |

### Events

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/calendar/events` | List events |
| GET | `/api/calendar/events/:id` | Load one event/to-do the person owns or reaches, including subtasks and attendees; a date of a UniHub series also answers `repeat` and `time_zone` |
| POST | `/api/calendar/events` | Create event or to-do; `repeat` (and `time_zone`) makes it the first date of a [series](#repeating-events-in-unihubs-calendars) |
| PUT | `/api/calendar/events/:id` | Update event fields and attendees; `scope` (`occurrence` or `series`) for recurring server events and UniHub series, `repeat` to add, change or (`null`) stop a UniHub series. Answers `{ event: null, replaced: true, scope: 'series' }` when a synced series' time change rebuilt the occurrences and the edited id is gone. `calendar_id: null` is refused (400) for an event linked to a server copy |
| PUT | `/api/calendar/events/:id/todo-status` | Update `todo_status`, optionally moving time; below edit, the task's assignee ([Team tasks](#team-tasks-assigning-projects-and-boards)) |
| PUT | `/api/calendar/events/:id/assignee` | Give, change or clear the task's assignee ([Team tasks](#team-tasks-assigning-projects-and-boards)) |
| PUT | `/api/calendar/events/:id/rsvp` | Check a connected invitation with `preview: true` or respond as the verified invited mailbox. An arbitrary attendee email is refused |
| DELETE | `/api/calendar/events/:id` | Move the event or task to the bin (`bin_item_id` in the answer); a synced one is deleted at its server first. `?scope=occurrence\|series` for recurring server events and UniHub series. `404` when the person does not reach it; sent again while it is in the bin, it answers the same item |

Event query parameters:

| Parameter | Behavior |
| --- | --- |
| `include_todos` | Include standalone to-do events |
| `include_done` | Defaults to true; false hides `done` and `cancelled` |
| `range_start`, `range_end` | Date range overlap filter |
| `calendar_ids` | Comma-separated calendar IDs |
| `respect_auto_todo` | Filters out calendars where auto-ToDo is disabled |
| `visible_only` | Filters out hidden calendars |

Supported event payload fields include `title`, `description`, `start_time`,
`end_time`, `all_day`, `location`, `color`, `recurrence`, `reminder_minutes`,
`reminders`, `is_todo_only`, `calendar_id`, `attendees`, `repeat`,
`time_zone`, `scope` and, on create, `source_email_id`. The event routes serve
every calendar the person reaches, at the [level](#levels) each write needs;
on a calendar the person does not own, `reminders` are their own. Every
event carries `series_key` (a UniHub series' id, a synced object's UID, or
null), an all-day one its `start_date` and `end_date`, and every subtask `created_by` and `created_by_name`. Events and
subtasks carry the [team task fields](#team-tasks-assigning-projects-and-boards).

## Tasks from email

Since 0.20.0 a task or event can be made from an email (**Add task** in the
mail reader). `POST /api/calendar/events` with `source_email_id` checks that
the email belongs to the user and stores, next to the id, a snapshot of the
email's header in `source_email_json`: subject, sender, date, the file names
of up to eight regular attachments and the account address. Events are
returned with `source_email` (`{ email_id, subject, from_name, from_address,
received_at, attachments, account, available }`); `available` says whether
the email still exists, so the task keeps its context after the email is
removed by the user or by Sync policy. There is no foreign key: a
calendar-only restore does not depend on mail. The mail side shows the link
too: `GET /api/mail/emails/:id` returns `tasks` and the list returns
`task_count`. With Calendar and ToDo off for the person, Mail offers no Add
task (menu, reader, draft, swipe); a swipe set to Add task then does nothing
and keeps its setting.

Lists in the ToDo page are the user's local calendars; **New list** in the
dialog creates one. A task with a day appears in that calendar and is
reminded at its time (all-day tasks at 09:00); without a day it is
`is_todo_only`.

Backups export both fields. On restore the link is written as archived and,
once the mail section is restored, follows a restored email's new id; a
calendar-only restore keeps the id and the snapshot. The offline snapshot
includes both fields, and the app derives `source_email` from them.

## Notifications and Offline Reading

Enabled devices receive Web Push for new events/to-dos and due reminders. The
server persists reminder schedules, checks due work every 30 seconds, and
rechecks visibility, cancellation and completion before delivery. Notification
links use `/calendar?event=<id>` or `/todo?event=<id>` and open the referenced
item, also one of somebody else's calendar the person can see, after a detail
request that answers only what they may read, even when it falls outside the
currently displayed calendar range. ToDo shows somebody else's task on its
row. A reminder says how long before the start
it is in minutes or whole hours, and from a day on the day and the time on the
person's clock; an all-day event only its day. Without a saved time zone the
server does not know that clock: the text stays at hours or minutes, and an
all-day event's day is told as it is in the event's own zone, or left out when
that is not known either. See [PWA notifications](PWA.md) for delivery
timing and platform limits.

Since 0.24 each calendar can be switched off for notifications (calendar
setting `notify_enabled`, Settings → Notifications), and the person's reminder
detail level (`reminder_notification_detail`: full, or none for just "Event reminder"
without the title) applies to reminders and new items alike. Both are applied
on the server before delivery; the page's own reminders while it is open follow
them too. Three general settings shape the calendar: the first day of the week
(`week_start`: Monday, Sunday or Saturday), the reminder a new event starts
with (`default_event_reminder`, at the event's time by default) and how long a
new event lasts (`default_event_length`, minutes, one hour by default). In the
event's window the buttons under Start and End (15 min, 30 min, 1 h, 2 h) set
the end from the start in time that really passes, also on a night the clocks
change, and "All day" makes it an all-day event, whose Start and End are dates
only. In a new event and in one opened to edit, the end follows a changed
start and keeps the length until the person types an end; an end typed by hand
leaves no length chosen unless it matches one. "All day" turned off again brings the times back
(an event stored as all-day gets 09:00 to 10:00).

Opt-in offline snapshots contain calendar accounts, calendars, events/to-dos,
attendees and subtasks, and the calendars the person reaches with their view
and level (free/busy as "Busy" without tasks). The offline view applies calendar visibility, date and
to-do filters to the saved records and remains read-only. Dark mode preserves
existing calendar colors; defaults for newly created calendars use blue.

### Subtasks

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/calendar/events/:id/subtasks` | List subtasks |
| POST | `/api/calendar/events/:id/subtasks` | Create subtask |
| PUT | `/api/calendar/events/:id/subtasks/:subtaskId` | Update title, done or `state`, position, `assignee_id`, `due_date` |
| DELETE | `/api/calendar/events/:id/subtasks/:subtaskId` | Delete subtask |
| POST | `/api/calendar/events/:id/subtasks/reorder` | Replace full subtask order |

The reorder endpoint requires `subtask_ids` to include every subtask for that
event. Adding a subtask needs `contribute`; changing, ticking or removing one
needs `edit`, or `contribute` and the subtask being the caller's own;
reordering needs `edit`. A contributor's new subtask goes at the end.
Assigning, the state and the due day follow
[Team tasks](#team-tasks-assigning-projects-and-boards); `is_done` keeps
working: true is done, false is not done and leaves In progress as it is.

## Sync

`api/src/services/calendar-sync.ts` keeps the server copy of each calendar
object in `calendar_remote_objects` and derives the local `calendar_events`
rows from it: one row per occurrence within 365 days back and 730 days ahead.

- **Schedule.** Every account stores `next_sync_at`. A timer checks every
  minute and syncs up to 20 due accounts. Each account syncs every 15 minutes,
  after an error after 30 minutes, and after a rejected login after 6 hours.
  Sync now, saving the settings and connecting run at once. One sync per
  account runs at a time, also across processes (database lock).
- **What is fetched.** The calendar list is read every time. A calendar whose
  change marker (ctag) did not change is skipped. Otherwise UniHub lists the
  objects in the window and downloads only new or changed ones (by ETag) with
  `calendar-multiget`, in batches of 50. ICS feeds use `If-None-Match`.
- **What is removed.** A listing can be incomplete, so a stored object it
  leaves out is requested again: one the server still has stays while it has
  occurrences in the window (it is applied again only when its ETag changed;
  the daily expansion refreshes it as any other), and loses its local rows
  once it moved out of the window, as before. An object is removed only when
  the server answers `404` or `410` for it; a calendar missing from the list
  only on `403`, `404` or `410`. Any other answer (a timeout, a server error,
  a rejected login) fails the sync and removes nothing. An ICS feed that
  suddenly has no events while some are saved is reported as an error
  (`ICS_FEED_EMPTY`) and the saved events stay; remove the subscription if its
  calendar was emptied on purpose.
- **Unreadable objects.** An object that cannot be parsed keeps its last
  readable copy, its ETag and its event rows with their ToDo state. The sync
  status shows how many entries could not be read, and the next sync downloads
  them again. A stored copy that cannot be read (0.17.0 stored copies before
  reading them) loses its ETag at the daily expansion, so it is downloaded
  again too. Rows imported before 0.17 are only replaced once every object of
  their calendar was read.
- **Recurrence and time zones.** `ical.js` expands `RRULE`, `RDATE`, `EXDATE`
  and overridden occurrences (`RECURRENCE-ID`), at most 1000 per series. Times
  are converted with the event's `VTIMEZONE` or IANA zone name. Floating times
  and all-day events use the account's time zone: the person's in Settings, or
  the browser's when the calendar was connected. Once a day every series is expanded
  again so the window moves forward.
- **Local state.** Occurrence rows are updated in place, so ToDo status and
  subtasks stay as long as the occurrence exists. Event colors follow the
  calendar color, and the calendar's follows its server where the server keeps
  one ([Colour](#colour)). New server calendars start with auto-ToDo off.
  A calendar the person took out of UniHub is not added
  ([Calendars of an account](#calendars-of-an-account)).
- **Notifications.** Up to 3 new future events per sync send a push
  notification, but not on the first sync of a calendar. `VALARM` reminders
  (up to 5) become UniHub reminders. A `calendar.changed` live event refreshes
  open pages.

Microsoft 365 calendars (`services/calendar-graph.ts`) go through the same
engine with a second source: each calendar is listed by event id and change
key instead of ETag, a fetched event is stored as iCalendar text (a series as
its dates, `RDATE`, with changed dates as `RECURRENCE-ID` entries), and the
rest above applies, the schedule and the rule for removing included. What
differs is in [Microsoft 365](MICROSOFT_365.md#calendars).
Exchange calendars (`services/calendar-ews.ts`) are a third source on the same
path, stored the way Microsoft's are; an event goes only when Exchange answers
"not found" for it ([Exchange on-premises](EXCHANGE.md#sync)).

Google calendars are CalDAV calendars whose requests carry the mail
account's access token (`Authorization: Bearer`, asked for per request) in
place of a password. The token goes only to Google's CalDAV origin, whatever
address the calendar row holds, and a 401 is never answered with a Digest
attempt. What differs is in [Google](GOOGLE.md#calendars).

## Calendars of an account

`api/src/services/calendar-providers.ts`, for every account from a calendar
server (CalDAV, Google, Microsoft 365, Exchange, a subscription).

- **The list.** `GET /api/calendar/accounts/:id/calendars` reads what the
  server has now: each calendar with its name, colour, read-only, `in_unihub`
  and UniHub's copy (`calendar_id`), and `kind` (`caldav`, `google`,
  `microsoft`, `exchange`, `subscription`). A subscription answers its one
  calendar and `create_refusal`: "A subscription is one calendar."
- **Taking one out.** `PUT /api/calendar/accounts/:id/calendars` with
  `{ external_id, in_unihub: false }`: UniHub stops syncing it and removes its
  copy, its events and what UniHub added to them (ToDo states, In progress,
  subtasks, linked emails) and its shares, as removing the account does. It
  stays at the server; nothing goes to the bin. While UniHub added anything,
  the answer is `409 CALENDAR_OUT_CONFIRM` with `{ events, additions }`, and
  the removal happens only when `confirm` repeats `additions`. The policy
  `accounts.remove` refuses it; so do an archived calendar and a subscription
  ("A subscription is one calendar."). The change waits up to 30 seconds for
  a sync of the account, then answers `409 CALENDAR_SYNC_RUNNING`.
- **Back in.** `in_unihub: true` starts a sync, which brings the calendar and
  its events back, without what was removed.
- **Stored.** The calendars taken out are `provider_config.leftOut` of the
  account, by their identity at the server (the canonical address, or
  Microsoft's or Exchange's id), never UniHub's row id. The instance backup
  keeps it with the account. A copy of a calendar listed
  as out (none is left by the route) is neither synced nor removed.
- **A new calendar.** `POST /api/calendar/calendars` with a server account
  creates it at the server, then reads the server's list, so it is in UniHub
  at once (`calendar: null` when the server does not list it yet; it comes
  with a later sync): CalDAV MKCALENDAR in the account's calendar home (not
  for an account connected at one calendar's own address), Google through the
  Calendar API ([Google](GOOGLE.md#calendars)), Microsoft 365
  `POST /me/calendars`, Exchange CreateFolder below the Calendar folder. A
  refusal answers `CALENDAR_CREATE_REFUSED` with the reason, Google's Calendar
  API switched off `403 GOOGLE_CALENDAR_API_OFF`.
- **No delete at a server.** Calendars are deleted at the server; UniHub's bin
  could not bring one back. Renaming is done there too.

### Colour

Where the server keeps a calendar's colour, that is the calendar's colour.
Where it keeps none, or refuses a change, the colour is the person's own,
kept in UniHub.

- **A change** (`PUT /api/calendar/calendars/:id` with `color`) is written to
  the server first and saved here only when the server took it: CalDAV
  PROPPATCH of `calendar-color` (Apple's namespace), Google's per-person
  colour through the Calendar API, Microsoft 365 one of Outlook's nine named
  colours (any other answers `400 CALENDAR_COLOR_OUTLOOK` with
  `color_choices`; the colour shown is the `hexColor` Microsoft answers).
  Every sync takes the server's colour. A server that cannot be reached
  refuses the change and nothing is saved.
- **Kept in UniHub only:** Exchange and subscriptions, which keep no colour
  UniHub can reach, and a calendar whose server refused the change (a
  read-only one, a server without the property, Google while its Calendar API
  is switched off). It is the person's own colour
  (`calendar_views.color` on their own calendar), shown on every device and
  never touched by a sync; `color: null` removes it, and the server's colour
  shows again. Like every `calendar_views` row it is in the instance backup,
  not in a personal one.
- **Answered** with each own calendar of a server account in
  `GET /api/calendar/calendars`: `color_kept` (`provider` or `unihub`),
  `own_color`, and `color_choices` (Outlook's nine for Microsoft 365, otherwise
  `null`) ([contract](../api/src/contracts/calendar-providers.ts)).

## Writeback

Creating, editing, deleting and moving events in a writable CalDAV calendar
writes to the server first, with `If-Match` on the stored ETag. The local rows
are then rebuilt from the server's answer, so the server stays the authority.

- **Recurring events.** Edit and delete ask **This event** or **All events**.
  This event writes an overridden occurrence or an `EXDATE`; all events edits
  the series. Changing a series' time creates new occurrences: the edited row
  (and its attendees) is gone, nothing more is written for its id, and the
  response says `replaced: true` with `event: null`. The series moves by the
  clock of the zone its start is written in (its `VTIMEZONE`, a zone name, or
  the account's zone where it names none), so over a clock change every date
  keeps its hour. Removed, changed and extra dates, the rule's end and a daily
  or weekly rule's weekdays move with it; a changed date keeps its own time.
- **No calendar.** A synced event cannot be detached from its calendar
  (`calendar_id: null` is refused): without the calendar its later edits would
  stay local and be overwritten by the next sync. Move it or delete it instead.
- **Conflicts.** If the event changed on the server meanwhile (HTTP 412), the
  edit is refused with a message, nothing is overwritten, and the account syncs
  at once.
- **Moving.** A single event or task moves between calendars, accounts and
  UniHub lists by creating it in the target before deleting it from the
  source (`services/calendar-move.ts`, journalled in `calendar_event_moves`):
  the row, its done state, subtasks and hand place stay. A move a server has
  not confirmed shows as `move_pending` and finishes in the background, or can
  be cancelled; edits wait for it (`409 CALENDAR_MOVE_PENDING`). Recurring
  events cannot be moved.
- **Deleting.** A delete moves the item to the bin (D13, `services/bin-calendar.ts`).
  A synced one is deleted at its server first, as before (`If-Match`; a
  refusal or a conflict changes nothing); once the server confirmed, its rows
  leave UniHub and the bin keeps its server copy (ICS, UID, address), each
  occurrence's ToDo state, subtasks and source email, and its hand ranks.
  The delete holds the account's sync lock from the server's answer to the
  bin's commit, so a sync running meanwhile cannot remove the rows unbinned;
  it waits up to 20 seconds for a sync under way, then answers
  `409 CALENDAR_SYNC_BUSY`. Deleting **This event** of a repeating server
  event removes that date at the server for good and is not kept in the bin,
  so it is checked against `bin.delete` before the server is written. Items
  other apps delete at the server are not binned.
- **Restoring from the bin.** A UniHub item goes back into its list, or into
  the default list when that is gone. A synced one is created at its calendar
  again with the same UID, at its old address (`If-None-Match: *`), through
  the move journal (`calendar_event_moves.bin_item_id`): a lost answer waits
  (`pending`, the bin shows it as being restored) and its retry or the sync
  adopts the copy the server stored, never a second one; a server that holds
  the UID already is adopted at once. Another item at the address refuses it
  and it stays in the bin. A paused account refuses it (409); a calendar that
  is read-only now, or gone, takes it into the default list instead, with a
  note, unless the local copy would lose something: a repeating event with
  exceptions, extra or removed dates, or details on its dates stays in the bin
  (`BIN_RESTORE_NEEDS_CALENDAR`) until its calendar can take it back, or the
  person chooses another calendar for it. The rows the commit makes take
  their state back.
- **Restoring to another calendar.** Both restore routes take
  `calendar_id`, one of the person's own calendars (`BinRestoreRequest`):
  a writable server calendar creates a synced item there under its UID,
  through the same journal, and a UniHub list takes a UniHub item, or a
  synced one it can hold whole (else `BIN_RESTORE_NEEDS_CALENDAR`). A UniHub
  item goes to a UniHub list only (`BIN_RESTORE_NEEDS_LIST`); another
  person's calendar is not found (`BIN_RESTORE_CALENDAR_NOT_FOUND`), and a
  read-only one or a subscription is refused (`CALENDAR_READ_ONLY`). This
  is how a repeating item whose calendar went with its account comes back
  after the account is connected again. A restore whose server answer was
  lost keeps its calendar until that is settled: a retry without
  `calendar_id`, or with the same one, finishes it there (the stored copy is
  adopted), and any other destination, a list or another server calendar,
  is refused with `BIN_RESTORE_PENDING`, so the server's copy never shows
  beside a second one. The codes are `BinRestoreFailureCode`.
- **One change at a time.** Creating an item on a server, edits, time moves,
  deletions, moves, their cancel, a move's background run and a sync's
  adoption of a move's copy run one after another for one item (a lock per
  item, held from the first read to the local write). A change waits up to 25
  seconds for the one before it; past that, with two already waiting, or when
  the lock connections are in use, it answers `409 CALENDAR_EVENT_CHANGED` to
  try again. The locks have a connection pool of their own
  (`services/named-locks.ts`): `CALENDAR_EVENT_LOCKS` (10) for items and
  `CALENDAR_SYNC_LOCKS` (8) for account syncs, beside the main pool of 50; the
  comment there says how to size them. A request that waited checks the
  Calendar module again; a sync leaves a copy it may not adopt yet for its
  next run. An instance restore ends every move without deleting anything
  (docs/DATA_RECOVERY.md). A lock whose database session ended (a
  killed or broken connection) is lost: every server write and the local
  write of the change holding it check it first, so that change writes
  nothing more and answers 409, and the change that took the lock since
  stands. Known limit: an account sync's lock is not checked that way. A
  sync whose lock session ended can run beside the next one and write what it
  read before, for example an old copy a move removed or an older calendar
  tag; the next sync repairs both.
- **A move copies the version it deletes.** Every sync and edit that applies
  a server copy to its row notes the copy's version (ETag) on the link. A move
  whose row was applied from another version than the one it would delete is
  refused with `409 CALDAV_CONFLICT`, and the row is refreshed from the server
  first.
- **Read-only.** ICS subscriptions and calendars marked read-only reject
  changes with `403 CALENDAR_READ_ONLY`; the event dialog shows them read-only.
- **Not yet synced.** Events imported before 0.17 have no server copy until the
  first sync replaces them. Editing, deleting or moving one is refused with
  `409 CALENDAR_SYNC_PENDING` instead of changing only the local copy.
- **Meetings.** An event with an `ATTENDEE` (outside its reminders) is not
  written: edits, deletes, moves and restores answer `403
  CALENDAR_READ_ONLY` before anything is sent, for the whole series when one
  date has one ([Microsoft 365](MICROSOFT_365.md#meetings)).
- **Not written.** Ordinary edits never send invitations or replies. Standalone ToDos without a
  date cannot be saved to a server calendar.

Microsoft 365 calendars are written through Microsoft Graph by the same
paths (`services/calendar-source.ts` is what the move journal and the bin ask
of either source). Before a write UniHub compares the event's change key, a
conflict answers `409 CALDAV_CONFLICT` as above, and the event is read back
after it. What differs (the time of a whole series, a deleted series, one
reminder) is in [Microsoft 365](MICROSOFT_365.md#calendars).
Exchange calendars are written by the same paths; what Exchange adds (a
change never overwrites one made in Outlook, nothing is sent to attendees,
all-day events in the person's zone) is in
[Exchange on-premises](EXCHANGE.md#events).

## Network Policy

Every CalDAV and ICS connection uses a DNS-checked address with the original
TLS hostname and requires HTTPS (`webcal://` is read as `https://`). Private
and local addresses are blocked unless the host is listed in
`TRUSTED_MAIL_HOSTS`. The password is sent only to the origin where the login
was confirmed, or to a built-in provider's own hosts (for example iCloud's
`pNN-caldav.icloud.com`). Redirects to another origin are followed without
credentials only during discovery. Requests allow at most five redirects, 20
seconds total and 16 MiB of response data. A subscription feed is parsed in
one piece on the API's event loop, so it may be at most 8 MiB and hold at most
10,000 entries (UIDs); a larger feed is refused as a whole (`ICS_TOO_LARGE`)
when it is added, and at a later sync its last synced entries are kept and the
account shows the error. Blocked restored account settings remain inactive
with warnings.

## Security Notes

- Queries of a person's own calendars are scoped by `user_id`; every other
  calendar is reached only through the access service, asked again inside
  each write's transaction.
- Administrators see a person's calendar only by name and counts, unless it
  is shared with them.
- Calendar/calendar account relationships are verified before writes.
- State-changing routes are CSRF-protected.
- CalDAV URLs must use HTTPS.
- CalDAV host policy blocks private/local addresses unless explicitly trusted.
- CalDAV credentials and ICS subscription addresses are encrypted with the
  shared `ENCRYPTION_KEY`; the API returns only the subscription's host.

## Synced tasks keep their own state

What UniHub adds to a synced item (ToDo state, done time, source email,
subtasks; F2 `local` overlay) is not at the server, so a restore, which
re-syncs mirror data, would lose it with the rows. `services/calendar-overlays.ts`
keeps it in `calendar_overlay_restores` until the item exists again: the
sync that creates the item's row takes it in the same transaction, by
calendar, exact UID (byte for byte, spaces included) and recurrence id. For
archives without UIDs it goes by title and start, only to the one row of its
calendar that matches once every object was read, and only to a row without
state of its own; two candidates leave it waiting (those expire after 30
days). Applied once: a later change in UniHub
stands. An overlay goes with its calendar, is never written for another
person's calendar, and nothing is applied while Calendar is off or being
restored (no sync runs). An item whose rows exist already gets its overlay
at once (`applyOverlaysToLiveRows`). A move keeps the item's UID: a UniHub
task sent to a server calendar carries its own UID unless that calendar
holds it already (then a new one, recorded on the row), and a server task
taken into a list keeps the server's.

## Backup and Restore (ALPHA)

**ALPHA: backup and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

The instance backup holds every calendar, local and synced, with its events,
tasks, series, subtasks, attendees, shares, views, reminders and UniHub's own
state on synced items, and the calendar accounts with their stored
credentials ([What a backup holds](DATA_RECOVERY.md#what-a-backup-holds)).
A restore keeps every id. Calendar moves between calendars that were under
way are ended without deleting anything at a server; a copy a move left
shows with the next sync as an event of its own. Calendar accounts linked to
a mail account wait until that account is reconnected.

[Export my data](DATA_EXPORT.md) writes each calendar the person owns as an
`.ics` file; the entries of calendars synced from a provider only when chosen.

## Limitations

- Outlook.com and the Google calendars of a mailbox with an app password
  are read-only subscriptions. Microsoft 365 calendars, those of a mailbox
  signed in at Google and those of an Exchange server an organisation runs
  itself sync both ways ([Microsoft 365](MICROSOFT_365.md),
  [Google](GOOGLE.md), [Exchange on-premises](EXCHANGE.md), experimental);
  Google's shared calendars once they are ticked at Google, a colleague's
  Exchange calendar once its address is typed.
- Exchange calendars need a server that takes the mailbox's name and
  password at its Exchange address; one behind a sign-in page, multi-factor
  or a client certificate cannot be connected
  ([Exchange on-premises](EXCHANGE.md#signing-in)).
- Only the explicit [provider actions](#calendar-collaboration) send invitations or responses. Local attendee metadata never sends mail.
- Meetings (events with attendees) in synced calendars are shown and not
  changed; one meeting date makes its series read-only. Links in a read-only
  event's notes and place can be pressed.
- A local color change on a synced event is replaced by the calendar color at
  the next sync.
- Changing the time of a whole synced series creates new occurrences; their
  ToDo status and subtasks start empty. A UniHub series keeps them.
- All dates of a synced series whose rule names days of the month or year (the
  15th, the second Monday) are not moved to another day: UniHub refuses it. Its
  time of day changes as for others; the day is changed in the calendar it comes from.
  Nor are all dates of a synced series switched between all day and a time of
  day together with a new day, or when the series has removed or changed dates.
- Events outside the window (365 days back, 730 days ahead) are not shown.
- UniHub series offer no hourly rules, extra dates or "this and following";
  a deleted date restored from the bin comes back as a single event, not into
  its series.
- An existing event does not move between calendars of different owners.
- Ownership offers do not expire; whoever made one withdraws it.
- Server calendars cannot be created, renamed or deleted from UniHub.
