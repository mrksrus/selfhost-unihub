# Microsoft 365

**EXPERIMENTAL: the Microsoft 365 connection has not been tested against a real Microsoft organisation yet.** It was built to Microsoft's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without an app registration is not affected.

A Microsoft 365 mailbox connects to UniHub by signing in at Microsoft, with no
password typed into UniHub. Its mail syncs over IMAP and is sent over SMTP,
and its calendars, the ones others share with the person included, sync both
ways through Microsoft Graph. An administrator first enters the server's app
registration: [Setting up Microsoft 365 sign-in](MICROSOFT_365_SETUP.md).

This page holds the contract. Mail modes and sync work as for any account
([mail modes](MAIL_MODES.md), [mail sync](MAIL_SYNC.md)); calendars follow
[Calendar](CALENDAR.md) except where this page says otherwise.

## Signing in

**Adding a mailbox.** Mail › **Add mail account**, **Email Provider**
**Microsoft 365 (sign in with Microsoft)**. The dialog has no address,
password or server fields: the mailbox is the Microsoft account the person
signs in with. Mode, sync window and **Sync the calendar too** are chosen as
for any account; the mail-mode policies apply as usual, and adding needs
`accounts.add`. **Sign in with Microsoft** takes the browser to Microsoft's
sign-in page, which comes back to Mail; UniHub tests IMAP with the new
sign-in before it stores anything. While the server has no registration the
dialog says that an administrator has to set it up (with a link for
administrators).

