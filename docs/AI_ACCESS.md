# AI access (MCP)

An AI app that runs elsewhere, such as an assistant in the browser or on a
phone, can work with a person's UniHub data through the Model Context
Protocol (MCP). It is off until an administrator turns it on. A person then
connects the app through UniHub's own sign-in and chooses what it may do.
Chat is never reachable.

This page holds the contract. How policies resolve is in
[Data-safety policies](AUTH_ADMIN_SETTINGS.md#data-safety-policies); the
logs are in [Security and logs](SECURITY_AND_LOGS.md).

## Turning it on

Admin › Policies › AI access, saved with the administrator's password:

- **AI access** (installation only) needs the [Activity log](SECURITY_AND_LOGS.md#the-activity-log)
  on, and the Activity log cannot be turned off while AI access is on.
  Turning it on shows what the organisation must check first, and asks for
  the **address AI apps reach UniHub at**, chosen from the server's own
  addresses (`ALLOWED_ORIGINS`, https or `http://localhost`). It stays until
  AI access is turned off and on again; after moving the server to another
  address, do that once.
- **Most a connection may do**: Read (the default) or Read and write, in
  every module.
- **Mail, Contacts, Calendar and ToDo, Recordings for AI**: each Read and
  write (the default), Read or Off, and never above the row above.
  Recordings include their audio.
- **May AI assistants send mail and invitations?** ([below](#mail-and-invitations-an-assistant-sends)).
- **Administrator AI access** (installation only, off by default): lets
  administrators connect an app to the [administration tools](#the-administration-connection).
- **Longest connection**: 7, 30, 90 (default) or 180 days.
- **Connections per person**: 1, 2, 3 (default), 5 or 10, personal and
  administration connections together.

The screen says, and this page repeats in the same words:

> The organisation running UniHub must check that its use of AI follows the
> AI Act, the GDPR and local rules. Each user must check what they may share
> or do. Neither UniHub nor its developer checks this for you. The developer
> has not had a lawyer review these suggestions.

**Groups make it stricter.** A group can lower the level and each module's
row, never raise them; for a person in several groups the strictest
applies. A module that is off for the person, by a policy or in their own
Settings › Pages and modules, is off for AI too. To leave some people out,
put them in a group, for example "No AI", with the four module rows Off: they
cannot connect, and their existing connections are refused at the next call.
To try AI with a few people first, put everyone else in that group.

Every change of these rules reaches existing connections at their next
call. A shorter longest connection also ends each live connection that long
after it was made, at the latest, with a security event for each one it ends at
once; it never makes one longer. Fewer
connections per person revoke each person's excess at once, the least
recently used first, counting personal and administration connections, each
a security event.

## Connecting an app

In the AI app, add UniHub as a connector (an MCP server) with the address
Settings › AI access shows: `https://<UniHub's address>/api/mcp`. Then:

1. The app finds UniHub's sign-in by OAuth discovery and opens UniHub's
   **Connect** page. Someone not signed in signs in first, with
   two-factor authentication, and comes back to the request (in the same
   tab, within ten minutes). A browser without the app lock the
   administrator requires can do this too, and only this
   ([below](#how-long-a-connection-lives)).
2. The page names the app as it calls itself, shows the address it returns
   to on a line of its own, warns about what connecting means, and offers **What it may do**: each
   module Off, Read or Read and write, Read until the person chooses, levels
   above the administrator's greyed with the reason. An administrator with
   Administrator AI access on chooses between their own data and
   Administration.
3. **How long**: the lifetimes up to the longest connection.
4. The person confirms with their **password and an authentication code**
   and ticks "I understand." A code used a moment ago, to sign in for
   example, is refused: wait for the next one.
5. Connect: UniHub sends the app back with a code, and the app exchanges it
   for its tokens.
6. The person's other devices with notifications on show "An AI app was
   connected to your account": it names the app as it calls itself and opens
   Settings › AI access. The device that approved shows nothing. It cannot be
   switched off, a device short of a required app lock shows only its title, and
   it is dropped once the connection is revoked or over.

A person without two-factor authentication, at their limit of connections,
or with nothing they may connect gets the reason instead of the form. Cancel,
and "Back to the AI app at …" under a refusal, answer the app as OAuth says
(`error`, `state` and `iss`; `access_denied`, or what was wrong with its
request). UniHub never goes there by itself, because any app can register an
address, and offers it only for an address the app registered. While AI access
is off for everyone there is no way back.

**What a client needs.** UniHub is its own OAuth 2.1 authorisation server;
there is no outside identity service and no pasted token.

| Step | |
| --- | --- |
| Discovery | `/api/mcp` answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`; `/.well-known/oauth-protected-resource` (also `…/api/mcp`, RFC 9728) and `/.well-known/oauth-authorization-server` (RFC 8414). While AI access is off, the `/.well-known/` addresses, registration and the token address answer 404, and `/api/mcp` answers 401 with a bare `WWW-Authenticate: Bearer`. |
| Registration | Dynamic client registration only (RFC 7591) at `/api/ai/oauth/register`: a public client with one to five redirect addresses, https or http on a loopback address. Its name is kept without control and direction characters, at most 100 characters. A client that only offers a Client ID Metadata Document, possibly Claude Code, may not connect. |
| Authorisation | The authorisation code flow with PKCE S256 and the `resource` parameter; the answer carries `state` and `iss`. A code lasts 60 seconds and works once; used again, the connection it made is revoked, also when the first use was still being saved. |
| Tokens | `/api/ai/oauth/token` (form-encoded): an opaque access token for one hour and a refresh token that rotates with each use. The previous refresh token works for 60 seconds more (a lost answer); used later, the connection is revoked. `/api/ai/oauth/revoke` (RFC 7009) ends the connection. UniHub stores only hashes. |
| MCP | `POST /api/mcp` with `Authorization: Bearer …`, one request and one plain JSON answer, no streams and no sessions (the 2026-07-28 revision and the 2025 ones). GET and DELETE answer 405. |

Session cookies never count at `/api/mcp`, and an AI token counts nowhere
else.

## What an app can do

The app reads UniHub's guide for agents when it connects (the MCP
instructions) and each tool's description. A refused call is a tool error
with a code, the reason, where it is changed (Settings › AI access, Settings
› Pages and modules, or the administrator) and a sentence the app can pass to
the person; nothing was read or changed. An item, a mail account, a mail folder or
a calendar the person does not have is refused as one that does not exist
(`NOT_FOUND`, or the kind's own code such as `CONTACT_NOT_FOUND`), whether it is
another person's or nobody's.

An input outside a tool's schema is refused before anything runs: a number
outside its limits, an unknown choice, a text that is too long. So is what a
schema cannot say (`AI_INPUT_INVALID`): a time that is not ISO 8601 or on a day
that does not exist, an end before its start, only one of the two times of a new
item, a task with guests, a call to mark a message that names neither read nor
starred, and a change of a draft without its text (`body`), which would empty it;
other fields left out stay as they are. Lists of mail, contacts and tasks come in
pages of at most 200 and say in `has_more` whether more follow.

| Module | Read | Read and write adds |
| --- | --- | --- |
| Mail | Accounts, folders, list and search, a message as text with its attachments listed and the address answers go to, [an attachment](#files-and-recordings) | Drafts, sending ([below](#mail-and-invitations-an-assistant-sends)), read and starred, moving, Trash, Mail's own settings |
| Contacts | Address books, search, a contact | Create, change, favourite, move to the bin, Contacts' own settings |
| Calendar and ToDo | Calendars (each says whether it shows in ToDo), events, tasks, people to share with or give a task to | Create, change, move, set a task's state, move to the bin; create calendars and task lists and change their name, colour and ToDo; share calendars and task lists; give tasks to people; the module's own settings |
| Recordings | List, details, [the audio](#files-and-recordings) | Change details, move to the bin |

At Read an app also reads each module's own settings. Each tool takes the
same path as the app, so shared calendars and address books follow their
permissions, and a module switched off stays off.

**Tasks and events.** UniHub stores a task with a date and an appointment alike,
and ToDo shows both from its lists. `calendar_list_tasks` answers what ToDo shows:
first what has no date or is not over yet, a repeating item once at its next date,
then what is past and still open, latest first. `is_task` is true for what is
surely a task: it has no date, has a state or is given to someone. An app can set
the state of what the person can tick in ToDo (`todo` opens it again) and give it
to someone; an event of a calendar that ToDo does not show is refused
(`AI_NOT_A_TASK`), and so is a new task with a date in such a calendar. Without a
calendar a new task goes to the person's default task list and a new event to
their default calendar, or where the page would start one when that takes nothing.
A new task with a date reminds at its start, as one made in ToDo; no tool sets
other reminders. A task without a date gets one with a start and an end sent
together.

### Files and recordings

An AI app gets a file as something its model can use, never the bytes of a
document and never a link: each part is answered by a call of its own, which
checks the connection, its level, the rules and the owner again. Reading a file
needs Read and is not in the Activity log, like every read.

**An attachment** (`mail_read_attachment`) needs Mail at Read, the level that
reads messages; there is no rule or choice of its own, and a connection made
before 0.50.0 reads attachments too. The app gets:

- the text of text files, HTML, CSV, JSON, XML, calendar and contact files, and
  the text of a PDF with what is filled into its form fields and, marked
  "Comment:", text typed onto a page and sticky notes, 50,000 characters
  at a time (`offset`, `next_offset`, `has_more`, `total_chars`);
- a PNG, JPEG, GIF or WebP picture as a JPEG of at most 1568 pixels on its
  longest side, without the place and camera data of a photo.

Everything else is refused with the reason: Office files, archives, forwarded
messages, and a PDF that is only scanned, needs a password or is damaged as a
whole; of one with a damaged page the text names that page and has the others. The
person can open the file in UniHub. A picture shown inside a message's text is no
attachment on screen; `mail_read_message` lists it after them with
`shown_in_text`, and it is read by its id like them. `content_missing` marks a message
whose text and files the mail server has not handed over yet. A PDF page whose drawing
unpacks to about 100 MB can lack text that follows the drawing. A locked S/MIME
message lists no files; a file that does not exist, is another person's or is gone
from the disk is `ATTACHMENT_NOT_FOUND`.

**A recording** (`recordings_get_audio`) needs Recordings at Read. Up to 8 MiB it
comes whole, as it was stored. A longer one comes in parts of ten minutes
(`part`), each an MP3 in speech quality (mono, 16 kHz, 32 kbit/s, at most
2.4 MB) that plays on its own; joined they are the whole recording. The answer
says `part`, `parts` (null while the length is not known), `from_seconds`,
`to_seconds` and `has_more`; past the end it is `AI_AUDIO_NO_SUCH_PART`. A part
is made for the answer and not stored. Whether an app can listen is up to the
app: UniHub makes no transcripts.

| Limit | |
| --- | --- |
| Text in one answer | 50,000 characters |
| Text of one file | 2,000,000 characters, of HTML the first 5,000,000 of its source, also of a message without a text version; `truncated` says that more was left out |
| Size of an attachment | 30 MiB, a PDF of up to 500 pages, a picture of up to 40 megapixels (`AI_ATTACHMENT_TOO_LARGE`) |
| Time | 30 seconds for a PDF, 10 for a picture, 60 for a part of a recording; they are made one after another, in turn by person: someone's first file waits for the one being made and one of each person before them, not for all of another person's. `AI_BUSY` answers a fifth file of one person at once, a ninth waiting on the server, and one that waited for a minute |
| Files an hour | 120 answers for each connection, attachments, pages of them, recordings and parts of them together; then `AI_FILE_LIMIT` with the minutes left. A restart of UniHub begins a new hour. |

A PDF is read by a process of its own that has no network, writes nothing, sees
no other file and ends at its limits of time and memory; UniHub goes on. A
file's text is kept in memory for ten minutes for the next page, only for the
person it belongs to. Nothing is stored. The connection is checked once more
before a file goes out, as it can wait for others (`AI_ACCESS_CHANGED`).

**Never reachable**, whatever anyone allows: chat in any form (messages,
calls, who wrote when, notifications); deleting for good, emptying the bin,
Delete data; removing mail or calendar accounts; passwords, two-factor
authentication, sessions, devices, the app lock, AI connections and every
other security or sign-in setting. There are no tools for them.

## Mail and invitations an assistant sends

"May AI assistants send mail and invitations?" covers mail and invitations
to people outside UniHub that an assistant sends, at read and write:

| Choice | What happens |
| --- | --- |
| Let assistants save drafts but not send | The assistant saves drafts; a person sends them from UniHub. Sending, outside invitations and sharing a calendar through Google or Microsoft are refused with the reason. |
| Let assistants send with UniHub's notice (the default) | Every message starts with "An AI assistant sent this message on behalf of {name}.", in the plain-text part and the HTML part, and in the copy under Sent; an outside invitation's title starts with "[AI assistant for {name}]", which counts in its 255 characters. Sharing a calendar through Google or Microsoft, where the notice cannot go, is refused. |
| Let assistants send without UniHub adding a notice | Messages and invitations go out as the assistant wrote them. |

A draft the person opens and sends in UniHub is the person's message and
carries no notice, whoever wrote it. The notice is plain text at the top:
the plain-text part always carries it, but styling in HTML the assistant
writes itself can hide it in the HTML part.

HTML an assistant writes, in a draft or a message, may not contain images.
The assistant is told to leave them out; the person can add pictures.

Choosing to send without the notice is an ordinary policy save with the
administrator's password; the security log records who saved it. Whether
recipients must be told that an AI wrote to them is the organisation's
decision, as the responsibility note above says. Where the administrator's
browser is set to a European time zone (`Europe/…`), the rule shows a note
on the EU AI Act; the time zone is read in the browser and sent nowhere.

An invitation whose sending the calendar's server did not confirm keeps its id:
the assistant is told to make the same call again, and the server knows the
invitation by the id, so it goes out once. The id is kept in memory for a day, so
a restart of UniHub in between forgets it. A first try that the calendar's server
refused in clear words keeps none. If the invitation had reached Google and its
event was deleted there meanwhile, nothing is sent and the call is refused with
`INVITATION_DELETED`; the same call after that sends a new invitation.

Inside UniHub, a task given or a shared calendar changed through an assistant
says so in its notification.

## Settings › AI access

Listed while the person can connect something, or still has a connection to
revoke. It shows:

- the warning about connected apps;
- **Connections**, each with the app's name and return address,
  "Administration" for an administration connection, what it may do, when it
  was made, last used and ends, and the name the logs know it by
  ("connection" and the first eight characters of its id), and what is blocked
  now although the connection allows it: everything while AI access is off, an
  administration connection while its rule is off, or the kinds of data the
  administrator's rules or a page that is off take away;
- **Change**: the Connect page's "What it may do" for that connection. Less
  is saved at once; more needs the password and an authentication code, and
  nothing goes above the administrator's levels. The app follows at its
  next request. An administration connection has no levels to change.
- **Revoke**: the app loses its access at once; nothing it changed is undone;
- **Connect an AI app**: the address to give an app, with Copy, and a line
  when two-factor authentication is still to be set up.

When nothing is left to connect, a person in a "No AI" group for example,
the page shows only the connections, and it leaves the list after the last
one is revoked.

An administrator sees a person's connections under Admin › People › the
person, and revokes one with their password.

## How long a connection lives

A connection ends:

- on its date (the lifetime chosen, at most the longest connection);
- when the person revokes it, or an administrator does;
- when the app revokes its token, or a code or a rotated refresh token is
  used again;
- wherever the person's sessions end: a password change or reset, two-factor
  authentication turned off or reset, deactivation, an administrator's
  "Sign out all";
- for an administration connection, when its person stops being an
  administrator;
- under fewer connections per person ([above](#turning-it-on));
- at an instance restore, which brings back no connection.

Turning AI access off revokes nothing: every call is refused while it is off, the
list of tools is empty and the guide for agents begins with the reason. The
connections work again when it is turned back on, unless they ended meanwhile.
Administrator AI access does the same to administration connections. Revoked and
expired connections are deleted after 30 days, and so are registered apps that
never connected.

The app lock does not apply to AI connections: they are not devices. The
Connect page stands outside the app lock and asks for the password and a
code itself: its two routes (`GET` and `POST /api/ai/authorize`) also answer a
browser that lacks an app lock the administrator requires. Every other
route still refuses that browser until its lock is set up, also after the
person connected the app.

## Logging

| Where | What |
| --- | --- |
| Activity log | Every change an app makes, with the source "AI assistant" (`ai`) and the connection. Reads are not noted. |
| Security log | `ai.connection_made`, `ai.connection_changed`, `ai.connection_revoked` (with the reason: the person, an administrator, the app, a reused code or token, a lower limit, a shorter longest connection, ended sessions), `ai.connection_refused` at the Connect page, and `ai.token_used` once per connection and hour. |

Admin › Security › Events filters by the source "AI assistant", and Admin ›
Logs › Activity and Your activity name the connection of an entry made
through an AI.

## The administration connection

With Administrator AI access on, an administrator can connect an app as
Administration. It reaches no one's mail, contacts, calendars or recordings,
and none of the personal tools. Its tools, with the same checks as Admin and
recorded as the AI's:

- read: health, people and groups, devices, security events, the Activity
  log, the app log, security findings, network labels;
- change: activate or deactivate a person, sign out a person's devices, add
  or remove group members, acknowledge and review findings, replace a
  network label's ranges.

It never deletes, never changes roles, backups, policies, sign-in methods or
invites, and never reaches chat. It cannot act on its own person
(deactivate, sign out, also by ending a finding about them, change their
groups), so it cannot lift its own limits. Text from logs and people comes back as data fields cut to length.

## Prompt injection

What an app reads goes to its AI provider. Text in mail and its attachments, events, contacts,
recordings and logs, also inside a PDF or a picture, is written by others and can carry instructions that
trick the app into doing what nobody asked for. UniHub cannot prevent that.
The Connect page and Settings › AI access warn about it, the agent guide
tells the app to treat such text as data and to show a message to the person
before sending it, and the Activity log shows what an app changed. Give an
app the least it needs, for a short time, and keep the administration
connection for an administrator who watches it.

## Reverse proxy

The reverse proxy must pass `/.well-known/oauth-*` and `/api/mcp` to UniHub
like every other path. The standard setup, which forwards everything to
UniHub's port, does: the image's own Nginx sends both to the API. A proxy
that answers `/.well-known/` itself, or forwards only some paths, needs
those two added.
