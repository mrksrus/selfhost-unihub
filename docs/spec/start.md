# Start

Covers the sign-in, setup-link and first-run pages, the navigation (sidebar, bottom bar, More), Today, the search dialog, Settings › Appearance, Notifications and Offline reading.

## start-what-is-unihub

**What UniHub is and what runs where**

- **Can do:** everyone reads what UniHub is: one installation for one organisation, with mail, contacts, calendars, tasks, chat, calls and recordings behind one sign-in per person.
- **Where:** Help only; no screen of its own.
- **How it works:** one app container and one MariaDB container (10.11 or later). Nginx serves the built pages and passes `/api/*` to one Node API process. Files and backups are under `/app/uploads`. Mail and backup work is coordinated inside that one process, so a second API replica is not safe. The Android app is a thin shell around the same pages, built into the server's image and downloaded from it (`/downloads/unihub.apk`). The iPhone app is the same kind of shell; the server does not carry it, and each build is on the project's GitHub releases. Outbound connections: each person's mail services (IMAP, SMTP), calendar services (CalDAV, Microsoft Graph, Exchange EWS, subscriptions), Google and Microsoft for sign-in at the mail service and for meeting links, the server-mail SMTP server, the browsers' push services, and the remote images of an opened email unless the person blocks them. Chat is end-to-end encrypted: the server stores it and cannot read it.
- **More:** [Architecture](../ARCHITECTURE.md) · [Features](../FEATURES.md) · [Installation](../INSTALLATION.md)

## start-what-can-i-do

**What an administrator can do**

- **Can do:** a person sees a tour of the features, each line linking its article. An administrator sees the same for the Admin area: people, groups and rules, shared data, mail services, the server, and watching (security and logs).
- **Where:** Help only. Every administration task is under **Admin** (**Verwaltung**).
- **Limits and messages:** the user tour ends with "Something missing? Your administrator may have turned it off." An administrator cannot read anyone's chats.
- **How it works:** the tour is a list of links, not a feature. What an administrator other than the owner may do depends on their permissions (see `admin-overview` in the Admin spec). A first installation needs server mail, the saved backup key and the first people.
- **More:** [Features](../FEATURES.md) · [Modules](../MODULES.md) · [Accounts, administration and settings](../AUTH_ADMIN_SETTINGS.md)

## start-first-sign-in

**Start with a setup link or a first password**

- **Can do:** a person whom an administrator added signs in for the first time, either with a setup link or with a first password the administrator gave them.
- **Where:** the setup link opens the page with **Name**, **Password** (**Passwort**), **Password again** (**Passwort wiederholen**) and **Set password and sign in** (**Passwort festlegen und anmelden**). A first password goes on the normal sign-in page: **Email** (**E-Mail**), **Sign in** (**Anmelden**). After the sign-in UniHub may show **Rules on this server** (**Regeln auf diesem Server**), **Set up now** (**Jetzt einrichten**) for required two-factor authentication, **Turn on the app lock** (**App-Sperre einschalten**) and **Install UniHub** (**UniHub installieren**).
- **Limits and messages:** a link works once, for 7 days; a newer link replaces it. The password needs at least the policy's length (12 or more). "This setup link does not work" (used, replaced or expired; "Dieser Einrichtungslink funktioniert nicht"). "Could not check the link" ("Link konnte nicht geprüft werden"): the link is not used up; **Try again** (**Erneut versuchen**). "The two passwords do not match." ("Die beiden Passwörter stimmen nicht überein.").
- **How it works:** the link is `/invite#<token>`, 32 random bytes in the URL fragment, so no server or proxy log holds it; only its hash is in `invites`. The page calls `POST /api/auth/invite/check` and `POST /api/auth/invite/accept`. Until a password is set the account has none and cannot sign in; Admin › People shows "Invited" while a link is live and "Not set up" without one. An instance restore deletes all links. Mail starts empty; Chat asks for a chat passphrase at first opening.
- **Rules:** `auth.password_min_length` (**Shortest password**, **Kürzestes Passwort**).
- **More:** [Accounts, administration and settings](../AUTH_ADMIN_SETTINGS.md)

