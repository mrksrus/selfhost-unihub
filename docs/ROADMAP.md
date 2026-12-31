# Road to 1.0

This is the plan from UniHub 0.23 to 1.0: what 1.0 contains, the versions on
the way and the rules that keep the scope fixed. It has no dates. A version is
released when it is ready and has been tested. The [changelog](../CHANGELOG.md)
shows what has shipped.

The plan may still change, but only under the rules below. Details that are
still open are decided when that version starts.

## What 1.0 is

**UniHub 1.0 is a self-hosted workplace and communication system for one
organisation.** It covers mail, contacts, calendar, ToDo and recordings, plus
end-to-end encrypted chats and internal voice calls, on the web, Android
and iPhone. The organisation's administrators run it, it is secure enough for
company data, and it can be recovered after a failure. It works just as well
for one person or a family.

1.0 promises, and every 1.x release keeps:

- **Data survives upgrades.** Every 1.x release upgrades from every earlier
  1.x release and from the last 0.x release.
- **Stable formats.** The backup format, the Android protocol and the settings
  and policy keys stay compatible for the whole 1.x line.
- **The Android app and the server stay compatible** within a published
  support window.
- **Administrators control the organisation:** users, groups, roles,
  policies, the security log, the Activity log and devices. Data-safety policies let them make
  sure users cannot delete or lose data the organisation needs.
- **AI access stays under control:** an outside AI assistant can reach a
  person's mail, contacts, calendar, ToDo and recordings, and an
  administrator's view of the server, only as far as the administrator and
  the person allow, only with two-factor sign-in, and never chat in any
  form.
- **A documented security baseline and threat model**, with no "ALPHA" label
  left on anything an organisation relies on.

**Not in 1.0:** calls to ordinary phone numbers, video calls and screen
sharing, communication between
UniHub servers, an AI model inside UniHub and new Music features.

## Scope rules

