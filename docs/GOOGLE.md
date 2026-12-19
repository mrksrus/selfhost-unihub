# Google

**EXPERIMENTAL: Google sign-in has not been tested against a real Google account yet.** It was built to Google's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without a Google OAuth client is not affected.

A Gmail or Google Workspace mailbox connects to UniHub by signing in at
Google, with no password typed into UniHub. Its mail syncs over IMAP and is
sent over SMTP, and its calendars sync both ways over Google's CalDAV, all
with the one sign-in. An administrator first enters the server's OAuth client
from Google: [Setting up Google sign-in](GOOGLE_SETUP.md). Every person on the
server may then connect a Google account; which Google accounts get through
is decided by the kind of app the administrator created at Google.

This page holds the contract. Mail modes and sync work as for any account
([mail modes](MAIL_MODES.md), [mail sync](MAIL_SYNC.md)), Gmail's labels
included ([Gmail](MAIL_MODES.md#gmail)); calendars follow
[Calendar](CALENDAR.md) except where this page says otherwise. Google and
Microsoft 365 ([Microsoft 365](MICROSOFT_365.md)) are set up apart and work
side by side: one not set up, refused or unreachable changes nothing for the
other, and one person may hold mailboxes of both and with passwords at once.

**What was tested.** The maintainer tested the Google connection with a
private Google account before 0.38.1 was released. Google Workspace
organisations rest on Google's documentation; please report what differs.

## Signing in

**Adding a mailbox.** Mail › **Add mail account**, **Email Provider**
**Gmail (sign in with Google)**. The dialog has no address, password or
server fields: the mailbox is the Google account the person signs in with.
Mode, sync window and **Sync the calendar too** are chosen as for any
account; the mail-mode policies apply as usual, and adding needs
`accounts.add`. **Sign in with Google** takes the browser to Google's page,
which comes back to Mail; UniHub tests IMAP with the new sign-in before it
stores anything. While the server has no OAuth client the dialog says "Your
administrator has to set up Google first, under Server settings, Google."
(an administrator gets a link instead). An administrator adding a mail
account for someone else is not offered the sign-in: only the mailbox's
owner can sign in.

**Where the sign-in runs.** This holds for every provider a mailbox signs in
at, Google and Microsoft 365. A browser and the
installed web app leave for the provider in the same tab. The Android app
opens the provider's page in the phone's browser and waits; installed apps
need no update. A browser without the person's UniHub session first shows a
UniHub page that names the UniHub account (name and address) the mailbox
will be connected to, with **Continue to Google**; one signed in as another
UniHub person is refused. The sign-in has ten minutes, its link works once,
and the provider's answer is accepted only in the browser that went there
and only while the UniHub session that started it is live. A restart of the
server during a sign-in means starting again.

**At Google.** The person chooses the Google account, and Google lists what
UniHub asks for: to read and send mail, and to see and change calendars.
Google lets a person untick a permission. Without the mail permission
nothing is stored and the dialog says "Google did not give UniHub access to
mail. Sign in again and leave the mail permission ticked." Without the
calendar permission the mailbox connects, its calendar is not turned on, and
UniHub says "Mail connected, calendar not connected" with what to do. With
an app of the kind "External, in production", each person first meets
Google's page "Google hasn't verified this app" once
([setup](GOOGLE_SETUP.md#the-first-sign-in)).

**Sync the calendar too** is applied when the person returns to the UniHub
tab (or app) that started the sign-in. Otherwise, or when it failed, the
calendar is switched on later in the account's settings.

**A Gmail account with an app password.** An account whose incoming server
is `imap.gmail.com` (or `imap.googlemail.com`) offers **Sign in with Google
instead** in its settings once the server has an OAuth client. It becomes a
signed-in account in place: same mailbox, same mail, same message
identities, and its login becomes the address Google names. Its outgoing
server must be `smtp.gmail.com` (or `smtp.googlemail.com`) first; otherwise
UniHub says which server to set. Signing in with another Google account is
refused; for gmail.com and googlemail.com addresses, dots and the two domain
names count as the same, as at Google. Nothing is switched by itself, and app
passwords go on working for accounts that are not switched.

## Sign in again

Google ends a sign-in when:

- the person removes UniHub's access in their Google account;
- the person changes their Google password;
- the sign-in is not used for six months (a connected mailbox uses it every
  hour; one whose Mail module is off for half a year has to sign in again);
- the same Google account signed in to this OAuth client more than 100
  times: Google drops the oldest sign-in without notice;
- the app at Google is of the kind "External, in testing": after 7 days;
- an organisation's administrator restricts UniHub at Google.

UniHub then pauses the mailbox: it stops syncing and sending, its linked
calendar waits, and mail, changes waiting to be sent and calendar events
stay. The person gets the notification "Sign in to *address* again" (kind
`mail-sign-in`, Mail module; "A mail account needs attention" where
notifications show no detail), which opens the account's settings. The
account list, its settings ("This mailbox waits for you to sign in at Google
again.") and Attention show it, with **Sign in again**, which must be done
with the same Google account. The account is paused (`is_active = FALSE`,
not disconnected) and its stored sign-in removed. A restore of mail pauses
the mailbox the same way but may keep the sign-in its backup carried; it too
reconnects only by **Sign in again**. After an
organisation's restriction, signing in again fails with "Your organisation's
Google administrator has to allow UniHub first." until they do.

A **Disconnect** by the person stays a disconnect and sends nothing; **Sign
in again** reconnects it. A Google mailbox's address, login and servers
cannot be changed in UniHub, and saving its settings never reconnects it:
only a sign-in does.

## Mail

Hosts `imap.gmail.com:993` (IMAP) and `smtp.gmail.com:587` (SMTP), signed in
with `XOAUTH2`. Each connection asks for a current access token; a session
that outlives its token reconnects as after any network loss. Everything
UniHub does for Gmail stays as for a Gmail account with an app password:
labels as folders, All Mail, the merge of copies, Sent filed by Gmail itself.

A private Google account needs nothing switched on: Gmail has IMAP on for
every account. In a Google Workspace organisation, IMAP has to be allowed for
the people ([setup](GOOGLE_SETUP.md#a-google-workspace-organisation)).
Refusals by the mail servers are not sign-in failures: "Google refused IMAP
for this mailbox. In an organisation, IMAP has to be allowed for it." and
"Google refused sending from this mailbox. In an organisation, IMAP and SMTP
have to be allowed for it." A mailbox whose servers are not Google's (a row
changed by hand or by an archive) is refused before any token leaves: "This
mailbox's servers are not Google's. Remove it and add it again with Sign in
with Google."

Google's own limits apply as with an app password; Google's Workspace pages
name 2,500 MB downloaded and 500 MB uploaded a day over IMAP. Accounts in
Google's Advanced Protection Program may not be able to connect apps that
are not Google's.

## Calendars

**Turning them on.** In the mail account's settings, **Calendar**: "Sync the
Google calendars of this mailbox." They connect at once with the mailbox's
sign-in, at Google's CalDAV (`https://apidata.googleusercontent.com`); there
is no address to enter, and the section shows "Server: Google (with the
mailbox's sign-in)". A mailbox that had another calendar before it signed in
at Google (a secret iCal address, or a CalDAV address elsewhere) offers
**Use the Google calendar**, which replaces it after a confirmation: the
older calendar is removed from UniHub with its events and what only UniHub
held on them (ToDo states, subtasks and their order). Nothing is deleted at
Google.

When Google does not let UniHub reach the calendars, the section says
"Google did not let UniHub reach your calendars. Sign in with Google again
and leave the calendar permission ticked. If that does not help, the
administrator has to enable the CalDAV API for the registration at Google."
and offers **Sign in with Google again**, which turns the calendar on after
the sign-in.

**Which calendars.** The person's own calendars at once. Calendars others
share with them appear once they tick them at
[calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect),
Google's page for the calendars that reach apps such as UniHub; the dialog
says so with the link. Synced calendars are not shared through UniHub. A calendar can be taken out
of UniHub and put back: [Calendars of an account](CALENDAR.md#calendars-of-an-account).

**New calendars and colours.** Google's CalDAV cannot create a calendar or
set its colour, so these two go through Google's Calendar API with the same
sign-in (no new permission): a new calendar (`POST /calendars`), and the
person's colour of a calendar (`calendarList` with `colorRgbFormat`), for
read-only calendars too. Events stay on CalDAV. The administrator has to
switch on the **Google Calendar API** for the registration at Google
([set-up](GOOGLE_SETUP.md)); while it is off Google refuses with 403 and
UniHub says: "Google refused: the Google Calendar API is not switched on for
this server's Google registration. An administrator switches it on in the
Google Cloud console." (`GOOGLE_CALENDAR_API_OFF`). A new calendar is then
not made; a colour is kept as the person's own in UniHub, as for a calendar
whose server refuses it.
A colour changed at Google arrives with the next sync
([Colour](CALENDAR.md#colour)). Calendars are deleted and renamed at Google.

**Sync, changes, the bin and moving** are those of every CalDAV calendar
([Calendar](CALENDAR.md)): every 15 minutes and on **Sync now**, unchanged
calendars skipped by their change tag, a write checked by its ETag, a
repeating event kept with its rule. Google sends UniHub no change notices.

**Meetings.** An event with attendees is a meeting, as in every CalDAV
calendar: shown and not changed, with "Meetings are changed in Google
Calendar." ([Calendar](CALENDAR.md#writeback)). Google places invitations
in the invited person's calendar, so they show there too.

**Where the token goes.** Only to Google's mail servers, to Google's
CalDAV and to Google's Calendar API (`https://www.googleapis.com/calendar/v3`,
fixed in the code and checked before every request), whatever address a
calendar row holds. A calendar linked to a Google
mailbox but not at Google's CalDAV (a restored or changed row) is refused
with "This calendar cannot use the Google sign-in of its mail account. Turn
the mail account's calendar off and on again." A calendar at Google's CalDAV
with an app-password mailbox is refused by Google, as before.

## What is stored

| What | Where |
| --- | --- |
| The OAuth client: client ID, UniHub's address, when and by whom it was saved, since when Google refuses it | `system_settings` key `google_registration`, with the client secret encrypted (`ENCRYPTION_KEY`); the API never returns the secret |
| A person's sign-in | The refresh token, encrypted, where other mail accounts keep their password (`mail_accounts.encrypted_password`, `provider = 'google'`); the login is the address Google names |
| The access token for mail and calendars | In memory only, until shortly before it ends |
| A sign-in under way | In memory for ten minutes |
| Google calendars and events | A `calendar_accounts` row with `provider = 'caldav'` and the server source `google`, linked to the mail account, no secret of its own; events as for CalDAV |

No table, migration or backup format changed. A personal backup carries the
refresh token in its credential bundle as it carries passwords; a restore of
mail pauses the mailbox as every mail account, and the person signs in again.
A restore of account settings only adds a mailbox that is not connected yet
and starts it with the restored sign-in, like any account it adds. The
Google calendar is restored without a link and finds its mailbox by address.
The instance backup holds the OAuth client and needs the same
`ENCRYPTION_KEY`.

UniHub does not withdraw its access at Google when a mailbox is removed from
UniHub; the person removes it in their Google account, or it ends with the
OAuth client.

## The OAuth client on the server

Server settings › **Google** (`/admin/google`, `server.settings`):

| Route | Does |
| --- | --- |
| `GET /api/admin/google` | The client without its secret (`has_secret`), the redirect address, the addresses that may be chosen and how many mailboxes are connected |
| `PUT /api/admin/google` | Saves it with the administrator's password. The client ID must end in `.apps.googleusercontent.com`. An empty secret keeps the stored one. Another client ID answers `409 GOOGLE_ACCOUNTS_CONFIRM` until `confirm_accounts` repeats the number of connected mailboxes, who then sign in again. An address that Google would not accept is refused (`GOOGLE_ORIGIN_REFUSED`) |
| `DELETE /api/admin/google` | Removes it, with the password and the same confirmation; connected mailboxes wait |

There is no Test: Google has no request that proves a client secret without
a person, so the first sign-in is the test. The addresses that may be chosen
are the server's `ALLOWED_ORIGINS` that are HTTPS under a domain name (not an
IP address, and with a dot in the name), or `http://localhost`; without
`ALLOWED_ORIGINS`, the request's own host when it qualifies. Saving and
removing write `admin.google_registration_changed` (client ID, whether the
secret changed; never the secret) and `admin.google_registration_removed`
to the security log.

When Google refuses the client ID or secret (at a sign-in or a renewal),
the page shows "Google refuses the client ID or secret. Enter them again;
connected mailboxes wait and resume by themselves." with the date, the
Server settings row repeats it (and Attention, once Server settings was
opened), and everyone with
`server.settings` gets the notification kind `provider-registration`
("Google sign-in") at most once a day. No mailbox is touched: they resume
once a working secret is saved.

A person's sign-in: `GET /api/mail/oauth/google` (whether it can be
offered), `POST /api/mail/oauth/google` (start; `accounts.add` for a new
account, CSRF), `GET /api/mail/oauth/google/:flow` (its result), all in the
Mail module; and the public navigations `GET` and `POST
/api/oauth/google/go` and `GET /api/oauth/google/callback`. The requests to
Google use the authorisation code with PKCE and the client secret, with
offline access and the consent prompt, so every sign-in brings a refresh
token; signing in again names the mailbox's address to Google. The scopes
are `openid email`, `https://mail.google.com/` and
`https://www.googleapis.com/auth/calendar`, all asked for in one sign-in.
The address is the ID token's `email`, used only when Google marks it
verified; an address Google has not verified is refused as "Google has not
verified this address yet. Verify it in your Google account, then sign in
again."

For tests, `UNIHUB_GOOGLE_ENDPOINTS` points every Google address at the
made-up Google of the e2e stack ([development](DEVELOPMENT.md),
[e2e](../tools/e2e/README.md#google)).

## Not supported

- Contacts, Google Tasks, free/busy.
- Renaming or deleting calendars at Google; changing who a calendar is
  shared with.
- Shared calendars without the tick at Google; change notices from Google
  (changes arrive with the next sync).
- Attendees, invitations, accepting and declining.
- Signing in to UniHub itself with Google.
- One OAuth client shipped with UniHub: each server creates its own.
- An Exchange server an organisation runs itself: see
  [Exchange on-premises](EXCHANGE.md).