## start-sign-in

**Sign-in, sessions and sign-up**

- **Can do:** everyone signs in with email and password, plus a 6-digit code or an unused recovery code when two-factor authentication is on, and signs out the device they use. An administrator ends every session of a person.
- **Where:** sign-in page: **Email** (**E-Mail**), **Password** (**Passwort**), **Sign in** (**Anmelden**); then **Authentication code** (**Authentifizierungscode**) and **Verify and sign in** (**Prüfen und anmelden**). Sign out: computer, your name at the bottom left › **Sign out** (**Abmelden**); phone, **More** (**Mehr**) › **Sign out**. Every session of a person: Admin › People › the person › **Sign out all** (**Alle abmelden**).
- **Limits and messages:** a session lasts 21 days from last use and is renewed at most once a day. 10 password checks and 10 second-factor checks per account in 10 minutes; 60 public requests per minute per address. The toast is "Sign in failed" or "Verification failed" with "Invalid email or password. Please try again." (`INVALID_CREDENTIALS`, also for an invited person without a password yet), "Your account is not active. Ask an administrator." ("Dein Konto ist nicht aktiv. Frage deine Administration."; waiting or deactivated, also at the second step), "Too many attempts. Try again in <n> seconds.", "Database connection error. Please try again.", "Invalid authentication code" (wrong, or the same code twice). "UniHub cannot check your sign-in right now. Try again in a moment." is a 503 `SESSION_CHECK_FAILED`; nobody is signed out by it.
- **How it works:** a sign-in is a row in `sessions` behind an HttpOnly cookie; the browser keeps no password. Routes `POST /api/auth/signin`, `POST /api/auth/2fa/login`, `POST /api/auth/signout`; limits in `api/src/security/login-limits.ts` (`login_attempts`). The Android app's notification connection and contact sync count as use. **Sign out** ends that device's session and removes the offline copy, the app-lock PIN, Chat's messages and history key and the device's notifications; recordings not uploaded stay. When the server does not hear it, the browser stays signed out and ends the session at its next start or connection (`src/lib/sign-out.ts`); in the apps contacts, notifications and widgets stop with it. Any other end of a session empties Chat there too. No "sign out everywhere" button: **Change password** and a password reset end every session, turning two-factor on or off ends every other one. Two days before an unused session ends, a device with notifications gets "Notifications will stop soon".
- **Rules:** `auth.session_max_days` (**Longest time signed in**, **Längste Zeit angemeldet**: No limit, 30, 14, 7 or 1 day), counted from the sign-in on top of the 21 days; an older session ends at its next request. No single sign-on and no "Sign in with Google" for UniHub itself; that button exists only in Mail. Who may create an account: `admin-sign-ups`.
- **More:** [Accounts, administration and settings](../AUTH_ADMIN_SETTINGS.md) · [PWA](../PWA.md)

## start-pages

**Find your way around**

- **Can do:** everyone moves between the pages Mail, Calendar, ToDo, Contacts, Recordings, Music, Chat and Today, and opens Search, Settings and the account menu.
- **Where:** computer, the sidebar on the left with **Search** (**Suche**) above the pages and **Settings** (**Einstellungen**) and the person's name below. Phone, a bottom bar of four pages and **More** (**Mehr**) with the rest, **Settings**, Help and **Sign out**. The bell, on a phone **Needs your attention** (**Braucht deine Aufmerksamkeit**) at the top of **More**, lists what waits.
- **Limits and messages:** a missing page: Settings › **Pages and modules** (**Seiten und Module**) › **Pages** (**Seiten**). "Off while … is turned off" ("Aus, solange … ausgeschaltet ist"): switch the module **On** (**Ein**) under **Modules** (**Module**). A page that "is disabled" offers **Module settings** (**Moduleinstellungen**). A page that "is not available" is turned off by an administrator.
- **How it works:** pages are ordered and hidden one by one; modules are switched as a whole. Calendar and ToDo are one module, Recordings and Music one; Today belongs to none. Navigation is in `src/lib/navigation.ts`, modules in `src/lib/modules.ts`; the order, visibility and module switches are saved with the account (`GET`/`PUT /api/modules`). A number beside a page counts what is unread.
- **Rules:** `modules.mail`, `modules.calendar`, `modules.contacts`, `modules.recordings`, `modules.chat` and `pages.music` (Policies › **Modules and pages**, **Module und Seiten**).
- **More:** [Modules](../MODULES.md)

