# Interface baselines

The automated part of [UI acceptance](UI_ACCEPTANCE.md): approved pictures of
the reference screens, plus browser checks for the pinned layout and input
decisions in [PROJECT-PREFERENCES.md](../PROJECT-PREFERENCES.md). The runner is
a separate development package in `tools/ui-regression/`. It is not a
dependency of the app or the container image.

## What the current baselines are

**Initial current-code baseline.** The maintainer asked on 2026-10-16 to pin
the interface as it is. These twelve pictures record commit `04db73b` (branch
`chore/project-workflows-20261016`, no uncommitted frontend changes) as rendered
with synthetic fixture data in a pinned headless Chromium. They are not a
design approval: they include the two known defects listed below. They are also
not evidence from a real device, the Android app, a container or production.

| Identity | Value |
| --- | --- |
| Source | `04db73b446ad11688a56bbedcafda9e24df7cac8`, frontend input digest `0b1c4374…` |
| Browser | Chromium headless shell 156.0.8078.4 (revision 1248) from `@playwright/test` 1.64.0 |
| Platform | linux-x64 |
| Fonts | `@fontsource/inter` 5.3.0 and `@fontsource/jetbrains-mono` 5.3.0 (latin), isolated fontconfig |
| Rendering | device scale factor 1, `--font-render-hinting=none --disable-lcd-text --force-color-profile=srgb --disable-gpu --disable-skia-runtime-opts --num-raster-threads=1 --disable-partial-raster` |

`tools/ui-regression/baselines/manifest.json` holds the authoritative copy:
the render identity, a SHA-256 for every picture and one approval entry per
update (date, reason, source commit and digest, Node version, CI flag). Machine
names, kernels and paths are not recorded.

## What is checked

`npm run verify` builds the current frontend with the repository's own Vite
config and runs these checks against it in Chromium.

**Reference screens.** Each screen is captured in Dark Default and Light Default,
three hundred and forty-six pictures in all, compared with zero tolerance:

