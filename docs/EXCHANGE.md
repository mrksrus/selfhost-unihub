# Exchange on-premises

**EXPERIMENTAL: the Exchange connection has never been tested against a real Exchange server.** It was built from Microsoft's documentation and is proven only against a made-up Exchange in the automated tests. Parts of it may not work as described here. Try it first with a mailbox whose calendar you can afford to disconnect, and please report what you find. A mailbox without its calendar turned on is not affected.

The calendars of a mailbox on an organisation's own Exchange server sync both
ways through Exchange Web Services (EWS): UniHub signs in at the server's
Exchange address with the mailbox's name and password. The mail of that
mailbox stays IMAP and SMTP, as for any mail server. Nothing is set up in
UniHub beforehand: there is no registration and no server page.

Built for Exchange Server 2019 and Subscription Edition (SE). Requests name
the Exchange 2013 version of the interface, which these servers speak.
Microsoft 365 and Exchange Online are not reached this way: they sign in at
Microsoft ([Microsoft 365](MICROSOFT_365.md)).

This page holds the contract. Mail modes and sync work as for any account
([mail modes](MAIL_MODES.md), [mail sync](MAIL_SYNC.md)); calendars follow
[Calendar](CALENDAR.md) except where this page says otherwise.

## Adding the mailbox

