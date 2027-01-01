# UniHub project preferences

Accepted product and design decisions that ordinary work must preserve. This
file pins *what the maintainer decided*; [AGENTS.md](../../AGENTS.md) says how to
work, and the feature documents under `docs/` describe how things are built.
Detailed implementation facts stay in source. Pinned on 2026-10-16 against
release 0.21.4.

## How to use this file

- **Order of precedence.** An explicit instruction in the current task wins.
  Then this file. Then [Visual style](visual-style.md). Then any general
  design guidance a skill or model brings along. Approved existing design
  always beats a skill's generic aesthetics: a frontend or design skill may
  choose details this file leaves open, and may not reopen a decision below.
- **Superseding.** Only new explicit maintainer direction supersedes a
  decision. A general request to improve, modernize or "use your judgment" does
  not reopen a specific accepted choice. When a decision changes, rewrite its
  entry with the new date and move the old text to
  [Superseded decisions](#superseded-decisions) so old instructions do not
  return.
- **Conflicts.** When a task cannot be done without changing a decision below,
  or two decisions collide, flag it before changing the affected behavior:
  state the existing choice, the proposed difference, the tradeoff and a
  recommendation, then continue unaffected work. A code regression against a
  decision is a bug to fix, not a reason to rewrite the decision.
- **New ideas** go under [Open decisions and conflicts](#open-decisions-and-conflicts)
  or into the task report. They are not decisions until the maintainer accepts
  them.

Each decision has a stable ID, a status, the date it was pinned, what it
covers, the decision itself, and its evidence.

| Status | Meaning |
| --- | --- |
| Accepted | Explicit maintainer direction, approval of a concrete proposal, or part of the baseline the maintainer asked to pin on 2026-10-16. |
| Proposed | A suggestion from an audit or an agent, waiting for the maintainer. |
| Open conflict | Two accepted things disagree, or a decision cannot be kept as stated. |
| Superseded | Replaced by later explicit direction; kept so the old choice is recognised. |

Each accepted entry also says how far it is verified: **in source** means the
behavior exists at 0.21.4 in the cited files; **not yet runtime-tested** means
the cited source supports the promise, but no browser, device or installation
check of this exact promise exists yet.

Evidence names repository files and public release notes
([CHANGELOG.md](../../CHANGELOG.md)). Maintainer decisions are given in substance,
not verbatim, and dated by the release they first shipped in.

## Accepted decisions

### Identity and theme

#### P-01 Black, white and blue

Accepted, in source. Pinned 2026-10-16.

UniHub's identity is a black page, white text and one blue accent, with dark
grey cards and floating surfaces on it
([P-71](#p-71-cards-without-borders-the-looks-keep-their-reasons)). Semantic
colours carry meaning and are never reused for decoration: warning is attention (overdue,
needs a decision), destructive is reserved for actions that remove something,
success and info keep their roles. Feature views use the semantic CSS variables
through Tailwind classes and never hard-coded colours.

Evidence: `src/index.css` (the `:root, .light` and `.dark` blocks and their
header comment), `tailwind.config.ts` (every colour maps to a variable),
[Visual style](visual-style.md).

#### P-02 Dark is the default; Light and System must work equally

Accepted, in source. Pinned 2026-10-16.

The theme mode is a per-device choice with three values: Dark (default), Light
and System. The page is coloured before the first paint from the stored mode so
there is no flash, and the browser or Android chrome follows the resolved
background. Every screen must be usable in both resolved modes.

Evidence: `public/theme-init.js`, loaded first by `index.html` (pre-paint
script reads the stored mode and look; external since 0.23.0 because the
Content-Security-Policy forbids inline scripts),
`src/components/theme/ThemeProvider.tsx` (default `dark`, system enabled,
updates `theme-color` and the Android status bar), `src/lib/platform.ts`
(`showThemeInApp`), `docs/ANDROID.md` (the `theme` bridge message),
`src/components/settings/AppearanceSettings.tsx` (Theme switch).

#### P-03 Looks are per device; the accent is per account

Accepted, in source. Pinned 2026-10-16 (requested for 0.21.1; accents 0.20.0).

Each mode has a set of *looks*: Dark has Default, OLED black, Dim, High
contrast, Colour-safe and Neon; Light has Default, Paper, High contrast and
Colour-safe. A look is remembered on the device, separately for dark and light,
and never with the account, so one person can run OLED black on a phone and Dim
on a laptop. Each look exists for a stated reason shown under its swatch; a new
look needs such a reason, not only a colour scheme. The listed looks are the
current baseline, not an inferred permanent limit on future choices.

The accent colour (blue, indigo, violet, pink, teal, green) is saved with the
account, applied on every device, and written inline on `<html>` so it works on
top of every look. The UniHub mark and page icon follow the accent. Text on the
accent must stay legible (WCAG AA) in both modes and every look; High contrast
moves the accent until 7:1 is reached. Semantic colours do not follow the
accent, so an accent never collides with a meaning.

Evidence: `src/lib/theme.ts` (the looks table, storage keys
`unihub:theme:dark` and `unihub:theme:light`), `src/index.css`
(`[data-theme]` blocks), `src/lib/accent.ts`, `src/components/theme/`,
`src/test/appearance-settings.test.tsx` (contrast test over every look),
CHANGELOG 0.21.1 "Looks", CHANGELOG 0.20.0 (Appearance settings with accents).

#### P-04 Type and tone

Accepted, in source. Pinned 2026-10-16.

Inter for interface text, JetBrains Mono where fixed-width helps (chords, code,
tabular data). Headings and actions are plain sentence case. Hierarchy comes
from spacing, size, alignment and tone; cards group content
([P-71](#p-71-cards-without-borders-the-looks-keep-their-reasons)), and
borders, gradients and motion appear only where they mark a real
distinction. Interface text is kept short; the maintainer asked for
unnecessary UI text to be removed (0.19.x). Within that, copy says what happens ("Save draft", "Delete"), keeps one name for one action
through a flow, and errors say what went wrong and what to do.

The two fonts ship with the app and load from its own origin, never from a
font service (maintainer, 2026-10-19: until 0.23.0 the security policy refused
the Google Fonts import, so installations showed fallback fonts).

Evidence: `src/main.tsx` (Fontsource imports), `src/index.css` (`body`,
headings, `code, pre`), `tailwind.config.ts` (`fontFamily`),
[Visual style](visual-style.md).

#### P-05 Reuse the existing controls

Accepted, in source. Pinned 2026-10-16.

New UI composes `src/components/ui/` controls and their variants (`Button`
sizes and variants, `Chip`/`ChipGroup`, `Sheet`, `Dialog`, `DropdownMenu`,
`EmptyState`, `LoadingState`, `ErrorState`, …). A common control never gets a
second visual treatment when an existing variant fits; feature-specific layout
stays in the feature component.

Evidence: `src/components/ui/`, `src/components/ui/button-variants.ts`,
`src/components/ui/chips.tsx`, `src/components/ui/page-states.tsx`.

#### P-71 Cards without borders; the looks keep their reasons

Accepted 2026-12-02, changed 2026-12-05 (maintainer, for 0.40.0). Built in
0.40.0. Amends P-01 (where the grey surfaces are), P-03 (OLED black keeps its black page and gets the darkest cards),
P-04 (cards group; borders are not the default separator) and P-07 (rows, not
cards).

A surface is told from the page by its tone, not by a line: sections, the
reader, an open chat and dialogs are rounded cards; pills and round buttons;
hairlines only where a line is the content (a grid, a table). OLED black keeps
a true black page and gets the darkest grey cards (8 %). High contrast keeps a
border around every card and field; Colour-safe keeps its colours. Rows still
show everything they hold and never fold
([P-07](#p-07-content-rows-stay-in-view-nothing-folds-data-away)); a row is
not a card of its own, except a task on a board.

Evidence: `src/index.css` (the looks, `--raised`), `tailwind.config.ts` (the
`card`, `row` and `field` radii), `src/lib/theme.ts`,
`src/test/appearance-settings.test.tsx` (text on a card, on `muted` and on a
floating surface in every look), the `todo-wide-*` pictures in every look.

### Layout and navigation

#### P-70 One sidebar, a bottom bar on phones

Accepted 2026-12-02, changed 2026-12-05 (maintainer, for 0.40.0). Built in
0.40.0. Supersedes P-06 and P-08.

Global navigation is one labelled sidebar on wide windows: Search, the pages
in the person's order, then Admin, Settings and the account. The pages are a
fixed block: the open page's lists or folders stand under the last page,
behind a hairline, so no page moves when another is opened (maintainer,
2026-12-11, for 0.40.16). It folds to icons with short names,
for every page at once, remembered in the browser; below 1024 px it is folded
and the lists open as a sheet from the pill in the title. Phones have a bottom
bar with the first four pages and More; the open page stands in a pill.
Settings and Admin keep a column of their own beside the sidebar, so the pages
stay in view; on a phone `/settings` is the list and a section opens with
Back. Every page still renders through `PageShell` and hands its lists to the
shell; no page draws a second sidebar. A page has at most one floating main
action. On Calendar below 1280 px the main action stands in the header: the
week takes the whole width there and a floating button would cover its last
day (decided with the week's design, built in 0.40.19). Layout follows the window's width only, never touch capability: phone
layout below 768 px, folded sidebar below 1024 px, mail split view from
1280 px.

Evidence: `src/components/layout/AppSidebar.tsx`, `AppLayout.tsx`
(`unihub:sidebar:folded`), `BottomNav.tsx`, `PageShell.tsx` (the lists'
portal, `panelBeside`, `FloatingAction`), `src/hooks/use-mobile.tsx`,
`src/test/page-shell.test.tsx`, `tools/ui-regression/tests/behaviour.spec.ts`.

#### P-07 Content rows stay in view; nothing folds data away

Accepted, in source. Pinned 2026-10-16 (requested for 0.20.0, reinforced for
0.21.1).

Tasks, songs and recordings are rows with everything they hold in view: title,
when, description, the source email, subtasks, chords, tags, the player for the
one playing. Rows are never collapsible, and collapsing is not offered as an
option. Pages scroll instead. Views and lists are chosen with chip rows in the
header, shown in full, not hidden behind a disclosure. A content item is a
row, not a card of its own
([P-71](#p-71-cards-without-borders-the-looks-keep-their-reasons)), with one
main action per row and the rest in the row's menu. Since 0.40.3
(maintainer, 2026-12-05) a row also shows its most used menu entries as a pill
of icon buttons while the mouse is on it or the keyboard's focus is in it: a
task's Do today, Move to another time and Assign…, a message's Read or unread,
Move and Delete. Each is a shortcut to an entry that stays in the menu or the
toolbar, greyed with the same reason; touch screens show none.

Maintainer's reasoning: collapsing only hides data that needs to be seen, and a
scrollable page works better without it on both desktop and phone.

Evidence: `src/pages/TodoPage.tsx` ("Views and lists stay in sight on every
window size; nothing folds away"), `src/components/todo/TaskRow.tsx`,
`src/pages/Music.tsx` (`SongRow`), `src/components/recordings/RecordingRows.tsx`,
`src/components/ui/chips.tsx`, `src/components/ui/row-actions.tsx`, CHANGELOG
0.20.0 (collapsed panels removed).

#### P-93 English and German, in each person's language

Accepted 2026-12-23 (maintainer, D301 to D311, for 0.46.0). Being built in
0.46.0; not yet runtime-tested.

UniHub speaks English and German, English by default. Each person chooses
their language in Settings › Profile: "Same as this device" (the default),
English or Deutsch. With "Same as this device" the page follows the
device's languages, the first that is English or German. An administrator
sets the installation's default language in Admin › Server settings; it
applies on a device whose language is neither, and to mails and
notifications until a device of the person has used UniHub. Pages,
refusals, notifications and UniHub's own mails follow the person's
language; a change reloads the page. German addresses people with "du".
Dates and numbers follow the language. What people named themselves
(calendars, folders, lists) is never translated; folders UniHub recognises
by role show the role's name in the person's language, and so do the three
names UniHub gives itself (the book "Company", the calendar account "Local
Calendar" and its calendar "Default") while they are unchanged; nothing
stored changes (2026-12-27, for 0.49.4). The phone apps' own
screens follow the phone's language. Documentation, logs and the API's
machine fields stay English.

Evidence: `src/i18n/`, `api/src/i18n/`, `api/src/services/settings-registry.ts`
(`language`, `language_seen`), `api/tests/language-mysql-integration.test.cts`,
`src/test/language.test.tsx`.

#### P-94 AI access: OAuth only, denied by default, never chat

Accepted 2026-12-23 (maintainer, for 0.43.0). Built in 0.43.0
([AI access](../AI_ACCESS.md)); not yet tested with a real AI app.

- **OAuth only.** An AI app connects through UniHub's own sign-in with
  two-factor authentication and a Connect page where the person chooses
  what it may do; no pasted tokens, no outside identity service.
- **Denied by default, groups as ceilings.** AI access is off for the
  installation until an administrator turns it on. The administrator sets
  the most a connection may do overall and per module, groups only lower
  it, and a person chooses within that for each connection. One person is
  left out by a group ("No AI"), not by a per-person setting. Limits that
  get stricter reach existing connections.
- **Files as text, pictures and sound**, never as the bytes of a document or a
  link. "Mail for AI: Read" covers attachments, also for connections that exist
  already: no rule or choice of its own (accepted 2026-12-28, for 0.50.0).
- **No chat in any form**: no messages, calls, activity or notifications.
- **The never-list.** No tool deletes for good, empties the bin, deletes data
  or removes accounts, and none reaches passwords, two-factor
  authentication, sessions, devices, the app lock, AI connections or any
  other security or sign-in setting.
- **Outgoing mail and invitations**: drafts only, with UniHub's notice (the
  default), or without it, chosen by the administrator as an ordinary policy
  save. UniHub offers the settings; the organisation decides and answers
  for its use, and the texts never say otherwise.
- **AI access requires the Activity log**, which cannot be turned off while
  AI access is on.
- **An administration connection cannot change its own person**, so it
  cannot lift its own limits, and it never changes roles, policies, backups,
  sign-in methods or invites.

Evidence: `api/src/services/ai-access.ts`, `api/src/services/mcp.ts`,
`api/src/services/mcp-tools.ts`, `api/src/services/mcp-admin.ts`,
`src/pages/AiConnect.tsx`, `src/components/settings/AiAccessSettings.tsx`;
tests `api/tests/ai-access-mysql-integration.test.cts`,
`tools/e2e/tests/ai/ai-access.e2e.ts`.

#### P-96 Event lengths are quick buttons under the date fields

Accepted by the maintainer on 2026-12-23 for 0.47.1. Being built in 0.47.1; not
yet runtime-tested.

Event lengths are quick buttons under the date fields: 15 min, 30 min, 1 h,
2 h, All day; the chosen one filled; a typed value clears it. Default length
is a per-person setting in minutes (default 60); all day per event. The All
day button replaced the All day switch. The End follows the Start and keeps the
length, until the person types an End (maintainer, 2026-12-27, for 0.49.2).

Evidence: `src/components/calendar/EventDialog.tsx`,
`src/components/settings/CalendarSettings.tsx`, `src/lib/calendar-api.ts`
(`EVENT_LENGTHS`), `api/src/services/settings-registry.ts`
(`default_event_length`), `tools/e2e/tests/calendar/preferences.e2e.ts`.

#### P-92 Calendar information, assignments and invitations are separate

Accepted (maintainer), recorded 2026-12-21. Built in 0.42.1.

Group calendars announce dates without a type picker or attendance prompt.
Give projects their own group task lists. A member can take a task or add
a personal reminder without answering a meeting. Preserve older combined
calendars. Allow personal grants to override inherited calendar visibility
in either direction. Keep invitation replies with the originating account
even when the default for new items changes. Show whose calendar will
change and who will be notified before an external write. See
[Calendar collaboration](../CALENDAR.md#calendar-collaboration) for
the implemented subset.

#### P-91 An upgrade never silently deletes people's files

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([Old personal backups](../DATA_RECOVERY.md#old-personal-backups)).

Data a release no longer uses is removed by an explicit administrator action
that names what it deletes, never by the upgrade itself. The old personal
backup archives stay in the uploads volume until an administrator chooses
"Remove old personal backups", which deletes only the files those backups
recorded.

#### P-90 No large upload through a proxy

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([Instance backup](../DATA_RECOVERY.md#instance-backup)).

A restore reads a file that is already in the backup folder, from the first
run's setup screen or the command in the image; nobody uploads a backup
through the browser. A backup downloads as a stream, only for an
administrator after re-entering their password, and each download is a
security log entry.

#### P-89 The instance key alone restores everything

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([The key](../DATA_RECOVERY.md#the-key)).

`ENCRYPTION_KEY` and the key it replaced travel inside the encrypted backup,
so a new installation with keys of its own restores stored passwords,
sign-in keys and S/MIME keys with the instance backup key alone.
`JWT_SECRET` is not in the backup.

#### P-88 Backups live in the existing persistent storage

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([The folder](../DATA_RECOVERY.md#the-folder)).

Backups go to a dedicated folder inside `/app/uploads`. UniHub never requires
a new volume or mount for them and never writes a backup only to the
container's own layer: when `/app/uploads` is not a mounted volume, backups
stay off and say why. A separate `INSTANCE_BACKUP_DIR` stays optional.

#### P-87 Export my data is one way

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([Export my data](../DATA_EXPORT.md)).

Each person exports their own mail (.eml), contacts (vCard 4.0), calendars
and tasks (iCalendar) and recordings and music as their files, in one
AES-256 ZIP that 7-Zip and other archivers open with a password shown once.
Nothing imports an export back into UniHub.

#### P-86 One backup: the instance backup

Accepted 2026-12-20 (maintainer, for 0.42.0). Built in 0.42.0
([Instance backup](../DATA_RECOVERY.md#instance-backup)). Changes P-20 and
P-35.

The instance backup is the one backup, on by default. It holds the data only
UniHub holds: people, groups, rules, settings, calendars and tasks, contacts,
recordings, encrypted chats, all Download and Download-and-delete mail,
provider calendar copies, the security log, its findings and the Activity
log. Sync-mode mail the providers still hold is left out unless an
administrator switches on "Include synced mail"; the app log files are never
in it. Personal backups no longer exist. Administrators see one entry in the
bell while the last good backup is older than two days (2026-12-27).

#### P-85 The app log stays out of backups

Accepted 2026-12-06 (maintainer, for 0.41.0). Built in 0.41.0
([App log](../SECURITY_AND_LOGS.md#the-app-log)).

The server's log is a file a day in the uploads volume, at most 60 MB, kept
14 days and in no backup. It never holds message content; a mail or calendar
server's own error text stays in it, because finding a cause depends on it.
Its level is set in Admin; Debug ends by itself after 24 hours.

#### P-84 People are told while the Activity log is on

Accepted 2026-12-06 (maintainer, for 0.41.0). Built in 0.41.0
([The Activity log](../SECURITY_AND_LOGS.md#the-activity-log)).

The Activity log is off until an administrator switches it on for everyone.
While it is on, everyone sees "Your administrator keeps a record of your
actions." in the rules notice, on the sign-up form and in Settings, with an
info button saying what is and is never noted, who turned it on, how long
entries are kept and where to see your own. Turned off, earlier entries stay
until they reach their age.

#### P-83 Nothing is blocked in the app

Accepted 2026-12-06 (maintainer, for 0.41.0). Built in 0.41.0
([Security and logs](../SECURITY_AND_LOGS.md)).

The security checks flag; administrators decide: Fine remembers the network
for that person, End it signs the device out and can deactivate the account.
Network labels only name address ranges Allowed or Flag. Blocking addresses
belongs to the reverse proxy.

#### P-82 Logs hold ids, never content

Accepted 2026-12-06 (maintainer, for 0.41.0; settings and admin actions
2026-12-19). Built in 0.41.0 ([Security and logs](../SECURITY_AND_LOGS.md)).

The security log, the Activity log and the app log hold ids, counts, codes and
folder, calendar or list names, never subjects, bodies, titles, contact
fields, chat text, file names, search words or secrets. Settings changes name
the setting, with from and to only for on/off, choice and number settings.
Administrators read everything, and their own actions are security log
entries with source, address and device. Each person reads their own entries,
with addresses only of their own actions. The managers of a shared calendar,
task list or address book see its changes without addresses, naming only
that calendar or list. Reads are not recorded, except downloads of the app
log.

#### P-81 Download mode is experimental

Accepted 2026-12-19 (maintainer, for 0.40.32). Built in 0.40.32
([Download and Sync](../MAIL_MODES.md#download)).

Download mode is labelled experimental in the mode picker, where server
deletion is switched on, and in the mail modes page: "Experimental. Not a
backup, and UniHub has no reliable export yet. Use it only for mail you can
afford to lose." Sync mode and existing accounts are unchanged and nothing is
migrated. Whether Download mode stays once backups and mail export are reliable
is open.

#### P-80 No notification about your own new items

Accepted 2026-12-19 (maintainer, for 0.40.31). Built in 0.40.31
([Notifications](../PWA.md)).

Creating an event or a task in UniHub notifies nobody about it as a new item,
not even the person's own other devices: they already know. People who follow
changes to a shared calendar and the person a task is given to are still
notified. Items that arrive from a provider's calendar sync still announce
themselves to the account's owner.

#### P-79 Offline: some changes wait, and the banner says so

Accepted 2026-12-19 (maintainer, for 0.40.31). Built in 0.40.31
([Offline](../OFFLINE.md)).

Offline, the changes the app already queues (such as ticking a task done) stay
allowed and are sent when the connection returns. The offline banner does not
promise "read-only"; it says that some changes are sent later.

Since 0.49 a change made without a connection is refused at once and never
held, so the banner says that most changes need a connection. A Chat message
and a recording not uploaded yet still wait.

#### P-78 Android Back walks back like browser history

Accepted 2026-12-18 (maintainer, for 0.40.29). Built in 0.40.29
([Android](../ANDROID.md)).

Each Back press undoes one step: first an open dialog, sheet or menu, then the
open detail (a message, a task card), then the screen the person was on before
inside UniHub, section by section. The app leaves only when nothing is left.
A detail closes the same way as its own back arrow, including the question
about an unsaved reply.

#### P-77 Queued chat files stay with their chat

Accepted 2026-12-18 (maintainer, for 0.40.28). Built in 0.40.28
([Chat](../CHAT.md)).

Files waiting above the message field belong to their chat for as long as the
app runs: opening another chat and coming back shows them again. A reload or a
sign-out clears them, and another account never sees them. A recording that
ends while a message is being edited joins that list instead of being lost.

#### P-76 No loading line behind a list already on screen

Accepted 2026-12-18 (maintainer, for 0.40.27). Built in 0.40.27
([UI acceptance](../UI_ACCEPTANCE.md) N-11).

A page that already shows its own data refreshes it silently: no moving line,
no spinner. The thin line under the page title is only for a screen that shows
something other than what was asked for while it waits (a Calendar month whose
events have not arrived). A failed refresh still says "Could not update" with
Try again. While the live connection is up, Mail does not ask the server again
on opening; changes arrive as events. The maintainer, and a friend using
UniHub, read the line that showed on nearly every Mail open as "mail is slow".

Since 2026-12-31 (maintainer) the sync button in Mail does not turn either while
a sync runs: something nearly always syncs. The panel behind its small arrow
keeps every detail.

#### P-72 Settings in groups, Admin beside it

Accepted 2026-12-02, changed 2026-12-05 (maintainer, for 0.40.0). Built in
0.40.0.

Settings has four groups (You, This device, Apps, Your data) with a search and
each entry's current value; what needs attention stands in a strip on top.
Admin is its own entry with People, Shared and Server; a person's page is in
tabs. A locked module's value is not shown.

Evidence: `src/components/settings/settings-sections.ts`, `settings-values.ts`,
`SettingsPanel.tsx`, `src/pages/AdminUserDetail.tsx`,
`src/test/app-lock-settings-page.test.tsx`,
`tools/e2e/tests/settings/phone-list.e2e.ts`.

#### P-09 The mail reader is a resizable column, remembered per machine

Accepted, in source. Pinned 2026-10-16 (requested for 0.21.1).

On wide windows (1280 px and up) the reader is the right column of a split
view. Its left edge can be dragged, or nudged with the arrow keys on the
handle, between 30 % and 70 % of the page; the list always keeps at least 20
rem. Double-click resets to the default 45 %. The share is stored in this
browser and survives window resizing. Below 1280 px the reader takes the whole
page and returns to the list with its Back action.

Evidence: `src/components/mail/MailReader.tsx` (`unihub:mail:reader-width`,
`defaultValue: 0.45, min: 0.3, max: 0.7`), `src/hooks/use-resizable-width.ts`,
`src/test/resizable-width.test.tsx`.

#### P-10 What is remembered on the device, and what travels with the account

Accepted, in source. Pinned 2026-10-16.

Per device (browser storage, never sent to the server): theme mode, the look for
each mode, the sidebar's fold, the fold of Mail's folder list (since 0.40.15)
and of each folder with subfolders in it (since 0.40.22),
the mail reader share, the last task list
used from an email, the install-prompt state, offline snapshots. A copy of the
accent is kept on the device only so a reload does not flash blue before the
preference loads.

Per account (server preferences, so every device follows): accent colour,
default send-from mail account, page order and visibility, modules, timezone,
notification choices, what a swipe on a phone's mail row does (since 0.40.3,
[P-73](#p-73-undo-after-a-move-or-delete-swipe-on-a-phones-mail-row)), what
Calendar shows when it is opened again and after how long out of sight
(maintainer, 2026-12-11, for 0.40.16: where it was, the current week or
month, or today; today after 15 minutes unless the person chooses otherwise).
The place itself, the view (day, work week, week or month; four values since
0.40.19) and when Calendar was last on screen stay on the device.

Per mail account, also on the server: the pinned folders of Mail and their
order (maintainer, 2026-12-11, for 0.40.18; the setting `pinned_folders`).
Each mail account has its own pins, on every device. Whether "More folders" is
open stays on the device.

Mail's subfolders come in two steps (maintainer, 2026-12-11, question 4 of the
second round; the request itself is of the same day). 0.40.22 shows them:
folders stand under their parent as on the mail server, in the folder list,
Move and the rules, and a new folder can be made inside another. Nothing else
is sent to a mail server; a folder with subfolders is not deleted. 0.40.23
moves and renames them: by dragging a folder onto another or to another
level, and with Rename and Move in Manage folders. A folder moved or renamed
in UniHub keeps its messages and their state, its pins, rules and
notification choices, and nothing is read again; the list waits for the mail
server and moves nothing in advance. The contract is
in [docs/MAIL_SYNC.md](../MAIL_SYNC.md#subfolders), the screens in
[UI acceptance](../UI_ACCEPTANCE.md) M-29.

A device setting says "Saved on this device" in Settings; an account setting
says it follows the account. When storage is unavailable, the default applies
and nothing breaks.

Since 0.29.0 (the accepted 0.29.0 plan, 2026-11-10) a third kind exists: the
app lock's settings are per device but kept with the device's record on the
server, because the server enforces what an administrator requires and
decides notification content per device. They do not follow the account to
other devices. The UniHub PIN itself stays in the browser and never reaches
the server.

Since 0.37.0 a fourth kind exists, the last view: every device keeps the
first-screen lists of its last start, sealed with a key the server derives
per person and device and gives only to a live session. It cannot be read
offline, after sign-out or by another person, opens only after the app lock,
is cleared with the offline data and has no switch
([P-54](#p-54-the-last-view-on-the-device-sealed)).

Since 0.40.20 a fifth kind exists, Calendar's layout (maintainer, 2026-12-11:
"per device with import"): the strips of the week with their calendars, and
which of the person's own calendars are ticked. It is the device's, kept in
the browser, and also with the device's record on the server (the device
setting `calendar_layout`) so that another device of the person can copy it
as it is at that moment; nothing follows afterwards. A personal backup does
not hold it, and it goes with its device. Calendars others share stay ticked
per account, as before.

Evidence: `src/lib/theme.ts`, `src/lib/accent.ts`, `src/hooks/use-persisted-flag.ts`,
`src/hooks/use-resizable-width.ts`, `src/lib/email-tasks.ts` (`email-task-list`),
`src/components/settings/AppearanceSettings.tsx` (the two descriptions),
`src/hooks/use-mail-compose.ts` (`default_mail_account_id`), `docs/MODULES.md`.

### Input, focus and accessibility

#### P-11 Touch targets are bigger on touch screens and never overlap

Accepted, in source. Pinned 2026-10-16 (requested for 0.20.0 and 0.21.1).

On coarse pointers controls grow about 15 %: buttons, inputs, chips, menu rows,
checkboxes, the done circle, the bottom-bar glyphs. Widths and font sizes do not
balloon, nothing overflows the screen. Any control that stays under 44 px gets a
44 px tap area through `tap-area`. Where neighbours' tap areas would overlap,
the group gets a `touch:` gap so a tap cannot land on a destructive neighbour by
accident. Nothing changes for a mouse.

Maintainer's reasoning: on a current mid-size Android phone the targets were
usable but not confident; make them 10 to 20 % bigger without widening the
layout or inflating the type.

Evidence: `src/index.css` (`.tap-area` under `@layer components`),
`tailwind.config.ts` (`touch` variant), `src/components/ui/button-variants.ts`,
`src/components/ui/checkbox.tsx`, `src/components/todo/TaskRow.tsx`, the
`touch:gap` uses in `src/components/mail/MailPanel.tsx`,
`src/components/mail/MailCompose.tsx` and `src/components/layout/PageShell.tsx`,
CHANGELOG 0.21.1 "Changed", CHANGELOG 0.20.0 (item 7).

#### P-12 Keyboard focus is visible and returns to where the user was

Accepted, in source. Pinned 2026-10-16.

Every interactive element shows a focus ring (`focus-visible:ring-ring`; High
contrast adds a 3 px outline). Closing the lists' sheet returns focus to the
scope pill that opened it. The sidebar's fold button keeps focus when it
folds or unfolds the sidebar, and a sidebar link keeps it when it opens a
page. Search opens with Ctrl/Cmd K. Dialog close controls are reachable and,
on touch screens, 40 px. Escape in the composer closes an open recipient list before it closes the
dialog.

Evidence: `src/components/layout/PageShell.tsx` (`restoreFocus`), `AppSidebar.tsx`,
`src/test/page-shell.test.tsx`, `src/index.css` (`html[data-theme="contrast"] :focus-visible`),
`src/components/GlobalCommandPalette.tsx`, `src/components/ui/sheet.tsx`,
`src/components/ui/dialog.tsx`, `src/components/mail/MailCompose.tsx`
(`keepDialogOpenWhileSuggesting`).

#### P-13 States, contrast and motion

Accepted, in source. Pinned 2026-10-16.

Every list has useful loading, empty and error states built from the shared
components; an empty state says what to do next. Text and icons on the accent
meet WCAG AA in both modes and all looks (tested). Motion only answers an action
and respects `prefers-reduced-motion` (`motion-reduce:` on transitions);
decorative animation is not added. Phone layouts clear the bottom bar and the
safe areas.

Evidence: `src/components/ui/page-states.tsx`, `src/test/appearance-settings.test.tsx`,
`src/components/mail/MailSyncControl.tsx` and `MailPendingChanges.tsx`
(`motion-reduce:transition-none`), `src/index.css` (`.pb-mobile-nav`),
`src/components/layout/AppLayout.tsx` (safe-area top padding).

#### P-14 Email is untrusted content

Accepted, in source. Pinned 2026-10-16.

HTML mail renders only through `SafeEmailContent` with its privacy controls. In
the dark theme a message opens in the dark reading view with "Original email
appearance" one click away; remote-image consent and the appearance choice are
scoped to one message and reset on leaving it. Sender HTML is never rendered as
application UI. A reply or forward quotes it through the same cleaning and
without any remote image, whatever the reader's setting: the composer would
load it straight from the sender's server.

Evidence: `src/components/mail/SafeEmailContent.tsx`, `src/test/dark-email-content.test.tsx`,
`src/test/safe-email-content.test.tsx`, [Visual style](visual-style.md)
and the [review rules](review.md).

### Mail, tasks and attachments

#### P-15 Editing context is never lost

Accepted, in source. Pinned 2026-10-16 (requested for 0.20.0).

A person writing mail can make a task from the draft (the draft is saved first
so the task leads back to it), open an attachment in the viewer (images, PDF
with selectable text, text, HTML, audio, video) and read or reply to a linked
email in the peek without leaving what they were doing. The peek is a column on
wide windows and a bottom sheet on phones; "Set aside" shrinks it to a bar and
brings it back with a reply still in progress. Closing a dirty composer asks to
save, discard or keep editing; a dirty inline reply is guarded the same way.
Existing draft attachments are kept when a draft is saved again unless the
person removed them.

Evidence: `src/pages/MailPage.tsx` (`addTaskFromDraft`), `src/components/mail/MailCompose.tsx`
(`AddTaskFromDraft`, save/discard prompt), `src/hooks/use-mail-compose.ts`
(`existingDraftAttachments`, `attachmentsDirty`), `src/components/mail/MailPeek.tsx`
(header comment), `src/components/mail/AttachmentViewer.tsx`,
`src/test/mail-page-ui.test.tsx`, `src/test/attachment-viewer.test.tsx`,
`src/test/email-task.test.tsx`, CHANGELOG 0.20.0 (items 1 to 4).

#### P-16 Recipients keep their display names

Accepted, in source. Pinned 2026-10-16 (decided for 0.21.2).

A recipient entered as `Jane Doe <jane@example.com>` arrives with "Jane Doe" in
the To or Cc header, and drafts and the Sent copy show the name. Names with
commas or quotes are quoted correctly; non-ASCII names are encoded by the
mailer. Bcc is kept only in the sender's own copy and omitted from outbound
SMTP headers. This pinned requirement covers outgoing messages, drafts and
Sent copies. Imported messages retain their raw source, but the current parsed
To/Cc fields store bare addresses; preserving imported display names separately
is an implementation limitation, not an already verified feature.

Evidence: `api/src/services/mail-recipients.ts` (`formatRecipient` and the
parser comment), `api/src/services/mail-send.ts`, CHANGELOG 0.21.2 and 0.21.1.

#### P-17 Which account a message comes from, and how recipients are picked

Accepted, in source. Pinned 2026-10-16 (requested for 0.20.0 and 0.21.1).

A new message starts from the account in view; in All accounts it starts from
the default send-from account chosen in Settings, else the first connected
account. A reply or forward always comes from the account that received the
message. Choosing another account in the composer never changes what the Mail
page shows. Picking a contact from the suggestion list inserts it and closes the
list until more is typed, so one recipient needs no extra dismissal. In a wide
window Cc and Bcc sit behind small buttons at the right end of To; on phones
(from 0.25.0) they fold with From into one line, "Cc/Bcc, From: <account>"
(see P-26). A message needs at least one recipient in any of the three.

Evidence: `src/hooks/use-mail-compose.ts` (`fromAccountId`,
`replaceActiveRecipient`), `src/components/mail/MailCompose.tsx`,
`src/test/mail-compose-from.test.tsx`, CHANGELOG 0.20.0 (item 8), CHANGELOG
0.21.1 "Added".

#### P-18 Contacts are selectable on the desktop

Accepted, in source. Pinned 2026-10-16 (requested for 0.21.1).

Ctrl/Cmd+click adds a contact to the selection, Shift+click adds a range, Escape
clears, Delete asks to delete the selection, and "Set company…" writes a company
or job title to all selected contacts at once. Deleting is always confirmed.
Phones are not the target for bulk contact management, but nothing may break
there.

Evidence: `src/pages/Contacts.tsx`, `src/test/contacts-page.test.tsx`, CHANGELOG
0.21.1 "Added".

#### P-25 Quick search finds words in message bodies

Accepted, in source. Pinned 2026-10-19.

The quick search (command palette and the Mail search field) matches mail
bodies as well as subjects and addresses. The maintainer declined the audit
proposal (2026-10-17, B17) to drop bodies for speed; a faster index may replace
the scan, but not the reach.

Evidence: `api/src/routes/search.ts`, `api/src/routes/mail-messages.ts`
(`body_text` in the search conditions).

#### P-26 Compose stays uncluttered: optional features are switched on first

Accepted, in source since 0.24.0 (`MailCompose.tsx`: `SendButton`,
`FEATURES_IN_TOOLBAR`; `src/test/compose-essentials.test.tsx`). Decided
2026-10-20 (for 0.24.0 and the 0.25.0 phone composer); layout chosen 2026-10-23;
phone composer made full screen and compact 2026-10-24 (0.24.1); its
attachments moved into the toolbar row 2026-10-24 (0.24.2); recipient chips
and the folded Cc/Bcc, From line in 0.25.0 (D29, under P-29).

Optional compose features (templates, scheduled send, the compose format
switch and later ones) are off until the person switches them on in Settings;
only then does the composer show their button. One to three such buttons share
an existing line; more get a line of their own. Phones come first: the message
body keeps most of the screen while typing, and the header may scroll away.
Desktop may show more at once. Before a new compose layout is built, the
maintainer is offered two or three options to choose from; for 0.25.0 to
0.30.0, P-29 replaces that step.

Source: maintainer's direction while deciding the 0.24.0 scope (Road to 1.0
D21), prompted by the Android composer leaving almost no room for the body.

Layout chosen 2026-10-23 from three options (A toolbar, B a More menu, C the
title bar): **A**. Templates and the format switch end the formatting
toolbar row, where they act on the message; Send later turns Send into a split
button whose arrow half is at least 44 px wide on touch, with no gap between
the halves. Up to three features take no extra line; plain text keeps a
one-row strip for them; four or more get a line of their own above the
message. Switching a formatted body to plain text asks first. In the same
choice the phone composer's footer became one row: Cancel (the same as the
close control) is dropped on phones and Add task is an icon there. The phone peek's
reply footer follows the same one-row rule.

Phone composer, decided 2026-10-24 by the maintainer after 0.24.0 left one
line of message above the Android keyboard ("The entire UI needs to be pushed
to the very top of the screen and compressed a bit… `To: *to field*`"): on
phones the composer fills the screen from the very top, its header is compact,
and From, To, Cc, Bcc and Subject each take one row with the label beside the
field (folded further in 0.25.0, below). Typing in the message scrolls the
field rows away so the message keeps the space above the keyboard. The wide
dialog and the desktop inline reply are unchanged.

Phone attachments, decided 2026-10-24 by the maintainer after 0.24.1 left the
Attachments section below the screen: on phones (the composer and the peek's
reply) the attach button follows Image URL in the message's toolbar, and each
file is a small square in that row showing its type (".pdf", ".jpg") and a
mark for whether the draft holds it (saving, saved, failed). There is no
attachments section below the message on phones; wide windows keep theirs.

Phone composer modelled on Apple Mail, 0.25.0 (decision D29, designed under
P-29): To holds the recipients as chips (a typed address becomes a chip on a
comma, on Enter or when the field is left; a tap shows the full address and
removes it; Backspace in the empty field edits the last one). Cc, Bcc and
From fold into one line, "Cc/Bcc, From: <account>", that opens into three
rows on tap, and is open from the start when a draft or reply already has a
Cc or Bcc. Subject is one row. The formatting toolbar is one row that scrolls
sideways, pinned above the action buttons so it sits above the keyboard. The
chips are a view of the one comma-separated recipient string that drafts and
sending use. Wide windows keep the previous composer. Evidence:
`src/components/mail/MailCompose.tsx`, `src/lib/recipient-chips.ts`,
pinned pictures `composer-phone-dark` and `composer-phone-light`.

### Product reliability

#### P-19 Product reliability

Accepted, not yet runtime-tested. Pinned 2026-10-16.

A release promises that existing data survives, supported clients keep working,
approved workflows remain usable, and a failed update has a recoverable path.
Beta may have explicitly unfinished features; it may not make basic reliability
depend on which agent worked last. "No P1 or P2 in review" is one input, never
the acceptance rule. Acceptance means observable evidence for each promise, with
source review, local tests, CI, built-container checks, browser or device
checks and live validation kept distinct and a missing check never reported as
passing.

Evidence: [Working and verification](verification.md) and [Code review](review.md);
`.github/workflows/docker-image.yml` and `scripts/container-smoke.sh` for the
checks that exist today; [docs/UI_ACCEPTANCE.md](../UI_ACCEPTANCE.md) for the
interface part.

#### P-20 Every release restores an instance backup into a fresh installation

Accepted. Pinned 2026-10-16; reworded 2026-12-20 (maintainer, for 0.42.0)
after personal backups were removed ([P-86](#p-86-one-backup-the-instance-backup)).

Before a release is published, CI restores an instance backup at the default
scope, taken from one installation with data in every section, into an
empty, independent installation (separate database, storage and keys) built
from the candidate image, and the restored data must be usable after a
restart. In the same image, a person's Export my data must open outside
UniHub and hold their data. The exact procedure, evidence and failure rules
are in [the release contract](../RELEASE_CONTRACT.md). Existing recovery
tests and the container smoke test remain required alongside it.

Evidence: `docs/DATA_RECOVERY.md`, `docs/DATA_EXPORT.md`,
`scripts/instance-backup-drill.mts`, `scripts/export-check.mts`,
`scripts/container-smoke.sh`.

#### P-21 Android shell and server stay compatible across a few releases

Accepted, not yet runtime-tested. Pinned 2026-10-16.

The Android app is a thin shell; the server advertises protocol, minimum app
version and features. The current shell must work against the current server and
at least the previous few published server releases, and the current server must
keep serving at least the previous few shell builds. Unsupported combinations
fail with a clear message and an upgrade path, never a crash. The exact window,
manifest and tests are in [the release contract](../RELEASE_CONTRACT.md) and
[Android compatibility](../ANDROID_COMPATIBILITY.md). The initial window is
the current release plus the three previous published releases. Known-broken
historical APKs are explicit exceptions with upgrade instructions, never
reported as working. Launch checks alone do not prove the server/app matrix;
missing real-server pairings remain verification gaps.

Evidence: `docs/ANDROID.md`, `api/src/services/app-version.ts`,
`src/lib/platform.ts`, CHANGELOG 0.21.4.

#### P-22 The Android app keeps UniHub contacts in the phone's contacts, both ways

Accepted, in source; emulator-tested against a stub server (Android 16) and
in Google Contacts on the emulator, not yet on a real phone with a real
server. Pinned 2026-10-16 (requested for 0.22.0); changed to both ways
2026-10-17 (requested for 0.22.3), replacing the one-way copy (see
[Superseded decisions](#superseded-decisions)).

The Android app makes the signed-in user's UniHub contacts known to the
phone, so the Phone app, WhatsApp and other apps show their names. It is done
natively in the app; the server and web pages stay unchanged, so a release of
it changes only the Android app in the image.

Changes on the phone reach UniHub as well: contacts added, edited or deleted
in the phone's UniHub account, including device contacts Android moves into
it, are added, changed or deleted in UniHub. The maintainer expects local
changes made in the app to reach the server in general; contacts are the
only data the app keeps outside its pages, which write to the server directly.

How it is built (agent's choices within that request, open to maintainer
change): opt-in once per server; a "UniHub" Android account editable in
contacts apps; names/numbers/emails/company/job title shared, never notes
(UniHub's notes stay off the phone, the phone's notes stay off UniHub); a
field changed on both sides takes UniHub's value, numbers and addresses merge
one by one; a phone contact with the same address or number as a UniHub
contact is joined to it, not duplicated; ten or more deletions at once wait
for the person's answer in Android's "Too many deletions" notification;
UniHub's contacts leave the phone on sign-out, session end or a disabled
Contacts module, while contacts not yet sent or holding phone-only data stay
for the same user and are never sent to another; contacts saved on the phone
belong to the user who last used the app; the account and its contacts are
deleted on a server change or account removal.

Evidence: `android/app/src/main/java/io/github/mrksrus/unihub/ContactsSync.kt`,
`ContactCard.kt` (merge rules, `ContactMergeTest`), `ContactsServices.kt`,
`res/xml/contacts.xml`, `android/scripts/contacts-test.sh`, `docs/ANDROID.md`
(Contacts on the phone), CHANGELOG 0.22.0 and 0.22.3.

#### P-23 Notifications reach phones without a third-party push service

Accepted, in source for Android; emulator-tested against a stub server, not
yet on a real phone with a real server. iOS not started. Pinned 2026-10-16
(requested for 0.22.1).

UniHub is meant to be fully self-hosted company communication, later with
messaging and calls, so notification content must not depend on trusting
Google's or Apple's push services, and people must not have to install and set
up a separate push app (such as ntfy) to get them.

- **Android: UniHub is the app's own push server.** The app keeps its own
  connection to the user's server; no push service, no extra app, no setup
  beyond turning notifications on.
- **One message format: Web Push encryption (RFC 8291).** Every notification
  is encrypted for the device's keys, as for a browser, so other routes can
  carry the same message later. A UnifiedPush distributor (ntfy and others)
  is planned as an optional route for people who already run one, never as a
  requirement; it is not in 0.22.1 because it cannot be tested without a
  distributor app yet.
- **iOS, later: APNs through Apple's approved distribution** (App Store,
  TestFlight or Business Manager, not the EU alternative-marketplace route).
  iOS cannot keep a connection of its own, so Apple's push service carries
  only encrypted or content-free pushes; the phone decrypts or fetches from
  UniHub. Local Push Connectivity on company Wi-Fi is a possible addition.

How it is built on Android (agent's choices within that request, open to
maintainer change): asked once per server after sign-in and switchable in
Settings → Notifications; a foreground service with a silent ongoing
notification that has a Turn off action; notifications are marked private,
so a phone set to hide sensitive content on the lock screen shows only "New
notification"; while notifications are on, the connection keeps the app's
session in use; delivery is acknowledged by the phone and sent again until it
is.

Evidence: `api/src/services/android-push.ts`, `notification-transports.ts`,
`android/app/src/main/java/io/github/mrksrus/unihub/AppNotifications.kt`,
`NotificationService.kt`, `PushCrypto.kt`, `android/scripts/notifications-test.sh`,
`api/tests/android-notifications-mysql-integration.test.cts`,
`docs/ANDROID.md` (Notifications), CHANGELOG 0.22.1.

#### P-24 A release publishes the image its pull request tested

Accepted, in source; first exercised by the release after 0.22.3. Pinned
2026-10-17 (maintainer's direction, for every project of theirs: tests belong
to the coding and review loop, not to publication).

The full checks run on the release's pull request, which carries the version,
changelog and support window, so the tested content is the released content.
Merging and tagging publish that tested image under `latest`, the version and
the commit without building or testing again. Only when the released content
differs from what was tested does the release run build and test it itself.
The broken Android 17 emulator step stays off until a working image ships.

Evidence: `.github/workflows/docker-image.yml` (`promote` job; `publish`
job, "Keep the tested image for its release"), `docs/RELEASE_CONTRACT.md`.

#### P-27 A new pinned picture needs approval only for a change of design

Accepted, 2026-10-24 (maintainer's direction while reviewing the 0.24.0
pictures). Refines the approval policy in docs/UI_ACCEPTANCE.md.

A changed reference picture that only adds content within the accepted design
(a new folder, setting, menu entry or button in the existing style) or carries
out a design the maintainer already chose (for example P-26's layout A) is
updated by the version's integrator: recorded in the CHANGELOG and shown old
beside new in the pull request, without asking first. A change of design
itself (layout, hierarchy, alignment, look, a control's style) and every
defect still waits for the maintainer, and a defect is fixed, not pinned.
Regenerating pictures just to make the check pass stays forbidden.

#### P-28 Agents build and test the roadmap; the maintainer checks what they cannot reach

Accepted, 2026-10-27 (maintainer's direction after the first agent e2e run:
"start a goal or thread where the full roadmap gets just implemented and
tested without me having to cover everything myself … I'm comfortable with
switching the approach now"). Supersedes the habit of the maintainer testing
every tracker row by hand; the [version flow](version-flow.md) stays.

Agents implement each version and prove it end to end themselves: the web e2e
harness (`tools/e2e`: the image's nginx, API, MariaDB, synthetic mail
provider) on desktop, phone and app-mode targets, the Android emulator with
the real shell where the device boundary matters, and several synthetic users
for sharing. A check an agent can run counts only from its own run, recorded
in the tracker with its evidence. The maintainer receives a short list per
version of what no agent can reach (their real phone, the live server, real
providers and people), not every row. Those rows do not hold back a release:
a version is released when independent review, the release contract, lint,
the agent e2e suite and CI pass on its candidate, and only an open product
decision waits for the maintainer; a failure the maintainer finds later
becomes a patch (decided 2026-10-28). The maintainer pauses after 0.30.0 to
test everything and review this way of working.

Evidence: `tools/e2e/README.md` (branch `test/e2e-harness`), tracker session
log 2026-10-26.

#### P-29 Agents design the new screens of 0.25.0 to 0.30.0

Accepted, 2026-10-28 (maintainer, at the start of 0.25.0). Refines P-26's
options step and P-27 for these versions.

New screens and dialogs in 0.25.0 to 0.30.0 (the removal of a mail account
with its mail, contact merge review, drag handles, the bin, policies, app
lock, people and groups) are designed by the frontend agent within
docs/UI_ACCEPTANCE.md and the accepted tokens and components, and released
when the gates pass, without waiting for the maintainer to choose between
options. The maintainer reviews the look after 0.30.0; whatever they dislike
becomes a patch. Accepted decisions above still bind these designs.

#### P-30 Contacts follow the vCard standard, with nothing UniHub-specific

Accepted, 2026-10-28 (maintainer: "Use the newest vcard standard. I dont want
custom stuff just for this app, just support of all the vCard stuff and other
Contact formats."). Built in 0.26.0.

A contact holds the vCard 4.0 (RFC 6350) model: any number of labelled
emails, phone numbers and addresses, birthday and anniversary, nickname,
organisation and title, web addresses, messaging handles, notes, categories,
related people and a photo. Properties UniHub does not show are kept and
written back, so an import followed by an export loses nothing. Import reads
vCard 4.0, 3.0 and 2.1 and the Google and Outlook CSV layouts; export writes
vCard 4.0 (3.0 where a target needs it) and both CSV layouts. Photos are
resized and converted by the server; a person never has to crop or shrink a
picture before it is accepted.

#### P-31 A bin for everything without a provider trash

Accepted, 2026-10-28 (maintainer). Built in 0.28.0.

Deleted contacts, calendar events and tasks (also those synced from a CalDAV
account), recordings and similar items go into a bin; mail keeps its Trash
folders. The bin keeps items 30 days by default; each person can choose 7,
30 or 90 days or for good in Settings, never less than an administrator's
minimum (2026-11-07). An administrator policy decides whether people may empty
the bin or delete from it for good, for retention and proof against deletion;
forbidding it also stops the automatic purge, with the administrator choosing
the minimum retention.
People are told about that policy plainly when they sign up and whenever an
administrator changes it, so a rule never surprises them later.

#### P-32 Removing a mail account never deletes mail at the provider

Accepted, 2026-10-28 (maintainer, for 0.25.0). Removing a mail account
together with its mail is a first-class choice when disconnecting it, and it
removes only UniHub's copy; the provider keeps its mail. The dialog says so
plainly and asks for the typed address.

#### P-33 Tasks keep their date sections; the order inside a section is the user's

Accepted, 2026-10-30 (maintainer, for 0.27.0); changed 2026-12-05 (maintainer,
for 0.40.3). Built in 0.27.0 and 0.40.3.

A task list keeps its date sections (Overdue, Today, Later, No date). Inside
a section the order is the person's own: a task they never moved stays at its
date's place, and a task they dragged keeps its place. A task dragged to
another section gets that section's date: Today makes it due today (its time
of day kept while still ahead, otherwise all day), Later opens "Move to
another time", No date takes the date away; Overdue and Done take no task.
Only a section that can take the task lights up, and only where the person
edits it. Any change of date, by a drop or otherwise, returns the task to its
date's place in the new section ([Calendar](../CALENDAR.md#moving-a-task-to-another-date-section)).
Done stays in completion order. The order lives in UniHub
only and is not written to CalDAV (X-APPLE-SORT-ORDER is a parking-lot item).

#### P-73 Undo after a move or delete; swipe on a phone's mail row

Accepted 2026-12-05 and 2026-12-06 (maintainer, for 0.40.3). Built in 0.40.3.

- **Undo.** The notice that confirms a move or a delete carries Undo for 8
  seconds. Undo sends the request a person could make by hand to put the item
  back (the earlier date, list or state, the folder a message came from); the
  browser keeps no copy of the data. Mail on Sync accounts gets it too: the
  Undo is a second move, which the server orders after the first and never
  sends on a guess, and the notice never says the provider did it before it
  did. One notice at a time; only the notice of a message waiting for its send
  delay stays above a newer one, so its Undo is there until its time.
  Ctrl+Z never presses that one. Ctrl+Z (Cmd+Z on a Mac) presses the Undo of the
  notice on screen and nothing else; while a text field has the keyboard it
  stays the field's own (maintainer, 2026-12-11, for 0.40.16). Notices go with a sign-out, a change of account
  and the app lock, so an Undo never runs for another account. No Undo for
  what is gone (Delete for good, a draft, an emptied bin), for giving a task
  to someone or for a deleted subtask. A mail folder's move and rename have
  it too (0.40.23): the same request with the earlier place or name, and none
  while the mail server has not answered yet.
- **Swipe.** On a phone (below 768 px, touch only) a mail row follows the
  finger; a third of its width away it counts, by distance alone, and
  letting go acts at once. Short of that, slid back or taken over by
  scrolling, nothing happens. By default left marks read or unread and right
  moves to Trash with Undo. A setting per direction chooses among Read or
  unread, Delete and Add task (the email's task form); it is saved with the
  account ([P-10](#p-10-what-is-remembered-on-the-device-and-what-travels-with-the-account)).
  No swipe while rows are ticked or offline, no delete in Trash, a draft
  keeps its question, and task rows have none. The Android app ticks once
  when a row starts to count.
- **Swipe colours and a task for someone else** (accepted 2026-12-07, maintainer). The band
  behind a swiped row is grey until it counts, then the accent for read,
  red for delete and the page's foreground colour for Add task. A task from
  an email goes to one of the person's own lists and may be given to someone
  there ("Assigned to", sharing the list first where the picker offers it);
  that person sees the task, never the email. A task from an email straight
  into a group's list stays refused.

The checks are in [UI acceptance](../UI_ACCEPTANCE.md) (D-03, M-24, M-25)
and the mail side in [Download and Sync](../MAIL_MODES.md#durable-provider-changes).

Evidence: `src/components/ui/undo-notice.tsx`, `src/hooks/use-task-actions.ts`,
`src/hooks/use-mail-bulk-actions.tsx`, `src/components/ui/swipe-row.tsx`,
`src/components/mail/EmailTaskDialog.tsx`; tests `src/test/swipe-row.test.tsx`,
`tools/e2e/tests/mail/moving.e2e.ts`, `tools/e2e/android/mail-swipe.test.mjs`.

#### P-34 The full database and web e2e suites run in CI, not on this hardware

Accepted, 2026-10-30 (maintainer, approved, with the parallel CI jobs).
Refines P-28's local proof for this project's hardware.

On this project's hardware, the full database suite and the full web e2e
suite run in CI on the candidate's draft pull request; locally, agents run
focused database tests, the Android emulator and real-provider tests. The
release contract's database promise is the CI step `test:ci`.

Evidence: `.github/workflows/docker-image.yml` (`api-tests` and `e2e` jobs),
`docs/RELEASE_CONTRACT.md`, `.agents/skills/unihub-verify/SKILL.md`.

#### P-35 Backups are always encrypted; a person's data stays readable outside UniHub

Accepted, 2026-11-07 (maintainer). Built in 0.28.0. Changed 2026-12-20 by
[P-86](#p-86-one-backup-the-instance-backup) and
[P-87](#p-87-export-my-data-is-one-way) (maintainer, for 0.42.0).

Nobody, administrators included, downloads an unencrypted backup or export.
A person's data must still belong to them outside UniHub: Export my data
opens with standard tools (7-Zip and the like) and its password, and holds
its contents in formats other apps read, so mail can go into Thunderbird,
contacts and calendars into any app that reads vCard and iCalendar,
recordings as their audio files. Old personal backup archives are no longer
imported.

#### P-36 Group rules only make things stricter

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

Everyone is the installation: its rules are the most anyone gets. A group can
only make a rule stricter, and for a person in several groups the strictest
applies. Where a rule has no order (the mode of new mail accounts, deleting at
the provider), a group's value holds only when the person's groups agree;
otherwise Everyone's value holds and the Policies page flags the disagreement.
The changed-rules notice reaches only the people whose own rules changed.
Deleting for good from the bin of another person's calendar needs the owner's
rule as well as the acting person's (2026-12-27, for 0.49.0). Relaxing a rule for one group stays a parking-lot idea.

#### P-37 One owner, who alone manages the administrators

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

Every installation has exactly one owner. Only the owner makes or removes
administrators and hands ownership to another active administrator, with
their password. Removing includes deactivating, activating or deleting
another administrator, and changing their password, two-factor
authentication or setup link is the owner's too (review of 0.30.0,
2026-11-15), so one administrator can neither remove another nor sign in as
them; any administrator may still sign another's devices out. On the
administrator's path for a person, only the owner changes the owner's or
another administrator's data (deleting data, the bin, backups, mail and
calendar accounts) and revokes another administrator's setup link;
administrators keep these actions for members (decided by the maintainer on
2026-11-15 on the reviewing agent's recommendation, 0.30.1). Nobody can demote, deactivate or delete the owner, and only
the owner changes the owner's own password, two-factor authentication or
setup link; an administrator may still sign the owner's devices out, which
changes nothing else. After an upgrade the earliest-created active
administrator is the owner; on a new installation the first administrator.
The role stored as "user" is shown as Member. Rights follow permissions, not
role names.

#### P-38 What a group manager may do

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

A manager is a member with a manager's mark in one group, not a role. They
rename their group, add and remove its members and read its members and rules;
to add people they see only the names and emails of active people. They do not
create or delete groups, name or remove managers, change rules or open the
Server pages. Only administrators name managers. For calendars (2026-11-16) a
manager also creates and manages their group's calendars and hands over a
calendar shared with their group to one of its members, if needed at once;
see P-45.

#### P-39 Required two-factor authentication gives each person 7 days

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

When an administrator requires two-factor authentication, each person it
reaches without it gets 7 days from when the rule first applies to them, with
a reminder at every start. After that they are guided to set it up and can use
nothing else, apart from signing out and the phone's background work, until
they do; their notifications carry no content until then. The grace runs
once: it counts from the first time any rule applied to them, and leaving
and rejoining a group, or a rule removed and set again, resumes it rather
than starting a new one (both decided by the maintainer on 2026-11-15 on the
reviewing agent's recommendation, 0.30.1). Administrators are included. Turning it off is refused while it is
required. Before saving, the Policies page says how many people lack it and
who is already counting down.

#### P-40 The longest time signed in counts from the sign-in

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

A session lifetime (none, 30, 14, 7 or 1 day) is absolute from the sign-in,
on top of the 21-day idle rule. It applies at once to existing sessions,
which end at their next request. Ending a session deletes no data.

#### P-41 Phone contacts leave the phone when the rule forbids them

Accepted, 2026-11-14 (maintainer, for 0.30.0). Built in 0.30.0.

When an administrator forbids contacts on the phone, the Android app removes
UniHub's contacts from the phone at its next sync; they stay in UniHub and
come back when allowed again. Edits made on the phone and not yet synced are
lost, and the Policies page says so. It works through the answer every
supported app already understands, so no app update is needed.

#### P-75 The company directory can show only one's own groups

Accepted, 2026-12-11 (maintainer, for 0.40.18). Built in 0.40.18
([Contacts](../CONTACTS.md#the-company-directory)).

The policy `contacts.directory`, "Company directory shows": Whole
organisation by default, or Own groups. Under Own groups a person sees in the
company directory only the people they share a group with, and themselves:
under Contacts, Company (the book then says "The people of your groups, as
your administrator set."), in the search, as a suggested recipient, in "also
in Company", in the offline copy and in the phone's contacts. The server
filters in the one directory function every one of these reads, so the pages
and the Android app have no rule of their own. A group can only make it
stricter ([P-36](#p-36-group-rules-only-make-things-stricter)). Administrators
(who may see the people of the server) always see everyone; a group's
manager sees their groups like any member; a person in no group sees only
themselves. The last three follow the version owner's recommendation and
await the maintainer's answer. It does not touch whom one may add to a chat
or share with (`chat.reach`, `calendar.reach`), the people named in a list,
calendar, book or chat shared with you, tasks, or one's own contacts. People
who leave the visible set leave the phone's contacts at its next sync, as in
[P-41](#p-41-phone-contacts-leave-the-phone-when-the-rule-forbids-them); no
app update.

#### P-42 Small parts, a blocking bar for reviews, one test layer per behaviour

Accepted, 2026-11-15 (maintainer, after the review of how 0.23.0 to 0.30.0
were built: "implement the changes you suggested"). Refines P-28's
"independent review"; P-19 stays: review is one input, evidence decides.

What the review found: rounds after the second brought no new major defect,
about half of their findings were defects made by the previous fix (0.28.0:
47%), the defects that shipped were caught by executed tests, and about 38%
of 0.28.0's production code existed only because of review rounds.

- A version is built as parts of at most about 3,000 production lines, each
  reviewed on its own before it joins the version branch; the release pull
  request gets the review of the whole flows. Product decisions are answered
  before the build starts.
- As few parts as the version needs (maintainer, 2026-11-27: "dont just
  split work into parts because you can"). Every part pays for its own
  start, review and CI run. The 3,000 lines are a ceiling, not a size to aim
  for. The planner and the owner decide the cut; no minimum size is set.
- A patch release is one branch with one commit per fix, one review and one
  CI run.
- A review finding blocks only with a shown, reachable trigger in the
  changed code that loses or exposes data, opens a security hole, breaks a
  user flow or fails a required check. Older defects never block; they go to
  the maintainer as a list. A pull request or part gets two review rounds
  (round one deep, round two the fix only). If the second is not ready, a
  Fable judge decides: done, one more narrow round followed by another
  judge, or a rework from scratch (maintainer, 2027-01-01; it replaced the
  finisher that finished the pull request itself).
- Every blocker in a review carries a short fix suggestion. The worker still
  finds the smallest change that removes the finding and works well, which
  may differ from the suggestion (maintainer, 2027-01-01).
- A review fix adds no table, migration, queue, lock layer, route, state or
  option.
- Each behaviour is proven at one test layer: server rules by a
  real-database test, user flows by e2e, client-only state by a component
  test. Tests and documents scale with the change, and a behaviour is
  described once.
- Test tooling, CI changes and documentation ship in a pull request of their
  own, with one review round.
- The declarations and tests that [Building toward 1.0](building-toward-1.0.md)
  requires of new work (a table's declarations, a destructive route's policy
  key, the access service, the three-person test) and the version's scope
  stay required checks: missing, they block.

Evidence: [AGENTS.md "Change size"](../../AGENTS.md#change-size),
[Code review](review.md).

Toolchain (0.36.0): `tsc` is TypeScript 7; ESLint uses the TypeScript 6.0
API package by npm alias ([Development](../DEVELOPMENT.md)).

#### P-43 Shared address books work like groups

Accepted, 2026-11-15 (maintainer, for 0.31.0 and 0.32.0). Built in 0.31.0
for address books and in 0.32.0 for calendars and their bins.

The company directory is the built-in read-only address book "Company":
every active person, with the account's name and email and the phone, job
title and department they fill in (administrators correct them). Any person
can create a shared address book and manages it; an administrator shares a
book with any people or groups, a member only with the groups they belong to
and the people in them, each share read or edit. Books belong to the
organisation and stay when their creator leaves. Each person chooses per
book, the directory included, whether it goes to their phone (default on,
read-only), unless the phone-contacts rule forbids it. Contacts reach a
book one at a time, or many at once by copying selected personal contacts (a
new copy, not linked) or by importing a vCard or CSV file (2026-11-16). Something deleted
from a shared book or calendar goes to that book's or calendar's own bin,
which everyone who may edit it sees. More administrator rules on who may
create or share wait until the maintainer has seen the whole interface.

#### P-44 Chat is always end-to-end encrypted

Accepted, 2026-11-15 (maintainer, for 0.33.0); changed 2026-11-18 and
2026-11-21. Built in
0.33.0 for chats between two people and in 0.34.0 for group chats
([Chat](../CHAT.md), [P-46](#p-46-group-chats-chat-files-chat-retention-and-people-who-leave)).

There is no server-readable mode. The encryption is MLS through OpenMLS, in
a small wrapper of UniHub's own built to WebAssembly and run in the page, in
the Android app too; UniHub writes no cryptographic primitive itself
(2026-11-18: an audited library, not one without an audit and not one written
here). A new device joins Chat by the passphrase or an approval
([P-47](#p-47-a-new-device-joins-chat-only-by-the-passphrase-or-an-approval)),
then reads new messages at once and gets the history through a
passphrase-protected key backup or the approval (2026-11-21). **Nobody else can read or restore a chat:
there is no organisation recovery key and no administrator path to decrypt**
(2026-11-18; this reverses the optional recovery key accepted on 2026-11-15,
which is parked as an idea for later). Chat uses ordinary requests, the
existing live stream and the Android app's notification connection: no
WebSocket and no typing indicator (2026-11-18). While deleting for good is
forbidden, chat messages cannot be deleted; otherwise a deletion is final and
leaves "message deleted". Presence ("has UniHub open") and read receipts are
on by default, each person can switch them off, and an administrator can lock
them. The Android app refuses screenshots while Chat is open (2026-11-18).
Chat is on after the upgrade like the other modules.

Since 0.37.0 Chat's MLS module and the device's state run in a module worker
instead of the page (accepted 2026-11-30, the maintainer's choice), so Chat
needs Firefox 114 or later.

#### P-45 Shared, group and organisation calendars; owners change; local events repeat

Accepted, 2026-11-16 (maintainer, for 0.32.0). Built in 0.32.0.

A person shares their own UniHub calendars and task lists with people or
groups at five levels: free/busy (times only, as "Busy"), read, contribute
(add subtasks to an event or task and change only their own), edit and
manage. Calendars synced from a provider are shared at the provider, never
through UniHub. Members share with their own groups and the people in them,
administrators with anyone. Each person turns a calendar they reach on or
off, picks its colour and sets their own reminders; notifications for other
people's changes are off until they switch them on; the task order is each
person's.

Administrators create organisation calendars. An administrator or a group's
manager creates a group calendar on request: every member sees it and
contributes by default (a group ToDo list: every member edits it, and
existing ones where the group had contribute were raised to edit once on
upgrade; maintainer, 2026-12-22, for 0.42.1), the group's managers manage
it; there is no approval queue. Something deleted from a shared, group or organisation calendar goes
to that calendar's own bin.

A calendar's owner can change at any time: the owner offers it to another
person, who accepts or declines; a group manager hands over a calendar shared
with their group to one of its members, if needed at once; an administrator
hands over a shared calendar at once or archives it, after which nobody
changes it except its owner's name and colour (2026-11-17). Nobody takes a
calendar that is not shared with them or their group, and only the
installation owner acts on administrators' calendars. Before a person is
deactivated or deleted, an administrator decides for each of their shared
calendars: leave it (only when deactivating, the default), hand it to a
colleague, make it an organisation calendar (the default when deleting) or
delete it to the bin. When people delete their own account, their shared
UniHub calendars and task lists become organisation calendars too, and the
dialog names them first; calendars from Google, Microsoft 365 or another
server are only removed from UniHub and stay at their provider as they are
(maintainer, 2026-12-27, for 0.49.3). Administrators see other people's
calendars only by name and counts.

Events in UniHub's own calendars can repeat (daily, weekly, monthly, yearly,
with an interval and an end), keep their own time zone, and are changed or
deleted for one date or all; each date keeps its own ToDo state, checklist
and reminders. An all-day event, repeating or not, has dates and is shown on
those dates to everyone, whatever their time zone. In ToDo's "Later" a repeating item shows once, at its next
date, for local and synced series alike. Personal backups keep the series.

#### P-46 Group chats, chat files, chat retention and people who leave

Accepted, 2026-11-18 (maintainer, for 0.34.0). Built in 0.34.0
([Chat](../CHAT.md)).

A member starts a group chat with the people in their own groups, or with
anyone when the administrator's rule allows it; an administrator with anyone.
A chat that follows an organisation group is made by one of that group's
managers or an administrator and changes with the group; only an
administrator makes one that follows everyone. A chat holds at most 100
people. Someone who joins reads from then on; someone removed reads nothing
new, and UniHub removes the chat from their devices at the next sync. Each
person chooses per chat what notifies them: everything, mentions, or nothing.

Files and voice messages (up to 10 minutes) are encrypted on the device; an
administrator sets the largest file (50 MB unless changed, never above
100 MB), and a file counts toward its sender's storage. Search looks only at
the device's own copies.

An administrator sets chat messages to be kept or deleted after 30, 90, 180
or 365 days, for everyone and per group; a chat follows the shortest time
among its people, and this deletes even while people may not delete for good.
**A rule that would delete existing messages starts 24 hours after it is set,
with warnings before and during; only the owner can skip the wait.** This is
the one rule whose purpose is to delete; changing any other rule still
deletes nothing.

A person who leaves keeps their name on their messages, marked as a former
colleague; a 1:1 chat with them becomes read-only; deleting a person removes
nothing from other people's chats. The server sees chat names, members,
times, file sizes and who was mentioned, never the content, and nobody
outside a chat can read it ([P-44](#p-44-chat-is-always-end-to-end-encrypted)).

#### P-47 A new device joins Chat only by the passphrase or an approval

Accepted, 2026-11-21 (maintainer, for 0.35.0); changed 2026-12-11. Built in
0.35.0 ([Chat](../CHAT.md#devices)).

A newly signed-in phone or browser joins no chat until its person enters the
chat passphrase on it or approves it on another of their devices that is in
Chat, after both show the same nine-digit code, in three groups of three
(2026-12-11, [P-74](#p-74-post-quantum-encryption-for-chat-and-calls); six
digits before); the approving device hands over the history key. The account password alone opens nothing of Chat.
Every newly enrolled device waits, also before its person has set Chat up,
so **a colleague must set Chat up before they can be written to or called**.
Devices that were in Chat before the rule stay in their chats. "Start a new
key" is refused while another device of the person is in Chat and signed in;
it asks for the account password only, never around two-factor sign-in (the
session needed it), and an administrator can sign a lost device out.

A new chat passphrase rated "Weak" is refused; one chosen earlier still opens
the chats (maintainer, 2026-12-27, for 0.49.0).

#### P-48 Calls are internal and can be answered while UniHub is locked

Accepted, 2026-11-21 (maintainer, for 0.35.0). Built in 0.35.0 for 1:1 voice
calls ([Chat](../CHAT.md#calls)).

Calls are between UniHub users only, encrypted between the devices; when
they cannot connect directly, the server passes on the encrypted sound
([P-52](#p-52-calls-between-networks-need-no-forwarded-port)). On Android they behave like
phone calls (ringing with the app closed and the phone locked, answered from
a headset); the app's own call screen is fine in place of the system's.
Calls to and from phone numbers stay out: a contact's phone number already
opens the phone's dialler. **A call can be answered while UniHub is locked,
showing only the call.** Group voice calls follow in 0.36.0; video and
screen sharing are not planned before 1.0 (P-52). Android Auto is wanted
later and waits in the parking lot.

#### P-49 Everything UniHub needs runs inside its own image

Accepted, 2026-11-21 (maintainer, for 0.35.0).

A service UniHub needs is built into UniHub's image and started by it when
configured, never run as a separate container: an installation is the app
container and its database. Every new port or variable also reaches Compose
and the TrueNAS catalogue app.

#### P-50 The Android app's call sound runs in its WebView

Accepted, 2026-11-21 (maintainer, for 0.35.0). Built in 0.35.0
([Android](../ANDROID.md#calls)).

The sound of a call in the Android app runs in the app's WebView with the
page's own WebRTC code, not in a native WebRTC library; ringing, the lock
screen, audio routes and keeping the call alive are native. Should a real
phone disprove it, the fallback is a native library. The four call
permissions are granted at install, without a prompt; the microphone is
asked before the first call. The call handling uses Google's Core-Telecom
library (chosen 2026-11-22 under the maintainer's rule to move to Google's
library where Android's plain interface falls short, for headset and car
answers; not yet confirmed by the maintainer).

#### P-51 The app-lock PIN stays per device

Accepted, 2026-11-21 (maintainer). Built since 0.29.0
([App lock](../APP_LOCK.md)).

The UniHub PIN of the app lock belongs to one browser profile or installed
web app, as before. There is no PIN for the whole account, because the
server would have to keep a check of a short PIN.

#### P-52 Calls between networks need no forwarded port

Accepted, 2026-11-22 (maintainer, for 0.35.1); changed 2026-12-11. Built in
0.35.1; tested in desktop browsers and on the Android emulator, not yet on a
real phone ([Chat](../CHAT.md#calls)).

A call between two devices on different networks must work without a port
forwarded to the server. When the devices cannot connect directly, the
call's sound goes through UniHub's own web connection, a WebSocket through
the reverse proxy the installation already has, encrypted on the two
devices with a key made for that call; the server only passes it on. Direct
connections still take over when their frames open on both ends (2026-12-11,
for 0.40.14, where UniHub encrypts the direct sound itself:
[P-74](#p-74-post-quantum-encryption-for-chat-and-calls); before, when they
connected).
Everything UniHub needs runs inside its image and through that reverse
proxy ([P-49](#p-49-everything-unihub-needs-runs-inside-its-own-image)); a
separate container for the sound was rejected, because it needs the same
ports. The relay built into the image in 0.35.0 was removed in 0.36.0
(maintainer, 2026-11-28). Browsers without WebCodecs audio call directly
only, and there is no second way through for a proxy that refuses
WebSockets. Video calls and screen sharing are not planned before 1.0
(parking lot); 0.36.0 brings group voice calls. This shipped in a patch
release at the maintainer's request.

Evidence: `api/src/services/call-media.ts`, `api/src/http/websocket.ts`,
`api/src/routes/chat-calls.ts`, `src/lib/chat/call.ts`,
`src/lib/chat/call-media.ts`, `src/lib/chat/call-media.worker.ts`,
`src/pages/AdminSettings.tsx`; tests
`api/tests/chat-call-media-mysql-integration.test.cts`,
`tools/e2e/tests/chat/chat-call-through-unihub.e2e.ts`,
`tools/e2e/android/calls.test.mjs`; CHANGELOG 0.35.1.

#### P-53 Group voice calls: at most 8 people, small chats ring

Accepted, 2026-11-28 (maintainer, for 0.36.0). Built in 0.36.0
([Chat](../CHAT.md#calls)).

A group call holds at most 8 people, and its sound goes through UniHub's
own web connection like a 1:1 call between networks
([P-52](#p-52-calls-between-networks-need-no-forwarded-port)): every device
sends one stream and the server passes it to the others. When someone
leaves or joins, nobody else makes a new key. A group chat with no more
members than that rings every member like a 1:1 call, and a call nobody
answers ends after 45 seconds as missed; in a bigger chat nobody's phone
rings, and members get a notification. The Join bar shows in every group
chat while its call goes on.

#### P-54 The last view on the device, sealed

Accepted, 2026-11-30 (maintainer, for 0.37.0). Built in 0.37.0
([Offline](../OFFLINE.md#the-last-view-on-the-device)).

A start shows the lists the last start showed at once and refreshes them
behind. What is kept is the query cache's first-screen lists, not the offline
copy, and it is the same on every device: browser, installed app and Android
app. It is sealed with a key the server derives with HKDF from
`ENCRYPTION_KEY` per person and device; the key is stored nowhere, handed
only to a live session of that person on that device and held in memory
only. The lists open only after the app lock, and are cleared with the
offline data ([P-10](#p-10-what-is-remembered-on-the-device-and-what-travels-with-the-account)).

The view is kept also where the `offline.copies` rule forbids offline
copies: that rule keeps readable copies of the data off devices, and this is
not one. It cannot be read offline or after sign-out, only by a live session
of the same person on the same device, which loads the same lists from the
server a moment later. Should the rule be read to cover it, the server
answers `view_key: null` under that rule, a one-line change, and nothing is
kept.

#### P-55 The start budget

Accepted, 2026-11-30 (maintainer, for 0.37.0). Built in 0.37.0
([start budget](../../tools/e2e/README.md#start-budget)).

The e2e phone job holds a warm start of five pages (Mail, Calendar, ToDo,
Contacts, Chat) to `tools/e2e/start-budget.json`: requests before the first
screen and in the first 10 seconds may exceed their numbers by 1 and 2, the
answers before the list must match exactly, API bytes may grow by 25 % and
blocked time by 50 %, at least 50 ms. The numbers are the medians of five CI
runs. A change that adds a request to a start raises its number in the same
pull request and says why.

#### P-56 A provider sign-in runs in the browser

Accepted, 2026-12-01 (maintainer, for 0.38.0). Built in 0.38.0
([Microsoft 365](../MICROSOFT_365.md#signing-in)).

Signing in at a mail or calendar provider (Microsoft 365 first) runs in a
browser, also from the Android app, which hands the address to the phone's
browser and waits for the result; the app is not updated for it, and the
provider's own sign-in rules (device checks, security keys) work there. A
browser that does not carry the person's UniHub session first shows a page
that names the UniHub account the mailbox will be connected to, before it
goes on to the provider.

Evidence: `api/src/services/microsoft-flow.ts`,
`src/hooks/use-provider-sign-in.ts`, `src/lib/platform.ts`
(`openExternal`); tests `api/tests/microsoft-sign-in-mysql-integration.test.cts`,
`tools/e2e/tests/mail/microsoft.e2e.ts`; CHANGELOG 0.38.0.

#### P-57 Meetings in synced calendars are shown, not changed

Accepted, 2026-12-01 (maintainer, for 0.38.0). Built in 0.38.0
([Microsoft 365](../MICROSOFT_365.md#meetings)).

An event with attendees in a synced calendar, Microsoft 365 or CalDAV, is
shown and never changed from UniHub until UniHub handles attendees: editing,
deleting, moving and restoring it are refused before anything is sent,
because the provider would tell every attendee. One meeting date makes its
series read-only. What never leaves UniHub (a ToDo state, subtasks) still
works. In every event shown read-only, web addresses in the notes and the
place can be pressed, so a meeting's link opens its app on the phone and on
a computer.

Evidence: `api/src/services/calendar-sync.ts` (`isMeeting`,
`assertNotMeeting`), `api/src/services/calendar-graph.ts`,
`src/components/calendar/EventDialog.tsx`, `src/components/ui/linked-text.tsx`;
tests `api/tests/calendar-sync-mysql-integration.test.cts`,
`api/tests/calendar-graph-mysql-integration.test.cts`; CHANGELOG 0.38.0.

#### P-58 Microsoft 365 mail is sent over SMTP

Accepted, 2026-12-01 (maintainer, for 0.38.0). Built in 0.38.0
([Microsoft 365](../MICROSOFT_365.md#mail)).

A Microsoft 365 mailbox sends over SMTP, signed in with the person's token,
which needs "Authenticated SMTP" for the mailbox at Microsoft; a refused send
says so. Sending through Microsoft Graph, which needs no such setting but
limits the size of a message, is the fallback and is not built.

Evidence: `api/src/services/mail-send.ts`, `api/src/services/mail-host-policy.ts`
(`mailLogin`); test `api/tests/mail-engine-send.test.cts`; CHANGELOG 0.38.0.

#### P-59 One sign-in engine; a provider is a description

Accepted, 2026-12-02 (maintainer, for 0.38.1). Built in 0.38.1
([Google](../GOOGLE.md#signing-in)).

Mailboxes that sign in at a provider (Microsoft 365, Google) share one
engine. A provider is an entry with its addresses, scopes, error reading and
wording, and gets an engine instance of its own (registration, token memory,
pending sign-ins, refusal notice). So a provider that is not set up, refused
or down changes nothing for another, one pending sign-in never answers for
another provider, and one person may hold accounts of several providers and
password accounts at once. A further provider is a new entry, not a
restructuring; a provider that signs in with a name and password (Exchange
on-premises) does not bend the engine.

Evidence: `api/src/services/oauth-providers.ts`, `api/src/services/oauth-flow.ts`,
`api/src/services/google-oauth.ts`, `api/src/services/microsoft-oauth.ts`;
`src/hooks/use-provider-sign-in.ts`, `src/lib/sign-in-api.ts`; tests
`api/tests/google-sign-in-mysql-integration.test.cts`,
`api/tests/microsoft-sign-in-mysql-integration.test.cts`; CHANGELOG 0.38.1.

#### P-60 Google calendars come through CalDAV; shared ones once ticked at Google

Accepted, 2026-12-02 (maintainer, for 0.38.1). Built in 0.38.1
([Google](../GOOGLE.md#calendars)).

A Google mailbox's calendars sync through the existing CalDAV engine at
Google's CalDAV, signed in with the mailbox's token, not through Google's
Calendar API. Calendars others share with the person appear once the person
ticks them at Google's sync selection
(`calendar.google.com/calendar/syncselect`); the screens and documents say so.
The Calendar API (no tick, change notices) can be added later without anyone
signing in again.

Changed 2026-12-12 (maintainer, D240/D241, for 0.40.21): Google's Calendar API
creates a calendar and carries a calendar's colour, with the same sign-in and
no new consent; events stay on CalDAV. It needs the Google Calendar API
switched on for the registration; while it is off, Google's 403 is its own
refusal (`GOOGLE_CALENDAR_API_OFF`) with a sentence that says who switches it
on ([Google](../GOOGLE.md#calendars)).

Evidence: `api/src/services/calendar-accounts.ts` (`findGoogleServer`),
`src/components/mail/MailCalendarSettings.tsx`; CHANGELOG 0.38.1.

#### P-61 A provider's token goes only to that provider's hosts

Accepted, 2026-12-02 (maintainer, for 0.38.1). Built in 0.38.1
([Google](../GOOGLE.md#mail)).

A signed-in mailbox's token is sent only to its provider's own mail hosts,
named in the provider's description and checked before every IMAP and SMTP
login, and Google's only to Google's CalDAV address and, since 0.40.21, to
Google's Calendar API address (`www.googleapis.com/calendar/v3`, fixed in
`google-oauth.ts` beside the others and checked before every request),
whatever address a calendar row holds. A restored, converted or changed row can never send it
elsewhere; such a mailbox or calendar is refused with a sentence that says
what to do.

Evidence: `api/src/services/mail-host-policy.ts` (`mailLogin`),
`api/src/services/calendar-sync.ts`, `api/src/security/caldav-transport.ts`;
CHANGELOG 0.38.1.

#### P-62 An Exchange password goes only to the typed Exchange server

Accepted, 2026-12-03 (maintainer, for 0.38.2). Built in 0.38.2
([Exchange on-premises](../EXCHANGE.md#the-password)).

The mailbox password used for an Exchange (EWS) address is sent only to the
origin the person entered (CalDAV keeps its discovery, redirects and Digest
as before): the host is checked by the outbound network policy, the connection
goes to the checked address with strict TLS, and no redirect is followed,
with or without the password. UniHub does not discover a server by posting
the password elsewhere (no Autodiscover). One sign-in attempt per request;
a refused method is never followed by another.

Evidence: `api/src/security/ews-transport.ts`,
`api/src/services/calendar-sync.ts` (`accountLogin`); CHANGELOG 0.38.2.

#### P-63 Microsoft 365 and Exchange share one event mapping

Accepted, 2026-12-03 (maintainer, for 0.38.2). Built in 0.38.2.

An Exchange item is turned into Microsoft Graph's event shape and stored
through the same mapping as Microsoft 365 (`eventIcs`, `fieldsOfIcs`, the
all-day rule): a series as its dates, changed dates as dates of their own,
one reminder, meetings marked and read-only. A fix to the mapping applies to
both; Exchange adds only what Graph lacks (the Windows zone name for all-day
writes).

Evidence: `api/src/services/calendar-ews.ts` (`eventOf`),
`api/src/services/calendar-graph.ts`; CHANGELOG 0.38.2.

#### P-64 A colleague's Exchange calendar is added by address

Accepted, 2026-12-03 (maintainer, for 0.38.2). Built in 0.38.2
([Exchange on-premises](../EXCHANGE.md#calendars)).

Exchange offers no list of the calendars shared with a mailbox, so a
colleague's main calendar is added by typing the colleague's address, as
"Open shared calendar" in Outlook; the mailbox's own calendars are found by
themselves. Reading Outlook's own list of opened calendars waits until a
real server can show it (parking lot).

Evidence: `api/src/services/calendar-accounts.ts` (`findColleagues`),
`src/components/mail/MailCalendarSettings.tsx`; CHANGELOG 0.38.2.
#### P-65 A new dependency must be well supported and funded

Accepted, 2026-12-02 (maintainer, for S/MIME in 0.39.2).

A new library, package or tool enters UniHub only when it is well
supported, funded and officially maintained, for example by a foundation,
a company or the platform itself. A hobby project is not enough: the
feature is then dropped or reduced to what works without it. The licence
rule of [Building toward 1.0](building-toward-1.0.md) still
applies.

#### P-66 Server mail: the owner sets it up, and the reset by mail is off until allowed

Accepted, 2026-12-02 (maintainer, for 0.39.0). Built in 0.39.0
([Server mail](../SERVER_MAIL.md)).

Only the owner saves or removes the mail server UniHub sends from; other
administrators see it read-only and can send the test mail. Whoever controls
that mail server reads every reset link, the owner's included, so it belongs
with the right to make administrators
([P-37](#p-37-one-owner-who-alone-manages-the-administrators)). Resetting a
forgotten password by email is a policy, forbidden until an administrator
allows it, and shows no rules notice, since it takes nothing away. It works
for administrators and the owner too: the reset signs nobody in, and their
second factor is still asked at sign-in.

Evidence: `api/src/routes/server-mail.ts`, `api/src/services/server-mail.ts`,
`api/src/services/password-reset.ts`; test
`api/tests/server-mail-mysql-integration.test.cts`; CHANGELOG 0.39.0.

#### P-67 Android Auto: calls through Android's call view only

Accepted, 2026-12-02 (maintainer, for 0.39.0)
([Android](../ANDROID.md#in-the-car)).

In the car a UniHub call rings and is answered in Android Auto's own call
view, which needs nothing of the app beyond its calls in Android's call
handling. A UniHub screen in the car, to start calls from chats and
contacts, is not built: Android Auto shows such an app only when it was
installed from Google Play, and UniHub's app comes from the server. It
waits in the parking lot until the app is published there.

#### P-68 Team tasks

Accepted, 2026-12-02 (maintainer, for 0.39.1). Built in 0.39.1
([Calendar](../CALENDAR.md#team-tasks-assigning-projects-and-boards)).

A task or a subtask can be given to one person who sees its list (active,
Calendar on, "Can read" or more). Someone who cannot see it yet is offered
only to a person who may share the list: UniHub asks, then shares it at
"Can add subtasks" and assigns in one step; anyone else is told to ask the
list's owner. The person an item is given to moves it between To do, In
progress and Done, also where they only read the list, and changes nothing
else. On a person's list the screens offer no "Hand back" (maintainer,
2026-12-11, for 0.40.16): whoever may assign picks "Nobody", anyone else
asks; the server still lets an assignee clear their own assignment. On a
group's ToDo list "Hand back task" is in the menu of a task one holds, beside
"Take task" for a free one (maintainer, 2026-12-27): it lets go of a task and
leaves it in progress. They are told when it is given to them, and
whoever gave it is told when someone else finishes it or it is handed back;
nobody below "Can edit" takes an unassigned task, except a member on their group's task list (a contributor may give their own subtask to themselves). A project is simply a task
with subtasks: its subtasks get an assignee, a state and a due day, and
finishing them does not finish the task. "Assigned to me" and the Board show them. Assignees and due
days are for UniHub's own task lists; a list synced from a provider shows
those controls greyed with the reason. Anyone who sees the list can be given a task; for someone who does
not see it yet, sharing to assign follows whom the member may share with: the policy `calendar.reach` is one switch for both, their own
groups by default or anyone in the organisation, and a group can only make
it stricter ([P-36](#p-36-group-rules-only-make-things-stricter)).

In progress is a note kept in UniHub (maintainer, 2026-12-11, for 0.40.17),
not a record of time: it is allowed on every list, Google's and other
calendar servers' included, is never sent to a provider and a sync leaves it
alone. On a task from a calendar server it is not in a personal backup and not
kept by the bin. A subtask that starts starts its task, unless the task is
done. No screen suggests that it records time or reaches a provider.

The mark has three clicks: to do, in progress, done, and a click on a done
item opens it again; a subtask's has the same three. On a group's task list
the click that starts an item nobody holds gives it to the member who
clicked, in the same save; an item someone holds stays theirs whoever moves
it; moving one's own item from In progress back to To do makes it free again
(maintainer, 2026-12-22, for 0.42.1). "Move to In progress, keep it free" is
in the menu for whoever may edit. Starting a subtask starts its task and
never assigns it. Every change of state keeps its notice, whose Undo takes
back the state and the person together, except in a task's own list of
subtasks: there a subtask nobody holds changes without one, since its box
stays in view and shows it. No screen says "Start & assign".

The Board has three views (maintainer, 2026-12-22, for 0.42.1). By project,
the default: a card per task with subtasks, holding them all, and "Single
tasks" for the rest. By state: what is in progress and the newest done in the
first column, what waits as project cards beside it. By person: "Free to
take", then a card per person. An item is the same line in each: circle,
title, who has it, menu. A click on a title edits it in place; "Open task" in
the menu opens the task's dialog on every width: the card beside the board
is gone, since the board shows what it held (maintainer, 2026-12-22). Cards are 312 to 376 px wide and a wider window adds columns;
neither the board nor the page scrolls sideways. Done never grows: three
lines and a link.

One board holds every list shown in ToDo, lists from a calendar server
included. Each item takes its rights and its picker from its own list and
names its list in its colour. By person merges the people of all lists; an
item of a list that takes no assignees stands under "Free to take" and cannot
be given away: its "Assign…" is greyed with the reason.

A task's mark and its progress bar carry the list's colour, as the calendars'
tick boxes do, with the tick in white or black, whichever stands out; a task
without a list keeps the accent (maintainer, 2026-12-11, for 0.40.16). A mark
is not an action, so a red list's red mark does not mean "delete"
([P-01](#p-01-black-white-and-blue)).

Evidence: `api/src/services/task-assign.ts`, `api/src/services/calendar-shares.ts`
(`lockAssigneeWrite`), `src/components/todo/TaskBoard.tsx`,
`src/components/todo/BoardLine.tsx`,
`src/components/todo/AssigneePicker.tsx`; tests
`api/tests/task-assign-mysql-integration.test.cts`,
`tools/e2e/tests/tasks/team-tasks.e2e.ts`, `tools/e2e/tests/tasks/todo.e2e.ts`
(the three clicks); CHANGELOG 0.39.1, 0.40.17, 0.42.1.
#### P-69 S/MIME

Accepted, 2026-12-02 and 2026-12-03 (maintainer, for 0.39.2). Built in
0.39.2 ([S/MIME](../SMIME.md)); encryption follows in 0.39.3.

- **The tool.** S/MIME uses the `openssl` command from Alpine's own packages,
  no npm package ([P-65](#p-65-a-new-dependency-must-be-well-supported-and-funded)). Private keys reach it only through a pipe, never a
  command line, the environment or a file.
- **Who installs.** The administrator installs certificates for the
  organisation: several .p12 files at once with one password, each finding
  its accounts by the data in it. Each person can add one for their own
  account. Other formats are converted by the administrator with the one
  command in the guide.
- **Matching.** A certificate installs by itself only on a mail account whose
  login (Username) it names, that has signed in to its mail server since it
  was added or restored, and whose mail server is on the organisation's list
  on the S/MIME page. Every other account that names the address waits as
  "Address not confirmed". The free-text Email Address is never enough on its
  own, and no confirmation mail is sent.
- **Administration in bulk.** The waiting accounts are one table with person,
  login, Email Address and mail server; Select all, untick a few, one password
  for the rest. Installed certificates are removed in bulk the same way. A
  renewed certificate takes over signing; the old one stays, marked
  "Replaced", until removed.
- **Signing by default.** An account that gets a certificate from the
  administrator signs new messages by default (a tick on the import, on); each
  person can switch it off. A message that is to be signed is never sent
  unsigned.
- **Trust and the words.** Trusted issuers are the system's public
  authorities plus those the administrator adds; never a person's click. A
  signature reads "Signed", "Signed, sender not confirmed" or "Signature
  invalid" (or "not checked" when the server could not check it). What is
  shown under the badge is what OpenSSL verified. Revocation is not checked.
- **Keys and backups.** Keys are stored encrypted like mail passwords. A
  person's own backup never contains them; the .p12 files are installed again
  after a restore. The instance backup holds them encrypted.
- **Encrypted mail** received is decrypted when it arrives and kept readable
  on the server, the encrypted original kept too (0.39.3).

Evidence: `api/src/security/openssl.ts`, `api/src/services/smime-certificates.ts`,
`smime-open.ts`, `smime-send.ts`, `api/src/routes/smime.ts`,
`src/pages/AdminSmime.tsx`; tests `api/tests/smime-certificates-mysql-integration.test.cts`,
`api/tests/smime-mail-mysql-integration.test.cts`, `tools/e2e/tests/mail/smime.e2e.ts`.

#### P-74 Post-quantum encryption for chat and calls

Accepted, 2026-12-11 (maintainer, for 0.40.14). Built in 0.40.14
([Chat](../CHAT.md#the-change-to-post-quantum-encryption),
[SECURITY.md](../../.github/SECURITY.md#what-is-encrypted-and-how-safe-it-is)).

Everything in Chat and calls that rested on a classical public-key method
alone gets a post-quantum method beside it, in one release, and UniHub says
plainly what stays classical and why.

- **Notifications carry no chat text.** A chat notification names the
  sender or says "New message", never the message. Neither the personal nor
  the administrator's notification settings offer or suggest otherwise.
- **The passphrase once, and it must be answered.** After the update each
  person enters their chat passphrase before Chat is used again, with no
  "Not now", on whichever device they open Chat on: there is no fixed first
  device. A lost or replaced device never cuts a person off from their
  history: any device with the passphrase continues or recovers, and a new
  device joins as before. "I forgot it" leads through with the account
  password on a device that holds the history.
- **30 days for devices.** A device that has not opened UniHub since the
  update keeps its chats on the classical method for 30 days; after that it
  is left out until it opens UniHub.
- **A nine-digit code** approves a new device, shown in three groups
  ([P-47](#p-47-a-new-device-joins-chat-only-by-the-passphrase-or-an-approval)).
- **History nobody upgrades is kept and shown.** The history of a person who
  has not opened UniHub since the update stays in the old format; the
  administrator sees who and how much. Nothing deletes it by itself.
- **Old backups.** The administrator may remove instance backups from before
  with one button: with their password, logged, and the newest backup
  always stays.
- **Calls.** Calls agree their keys the same hybrid way, and a direct call
  is encrypted by UniHub itself inside the browser's own call encryption,
  not by relying on it; a browser that cannot do that calls through UniHub
  ([P-52](#p-52-calls-between-networks-need-no-forwarded-port)).
- **The update is the ordinary image update.** Migrations at start, no new
  environment variable, port, volume or secret, and so no change of the
  TrueNAS catalogue app ([P-49](#p-49-everything-unihub-needs-runs-inside-its-own-image)).

Evidence: `src/lib/chat/engine.ts`, `src/lib/chat/seal.ts`,
`src/components/chat/ChatPassphraseGate.tsx`, `api/src/services/chat-devices.ts`,
`api/src/services/chat-pq-migration.ts`, `src/components/admin/ChatEncryptionCard.tsx`,
`src/pages/AdminInstanceBackup.tsx`; tests
`api/tests/chat-pq-mysql-integration.test.cts`,
`tools/e2e/tests/chat/chat-post-quantum.e2e.ts`; CHANGELOG 0.40.14.

#### P-95 Documentation follows the change

Accepted 2026-12-24 (maintainer: "keep the documentation up to date and
mention it in PRs when something changes").

- A change to what a person sees or can do, or to a setting, rule or limit,
  carries its documentation in the same pull request: the feature page in
  docs/, and the Help article (English and German, with its pictures) and
  the spec entry, where they exist.
- The pull request description names the documents it changed, or says that
  none is affected and why.
- CHANGELOG.md and docs/UPGRADING.md keep their own rules
  ([P-42](#p-42-small-parts-a-blocking-bar-for-reviews-one-test-layer-per-behaviour):
  say it once, link instead of repeating).

#### P-97 Every release carries the iPhone files

Accepted 2026-12-27 (maintainer: "always release the most current .ipa iPhone
app file in every release even if there were no changes, so users don't have
to look for it").

- Every GitHub release `v<version>` has `UniHub.ipa`, `UniHub-full.ipa` and
  `SHA256SUMS`. When the iPhone app did not change, they are the files of the
  release before, byte for byte, and the release text says since which version
  they are the current ones.
- How: [the version flow](version-flow.md), step 4.

## Open decisions and conflicts

Open proposals do not override accepted decisions.

### Proposed

- **S-02 Hard-coded fallback colour.** `src/components/mail/EmailTaskDialog.tsx`
  falls back to `#3b82f6` for a task without a list colour. P-01 prefers the
  `--calendar-color` variable; the saved event colour still needs a concrete
  value, so this needs a small decision on what to store.
- **S-05 Recipient group parsing.** A hand-typed address group such as
  `Team: Alice;` followed by a named address merges "Alice" into the next
  display name when a draft is saved twice. No address is lost; left as is in
  0.21.2 and recorded here so it is not rediscovered as new.
- **S-06 Overlong mail headers are shortened, not refused.** Since 0.23.0
  (audit 2026-10-17) a parsed value longer than its database column (message
  id, sender address and name, attachment file name, content type and content
  id) is cut to the column length so the message is still stored, instead of
  the import refusing the message. Proposed by the
  implementing agent; the maintainer has not confirmed it.

- **S-07 The app lock and its honest limits (to pin when 0.29.0 ships).**
  The app lock runs on the device and stops someone holding an unlocked
  device; the server takes the device's report of its lock without
  attestation, and the documentation says so ([App lock](../APP_LOCK.md#limits)).
  In a browser and the installed web app the lock is a UniHub PIN of 6 to 12
  digits kept only in that browser, with growing waits and a sign-out at the
  tenth wrong PIN; the Android app uses the phone's own unlock. A rule the
  server needs (a required lock, notification content) is enforced on the
  server; only the unlock itself is the device's. Proposed by the integrating
  agent from the accepted 0.29.0 plan; to become an accepted entry when
  0.29.0 is released.

- **S-08 Several releases per roadmap version.** The review of 0.23.0 to
  0.30.0 suggests shipping a version's parts as separate releases when each
  is ready (P-42 only splits the review, since every merge to main publishes
  `latest`). It needs a numbering decision, as features may not ship in
  patch releases. Proposed 2026-11-15; the maintainer has not decided.
- **S-09 The Android emulator suite's CI run as the evidence.** CI runs the
  Android e2e suite on every pull request since 0.28.1, while P-34 and the
  verify skill still call the local emulator run a gate. Proposed
  2026-11-15: CI is the evidence, and locally only the changed test runs.

### Open verification gaps

None open.

## Resolved conflicts

- **C-02 Reader over the peek on phones, checked 0.40.0.** The mail reader
  covering the peek panel on phones, noted after 0.20.0, was checked in a
  browser at phone width with synthetic data: the full-screen reader covers
  the set-aside bar while it is open and gives it back after Back
  (docs/UI_ACCEPTANCE.md, scenario M-08).

- **S-04 Visual baseline tooling implemented 2026-10-16.**
  [UI baselines](../UI_BASELINES.md) documents the isolated runner, twelve
  current-code reference pictures and sixteen behavior checks. Approved
  synthetic references live in `tools/ui-regression/baselines/` with hashes
  and an approval manifest. Verification cannot approve a changed picture.
  Browser evidence is distinct from device or live-server evidence. The initial
  pin preserves current appearance; known defects UIR-1 and UIR-2 remain bugs,
  not newly accepted design choices.

- **C-01 Test rule versus interface acceptance, resolved 2026-10-16.**
  AGENTS.md now distinguishes brittle source-text/incidental-label assertions
  from approved visual baselines, tap-target geometry, keyboard focus and
  pinned user-visible behavior. These acceptance checks are permitted.
- **C-03 Design skill freedom, resolved 2026-10-16.** The frontend-design skill encourages
  distinctive aesthetic risk and a memorable hero element. UniHub is a quiet
  productivity tool whose identity is fixed by P-01 to P-05. Resolution in
  force: the skill's quality floor (responsive, focus, reduced motion,
  contrast, copy) applies in full; its freedom applies only to details these
  decisions leave open, and a redesign proposal is a separate task with a
  reviewable preview before anything is published.

## Superseded decisions

When a decision above is replaced, move its old text here with its ID, the
date it was superseded and a pointer to the replacement.

- **P-20 as pinned 2026-10-16: a full personal backup into a fresh
  installation.** Reworded 2026-12-20 when personal backups were removed
  ([P-20](#p-20-every-release-restores-an-instance-backup-into-a-fresh-installation)).
  The old text: "Before a release is published, a backup of every supported
  recoverable module taken from one installation must import into an empty,
  independent installation (separate database, storage root and keys) built
  from the candidate image, and the restored data must be usable after a
  restart." Its evidence named `docs/BACKUP_RESTORE.md`, since removed.

- **P-35 as accepted 2026-11-07: personal backups readable outside UniHub.**
  Changed 2026-12-20 by the removal of personal backups
  ([P-35](#p-35-backups-are-always-encrypted-a-persons-data-stays-readable-outside-unihub),
  [P-86](#p-86-one-backup-the-instance-backup)). The old sentences: "A backup
  must still belong to its owner outside UniHub: it opens with standard tools
  (7-Zip and the like) and its recovery password [...]. Old unencrypted
  `.zip` archives keep importing. When an administrator sets how long users'
  backups are kept, that is a minimum: nobody deletes one earlier (the
  administrator path with re-authentication excepted), and nothing is deleted
  automatically afterwards."

- **P-70 as changed 2026-12-05: the lists under the open page.** Superseded
  2026-12-11 by the maintainer's choice that the pages never move
  ([P-70](#p-70-one-sidebar-a-bottom-bar-on-phones)). The old sentence: "with
  the open page's lists or folders nested under it."

- **P-68 as accepted 2026-12-11 and 2026-12-05: the board by state and by person only.**
  Superseded 2026-12-22 by the maintainer's choice of the Board's three views
  and of the click that takes a free item ([P-68](#p-68-team-tasks)), built in
  0.42.1. The old paragraphs:

  "The mark has three clicks (maintainer, 2026-12-11, for 0.40.17): to do, in
  progress, done, and a click on a done task opens it again; a subtask's box
  has the same three. "Mark done" in the menu and the board's drag keep one
  step to done, and every change of state keeps its notice with Undo. A task's
  card names its subtasks in progress, a subtask's line says so, and a click on
  "2 of 5 done" opens the project's board."

  "One board holds every list shown in ToDo, lists from a calendar server
  included (maintainer, 2026-12-11, for 0.40.17). Each card takes its rights and
  its picker from its own list and names its list in its colour. "By person"
  merges the people of all lists; a card of a list that takes no assignees
  stands under "Nobody" and cannot be given away: its "Assign…" is greyed with
  the reason."

  "From 1280 px (maintainer, 2026-12-05; built in 0.40.3) a card's title or Edit
  in its menu opens the task in a card beside the board, which keeps the rest of
  the width. The card shows what the task's row shows and each of its controls
  saves at once; the title, notes, times and reminders stay in the dialog behind
  its Edit, so the card never holds unsaved input. Escape and Close return the
  focus to the card that opened it. Below 1280 px the dialog opens, as before."

- **P-68 as accepted 2026-12-02: In progress only on UniHub's own lists.**
  Superseded 2026-12-11 by the maintainer's choice that In progress is a note
  kept in UniHub, for any list ([P-68](#p-68-team-tasks)). The old sentence:
  "All of this is for UniHub's own task lists; a list synced from a provider
  shows the controls greyed with the reason."

- **UI acceptance T-10 as built in 0.39.1: a board shows one list.**
  Superseded 2026-12-11 by the maintainer's choice of one board for all lists
  ([P-68](#p-68-team-tasks)), built in 0.40.17. The old texts: "Choose a list.
  A board shows one list." and "Boards are for UniHub's own task lists" in
  place of a board; a click on a task's mark ticked it done at once.

- **P-68 as accepted 2026-12-02: "Hand back" in the menus.** Superseded
  2026-12-11 by the maintainer's choice to take it out of the screens; since
  2026-12-27 it stays on group lists ([P-68](#p-68-team-tasks)). The old sentence: "The person an item is given
  to moves it between To do, In progress and Done and may hand it back, also
  where they only read the list, and changes nothing else."

- **P-33 as accepted 2026-10-30: a task stays in its section.** Superseded
  2026-12-05 by the maintainer's choice that a drop on another date section
  sets the date ([P-33](#p-33-tasks-keep-their-date-sections-the-order-inside-a-section-is-the-users)),
  built in 0.40.3. The old sentence: "A task can be dragged only within its
  section; changing its date returns it to its date's place in the new
  section."

- **P-06 and P-08 as pinned 2026-10-16: a rail with context panels that fold
  per page.** Superseded 2026-12-02 by the maintainer's choice of one sidebar
  ([P-70](#p-70-one-sidebar-a-bottom-bar-on-phones)), built in 0.40.0. The
  old text:

> #### P-06 One shell: rail or bottom bar, then the page's own header, panel and body
>
> Accepted, in source. Pinned 2026-10-16.
>
> Global navigation is the 72 px rail on wide windows (pages in the user's order,
> then Search, Attention, Settings, account) and a bottom bar on phones (the first
> four pages in the user's order, then More). Every page renders through
> `PageShell`: an optional context panel for scope (accounts and folders, lists,
> calendars, settings sections), a `PageHeader` that becomes the top bar on
> phones, and a scrolling `PageBody` with `reading` (text, single list), `wide`
> (lists with columns, dashboards) or `full` width. A new feature adds its own
> panel instead of a second sidebar inside the page. Layout follows window width
> only, never touch capability: phone layout below 768 px, panel-as-sheet below
> 1024 px, mail split view from 1280 px.
>
> Evidence: `src/components/layout/AppLayout.tsx`, `NavRail.tsx`, `BottomNav.tsx`,
> `PageShell.tsx`, `src/hooks/use-mobile.tsx` (`PHONE_QUERY`, `NARROW_QUERY`),
> `src/lib/navigation.ts` (`BOTTOM_NAV_PAGES`), `src/pages/More.tsx`,
> `docs/MODULES.md` (page order and visibility).

> #### P-08 Context panels fold independently and remember it per browser and page
>
> Accepted, in source. Pinned 2026-10-16 (requested for 0.21.1).
>
> This is a different thing from P-07. The *context panel* of a page (mail
> accounts and folders, contact lists, calendars, recording lists, settings
> sections) can be folded away from its header on wide windows. Folded, it opens
> as a sheet from the scope button in the page title, exactly as on phones. The
> choice is stored in the browser under the page's `panelId` and survives
> reloads and moving between pages; pages that share a panel share the id. Folding
> one page's panel does not fold another's.
>
> Maintainer's reasoning: with the reader open, a fixed mail sidebar makes the
> desktop view busy; the panel must be collapsible again and must not flip back
> after a reload or a visit to another page.
>
> Evidence: `src/components/layout/PageShell.tsx` (`usePersistedFlag` with
> `unihub:panel:<id>`, `PanelHeader` fold button), `src/test/page-shell.test.tsx`,
> CHANGELOG 0.21.1 "Changed".

- **P-48 as accepted 2026-11-21: the server never passes the sound, video
  follows.** Superseded 2026-11-22 by the maintainer's rule that calls
  between networks need no forwarded port and that video is not planned
  ([P-52](#p-52-calls-between-networks-need-no-forwarded-port)). The old
  sentences: "the server passes on the set-up, never the sound." and
  "Video, screen sharing and group calls follow in 0.36.0".

- **P-44 as accepted 2026-11-18: a new device reads at once.** Superseded
  2026-11-21 by the maintainer's rule that a new device joins Chat only by
  the passphrase or an approval
  ([P-47](#p-47-a-new-device-joins-chat-only-by-the-passphrase-or-an-approval)).
  The old sentence: "A new device reads new messages at once and gets the
  history through a passphrase-protected key backup."

- **P-52 as accepted 2026-11-22: direct connections take over when they
  connect.** Superseded 2026-12-11 for 0.40.14
  ([P-74](#p-74-post-quantum-encryption-for-chat-and-calls)): they take over
  when their frames open on both ends. The old sentence: "Direct connections
  still take over when they connect."

- **P-47 as accepted 2026-11-21: a six-digit code.** Superseded 2026-12-11
  by the maintainer's choice of nine digits in three groups for 0.40.14
  ([P-74](#p-74-post-quantum-encryption-for-chat-and-calls)). The old words:
  "after both show the same six-digit code".

- **P-22 as pinned 2026-10-16: a read-only, one-way copy.** Superseded
  2026-10-17 by the maintainer's request that contacts sync both ways (phone
  changes, including device contacts moved into the UniHub account, reach
  UniHub). Replaced by [P-22](#p-22-the-android-app-keeps-unihub-contacts-in-the-phones-contacts-both-ways).
  The old text:

> #### P-22 The Android app puts UniHub contacts in the phone's contacts
>
> Accepted, in source; emulator-tested against a stub server, not yet on a real
> phone with a real server. Pinned 2026-10-16 (requested for 0.22.0).
>
> The Android app can make the signed-in user's UniHub contacts known to the
> phone, so the Phone app, WhatsApp and other apps show their names. It is done
> natively in the app; the server and web pages stay unchanged, so a release of
> it changes only the Android app in the image.
>
> How it is built (agent's choices within that request, open to maintainer
> change): opt-in once per server, a read-only one-way copy in a "UniHub"
> Android account, names/numbers/emails/company/job title but never notes,
> emptied on sign-out, session end or a disabled Contacts module, deleted on a
> server change or account removal.
>
> Evidence: `android/app/src/main/java/io/github/mrksrus/unihub/ContactsSync.kt`,
> `ContactsServices.kt`, `MainActivity.kt`, `android/scripts/contacts-test.sh`,
> `docs/ANDROID.md` (Contacts on the phone), CHANGELOG 0.22.0.