## start-today

**See your day on one page**

- **Can do:** everyone sees today's events, open tasks and unread email on one page, ticks tasks and starts a new item.
- **Where:** **Today** (**Heute**); on a phone under **More**. Parts: **Schedule** (**Tagesplan**), **Next days** (**Nächste Tage**), **Tasks** (**Aufgaben**), **Unread mail** (**Ungelesene E-Mails**); links **Calendar**, **All tasks** (**Alle Aufgaben**), **Inbox** (**Posteingang**); buttons **Task** (**Aufgabe**), **Event** (**Termin**), **Contact** (**Kontakt**), **Email** (**E-Mail**).
- **Limits and messages:** Next days shows up to 5 events of the next 7 days; Tasks up to 6 open tasks, overdue first; Unread mail the 5 newest unread of all accounts' inboxes, counted as Mail counts them. A task's circle goes to **In progress** (**In Arbeit**), then **Done** (**Erledigt**); as in ToDo it takes a free task of a group's list, and is greyed with the reason on a list the person only reads. "Calendar, ToDo and Mail are hidden or turned off." ("Kalender, Aufgaben und E-Mail sind ausgeblendet oder ausgeschaltet."). "Unlock to see open tasks here." ("Entsperre, um hier offene Aufgaben zu sehen.") and the same for events and mail when the app lock covers that module.
- **How it works:** `src/pages/Dashboard.tsx` reads the events, tasks and lists and `GET /api/mail/emails?folder=inbox&is_read=false&limit=5`. Today has no settings; hiding it or making it the start page (`default_start_page` = `dashboard`) is in Settings › **Pages and modules**.
- **More:** [Modules](../MODULES.md)

## start-search

**Search: what it covers**

- **Can do:** everyone searches their mail, contacts, events, tasks and recordings from one dialog, which also opens pages and creates items.
- **Where:** **Search** (**Suche**) in the sidebar; on a phone the magnifier at the top of each page; Ctrl K or Cmd K. Sections **Results** (**Ergebnisse**), **Go to** (**Gehe zu**), **Create** (**Erstellen**: **New email**, **New event**, **New task**, **New contact**) and **Keyboard shortcuts** (**Tastenkürzel**).
- **Limits and messages:** from 2 characters, 0.2 s after typing stops. At most 6 results per kind (own contacts, Company, shared-book contacts, mail, events and tasks, recordings). Not searched: Chat, attachment contents, the Bin, settings, Admin pages, modules that are off. A locked module shows "<module> is locked: unlock to search it" ("Der Bereich … ist gesperrt: Entsperre ihn, um darin zu suchen"). Not offline.
- **How it works:** `src/components/GlobalCommandPalette.tsx` calls `GET /api/search?q=…&limit=6` (`api/src/routes/search.ts`). Contacts: names, company and values. Mail: subject, sender name and address, body text, all folders and accounts, newest first. Events and tasks: title, description, location, in own calendars and those the person can read, not free/busy or "Times and titles" ones. Recordings: title, description, file name, chords. A mail result opens the message; a contact or recording opens its page searched for the words; an event opens itself in Calendar (`/calendar?event=`), a task its place in ToDo (`/todo?task=`). A dated item is a task when it has a ToDo state, an assignee or a group ToDo list; a cancelled task opens in Calendar. An event's or a task's second line is written by the page: the day and time in the person's time zone and language, an all-day one without a time, a task without a date **No date** (**Ohne Datum**). A message's second line is its sender and its folder, named as Mail names it (**Inbox**, **Posteingang**). **Create** and **Go to** filter at once in the browser. Mail, Contacts, Recordings and Chat have searches of their own; Settings has **Search settings** (**Einstellungen durchsuchen**).
- **More:** [Offline](../OFFLINE.md) · [Modules](../MODULES.md)