| Picture | Viewport | Steps |
| --- | --- | --- |
| `mail-reader-wide-*` | Wide | Mail, All accounts, Inbox; open the long-subject message from Grace Hopper (split view with reader). |
| `mail-conversation-wide-*` | Wide | Mail with the threaded view on, the conversation of Grace Hopper and Alan Turing open: its count filled in the accent (something is unread) and another's in the soft tone (all read) in the list; in the reader the subject, "Conversation of 3 messages", the two earlier messages as rows with initials and the open one marked. Since 0.40.16. |
| `mail-pins-wide-*` | Wide | Mail on the Work account with folders of its own, the lists scrolled under the pages to their end: a pinned folder with its pin blue, "More folders (7)" with the rest, and the outline pin of the folder under the mouse. Since 0.40.18. |
| `mail-subfolders-wide-*` | Wide | Mail on the Work account with subfolders, the lists scrolled under the pages to their end: Clients open with Birchwood and the folded "Old clients", and "Lists", a level that holds no mail, with its two folders. Since 0.40.22. |
| `mail-folder-onto-wide-*` | Wide | The same folders with Receipts picked up by the mouse and held over the middle of "Garden club": the copy under the pointer, its place outlined, and the accent ring on the folder it would stand inside. Since 0.40.23. |
| `mail-folder-move-wide-*` | Wide | Manage folders with Move open on "Clients › Birchwood": the chooser with the folder it stands inside, Move greyed until another place is chosen, Cancel; the other rows with Rename, Move and Delete. Since 0.40.23. |
| `todo-wide-*`, `todo-phone-*` | Wide, Phone | ToDo, Open view, all lists. |
| `todo-wide-dark-oled`, `-dark-dim`, `-dark-contrast`, `-dark-colour-safe`, `-dark-neon`, `-light-paper`, `-light-contrast`, `-light-colour-safe` | Wide | The same screen in each look that is not its mode's default: cards told from the page by tone, a border around every card and field in both High contrast looks, Neon's edge on cards (UI acceptance A-07). Since 0.40.0. |
| `sidebar-folded-wide-*` | Wide | Mail with the sidebar folded: a column of icons with short names, the lists behind the pill in the title. Since 0.40.0. |
| `recordings-phone-*` | Phone | Recordings library. |
| `settings-appearance-wide-*` | Wide | Settings → Appearance. |
| `composer-phone-*` | Phone | Mail, Compose (full screen: title bar; To, the folded "Cc/Bcc, From" line and Subject one row each; the message filling the rest; the formatting toolbar pinned above the buttons). |
| `contact-detail-wide-*`, `contact-detail-phone-*` | Wide, Phone | Contacts, the fixture contact that holds every kind of field (name parts, nickname, organisation, labelled numbers and addresses, dates, web, messaging, related people, categories, notes, kept import details). Since 0.26.0 (P-29, D29). |
| `contact-editor-wide-*`, `contact-editor-phone-*` | Wide, Phone | The same contact's editor: a dialog on Wide, the whole screen on Phone. |
| `merge-review-wide-*`, `merge-review-phone-*` | Wide, Phone | Possible duplicates, "Review and merge" on the group that needs a choice: side by side with the result column on Wide, stacked with chips on Phone. |
| `todo-drag-wide-*`, `todo-drag-phone-*` | Wide, Phone | ToDo, the rich task picked up with the keyboard (Space on its ≡ handle): its place outlined, its copy over it with the description, email and subtasks and the focused handle ringed, the section under it ringed in the accent. Since 0.27.0 (P-29, D31); the outlined place and the copy since 0.40.3. |
| `new-task-wide-*`, `new-task-phone-*` | Wide, Phone | ToDo, New task with the List chooser open: the lists grouped by account, the default preselected, the server calendar greyed out with "Tasks without a date stay in UniHub", a list not shown in ToDo marked. Since 0.27.0. |
| `todo-board-wide-*`, `todo-board-phone-*` | Wide, Phone | ToDo, Board, the group's task list "Website launch" by project: a card per project with its heading (the date, "1 of 5 done", the bar with a piece per subtask, "You"), its subtask in progress on the raised ground, those to do with their due days, initials and the dashed assign icon on the free ones, a done one, "Add a subtask"; "Single tasks" with one in progress (given to someone who no longer sees the list, greyed and outlined), a long title and an overdue date; "2 older done tasks". Three cards beside each other on Wide, one column with every menu shown on Phone. Since 0.39.1; by project since 0.42.1. |
| `todo-board-state-wide-*`, `todo-board-state-phone-*` | Wide, Phone | The same list by state: In progress with each item's project under it, Done under it with three lines, and To do as the project cards and "Single tasks" holding what waits; on Phone In progress, then To do. Since 0.42.1. |
| `todo-board-person-wide-*`, `todo-board-person-phone-*` | Wide, Phone | The same list by person: "Free to take" with four items, "You" with the project given to the person and "Take a free item", then a card per colleague with "Give a free item". Since 0.42.1. |
| `todo-assigned-phone-*` | Phone | ToDo, Assigned to me: a subtask as a row of its own ("in *project*", overdue, the list, "from Blair Example") and the project given to the person with its subtasks, their due days and initials. Since 0.39.1. |
| `todo-board-all-wide-*` | Wide | ToDo, Board with "All lists" by project: the projects and single tasks of every list shown in ToDo on one board, each naming its list beside a dot in its colour, two of the single tasks from a calendar server's list (one in progress) without an assign icon. Since 0.40.17; by project since 0.42.1. |
| `todo-assignee-picker-wide-*` | Wide | The board with "Assign…" chosen on a line and "ex" typed: Me, "Can see this list", "Cannot see this list yet" with "Share to assign", and Nobody last. Since 0.39.1; this order since 0.42.1. |
| `todo-row-actions-wide-*` | Wide | ToDo, Open view, the mouse on the lease-renewal task: the pill of Do today, Move to another time and Assign… beside its handle. Since 0.40.3. |
| `todo-board-task-wide-*` | Wide | The board of "Website launch" with "Prepare the launch checklist" opened from its menu in the card beside it, which holds the focus; its heading on the board is ringed, and the board keeps two columns. Since 0.40.3; the new board since 0.42.1. |
| `shortcuts-wide-*` | Wide | ToDo, then "?": the list of keyboard shortcuts. Since 0.40.3. |
| `settings-pages-wide-*` | Wide | Settings → Pages and modules: a handle and a menu per page row. Since 0.27.0. |
| `settings-list-phone-*` | Phone | Settings on a phone: the search, the strip of what waits, and the entries in their four groups with their values. Since 0.40.0. |
| `bin-wide-*`, `bin-phone-*` | Wide, Phone | Settings → Bin with the retention choice and the fixture bin: a synced task, a contact, a recording, a deleted calendar with its two events as one row, a merged contact; "Empty bin" greyed out with the policy's reason. Since 0.28.0. |
| `admin-policies-wide-*` | Wide | Admin → Policies as the owner: the "Rules for" chooser at Everyone, then the Sign-in rules and the first Modules and pages rows, each a row with its choice and the default marked (Notifications, Phone and offline, Mail accounts, Accounts, Bin and data with "Settings › Export my data", and App lock follow below the picture's fold). Since 0.28.0; the chooser and the rule groups above Mail accounts since 0.30.0; the Sign-in row "Resetting a forgotten password by email" since 0.39.0. |
| `people-wide-*` | Wide | Admin → People as the owner: the group chips, the columns Name, Role, Groups, Sign-in and Last active, the owner, an administrator, members, an invited person, one whose two-factor authentication is due and an inactive one. Since 0.30.0. |
| `person-overview-wide-*` | Wide | Admin → People → a person, Overview: the tabs, the small cards Sign-in, Devices, Groups and rules and Accounts and data, and the Company directory entry. Since 0.40.0. |
| `person-wide-*` | Wide | The same person at Sign-in and devices, with the devices and "Sign out". Since 0.30.0; a tab of its own since 0.40.0. |
| `groups-wide-*` | Wide | Admin → Groups: Everyone first, then each group with its description, members, managers and "own rules". Since 0.30.0. |
| `group-policies-wide-*` | Wide | A group's Rules view: the Members and Rules chips, the group's own rules chosen, the others marked "(as everyone)" with "Everyone: …" under each row. Since 0.30.0. |
| `invite-phone-*` | Phone | The setup-link page: the mark, the address the person was added as, the rules that apply to them, Name, Password twice and "Set password and sign in". Since 0.30.0. |
| `two-factor-required-phone-*` | Phone | The prompt after the 7 days: "Set up two-factor authentication to continue" with the server's reason, the set-up and Sign out, in place of the shell. Since 0.30.0. |
| `book-wide-*`, `book-phone-*` | Wide, Phone | Contacts, the shared book the synthetic person manages: the Shared group in the panel, the book's name, description and "You manage this book.", Share, New contact and the menu, the Contacts and Deleted views and "On my phones"; on Wide with a contact open beside the list. Since 0.31.0. |
| `book-share-wide-*` | Wide | The book's share dialog: who has it (the creator "Manages it", a group that can edit, a person who can read), then the people and groups to add under the search with the level beside it. Since 0.31.0. |
| `company-entry-phone-*` | Phone | Contacts → Company, an entry with a long name: job title and department, the groups as chips, phone, email and the note that it comes from the directory. Since 0.31.0. |
| `shared-books-wide-*` | Wide | Admin → Shared books as the owner: every book with its contacts and creator, one whose creator has left, and a deleted one with Restore. Since 0.31.0. |
| `calendar-shared-wide-*` | Wide | Calendar as a person others share calendars with: the panel's "Shared with me", "Groups" and "Organisation" with whose each is and the marks "Busy only", "Read-only", "Archived" and a pending offer; the month with their events, a free/busy one as "Busy". Since 0.32.0. |
| `calendar-share-wide-*` | Wide | A calendar's share dialog as a member: a group that can add subtasks, a person who can edit, Everyone at "Sees busy times" (an administrator's share, which the member can only lower or remove), then the people to add under the search with the level beside it and what the levels mean. Since 0.32.0. |
| `event-contribute-phone-*` | Phone | An event of a group's calendar as a contributor reads it: the reason under the title, Subtasks first with "added by" on those of others and the person's own changeable, then the fields read-only. Since 0.32.0; since 0.38.0 the place and the notes as text whose web addresses are links. |
| `event-repeat-phone-*` | Phone | A new event with a repeat rule of its own: Custom…, every 2 weeks on Monday and Wednesday, ending after 10 times. Since 0.32.0. |
| `calendar-week-wide-*`, `calendar-work-week-wide-*` | Wide | Calendar's week with hours, 06 to 22 with a line every hour: events at their time and side by side, the all-day row, "05:00 Morning run" and "2 later" at a day's edge, the line for now on Monday, the picked day's list beside the week and New event under it. And the work week: Monday to Friday with their hours, the weekend's events as lines in one narrow column. Since 0.40.19. |
| `calendar-week-low-*` | Low | The same week in a window 960 × 540: 08 to 20 with a line every 2 hours, the week over the whole width, "New event" as the "+" in the header. Since 0.40.19. |
| `calendar-strips-wide-*` | Wide | The same week in three strips, Personal, Work and Team: each strip names its calendar at its left edge and shows only its events, all three from 08 to 20 with a line every 3 hours; the header says "All calendars, 3 strips" and the panel has "Strips…" above Bin. Since 0.40.20. |
| `calendar-strips-low-*` | Low | Two strips in a window 960 × 540, Personal above Work and Team: both keep their hours, 08 to 20 with a line every 4 hours. Since 0.40.20. |
| `calendar-offer-wide-*` | Wide | Calendar as a person a colleague offers a calendar: the card at the top of the panel with Accept and Decline, the calendar marked "Offered to you". Since 0.32.0. |
| `calendar-hand-over-wide-*` | Wide | The owner's "Hand over…" dialog of an own calendar: what changes hands, the people within reach under the search, one chosen, Offer. Since 0.32.0. |
| `calendar-account-calendars-wide-*` | Wide | Calendar, "Calendars of this account…" of the Work account: a calendar in UniHub, a read-only one that has not synced yet, one taken out, "New calendar at the calendar server" and "Deleting a calendar is done at the calendar server." Since 0.40.21. |
| `calendar-colour-wide-*` | Wide | The settings of a Microsoft 365 calendar: Outlook's nine colours with the colour Microsoft shows first, ticked, and the sentence under them. Since 0.40.21. |
| `server-calendars-wide-*` | Wide | Admin → Calendars as the owner: organisation and group calendars (one archived), the calendars people share by name and numbers, a deleted one with Restore. Since 0.32.0. |
| `person-leaving-calendars-wide-*` | Wide | Deactivate for a person who shares two calendars: each with its shares and events and "Leave it as it is" chosen. Since 0.32.0. |
| `chat-wide-*`, `chat-earlier-wide-*` | Wide | Chat with the fixed engine (`src/test/chat-mock-engine.ts`; this runner's build hands it out in place of the real one): the chats beside the open one. At its newest messages: "Saving the change…", a change that was not saved and a message that was not sent with "Try again", "Read", "Delivered", "Sent" and "Sending…". Scrolled to its first: the day labels, a reply with its quote, "edited", "Message deleted", "<name> added a device", a message that could not be read and a link. Since 0.33.0. Since 0.35.0 the handset "Call" in the header of a chat between two people. |
| `chat-list-phone-*`, `chat-thread-phone-*` | Phone | The list with the unread count in the row and in the bottom bar, a long name and the rows of people who cannot be written to; the open chat over the whole screen with its menu buttons. Since 0.33.0. Since 0.35.0 the handset "Call" in the open chat's header. |
| `chat-group-wide-*`, `chat-group-phone-*` | Wide, Phone | A group chat with the fixed engine: the people icon and "6 people" in its header with People and the notification bell; each sender's initials and name over their first message, a former colleague's name with "former colleague", "<name> left the chat" and "<name> joined the chat", a mention in the accent and the reader's own on the accent with the message outlined, and "Read by 3 of 3" and "Read by 2 of 3" under own messages. The list beside it (Wide) has the group rows with the people icon. Since 0.34.0. |
| `chat-people-wide-*`, `chat-people-phone-*` | Wide, Phone | The people of that chat as its manager sees them: Name with Rename, Add people, each person with initials, the online dot, "(you)", "Manager" or the server's reason they are not in it yet ("has not set up Chat yet", "is not signed in to Chat on any device", deactivated), Remove, and Leave chat. Since 0.34.0; the reasons of 0.35.0. |
| `chat-files-wide-*`, `chat-files-phone-*` | Wide, Phone | Files in a chat with the fixed engine: a picture by its preview with its text, a PDF and another file as rows with Save, a voice message with its play button and length, and an own file on its way with its bar, "40% sent" and "Sending…" with Cancel; the paperclip and the microphone left of the field. Since 0.34.0. Since 0.35.0 the handset "Call" in the header. |
| `chat-recorder-wide-*`, `chat-recorder-phone-*` | Wide, Phone | The same chat while a voice message is recorded (a silent microphone, the fixed clock at 0:00): the bin, the red dot, the time "of 10:00 at most" and Send in the field's place. Since 0.34.0. Since 0.35.0 the handset "Call" in the header. |
| `chat-search-wide-*`, `chat-search-phone-*` | Wide, Phone | "plan" in the search field: the chat found by its name, then the messages with the chat, the day, the sender and the line with the match marked, and the sentence that search looks only through this device. Wide: beside an open group chat; Phone: the list. Since 0.34.0. |
| `chat-passphrase-choose-wide-*`, `chat-passphrase-choose-phone-*` | Wide, Phone | Chat at its first open, with the fixed engine waiting for a passphrase: the passphrase typed (its hint reads "Strong."), the repeat empty, the warning about a lost device, why it is not the sign-in password, and the greyed "Set passphrase and open Chat". Since 0.33.0; since 0.35.0 it says that colleagues can write once the passphrase is chosen. |
| `chat-passphrase-enter-wide-*`, `chat-passphrase-enter-phone-*` | Wide, Phone | Chat on a device that is in Chat without the history: "Enter your chat passphrase", "Get my earlier messages" and "Not now", then what to do when it is forgotten with "Start a new key…". Since 0.33.0. |
| `chat-passphrase-upgrade-wide-*`, `chat-passphrase-upgrade-phone-*` | Wide, Phone | Chat after the update, on a device that holds the history, while the person's key is still the earlier kind: "Chat's encryption is being strengthened", that any device will do and the other devices then ask once more, "Finish and open Chat" without "Not now", and "I forgot it…". Since 0.40.14. |
| `settings-chat-wide-*`, `settings-chat-phone-*` | Wide, Phone | Settings → Chat on a device that holds the history: presence, read receipts and what a notification shows, "Set a new passphrase…", and what the encryption protects. Since 0.33.0; since 0.34.0 also "Messages and files": how long the person's messages are kept and the largest file they can send. Since 0.35.0 the paragraph on the two ways a new device is let in follows the passphrase row, below the picture's fold on Wide. Since 0.35.0 also "Calls". Since 0.40.14 a notification shows "Who it is from" and never a message's text, and "What the encryption protects" names the two methods (below the fold on Wide). |
| `chat-waiting-wide-*`, `chat-waiting-phone-*` | Wide, Phone | Chat on a device that is not in Chat yet, with the fixed engine waiting: the grey dot on Chat's entry, "Not now" in the header, the passphrase with "Let this device in", "Or approve on another device" with the person's two devices in Chat and "Ask for approval", and "Forgot it?" naming those devices as what stands in the way of a new key. Since 0.35.0. |
| `chat-waiting-code-wide-*`, `chat-waiting-code-phone-*` | Wide, Phone | The same screen with a request open: the code "481 516 234" (nine digits in three groups since 0.40.14), the sentence to compare it, "Ask again" and "The code works for 9 more minutes." Since 0.35.0. |
| `chat-waiting-alone-wide-*`, `chat-waiting-alone-phone-*` | Wide, Phone | The same screen for a person with no other device in Chat: no device can approve, and "Start a new key…" is offered. Since 0.35.0. |
| `chat-approval-wide-*`, `chat-approval-phone-*` | Wide, Phone | "A device asks to join your chats" over the chat list: the device's name, "Signed in 3 minutes ago. Asked just now.", the warning that the name comes from that device, the code, "This was not me" and "Approve". Since 0.35.0; since 0.40.14 the nine-digit code on a line of its own above the buttons. |
| `call-ringing-wide-*`, `call-ringing-phone-*` | Wide, Phone | "Blair Example is calling" over the chat list, with a fixed call in place of a real one: the initials in their ring, "Voice call", "Decline" and "Answer". Since 0.35.0. |
| `call-calling-wide-*`, `call-calling-phone-*` | Wide, Phone | The call's screen while it rings on the other side: "Calling…", "Mute", "Hang up", "Open chat" and "Hide". Since 0.35.0. |
| `call-active-wide-*`, `call-active-phone-*` | Wide, Phone | The same screen three minutes into the call: the time "3:07". Since 0.35.0; "Through UniHub" under the time since 0.35.1. |
| `call-reconnecting-wide-*`, `call-reconnecting-phone-*` | Wide, Phone | The same screen with the connection broken and the microphone off: "Reconnecting…", the greyed time, "Your microphone is off." and "Mute" pressed. Since 0.35.0. |
| `call-ended-wide-*`, `call-ended-phone-*` | Wide, Phone | A call that was answered and could not go through UniHub either: "The call could not go through UniHub: the reverse proxy in front of it does not pass WebSockets. An administrator can switch on WebSocket support there.", "Close" and "Open chat". Since 0.35.0; the reverse proxy's words since 0.35.1. |
| `call-page-phone-*` | Phone | `/call` with a call ringing: the call alone on the page, without the shell. Since 0.35.0. |
| `chat-calls-wide-*`, `chat-calls-phone-*` | Wide, Phone | A chat with one message and five calls: "Voice call, 5 min", "Call declined" and "No answer" on the caller's own side, "Call failed" and a red "Missed call" on the other, each with who called, the time and "Call back"; the handset in the chat's header. Since 0.35.0. |
| `call-group-ringing-wide-*`, `call-group-ringing-phone-*` | Wide, Phone | A group chat's call ringing: "Blair Example is calling", who started it, with "Voice call in Warehouse planning" under it. Since 0.36.0. |
| `call-group-2-*`, `call-group-5-*`, `call-group-8-*` (Wide and Phone each) | Wide, Phone | The screen of a group chat's call with two, five and eight people: the people as initials with names above the chat's name and the time, a ring around who speaks, a crossed microphone on who is muted, "ringing…" under the two still rung and "Your microphone is off." (five), a long name cut after two lines, "Leave" and "Mute". Since 0.36.0. |
| `chat-call-bar-wide-*`, `chat-call-bar-phone-*`, `chat-call-bar-full-wide-*`, `chat-call-bar-full-phone-*` | Wide, Phone | A group chat while its call goes on without the person: the bar "Call going on", "3 people are in it." and "Join" over the chat's earlier calls ("Voice call, 4 people, 12 min", "No answer", "Missed call", each with "Call back"), the handset in the chat list; and the same with a full call: "The call is full: 8 people are in it.", "Join", the header's handset and "Call back" greyed. Since 0.36.0. |
| `server-settings-wide-*`, `server-settings-phone-*` | Wide, Phone | Server settings as the owner, with a reverse proxy that does not pass WebSockets: sign-up "Anyone, with approval", then Calls with "Calls between networks: blocked by the reverse proxy", its sentence and "What the reverse proxy needs", and "Relay for calls: removed" with what to remove, as on an installation that still sets a variable of the removed relay. Since 0.35.1; the relay row since 0.36.0; since 0.38.0 "Mail providers": Microsoft 365, "Set up. 3 connected mailboxes." and Open; since 0.38.1 below it Google, "Set up. 2 connected mailboxes." and Open; since 0.39.0 "Mail from UniHub": Server mail, "Set up. UniHub sends as unihub@example.com." and Open; since 0.39.2 "Mail security": S/MIME certificates and Open. "Chat encryption" (0.40.14) follows Calls, below both pictures' fold. |
| `admin-microsoft-wide-*` | Wide | Server settings › Microsoft 365 with a saved registration and 3 connected mailboxes: what it is for with the link to the steps at Microsoft, the redirect address with Copy, then the client ID (with how many mailboxes another one makes sign in again), the tenant ID, the secret as "Saved", its expiry date and "Who may sign in" at "This organisation only" (Save and the Status section with Test follow below the picture's fold). Since 0.38.0; since 0.38.1 the line "Experimental: this connection has not been tested against a real Microsoft organisation yet." under the introduction. |
| `admin-google-wide-*` | Wide | Server settings › Google with a saved OAuth client and 2 connected mailboxes: what it is for with the link to the steps at Google, "Who can connect" with Internal, "External, in production", Personal and "External, in testing" in warning colour ("Do not use it: Google ends every sign-in after 7 days."), the redirect address with Copy, then the section "OAuth client" (the client ID, the secret and Status follow below the picture's fold). Since 0.38.1. |
| `admin-server-mail-wide-*` | Wide | Server settings › Server mail, set up, as the owner: what it is for, then the mail server (host, TLS, port, user name and the password as "Saved"), what the mails say (sender address, the organisation's name and UniHub's address in the links) with Save, and Status with "Send a test mail" (Remove follows below the picture's fold). Since 0.39.0. |
| `reset-password-phone-*` | Phone | The page of a "Forgot password?" link: the mark, whose password it sets and that every device is signed out, New password twice with the shortest length, and "Change password". Since 0.39.0. |
| `mail-microsoft-add-wide-*` | Wide | Mail, Add mail account with "Microsoft 365 (sign in with Microsoft)" chosen: in place of the address, password and server fields the sentence on signing in at Microsoft, then the display name "As at Microsoft, if left empty", "Sync the calendar too" for the Microsoft 365 calendars and the two mail modes ("Sign in with Microsoft" follows below the fold). Since 0.38.0; since 0.38.1 the experimental line under the sentence on signing in. |
| `mail-google-add-wide-*` | Wide | Mail, Add mail account with "Gmail (sign in with Google)" chosen: in place of the address, password and server fields the sentence on signing in at Google with "Leave what Google asks about ticked: mail, and the calendar if you want it here.", the display name, "Sync the calendar too" for the Google calendars with the link calendar.google.com/calendar/syncselect for shared ones, and the two mail modes ("Sign in with Google" follows below the fold). Since 0.38.1. |
| `mail-exchange-add-wide-*` | Wide | Mail, Add mail account with "Exchange (on-premises)" chosen and the IMAP server `mail.northwind.example` typed, scrolled to the calendar choice: the display name, username and password fields, "Sync the calendar too" ticked for "Your Exchange calendars, with the mailbox's name and password.", the field "Exchange address" with the example `https://mail.northwind.example/EWS/Exchange.asmx` (not filled in), the sentence that the name and password are sent only to this address, the experimental line, then the IMAP server and port. Since 0.38.2. |
| `mail-microsoft-sign-in-again-phone-*` | Phone | A Microsoft 365 mailbox whose sign-in Microsoft ended, opened from its notice (`/mail?account=…`): the provider greyed out, the mailbox, that it waits with its mail kept, which account to sign in as, "Sign in again", and its two calendars paused with it ("Server: Microsoft 365 (with the mailbox's sign-in)"). Since 0.38.0; since 0.38.1 the experimental line under "Sign in again". |
| `mail-google-account-phone-*` | Phone | A connected Google mailbox, opened at `/mail?account=…`: the provider "Gmail (sign in with Google)" greyed out, the mailbox's address, the display name, its Calendar on with the note on shared calendars and calendar.google.com/calendar/syncselect, "Synced 10 minutes ago", "Server: Google (with the mailbox's sign-in)", its two calendars with 87 events and Sync now, then the mail modes. Since 0.38.1. |
| `mail-exchange-account-phone-*` | Phone | An Exchange mailbox, opened at `/mail?account=…` and scrolled to its Calendar section: on, "Synced 10 minutes ago", "Server: mail.northwind.example (entered address)", its calendars Calendar, Team and a colleague's with 64 events, the Exchange address, the experimental line, Sync now and "Use this address" greyed out, then "Calendars of colleagues": one found ("Calendar · read-only") and one that "appears with the next sync", each with Remove, the address field with Add, and the IMAP and SMTP servers below. Since 0.38.2. |
| `admin-smime-wide-*`, `admin-smime-phone-*` | Wide, Phone | Server settings › S/MIME certificates as the owner after seven files were installed. Wide: the server's OpenSSL, "Organisation mail servers" with one host and Save, the file chooser, "Password for all files", the tick "Sign new messages by default on these accounts" and, since 0.39.3, "Also install expired certificates". Phone: the result, one row per file: renewed, installed for one account and refused for an administrator's, a wrong password with its field and "Try again", two files whose accounts wait, with a long file name and a long address. Since 0.39.2. |
| `admin-smime-confirm-wide-*`, `admin-smime-confirm-phone-*` | Wide, Phone | The same page at "Address not confirmed". Wide: five accounts of two files with person and file, login, Email Address, mail server and result; "Select all" in its mixed state, "4 of 5 selected", "Install for selected"; a login that is not the certificate's address and a server that is not listed say so under the value. Phone: after "Install for selected", the rows stacked with each value's name: installed ones without a checkbox, one still waiting with its checkbox. Since 0.39.2. |
| `admin-smime-installed-wide-*` | Wide | The same page at "Installed certificates": the filter with "Expired (1)" and "Replaced (1)", "Select all" in its mixed state, "2 of 6 selected" and "Remove selected"; an expired certificate in the destructive colour, one that expires within 30 days in the warning colour, one marked Replaced, one a person installed, one whose issuer the server does not know; then "Trusted issuers". Since 0.39.2. |
| `settings-mail-signing-wide-*` | Wide | Settings › Mail at "Signing and encryption (S/MIME)" (the title since 0.39.3): the Work account with an administrator's certificate (Remove greyed out, "An administrator removes it.") and one of the person's own that expires soon, "Sign new messages by default" on; the Home account without a certificate; "Add certificate" on both. Since 0.39.2. |
| `mail-signed-wide-*`, `mail-signed-phone-*` | Wide, Phone | The long-subject message as a signed one, its badge pressed. Wide: "Signed" in the success colour with the sentence, who signed, the issuer and "Valid until". Phone: "Signed, sender not confirmed" muted, naming the issuer the server does not know. Since 0.39.2. |
| `mail-move-sheet-phone-*` | Phone | Mail, "Re: Design review" ticked, Move: the "Move to" sheet with the folders, the open one marked, "Snooze until…" and Trash. Since 0.40.3. |
| `mail-subfolders-phone-*` | Phone | The same folders in the phone's sheet, scrolled to its end: each twist with a finger's room at the row's left edge, the pins always shown. Since 0.40.22. |
| `mail-folder-onto-phone-*` | Phone | The folders sheet with Receipts held by a finger over the middle of "Garden club", which takes the ring. Since 0.40.23. |
| `mail-folder-move-phone-*` | Phone | Manage folders with Move open on "Clients › Birchwood": the chooser on a line of its own under the name, Move and Cancel beside the name. Since 0.40.23. |
| `mail-swipe-delete-phone-*` | Phone | Mail, a finger on "Garden club meeting moved to Saturday" moved 160 px to the right and not lifted: the row past its threshold over the red Delete band. Since 0.40.3. |
| `settings-mail-swipe-phone-*` | Phone | Settings › Mail at Swipe: Swipe left and Swipe right with their choices. Since 0.40.3. |
| `mail-task-assigned-phone-*` | Phone | The message from Alan Turing, Add task, "Assigned to" Blair Example: the email's task form. Since 0.40.3. |
| `calendar-updating-phone-*` | Phone | Calendar moved to a month not shown before while its events do not come: the month's grid, and the line along the lower edge of the header (still, as the runner asks for reduced motion). |
| `todo-not-updated-wide-*` | Wide | ToDo after that request failed: the list, and above it "Could not update. Showing the list from 09:30." with "Try again". Since 0.40.5. |
| `composer-security-wide-*` | Wide | New message from an account that signs by default: the Security button at the end of the toolbar row in its signed state, its popover open with "Sign this message" switched on and, since 0.39.3, "Encrypt this message" off under it. Since 0.39.2. |
| `composer-encrypt-wide-*` | Wide | The same message with three recipients and "Encrypt this message" switched on: the button as a warning sign, "Sign this message" on and greyed out, "No certificate to encrypt for" with two addresses, one of them "(expired)", and "Send signed, not encrypted". Since 0.39.3. |
| `mail-encrypted-wide-*` | Wide | The long-subject message as an encrypted one that was signed inside: the lock with "Encrypted" beside "Signed", the badge pressed, and the small lock on its row in the list. Since 0.39.3. |
| `mail-encrypted-locked-phone-*`, `mail-encrypted-unsigned-phone-*` | Phone | The same message as one that no installed certificate opens: the lock, the sentence and the link "Certificates in Settings". And as one opened without a signature inside, in its original appearance: the lock, the warning line, and "Remote images stay blocked" with no button. Since 0.39.3. |
| `chat-retention-dialog-wide-*`, `chat-retention-dialog-phone-*` | Wide, Phone | Admin → Policies as the owner: "Delete chat messages after" changed from Never to 30 days and "Save changes…" pressed: the server's count, what follows, "Type DELETE to confirm" with the focus, the password, and "Save changes" in red, greyed out. Since 0.34.0. Since 0.35.0 the Chat group has the row "Calls". |
| `chat-retention-pending-wide-*`, `chat-retention-pending-phone-*` | Wide, Phone | The Chat group of Admin → Policies with 30 days set and three chats in their 24 hours: the note under the rule with the server's date and "Apply now…", then "Largest file in a chat" and "Who members may add to a group chat". Since 0.34.0. Since 0.35.0 the Chat group has the row "Calls". |
| `admin-security-review-wide-*`, `admin-security-review-phone-*` | Wide, Phone | Admin → Security as the owner, at Review: the tabs, "Acknowledge all (3)", four flagged items (a new device with Fine and End it, failed sign-ins from one network, a sign-in after failed attempts, two-factor authentication turned off on an administrator's account, the first three with the dot of an item not acknowledged yet) and two reviewed ones; on Wide the Admin list with Security and Logs and the line of what waits. Since 0.41.0. |
| `admin-logs-activity-wide-*`, `admin-logs-activity-phone-*` | Wide, Phone | Admin → Logs at Activity: the switch and "Keep entries for", the filters by person, module and source with the item number, and the entries as a table on Wide (a move with its folders, a mail rule's and the mail server's changes, a settings entry with its keys and values) and as blocks on Phone. Since 0.41.0. |
| `settings-sign-ins-wide-*`, `settings-sign-ins-phone-*` | Wide, Phone | Settings → Security and devices from Recent sign-ins on: this device, a sign-in on a new device from a new network with "That wasn't me", a failed attempt, and Your activity with the notice, its info button and the person's entries. Since 0.41.0. |
| `admin-backups-key-wide-*`, `admin-backups-key-phone-*` | Wide, Phone | Admin → Backups with a key the server made and never showed: the "Save the backup key" card at the top, in the warning tone, with "Show the key…". Since 0.42.0. |
| `admin-backups-wide-*`, `admin-backups-phone-*` | Wide, Phone | Admin → Backups once the key is saved: Status, What a backup holds with "Include synced mail", Schedule, Folder and key, the kept backups with Download… and one marked "Needs the earlier key", and Restore. Since 0.42.0. |
| `settings-export-wide-*`, `settings-export-phone-*` | Wide, Phone | Settings → Export my data: the section chips, the providers' copies tick off, Create export, and an export being made ("Collecting 35%") with Stop. Since 0.42.0. |
| `first-run-wide-*`, `first-run-phone-*` | Wide, Phone | A new installation's first-run page in the Auth page's card: Start with an empty installation, and Restore from a backup with three backups (one from a newer UniHub, not selectable), the key and the password fields and "Restore and restart". Since 0.42.0. |

**Behaviour checks.** These run against the same build and the same data.

| Decision / scenario | Check |
| --- | --- |
| P-07, T-01 | ToDo shows Overdue, Today, Later and No date, every title, the description, the source email with its attachment name and every subtask. No row control except its menu has `aria-expanded`. Rows stay inside the page body's visible width, and the body does not scroll sideways (Wide and Phone). |
| P-07, T-04 (partial) | Recordings rows show title, description, tags and chords; the chords use JetBrains Mono. Nothing folds and nothing is cut off (Phone). |
| P-70, N-01, N-03, N-04 (partial) | Wide Mail: the lists stand in the sidebar under the last page. "Fold sidebar" removes them, keeps focus on the fold button (now "Unfold sidebar") and leaves a column under 100 px. The fold survives a reload and holds on Contacts, whose lists are not shown either. The pill in the title opens the lists as a sheet and Escape returns focus to it. Unfolding brings the lists back, keeps focus on the fold button and stores `unihub:sidebar:folded` as false. |
| P-11, P-70 | 1440 px wide, coarse pointer: the sidebar's entries and Mail's lists in it are at least 44 px high and no two tap areas overlap. Phone: the bottom bar has five targets of at least 44 px that do not overlap. |
| N-07 | A short phone (412 × 560) on Recordings and on Mail's conversation view with a second page, and a wide window on Mail: scrolled to the end of the list, no control of the last row (Mail's "Next" among them) lies under the floating action. |
| P-12, N-05 | Wide Mail: 50 Tab presses cover the sidebar with Mail's lists, then the page's header, then its body, in that order. Every stop shows a focus ring (outline or ring shadow) and is on screen. Ctrl+K opens search with its input focused, Escape closes it, and Tab continues afterwards. |
| P-02, A-01 | With the app script held back, the first paint is already black (default) or the stored Light colour, even when the OS prefers the other mode. After start-up, `theme-color` equals the page colour. Settings switches Light (kept after reload), System (follows a live OS change both ways) and Dark (kept after reload against a light OS). |
| P-11, M-10, T-02 | Phone, coarse pointer (asserted). On ToDo, the Mail list, the composer, Recordings, the Contacts list and detail, the contact editor, the merge review, Settings → Mail, Export my data and Bin: every control in view has a tap area of at least 40 px, counting its `tap-area` pseudo-element. No two neighbouring tap areas overlap; edges that touch along one CSS pixel or less count as touching, and the part of a tap area under the fixed bottom bar does not count (the person sees and taps the bar there). Every control is reachable by hit-testing once scrolled into view, so nothing stays under the bottom bar. Since 0.30.0 also Admin → People, a person's page, a group with its Add people dialog (as an administrator) and the two-factor reminder bar. Since 0.31.0 also a shared book with its bin and share dialog, Company and one of its entries, and Admin → Shared books. Since 0.32.0 also the Calendar panel with the calendars others share, a calendar's settings and share dialog and an event as a contributor reads it (the dialogs only: the month's day buttons are a known gap of the Calendar page); an offered calendar in the panel, the hand-over dialog, a new event's custom repeat, and Admin → Calendars with a calendar's menu. Since 0.33.0 also the Chat list and an open chat (the chat alone: it lies over the page and its bottom bar), the chat passphrase prompt with its new-key dialog, and Settings → Chat. Since 0.34.0 also a group chat, its people panel and the new group chat dialog, a chat with files and two more waiting to be sent, the voice recorder and the search results. Since 0.39.1 also a list's board, a project's board by person, Assigned to me, a list with tasks given to people and the assignee picker's sheet. Since 0.40.0 also Settings' list with what waits, and a person's overview and its Groups and rules tab. |
| H-06 | 412 × 560, as with the keyboard open: after typing two lines in a chat, its Back link, the field, Send and the newest message are on screen, the message above the field. |
| H-26, H-27 | Phone: "A device asks to join your chats" opens with the focus on the dialog and on no button; its controls, those of "The request was removed" and those of the waiting screen with a code have a tap area of at least 40 px and none overlap. |
| P-15, P-26, B-11 | 412 × 560 and 450 × 600, as with the keyboard open in the Android app: the composer fills the screen from the very top, and after typing one line in a new message at least 240 px of the message editor is on screen, counting every clipping box around it and the toolbar pinned above the button bar, with the typed line in view. The header rows scroll away above the message when it gets focus; at full height the layout is the approved picture. |

Every test also fails on an uncaught page error, on an `/api` request that has
no fixture, and on any request outside the loopback app and the intercepted
font hosts.

### Known defects in the pinned code

The checks found two violations in the pinned code and one more in 0.32.0. The remaining ones are listed
in `tools/ui-regression/support/known-defects.ts` and matched exactly. A check
fails on any new violation, and it also fails once a listed violation stops
occurring. The fix then removes the entry and re-approves the affected pictures
in the same change.

- **UIR-1 (P-07), fixed 2026-10-19.** A ToDo task row with a long source-email
  subject was wider than its list: cut off on Phone, past the row divider on
  Wide. The `todo-*` pictures were re-approved with the fix. The phone checks
  also require that `/todo`, `/mail`, `/recordings` and the appearance settings
  keep the layout at the screen width: the page allows pinch zoom, and any
  wider content (also a hidden label) lets a phone's browser widen the layout
  so the bottom bar leaves the screen.
- **UIR-2 (P-11), fixed in 0.40.0.** Recording tag buttons stayed 20 px tall
  on touch screens, with no 44 px tap area. They are 40 px high on touch
  screens now; the Recordings check expects no violation.
- **UIR-3 (P-11).** In the Calendar panel the plain checkbox of a calendar row
  measures 16 px, with no tap area of its own; the label around it makes the
  whole row (44 px on touch screens since 0.32.0) the target. Waived only for
  the panel's check. The Calendar page's month day buttons (36 px with a
  44 px tap area on touch screens since 0.40.0) and the reminder rows of the
  event dialog (44 px high since 0.40.0) are not opened by the checks yet.

The light pre-paint colour in `public/theme-init.js` (`#f5f7fa`) differs by one channel
step from the stylesheet's Light Default page colour (`rgb(246, 247, 248)`).
That is not a visible flash, so the check holds the mode, not the exact value.

## Fixed conditions

| Condition | Value |
| --- | --- |
| Viewports | Wide 1440 × 900, fine pointer. Low 960 × 540, fine pointer (Calendar's week only). Phone 412 × 915, `isMobile` and touch, so `(pointer: coarse)` matches. Both at device scale factor 1. |
| Themes | Dark Default and Light Default, with the OS preference set to match. Accent blue. |
| Clock | `Date` fixed at 2026-06-15 09:30 UTC (a Monday). Time zone UTC, account time zone UTC, locale en-GB. |
| Motion | `prefers-reduced-motion: reduce`. Playwright disables CSS animations and transitions and hides the caret for each capture. Nothing is hovered. |
| Fonts | The app bundles Inter and JetBrains Mono (Fontsource, `src/main.tsx`) and serves them from its own origin, so nothing leaves the machine. Fallback fonts come from an isolated fontconfig that only knows the same files. Inter must be loaded before any capture. |
| Settling | The page has made no API request for 300 ms, no font is loading and nothing is `aria-busy`. A capture also has to be identical on two consecutive frames. |
| Service workers | Blocked, so every request goes through the test's interception. |

## Isolation and data

- The frontend is built from the working tree into
  `tools/ui-regression/.build/dist`, using an empty env directory with every
  `VITE_*` variable removed. A developer's `.env.local` therefore cannot point
  the bundle at a real server. The build also re-emits the classic workers into
  the git-ignored `/.worker-dist`, which `npm run dev` and `npm run build` do
  too.
- A server inside the test process serves the build on `127.0.0.1` on a random
  free port and shuts down at teardown, along with the browser that Playwright
  owns. It holds `/api/events` open without sending events and answers every
  other `/api` path with 599.
- Inside the browser, `/api` is answered by `tools/ui-regression/support/fixtures.ts`.
  Its shapes follow the frontend's API types and the offline snapshot reader
  (`src/lib/offline.ts`). An unknown route gets 501 and fails the test, so a new
  request in the product shows up as a fixture to add. Requests to any other
  origin are refused and fail the test.
- The data is synthetic: two mail accounts, six messages including one over-long
  subject with an attachment, four tasks including one with a description,
  source email and subtasks, three recordings with tags and chords, and seven
  contacts (one with every kind of field, two duplicate groups). Names are made up and addresses use `example.com`, `.net` and `.org`.
  Each test gets a fresh copy, so a message read in one test is unread in the
  next.
  The team-task screens answer the calendar list and the tasks with one more
  list, shared by the synthetic person, whose tasks and subtasks are given to
  colleagues (`teamTasks` in `support/test.ts`).

## Commands

Requirements: Node.js 26 or newer and the root frontend dependencies (`npm ci`
in the repository root). The browser download comes from Playwright's official
CDN, and the npm packages from registry.npmjs.org, pinned by
`tools/ui-regression/package-lock.json`.

```sh
cd tools/ui-regression
npm ci                       # pinned Playwright and fonts, separate from the app's lockfile
npm run browsers             # Chromium headless shell into tools/ui-regression/.browsers
npm run verify               # build the current frontend, run all checks
npm run verify -- -g "todo"  # a subset (Playwright's grep); skips the orphaned-baseline check
npm run typecheck            # the runner's own TypeScript, with the root compiler
```

From the repository root, the same commands work as
`npm --prefix tools/ui-regression ci`, `… run browsers` and `… run verify`.

`verify` fails, and never passes or writes a picture, when any of these holds:

- Node.js, the test dependencies, the root dependencies or the pinned browser is
  missing.
- `baselines/manifest.json` is missing.
- The render identity (browser, Playwright, platform, fonts, flags) differs from
  the approved one.
- A picture's hash differs from the manifest, for example after a raw
  `npx playwright test -u`.
- A picture is missing, unlisted, or no longer compared by any test (full runs
  only).
- The baseline files or manifest change during verification.
- Any check fails.

Only `-g`/`--grep`, `--repeat-each` and `--workers` are accepted as verify
options. Flags that bypass snapshots, change snapshots or select another
configuration are refused before a browser starts.

After a failure, `tools/ui-regression/report/index.html` shows the expected,
actual and diff pictures, and `test-results/` keeps a trace per failed test
(`npx playwright show-trace <file>`).

The image workflow runs this required check before building and publishing:

```sh
npm ci
npm --prefix tools/ui-regression ci
npm --prefix tools/ui-regression run browsers -- --with-deps
npm --prefix tools/ui-regression run verify
# on failure, upload tools/ui-regression/report and tools/ui-regression/test-results
```

The baselines were captured on a linux-x64 workstation, not on a CI runner. The
pinned browser, the isolated fonts and the flags above are meant to make
another linux-x64 host render the same pixels, but no second host has been
tried. If the first CI run differs, it fails. The remedy is an approved
`--update` from the CI environment, not a tolerance.

## Changing a baseline

Approval policy is in [UI_ACCEPTANCE.md](UI_ACCEPTANCE.md#baselines-and-approval).
In practice:

1. Run `npm run verify`. A changed screen fails. Open the report and decide
   whether the change is a defect (fix it) or an intended change.
2. For an intended change, run
   `npm run update -- --reason "<what changed, decision or CHANGELOG entry>"`.
   An update runs the whole suite. It writes only the pictures that differ and
   deletes pictures no test uses. It records the reason, source commit, render
   identity and the added, changed and removed names in `manifest.json`. If any
   check fails, nothing is approved and the manifest stays unchanged.
3. Review every listed picture in the pull request diff before merging, record
   the change in CHANGELOG.md under the release, and update
   PROJECT-PREFERENCES.md if a pinned decision changed. Regenerating pictures in
   bulk to make the check pass is not approval.

Adding a reference screen follows the same route: add the test with
`expectBaseline(page, '<name>.png')` in `tests/reference-screens.spec.ts`, then
run an approved update. UI_ACCEPTANCE asks for a new screen only when a decision
depends on it.

## Not covered

- Laptop (1100 × 800) and Tablet (900 × 1200) viewports, and real phone pixel
  densities. Phone pictures are taken at scale factor 1.
- Looks other than Default, accents other than blue, and the System mode in a
  picture. System is covered as behaviour only.
- Real devices, the Android app (A-04), the built container, production data
  and real providers. Headless Chromium on Linux with an emulated coarse
  pointer is browser evidence, not device evidence.
- Scenarios M-01 to M-09, N-01, N-02, N-06, T-03, T-05, A-02, A-03, A-05, C-01
  and C-02 of UI_ACCEPTANCE, apart from what the pictures happen to show.
  C-02/M-08 (the reader over the peek on phones) remains open.
- Fixture drift. The fixtures follow the frontend's types, not the live API, so
  a server response change that the frontend also absorbs will not show up here.