**Where the sign-in runs** is the same for every provider a mailbox signs
in at ([Google, signing in](GOOGLE.md#signing-in)): the same tab in a
browser, the phone's browser from the Android app, a UniHub page that names
the UniHub account with **Continue to Microsoft** where the browser has no
UniHub session, ten minutes, and the browser and session that started it.

**Sync the calendar too** is applied when the person returns to the UniHub
tab (or app) that started the sign-in. Otherwise, or when it failed, the
calendar is switched on later in the account's settings.

**An older Outlook account.** An account added with a password on
`outlook.office365.com` (which Microsoft no longer accepts for IMAP) offers
**Sign in with Microsoft instead** in its settings. It becomes a signed-in
account in place: same mailbox, same mail. Signing in with another address is
refused.

## Sign in again

Microsoft ends a sign-in when an administrator resets the person's password,
their sessions are revoked, UniHub's access is removed, or the mailbox is not
used for 90 days. UniHub then pauses the mailbox: it stops syncing and
sending, its linked calendar waits, and mail, changes waiting to be sent and
calendar events stay. The person gets the notification "Sign in to *address*
again" (kind `mail-sign-in`, Mail module; "A mail account needs attention"
where notifications show no detail), which opens the account's settings. The
account list, its settings and Attention show it, with **Sign in again**,
which must be done with the same Microsoft account. The account is paused
(`is_active = FALSE`, not disconnected) and its stored sign-in removed. A
restore of mail pauses the mailbox the same way but may keep the sign-in its
backup carried; it too reconnects only by **Sign in again**.

A **Disconnect** by the person stays a disconnect and sends nothing; **Sign
in again** reconnects it. A Microsoft mailbox's address, login and servers
cannot be changed in UniHub, and saving its settings never reconnects it:
only a sign-in does. When the sign-in asks again although nothing above
happened, sign in again; if it keeps asking, tell the administrator, who
can check the registration ([messages](MICROSOFT_365_SETUP.md#messages-and-what-they-mean)).

## Mail

Hosts `outlook.office365.com:993` (IMAP) and `smtp.office365.com:587` (SMTP).
Each connection asks for a current access token; a session that outlives its
token reconnects as after any network loss.

**Sending needs "Authenticated SMTP"** for the mailbox at Microsoft, which new
organisations have off ([setup, step 6](MICROSOFT_365_SETUP.md#6-allow-imap-and-sending-for-the-mailboxes)).
A refused send says so ("Microsoft refused sending from this mailbox…") and
is not a sign-in failure; neither is "Microsoft refused IMAP for this
mailbox…". Sending through Microsoft Graph is not built.

## Calendars

**Turning them on.** In the mail account's settings, **Calendar**: "Sync the
Microsoft 365 calendars of this mailbox, shared ones too." They connect at
once with the mailbox's sign-in; there is no address to enter. A mailbox that
had another calendar before it signed in at Microsoft (a CalDAV address or a
subscription typed for an Outlook account) offers **Use the Microsoft 365
calendar**, which replaces it after a confirmation: the older calendar is
removed from UniHub with its events and what only UniHub held on them (ToDo
states, subtasks and their order). Nothing is deleted at Microsoft. An
organisation that approved mail but not calendars refuses only the calendar.

**Which calendars.** Every calendar `/me/calendars` lists: the person's own
and those others shared with them once they accepted the share in Outlook.
A shared one is named with its owner, for example "Calendar (Blair
Example)", and is read-only where the person may only read. Synced calendars
are not shared through UniHub. A calendar can be taken out of UniHub and put
back, and a new one created in the mailbox (`POST /me/calendars`, covered by
the permission UniHub has): [Calendars of an account](CALENDAR.md#calendars-of-an-account).

**Colour.** Outlook has nine calendar colours, and a calendar's colour in
UniHub is one of them: light blue, green, orange, grey, yellow, teal, pink,
brown and red (`color_choices`). A change is written to Microsoft first, and
UniHub shows the `hexColor` Microsoft answers; a change in Outlook arrives
with the next sync. Microsoft refuses it for a calendar shared without edit
rights; that colour is kept in UniHub only ([Colour](CALENDAR.md#colour)).

**Sync.** Every 15 minutes and on **Sync now**, as CalDAV; Microsoft sends
UniHub no change notices. Each calendar is listed by event id and change key
and only new or changed events are fetched; an event is removed only when
Microsoft answers "not found" for it. A repeating event is fetched again
once a day, when its dates move with the window (365 days back, 730 ahead).
UniHub sends at most two requests at a time per mailbox and waits when
Microsoft asks it to.

**What is kept of an event.** Title, notes (as text), place, start and end
(all-day or not) and one reminder go both ways. Categories, show-as,
sensitivity, attachments and further reminders are not shown or kept. A
repeating event is stored as its dates, with changed dates as dates of
their own: UniHub shows that it repeats, not its rule.

**Changes from UniHub.** Single events are created, edited, deleted and
moved. A change compares Microsoft's change key first; an event changed in
Outlook meanwhile is refused with "The event was changed in Outlook in the
meantime…" and synced. Of a repeating event, one date can be changed or
deleted, and the title, notes, place and reminder of all dates; the time of
all dates is changed in Outlook. New repeating events are made in UniHub's
own calendars only, as for every synced calendar.

**Moving.** A single event moves between Microsoft calendars, other server
calendars and UniHub lists through the move journal ([Calendar](CALENDAR.md#writeback));
a lost answer is found again by UniHub's own UID, which Microsoft keeps with
the event. Repeating events and meetings do not move.

**The bin.** A deleted single event goes to UniHub's bin and is restored into
Microsoft from there, as a new event with the same UniHub UID. Deleting one
date of a repeating event removes it at Microsoft for good, as for CalDAV.
Deleting a whole repeating event does too, because UniHub has its dates and
not its rule: it is checked against `bin.delete` first, its bin item keeps
the title, dates and each date's own state, and the event itself comes back
from Outlook's **Deleted items**, not from UniHub's bin.

### Meetings

An event with attendees (in Microsoft also one the person was invited to) is
a meeting. Microsoft, like a CalDAV server with scheduling, tells every
attendee when a meeting is changed or deleted, and UniHub does not handle
attendees yet. So meetings in synced calendars, Microsoft and CalDAV alike,
are shown and not changed: editing, deleting, moving or restoring one is
refused before anything is sent (`403 CALENDAR_READ_ONLY`, "Meetings are
changed in Outlook." or "… in your calendar app."). One meeting date makes
its whole series read-only. A meeting's reminder cannot be changed either.
The person's own additions that never leave UniHub, a ToDo state and
subtasks, still work. A Microsoft meeting's join link is added as the last
line of its notes when the notes do not hold it already.

In every event shown read-only (a meeting, a read-only calendar, a
subscription), web addresses in the place and the notes can be pressed and
open outside UniHub: in a new tab, and in the Android app in the app that
takes the link (Teams, Zoom). Nothing of the notes is shown as HTML.

## What is stored

| What | Where |
| --- | --- |
| The registration: client ID, tenant ID, who may sign in, UniHub's address, the secret's expiry, when Microsoft last refused it | `system_settings` key `microsoft_registration`, with the client secret encrypted (`ENCRYPTION_KEY`); the API never returns the secret |
| A person's sign-in | The refresh token, encrypted, where other mail accounts keep their password (`mail_accounts.encrypted_password`, `provider = 'microsoft'`) |
| Access tokens for mail and for Graph | In memory only, until shortly before they end |
| A sign-in under way | In memory for ten minutes |
| Microsoft calendars and events | A `calendar_accounts` row with `provider = 'graph'` linked to the mail account, no secret of its own; events as iCalendar text in `calendar_remote_objects`, like CalDAV's |

No table, migration or backup format changed. A personal backup carries the
refresh token in its credential bundle as it carries passwords; a restore of
mail pauses the mailbox as every mail account, and the person signs in again
(on another server the old token is useless anyway). A restore of account
settings only adds a mailbox that is not connected yet and starts it with the
restored sign-in, like any account it adds. The Microsoft calendar is
restored without a link and finds its mailbox by address; its events sync
again, and UniHub's own additions to them wait by UID. The instance backup
holds the registration and needs the same `ENCRYPTION_KEY`.

UniHub does not withdraw its access at Microsoft when a mailbox is removed
from UniHub; the access ends with the registration, or when the person or an
administrator removes UniHub's permissions at Microsoft.

## The registration on the server

Server settings › **Microsoft 365** (`/admin/microsoft`, `server.settings`):

| Route | Does |
| --- | --- |
| `GET /api/admin/microsoft` | The registration without its secret (`has_secret`), the redirect address, the addresses that may be chosen and how many mailboxes are connected |
| `PUT /api/admin/microsoft` | Saves it with the administrator's password. An empty secret keeps the stored one. Another client ID answers `409 MICROSOFT_ACCOUNTS_CONFIRM` until `confirm_accounts` repeats the number of connected mailboxes, who then sign in again. An address that is not HTTPS and allowed is refused (`MICROSOFT_ORIGIN_REFUSED`) |
| `DELETE /api/admin/microsoft` | Removes it, with the password and the same confirmation; connected mailboxes wait |
| `POST /api/admin/microsoft/test` | Asks Microsoft for a token of the app itself: proves the client ID, secret and tenant ID |

The addresses that may be chosen are the server's `ALLOWED_ORIGINS` that are
HTTPS (or `http://localhost`), or the request's own host when none are set.
Saving and removing write `admin.microsoft_registration_changed` (client ID,
tenant ID, who may sign in, whether the secret changed; never the secret) and
`admin.microsoft_registration_removed` to the activity log. Everyone with
`server.settings` gets the notification kind `provider-registration`
("Microsoft 365 sign-in") 30 and 7 days before the secret's date, on the day,
and at most once a day while Microsoft refuses the secret; Microsoft's
refusal touches no mailbox, which resume once a new secret is saved.

A person's sign-in: `GET /api/mail/oauth/microsoft` (whether it can be
offered), `POST /api/mail/oauth/microsoft` (start; `accounts.add` for a new
account, CSRF), `GET /api/mail/oauth/microsoft/:flow` (its result), all in
the Mail module; and the public navigations `GET` and `POST
/api/oauth/microsoft/go` and `GET /api/oauth/microsoft/callback`. The
requests to Microsoft use the authorisation code with PKCE and the client
secret. The scopes are `openid profile offline_access`, IMAP and SMTP at
`outlook.office.com`, and `Calendars.ReadWrite` and
`Calendars.ReadWrite.Shared` at Graph, all asked for in one sign-in.

For tests, `UNIHUB_MICROSOFT_ENDPOINTS` points every Microsoft address at the
made-up Microsoft of the e2e stack ([development](DEVELOPMENT.md),
[e2e](../tools/e2e/README.md#microsoft-365)).

## Not supported

- Private Microsoft accounts (outlook.com, hotmail.com). The registration can
  allow them, but they are not tested.
- Shared mailboxes, and Microsoft's national clouds (US government, China).
- An organisation's own Exchange server: its calendars connect through its
  Exchange address ([Exchange on-premises](EXCHANGE.md)).
- Microsoft To Do, and contacts.
- Changing in UniHub who a calendar is shared with, at Microsoft; renaming or
  deleting calendars at Microsoft.
- Attendees, invitations, accepting and declining.
- Signing in with a certificate instead of a client secret.

## Verification

The flows are tested against a made-up Microsoft (API tests and the e2e
stack). Before this release, nothing was verified against a real Microsoft
organisation beyond the maintainer's own checks; in particular one sign-in
for both mail and calendars, sending under security defaults, Exchange
Online's IMAP folders in other languages, and all-day and changed dates of
series. Report a difference as a bug.