## start-install

**Installing: the web app and the Android app**

- **Can do:** everyone installs UniHub as a web app on a computer or phone, or as the Android app from the server. Nothing to set up for an administrator.
- **Where:** Settings › **Offline reading** (**Offline lesen**) › **Install** (**Installieren**): **Android app** (**Android-App**) › **Get the app** (**App holen**), **Web app** (**Web-App**) › **Install**; on an iPhone **iPhone app** (**iPhone-App**) and **Web app on the Home Screen** (**Web-App auf dem Home-Bildschirm**). The card **Install UniHub** (**UniHub installieren**) with **Later** (**Später**) and **No** (**Nein**). In the app: **App** › **Change server** (**Server wechseln**) and **Update to <version>** (**Auf <Version> aktualisieren**).
- **Limits and messages:** the Android app needs Android 10 or newer (`minSdk 29`). The web app is offered only where the browser fires `beforeinstallprompt` (Chromium-based); elsewhere the browser's menu installs it. iPad, desktop Safari and Firefox get no install steps; iPad gets no app.
- **How it works:** the APK is built into the server image and served as `/downloads/unihub.apk` (`api/src/services/app-version.ts`, `UNIHUB_DOWNLOADS_DIR`); `GET /api/version` tells pages whether and which version is there. Opened directly, the app asks for the server's HTTPS address. A newer APK in a new server image shows **Update to <version>**; the person presses it. The card returns a day after **Later** or being ignored; **No**, a download or an install ends it. The choice is in the browser's local storage (`src/lib/install-prompt.ts`), so clearing site data resets it. The card never shows inside the Android app or an installed web app.
- **More:** [PWA](../PWA.md) · [Android](../ANDROID.md) · [iPhone](../IOS.md)

## start-notifications

**Notifications**

- **Can do:** everyone turns notifications on per device and chooses, per mail account and per calendar, what notifies and how much it shows. An administrator can cap what any notification shows.
- **Where:** Settings › **Notifications** (**Benachrichtigungen**) › **This device** (**Dieses Gerät**) › **Turn on** (**Einschalten**), **Send a test** (**Test senden**). Per account under **New mail** (**Neue E-Mails**): **Notifications**, **Folders** (**Ordner**) with **Only these folders** (**Nur diese Ordner**) or **All folders except** (**Alle Ordner außer**), **What it shows** (**Was sie zeigt**), **Quiet hours** (**Ruhezeiten**) with **From and until** (**Zeitraum**). **Reminders** (**Erinnerungen**) per calendar and **What a reminder shows** (**Was eine Erinnerung zeigt**). Chat's choice is under Settings › **Chat**.
- **Limits and messages:** "Notifications are blocked." ("Benachrichtigungen sind blockiert."). Android: **In the background** (**Im Hintergrund**) › **Allow in background** (**Im Hintergrund erlauben**). "The server has no registration for this phone. Turn notifications off and on again." "You have a new notification" without content: not signed in there, or unreadable. No choice of sound. A browser needs HTTPS.
- **How it works:** browsers use Web Push (`push_subscriptions`, `POST /api/notifications/subscription`); the Android app keeps its own stream (`GET /api/notifications/android/stream`) with a quiet ongoing notification, without Google's push service. The server builds the text before it leaves (`api/src/services/notifications.ts`): mail "<sender>: <subject>" or less, reminders title and time or "Event reminder"/"ToDo reminder", Chat never the text. A subscription belongs to its session. Settings keys: `notify_enabled`, `notify_folder_mode`, `notify_folders` (default Junk, Sent, Drafts, Trash, Archive), `notify_detail`, `quiet_hours_enabled`, `quiet_hours_start`/`_end` (22:00–07:00, person's time zone, may run over midnight; mail only), `reminder_notification_detail`, per calendar `notify_enabled`. Timing: Inbox seconds to about 30 s, other folders about 5 minutes, reminders every 30 s. The iPhone app (row **This iPhone**, **Dieses iPhone**) notifies only while open, for chat and calls. Mail or Calendar **Background work** (**Arbeit im Hintergrund**) off stops new items.
- **Rules:** `notifications.detail` (**Notifications show at most**); greyed choices read "Set by your administrator".
- **More:** [PWA](../PWA.md) · [Android](../ANDROID.md) · [Modules](../MODULES.md)