1. **This page lists the whole 1.0 scope.** An idea that is not listed goes to
   the [parking lot](#parking-lot) by default, however small it seems.
2. **Swap, don't add.** Putting something new into a version means naming what
   leaves it, or moving 1.0 on purpose. Only the maintainer decides this.
3. **A version's list closes when its development starts.** Ideas that come up
   while building it go to a later version or the parking lot.
4. **Bugs are not scope.** A fix to something that already exists can ship in
   a patch release at any time. A patch never carries a feature.
5. **Music stays as it is.** It gets no new features before 1.0, and
   administrators can switch it off for their organisation.

## Release rhythm

- **One theme per minor version.** `0.N.0` delivers the theme. A test window
  follows on real phones, a live server and with several people. Fixes ship
  as `0.N.1`, `0.N.2` and so on, and contain fixes only. The exceptions are
  0.38, whose theme, accounts at other providers, arrives in steps (0.38.0
  Microsoft 365, 0.38.1 Google, 0.38.2 Exchange on-premises); 0.39, the
  parking-lot items the maintainer picked, one per release; and 0.40, whose
  look is followed by a cleanup, moving things, faster pages, a security
  check and post-quantum chat and calls. Those releases carry features.
- **A version is released when its automated checks pass:** review, the
  release contract, lint, the end-to-end suite (web and the Android app in an
  emulator) and CI. Checks only people can do, on real phones, a live server
  and with several people, follow in its test window; a failure there becomes
  a patch.
- **One number per theme.** If a theme turns out too big, its second half
  takes the next number and the later versions move up one.
- **Every release follows the [release contract](RELEASE_CONTRACT.md):** CI
  gates, a container smoke test, and a backup restored into a fresh
  installation.
- **Release candidates** are tagged `1.0.0-rc.N` and are never published as
  `latest`.

## Versions

| Version | Theme | Main contents |
| --- | --- | --- |
| 0.23.x | Hardening | Released. Patch releases carry the fixes found in review and testing. |
| 0.24.0 | Notifications, settings and mail essentials | Per-account folder filter for notifications ("notify except selected", Junk excluded by default, or "only selected"); how much a notification shows (sender and subject, sender only, or nothing); notifications per calendar; a typed settings registry that later admin policies build on; a signature per mail account, the week start and the default event reminder; mail essentials: reply all, formatted or plain-text compose, a default reading format, conversations, preview lines, templates, snooze and scheduled send, each optional compose feature switched on in Settings before it adds a button. |
| 0.25.0 | Mail on the phone | A phone composer modelled on Apple Mail (compact header, recipient chips, a body that stays above the keyboard); keyboard handling in the Android app and PWA; attachments: open with another app, save and share on Android; removing a mail account together with its mail in one step; an option to keep snoozed messages visible in their folder; an automated Android check against a real server. |
| 0.26.0 | Contacts | Contacts follow the vCard standard: any number of labelled emails, phone numbers and addresses, birthday, organisation, photo and every other vCard 4.0 field, kept intact on export; import and export of vCard 4.0, 3.0 and 2.1 and Google and Outlook CSV; photos resized by the server; duplicate detection by name as well as email and phone, with a reason for each match; side-by-side merge review that keeps every value, can be undone, and lets you mark contacts as "not the same person"; a written contacts input contract. |
| 0.27.0 | ToDo and calendar order and defaults | Drag handles to reorder tasks, subtasks and module pages; choose the list or calendar when creating an item, and move tasks between lists; default task list and calendar in Settings. |
| 0.28.0 | Data safety | A bin for deleted contacts, events, tasks and other items without a provider trash, kept 7, 30 or 90 days or for good as each user chooses, with an administrator policy on whether it may be emptied and a minimum time it then keeps items; smaller user backups (basics plus data only UniHub holds; provider data syncs again after a restore) as password-protected ZIP files that also open outside UniHub, with mail, contacts and calendars in standard formats; a scheduled, encrypted instance backup for administrators; data-safety policies, so an administrator can require mail to be in backups, keep backups for a minimum time and stop users from deleting accounts or backups or removing mail accounts, with greyed-out controls that give the reason, a notice when the rules change and an administrator's path to act for a person; automated upgrade tests across releases. |
| 0.29.0 | App lock | Fingerprint or face lock in the Android app and a PIN lock in the browser and PWA, for the whole app or chosen modules, with lock timing and hidden notification content; administrators can require it. |
| 0.30.0 | Organisation I | Users created by administrators or invited with a link, deactivated with their data kept, or deleted; groups and departments; owner, admin and member roles; a complete policies page per installation or group (2FA, sessions, modules, notification detail, app lock, phone sync, offline copies, data safety); login limits that survive a restart. |
| 0.31.0 | Organisation II | A company directory of every active user, as the read-only address book "Company", also on the phone; shared address books that work like groups: anyone creates one and shares it for reading or editing (administrators with anyone, members with their own groups and the people in them), they belong to the organisation and go to the phone read-only, as each person chooses per book; copy contacts or import a file into a book; each book's own bin; UniHub as the phone's email app (email links open its composer). |
| 0.32.0 | Organisation III | Share local calendars and task lists with people or groups (free/busy, read, contribute, edit, manage); group calendars every member adds to, and organisation calendars such as a holiday or support rota; repeating events in UniHub's own calendars; each shared calendar's own bin; a calendar changes its owner at any time (offered and accepted, or handed over by a group manager or an administrator) or is archived, and when someone leaves an administrator decides for each of their shared calendars; Android home-screen widgets for Calendar and ToDo. |
| 0.33.0 | Messaging I | A Chat module with 1:1 chats on the web, PWA and Android that are always end-to-end encrypted (MLS through OpenMLS in the page); delivery and read state; presence; a passphrase-protected key backup so a new phone or browser gets the history. Nobody but the two people can read a chat: there is no organisation recovery key. Messages travel over ordinary requests with hints on the existing live stream; there is no WebSocket. |
| 0.34.0 | Messaging II | Group chats of up to 100 people, chosen or following an organisation group; files, pictures and voice messages encrypted on the device; mentions and a notification choice per chat; search through the chats a device holds; an administrator's retention rule that deletes chat messages after 30 to 365 days, starting 24 hours after it gets shorter and with warnings; people who leave keep their name on their messages. The server sees who is in a chat, a group chat's name and who was mentioned, never the content. |
| 0.35.0 | Calls I | Encrypted 1:1 voice calls between UniHub users in the browser, the installed web app and the Android app. On Android they ring like phone calls through Android's call handling, with the app's own call screen: with the app closed, over the lock screen, answered from a headset. A call can be answered while UniHub is locked. An optional relay (TURN) built into the image, removed in 0.36.0. A newly signed-in device joins no chat until the chat passphrase is entered on it or another of the person's devices approves it. Android Auto later ([parking lot](#parking-lot)). |
| 0.36.0 | Calls II | Group voice calls from a group chat, up to 8 people. The relay for calls is removed: calls between networks go through UniHub's own connection. The move to TypeScript 7. |
| 0.37.0 | Loading | A pass over how the app starts and loads: the open page's data first, the last known lists shown at once from the device and refreshed behind, chat and other background parts after the first screen, fewer and smaller requests, and a start-time budget checked in CI. |
| 0.38.0 | Office 365 (experimental) | Experimental until it has been tested against a real Microsoft organisation. Sign-in at Microsoft, mail and calendars: a Microsoft 365 mailbox connects by signing in at Microsoft once an administrator has entered the app registration; its mail syncs and sends, its calendars and those others share with the person sync both ways. Meetings in synced calendars are shown and not changed. |
| 0.38.1 | Google sign-in (experimental) | Experimental until it has been tested against a real Google account. The second step of the same theme, accounts at other providers: a Gmail or Google Workspace mailbox connects by signing in at Google once an administrator has entered the server's OAuth client; its mail syncs over IMAP and its calendars over Google's CalDAV with the same sign-in, shared calendars once ticked at Google. A Gmail account with an app password can switch to the sign-in in place. Each provider is set up on its own, and people use them side by side. |
| 0.38.2 | Exchange on-premises (EWS) (experimental) | Experimental until it has been tested against a real Exchange server. The third step: the calendars of a mailbox on an organisation's own Exchange server sync both ways through its Exchange address, with the mailbox's name and password, which go only to that address. The mailbox's own calendars are found by themselves; a colleague's shared calendar is added by typing the colleague's address. Mail stays IMAP and SMTP. Meetings are shown and not changed, and nothing UniHub writes is sent to attendees. |
| 0.39.0 | Server mail | UniHub sends mail of its own through a mail server the owner sets up: administrators mail a new person their setup link, with a note, and people reset a forgotten password by email once an administrator allows it, their second factor still asked at sign-in. A UniHub call rings and is answered on a car screen through Android Auto's own call view. |
| 0.39.1 | Team tasks | Assigning tasks to people, within one's own groups or, if an administrator allows it, the whole organisation; projects as main tasks whose subtasks are given to people, each with a due date and a state, and "Assigned to me" across lists; a board per list or project (To do, In progress, Done) and one by person. UniHub's own task lists only. |
| 0.39.2 | S/MIME signing (experimental) | Experimental until it has been tested against Outlook, Thunderbird and a real organisation's certificates. The administrator installs the organisation's S/MIME certificates from .p12 files in bulk, which install on the mail accounts whose login they name, with a table to confirm the accounts that only name the address, and people can install their own. Outgoing mail is signed, and incoming mail shows whether its signature is valid. |
| 0.39.3 | S/MIME encryption (experimental) | Experimental like signing. Encrypted incoming mail is decrypted and stays readable, also when its certificate is installed later; mail is encrypted, and always signed, to colleagues whose certificate UniHub holds and to correspondents whose certificate came with their signed mail. |
| 0.40.0 | Look and feel | The new look: one sidebar with the open page's lists under it (folding to icons) and a bottom bar on phones; cards told from the page by tone instead of lines, in every look; one floating main action per page; Settings in four groups with a search, each entry's current value and a strip of what needs attention; Admin as its own entry, a person's page in tabs. |
| 0.40.2 | Cleanup | A smaller codebase and test suite: unused code and tests that prove nothing a real failure would break are removed, and so is the code kept for Android apps older than the support window. Nothing else changes for users. |
| 0.40.3 | Moving things | Drag a task to another date section or onto a list, mail onto a folder with the mouse; actions on the row under the mouse; Undo after every move, also for mail on Sync accounts; a Move-to sheet on phones; the list of keyboard shortcuts; a swipe on a phone's mail row that acts at once, chosen per direction; "Assigned to" in an email's task form; a task opened beside the board. |
| 0.40.x | Opening a page at once | What the device already holds shows at once when a page opens, also one left a while ago, and is brought up to date behind it. Two tests with realistic amounts of data measure it, a first start and a return to a page: under one second for the return, preferably for the first start too. |
| 0.40.x | Security check | A security review of the web app, its server and the Android app, and the fixes for what it finds. |
| 0.40.14 | Post-quantum chat and calls | Chat messages, each person's chat history, the approval of a new device and calls are protected by a post-quantum method beside the classical one, so that what is recorded today cannot be opened by a later quantum computer: each person enters their chat passphrase once and their own devices seal the earlier messages again; chats switch as their devices open UniHub, within 30 days; a notification no longer carries a message's text; the administrator sees how far it is and can remove backups from before. SECURITY.md lists what is encrypted how, and what stays classical. |
| 0.41.0 | Security and logs | Sign-ins and failures with their network and device, refused requests and administrator changes, recorded without any message content and kept for a year, their network and device details only as long as the administrator chooses. A Security page that flags attacks, sign-ins from new devices, sensitive changes to administrator accounts and mass deletions, and tells the administrators; network labels that mark address ranges as allowed or always flagged. Each person gets a "New sign-in" notice with "That wasn't me" and a list of recent sign-ins. An optional Activity log of what people, the mail and calendar servers and UniHub's own jobs change (created, moved, binned, deleted, sent, shared, settings; never content or what anyone reads), with who, from where and from which device, for administrators, for each person their own and for the managers of a shared calendar or address book; everyone is told while it is on. The server's log in a file a day: its level (Debug for 24 hours) set in Admin, and the log searched by level, section, provider, person and text over up to 14 days, and downloaded, by administrators. |
| 0.42.0 | Backups | One encrypted backup of the whole server, every night by default: everything only UniHub holds (people, groups, rules, settings, calendars and tasks, contacts, recordings, encrypted chats, the logs) and all downloaded mail, without the Sync-mode mail the providers hold, which downloads again after a restore (an administrator can include it). The server makes the key and shows it once to save; the backup carries the server's own keys, so that key alone restores it. Administrators download a backup with their password; a new installation's first administrator restores one from the backup folder after signing in, so no large upload goes through a proxy. Personal backups are gone; each person exports their own mail, contacts, calendars and recordings as ordinary files instead. |
| 0.42.1 | Calendar collaboration | Separate group information from claimable tasks, refine calendar sharing, respond through the original account and bring subscriptions and imported calendars into UniHub. |
| 0.43.0 | AI access (MCP) | An MCP endpoint in UniHub for AI assistants that run elsewhere, in two kinds. For a person, their own mail, contacts, Calendar and ToDo and recordings, each off, read or read and write within the administrator's limits for everyone and per group; no chat in any form. For an administrator, the server's state, security events, logs and people, and the ranges of a network label. Connected through UniHub's own sign-in with two-factor authentication, only while the Activity log is on, and every change is in it. Mail an assistant sends carries UniHub's notice unless the administrator decides otherwise. Turning it on warns that prompt injection and data reaching the AI provider are risks of any AI. |
| 0.44.0 | iPhone app | The iPhone app in one version: an app (iOS 26 or later) around the web app, built in CI and installed with Sideloadly until the App Store follows: sign-in to the person's own server, Face ID lock, black screenshots, files and sharing, contacts on the phone both ways, Calendar and ToDo widgets in a second, experimental file, and notifications and calls while the app is open; with an older server the app works as a browser. Notifications and ringing while it is closed need an Apple notification server of UniHub's, which needs a paid Apple developer account; they come in a later version, together with the iPhone's own call screen. |
| 0.46.0 | German | UniHub in English and German: each person chooses, or follows their device, and an administrator sets the default for devices in other languages; pages, refusals, notifications and UniHub's own mails in the person's language, dates and numbers in its format; the Android and iPhone apps' own screens in the phone's language. What people and providers wrote is never translated. |
| 0.48.0 | Help | A Help page inside the app, in English and German, that can be read without signing in. Every topic is written for two readers, chosen with a switch: "User" says how to get a thing done, "Admin" how it works and what an administrator can set. Its search also finds what other products call a thing, parts of German words and a mistyped word; pictures show the app in the person's look; a "?" opens the matching article where people get stuck. The facts the articles are written from are kept as spec sheets, and a change to a screen carries its article. |
| 0.50.0 | AI access: files and recordings | An AI app with access to a person's mail reads the attachments too, PDFs among them as text and pictures as pictures, and gets long recordings in parts of ten minutes; a new AI connection is announced on the person's other devices. |
| 1.0.0-rc.N | Stabilisation | No features. The full release contract on every candidate; a security review; a size test; real phones; a week of real chat and call use; administrator and user guides and the threat model; frozen formats; then 14 days of daily use without a serious bug. |
| 1.0.0 | Release | Tag, image, Android app, release notes and the upgrade guide. |

## Foundations

New work builds on these foundations, so that each version fits the 1.0 end
state without rework. Each foundation is built in the version that first needs
it, together with that version's feature, not as a separate refactor. The
condensed rules are in [Building toward 1.0](agents/building-toward-1.0.md).

| | Foundation | Built in |
| --- | --- | --- |
| F1 | Settings and policies: one typed registry. A value resolves from the user, then the strictest group, then the installation, then the default; administrators can lock a value. | 0.24.0 |
| F2 | Data classes: every stored record has a class, such as local, provider mirror, organisation or ciphertext, and backups and restores follow the class. | 0.28.0 |
| F3 | Principals: users, groups and "Everyone", in one organisation per installation. | 0.30.0 |
| F4 | Ownership and grants: one access service decides who may read, edit or manage a shared resource. | 0.30.0, first used in 0.31.0 |
| F5 | Devices as records that can be listed, locked and removed. | 0.29.0 |
| F6 | One notification pipeline that applies the privacy level before anything leaves the server. | 0.24.0 |
| F7 | Realtime: change hints to clients over the live stream; chat needs no WebSocket, and a call's sound uses one when the devices cannot connect directly. | 0.33.0, 0.35.1 |
| F8 | Platform boundary between the web app and the Android shell (keyboard, files, biometrics, calls). | 0.25.0, 0.29.0 |
| F9 | Short-lived tickets for file downloads, so a session cookie is never handed to another app. | 0.25.0 |
| F10 | Keys: secrets from files, versioned encryption, a separate key for instance backups. | step by step |
| F11 | Contracts and module manifests for new routes and modules. | from 0.24.0 |
| F12 | Contacts with any number of values. | 0.26.0 |
| F13 | Destructive actions under policy: the server refuses what a policy forbids, with a clear reason. | 0.28.0 |
| F14 | End-to-end encrypted messaging with MLS; the server stores ciphertext only. | 0.33.0 |
| F15 | Calls: WebRTC signalling and media, the sound through UniHub when the devices cannot connect directly, group calls through UniHub, native Android call handling. | 0.35.0, 0.35.1, 0.36.0 |

## After 1.0

1.x releases keep the 1.0 promises and take items from the parking lot one at
a time, under the same rules.

## Parking lot

These items are not planned. Each one can come after 1.0, or never.

- Single sign-on (OIDC, SAML) or LDAP
- Passkeys for sign-in
- Several organisations on one installation
- Meeting invitations inside the organisation, "find a time", free/busy
  across people
- Calendars in the phone's own calendar app
- Contact sync with Microsoft, Google, Exchange and CardDAV servers
- Meetings at the provider, what is still missing: answering an invitation
  from the email itself, repeating and all-day meetings, changing or
  cancelling a meeting after it was sent, Exchange on-premises, and ordinary
  (iCalendar) invitations with other mail accounts (#373)
- Sharing at the provider, what is still missing: calendars other than the
  primary one, seeing, changing and ending shares, adding a Microsoft 365 or
  Google calendar somebody shared with you, and Exchange on-premises (#372)
- Sign in with Apple for iCloud Mail, Calendar and Contacts (waits on Apple)
- Sharing voice recordings and handing them to a transcription service, with
  an optional local transcription behind an administrator's switch
- Microsoft 365: sending through Microsoft Graph, Microsoft's change
  notices, shared mailboxes, the national clouds
- Google: Google Tasks, creating calendars at Google, Google's Calendar API
  (change notices, shared calendars without the tick at Google)
- Exchange on-premises: Exchange's change feed and live notifications,
  Outlook's own list of shared calendars, Autodiscover, a calendar without a
  mail account, mail over EWS
- CalDAV task lists, with their manual sort order
- UnifiedPush as an optional notification route
- Document scanning
- Smart notification rules
- More per-account mail settings: a reply-to address
- Encrypting mail and files inside the server beyond volume encryption
- Several API processes or replicas
- Communication between UniHub servers
- A recovery key with which the organisation can read a person's chats
- Collaborative documents and notes
- Calls to and from ordinary phone numbers
- Video calls and screen sharing
- A UniHub screen in Android Auto, to start calls from chats and contacts:
  it needs the app from Google Play
- Automated CI tests against self-hosted mail and calendar servers in
  containers
- An AI assistant inside UniHub
- New Music features
- Several time zones in Calendar: showing or editing events in a zone other
  than the one set in Settings

## Contributing

Bug reports and fixes for existing behaviour are welcome at any time through
the [issue tracker](https://github.com/mrksrus/selfhost-unihub/issues). For a
feature, check this page first. If it is listed, say in an issue which version
you want to work on before starting. If it is not listed, open an issue to
propose it; it goes to the parking lot unless the maintainer swaps it in.
Report security problems privately as described in [SECURITY.md](../.github/SECURITY.md).