Mail › **Add mail account**, **Email Provider** **Exchange (on-premises)**.
The address, username, password and the IMAP and SMTP servers are typed as
for any mail server; nothing is filled in or guessed. The username is the
one the organisation uses for IMAP, for example `DOMAIN\user` or
`user@example.com`; the calendar signs in with the same name (or, when it is
empty, the mailbox's address) and password. Mail works only where the server
allows IMAP and SMTP with a password.

**Sync the calendar too** ("Your Exchange calendars, with the mailbox's name
and password.") shows the field **Exchange address**. The mailbox is added
first; then the calendar is turned on with that address. When Exchange
refuses, the mailbox stays added and "Mail connected, calendar not
connected" gives Exchange's reason; the calendar can be turned on later in
the account's settings. Ticked with the field left empty, the mailbox is
added without a calendar.

Later, the account's settings have a **Calendar** section: "Sync the
Exchange calendars of this mailbox.", the field **Exchange address** and
**Connect calendar**. The field is shown for a mailbox added with the preset
Exchange (on-premises) and for one whose calendar is already an Exchange
calendar. The preset of a saved mailbox cannot be changed: a mailbox added
with another preset, such as "Other (Custom IMAP/SMTP)", does not get the
field. Turning the calendar on needs `accounts.add`, as every calendar does.

**A read-only subscription instead.** A calendar published in Outlook on
the web (an ICS address) is added as a subscription on the Calendar page
(**Add account → Subscription**), not in the Exchange address field, which
takes only an Exchange address. A mailbox that already has such a
subscription keeps it; typing an Exchange address then asks "Replace this
calendar with the Exchange calendar?" first.

## The Exchange address

Usually `https://<mail server>/EWS/Exchange.asmx`; the example in the field
shows it with the IMAP server typed in the same form. The organisation's IT department
knows the exact address. Typed:

- It must be HTTPS and hold no name or password.
- A bare host name or an address without a path gets `/EWS/Exchange.asmx`;
  any other path is kept as typed. The section then shows the stored
  address, and "Server: *host* (entered address)".
- Before anything is stored, UniHub signs in and lists the mailbox's
  calendars there. An address that does not answer is not stored.
- UniHub does not look the address up (no Autodiscover) and does not try
  other addresses.

**Changing the address.** In the Calendar section, a new address and **Use
this address** (or Enter) apply at once, with `accounts.add` and
`accounts.remove`. UniHub replaces the calendar: every calendar, the
colleagues' calendars included, is read again from the new address, and the
ToDo states and subtasks of the old events are lost. The colleagues'
calendars are carried over and asked for at the new address first; if the
new server does not know one of the colleagues, the change is refused,
names that colleague, and nothing changes. Remove that colleague first if
the change must go through. Nothing is deleted at Exchange.

## Signing in

UniHub first asks the address without a login, which tells it the sign-in
methods the server offers. It then makes exactly one sign-in attempt:
**Basic** when the server offers it, otherwise Windows sign-in (**NTLMv2**,
whose three messages travel over one connection). A refused attempt is
never followed by the other method. Windows authentication is what a new
Exchange installation offers; Basic only where an administrator turned it
on.

What the server answers, and what UniHub shows (in the Calendar section, as
the sync status or after "Calendar not changed:"):

| The server | UniHub |
| --- | --- |
| Offers Basic, or Windows sign-in with NTLM | Signs in |
| Refuses the name or password | "Exchange rejected the login. Update the password of the mail account." |
| Says the password has expired or must be changed | "Your Exchange password has expired. Change it in Outlook on the web, then enter it in the mail account." |
| Does not allow this mailbox or this program to use EWS | "Exchange does not allow this mailbox to be used by other programs. Its administrator can allow UniHub." |
| Offers only Kerberos (Negotiate without NTLM) | "This server accepts only Kerberos sign-ins, which UniHub cannot use." |
| Offers only modern authentication (OAuth) | "This server accepts only sign-ins through the company's sign-in page, which UniHub cannot use." |
| Sends UniHub elsewhere (any redirect) | "Exchange sent UniHub to another address. A sign-in page may stand in front of it." |
| Answers as something else, or asks for no sign-in | "This address did not answer as Exchange." |
| Breaks off the Windows sign-in | "Exchange did not complete the Windows sign-in." or "Exchange closed the connection during the sign-in." |
| Is busy | Waits as Exchange asks; then "Exchange is busy. UniHub tries again later." |
| Any other refusal | "Exchange answered *its error code*." |

A certificate UniHub cannot verify and a private address not allowed by the
administrator show the network policy's usual sentences
([For the UniHub administrator](#for-the-unihub-administrator)).

**UniHub cannot connect** where the organisation puts something in front of
Exchange that needs more than a name and password: a sign-in page or an
identity provider before EWS (pre-authentication), multi-factor on every
sign-in, a client certificate, or modern authentication only. The calendar
of such a mailbox can still be a read-only subscription, where the
organisation allows publishing calendars.

**Name forms.** With Windows sign-in, `DOMAIN\user` is sent as that domain
and user; `user@example.com` is sent whole as the user, with no domain.
Expect a server to take at least one of the two; if one is refused, try the
other in the mail account (it must still work for IMAP).

## The password

The mailbox's password is stored once, in the mail account, and serves
IMAP, SMTP and the calendar. The calendar has no password of its own.

**Where it goes.** Only to the Exchange address the person typed: the host
is checked by UniHub's outbound network policy, the connection goes to the
checked address with strict TLS, and no redirect is followed, with or
without the password. UniHub does not use Autodiscover, which sends the
password to addresses derived from the mail domain. Every request names the
program as `UniHub/<version>`. Nothing of the login is kept in an answer, a
log line or the activity log; of Exchange's error texts, which can carry
names, only the error code is kept.

**When it changes.** After the password is changed at the organisation, the
next sync is refused: the calendar shows "Exchange rejected the login.
Update the password of the mail account." and Attention lists it. Mail shows
its own refusal as for any mail account. Saving the new password in the
mail account syncs the calendar at once.

**Lock-out.** A refused sign-in counts against the organisation's lock-out
rule. After a refusal the background sync makes no further attempt for six
hours, or until the password is saved again. An event being moved to or
from Exchange, or restored from the bin into it, whose sign-in was refused
waits six hours too before it tries again, one attempt for each waiting
event; about a minute after a sync that worked it goes on. Each of these is
one more attempt: a press of **Sync now**, saving the mail account's
settings, a change to an Exchange event in UniHub (moving it to or from
Exchange and restoring it from the bin included), turning the calendar on,
**Use this address** and adding a colleague. With a wrong password they can
reach the organisation's lock-out limit and lock the mailbox, for Outlook
too. Save the right password first.

## Calendars

**The mailbox's own calendars** are found by themselves: every calendar
folder of the mailbox, except those in Deleted Items. Each is read-only in
UniHub where Exchange does not let the mailbox create entries in it.
Exchange gives UniHub no calendar colours; UniHub uses its own.

**Calendars of colleagues.** Exchange offers no list of the calendars
others share with a mailbox, so a colleague's calendar is added by typing
the colleague's address under **Calendars of colleagues** in the Calendar
section and pressing **Add** ("The main calendar of a colleague who shared
it with this mailbox in Outlook."). Up to 20 colleagues.

- Only the colleague's main calendar is reached this way.
- It is named with the address, for example "Calendar
  (blair@example.com)", and shows "read-only" where the share only allows
  reading. An entry shows "appears with the next sync" until the sync that
  the change starts has run.
- A refused address says why, and nothing is added: "*address* has not
  shared a calendar with you.", "… shares only free and busy times.", "… has
  no mailbox on this Exchange server." or "… is this mailbox's own
  calendar.".
- **Remove** asks first. The calendar's events are removed from UniHub with
  their ToDo states and subtasks; nothing changes at Exchange, and the
  colleague can be added again later.
- Where a colleague lets the mailbox change only its own entries, the
  calendar is writable in UniHub and Exchange refuses the rest: "Exchange
  does not let you change this entry."
- An appointment Exchange will not show (a colleague's private one) is
  left out.

**A calendar deleted in Outlook** goes from UniHub with its events at the
next sync, also while it lies in Exchange's Deleted Items. A calendar for
which Exchange answers anything but "not found", "access denied" included,
is kept with its events.

## Sync

Every 15 minutes and on **Sync now**, as CalDAV; Exchange sends UniHub no
change notices. Each calendar is listed by item id and change key, 500 a
page, and only new or changed events are fetched, 50 at a time. An event is
removed only when Exchange answers that it no longer has it; a listing that
ends early, a stopped batch or a busy server fails that sync and removes
nothing. A repeating event is read with the dates Exchange lists for it in
the window (365 days back, 730 ahead), its changed and cancelled dates
included, asked in slices of at most 92 days, and again once a day as its
dates move with the window. When Exchange asks UniHub to wait, it waits up
to a minute, three times, and then tries again later.

## Events

**What is kept.** Title, notes (as text), place, start and end (all-day or
not) and one reminder go both ways, as for Microsoft 365. Categories,
show-as, sensitivity, attachments and further reminders are not shown or
kept. A repeating event is stored as its dates, with changed dates as dates
of their own: UniHub shows that it repeats, not its rule. The event dialog
says "Reminder (Exchange keeps one)".

**All-day events** are written from midnight to midnight in the person's
time zone, which UniHub names to Exchange by its Windows name (a table from
Unicode's CLDR); a zone without a Windows name is written in UTC. They are
read on the day of the nearest midnight in that zone.

**Changes from UniHub.** Single events are created, edited, deleted and
moved; of a repeating event, one date can be changed or deleted, and the
title, notes, place and reminder of all dates. The time of all dates is
changed in Outlook. New repeating events are made in UniHub's own calendars
only. A change carries the change key UniHub last read and never
overwrites: an event changed in Outlook meanwhile is refused with "The event
was changed in Outlook in the meantime. It has been refreshed; please review
it and try again." Before it creates an event, UniHub looks for one with
the same UniHub UID in that calendar, so a create retried after a lost
answer never makes a second copy.

**Nothing is sent to anyone.** Every create, change and delete tells
Exchange to send no invitations or cancellations. Meetings (events with
attendees, also those the person was invited to) are shown and not changed:
editing, deleting, moving or restoring one is refused with "Meetings are
changed in Outlook." before anything is sent, as for Microsoft 365
([meetings](MICROSOFT_365.md#meetings)). A meeting's online-meeting link is
added as the last line of its notes when the notes do not hold it already.

**Moving and the bin.** A single event moves between Exchange calendars,
other server calendars and UniHub lists through the move journal
([Calendar](CALENDAR.md#writeback)). A deleted event goes to Exchange's
**Deleted Items** and to UniHub's bin; restoring it from the bin creates it
in Exchange again with the same UniHub UID. Deleting one date or a whole
repeating event is checked against `bin.delete` first. One date is removed
at Exchange for good; a whole series comes back from Outlook's **Deleted
Items**, not from UniHub's bin.

## What is stored

| What | Where |
| --- | --- |
| The Exchange calendar | A `calendar_accounts` row with `provider = 'ews'` linked to the mail account (`mail_account_id`), no password of its own; the address in `base_url` and in `provider_config.server` (`source: 'manual'`) |
| Colleagues' calendars | `provider_config.shared`: each address with the folder id Exchange gave its calendar |
| Events | iCalendar text in `calendar_remote_objects`, like CalDAV's and Microsoft's, with Exchange's item id and change key |

No table, migration or setting was added. A backup carries the Exchange
calendar with its address and its colleagues and no secret; a restore
brings it back without a link, it finds its mail account by address, and it
uses that account's password once the owner has reconnected the mail
account. The address is checked by the network policy on restore: one on a
private address not in `TRUSTED_MAIL_HOSTS` comes back inactive.

`PUT /api/mail/accounts/:id/calendar` takes `ews_url`,
the Exchange address, in place of `caldav_url` (both together are refused),
and `shared`, the colleagues' addresses, at most 20, which replace the
earlier list. `ews_url` is refused for a mailbox signed in at Microsoft or
Google, and `shared` without an Exchange calendar. Exchange's refusals
answer `409` with codes beginning `EWS_` (`EWS_LOGIN_REJECTED`,
`EWS_SHARED_REFUSED` and others), never `401`, which would read as a lost
UniHub session.

## For the UniHub administrator

Nothing has to be set up for Exchange calendars. Two existing settings
apply:

- **An Exchange server on a private address** (inside the organisation's
  network, or over a VPN that UniHub's server is part of) needs its host
  name in `TRUSTED_MAIL_HOSTS`, as a mail or CalDAV server on a private
  address does ([installation](INSTALLATION.md)).
- **An Exchange certificate from the organisation's own certificate
  authority** is trusted once the authority is added for the whole server:
  put its certificate (PEM) in a file the container can read and set
  `NODE_EXTRA_CA_CERTS` to that file's path, then restart UniHub. In
  Compose, mount the file read-only into the app container and add the
  variable to its environment. In the TrueNAS app, mount the folder that
  holds it with **Additional Storage** and add `NODE_EXTRA_CA_CERTS` under
  **Additional Environment Variables**
  ([TrueNAS](TRUENAS_INSTALLER.md)). Unlike mail, a calendar server has no
  "trust this certificate" confirmation per account. An Exchange server
  reachable from the internet usually has a public certificate and needs
  neither.

## For the Exchange administrator

What the mailbox needs on the Exchange side:

- **EWS reachable** from UniHub's server at `/EWS/Exchange.asmx`, over HTTPS.
  A load balancer or reverse proxy that passes the connection through or
  re-encrypts it works with Basic; Windows sign-in needs it to keep one
  connection to one server, as Outlook does.
- **Basic or Windows authentication (NTLM)** on the EWS virtual directory
  for the mailbox. Windows authentication is the default.
- **EWS allowed for the mailbox** (`EwsEnabled`), and, where an allow list of
  programs is enforced (`EwsApplicationAccessPolicy`, `EwsAllowList`), the
  program UniHub: it sends the User-Agent `UniHub/<version>`.
- **Extended Protection** at its default for the EWS address clients use
  ("Accept") is expected to let UniHub's Windows sign-in through, as
  Microsoft's documentation describes it; UniHub sends no channel binding. Set
  to "Required", expect it to refuse Windows sign-in; Basic is not affected.

What cannot work: pre-authentication in front of EWS (a sign-in page, an
identity provider, an application proxy), modern authentication only
(OAuth through AD FS or Microsoft Entra), multi-factor on every sign-in, a
client certificate, and Kerberos only.

## Not supported

- Microsoft 365 and Exchange Online ([Microsoft 365](MICROSOFT_365.md)).
- Finding the Exchange address by itself (Autodiscover); a calendar without
  a mail account; a calendar login other than the mail account's.
- Outlook's own list of shared calendars; a colleague's calendars other than
  the main one; public folders and room calendars; acting as a delegate.
- Changing at Exchange who a calendar is shared with; creating, renaming or
  deleting calendars at Exchange.
- Attendees, invitations, accepting and declining; Exchange tasks; contacts;
  mail over EWS.
- Exchange's change feed and live notifications (changes arrive with the
  next sync).
- Modern authentication on-premises and Kerberos; signing in to UniHub
  itself with Exchange.

## Verification

The flows are tested against a made-up Exchange (API tests and the e2e
stack, [e2e](../tools/e2e/README.md#exchange)); nothing has been run
against a real Exchange server. Until it has, expect differences in
particular in: the Windows sign-in with each name form and behind Extended
Protection; which shares Exchange reports as read-only or free and busy
only, and what it answers for a private appointment of a colleague; all-day
events as Outlook shows them; and a date changed in Outlook within a series
reaching UniHub (if Exchange does not mark the series changed, the date
arrives with the daily pass). Report a difference as a bug.