## start-look

**Change how UniHub looks**

- **Can do:** everyone chooses the theme, a look for dark and for light, and an accent colour.
- **Where:** Settings › **Appearance** (**Darstellung**) › **Theme** (**Design**: **Dark** **Dunkel**, **Light** **Hell**, **System**), **Dark look** (**Dunkler Stil**), **Light look** (**Heller Stil**), **Accent colour** (**Akzentfarbe**). Looks include **OLED black** (**OLED-Schwarz**), **Dim** (**Gedämpft**), **Paper** (**Papier**), **High contrast** (**Hoher Kontrast**) and **Colour-safe** (**Farbsicher**).
- **Limits and messages:** changes apply at once; nothing to save. No setting for text size. "Could not load your preferences" ("Deine Einstellungen konnten nicht geladen werden") with **Try again** (**Erneut versuchen**).
- **How it works:** theme and looks are per device, in local storage (`unihub:theme:dark`, `unihub:theme:light`; `src/lib/theme.ts`, next-themes for the theme). A new browser starts Dark with the default look. The accent colour is the account setting `accent_color` (blue, indigo, violet, pink, teal, green; default blue) and follows the person to every device. The Android app colours its status and navigation bars like the page.
- **More:** [UI acceptance](../UI_ACCEPTANCE.md)

## start-offline

**Offline reading**

- **Can do:** everyone keeps a read-only copy of their mail, contacts and calendar on a device. An administrator can forbid offline copies.
- **Where:** Settings › **Offline reading** (**Offline lesen**) › **This device** (**Dieses Gerät**) › **Turn on** (**Einschalten**), **Refresh now** (**Jetzt aktualisieren**), **Clear** (**Entfernen**).
- **Limits and messages:** the latest 100 non-draft emails of all accounts with full text, all contacts (Company and shared books, every value, no photos), all events and tasks with subtasks; at most 32 MiB, or it fails with an explanation and keeps the previous copy. Not offline: attachment files, raw mail, remote images, recordings, Chat, Admin pages, the server search. "Not available on this server." ("Auf diesem Server nicht verfügbar."); "Your administrator does not allow offline copies."; "Offline data was incomplete." and "Offline sync failed." (nothing new saved); "Could not clear offline data.".
- **How it works:** `GET /api/offline/snapshot` (`api/src/services/offline.ts`) is stored in the browser's IndexedDB per person (`src/lib/offline.ts`). It refreshes about every 5 minutes while UniHub is open, visible and connected, and downloads only on change. Offline, the copy opens read-only with a banner "Offline. Most changes need a connection." ("Offline. Die meisten Änderungen brauchen eine Verbindung."), the saved time and **Try again** (**Erneut versuchen**), which keeps the page where it is; it also opens at once when the connection drops while UniHub is open, and a page without a copy keeps what it had, or says it could not be loaded, and updates by itself when the connection is back; opening a message does not mark it read. Cleared by sign-out, **Clear**, another person signing in, **Forgot PIN? Sign out** (**PIN vergessen? Abmelden**) and the rule. With the app lock on, an offline start asks for the unlock first. Separately, each device keeps its last lists sealed for a fast start; that store is unreadable offline or after sign-out and has no switch. It is not a backup.
- **Rules:** `offline.copies` (Policies › **Phone and offline** › **Offline reading**, **Telefon und offline** › **Offline lesen**); each browser and app deletes its copy the next time it is online.
- **More:** [Offline](../OFFLINE.md) · [PWA](../PWA.md)
