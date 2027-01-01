# Changelog

All notable user-visible changes to UniHub, newest first. Each release is
published as the container image `ghcr.io/mrksrus/selfhost-unihub:<version>`.
Read the [upgrade guide](docs/UPGRADING.md) before updating an existing
installation, and keep a consistent backup of the database, uploads, configuration and
secrets. Releases between 0.9.20.0 and 0.10.0 have no entry here.

## 0.50.10 Long messages

- A message of unusual length opens again in the dark reading view, in its
  original appearance and when you reply to it. It could show "Something went
  wrong on this page" instead.

## 0.50.9 Certificate words

The Android app now says when a certificate is the reason it cannot reach the
server.

- The Android app says when the server's certificate has expired, is not valid
  yet, is not trusted or is for another address. Until now it said "UniHub's
  server is not answering", and the connect screen "Could not reach this
  address".

## 0.50.8 Fixes from the server test

What a test on real servers, in the browser and in the Android app, found:
pages that stayed on an error after a lost connection, reminders nobody had
set, and notifications that went away unread. Updating is recommended.

- After a lost connection every page keeps what it had, also without the
  offline copy, and updates by itself when the connection is back. Until now,
  after more than half a minute, each page showed only "Could not check whether
  this page is on" until you pressed **Try again** or restarted UniHub.
- Changing an event or a task that has no reminder no longer adds one "At event
  time". On a calendar server the added reminder also rang on other phones and
  in other programs; events changed that way keep it until you untick it. The
  last reminder of a task can now be removed too.
- **Today** lists and counts unread mail of your inboxes only, as Mail does, no
  longer mail in Trash, Junk or other folders.
- An open **Calendar** or **ToDo** page shows at once what you add or change on
  another device, as it does for other people's changes.
- In the Android app, a tap on the folded group of UniHub's notifications opens
  UniHub and leaves the unread ones; until now it cleared them all.
- The Android call screen shows the caller's name at once, no longer after ten
  seconds. While the app lock holds Chat, it stays hidden as before.
- **Sort now** follows a rule into Trash also on mail accounts whose trash
  folder UniHub shows as an ordinary folder. A deleted message you took back
  there can be deleted again at once.
- An imported recording shows its length.
- **Security › Events** names a change of the Activity log rule in words. A
  draft that was changed on another device no longer counts as an error in the
  app log.
- Mail on a phone in German: **Ursprüngliches Aussehen der E-Mail** no longer
  runs over the edge of the reading view's bar. Where the bar is too narrow
  for both, the button takes a line of its own.
- Settings › Mail and rules › **Send from** shows a long address on a line of
  its own, from its start, under "First account" while no account is chosen.
  An address that still does not fit is cut at its end; the whole of it is in
  the list and in the control's tooltip. A cut entry of any other choice box
  starts at the left too, not in the middle.
- The reading view and the dark reading view no longer start with the page
  title of a formatted message or with text its sender hid, as the original
  appearance never did. A message that holds nothing else still shows them.
- The preview line of a message without a text part, a newsletter for example,
  no longer shows the addresses of its pictures, only their descriptions.
  Mail that is already in UniHub keeps the line it has.
- **Save this draft?** on a phone: the three buttons stand apart by the same
  gap. The same holds for every other question with more than two buttons,
  and the two buttons of the time picker and of **Save template** no longer
  touch either.
- A link or text shared into UniHub is kept like a shared file: the new email
  is saved as a draft also when you change nothing, and closing it at once
  asks **Save this draft?**. Until now it was dropped without a question when
  you closed the email or shared something else.
- The sync button in Mail no longer turns into a turning circle while mail
  syncs, which looked as if the page was still loading. What a sync is doing is
  in **Sync details**, behind the small arrow, as before.
- The Android app and the tools that build UniHub use newer versions of their
  libraries; nothing you see changes.

## 0.50.7 Fixes

The Android app no longer loses its full-screen call screens with every update,
deleting mail uses the trash folder the mail server has, and Your activity names
settings in words.

- Android: an update from inside the app leaves **Full-screen call screens** as
  you set them. Until now every update turned them off, and calls showed only
  as a banner on the lock screen until you allowed them again. The update to
  this version is still installed the old way and turns them off one last time:
  allow them once more in Settings › Chat › **Calls on this phone**. Installing
  the app from a file in the browser or the Files app still turns them off;
  Android does that.
- Android: after you confirm an update, UniHub closes while Android installs
  it, and you open it again yourself. If Android does not install the update,
  UniHub says so.
- Your activity and Admin › Logs name a changed setting and its value as the
  settings pages do: "App lock › Ask again: Every time UniHub opens" instead of
  "app_lock_relock_after: 0".
- Deleting mail of a Sync account uses the trash folder the server has, also
  when the server does not mark it and calls it, for example, "Papierkorb" or
  "INBOX.Trash". Until now UniHub made a second folder, or refused. A folder
  UniHub has shown as an ordinary one stays one, and deleted mail goes there.

## 0.50.6 Large messages

How UniHub makes the plain text of very large formatted messages, for the
mail list, the search, notifications and AI access. Updating is recommended.

- The text of a formatted message without a text part is made in one quick pass
  when its HTML is longer than about 130,000 characters, or when it holds very
  many quotations and lists. In these messages the search and the preview no
  longer hold link addresses, list signs and the descriptions of pictures. The
  message itself looks as before, and messages UniHub has already loaded keep
  their stored text.
- The preview of such a message, and of a text part that holds HTML, starts with
  its words, not with its title or a hidden note, and a quotation in it stands
  on lines of its own.

## 0.50.5 Fixes from the test run

What a long test in the browser found in 0.50.4: pages that looked empty when
the connection dropped, sorting and deleting mail of a Sync account, and many
small things in looks, wording and the keyboard.

- When the connection drops while UniHub is open, every page shows the offline
  copy at once, as after a reload. Without a copy, or for a page the copy does
  not hold (Recordings, Music), it says that it could not be loaded, never that
  there is nothing. When the connection is back, the pages update by themselves
  in the same place, and a message you are writing stays open.
- The offline banner says that most changes need a connection. **Try again**
  stays in the open folder and says when there is still no connection, and
  starring a message offline says why nothing happened.
- **Sort now** for sender rules moves the messages of a Sync account again,
  also into a folder made in the last weeks.
- Deleting works on a Sync account whose mail server has no Trash folder:
  UniHub makes it there. If the server refuses, the notice names the missing
  folder and the account. **Move** offers a Sync account's messages only
  folders that its server has.
- The reading view of a message keeps the cells of a table apart: "3 | 240 €"
  instead of "3240 €", and a quotation ends its line. The same goes for the
  text of an HTML message in the list, the search, notifications, AI access, a
  quoted reply and the plain-text part of a sent message. Messages UniHub has
  already loaded keep their stored text for the list and the search.
- After you hand over your last calendar, UniHub makes one new Default calendar
  in the account you have, not a second empty account or a second calendar.
- An entry under an event's **Attendees** that is no email address is refused by
  name, and nothing of the change is saved.
- Two UniHub installations on one MariaDB server, each with a database of its
  own, both sync, remind and back up. Until now only the first one did, so a
  backup restored beside the live installation never started its background
  work. Installations on 0.50.4 or older still need the update for it.
- Mail: **Reply** and **Reply all** open with the cursor in the reply's text,
  above the quoted message, and **Forward** with the cursor in **To**, on a
  phone too.
- ToDo: **Add a subtask** in a task's menu puts the cursor into the new field,
  so what you type next is the subtask and no longer goes to the menu button.
- Mail › Manage folders: Enter in a folder's new name renames it and closes the
  field. The field used to open again with the old name.
- Mail with the keyboard: opening a message moves the focus to it, so Tab goes
  on with its buttons (**Reply** and the others) instead of the rest of the
  list, and **Back** returns the focus to the message's row.
- After you change your password, the sign-in page says **Password changed**
  and that all devices were signed out. It used to open without a word.
- Mail accounts at Microsoft and Google: a sign-in that is cancelled or refused
  ends on a page with the link **Back to UniHub**, in the device's light or
  dark colours. The installed app no longer has to be closed to leave it.
- While UniHub starts or restarts, the notice "UniHub is not answering right
  now" comes in English and German: the web server that writes it does not know
  your language.
- Mail: a row in Sent and Drafts names whom the message goes to ("To: …")
  instead of your own name, so the rows can be told apart.
- Mail, small things: the Starred view is titled "Starred", not "starred"; the
  sync panel shows no lone "0" beside an account that is not connected; the
  edit and disconnect buttons no longer lie over a paused account's state, and
  its empty Inbox says that the account is paused instead of asking for a sync;
  Search mail has one cross to clear it, not two; Manage folders says "1
  message".
- Admin › Backups opened right after a server start shows the backups as they
  are. It used to say "Off" and that the key is still to be made, with **Back
  up now** greyed out, until the page was loaded again.
- Admin › Backups: the reason of a failed run reads under **Last run** at the
  row's full width. A long one used to squeeze the label to a word a line and
  lie over the text beside it.
- The Activity log calls a new task "Created a task", not "Created an event".
- The rules notice and Settings › Profile no longer list what AI assistants may
  do while AI access is off.
- Admin › Security › Events names the answer of a changed **May AI assistants
  send mail and invitations?** in words instead of its stored value ("notice",
  "drafts", "unmarked").
- A required app lock says once what must be locked. The page used to repeat it
  ("… for Mail." and below it "Mail.").
- Wording and German layout: on a phone the text of "Noch kein E-Mail-Konto"
  keeps a margin and the title of the two-factor set-up no longer runs under
  the close button; the time zone choice reads "Zeitzone dieses Geräts", which
  fits its field; Admin › a person › Exports says that each export is removed a
  few days after it is ready, on the day its row names.
- Recordings: a downloaded recording is named by its name ("Memo.wav"), not by
  the time it was made.
- Search (Ctrl K) offers a Help article only when it is about your words (they
  stand in its title, search words or a heading). Articles that merely held the
  words somewhere used to stand among the results.
- Contacts: deleting the open contact no longer asks the server for it once
  more (an error in the browser's console only).
- Calendar: when you change the **Start** of an event you opened, its **End**
  moves with it and the event keeps its length, as in a new event, until you
  set **End** yourself. Save used to refuse with "The end must be after the
  start".
- Calendar, week with hours: a block only one line high shows its title first,
  and its time beside it only where both fit. The time used to be cut off in
  the middle, or to cut the title.
- Reference pictures replaced: Calendar's week, work week and strips (wide and
  low) and the required app lock prompt (phone), each in both themes, for the
  two changes above.

## 0.50.4 Screens and apps, fixes

Texts and layouts that were cut or untranslated, drafts and reminders that could
get lost in rare cases, and two gaps in the phone apps. No database upgrade.

- A red menu entry such as **Delete** can be read while it is highlighted: it
  takes the highlight's text colour, as the other entries do, in every look.
- On a tablet (768 px) Calendar shows its title and **All calendars** whole: the
  view switch and the period buttons go under the title where they do not fit
  beside it. The folded sidebar's **Aufmerksamkeit** takes two lines instead of
  being cut.
- On a narrow phone the sync line of a calendar account and the title of an
  export wrap instead of being cut, and the line under an export breaks between
  its parts. The sync line wraps in the sidebar too.
- Search (Ctrl K) names a message's folder as Mail does ("Inbox",
  "Posteingang"), not by its stored name ("inbox").
- Admin › Backups in German: a backup that did not run, or is off, for two
  reasons gives both in German. Earlier runs keep their half-English message.
- Admin › Security › Events names what a changed **App lock required** rule
  locks ("Whole app", "Mail, Contacts") instead of its stored value.
- Contacts in German: a refused date ("Geburtstag ist kein echtes Datum"), a
  missing custom label and too many values name the field in German.
- The calendar UniHub made, **Default** ("Standard"), still reads in each
  reader's language after it comes back from the bin or is handed over, until
  somebody renames it. One that came back or changed hands before this version
  stays "Default".
- In a week with hours, "from 05:30" on an event cut at the top is German in
  German ("ab 05:30"). An event that began the day before no longer shows that
  evening's time as if it were this day's: at the day's upper edge it is named
  by its title, and a block reads "from Wed 22:00".
- **Reload** under "Something went wrong on this page" fetches the page's code
  from the server again and replaces a damaged copy on the device. Before, such a
  copy was taken again at every start, and the page stayed broken.
- An email UniHub could not fetch, for example because it is too large, says so
  instead of looking empty. **Reply** and **Forward** no longer say that they go
  on once its text is here.
- A draft of another mail program that UniHub never fetched completely opens to
  be read, not in the composer, where it could not be saved.
- The same draft open in two windows, or on two devices: the older window no
  longer overwrites what the other one saved, text or files. It says so, and what
  was typed there goes on as a new message.
- A draft that was deleted, sent or saved again by its own mail program while it
  is open here: UniHub says so and goes on with your text as a new message,
  instead of refusing every save and **Send**. Nothing is sent before that notice.
- When the answer to the first save of a new email is lost on the way, the next
  save goes to the same draft instead of making a second one.
- Taking the repeat off an event no longer loses the reminders other people had
  set for all its dates: the date that stays keeps them.
- An event that was in the bin while its calendar got another owner comes back
  with the former owner's reminders for the former owner. The new owner no longer
  gets them.
- iPhone app: a contact of a book you may only read, merged with a card of your own
  in the Contacts app, keeps your numbers and addresses. The next sync leaves that
  card to you and puts UniHub's beside it; before, it removed what was yours.
- Android app: what you shared to UniHub and then discarded, saved or sent no
  longer comes back in the next email when you share again within ten seconds.
- Android app: when Android restarts the app's screen while **Connect** checks a
  server, for example after a change of the font size, the check starts again by
  itself instead of being dropped.

## 0.50.3 Calendar, contacts and backups, fixes

Fixes in Calendar, its reminders and the bin, and in the daily backup. No
database upgrade.

- In a week with hours, the row above the hours shows the start time of an event
  over several days on its first day only, as Month does.
- An event restored from the bin, also with **Undo**, brings back each person's own
  reminders, whoever deleted or restored it. In a group calendar every reminder
  is such a personal one.
- An event restored after its reminder was due sends that reminder only before
  the event starts, and it says how long that is from now.
- When all dates of a repeating event from a calendar server move over a clock
  change, every date keeps its hour, also the removed and the changed ones. A
  weekly event moved to another weekday no longer loses its first date or brings
  a removed one back.
- UniHub no longer moves all dates of an event that a calendar server repeats on
  fixed days of the month or year ("the second Monday") to another day: dates
  could vanish there. It says where to change them; one date can still be moved.
  The same goes for switching all dates between all day and a time of day where
  dates could vanish or removed ones come back.
- An all-day event or task keeps its number of days when its dates or those of
  the whole series move around a clock change, also in time zones whose clocks
  change at midnight.
- **Empty bin** beside a search says that it empties the whole bin, not only what
  the search found.
- A daily backup that failed and succeeded only after midnight UTC no longer
  takes the place of the next day's backup.
- Before a backup, UniHub asks for the free space this backup needs: not for the
  size of an older one that still had synced mail in it, and for large kept
  emails by their size.
- A change to a shared calendar's event at the moment the calendar gets another
  owner, for example because its owner deletes their account, is saved or asks
  you to try again. It could end in a server error, say that the event does not
  exist, or be lost without a word.

## 0.50.2 Mail, fixes

No database upgrade.

- A message that arrives just while you open Mail, or after you starred, read or
  moved another one, is in the list at once. Until now the folder could count it
  as unread while the list did not show it for minutes.
- When the connection breaks after you pressed Send, UniHub no longer says that
  the email was not sent. It looks what became of it, tells you when it was sent
  already and closes it; nothing is sent twice.
- The same for Send later and the send delay: once the connection is back, the
  email shows the time it is scheduled for.
- A scheduled email that you send at once and that the mail server refuses keeps
  its time.
- A scheduled draft shows its time also when you open it from the search, a task
  or a notification.
- **Discard** leaves a draft alone that you changed in another window or on
  another device since, and says so.
- While **Discard** waits for a send to end or works on a draft with files, it
  shows that. **Keep editing** is offered only as long as it still helps.
- **Send again** in a notice works also after you pressed Discard and then Keep
  editing.
- **Reply** and **Forward** on an email whose text is still on its way from the
  mail server wait for it, or go on without it when you say so. The new email is
  no longer empty without a word. AI apps are told that the text is missing.
- When a file stops a draft from being saved or sent, the message names the file.
- A draft that another mail program put into **Drafts** can be changed, sent and
  discarded. With the first change, or when you send it, UniHub makes it its own
  draft, with its files and Bcc recipients, and moves the original to Trash. One
  whose content UniHub does not have, or cannot decrypt, opens for reading only.
- The paper clip in the list stands only on emails that list a file when you open
  them, no longer on those that only show pictures in their text. Emails UniHub
  has stored already lose a wrong paper clip when you open them.

## 0.50.1 AI access, fixes

Fixes for AI apps connected to UniHub, most of them about files attached to
your email. No database upgrade.

- An AI app that reads a filled-in PDF form gets the words you see in its choice
  lists, "Germany" and not the code "1".
- For a scanned PDF form with nothing filled in, an AI app is told that the file
  holds no text, instead of getting "Agree: Off".
- An AI app also reads text that someone typed onto a page of a PDF, and its
  sticky notes. They are marked as comments.
- One damaged page no longer makes a whole PDF unreadable for an AI app: the
  text names the page and has the others.
- A text file with a few damaged characters keeps its umlauts and accents for an
  AI app; only the damaged ones are replaced.
- An AI app can look at the pictures shown inside an email's text, not only at
  attached ones.
- One person's large files no longer hold up another person's AI app: UniHub
  prepares files in turn by person. The same goes for MP3 exports of recordings.
- An AI app that answers an email which does not exist is told so, instead of a
  draft or a message that answers nothing.
- An event that an AI app adds without naming a calendar goes to your default
  calendar, no longer to your default task list.
- A task with a date that an AI app adds reminds you at its start, like one you
  make in ToDo.
- ToDo, Calendar and an AI app's task list no longer take minutes right after a
  calendar with thousands of events was connected.
- After Google or Microsoft refused an invitation from an AI app, the next try is
  a new invitation. After a lost connection it still goes out only once.
- An invitation whose event you deleted at Google after an unclear answer is no
  longer reported as sent when it is tried again: UniHub says that nothing went
  out.
- While **Administrator AI access** is off, an AI app connected for administration
  is offered no tools and is told why. Once it is on again, they are back
  without connecting anew.
- An AI app that opens an email of many megabytes gets the text of its first
  part and is told that more was left out.
- Sign-in handles every address in the same way.

## 0.50.0 AI access: files and recordings

No database upgrade. **An AI app that may read your mail can now read its
attachments too, also one you connected before this version.** To stop that,
set Mail to Off for it under Settings › AI access › Change.

- An AI app can read the files attached to your email: ask it to summarise the
  PDF in a message. It reads text files, HTML and PDFs, and sees pictures. It
  says so when it cannot open one: a Word or Excel file, an archive, a scanned
  PDF or one with a password.
- An AI app that can listen gets long recordings too, in parts of ten minutes in
  speech quality. Before, it was refused every recording over 8 MiB.
- An AI connection reads at most 120 files or parts of recordings an hour.
- When an AI app is connected to your account, your other devices show a
  notification that names it and opens Settings › AI access, where you can
  revoke it.

## 0.49.7 AI access

Fixes for AI apps connected to UniHub. No database upgrade.

- Connecting an AI app works in a browser without the app lock your
  administrator requires: sign in, confirm with your password and a code, and
  you are back in the AI app. UniHub itself still asks that browser for the lock.
- An AI app that gives a time UniHub cannot read, an end before its start or a
  value outside a tool's limits gets an error, instead of a list of the wrong
  days or a task with another date. It can list up to 200 emails at once.
- An AI app that marks an email without saying how is told so, instead of
  "changed".
- An AI app that asks for something that does not exist learns just that, also
  for a mail account or calendar it names to narrow a list.
- An AI app can open a finished task again. It can no longer mark an event done
  that is in a calendar ToDo does not show.
- An AI app that searches contacts learns whether more follow.
- A task an AI app makes with a date shows that date in ToDo, no longer **No
  date**. Tasks made before stay under **No date** until you, or the AI app, give
  them their date.
- An AI app that asks for your tasks gets what ToDo shows, also those with a date
  that nobody has started.
- An AI app that looks in a mail folder that does not exist is told so, and one
  that changes a draft can no longer empty its text by leaving it out.

## 0.49.6 Apps

Fixes for the Android app and the iPhone app. No database upgrade. **There is a
new iPhone app to install.** The Android app offers its update by itself.

Android:

- An email link with a very long text opens at once, with as much of the text
  as fits.
- The first server you connect to from a link is checked before the app uses
  it, as an address you type is.
- Two things shared to UniHub right after one another both arrive, also while
  the app is still starting.
- Signing out without a connection also stops contacts, notifications and
  widgets on the phone, not only the page. The iPhone app does the same.
- A server whose name has letters such as "ü" opens.
- On a phone without a screen lock the settings say that the UniHub PIN is set
  for this phone, not for a browser.
- Another app can share a contact card with UniHub, but not hand it other
  entries of the phone's contacts as a file.

iPhone:

- UniHub no longer closes when you open a notification from the lock screen or
  Notification Center.
- The first start after the server moved to 0.44 or later asks for your PIN.
- After **Change server** Face ID asks once, and an older question that was
  still open no longer unlocks UniHub.
- Signing out while UniHub has no access to contacts no longer leaves its
  contacts on the iPhone for good: they go as soon as it has access again.
- Turning contacts off holds, also when a sync starts at that moment.
- A card you merged with one of your own in the Contacts app stays when
  UniHub's contacts leave the iPhone, as long as it holds something UniHub has
  not taken over. What UniHub has taken over is in UniHub.
- The widgets show nothing from before a sign-out, keep the newest answer, and
  no longer say that a task could not be marked done when it was.
- "Not connected" in the iPhone's Settings follows its language.

## 0.49.5 Black page in Admin

One fix for the pages. No database upgrade.

- Choosing whether AI assistants may send mail (**Admin › Policies**) no longer
  turns the page black. The same could happen with the file pickers of
  **Admin › S/MIME**. No page can move out of the window this way any more.
- On a phone, a link to a task far down in ToDo no longer pushes the whole page
  up.

## 0.49.4 German and wording

German texts, cut-off labels and wording. No database upgrade.

- The names UniHub gives are in your language: the address book **Company**
  is **Firma** in German, the calendar account **Local Calendar** and its
  calendar **Default** are **Lokaler Kalender** and **Standard**. Nothing
  stored changes, and a calendar you named yourself keeps its name.
- File sizes use your language's decimal sign: "17,5 MB" in German.
- Search (Ctrl K): the second line of an event, a task or a recording is its day
  and time in your time zone and language, not a raw timestamp; a task without
  a date says "No date". Screen readers hear the window's name and its list in
  your language.
- The highlighted row of Search, of a menu and of a selection list shows its
  second line in a colour that can be read, in every look.
- German texts are no longer cut off: a section's description runs under its
  title and button on a phone, **Add a subtask** and a task's email have the
  row's width, the week's title is short ("15.–21. Juni"), and the choices of
  the contact import, a calendar's share level, the values under Admin ›
  Policies, the columns of Admin › People, a device's name and the entries of
  Settings show whole.
- Sentences that came out half English in German are whole: a backup that did
  not run, a refused restore from the bin, a contact field that is too long,
  the contact import's stop message, "Deleted person" in a notification.
- Wording: the window that saves changed rules names each rule with its new
  value, and Admin › Security › Events names them as Admin › Policies does;
  deleting a mail folder says what happens to its messages; the whole-app lock
  reads "UniHub is locked"; counts are in the singular where there is one
  ("1 calendar"), also for screen readers.
- The notice that a recovery code was used is no longer lost when the sign-in
  reloads the page into your language.
- A group's page has **Calendars and task lists** with **New calendar or
  list**; the window is headed by what it makes. **Add calendar account** calls
  the type that also imports a file **Subscription or calendar file**.
- An iPhone's lock is named "Face ID or Touch ID" or the iPhone's passcode in
  the device list and in the iPhone app's Settings.

## 0.49.3 People, administration, backups and AI access

Fixes for accounts, groups, Admin, backups and AI access. No database upgrade.

- When you delete your own account, the UniHub calendars and task lists you
  share stay with the people you share them with, as organisation calendars.
  The window names them before you confirm, and says that calendars from
  Google, Microsoft 365 or another server are only removed from UniHub.
- Signing in to a deactivated account no longer says that the account waits
  for approval: "Your account is not active. Ask an administrator."
- **Delete group** says what the members lose, the group's calendars and lists
  and what is shared with it, and where an administrator finds its calendars
  afterwards.
- **Deactivate** no longer promises that activating brings everything back: a
  calendar handed over or deleted while deactivating stays so.
- **Deactivate** and **Delete person** say when the list of what the person
  shares is loading or could not be loaded, and offer to try again.
- A window that asks for your password scrolls when it is taller than the
  screen, so its buttons stay within reach on a phone.
- **Search contacts** works in a shared address book's bin, by name.
- In a chat, "former colleague" stays on a deleted person's messages after a
  reload, and appears or goes at once when a colleague is deactivated or
  activated.
- A directory entry you are typing keeps your text when the entry changes on
  the server meanwhile.
- **Admin › Security › Events** has words for every entry, such as a downloaded
  backup, and says that a rule was removed instead of "to ?".
- **Admin › S/MIME** opens on Safari before 16.4.
- The notice about changed rules no longer says that a rule for one group
  applies to everyone on the server.
- Opening UniHub no longer makes two needless requests: for a call on a browser
  that is not in Chat, and for settings before anybody is signed in.
- The key file saved under **Admin › Backups** with **Save as file** is accepted
  by the restore command, and its text by the first run, as it is; before, only
  the bare key was.
- A daily backup that fails or is interrupted, for example by a restart, is
  tried again the same day: an hour later, up to three times.
- When no backup has succeeded for more than two days, administrators see it in
  the bell, until the next good one. Not while the daily backup is switched off.
- After a restore, **Admin › Backups** counts and offers only the backups that
  are in this server's folder, no longer those of the old server; the same for
  **Old personal backups**.
- With **Include synced mail** off, a backup is no longer refused for lack of
  space because of the mail it leaves out.
- Restoring a backup on a new installation no longer opens the sign-in page
  before the server is back when one request is lost, and a first request that
  fails is asked again.
- An AI assistant can change a contact it has read; sending back what it was
  given was refused.
- An AI assistant can move one date of a repeating event or the whole series to
  the bin; before, it was offered choices the server refused, and on a synced
  calendar it removed one date and reported the series gone.
- When a shorter **Longest connection** ends AI connections at once, the
  security log says so for each.
- An invitation an AI assistant sends keeps to the longest title of 255
  characters with UniHub's mark in front; a longer one is refused instead of
  reaching the calendar's server.
- An invitation sent again after its answer was lost does not go out twice, also
  when an AI assistant sends it; Google Calendar no longer calls it refused.
- When the **Connect** page refuses an AI app, it offers the way back to the
  app, which is told that it was refused.
- While AI access is off, a connected AI app is offered no tools.
- **Settings › AI access** says at a connection when a rule of the administrator
  blocks it now, for everything or for some kinds of data.
- The first start of a new version writes one line to the app log: from which
  version, to which, and which database steps ran.

## 0.49.2 Calendar and ToDo

Fixes for the calendar, tasks and their reminders. The first start runs a
short database upgrade; read the [upgrade guide](docs/UPGRADING.md).

- Reminders and other notifications no longer wait while the server prepares
  everybody's reminders again: showing or hiding a calendar, a new device or a
  reminder of your own touches only what it concerns, and one person who has
  Calendar switched off no longer slows it down for all.
- A device that turns notifications on is no longer sent reminders that were
  due before.
- An event or a whole calendar of your own restored from the bin or with
  **Undo** has your reminders again.
- An event over several days stands on every day it covers in **Month**,
  **Day**, the picked day's list and the week on a phone, not only on its first.
- An all-day event is on the same date for everyone it is shared with,
  whatever their time zone, and stays on it when you change yours.
- With **All day** on, **Start** and **End** of an event are dates only, and
  switching it off brings the times back.
- In a new event, and after a length button such as **1 h**, **End** follows a
  changed **Start** and keeps the length until you type an end yourself.
- On a night the clocks change, the length buttons set and show the time that
  really passes, and the second 02:30 of the autumn night is kept.
- An event in a calendar shared with you at **Times and titles** opens in a
  window headed "Event", no longer "Busy".
- The person a calendar or a shared address book belongs to is no longer
  offered among the people to share it with.
- **Delete account** on your only local calendar account is greyed out with
  the reason, instead of asking and then failing.
- A reminder an hour or more ahead reads in hours or names the day and time
  ("Event starts tomorrow at 09:00") instead of "in 1470 minutes", in your
  language. The day and time need a time zone saved under **Settings ›
  Profile**; without one it says the hours ("Event starts in 24 hours"). An
  all-day event names its day.
- Pages open faster with a long calendar: a page no longer loads all your
  events for its own reminders. It loads the coming 8 days, and only on a
  device with notifications on.
- A done or cancelled task stays done or cancelled when you edit it, with the
  time it was done, and its reminders stay quiet.
- The circle of a task on **Today** does what it does in ToDo: it takes a free
  task of your group's list, and is greyed with the reason where you may not
  change the task.
- A subtask of a done or cancelled task can no longer be taken; open the task
  again first.
- A search result for an event opens that event in Calendar, and one for a task
  shows that task in ToDo, instead of only opening the page.
- On a phone the subtasks of a shared list are readable again: "added by" and
  the due day go under a title that needs the room, and **⋯** stays on screen.
- On **Today** an event over several days names the weekday it started and the
  one it ends, as Calendar does.
- Ticking a subtask nobody has in a task's own list of subtasks no longer shows
  a notice each time; the box shows the state.
- In ToDo the keyboard's focus returns to the task after you assign it or close
  its **Edit task** window.
- The ToDo widget on Android shows an all-day task on its own day; one made in
  Germany could show a day early.
- Deleting the last calendar of your only UniHub account says that it cannot be
  deleted and how to hide it, and no longer sends you to **Delete account**,
  which is greyed out there.
- **New task** in ToDo starts with the list you are looking at, instead of the
  default list.
- On a phone the chip of the chosen list is scrolled into view in ToDo, also
  when a link opened that list.
- In German the week shows the whole word **Ganztägig** beside the all-day events
  instead of cutting off its start.
- The bin names the first five items deleted together, such as with a calendar,
  and counts the rest ("and 195 more") instead of listing every title.
- A tap on your own reminder for an event in a calendar shared with you opens
  the event, instead of saying that it was not found.

## 0.49.1 Mail

Fixes for reading, answering, writing and sending mail. No database upgrade.

- Links in the reading view (the default in dark looks) work: web links open
  in a new tab and email links in UniHub's composer, each with its address
  after its text.
- The date in an open message and in the header of a quote reads like the
  rest of the app: day first, 24-hour clock, in your language and time zone.
- **Mark messages as read: On reply** marks only the email you answered, not
  copies of it in your other accounts.
- The send delay counts from the moment the server takes the email: a device
  whose clock is wrong no longer sends late or is refused.
- Scheduled and delayed mail: a mail server that does not answer holds back
  only the mail of the person whose server it is.
- Sending from an account that is disconnected or has no password says so,
  and an email in **Drafts** that was not sent at its time shows the reason.
- Changing an account from Download to Sync no longer says that nothing will
  be removed, or that emails stay on the server when they are gone there: it
  names the emails of which UniHub has the only copy, and says that mail
  another app deleted on the server goes too and cannot be counted before. The
  confirmation of a Sync account from before 0.13 no longer calls all emails it
  removes gone from the server: some are older than the mail window or copies.
- **Reply** and **Reply all** go to the address a message asks to be answered
  at (its Reply-To), and the open message shows that address when it is not
  the sender's. This holds for older mail too, and for AI assistants.
- A formatted message with an attachment and no plain-text version has its
  text in the list, in the search and in a reply or forward. This holds for
  mail that arrives from now on.
- The mail list, also without a connection, and a reply or forward show text
  and no HTML tags for a message whose plain-text version holds HTML.
- A picture inside a message shows when the message writes its name with
  percent codes. An SVG inside a message stays left out: a small one can
  freeze the page.
- An open message lists every file it does not show in its text, and a forward
  takes these along. Before, files that some mail programs mark like pictures
  of the text, for example a PDF, were missing, and so was an SVG. This holds
  for older mail too.
- Enter in **To**, **Cc**, **Bcc** or **Subject** no longer sends the message:
  in an address field it ends the address, and only **Send** sends.
- **Send** pressed while the draft saves itself is no longer lost: it waits for
  the save and then sends.
- A message or a reopened draft that holds only a file, without a text, can be
  sent.
- **Discard** on a draft opened from **Drafts** drops only what was changed
  since it was opened. The draft stays as it was saved, with its files; before,
  it was deleted.
- **Discard** pressed twice no longer leaves a new message open with "Draft
  not found", and the question **Save this draft?** closes when its message
  was sent meanwhile.
- With a send delay, the notice with **Undo** stays until its time when another
  notice comes, for example after deleting an email.
- Without a connection, **Manage folders** offers no **Add** and no **Delete**,
  as it already offered no **Rename** and **Move**. A folder change confirmed
  while the connection goes fails and says so; it no longer runs by itself later.
- The same holds for every change in UniHub, for example **Send** or snoozing an
  email: without a connection it is refused at once, and nothing goes out later
  without you.
- When one of several files is too large, only that one is left out, by name;
  the others are attached. What another app shares is no longer lost when a
  message is started while UniHub is still loading: it goes into that message.
- **Forward** takes the message's files along; each can be removed. A reply or
  forward in formatted text quotes the message with its formatting and its own
  pictures; a reply leaves them out when they are more than 1 MB together.
  Remote images stay behind, so no tracking image is passed on. A draft whose
  pictures are too large to be saved says so.
- Settings › **Mail and rules** › **Open rules** lists every sender rule under
  **Your rules**, also paused ones and those for one account, and **Add rule…**
  takes any address or domain. A second rule for the same sender and account is
  refused.
- Opening a message with very large styles no longer freezes the page.

## 0.49.0 Security

Fixes from a security check of the whole app: signing out, sharing, mail,
chat, AI access, two-factor sign-in, the bin and backups. No database upgrade.

- Signing out without a connection now holds: this browser stays signed out,
  also after a reload, and ends the session on the server as soon as it can.
- Signing out empties Chat on the device at once instead of after the
  sign-out has finished.
- Two-factor sign-in: where it is required and the days to set it up are
  over, a download cannot be resumed and remote images do not load either
  until the person has set it up.
- Two-factor sign-in: the code that turned it on cannot be used to sign in.
- Sharing: the installed web app keeps nothing that is shared while nobody is
  signed in. It says "Sign in, then share again".
- Sharing: another website can no longer fill UniHub's composer. When the
  browser does not say where a share comes from, UniHub shows it and asks
  first.
- Mail: very large or oddly built emails, contact files and calendar files
  are read many times faster and hold up the server for everyone far less.
- Mail: remote images load only from the web ports 80 and 443.
- Mail: an email link fills in only the bare addresses, not names.
- Mail: an inline picture whose name starts like another's shows its own
  picture.
- Chat: a new passphrase rated weak is refused. A passphrase you chose
  earlier still opens your chats.
- Chat: a broken email link in a message no longer blanks UniHub.
- AI access: a draft or an email an AI app writes contains no images; the app
  is told to leave them out, and you can add them yourself.
- AI access: the page that connects an AI app shows the address it returns to
  on a line of its own, and an app's name can no longer change the text
  around it.
- AI access: a sign-in code an app uses more than once always ends the
  connection.
- AI access: an app connected as Administration cannot end a security
  finding about the administrator it acts for.
- Bin: deleting for good from the bin of a calendar someone shared with you
  also needs the rules for that calendar's owner to allow it.
- Contacts and Calendar: deleting a contact or an event that is not there
  answers "not found" instead of success.
- Calendar: a synced event whose description contains the words of a
  reminder is recognised as a meeting.
- Backups: a restore stops and removes what it wrote when the backup file was
  replaced by another one while it ran.
- Backups: the page that restores a backup on a new installation says that a
  backup file brings its own owner account, people and rules.
- When a page cannot be shown, UniHub says so and offers Reload; the rest of
  the app keeps working.

## 0.48.0 Help

UniHub explains itself: a Help page inside the app, in English and German.
No database upgrade.

- "Help" stands under Settings in the sidebar, on the phone's More page, in
  Search (Ctrl K) and on the sign-in page. It can be read without signing in.
- Every topic is written for two readers, chosen with a switch at the top
  right: "User" says how to get a thing done, "Admin" how it works and what
  an administrator can set. The device remembers the choice.
- The search also finds what other products call a thing ("recall",
  "unsend"), parts of German words and a word with one letter wrong. Search
  (Ctrl K) lists matching articles too. What you type into Help's own search
  stays on the device.
- Articles show pictures of the app in the look you have chosen.
- A small "?" opens the matching article where people get stuck: Download or
  Sync, the chat passphrase, sharing, the ToDo board, Admin › Policies,
  Backups, the Google and Microsoft set-up and AI access.
- The articles are in English and German whatever the app's language is; a
  switch on the page changes them. How Help is written and checked is in
  [Help](docs/HELP.md).
- For whoever maintains or extends UniHub: [spec sheets](docs/spec/README.md)
  hold the facts behind every article, one entry each: the path, the limits
  and messages, how it works and the rules that change it.
- Four screen texts said more than the app does and are corrected: Download
  mode leaves the emails on the server as they are (folders you create,
  rename or delete still change there), sender rules move mail when you
  press Sort now, and what an administrator does for a person, a saved rule
  and a corrected directory entry are recorded in the security log.
- German: the contact import's "Für alle" buttons say "Hinzufügen",
  "Zusammenführen" and "Überspringen"; they read "Als" and "Mit".
- Reference pictures: 238 are replaced. Every wide picture, the folded
  sidebar and the low window show "Help" under Settings; the chat passphrase,
  the ToDo board, the share dialogs, Admin › Policies, Backups, the Google
  and Microsoft set-up and the Download or Sync choice show their "?"; and
  four pictures show a corrected screen text.

## 0.47.5 Sharing into UniHub

Share to UniHub from other apps, in the Android app and in the installed
web app. The Android app needs this version for it; older apps keep
working without it. No database upgrade. The iPhone app needs no update.

- Text, links and files shared to "UniHub" open a new email with the text
  as its start, a shared subject as its subject and the files attached.
  Nothing is sent by itself.
- A calendar file goes to Add to Calendar and a contact file, such as one
  Android's Contacts app shares, to Add to Contacts, which shows what the
  file holds before anything is written; both can go into an email instead.
- Android also opens calendar and contact files with UniHub from the Files
  app or a download. The installed web app is a share target in Chromium on
  Android and desktop; a share waits through signing in and is offered
  once, for up to ten minutes there. See [Android](docs/ANDROID.md#sharing-to-unihub)
  and [the web app](docs/PWA.md#sharing-to-the-installed-web-app).

## 0.47.4 Remote images

Remote images in mail now load through UniHub, so senders never see your
address or device. How it works is in [Email privacy](docs/OFFLINE.md#email-privacy).
No database upgrade. The Android and iPhone apps need no update.

- UniHub's server fetches a message's remote images and hands them to the
  reader; your browser or phone no longer contacts the sender's servers.
  The sender can still tell that the message was opened, from UniHub's
  server.
- New setting, Settings › Mail › Reading: **Remote images**. "Load, except
  trackers" is the new default; "Load all" and "Block" (the behaviour until
  now) are the other choices. Each message can still show or block them.
- Images of 2 by 2 pixels or smaller are tracking pixels and are not shown.
  Only PNG, JPEG, GIF, WebP, AVIF and BMP pictures up to 5 MB are shown;
  UniHub fetches nothing from private network addresses.
- Reference pictures: `settings-mail-signing-wide-*` and
  `settings-mail-swipe-phone-*` are replaced (the new row moves the sections
  below it by less than a pixel).
- German: the quiet hours of 0.47.3 read "Zeitraum", and an end before the
  start "geht über Mitternacht hinaus".

## 0.47.3 Reading and quiet hours

When a message counts as read, and quiet hours per mail account. How it
works is in [When a message counts as read](docs/MAIL_SYNC.md#when-a-message-counts-as-read)
and [Notifications](docs/PWA.md#enable-notifications). No database upgrade. The Android
and iPhone apps need no update.

- Settings › Mail › Reading has "Mark messages as read": On open (as
  before), On reply (when a reply or a reply to all is sent, also a
  scheduled one; a forward does not count) or Manual only. Read and
  Unread, bulk read and the read swipe work in every mode. An AI app with
  Read and write for Mail can change it as well.
- Each mail account can have quiet hours (Settings › Notifications, off by
  default): from a start to an end time, over midnight too, in the time
  zone of Settings › Profile. During them the account sends no new-mail
  notifications to browsers or the Android app; the mail still arrives,
  and a notification held back is not sent afterwards.
- Reference pictures: `settings-mail-swipe-phone-*` are replaced again (the
  new Reading row moves the section by less than a pixel).

## 0.47.2 Email links

Email links open UniHub's composer. No database upgrade. The Android and
iPhone apps need no update.

- An email link now opens UniHub's composer by default, filled with the
  link's addresses, subject and text; nothing is sent by itself. This holds
  in Contacts, inside a message and in chat, also in the Android and iPhone
  apps. To open email links in the device's mail app instead, choose it in
  Settings › Mail › Email addresses; a choice saved there earlier is kept.
  Without Mail or a mail account they open there anyway.
- In chat, email addresses and `mailto:` links in a message are links.
- On a computer, UniHub can be the browser's email app, so email links on
  other websites open its composer: the installed web app offers it in
  Chromium-based browsers, and Settings › Mail › Email links on other
  websites asks Firefox and other browsers that allow it. Safari does not.
  Signed out, an email link opens the composer after signing in.
- Reference pictures: `settings-mail-swipe-phone-*` are replaced (the new
  row above moves the section by less than a pixel).

## 0.47.1 Event length

Buttons for an event's length and a default length for new events. How it
works is in [Calendar](docs/CALENDAR.md#notifications-and-offline-reading). No database upgrade. The Android
and iPhone apps need no update.

- An event's window has buttons under Start and End: 15 min, 30 min, 1 h and
  2 h set the end from the start, and "All day" replaces the switch of that
  name. An end typed by hand works as before.
- Settings › Calendar and ToDo has "Default length for new events": the same
  lengths as buttons, or any number of minutes. It starts at one hour, the
  length new events had so far. An AI app with Read and write for Calendar
  can change it as well.
- Reference pictures replaced for the event's window on a phone (a custom
  repeat, an event read by a contributor): the length buttons stand where
  the "All day" switch was.

## 0.47.0 Send delay

A send delay to undo a sent message, and shorter Send later times. How it
works is in [Scheduled send](docs/MAIL_SYNC.md#scheduled-send). No database
upgrade. The Android and iPhone apps need no update.

- Send delay (undo send): Settings › Mail › Send delay holds every message
  for 30 seconds, 1 minute, 5 minutes or 15 minutes before it goes out. Send
  closes the composer with "Sending in …" and Undo, which keeps the message
  as a draft and opens it again. The arrow beside Send then offers "Send
  now". A message waiting this way is a scheduled draft in Drafts, so it
  still goes out if the browser is closed. While Mail's background work is
  paused, Send sends at once. Off by default. An AI app with Read and write
  for Mail can change it as well.
- Send later offers "In 1 minute" and "In 15 minutes", and scheduled
  messages go out within a few seconds of their time.

## 0.46.0 German

UniHub in English and German: each person chooses, or follows their device,
and an administrator sets the default for devices in other languages. How it
works is in [Languages](docs/LOCALISATION.md). No database upgrade. The
Android and iPhone apps need an update: their own screens are now German on a
German phone; older apps in the window keep working.

- UniHub can speak German. Settings › Profile has "Language": Same as this
  device (the default), English or Deutsch; the page reloads in the new
  language. Administrators set the default language for devices in
  another language under Admin › Server settings. Refusals, notifications
  and UniHub's own mails follow each person's language.
  Dates, times and numbers follow the language. What people and providers
  wrote (names, subjects, folders) stays as it is. The Android app's own
  screens and notification channels, and the iPhone app's own screens and
  its page in the iPhone's Settings, follow the phone's language
  ([Languages](docs/LOCALISATION.md)).
- Reference pictures: the four Admin › Server settings pictures show the new
  Language section.
- Reference pictures: 45 screens in both themes changed by a few to 405
  pixels, with the same words. Their English sentences are one text now where
  they were several pieces, which moves letters by a fraction of a pixel:
  first run, setup link, reset password, merge review, the ToDo board, the
  assignee picker, a failed ToDo refresh, a shared book's share dialog, an
  offered calendar, an account's calendars; in Admin backups, policies, a
  group's policies, chat retention, security review, the activity log, server
  mail, S/MIME, a person; a chat's earlier messages, the people of a chat, a
  device that waits for Chat with and without its code, the devices list, a
  mail conversation, pinned folders, a folder's Move, a Google, an Exchange
  and a Microsoft mailbox on a phone, mail signing.
- Reference pictures: a shared book's share dialog in both themes, where the
  iPhone app's text for "On my phones" meets the one-text sentences.

## 0.44.2

Repository layout only: nothing changes in the app. No database upgrade. The
Android and iPhone apps need no update.

- The security policy is now [.github/SECURITY.md](.github/SECURITY.md), the
  licensing in [licenses/](licenses/LICENSING.md) and the project decisions
  in [docs/agents/](docs/agents/PROJECT-PREFERENCES.md); two unused files
  are gone. The image keeps the licence files in `/app/licenses/` under
  their old names.

## 0.44.1

Chat and sign-in fixes. No database upgrade. The Android and iPhone apps
need no update.

- Chat: a browser now deletes its chat messages when its session ends, not only at sign-out; signing in again loads them from the server.
- Sign-in: while UniHub cannot reach its database, a page says the server is unavailable instead of signing out.

## 0.44.0 iPhone app

The iPhone app: UniHub on iOS 26 or later, around the same web pages as the
Android app, installed with Sideloadly until it is in the App Store. How to
install it and what it can do are in [iPhone app](docs/IOS.md). No database
upgrade. The Android apps need an update for the lock fix and for
notifications that open without a reload; older apps in the window keep
working.

- **The iPhone app.** Connect to your server and sign in as in the browser.
  With a 0.44 server it locks with Face ID, Touch ID or the passcode, shows a
  black page in a screenshot where the administrator forbids screenshots and
  always in Chat, opens, shares and saves files through the iPhone's own
  sheet, keeps your contacts in the iPhone's contacts both ways (nothing done
  on the iPhone deletes a contact in UniHub), and shows chat notifications and
  rings calls while it is open. `UniHub-full.ipa` adds Calendar and ToDo
  widgets and is experimental. With an older server the app works as a
  browser and says so.
- **Not on the iPhone yet:** notifications and ringing while the app is
  closed. Add UniHub to the Home Screen from Safari for notifications while
  it is closed; it is a second install with its own sign-in.
- **The server** announces the iPhone app in `GET /api/version`
  (`ios.minApp`), lists it in Settings › Security › Devices as an iPhone app
  and its requests as "iPhone app" in the Activity and security logs.
  A device's kind and app version are now also brought up to date at its next
  changed lock report, not only at sign-in.
- **On an iPhone's Safari**, the install card and Settings › Offline reading ›
  Install offer the iPhone app with the install guide and **Open in app**,
  and the steps to add UniHub to the Home Screen.
- **Inside the iPhone app**, Settings › Offline reading shows what this
  install can do and when it expires, and **Contacts on this iPhone**;
  Settings › Notifications, Settings › App lock and Settings › Chat speak of
  the iPhone.
- **A tapped notification or widget** opens its page without reloading UniHub
  when the page is ready, in the Android app too, so a running call and
  unsaved text stay. On a page with unsaved work (a running recording, an
  unsaved backup key) it asks first whether to leave.
- **A Mail attachment** asked for in the Android or iPhone app whose download
  arrives after the lock fell due, with Mail or the whole app locked, is no
  longer handed over.
- **Android app:** a file for Open with or Share that is ready only after the
  lock fell due no longer opens over the lock.
- **Shared address books:** "On my phones" now says it applies to the UniHub
  apps; on Android the books stay read-only.

## 0.43.0 AI access

AI access over MCP: an administrator can let people connect an AI app, such
as an assistant in the browser or on a phone, to their own mail, contacts,
Calendar and ToDo and recordings. It is off by default, never reaches chat,
and every change an app makes is in the Activity log. How it works is in
[AI access](docs/AI_ACCESS.md). One database upgrade. The Android apps need
no update.

- **Turning it on.** Admin › Policies has an "AI access" group. Turning it
  on needs the Activity log on (which then cannot be turned off while AI
  access is on), shows what the organisation must check first and asks for
  the address AI apps reach UniHub at. The administrator sets the most a
  connection may do (Read, or Read and write) and each module's level;
  groups can only lower them, so a "No AI" group leaves people out. The
  longest connection (90 days by default) and the connections per person
  (3) are installation rules; making them stricter also reaches existing
  connections.
- **Connecting.** In the AI app, add UniHub as a connector with the address
  from Settings › AI access. The app opens UniHub's Connect page; a person
  who is not signed in signs in first and comes back to it. They choose
  each module at Off, Read or Read and write within the administrator's
  levels and how long it lasts, then confirm with their password and an
  authentication code; two-factor authentication is required. UniHub is
  its own OAuth sign-in server for this (OAuth 2.1 with PKCE; apps register
  themselves).
- **Settings › AI access** lists the person's connections with Change and
  Revoke. Less access is saved at once, more needs the password and a code.
  It stays listed while a connection is left to revoke. Administrators see
  and revoke a person's connections under Admin › People.
- **What an app can do.** List, search and read (a message as text, a
  recording's audio up to 8 MiB); at Read and write also create, change,
  move, flag or set state, move to the bin or Trash, mark favourites,
  create and change calendars and task lists, share them, give tasks to
  people and change the module's own settings, each through the same checks
  as the app. Never: chat in any form, deleting for good, emptying the bin,
  Delete data, removing accounts, or any security or sign-in setting.
- **Mail an app sends.** A new rule, "May AI assistants send mail and
  invitations?": drafts only, with UniHub's notice (the default: "An AI
  assistant sent this message on behalf of …" at the top of the mail and
  "[AI assistant for …]" before an outside invitation's title), or without
  it. A draft the person sends from UniHub carries no notice. In a European
  time zone the rule shows a note on the EU AI Act. Tasks given and shared
  calendars changed through an app say so in their notification.
- **Administration tools**, when the administrator allows them: an
  administrator's administration connection reads health, people and groups,
  devices, security events, the Activity log, the app log, findings and
  network labels, and can activate or deactivate a person, sign out
  devices, change group members, review findings and replace a network
  label. It never deletes, never changes roles, backups, policies, sign-in
  methods or invites, and cannot act on its own person.
- **Ending and recording.** A connection ends on its date, when revoked by
  the person, an administrator or the app, and wherever the person's
  sessions end; an administration connection also when its person stops
  being an administrator. An instance restore brings back no connection.
  Connections made, changed, revoked, refused and used are security events;
  Admin › Security › Events and the Activity log filter by the source "AI
  assistant" and name the connection.
- **Activity log.** A contact marked or unmarked as a favourite, and a
  calendar created or changed, are now noted, from the app as well; showing
  or hiding a calendar is not. A shorter "Keep entries for" in Admin › Logs
  says that older entries are deleted.

## 0.42.1

Group calendars and group ToDo lists are separate, the ToDo board is
redrawn, and connected Microsoft 365 and Google accounts send and answer
meeting invitations. One database upgrade. The Android apps need no update.

- Group calendars start without automatic ToDos or attendance prompts.
  Managers can create a group task list separately. Members can take an
  unassigned task or hand their own task back; starting a task or
  subtask nobody holds gives it to them, and moving it back to To do
  frees it.
- The whole group edits a new group ToDo list. On upgrade, every existing
  group ToDo list where the group has "Can add subtasks" gives the group
  "Can edit"; any other level stays, and a manager can lower it again.
  Group calendars from before 0.42.1 have ToDos on, so they count as
  ToDo lists here. "Can edit" covers the whole calendar: members can then
  also change and delete its events.
- The ToDo board has three views: By project (new, the default) shows every
  project with all its subtasks on one screen, By state and By person are
  redrawn. Titles are edited in place, and "Open task" in each item's menu
  opens the task's window on every screen; the card beside the board is
  gone, since the board itself now shows what it held. In the assignee
  picker Me comes first and Nobody last.
  Reference pictures: `todo-board-wide-*`, `todo-board-phone-*`,
  `todo-board-all-wide-*` and `todo-assignee-picker-wide-*` are replaced;
  `todo-board-state-wide-*`, `todo-board-state-phone-*`,
  `todo-board-person-wide-*` and `todo-board-person-phone-*` are new;
  `todo-board-task-wide-*` is removed.
- Share busy times with titles. A level given to one person now replaces
  what their groups and Everyone give them; owners and managers keep
  their rights, and earlier personal grants keep adding to group access.
- Send one-off invitations with optional Teams or Meet links, check and
  reply to supported invitations and grant primary calendar access from
  a connected Microsoft 365 or Google account. See the [limits](docs/CALENDAR.md#calendar-collaboration).
- Import simple iCalendar files into their own calendars, find a subscription
  link in HTML or copy a subscribed date to a personal calendar.

## 0.42.0

The instance backup is on by default and is the one way back; personal
backups give way to Export my data ([Backups and data
recovery](docs/DATA_RECOVERY.md)). One database upgrade. The Android apps need
no update.

### Changed

- The instance backup is on by default: every night to
  `/app/uploads/instance-backups`, with a key UniHub makes and shows once to
  an administrator. `INSTANCE_BACKUP_DIR` and `INSTANCE_BACKUP_KEY` stay
  optional; the daily run stays off where an administrator switched it off.
  Backups stay off, and say why, when `/app/uploads` is not a mounted volume.
  A run there leaves 1 GiB or 5 % of the disk free, and stops rather than
  use that room.
- A backup leaves out the Sync-mode mail the providers still hold; it
  downloads again after the accounts reconnect. "Include synced mail" puts
  that mail back in. Download-mode mail is always in.
- A backup carries the server's `ENCRYPTION_KEY`, so the instance key alone
  restores stored passwords, sign-in keys and S/MIME keys on a new
  installation with keys of its own.
- Personal backups and their restore are gone, with their five rules; the
  instance backup is the one way back. The upgrade deletes no file: the old
  archives stay until an administrator removes them with "Remove old personal
  backups", which removes only the files the old backups named and counts
  what it leaves. The rules notice shows once if an administrator had set one
  of the backup rules.
- Admin › Instance backup is now Admin › Backups (the old address leads
  there), and Settings › Backup and restore is now Settings › Export my data.
  The bell asks an administrator to save the backup key and says when
  backups are off. Before a mail account switches to Sync, the dialog links
  to Export my data instead of offering an account backup.

### Added

- "Export my data": a person's own mail (.eml), contacts (.vcf), calendars
  and tasks (.ics) and recordings in one password-protected ZIP that 7-Zip
  and other archivers open. Sync-mode mail and provider calendars are left
  out unless chosen; Download-mode mail is always in. The password shows once; the export is deleted
  after 7 days or with "Delete now". One export is made at a time per person. A new rule, allowed by default, can
  forbid new exports for everyone or for a group.
- A backup downloads from Admin › Backups after the administrator's password,
  recorded in the security log.
- "Replace the key": a new key, shown once; older backups keep needing the old
  one and are marked.
- On a new installation its owner can restore a backup from the backup folder
  after signing in, instead of starting empty.
- Reference pictures: sixteen new ones (Admin › Backups with and without the
  key card, Settings › Export my data and the first-run page, Wide and Phone,
  Dark and Light). The Policies pictures changed by the backup rules and the
  export rule, every other picture that shows the Settings or Admin list by
  the two renamed entries; the two Backup and restore pictures are gone.

## 0.41.1

Documentation only. No database upgrade; personal backups stay at data schema
10. The Android apps need no update.

### Changed

- The README is a short product and install guide. The detailed feature list,
  the limitations and the encryption and privacy reference moved to
  [Features](docs/FEATURES.md), [Limitations](docs/LIMITATIONS.md) and
  [Encryption and privacy](docs/ENCRYPTION.md) (#399).

## 0.41.0

Security checks, Recent sign-ins, an optional Activity log and the server's
log in Admin ([Security and logs](docs/SECURITY_AND_LOGS.md)). One database
upgrade; personal backups stay at data schema 10. The Android apps need no
update.

### Added

- Security checks flag many failed sign-ins from one network or on one
  account, a sign-in right after failed attempts, a sign-in on a new device,
  sign-ins from a network labelled Flag, two-factor and role changes on an
  administrator's account, and, while the Activity log is on, one person
  binning, moving or deleting 500 items or more in ten minutes. Nothing is blocked. Devices in use at the upgrade
  count as known, so the upgrade flags nothing.
- Admin › Security: Review the flagged items (Acknowledge all, Fine, or End
  it to sign that device out, optionally deactivating the account), Events,
  Networks with labels that mark address ranges Allowed or Flag, and Checks
  with a switch for all checks and one for each.
- Administrators see flagged items in the bell and get a notification for
  each, except a member's sign-in on a new device. A person is told "New
  sign-in to your account" for a sign-in on a new device or right after
  failed attempts.
- Settings › Security and devices › Recent sign-ins: the last 20 sign-ins
  and failed attempts on your account, with "That wasn't me", which signs
  that device out, tells the administrators and asks for a new password.
- The security log also records failed sign-ins with an address that has no
  account (kept only as a keyed hash), wrong two-factor codes, spent attempt
  budgets and refused requests, each with its device and whether it came
  from a browser or the Android app.
- Trusted proxies can be set in Admin › Security › Checks, which shows the
  address UniHub sees; a saved value takes the place of
  `TRUSTED_PROXY_CIDRS` without a restart.
- Addresses and device details in the logs are erased after 90 days by
  default (30, 90, 180 or 365).
- Activity log, off until an administrator turns it on in Admin › Logs: what
  people change (moves, deletions, sends, shares, chat messages written,
  calls started and more), and what the mail or calendar server in sync or
  UniHub's own jobs changed, with who, from where and from which device.
  Entries hold ids, counts and folder, calendar or list names, never
  subjects, titles, text or addresses, and nothing anyone only reads.
- Settings changes are in the Activity log: which settings, and from and to
  only for on/off, choice and number settings.
- While the Activity log is on, everyone is told "Your administrator keeps a
  record of your actions." in the rules notice, with what is and is never
  noted under Settings › Security and devices › Your activity, where each
  person sees their own entries. Administrators see everything, with filters
  by person, module, source and item number; the managers of a shared
  calendar, task list or address book see its changes in the share dialog.
  Entries are kept 90 days by default (30, 90, 180 or 365); turned off, the
  earlier entries stay until they reach their age.
- The server writes its log to a file a day in the uploads volume (`logs/`),
  kept 14 days and in no backup. Admin › Logs › App log searches it by level,
  section, provider, person and text over up to 14 days (asking first past
  7), 200 lines at a time, and downloads a day's file.
- The app log's level is set in Admin: Debug adds detail and goes back to
  Normal by itself after 24 hours. `UNIHUB_LOG_LEVEL=debug` starts in Debug.
- A mail or calendar server's own error text stays in the app log line.

### Changed

- The list "Activity" at the end of Server settings is now Events in Admin ›
  Security, with filters by kind, person and source.
- The web server's access log no longer writes query strings or the tokens
  of file download links.
- Server log lines, on the console and in the app log, name the request as
  `request_id` (was `requestId`); the `requestId` in a server error's answer
  is unchanged ([upgrade note](docs/UPGRADING.md#0410-security-and-logs)).
- Reference pictures: twelve new ones (Admin › Security at Review, Admin ›
  Logs at Activity and Settings › Security at Recent sign-ins, Wide and Phone,
  Dark and Light). Every picture that shows the Admin list changed by its two
  new entries, and the Devices picture by the sections under it.

## 0.40.32

One small change. No database upgrade; personal backups stay at data schema 10.
The Android apps need no update.

### Changed

- Mail: Download mode is marked experimental. The mode picker and the switch
  that deletes mail on the server say it is not a backup and that UniHub has no
  reliable export yet; use it only for mail you can afford to lose. Sync mode
  and existing accounts work as before (#386).

## 0.40.31

Two small fixes. No database upgrade; personal backups stay at data schema 10.
The Android apps need no update.

### Fixed

- Offline, the banner no longer says "read-only": some changes, such as ticking
  a task done, are kept and sent when you are back online (#393).
- Creating an event or a task no longer sends a "New Calendar Event" or
  "New ToDo" notification to your own devices. People who follow changes to a
  shared calendar, and the person a task is given to, are still notified (#394).

## 0.40.30

Calendar and ToDo fixes. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Fixed

- Creating a calendar at a provider again after a lost connection no longer
  makes a second calendar, the switch of a calendar that was taken out turns
  off once the server is done, and offline the error no longer says the
  calendar "may already exist". Microsoft 365 refuses a colour outside
  Outlook's nine instead of dropping it silently (#363).
- An event opened from a notification ticks its hidden calendar also on a
  device without a saved calendar layout (#362).
- Copying a calendar layout to another device keeps the last change of two
  quick saves, and a layout too large to copy says so (#361).
- A calendar new to a device starts hidden when its account hides it (#325).
- Repeating events: "Does not repeat" can be chosen together with another
  calendar, the repeat interval can be cleared while typing, and a series
  restored with replace no longer shows its first date twice (#352).
- After a calendar is handed over, the previous owner's reminders also cover
  dates added to a repeating event later (#350).
- ToDo: a project board opened from the all-lists board goes back to all
  lists (#358).
- ToDo: quick state clicks on a slow connection end on the last click (#359).
- ToDo: Undo of "Move to another time" for a task ticked done meanwhile no
  longer marks it done again or notifies the person who gave it twice (#342).

## 0.40.29

Android app fixes. No database upgrade; personal backups stay at data schema
10. Update the Android app to get them; older apps in the window keep working.

### Fixed

- Android's Back goes back one step at a time, like a browser: it closes an
  open dialog or menu, then the open message (asking first about an unsaved
  reply), then returns to the screen you were on before. It leaves the app only
  when there is nothing left to go back to (#369).
- An email link opened while Android recreates the app still opens the
  composer (#346).
- Sharing or handing over a file with a very long name in a non-Latin script
  works; the name is shortened to what Android allows (#356).
- After you allow full-screen call screens in Android's settings, UniHub shows
  that at once when you come back, without a restart (#374).
- Widgets: an invitation held in two calendars shows in each, an event still
  running since yesterday shows under today, and a server error no longer says
  "No connection" (#351).
- Phone contacts sync is also offered to people who only have shared address
  books (#345).
- A star, ringtone or "send to voicemail" set on the phone for a shared
  address-book contact survives the next sync (#344).
- A contact stored by a much older app version and deleted on the phone is
  deleted in UniHub too (into the bin) instead of coming back (#343).

## 0.40.28

Mail folder, compose and chat fixes. No database upgrade; personal backups
stay at data schema 10. The Android apps need no update.

### Fixed

- The To field suggests a teammate or a contact from a book shared with your
  team even when more than eight other contacts contain the typed letters:
  matches at the start of a name or address now come first (#371).
- Files waiting above the chat message field stay with their chat when you
  open another one, and a recording that ends while you edit a message waits
  in that list instead of being lost. A reload still clears the list (#355).
- After a mail folder is deleted, or a saved draft is sent, the Inbox and
  Drafts lists on your other devices update at once (#378).
- A folder move that the mail server refuses late no longer leaves the
  folder's "moving" dot behind (#321).
- Pinned folders match what is saved after a failed or quick pin change, and
  reordering pins in All accounts keeps a pin on another account's folder
  (#360).
- Manage folders: Move opens with nothing chosen for a folder whose parent
  cannot be picked, Rename and Move are greyed out offline, the focus returns
  to the folder's button, and a refused move says "Folder not moved" instead
  of "Mail sync failed" (#322, #323).
- A folder already gone on mail servers that answer only "does not exist" can
  be deleted from the list (#341).
- A folder renamed in another mail program takes over the old folder's pins
  and rules only when it holds exactly the old folder's mail (#364).

## 0.40.27

Mail no longer looks busy when nothing is loading, and several mail and layout
fixes. No database upgrade; personal backups stay at data schema 10. The
Android apps need no update.

### Fixed

- Mail, ToDo and Contacts no longer show the thin moving line under the page
  title while they quietly check for changes behind a list that is already on
  screen. Calendar shows it only while a month's events have not arrived yet.
  A failed refresh still says "Could not update".
- Mail asks the server less often: while the live connection is up, opening
  Mail again does not reload the list, a routine folder check that found
  nothing new no longer reloads every list, and a finished sync no longer
  reloads them a second time. New mail, moves from other devices, a returned
  snooze and a scheduled send still appear on their own.
- With Conversations on, Mark read, Mark unread, Delete, Move and Delete for
  good act on every message of a ticked conversation in that folder, not only
  on its newest message (#339).
- The reading view shows the message's text instead of raw HTML when a sender
  put HTML into the plain-text part, and keeps the address of each link
  (#370).
- Two quick mail changes no longer lose the refresh of the folder list (#368).
- In a window less than about 1000 px tall, the sidebar's pages stay in place
  and only the open page's lists scroll (#320).
- On a phone, a notice on the sign-in and set-up pages sits at the bottom of
  the screen instead of 68 px above it (#326).

## 0.40.26

Mail and Calendar open faster on what UniHub already has. No database upgrade;
personal backups stay at data schema 10. The Android apps need no update.

### Fixed

- The message list no longer counts the whole folder before showing a page.
  Its footer now reads Previous, "Page 2", Next, as in Conversations; Next is
  offered only when another page exists, also after a last page that is
  exactly full. Search reads "Results for …" and the unread filter "Unread
  only", without a number.
- Calendar asks for its events once, and only for the calendars you have
  ticked, also in a browser that has not opened it before. A calendar someone
  stops sharing with you leaves the screen at once.
- In a browser that has not opened Calendar before, it starts on today in
  the time zone set in Settings, not the device's.
- A calendar sync that found nothing new refreshes only the account's sync
  status, not every event on screen.
- A message whose content is still downloading from the mail server shows as
  loading in the reader instead of "(No content)", and appears when it arrives.

## 0.40.25

A faster inbox in large mailboxes. No database upgrade; personal backups stay
at data schema 10. The Android apps need no update.

### Fixed

- The message list reads only the page it shows instead of sorting the whole
  folder first. Messages received in the same second may swap places.

## 0.40.24

Calendar days in your own time zone. No database upgrade; personal backups
stay at data schema 10. The Android apps need no update.

### Fixed

- When the device's time zone differs from the one set in Settings, the
  month, the Day view and the picked day's list now place all-day events and
  events near midnight on their day in the Settings zone, load the events
  early on the first day of the period, and mark today by that zone too.

## 0.40.23

Mail folders, moved and renamed. No database upgrade; personal backups stay at
data schema 10. The Android apps need no update.

### Added

- A folder on a mail server can be moved in UniHub. Drag it onto the middle
  of another folder of the same account and it stands inside that one (the
  row takes a ring while you hold it there); under "More folders" a line
  shows where letting go would take it to another level, the top level
  included. With the mouse after 4 px, on a phone after holding the row.
- Manage folders has Rename and Move for every folder of your own on a mail
  server: a new name, or the folder to stand inside, or "Top level". This is
  the way with the keyboard and a screen reader.
- The folder's messages, their read, star and snooze state, its pins, its
  sender rules and its notification choices stay, in Download and in Sync
  mode, and nothing is downloaded again. Its subfolders move with it.
- The list waits for the mail server: the folder keeps its place, marked with
  a small hollow dot, until the server has answered. The notice then says
  where it went, with Undo. A refusal says why (a name that exists there, a
  folder that changed on the server, a server that says no) and nothing
  changes. When the mail server takes longer than 25 seconds the notice says
  the folder is still moving, and the list follows once it has answered.
- System folders, an account's own Junk, Sent or Archive folder, folders
  under "[Gmail]" and a level that only holds folders cannot be moved or
  renamed; a level can take a folder. One folder of an account moves at a
  time.
- A folder renamed or moved in another mail program (Gmail on the web,
  Outlook, Thunderbird, a phone) is followed at the next sync instead of
  becoming a second folder: its messages keep their read, star, snooze,
  notes and links, the folder keeps its pins and rules, and nothing is
  downloaded twice. When the server cannot prove the rename, its messages
  are matched one by one: those matched keep their state, a message that
  cannot be matched is downloaded again, and the folder keeps its pins and
  rules only when all of its matched mail came from one old folder.

### Changed

- Among the pinned folders, the top and the bottom quarter of a row put a
  dragged folder before or after it; the middle now moves it inside.
- A folder's move that the mail server refused reads "Folder not moved" in
  the sync details, not "Sync failed".

## 0.40.22

Mail subfolders, shown. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Added

- Mail shows subfolders under their parent, as they stand on the mail server:
  in the folder list under "More folders", in the Move menu, in the phone's
  "Move to" sheet and in a sender rule's "Move to". A parent folds with the
  twist left of it; which ones are folded is kept on the device. A level that
  holds no mail of its own (Gmail's "[Gmail]", or a path only a subfolder
  names) is a row that only folds. A pinned subfolder shows its whole name
  ("Clients › Acme").
- New folder has "Inside": the folder the new one is made in. Nothing else
  changes on a mail server; folders are still moved and renamed at the
  provider.

### Changed

- A folder is shown by its own name. A server that keeps every folder under
  the inbox ("INBOX.Clients") no longer shows that level, and a new folder
  there is made beside the others.
- A folder's name can no longer contain the character the mail server
  separates levels with ("/" or "."): until now such a name made a subfolder
  by accident. The refusal says which character.
- A folder that has subfolders is not deleted: the dialog says how many to
  delete first. Mail servers differ in what they do with the subfolders of a
  deleted folder.
- After the update a server that separates levels with "." shows its
  subfolders nested from the account's next sync on.

## 0.40.21

Calendars of an account, and a calendar's colour both ways. No database
upgrade; personal backups stay at data schema 10. The Android apps need no
update.

### Added

- "Calendars of this account…" in the menu of an account from a calendar
  server (CalDAV, Google, Microsoft 365, Exchange) lists what the server has
  now. Each calendar can be taken out of UniHub and put back. A calendar
  taken out stays at its server; UniHub removes its copy and what it added to
  its events (ticks, In progress, subtasks, linked emails, people invited),
  after a question that names how many. Put back, it returns with the next
  sync.
- The same dialog creates a new calendar at the server: CalDAV, Google,
  Microsoft 365 and Exchange. A refusal shows the server's sentence under the
  field. Calendars are still deleted and renamed at the server.

### Changed

- A calendar's colour follows its server: a change in UniHub is written to
  the server first, and a change made at the server arrives with the next
  sync. Microsoft 365 calendars take Outlook's nine colours. Where the server
  keeps no colour (Exchange, subscriptions) or refuses the change, the colour
  is kept in UniHub as yours and no sync changes it. A calendar's settings
  say which it is, and "Use the server's colour" takes your own away again.
- At the first sync after the update, a calendar whose server keeps a colour
  takes that colour, also where it was changed only in UniHub before.
- Google: creating a calendar and changing a colour use the Google Calendar
  API, which an administrator has to switch on for the server's Google
  registration ([set-up](docs/GOOGLE_SETUP.md#5-enable-the-caldav-api-and-the-google-calendar-api)).
  Until then a colour change is kept in UniHub only, as before. Nobody has to
  sign in again.

## 0.40.20

Calendar's week in strips. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Added

- **Strips in Calendar's week.** The week and the work week can be shown once
  for each stack of calendars, one strip under the other: for example your own
  calendars above and the team's below. Every strip has the same hours and
  names its calendars at its left edge. The more strips, the fewer hour lines,
  then lines of time and title, then one bar per day: the page still never
  scrolls. A strip without an event with a time in the shown week is drawn low
  and leaves its room to the others.
- Strips are made by dragging: a calendar from the list, or its name at a
  strip's edge, onto a strip joins that strip; dropped between two strips,
  above the first or below the last, it gets a strip of its own there. Without
  dragging, a calendar's settings have "Shown in", and "Strips…" under the
  calendar list moves a strip up or down, joins it with the one above, gives
  each of its calendars a strip of its own, or puts everything back into one.
- A click on an empty place of a strip starts the new event in a calendar of
  that strip.
- On a phone the week shows one strip at a time: chips above the days choose
  it, and "All" shows every ticked calendar.
- The strips belong to the device (a browser, the installed app, the Android
  app). Another device of yours can copy them: "Strips…", then "Copy from
  another device…" lists your other devices with when each was last used and
  what its layout holds. A device that has no layout yet offers the strips of
  another one in the calendar list. The copy is taken at that moment; later
  changes on the other device do not follow.

### Changed

- Which of your own calendars are ticked is part of the device's layout and is
  kept with the device's record on the server, as the app lock's settings are,
  so another device can copy it. What a browser had ticked before is taken
  over. A new calendar starts ticked. A personal backup holds no layout.

## 0.40.19

Calendar's week shows the hours of the day. No database upgrade; personal
backups stay at data schema 10. The Android apps need no update.

### Changed

- The week in Calendar has hours. An event stands at its time and is as long
  as it lasts; events at the same time stand side by side, three at most, then
  "1 more"; all-day events have a row of their own at the top; a line marks
  the time now. An event over midnight or over several days is on each of its
  days.
- The week fills the window and never scrolls. A high window shows 06:00 to
  22:00, a lower one 08:00 to 20:00 with fewer hour lines, and a very low one
  the events as lines of time and title. An event before or after the shown
  hours is named at the day's upper or lower edge, for example "05:00 Morning
  run" or "2 later".
- A click on an empty place in the week starts a new event at that time.
- "Work week" is a new view beside Day, Week and Month: Monday to Friday with
  their hours and the weekend's events in one narrow column.
- On a phone the week is a list of its days, each with its events and "Add".
- In a window narrower than 1280 px, "New event" is the round "+" at the top
  right of Calendar, where a floating button would cover the week. In wider
  windows it floats under the picked day's list, as before.

## 0.40.18

Pinned mail folders and a rule for the company directory. No database
upgrade; personal backups stay at data schema 10. The Android apps need no
update.

### Added

- A new rule under Admin › Policies, "Company directory shows": the whole
  organisation, as before, or only the people of a person's own groups.
  Administrators always see everyone. Phones drop the others from their
  contacts at the next sync; nothing is deleted.
- Mail: pin the folders you use most. A pinned folder stands under the system
  folders, in your order; the rest is under "More folders". Press a folder's
  pin, or drag the folder above "More folders" (on a phone: press, hold and
  drag); drag pinned folders to put them in order. The pins belong to the mail
  account and show on every device. "Reset folders" under Manage folders
  unpins them all.

### Changed

- Mail's folder rows are slightly higher, and "Custom folders" is now called
  "More folders".

## 0.40.17

ToDo states: "In progress" on every list, three clicks on a task's mark and one
board for all lists. No database upgrade; personal backups stay at data schema
10. The Android apps need no update.

### Changed

- "In progress" is a note kept in UniHub: it says that a task is being worked
  on and records no time. It now works on every list, lists from Google and
  other calendar servers included. Nothing of it is sent to the calendar
  server, and a sync leaves it alone. On a task from a calendar server it is
  not part of a personal backup and the bin does not keep it: after a restore,
  or back from the bin, such a task reads "To do".
- A task in progress can move to a list from a calendar server and keeps its
  state. Assigned tasks and tasks with planned subtasks still stay in UniHub's
  lists.
- A click on a task's mark takes it to the next state: to do, in progress,
  done. A click on a done task opens it again. A task that was never started
  takes two clicks to finish; "Mark done" in the task's menu, "Move to Done" on
  a card and a drag on the board finish it in one step. Every change keeps its
  notice with Undo.
- A subtask's box has the same three clicks, in its list's colour: a dash while
  in progress, a tick when done. A subtask that is started starts its task too,
  unless the task is done.
- A subtask in progress says so on its line, and a card on the board names
  them: "In progress: Label the boxes". A click on "2 of 5 done" opens the
  project's board.
- One board for all lists. With "All lists" chosen the board holds the tasks of
  every list shown in ToDo, lists from a calendar server included, and each
  card names its list. "By person" brings the people of all lists together; a
  task from a calendar server stands under "Nobody" and cannot be given to
  someone: "Assign…" is greyed with the reason. "Choose a list. A board shows
  one list." is gone, and a list from a calendar server has a board too.
- Today says "In progress" beside a task that is.
- New task and Edit task no longer ask for a colour: a task shows in its list's
  colour.
- In the two High contrast looks a task's mark has its ring in the text colour,
  so a pale list colour still reads against the page.

### Fixed

- Ctrl+Z (Cmd+Z on a Mac) for a notice's Undo works on keyboard layouts without
  a Latin Z, and does nothing while a dialog is open.
- Mail: "2 earlier, folded" in a conversation follows what is still folded once
  you unfold a message.

## 0.40.16

The look: changes from UI feedback. No database upgrade; personal backups stay
at data schema 10. The Android apps need no update.

### Changed

- The pages in the sidebar no longer move. The open page's lists (folders,
  calendars, task lists) stand under the last page, behind a thin line, instead
  of opening under their page and pushing the pages below it down.
- A task's mark and its progress bar are in its list's colour, with a white or
  a black tick, whichever is easier to see; on Today too. A task without a list
  keeps the accent colour.
- "Hand back" is gone from the menus of tasks, subtasks and cards and from the
  picker. Whoever may assign picks "Nobody"; someone who only reads a list asks
  its owner.
- A subtask says who added it only when that was someone else: "added by Blair
  Example". "You" no longer stands there, where it read as the person the
  subtask is given to.
- The sun in a task's row stays when the task is due today: it is lit, and a
  click takes the date away, with Undo. It is greyed with the reason wherever
  "No date" in the menu is.
- Mail: a conversation's count stands in the accent colour with a conversation
  icon, filled while something in it is unread. The reader starts with the
  subject, shows the other messages as rows with initials and marks the message
  you opened.
- Ctrl+Z (Cmd+Z on a Mac) presses the Undo of the notice on screen. While you
  type in a field it undoes your typing, as before. It is listed under "?".
- Calendar shows today when you come back to it after 15 minutes or more.
  Settings, Calendar and ToDo has two new rows that follow your account: "When
  you come back to Calendar" (Stay where I was, Show this week, Show today) and
  "After" (every time, or the minutes you type). Choose "Stay where I was" for
  the earlier behaviour.
- Admin › Server settings › Chat encryption says that a person's other devices
  ask for the chat passphrase once more, as Chat itself does, where it said
  the passphrase is entered once.

## 0.40.15

Fixes from UI feedback. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Fixed

- ToDo lists only the calendars whose events show in ToDo. A list that was open
  and is then switched off shows all lists again.
- An event shows in its calendar's colour everywhere, in the phone's widget and
  offline too: a new event no longer stays blue, and a calendar shared with you
  shows its events in the colour you chose for it.
- Mail remembers on this device whether "Custom folders" is folded, instead of
  opening it again whenever you come back to Mail or change account.
- A notice no longer covers the page's main button: on a wide window it
  stands above New task or Compose; on a phone it stands above the bottom
  bar instead of over the top bar, and the main button moves up above it.
- Deleting a calendar of your own no longer says it cannot be undone: the
  calendar and its events go to the bin and can be restored from there.
- A calendar's settings, deleting a shared calendar or a shared book, and
  the rules on Profile send an administrator to Admin › Calendars, Admin ›
  Shared books and Admin › Policies, where they said Server › ….
- Chat: entering your chat passphrase in a second UniHub tab now sends the
  messages that waited and starts protecting your earlier messages at once,
  instead of when the tab that runs Chat next woke up.
- Chat's passphrase prompt after the update to 0.40.14 says that your other
  devices ask for the passphrase once more, where it said "Once is enough".
- The documentation is brought up to date with the code.

## 0.40.14

Post-quantum chat and calls. One database upgrade (step 39, columns only);
personal backups stay at data schema 10. The Android apps need no update.
Read the [upgrade guide](docs/UPGRADING.md#04014-post-quantum-chat-and-calls)
first: everyone enters their chat passphrase again, on each device they keep,
and devices have 30 days to open UniHub.

### Security

- Chat is protected against a later quantum computer. Messages, your chat
  history on the server, the approval of a new device and calls now use a
  post-quantum method together with the classical one, so both would have
  to be broken. It starts in steps: calls and the approval of a device with
  the update; your history on the server once you have entered your chat
  passphrase and your device has protected the earlier messages again; a
  chat's new messages once every device in it has opened UniHub, after 30
  days at the latest. Instance backups made before that keep the old
  encryption until they are removed.
- A new table in [SECURITY.md](.github/SECURITY.md#what-is-encrypted-and-how-safe-it-is)
  says for every part of UniHub what it is encrypted with, what that is
  worth against a quantum computer, and what stays classical because
  browsers, Android or the standards offer nothing else yet.

### Changed

- **Chat asks for your chat passphrase** after the update: "Chat's
  encryption is being strengthened." Enter it on whichever device you open
  Chat on first. Until then your Chat sends nothing, and what you write
  waits and goes out afterwards. Forgot it? "I forgot it" sets a new one
  with your account password on a device that holds your chats. Your device
  then protects your earlier messages again in the background ("Securing
  your earlier messages…"); if it is closed or lost on the way, any other
  device of yours with the passphrase carries on. Your other devices ask
  for the passphrase once more, with "Not now"; only the passphrase
  gives them your earlier messages back, not an approval. Enter it on each
  device you keep, so that losing one device loses nothing.
- **Chat notifications no longer show the message's text**, only who it is
  from, or "New message". The text was the one part of a chat that left
  your devices under the old method alone. Settings › Chat offers "Who it
  is from" or "Nothing".
- **The code for approving a new device has nine digits**, shown in three
  groups of three on both devices, in place of six.
- **A chat switches when all its devices are ready.** A device is ready
  once it has opened UniHub after the update; the Android app needs no
  update for it. For 30 days, a chat with a device that has not stays on
  the earlier encryption for new messages. After that such a device is
  left out of its chats until it opens UniHub, and the chat says
  "<name> has not opened UniHub since Chat's encryption was strengthened."
  in place of "not signed in to Chat on any device".
- **Calls** agree their keys the new way, and a direct call between two
  devices is now encrypted by UniHub itself inside the browser's own call
  encryption. Calls work between devices that have loaded this version: a
  call with a tab left open since before the update ends at once, and the
  updated device says "<name> needs to reload UniHub before you can call."
  Reloading that tab is enough. In a group call nobody is told: that tab
  hears nothing and is not heard.

### Added

- **Server settings › Chat encryption** shows the administrator how far the
  change is: who has not entered their chat passphrase yet, how many
  earlier messages are still under the old encryption and how many chats
  have not switched. Names and numbers only; the server cannot read a
  message.
- **Instance backup** marks each backup that holds chat history under the
  old encryption and offers to remove the older ones at once, with your
  password; the newest backup always stays. Backups say when their file
  was removed.
- **Reference pictures.** Four new pictures: the chat passphrase while the
  encryption is strengthened (Wide and Phone), each in Dark Default and
  Light Default. The pictures of a device's code and of its approval show
  nine digits and those of Settings › Chat the two notification choices;
  three Policies pictures follow the longer notification rule.

### Known limits

- Post-quantum keys and signatures are large. In a chat of many devices the
  first message after someone adds or removes a device takes longer and
  moves more data than before: about 1 MB for each of 150 devices, where it
  was 54 kB. Small chats do not notice.
- A new device's first load of a long chat history takes minutes rather
  than seconds. It shows how far it is and starts again after a break.
- Someone who opens UniHub on none of their devices for more than 30 days
  after the update cannot read the chat messages sent to them in between
  ([Chat](docs/CHAT.md#the-change-to-post-quantum-encryption)).
- Calls were tested in Chromium and in the Android app; Firefox and Safari
  were not run.

## 0.40.13

Server efficiency fixes. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Fixed

- Busy servers answer faster: checking whether a mail account's folders are
  due for another look no longer reads the account's whole job history, and an
  open app shows the progress of a running mail sync from the live updates
  instead of asking the server again at every step.
- The list of mail background jobs in the database stays small. A finished job
  runs again in its own row instead of adding a new one every time, folder
  checks no longer queue sweeps that would find nothing to do, and finished
  jobs are deleted whatever their age, except the latest of each kind per
  folder and those of changes still waiting to reach the mail server. The
  first start after the update deletes the old finished job rows a minute
  after it starts.

## 0.40.12

Security fixes. One small database upgrade (step 38); personal backups stay at
data schema 10. The Android apps need no update.

### Security

- Mail: an attachment whose sender gave it a list of file types (such as
  `image/x, image/svg+xml`) is now shown by its file name's extension, or
  not at all. Before, its picture or video opened in a new browser tab could
  run the sender's script as you. Pictures and media in less common formats
  are shown from an address of their own, never from one of UniHub's.
- Two-factor sign-in: an authenticator code works only once. After it was
  accepted, the same code is refused for another sign-in, for turning
  two-factor authentication off and for new recovery codes; the next code
  works.

## 0.40.11

Security fixes. No database upgrade; personal backups stay at data schema 10.
Install the new Android app when it is offered.

### Security

- UniHub refuses to start with a `JWT_SECRET` shorter than 32 characters, and
  a new installation also refuses a short `ENCRYPTION_KEY` or
  `BACKUP_MASTER_KEY`. An existing installation with a short one of those two
  keeps working and shows a warning in the server log and in Server settings
  ([what to do](docs/UPGRADING.md#04011-security-fixes)).
- Android app: a file picker app can no longer hand UniHub one of the app's
  own private files, such as its sign-in cookie, as the file you picked. Such
  a pick is now listed as a file that could not be read.
- Android app: an "Open in app" link to another server no longer switches the
  app with one tap. When the app already uses a server, the link only fills
  in the address on the "Connect to your UniHub" screen, which names the
  server in use; Connect there checks the new server first, and "Stay on"
  goes back. Links take only HTTPS addresses; plain-HTTP test addresses such
  as `localhost` must be typed.

## 0.40.10

Security fixes. No database upgrade; personal backups stay at data schema 10.
The Android apps need no update.

### Changed

- For diagnosing slow requests: each signed-in API response carries a
  `Server-Timing` header with its database and total time, and the log notes
  requests slower than a second and an event loop held up for over 200 ms.

### Security

- A calendar or Exchange server can no longer stall UniHub for everyone with
  an answer that keeps opening XML tags without closing them: such an answer
  is now read in one quick pass.
- During a database failure, the public `/health` answer no longer includes
  the database's error text, which could name the database user and internal
  addresses. The text goes to the server log instead.
- The container image no longer ships npm, npx or other package managers.
  Nothing in UniHub uses them after the image is built, and they carried
  known flaws of their own. If you ran `npm` inside the container, use a
  separate Node.js image for that.
- A "Sign in to *address* again" notification no longer names the mailbox on
  a device that receives it after the account's notifications were set to show
  no detail.

## 0.40.9

MariaDB 13.1 for new installations. No database upgrade; personal backups
stay at data schema 10. The Android apps need no update.

### Changed

- The Compose file installs MariaDB 13.1, the version the TrueNAS catalog
  app uses, instead of 11.8. Existing installations keep their MariaDB until
  you change it; 11.8 stays supported and tested.

## 0.40.8

The Android app is built with current tools. No database upgrade; personal
backups stay at data schema 10. The Android apps need no update.

### Changed

- The Android app that comes with the server is built with current build
  tools (Gradle 9, Android Gradle plugin 9, Kotlin 2.5). It is signed with
  the same key and works as before; it is smaller, because library resources
  it never uses are left out.

## 0.40.7

Updated building blocks. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Changed

- The libraries UniHub runs on are updated: the mail libraries (IMAP,
  sending and reading mail), the database driver, image handling, the PDF
  viewer, Node.js 26.13 in the image and a JSON library in the Android app.

## 0.40.6

Mail answers without the long waits. No database upgrade; personal backups
stay at data schema 10. The Android apps need no update.

### Fixed

- Mail's sync status no longer takes seconds to answer. It read every mail
  job of the past week on each request; on a busy account that held up the
  sync icon and the changes waiting for the server, and kept the database
  busy for everything else.

## 0.40.5

Sections open at once. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Changed

- Going back to Mail, Calendar, ToDo or Contacts shows the list at once and
  refreshes it behind; the app no longer forgets a section's lists five
  minutes after it was left.
- ToDo draws its first rows at once and the rest right after, and works out
  each task's day much faster: a long list opens in a fraction of the time.
- The last view kept on the device holds each list on its own, up to 2 MB a
  list and 12 MB together, so a large contact list or ToDo list is kept too;
  the start reads the open page's lists first and the rest once it is over.
- While a list is refreshed behind the page, a thin line moves along the lower
  edge of the page's header once that takes longer than a moment. A refresh
  that fails no longer replaces the list with an error: the list stays, with
  "Could not update. Showing the list from 14:02." and "Try again" above it.
  Mail says "Could not load mail" where it used to show an empty folder.
- Calendar shows the grid of a month, week or day at once and fills in its
  events, in place of a spinner.

## 0.40.4

Fixes for moving things. No database upgrade; personal backups stay at data
schema 10. The Android apps need no update.

### Fixed

- Undo after "Move to another time" also takes away a task's "Moved" label.
- A message moved out of Trash offers no Undo; before, the button did nothing.
- ToDo notices the connection dropping on an open page: no dragging and no
  Do today while offline, as in Mail.
- With Calendar and ToDo turned off, Mail no longer offers Add task, whose
  save the server refused; a swipe set to Add task does nothing meanwhile.
- A long press on a mail row on a touch screen no longer selects a word of
  its subject.
- A swipe on a mail row on a busy phone no longer springs back now and then
  although it crossed a third of the row.
- The mail account dialog shows when the account starts waiting for a
  sign-in at Microsoft or Google again while it is open.
- A subtask's row is tidied: Move up, Move down, Rename and Delete are in its
  ⋯ menu only, the handle is on the left, and its due day, person and menu
  line up with the task's above. Nothing shifts under the mouse any more.

## 0.40.3

Moving things: drag a task to another day or list and mail onto a folder,
with Undo after every move and delete; on a phone, swipe a message. No
database upgrade; personal backups stay at data schema 10. Update the Android
app for the tick when a swiped row starts to count.

### Added

- **Drag a task to Today, Later or No date** in ToDo's Open view and it takes
  that date: due today (its time kept while still ahead, otherwise all day),
  another time from the usual dialog, or no date where its list allows it.
  The row's menu has **Do today** and **No date** for the same
  ([Calendar](docs/CALENDAR.md#moving-a-task-to-another-date-section)).
- **Drag a task onto a list** under ToDo in the sidebar to move it there.
- **Drag mail onto a folder** in the sidebar; ticked messages go together.
- **Undo** in the notice after every move and delete, for 8 seconds. For mail
  on a Sync account the mail server moves it back
  ([Download and Sync](docs/MAIL_MODES.md#durable-provider-changes)).
- **Actions on the row under the mouse**: a task's Do today, Move to another
  time and Assign…; a message's Read or Unread, Move and Delete.
- **"Move to" as a sheet on a phone**, with a search, for mail and for a
  task's list.
- **The list of keyboard shortcuts**: press `?`, or search "Keyboard
  shortcuts".
- **A task opens beside the board** on a window 1280 px or wider; the board
  stays in view.
- **"Assigned to"** in the task form opened from an email.
- **Swipe a message row on a phone**: left marks it read or unread, right
  moves it to Trash with Undo. Settings › Mail › Swipe chooses Read or unread,
  Delete or Add task for each direction; the choice travels with your account
  ([settings](docs/AUTH_ADMIN_SETTINGS.md#user-scope)). The 0.40.3 Android app ticks once
  when the row has gone far enough to act.

### Known limits

- Undo moves a message back only to a folder other than Trash: after moving a
  message out of Trash, Undo leaves it where it is.

## 0.40.2

A smaller, cleaner codebase: code nothing used any more and tests that
proved the same thing twice are gone. UniHub does what it did in 0.40.1,
with two exceptions for very old installations below. No database upgrade;
personal backups stay at data schema 10. The Android apps from 0.39.2 need
no update.

### Removed

- **Android apps older than 0.39.2** are no longer supported. An app from
  0.23.0 on refuses to connect and points to the server's app download;
  update it from there. On a phone still running an app from 0.24.3 to
  0.25.1, the UniHub contacts look empty until the app is updated: the
  phone's copies lose the values that came from UniHub, nothing is lost on
  the server, and the updated app brings them back at its first sync. The
  contacts API no longer answers or accepts those apps' old flat fields
  (`first_name`, `email` … `phone3`, `company`)
  ([Contacts](docs/CONTACTS.md#the-old-android-apps-33-fields)).
- **The `mail-rollout` operator command** of the 0.11 upgrade
  (`/app/api/mail-rollout.js`). A mail account it left on hold is released
  when its owner turns the Mail module off and on again, or reconnects the
  account.

## 0.40.1

Notifications show what your detail setting allows, also with the app lock
on, chat previews and the caller's name included, and a clearer message when
the browser refuses notifications. No database upgrade; personal backups stay
at data schema 10. Update the Android app to get the notification change
there.

### Fixed

- **Notifications with the app lock on** show the sender, subject, event or
  message preview as far as your detail setting allows (capped by the
  administrator's policy), and an incoming call names its caller. The lock no
  longer reduces them to "New Email" or "Incoming call"; the phone's own
  setting to hide sensitive content on the lock screen still applies
  ([App lock](docs/APP_LOCK.md#while-unihub-is-locked)). In the Android app
  this needs the 0.40.1 app.
- **A browser always shows a notification it is sent**: a repeated one, or
  one that fails while it is prepared, no longer shows nothing, which can
  make a browser stop delivering notifications.
- **Turning notifications on** in a browser whose push service refuses says
  to check the browser's and the system's notification settings, instead of
  "Registration failed - push service error".
- **Admin on a narrow phone**: a person's page shows the whole "Admin" title
  beside the "People · name" pill.

## 0.40.0

The new look: one sidebar with your pages and the open page's lists, cards
instead of lines, Settings in groups with a search and each entry's current
value, Admin as its own place, a person's page in tabs, and your own chat
messages in your accent colour. Nothing moves yet: dragging, Undo and a
Move-to sheet follow in 0.40.x. No database upgrade; personal backups stay at
data schema 10. The Android app needs no update.

### Changed

- **One sidebar.** On wide windows the icon rail and each page's panel are
  one labelled sidebar: Search, your pages with their counts, then Admin,
  Settings and your account. The open page's folders, lists or calendars
  stand under it. One button folds the sidebar to icons for every page, and
  UniHub remembers it in this browser; below 1024 px it is always folded and
  the lists open from the pill under the title.
- **Cards instead of lines.** Sections, the mail reader, an open chat and
  dialogs are rounded cards told from the page by their tone; buttons and
  chips are round. OLED black keeps a black page with the darkest cards, and
  both High contrast looks keep a border around every card and field.
- **One main action per page** (Compose, New chat, New task, New event, New
  contact, Record) floats at the bottom right and never covers the last row.
  On phones the open page stands in a pill in the bottom bar, and the top bar
  is the page's large title.
- **Your own chat messages** are in your accent colour.
- **Settings in groups.** You, This device, Apps and Your data, with a
  search, each entry's current value and a strip on top when something needs
  you (notifications blocked here, two-factor authentication off). "General"
  is split: the start page is under Pages and modules, email links under Mail
  and rules, the calendar and task defaults in the new Calendar and ToDo, and
  the app (install, version, change server) under Offline reading. Old links
  still open the right section. On a phone, Settings opens as its list.
- **Admin is its own entry** in the sidebar and on More, with People, Shared
  and Server. A person's page is in tabs: Overview, Sign-in and devices,
  Groups and rules, Accounts and data, and Deactivate or delete.
- Reduced motion now stops every animation, sheets included. Recording tags
  and the calendar's day buttons are bigger on touch screens.

## 0.39.3

**EXPERIMENTAL: S/MIME has not been tested against Outlook, Thunderbird or a real organisation's certificates yet.** It was built to the S/MIME standards on OpenSSL and is proven only in the automated tests. Parts of it may not work as described here. Try it first on one account with a certificate you can replace, and please report what you find. A mail account without a certificate is not affected.

S/MIME encryption (experimental): encrypted mail arrives readable on every device once the
account has its certificate. People encrypt to colleagues and correspondents
whose certificate UniHub knows; an encrypted message is always signed and
encrypted to the sender as well. A message that arrived locked opens when its
key is installed. No database upgrade; personal backups stay at data schema
10. The Android app needs no update. How it works:
[S/MIME](docs/SMIME.md#encryption).

### Added

- **Encrypted mail (S/MIME).** Mail encrypted to your certificate opens by
  itself and is kept readable, so search, previews and notifications work;
  mail that arrived before the certificate was installed opens once it is.
  The reader shows a lock beside the signature, and the list marks encrypted
  mail. A message that no installed certificate opens says so, with a link to
  your certificates. One that was encrypted but not signed says that its
  content could have been changed on the way, and never offers to load remote
  images ([S/MIME](docs/SMIME.md#encryption)).
- **Encrypt this message** in the composer's Security button, while the From
  account has a certificate that can encrypt. An encrypted message is always
  signed. The button names the recipients UniHub has no certificate for as you
  type them; a send to someone without one is refused, naming them, and
  **Send signed, not encrypted** sends it signed instead. A reply to or a
  forward of encrypted mail starts encrypted. Bcc recipients cannot get
  encrypted mail.
- **Server settings › S/MIME certificates**: "Also install expired
  certificates", to open older encrypted mail. They never sign.

### Changed

- **Settings › Mail › Signing (S/MIME)** is now **Signing and encryption
  (S/MIME)**. Removing a certificate says that mail encrypted for it which
  arrives later cannot be opened.
- A recipient entry without an address (a name typed alone) is no longer
  sent along with the message.
- Interface pictures: eight are new (the composer with "Encrypt this
  message" and the recipients without a certificate; an encrypted message,
  one that no installed certificate opens and one that was not signed
  inside), each in the dark and the light default. The S/MIME page shows
  "Also install expired certificates", the composer's Security popover
  "Encrypt this message", and Settings › Mail the new title.

## 0.39.2

**EXPERIMENTAL: S/MIME has not been tested against Outlook, Thunderbird or a real organisation's certificates yet.** It was built to the S/MIME standards on OpenSSL and is proven only in the automated tests. Parts of it may not work as described here. Try it first on one account with a certificate you can replace, and please report what you find. A mail account without a certificate is not affected.

S/MIME signing (experimental): an administrator installs the organisation's S/MIME
certificates in bulk from .p12 files; each installs on the mail accounts
whose login it names, and the accounts that only name its address wait in
one table to be confirmed. People sign their mail and see whether a received
message is signed and its signature valid. Encryption follows in 0.39.3. One
automatic database upgrade; personal backups move to data schema 10, which
older versions refuse. The Android app needs no update. How it works:
[S/MIME](docs/SMIME.md).

### Added

- **Signed mail (S/MIME).** A mail account with a certificate signs its
  messages, so recipients see that a message comes from that address and was
  not changed on the way. The composer shows a **Security** button while the
  From account can sign; it says whether the message is signed and switches
  signing for that message. Drafts and "Send later" keep the choice, and a
  message that was to be signed is never sent unsigned: without a usable
  certificate the send is refused with the reason ([S/MIME](docs/SMIME.md)).
- The reader says what the server found about a received signature, under the
  date: **Signed**, **Signed, sender not confirmed** (the issuer is not known
  to the server, the certificate was not valid on arrival, or it belongs to
  another address), **Signature invalid** or **Signature not checked**. Press
  it for who signed, who issued the certificate and until when it is valid.
  An unsigned message from an address that signed before says so. Encrypted
  mail is marked as such; this version cannot open it yet.
- **Server settings › S/MIME certificates**, for administrators: choose
  several .p12 or .pfx files at once with one password. A certificate installs
  by itself on the mail accounts whose login it names and that have signed in,
  on the organisation's mail servers you list on the page. Every other account that names its
  address waits in one list with the person, login, Email Address and mail
  server: **Select all**, untick the ones that are not right, and one password
  installs for the rest. A newer certificate takes over signing and the older
  one is marked **Replaced**. Every file gets its outcome in words; a file
  with another password is tried again on its row. Installed certificates are
  filtered by **Expired** and **Replaced** and removed several at once, and
  the page then names the accounts left without a signing certificate. It
  also lists the issuers the server trusts besides the public authorities it
  already knows, and offers "Trust this issuer" for an organisation's own.
  Every change asks for the administrator's password and is in the activity
  log.
- **Settings › Mail › Signing (S/MIME)**: each account's certificates, your
  own .p12 for an account (it must name the account's address), and "Sign new
  messages by default". A certificate an administrator installed is removed
  by an administrator.

### Changed

- A received signed message no longer lists `smime.p7s` among its
  attachments: the signature is shown as the badge instead.
- Interface pictures: eighteen are new (Server settings › S/MIME
  certificates after an import, at the accounts that wait and at the
  installed certificates; Settings › Mail › Signing; the composer's Security
  button; a signed message with its details), each in the dark and the light
  default, and the four Server settings pictures gain the row "S/MIME
  certificates" under Mail security. "Select all" in its mixed state is the
  dash in the accent colour that task lists show for In progress.
- **Personal backups** carry a message's S/MIME state (data schema 10);
  certificates and keys are never in them, so the .p12 files are installed
  again after a restore. UniHub 0.39.1 and older cannot read a backup made by
  0.39.2; 0.39.2 reads every older one.

## 0.39.1

Team tasks: in UniHub's own task lists, tasks and subtasks are given to
people, who see them under "Assigned to me"; a task with subtasks is a
project whose subtasks each have an assignee, a state and a due day. Boards
show a list or a project in the columns To do, In progress and Done, or one
column per person. Tasks go to people within one's own groups, or to anyone
in the organisation once an administrator allows it in Policies. One
automatic database upgrade; personal backups move to data schema 9, which
older versions refuse. The Android app needs no update. How it works:
[Calendar](docs/CALENDAR.md#team-tasks-assigning-projects-and-boards).

### Added

- **Tasks can be given to people.** In one of UniHub's own task lists, a task
  or a subtask is given to anyone who sees the list: from its menu
  ("Assign…"), from the initials on its row, or under "Assigned to" when you
  create or edit a task. Someone who cannot see the list yet can be found by
  name; UniHub asks, then shares the list with them ("Can add subtasks") and
  assigns in one step. Who may share a list decides that offer; an editor is
  told whom to ask. The person is told once, and whoever gave them the item
  is told when it is done.
- **Assigned to me**, a view in ToDo and an entry in the search (Ctrl/Cmd K):
  the tasks and subtasks colleagues gave you, in the date sections. A subtask
  is a row of its own that names its project and who gave it.
- **In progress.** A task or subtask is To do, In progress or Done. The
  circle of a task shows it: empty, half filled, ticked; a subtask's box
  shows a dash. "Start" and "Back to To do" are in the menu. The person an
  item is given to can start it, finish it and **hand it back**, also where
  they only read the list; whoever gave it to them is told. An edit or
  "Move to another time" leaves a task in progress.
- **Boards.** "Board" in ToDo shows one list as cards in the columns To do,
  In progress and Done, or one column per person ("By person"). "Open as
  board" does the same for a task with subtasks: such a task is a project,
  and its row and card show "3 of 7 done". Cards move with the mouse, by
  their handle after a hold on a touch screen, with the keyboard (Space, the
  arrow keys, Space) and from each card's menu. On a phone the columns stand
  under each other. A colleague's board follows without a reload.
- A subtask can have a **due date** (a day), shown on its line and in the
  warning colour once it is past.
- **Server › Policies › Calendar and ToDo:** "Who members may share
  calendars and task lists with": people in their own groups (as before), or
  anyone in the organisation. Tasks can be given to anyone who sees the list,
  so this also decides whom a member can give a task to.

### Changed

- The list chosen in ToDo is part of the address (`?list=`), so a list and
  its board can be linked and Back returns from a board.
- Lists synced from a calendar server keep assignees, In progress and due
  dates greyed out with the reason, and a task that is assigned, in progress
  or has planned subtasks is not offered a calendar server's list in "Move
  to another list".
- **Personal backups** carry a subtask's In progress and due date (data
  schema 9); who a task is given to stays with the installation, like a
  share. UniHub 0.39.0 and older cannot read a backup made by 0.39.1; 0.39.1
  reads every older one.
- Interface pictures: the ToDo and new-task reference pictures show the two
  new views in the header; eight pictures are new (a list's board on a wide
  screen and a phone, "Assigned to me" on a phone, the assignee picker with
  its share offer), each in the dark and the light default.

## 0.39.0

Server mail: an administrator can let UniHub send setup links for new people
and, once switched on in Policies, password reset links through the
organisation's own mail server, which the owner sets up in Server settings ›
Server mail. Calls in the car: with the phone connected to Android Auto, a
UniHub call rings and is answered in Android's own call screen, as
[documented](docs/ANDROID.md#in-the-car); not yet checked in a real car. No
database upgrade and no new environment variable; the Android app needs no
update. Setting it up: [Server mail](docs/SERVER_MAIL.md).

### Added

- **Server mail**: the owner can set up the mail server UniHub sends from; an administrator can then mail a new person's setup link with a note and allow people to reset a forgotten password by email (off until switched on in Policies; the second factor is still asked at sign-in). See [Server mail](docs/SERVER_MAIL.md).
- **Server settings › Server mail**: the owner enters the mail server (TLS or STARTTLS only), the sender address, the organisation's name and the address mailed links start with, and saves with their password. "Send a test mail" goes to your own address and says in words why a mail did not go out; a certificate that cannot be verified is shown to compare and trust. Other administrators read the settings and send the test mail.
- **Add person** and **New setup link** have "Also send the link by email", with an optional note. The link stays to copy, and the dialog says whether the mail went out; without server mail the tick is greyed out with the reason.
- **"Forgot password?"** on the sign-in page, once Policies › Sign-in › "Resetting a forgotten password by email" is allowed and server mail is set up. The mailed link opens a page to choose a new password; it signs nobody in and signs every device out.
- **Reference pictures.** Four new pictures: Server mail (Wide) and the page of a reset link (Phone), each in Dark Default and Light Default. The pictures of Server settings gain the row "Server mail", and the Policies pictures the row "Resetting a forgotten password by email".

### Known limits

- Someone whose only mailbox is read inside UniHub cannot read a reset mail while locked out; an administrator resets the password, as before.
- **Android Auto.** A UniHub call rings and is answered on the car screen in Android's own call view; this has not been checked in a real car yet. There is no UniHub screen in the car to start a call from: Android Auto shows one only for an app installed from Google Play ([Android](docs/ANDROID.md#in-the-car)).

## 0.38.2

Exchange on-premises: the calendars of a mailbox on a company's own Exchange
server sync both ways through its Exchange address, with the mailbox's name
and password. Experimental: built from Microsoft's documentation and not yet
tested against a real Exchange server. No database upgrade and no new
setting. What works, what does not and what an Exchange administrator may
have to allow: [Exchange on-premises](docs/EXCHANGE.md).

### Added

- Exchange on-premises calendars, experimental (built from Microsoft's
  documentation, not yet tested against a real Exchange server), server
  side: the calendar of a mail account on a company's own Exchange is turned
  on with its Exchange address (`ews_url`; a bare host gets
  `/EWS/Exchange.asmx`). It signs in with the mail account's name and
  password, sent only to that address: no Autodiscover, no redirect
  followed, the address checked by the outbound network policy, strict TLS.
  Basic when the server offers it, otherwise NTLMv2. After a refused
  password a sync makes no further attempt and waits six hours, a saved
  password or "Sync now"; each press of "Sync now" is one more attempt. An
  event being moved to or from Exchange, or put back from the bin into it,
  that is refused the sign-in waits six hours too instead of retrying after
  minutes, and goes on once a sync has worked. The
  person's own calendars are found; a colleague's calendar is added by the
  colleague's address (`shared`, at most 20). What works, what does not and
  what an Exchange administrator may have to allow:
  [Exchange on-premises](docs/EXCHANGE.md).
- Exchange events, server side: synced every 15 minutes by Exchange's change
  keys; a repeating event comes with the dates Exchange lists for it, its
  changed and cancelled dates included. An event leaves UniHub only when
  Exchange answers that it no longer has it. Events are created, changed
  (one date or all of them) and deleted from UniHub, moved, and put back
  from the bin; nothing UniHub writes is sent to attendees, meetings stay
  read-only, and an event changed in Outlook meanwhile is refused and
  refreshed. A deleted event goes to Exchange's "Deleted Items" and to
  UniHub's bin. All-day events are written in the person's time zone.
- Exchange on-premises in the screens. The mail preset is now "Exchange
  (on-premises)". Under "Sync the calendar too" in the add dialog, and in the
  Calendar section of the mail account, the calendar is turned on with one
  field, the Exchange address (usually
  `https://<mail server>/EWS/Exchange.asmx`); it uses the mailbox's name and
  password. The section shows the entered address, the mailbox's calendars
  and a list "Calendars of colleagues": a colleague's shared calendar is
  added by typing their address, shows as read-only where Exchange says so,
  and a refused one says why. A refused password, an address that did not
  answer as Exchange and a server that takes no password show the server's
  sentence. Meetings say "Meetings are changed in Outlook". A line under the
  field says that Exchange calendars are experimental. A calendar published
  in Outlook on the web can still be added read-only as a subscription on
  the Calendar page; the Exchange mailbox's own field no longer takes such
  an address.
- The reference pictures of the interface gain the add dialog with the
  Exchange preset (wide) and an Exchange mailbox with its calendars and the
  calendars of colleagues (phone); no earlier picture changes.

### Fixed

- The Calendar section of a mail account no longer carries what was typed or
  asked for one account over to the next one shown in the same dialog, and a
  late answer for the earlier account no longer shows there.
- A Google calendar reads "Google", not "CalDAV", in the Calendar panel and
  on a person's page under Server.
- The calendar address typed in a mail account's Calendar section is no
  longer emptied when a sync finishes meanwhile.

## 0.38.1

**EXPERIMENTAL: Google sign-in has not been tested against a real Google account yet.** It was built to Google's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without a Google OAuth client is not affected.

Google sign-in (experimental): a Gmail or Google Workspace mailbox connects by signing in
at Google, with no password in UniHub, once an administrator has entered the
server's OAuth client; its mail and its calendars come with the same
sign-in. Microsoft 365 stays experimental. Two fixes to 0.38.0 ride along: a
sign-in token goes only to its own provider's mail servers, and the
administrator's add dialog no longer offers sign-in providers. No database
upgrade and no new setting. Setting it up:
[Setting up Google sign-in](docs/GOOGLE_SETUP.md); what works and what does
not: [Google](docs/GOOGLE.md).

### Added

- Google sign-in on the server: once an administrator has entered the
  server's Google OAuth client, a Gmail or Google Workspace mailbox connects
  by signing in at Google, with no password in UniHub. Mail runs over IMAP
  and SMTP with Google's token, and the mailbox's calendars over Google's
  CalDAV with the same token, which goes to no other server. A Gmail account
  with an app password can be switched to the sign-in in place, keeping its
  mail. Signing in without the mail permission is refused; without the
  calendar permission the mailbox connects without its calendar. Google and
  Microsoft 365 work side by side and independently: one not set up, refused
  or unreachable changes nothing for the other.
- Google in the screens. Server settings has a row and a page "Google"
  (`/admin/google`) for the OAuth client: the redirect address to copy, the
  client ID and the client secret, which is write-only. The page says which
  kind of app at Google lets whom connect: "Internal" for a Google Workspace
  organisation, "External, in production" for private Google accounts (each
  person passes Google's warning once, 100 people at most), "Personal" for a
  server with one person, and not "Testing", where Google ends every sign-in
  after 7 days. Adding a mail account offers "Gmail (sign in with Google)"
  beside "Gmail (app password)"; a Gmail account with an app password offers
  "Sign in with Google instead" once the server is set up, and a Google
  mailbox whose sign-in ended says so and offers "Sign in again". The
  account's Calendar section syncs the mailbox's Google calendars, says that
  calendars other people share appear once they are ticked at
  calendar.google.com/calendar/syncselect, and offers to sign in again when
  the calendar permission was not given. A meeting in a Google calendar says
  that it is changed in Google Calendar.

### Changed

- The notice that a provider refused the server's client secret, and the
  "sign in again" notice, name the provider they concern.
- Server settings › Microsoft 365 and the mail account dialog of a Microsoft
  mailbox say in one line that the connection is experimental.
- The reference pictures of the interface gain the Google registration and
  "Sign in with Google" in the add dialog (wide) and a connected Google
  mailbox with its calendars (phone); the pictures of Server settings (the
  Google row) and the three Microsoft 365 pictures (the experimental line)
  are replaced.

### Fixed

- A Microsoft 365 mailbox's sign-in token now goes only to Microsoft's own
  mail servers. Switching an Outlook account to "Sign in with Microsoft"
  while its outgoing server is another one is refused and names the server
  to set first; a mailbox already switched that way stops sending its token
  there and asks to be removed and added again.
- An administrator adding a mail account for a person is no longer offered
  "Microsoft 365 (sign in with Microsoft)", which the server refused there:
  only the mailbox's owner can sign in at a provider.

## 0.38.0

**EXPERIMENTAL: the Microsoft 365 connection has not been tested against a real Microsoft organisation yet.** It was built to Microsoft's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without an app registration is not affected.

Microsoft 365 (experimental): a mailbox connects by signing in at Microsoft, with no
password in UniHub, once an administrator has entered the organisation's app
registration on the Server settings page. Mail syncs and sends as for any
account; the mailbox's calendars, and those others share with the person,
sync both ways. Meetings in synced calendars, Microsoft and CalDAV, are now
read-only. No database upgrade and no new setting. Setting it up:
[Setting up Microsoft 365 sign-in](docs/MICROSOFT_365_SETUP.md); what works
and what does not: [Microsoft 365](docs/MICROSOFT_365.md).

### Added

- **Server settings › Microsoft 365**, where an administrator enters the app
  registration: the redirect address to copy into Microsoft, the client ID,
  directory, secret and its expiry date, who may sign in, a test that asks
  Microsoft with the saved values, and how many mailboxes are connected and
  how many days the secret has left. Saving and removing ask for the
  administrator's password and say first how many mailboxes will have to sign
  in again. Administrators are told 30 and 7 days before the client secret
  expires, on the day, and when Microsoft refuses it; mailboxes then wait and
  resume once a new secret is entered.
- Adding a mail account offers **Microsoft 365 (sign in with Microsoft)**: no
  address, password or server to type. You sign in on Microsoft's page (the
  Android app opens it in the phone's browser) and UniHub shows the mailbox
  when you are back, with its calendars if "Sync the calendar too" is ticked.
  A refusal says why; while the server has no registration, the dialog says
  who has to set it up. An Outlook account added earlier with a password can
  sign in with Microsoft instead from its settings.
- A Microsoft 365 mailbox reads mail over IMAP and sends over SMTP with
  Microsoft's sign-in instead of a password. Sending needs "Authenticated
  SMTP" for the mailbox at Microsoft; a mailbox where Microsoft has IMAP or
  sending switched off says so.
- When Microsoft ends a mailbox's sign-in (for example, an administrator
  reset the person's password), the mailbox pauses, keeps its mail and the
  changes waiting to be sent, and says so in the account list, in its
  settings and under Attention, with **Sign in again**; a notification opens
  the account.
- A Microsoft 365 mailbox's calendars sync both ways through the same
  sign-in, calendars others shared with the person included (read-only where
  they may only read). Events are checked for changes every 15 minutes and on
  Sync now. A repeating event shows its dates, and one date or the title,
  notes, place and reminder of all dates can be changed; the time of all
  dates is changed in Outlook. An event keeps one reminder. A deleted event
  goes to UniHub's bin and comes back into Microsoft from there; a whole
  repeating event is deleted for good at Microsoft, as one date is, and only
  where deleting from the bin is allowed. Single events move between
  Microsoft calendars and UniHub lists. The calendars are switched on in the
  mail account's settings, where replacing a calendar the mailbox had before
  says what goes with it (task states and subtasks on its events).
- In an event that is shown read-only (a meeting, a read-only or subscribed
  calendar, a calendar shared to read), web addresses in the place and the
  notes are links that open outside UniHub, so a meeting's link reaches its
  app. A Microsoft meeting's join link is added to its notes.

### Changed

- Meetings (events with attendees) in synced calendars, Microsoft or CalDAV,
  are read-only in UniHub: editing, deleting, moving or restoring them is
  refused before anything is sent, so attendees never get an update or a
  cancellation from UniHub. One meeting date makes its series read-only.
  Your task state and subtasks on a meeting still work.
- The reference pictures of the interface gain the Microsoft 365 registration
  page, the add dialog with "Sign in with Microsoft" and a mailbox that waits
  for its sign-in; the pictures of Server settings (the Microsoft 365 row) and
  of an event read below edit (place and notes as text with links) changed.

## 0.37.0

UniHub opens sooner: the last lists show at once and refresh, a start asks
the server for less, and the offline copy is fetched only when it changed.
Nothing to configure, and the Android app needs no update.

### Changed

- The server answers what a page needs to start (the person, modules, rules,
  settings and this device) in one request, `GET /api/start`; the separate
  routes stay.
- Mail's account list, folder list and unread counts share one count of the
  mailbox when they are asked at the same time, and a mail list counts its
  messages while it reads its first page.
- The offline copy is answered "unchanged" without sending it again when the
  page already holds the same copy.
- A page asks for its start while UniHub's code still loads, and its own
  lists right after: Mail no longer waits for the account list before asking
  for the messages of the last account view.
- What is not the open page waits until it has shown: the attention tray,
  reminders, push registration, the device's "open" report, Contacts'
  duplicates and bin, and Chat outside the Chat and call pages. A call still
  rings at once.
- The offline copy is refreshed once it is five minutes old, and "Saved" says
  when the server last confirmed it.
- Chat shows the chat list it kept from the last visit at once, reads its
  stored messages once per start, and asks for its chats once.
- A start shows the last lists of Mail, Calendar, ToDo and Contacts at once
  and refreshes them behind. They are kept on the device sealed with a key the
  server gives only to a signed-in session of that person on that device, so
  they cannot be read offline, after sign-out or by another person; they open
  only after the app lock, and a module that is off or locked is left out.
- Chat's encryption runs in a worker beside the page instead of on it.

### Fixed

- On a desktop browser, Mail with many folders that have unread mail no longer
  lets the whole page scroll past the app, with a second scrollbar beside the
  message list's.

## 0.36.1

### Fixed

- A PDF whose fitted page is just taller than the viewer no longer flickers
  between two zoom levels in a desktop browser.
- Closing a new message after emptying it again (Cancel or Escape) no longer
  leaves the draft its autosave made, with the half-typed recipient, in Drafts.
- In the Android app, Chat says when incoming calls can show only as a banner
  on the lock screen (Android's full-screen call screens are off for UniHub),
  with "Allow…" opening that setting.
- A call that fails on the other person's device before it is answered (for
  example, their app has no microphone permission) now tells the caller "The
  call did not connect on <name>'s device."; that device says why.
- A group call shows "Leave" and its group screen from the moment it is
  started, and "Join" on a second device of someone already in the call says
  "You are in this call on another device." instead of "Answered on another
  device."
- Mail's unread counts are counted much faster for a large mailbox, and one
  person's counts no longer read every other person's mail on the server.
  Opening Mail asks for them once instead of twice.
- The list of mail accounts, which every page asks for, no longer writes to
  the database each time.
- Chat reads its account, chats and messages once when a page opens instead
  of twice, and the Chat page no longer asks for the module settings again.
- Chat's encryption module is sent compressed: an update downloads about
  1 MB less.
- Chat's file limit: a file larger than the limit your administrator set
  (Settings › Chat) is refused before it is uploaded, naming that limit, and a
  file of exactly the limit is accepted.
- When Chat is switched off for someone during a call or a ring (by
  themselves or by an administrator's rule), they leave the call at once and
  are no longer rung; a call between two people ends.
- Someone removed from a group chat while its call rings for them stops
  ringing within seconds and gets no "Missed call" for a chat they can no
  longer open.
- A group call nobody answered shows as a red "Missed call" only to the
  people who were rung and neither joined nor declined; the others see "No
  answer".
- A call between two people no longer hangs when one of its connection
  messages is lost on the way to the server.

## 0.36.0

Group voice calls: a group chat has a call of up to 8 people, its sound
always through UniHub and encrypted on the devices. In a chat of up to 8
everyone is rung; in a bigger one the others are told and join from the
chat. The relay for calls is removed: calls between networks go through
UniHub's own web connection, so the reverse proxy must pass WebSockets. The
first start runs database upgrade 35, which adds one empty table. Starting
or joining a group call in the Android app needs its 0.36.0 version; the
0.35 apps ring for them and answer them. [Upgrading](docs/UPGRADING.md#0360-group-calls)
says what to remove, and [Chat](docs/CHAT.md#calls) what the server sees of a
group call.

### Added

- **Group calls.** A group chat has a voice call of up to 8 people at once.
  "Call" in a group chat's header starts it, or joins it ("Join") while one
  goes on. In a chat of up to 8 people everyone who can take a call is rung;
  in a bigger chat nobody is rung and the others get a "started a call"
  notification. Browsers, the installed web app and the Android app ring for
  it, and everyone in it hears everyone; the call ends when its last person
  leaves. The sound always goes through UniHub: each device encrypts what it
  sends under a key of its own, made anew at every join, and gives that key
  to each other device in the call sealed between the two, so the server
  cannot listen. The Android app of 0.36.0 starts and joins group calls; an
  older one rings for and answers them and says to update to start one. A
  database upgrade adds one table.
- **The screens of a group call.** The ring names who started the call and
  the chat. The call's screen has the chat's name and the people in it, up
  to 8: a ring around whoever speaks, a crossed microphone on whoever is
  muted (other people's follows within about two seconds) and "ringing…"
  under those still rung. "Leave" leaves the call, which goes on for the
  others. While a call goes on without you, the chat shows a bar with how
  many people are in it and "Join", or that the call is full, and the chat
  list marks the chat. Afterwards the chat keeps a line such as "Voice call,
  4 people, 12 min" with "Call back".

### Fixed

- **A device signed out from another device no longer rejoins Chat on its
  own.** Signing in on it again kept its chat messages and key, so it was
  back in every chat without the passphrase or an approval. It now starts
  Chat empty and waits like a new device; the same goes after the clean-up
  of unused devices or an instance restore. After an instance restore,
  chat messages newer than the backup are therefore lost, also on the
  devices that held them.

### Removed

- **The relay for calls** (coturn) is no longer in the image, and the image
  no longer exposes ports 3478 and 49160 to 49200. Calls that cannot connect
  directly go through UniHub's web connection, as they do on every
  installation without a relay since 0.35.1; the reverse proxy must pass
  WebSockets. Such a call now runs over TCP where a relayed one ran over
  UDP, so it can stall on a poor mobile link. An installation that still
  sets a `TURN_` variable starts normally; the log and Server settings ›
  Calls say to remove it and to close the ports
  ([Upgrading](docs/UPGRADING.md#0360-group-calls)).

### Changed

- **TypeScript 7.** The frontend, the workers and the API are compiled by
  TypeScript 7.0; the emitted API is the same apart from whitespace. Nothing
  a person sees changes.

## 0.35.1

Calls between different networks, a phone on mobile data and a computer at
home, no longer need a forwarded port or the relay: when the two devices
cannot connect directly, the call's sound goes through UniHub's own web
connection, encrypted on the two devices. The reverse proxy in front of
UniHub must pass WebSockets; Server settings › Calls checks it, and
[Upgrading](docs/UPGRADING.md#0351-calls-between-networks) says what each
proxy needs. No database upgrade runs. [Chat](docs/CHAT.md#calls) says what
the server sees of a call that goes through it.

### Added

- **Calls through UniHub.** When two devices cannot connect directly, the
  call's sound goes through UniHub's server over the same web connection as
  the rest of UniHub, encrypted on the two devices with a key made for that
  call; the server passes it on without reading or storing it. The direct
  connection, and a configured relay, are still tried and take over as soon
  as they connect. The call's screen says "Through UniHub" under the time
  while the sound goes that way. UniHub carries up to 100 such calls at
  once. Browsers without WebCodecs audio (Firefox on Android, Safari before
  26) still call directly only.
- **Server settings › Calls** says "Calls between networks: working",
  "blocked by the reverse proxy" or "could not be checked", from a check the
  administrator's own browser makes through the reverse proxy, with a link to
  what the proxy needs.

### Changed

- **The relay for calls is optional.** Calls between networks work without
  it; where it is configured, a call that connects through it uses it in
  place of UniHub's path. The Server page calls it optional.
- **A call that cannot connect says why** where it is known: the reverse
  proxy in front of UniHub does not pass WebSockets (an administrator can
  switch on WebSocket support there), this browser or the other person's
  cannot carry calls between networks, or UniHub is carrying too many calls
  right now. Otherwise it says "Could not connect. Check the connection and
  try again." instead of pointing at the relay.
- **Reference pictures.** `call-active-*` shows "Through UniHub",
  `call-ended-*` the reverse proxy's words, and four new pictures
  `server-settings-*`, Wide and Phone, dark and light, show Server settings
  with the check blocked by the reverse proxy.

### Fixed

- A call that fails before it is answered, for example because the other
  phone could not use its microphone, now says "<name> could not take the
  call." instead of pointing at the relay for calls.
- A call the server refuses (the other person has no device in Chat, or
  calls are off for either of you) no longer leaves an empty chat behind.
- When you call someone from the Android app at the moment they call you,
  the app now answers their call instead of ending it as failed. This needs
  the 0.35.1 app.
- A device that joins Chat gets chat updates at once, also when the server
  was just checking its live connection, instead of up to 25 seconds later.
- The relay for calls is now also offered over TCP port 3478 when
  `TURN_URLS` names a `turn:` address without a transport, as the examples
  do, so calls from networks that block UDP can use it.
- When the start refuses the relay's secret or `TURN_EXTERNAL_IP` (and logs a
  warning), the relay is no longer offered to devices and the Server page no
  longer says it is configured.

### Known issues

- An empty interface after a reload under an app lock the administrator
  requires was reported and could not be reproduced: in every variant tried
  the lock's prompt showed within a moment.
- A call through UniHub has not been tried on a real phone yet: the
  earpiece, the speaker, Bluetooth and echo were checked only on the Android
  emulator and in desktop browsers.
- Where the relay is used, two devices that both need it still do not reach
  each other through it with host networking
  ([Calls between networks](docs/INSTALLATION.md#calls-between-networks)); such a
  call goes through UniHub instead.

## 0.35.0

Voice calls between two colleagues, in the browser, the installed web app
and the Android app, with the sound encrypted between the two devices; and
a new phone or browser joins Chat only once you let it in. The first start
after the upgrade runs database upgrades 33 and 34, which take moments.
Calls between different networks need the relay for calls, which is built
into the image and stays off until it is configured and its ports are
forwarded (see [Upgrading](docs/UPGRADING.md#0350-calls)).
[Chat](docs/CHAT.md#calls) says what the server sees of a call.

### Added

- **Voice calls between two colleagues.** "Call" is in a chat between two
  people, on a colleague in Contacts › Company and on a contact who is a
  colleague. Every open UniHub page of the other person rings: a dialog over
  whichever page is open with "Answer" and "Decline", the tab's title, a
  quiet ring and, where you allowed notifications and the page is not in
  front, a notification. The call's screen shows the time, "Mute" and "Hang
  up", says "Reconnecting…" when the connection breaks, and can be put aside
  with "Hide" while the call goes on; a bar at the bottom brings it back.
  Calls are sound only, between two people, one at a time. The sound goes
  from device to device, encrypted, and is kept nowhere. A browser asks for
  the microphone at the first call.
- **Calls in the Android app ring while it is closed and the phone is
  locked**, through Android's own call handling: the call screen over the
  lock screen, the phone's ringtone, Answer and Decline on the notification,
  and answering from a headset or a car's hands-free. "Call" in the app
  places the call the same way. The call keeps running with the screen off;
  the sound button chooses the earpiece, the speaker or a headset, and the
  screen goes dark at the ear. "Open chat" on the call screen asks for the
  phone's unlock and the call goes on. Calls ring on a phone while UniHub's
  notifications are on there, or while the app is open. On Android 10 the
  app takes no calls. On Android 13 or later, turning on the app's
  notifications also asks for the microphone, where Android still has to ask
  about notifications; a call answered without the microphone ends at once,
  and the caller reads that it failed. An app from before this version rings only while it
  is open; Settings › Chat then says "Update the UniHub app to get calls while it is closed."
- **Settings › Chat › "Calls on this phone"** in the Android app: the
  microphone, full-screen call screens, notifications and "Allow in
  background", each with "Allow…". Missed calls have a notification channel
  of their own.
- **A call can be answered while UniHub is locked.** The ring then says
  "Incoming call" without the name, and answering does not unlock UniHub:
  only the call shows.
- **Calls leave a line in the chat**: "Voice call, 5 min", "Missed call",
  "Call declined", "No answer" or "Call failed", who called and when, and
  "Call back". The chat list shows it as the chat's last line, and a missed
  call counts as unread and has its notification ("Missed call from Alex").
- **A policy for calls.** The administrator policy `chat.calls` allows or
  forbids voice calls, for everyone or for a group: "Calls" in the Chat
  group of Server › Policies. Where a call cannot be placed, "Call" stays
  greyed and says why.
- **The relay for calls** (coturn) is part of the image, for calls between
  different networks such as a phone on mobile data and a computer at home.
  It starts when `TURN_SECRET` is set, and its ports must be published and
  forwarded ([Calls between networks](docs/INSTALLATION.md#calls-between-networks)).
  The Server page says whether it is configured.
- **Reference pictures.** Forty-two new pictures with fixed synthetic data,
  Wide and Phone, dark and light: `chat-waiting-*`, `chat-waiting-code-*`,
  `chat-waiting-alone-*`, `chat-approval-*`, `call-ringing-*`,
  `call-calling-*`, `call-active-*`, `call-reconnecting-*`, `call-ended-*`,
  `call-page-phone-*` and `chat-calls-*`. Changed within the accepted design:
  the chat pictures gain "Call" in the header, the people of a group chat
  the new reasons, Settings › Chat the two ways a device is let in and
  "Calls", the Policies pictures the row "Calls", and the device list
  "Waiting for Chat".

### Changed

- **A new phone or browser is let into Chat by you.** After signing in, a
  device gets nothing of Chat: no chats, no unread count, no notifications.
  Chat says so and offers two ways: enter your chat passphrase there, or
  "Ask for approval" and approve it on a device that shows your chats,
  after checking that both show the same six-digit code. Either way your
  earlier messages come along. "Not now" leaves Chat closed on that device;
  the rest of UniHub works. Devices signed in before the update stay in
  their chats.
- **"A device asks to join your chats"** opens on your devices that show
  your chats, on whichever page is open: the asking device's name, when it
  signed in and the code. "This was not me" removes the request and offers
  to sign that device out.
- **A colleague can be written to once they have set Chat up.** A chat with
  someone who cannot be written to says why: "<name> has not set up Chat
  yet." or "<name> is not signed in to Chat on any device."
- **"Start a new key" waits for your other devices.** While another device
  of yours is in Chat, the screen names it instead of starting a new key:
  set a new passphrase there, or sign a lost device out first under
  Settings › Security › Devices, which marks a device that is not in Chat
  yet "Waiting for Chat". It still asks for your account password only.
- The `Permissions-Policy` header allows `autoplay` for UniHub's own pages
  (`autoplay=(self)`), so a call can ring and the other person be heard. A
  reverse proxy that sets this header itself needs the same value.
- The Android app is built with Google's Core-Telecom 1.1.0 against
  Android 16 QPR2 (compile SDK 36.1; it still targets Android 15) and no
  longer declares `BLUETOOTH_CONNECT`.

### Known issues

- **A headset or car answer with nothing of UniHub on screen** (full-screen
  call screens off, or another app in front) is not answered until UniHub
  is opened: the notification says "Not connected yet" with "Open UniHub to
  talk". If the caller gives up first, it is a missed call.
- **Two devices that both need the relay** connect only over IPv4 and only
  on Docker's own network: with host networking, or over IPv6, such a call
  does not connect.
- **Not yet checked on real phones**: the sound after "Open chat", a call
  with the screen off, the earpiece, Bluetooth headsets, the proximity
  sensor, and full-screen call screens on each phone maker's Android.

## 0.34.0

Group chats, files and voice messages in Chat, all end-to-end encrypted,
with mentions, search and an administrator's rule for how long chat
messages are kept. The first start after the upgrade runs database upgrade
32, which takes moments. A reverse proxy in front of UniHub must let chat
uploads of 101 MB through (see [Upgrading](docs/UPGRADING.md#0340-group-chats)).
[Chat](docs/CHAT.md#what-the-server-sees) lists what the server sees: the
names of group chats are not encrypted, and the server learns who is in a
chat, who was mentioned and how large each file is.

### Added

- **Group chats.** "New group" in Chat makes a chat of up to 100 people:
  the people you choose (the people of your own groups, or anyone when the
  administrator allows it), or the members of an organisation group you
  manage (also from the group's page), which changes with the group.
  Messages carry their sender's name and initials, "Read by 3 of 7" opens
  the names, and lines say who joined or left. Someone who joins reads from
  then on, never older messages.
- **The people of a group chat** open from its header: who manages it, who
  is online, and why someone's devices are not in it yet. A manager renames
  the chat and adds or removes people; anyone leaves a chat of chosen
  people. A removed person reads nothing new and the chat goes from their
  devices at their next sync.
- **Mentions.** "@" in a group chat offers its people. A mention is
  highlighted, more strongly for the person it names, and the chat shows
  "@" in the list while it is unread.
- **Notifications per chat**: all messages, mentions only, or nothing, from
  the bell in the chat's header. A group chat's notifications say "Alex in
  Launch" or "Alex mentioned you in Launch".
- **Files in a chat.** The paperclip, a paste or a drop attaches up to ten
  files to a message, encrypted on the device before they leave it. A
  picture shows its preview and opens in a viewer, a PDF opens in the
  reader, anything else is saved. A file on its way shows how far it is and
  can be cancelled; one above the administrator's limit is refused with the
  limit. Files are fetched only when opened.
- **Voice messages**, up to 10 minutes, from the microphone beside the
  field; the other person sees the length and plays it with a tap. A
  browser that cannot play another browser's recording offers to save it.
- **Search in Chat**, above the chats: chats by name and messages by text
  and file name, on this device only. A result opens its chat at that
  message.
- **Open with and Share for chat files in the Android app** (a new app):
  beside Save on a file, in the picture and PDF viewer, and on a voice
  message the page cannot play. The page decrypts the file and hands it to
  Android's sheet; an older app saves chat files and shows them in the page.
  Open with no longer offers Android's installer for an app package someone
  sent, in Chat or as a mail attachment: it goes to the sheet as a plain
  file.
- **Former colleagues.** Messages of someone who was deactivated or deleted
  keep their name, marked "former colleague"; their files stay.
- **Chat rules for administrators** on Server › Policies, for everyone or
  per group: who members may add to a group chat (the people of their own
  groups, or anyone), the largest file in a chat (50 MB unless changed),
  and after how many days chat messages are deleted (kept unless set).
  Settings › Chat tells each person how long their messages are kept and
  how large a file they can send.
- **Chat retention waits 24 hours and warns.** A chat follows the shortest
  time among its active people, and deleting starts 24 hours after a chat's time
  got shorter, also when someone under a shorter rule joins. Saving a
  shorter rule shows how many messages and files it would delete and needs
  the typed word DELETE besides the password; everyone it reaches gets the
  rules notice, the Policies page shows the change that waits with "Undo",
  and each affected chat says so under its header. Adding someone under a
  shorter rule to a chat says so before it is confirmed. Only the owner can
  start deleting at once ("Apply now…", with the password, in the activity
  log). Retention deletes even while deleting for good is not allowed;
  earlier instance backups still hold what it deleted.
- **Chat files on Server › Storage**, counted toward their sender; a
  deleted person's count as "former colleagues".
- **Reference pictures.** Twenty-eight new pictures with fixed synthetic
  data, Wide and Phone, dark and light: `chat-group-*`, `chat-people-*`,
  `chat-files-*`, `chat-recorder-*`, `chat-search-*`,
  `chat-retention-dialog-*` and `chat-retention-pending-*`. Changed within
  the accepted design: the other chat pictures gain the group chats in the
  list, "New group", the bell in the chat's header, the search field, the
  paperclip and the microphone, and a chat with files in the list;
  `chat-passphrase-*` change only in the navigation's Chat count;
  `settings-chat-*` gain "Messages and files"; the Policies page and a
  group's Rules view say in their first paragraph which rule deletes.

### Changed

- **Reverse proxy.** UniHub's own Nginx takes chat uploads of up to 110 MB
  on their own path, unbuffered, and keeps 40 MB elsewhere. A proxy in
  front must allow 101 MB there ([Installation](docs/INSTALLATION.md#1-prepare-your-server-and-browser-address)).
- **Backups.** The instance backup carries chat files, as ciphertext, in a
  new file root `chat`; a backup made before still restores. Personal
  backups still carry no chats and stay data schema 8.

### Fixed

- Moving a repeating event of one of UniHub's own calendars for all its
  dates across a clock change (a Saturday series moved to Sunday, for
  example) keeps every date: the dates on the other side of the change no
  longer lose their ToDo progress and subtasks, a date removed earlier does
  not come back, and the series keeps its hour.

## 0.33.0

Chat: 1:1 chats between the people of your UniHub, on the web and in the
Android app, always end-to-end encrypted. The first start after the upgrade
runs database upgrade 31, which adds empty tables and takes moments; Chat is
then on for everyone (see [Upgrading](docs/UPGRADING.md#0330-chat)).
[Chat](docs/CHAT.md) says what the encryption protects and what it does not.

### Added

- **Chat messages are end-to-end encrypted** with MLS (OpenMLS, built into
  the page as WebAssembly). The server stores and passes on what it cannot
  read; it sees who writes to whom and when, never what. Only the devices of
  the two people in a chat can open it. It protects against anyone who reads
  the server's database, backups, disks or logs, an administrator included,
  as long as the chat passphrase is not easy to guess
  ([why](docs/CHAT.md#what-the-encryption-protects)), but not against a
  server someone changed to attack its users, because every client loads
  its code from the server.
- **The Chat page.** Your chats are listed with the newest first, each with
  its last message, its unread count and a dot while the other person has
  UniHub open. A chat shows its messages by day; under your own messages it
  says "Sending…", "Sent", "Delivered" or "Read", and a message that did not
  go out offers "Try again" or can be discarded. Each message has a menu:
  Reply quotes the message, Edit and Delete are for your own. Web addresses
  become links. A device someone added shows as a line in the chat ("You
  added a device" for your own, as a quote of your own message says "You"),
  and a message this device could not open says so. On a phone an open chat takes the screen above the keyboard.
- **Start a chat with "Message"** on a colleague's entry in Contacts ›
  Company, or on one of your contacts that has a colleague's address. One
  chat per pair of people: starting it again opens the same one. A person
  who cannot be written to (deactivated, Chat off for them, or not opened
  UniHub since the update) keeps their chat readable, with the reason in
  place of the composer.
- **The chat passphrase.** Chat asks you to choose one when you first open
  it: at least 12 characters, with a hint at its strength. It brings your
  earlier messages to a new phone or browser. Without the passphrase and
  without another signed-in device, a lost device means lost history:
  nobody else can restore it, not your organisation and not an
  administrator. It should not be your sign-in password, and it never
  leaves your devices.
- **Chat on a new device.** New messages arrive at once. "Enter your chat
  passphrase" brings the earlier ones, and the list says how far they are;
  "Not now" opens the chats without them, and a fetch that broke off goes on
  by itself. A forgotten passphrase is replaced
  on a device that still shows your chats, with your account password; if
  none does, "Start a new key" says what is lost before it starts.
- **Deleting a chat message** removes it, with its earlier versions, for
  both people. It is final, so it is refused, greyed out with the reason,
  while the administrator does not allow deleting for good. An edit is
  marked "edited".
- **Read receipts and presence** ("UniHub is open") show only when both
  people have them on.
- **Settings › Chat.** Whether others see that you have UniHub open,
  whether they see that you read their message, and what a chat
  notification shows, each greyed out with the reason where your
  administrator fixed it. "Set a new passphrase" asks for your account
  password, not the old passphrase. The page says what the encryption
  protects, and that a browser cannot block screenshots while the Android
  app does in Chat.
- **Chat notifications.** At "Sender and message" each device shows the
  start of the message, which the sender encrypted for that device; "Sender
  only" shows who wrote, "Nothing" only "New message". A device whose app
  lock covers Chat, or a person whose time to set up two-factor sign-in has
  run out, gets "New message" only. One notification per chat, replaced and
  sounding again with the newest message; tapping it opens the chat. A
  message read or deleted before its notification went out is not sent.
- **Chat in the Android app.** Notifications show the message text, in a
  "Chat messages" channel of their own. While Chat is open the app refuses
  screenshots and screen recording and shows blank in recent apps, whatever
  the screenshot policy. Apps before 0.33 show "New message", do not block
  Chat and cannot lock it.
- **Chat for administrators.** Server › Policies has Chat among the modules
  (off for everyone or a group) and a Chat group that leaves presence and
  read receipts to each person or keeps them always on or always off. Chat
  can be one of the modules the app lock covers or must cover; an Android
  app from before 0.33 locks the other modules and says "Update the UniHub
  app to lock Chat."
- **Which devices hold chat keys.** Settings › Security › Devices marks
  them "Chat"; signing such a device out also takes it out of your chats.
- **Chat in navigation.** Chat shows its unread count in the rail and the
  bottom bar (on a phone, More carries the count of the pages it holds) and
  can be chosen as the start page under Settings › General.
- **Reference pictures.** Twenty new pictures with fixed synthetic data:
  Chat beside an open chat at its newest and at its first messages (Wide),
  the list and an open chat (Phone), and the chat passphrase where it is
  chosen and where it is entered and Settings › Chat (Wide and Phone).
  Changed with these screens: Settings › Security › Devices (the "Chat"
  mark) and the Policies page at its App lock group (Chat among the
  modules).

### Changed

- **The page may now run WebAssembly.** Its security policy allows
  `'wasm-unsafe-eval'` for Chat's encryption module; `eval` and scripts from
  elsewhere stay refused. A reverse proxy that sets its own policy needs the
  same.
- **Backups.** Chats are in no personal backup, which says so ("Chats are
  not in this backup. They are restored with your chat passphrase.");
  personal backups stay data schema 8. The instance backup carries chats as
  ciphertext. After an instance restore every device enrols for Chat again,
  and messages newer than the backup are only on the devices that hold them.
- **Building the image** also builds Chat's encryption module from Rust in
  a stage of its own, which adds a few minutes. The crates' licence notices
  ship in the image.

## 0.32.0

Shared calendars: share your calendars and task lists, calendars for groups
and for the organisation, repeating events in UniHub's own calendars, a
calendar's change of owner, and Calendar and ToDo widgets on Android. The
first start after the upgrade runs database upgrade 30, which takes about 20
seconds per 100,000 events; back up first (see
[Upgrading](docs/UPGRADING.md#0320-shared-calendars)).

### Added

- **Share your calendars and task lists.** A calendar kept in UniHub has
  Share in its settings (the gear beside it in the Calendar panel): give
  people and groups one of five levels. "Sees busy times" shows only when
  something is on, as "Busy"; "Can read" shows everything; "Can add
  subtasks" also adds subtasks to events and tasks and changes only its
  own; "Can edit" creates, changes, ticks and deletes; "Can manage" also
  shares. An administrator shares with anyone, a member with the groups they
  are in and the people in them. A calendar synced from a provider says
  "Shared at its provider" instead.
- **Calendars others share with you.** The Calendar panel lists them under
  "Shared with me", "Groups" and "Organisation", with whose they are and
  "Read-only", "Busy only" or "Archived" where that applies. Each one is
  switched on or off and coloured for you alone, on every device. An event
  you cannot change opens read-only and says why; where you can add
  subtasks, they come first and each says who added it. Your reminders on an
  event in someone else's calendar are your own. Search, the offline copy
  and the widgets include them; a calendar no longer shared with you leaves
  them.
- **Shared task lists in ToDo.** Tasks of a list shared with you show with
  whose list it is. Whoever can edit the list ticks its tasks; the order of
  the tasks stays your own.
- **Group calendars.** A group's manager makes a calendar for the group on
  the group's page under Settings › Your groups (an administrator under
  Server › Groups): every member sees it and adds subtasks to its events
  and tasks, and the managers schedule in it, share it further, rename and
  delete it.
- **Server › Calendars** for administrators: the calendars of the
  organisation, such as holidays or a support rota, and of the groups (New
  calendar, name and colour, Share, Delete, and Restore for a deleted one),
  and every person's calendar that is shared with someone, by its name and
  numbers only.
- **Repeating events in UniHub's own calendars.** The event dialog has
  Repeat: daily, weekly, every weekday, monthly on a day or on the first to
  last weekday, yearly, or a rule of your own (every so many days, weeks,
  months or years, on which weekdays, ending never, on a date or after a
  number of times). A series keeps its local time across daylight-saving
  changes. Saving or deleting one of its dates asks "This event" or "All
  events"; each date keeps its own ToDo progress, subtasks and reminders
  when all events change. Calendars synced from a provider keep getting
  their repeating events from the provider.
- **"Notify me of others' changes"** in a calendar's settings, for your own
  UniHub calendars and those shared with you: a notification when someone
  else adds, changes, ticks or deletes something there. It is off until you
  switch it on.
- **A shared calendar's own bin.** The Calendar's Bin has a "Deleted from"
  row for the calendars others share that you can edit: what anyone deleted
  from one waits there, and everyone who can edit it restores it. A
  restored event comes back without other people's own reminders and their
  place for it in their task order.
- **A calendar can change its owner.** "Hand over…" in the settings of one
  of your own UniHub calendars offers it to a colleague; they find the
  offer at the top of their Calendar panel and accept or decline, and you
  can withdraw it. Once accepted, the calendar is theirs with all its
  events, you can still edit it, and everyone it is shared with keeps it.
  A manager of a group a calendar is shared with can offer it to a member
  of that group or hand it over at once. An administrator hands any
  calendar of Server › Calendars to a person or to the organisation at
  once, with their password; the former owner is told.
- **Archive a calendar.** An administrator archives a calendar under
  Server › Calendars: everyone still sees it, nobody changes its events or
  shares, its owner included, until an administrator unarchives it. Its
  owner can still rename it and change its colour.
- **Shared calendars when a person leaves.** The Deactivate and Delete
  dialogs under Server › People list the calendars the person shares and
  ask what happens to each: leave it as it is (only when deactivating, the
  default), hand it to a colleague, make it an organisation calendar (the
  default when deleting) or delete it.
- The activity log names the hand-over, archive and deletion of a calendar
  by an administrator or a group manager.
- **Calendar and ToDo widgets on Android.** The app puts the next 14 days
  and your open tasks on the home screen, from your own, shared, group and
  organisation calendars; tick a task off right there. They follow your
  notification detail (the app lock does not hide them) and empty when you
  sign out. Resize them from three cells wide to the whole screen; a tap on
  an event or task opens it in UniHub. They need the 0.32.0 app and a
  server of this version.

### Changed

- **ToDo shows a repeating item once under "Later"**, at its next date,
  instead of every date of the next two years; ticking it brings the next
  one. Overdue and today's dates all stay, and the calendar still shows
  every date. This also applies to repeating events of calendars synced
  from a provider.
- An event that exists moves only between calendars of one owner, so its
  Calendar chooser lists those; a new event or task goes to one of your own
  calendars or one you can edit.
- **Personal backups** carry repeating events (data schema 8). UniHub
  0.31.x and older cannot read a backup made by 0.32.0; 0.32.0 reads every
  older one.
- **Reference pictures.** New pictures of the shared calendars, the share
  dialog, an event for a contributor, a custom repeat, an offered calendar,
  Hand over…, Server › Calendars and the Deactivate dialog; the Server
  pictures of an administrator gain "Calendars" in the panel: added content
  within the accepted design.

### Fixed

- A reminder or notification that fell due as the clock turned a second
  could arrive half a minute late; it now goes out at once.

## 0.31.0

### Added

- **Shared address books in Contacts.** The Contacts panel has a Shared
  group: Company first, then the books shared with you and those you made,
  and New book. Whoever makes a book manages it: Share gives people and
  groups reading or editing (an administrator shares with anyone, a member
  with the groups they are in and the people in them), and Rename and Delete
  book are in the book's menu. A contact is added to a book one at a time,
  or many at once by "Copy to" from your own contacts (a copy, not linked)
  or by importing a vCard or CSV file with the usual review. A book you
  only read says so and offers no changes.
- **Each book has its own bin.** A contact deleted from a book waits under
  the book's Deleted view, where everyone who can edit the book can restore
  it.
- **The company directory.** Company lists everyone with an active
  account, with the phone, job title and department they fill in under
  Settings › Profile, and their groups. An administrator corrects an entry on the person's page
  under Server › People.
- **"On my phones" per book.** A switch on every book, Company included,
  decides whether the Android app shows it in the phone's contacts
  (read-only). It is greyed out with the reason while an administrator
  forbids contacts on the phone.
- **Shared books in search, suggestions and the offline copy.** Search
  finds contacts in Company and your shared books and names the book; the
  composer suggests their addresses after your own contacts; the offline
  copy holds them, and a book no longer shared with you leaves it at the
  next refresh.
- **"Also in" on your own contacts.** A contact says which shared books hold
  the same email address or phone number. Nothing is merged across them.
- **Server › Shared books.** Administrators see every shared book, open it
  to manage it, and restore a deleted one.
- **Before deactivating or deleting a person**, the dialog names the shared
  books they manage. The books stay; administrators keep managing them.
- **Shared books on the Android phone.** With the 0.31.0 app, the shared
  books you keep "On my phones", Company included, show in the phone's
  contacts as read-only groups. Changes made to them on the phone are undone
  at the next sync; [Android app](docs/ANDROID.md#contacts-on-the-phone).
- **UniHub as the phone's email app.** With the 0.31.0 app, an email link in
  a browser or another app opens UniHub's composer with the address, cc,
  bcc, subject and text, also when the app was signed out or locked. Pick
  UniHub with "Always" when Android asks; [Android app](docs/ANDROID.md#email-links).

### Fixed

- **Policies: the two-factor preview counted 7 days for people already past
  them.** Before saving, it now says how many people get 7 days from now,
  who is still in theirs, and who must set it up at their next start.

### Changed

- **Reference pictures.** Ten new pictures (a shared book and its share
  dialog, Wide; a book's list and a company entry, Phone; Server › Shared
  books, Wide). The Contacts pictures in a wide window gain the Shared group
  in the panel and "Also in Suppliers" on the pinned contact, and the Server
  pictures gain "Shared books" in the panel: added content within the
  accepted design.

## 0.30.3

Fixes and changes the maintainer asked for after 0.30.2. No database
upgrade. Personal and whole-server backups are now off until an
administrator turns them on: read [the upgrade guide](docs/UPGRADING.md#0303-backups-off-by-default).

### Changed

- **Personal backups are off by default.** Backups are experimental and
  under construction, so creating and restoring them is not allowed until an
  administrator allows it under Policies. An administrator's earlier choice
  to forbid them stays. Backups already made can still be downloaded.
  Everyone sees the rules notice once after the update.
  While they are not allowed, Mail no longer offers "Download a backup
  first" before a change that removes mail from UniHub.
- **The scheduled whole-server backup is off by default.** It no longer runs
  by itself, even with its destination and key set, until an administrator
  turns on "Daily backup" on the Instance backup page.

### Added

- **Delete for good in a Download account's Trash.** Removes UniHub's copy of
  the selected messages and their files, after asking first. The mail server's
  copy is never touched. An administrator who forbids deleting for good also
  turns this off.

### Fixed

- **Nginx logs go to the container log.** The web server's access and error
  logs were files inside the container that grew until a restart.
- **A first start refuses an administrator address that is not an email
  address.** `BOOTSTRAP_ADMIN_EMAIL` without "@" created an administrator
  nobody could sign in as. UniHub now stops before setting anything up and
  says why. Installations that already have users start as before.
- **A message another mail program moves leaves UniHub's inbox within
  seconds** in Sync mode, instead of after up to about 15 minutes.
- **The contacts import button counts only the contacts it will import.**
  Cards marked to skip were counted; with nothing left it now says "Nothing
  to import".
- **Recently merged leaves out merges with nothing left to undo**, where the
  merged contact and every contact merged into it are gone.
- **Formatted mail carries its plain-text version.** Mail written with
  formatting went out as HTML only; it now also contains the plain text,
  also when sent from a draft, and the Sent copy keeps it.
- **A folder created in UniHub can be deleted at once.** Deleting it before
  the next sync answered that UniHub had not read the folder on the mail
  server yet.
- **A folder created again under the same name** at the provider now says to
  sync the account before trying to delete it again; refreshing the folders
  alone did not help.

### Pinned interface pictures

- The Settings → Backup reference pictures (Dark and Light) say
  "Experimental, under construction.", as the maintainer decided on
  2026-11-15.

## 0.30.2

Fixes found by testing on a live server. No database upgrade and nothing to
do when upgrading.

### Fixed

- **Re-importing a contacts export no longer merges contacts.** Reading
  your own unchanged export back merged duplicate pairs you had not merged,
  also a pair marked "Not the same person". Each card now goes back to its
  own contact and nothing changes.
- **Restore in the bin after a backup restore.** An item a backup restore
  had already brought back gave an error (a contact) or a second copy (a
  task). It now says the item is already back and stays in the bin, where
  you can delete it.
- **Switching a new message to plain text keeps the line above the
  signature.** The text written at the top ran into the "-- " line, so mail
  programs no longer saw the signature.
- **A message sent right after a change leaves no copy in Drafts.**
  Inserting a template or typing and sending within about a second could
  leave the sent message in Drafts as well.

## 0.30.1

Fixes after 0.30.0. No database upgrade and nothing to do when upgrading.

### Fixed

- **No notification content after the two-factor grace.** A person whose 7
  days to set up required two-factor authentication had ended was refused
  everywhere in UniHub but still got the sender, subject and event names in
  notifications. Their notifications now carry no content until they have
  set it up, as on a device without a required app lock.
- **The owner's and other administrators' data are the owner's.** An
  administrator who is not the owner could delete the owner's or another
  administrator's data, empty their bin, delete their backups, change or
  remove their mail and calendar accounts, and revoke another
  administrator's setup link. These are now the owner's alone; other
  administrators see the controls greyed with the reason. Members stay every
  administrator's to manage.
- **The two-factor grace runs once.** Removing a person from a group that
  requires two-factor authentication and adding them again gave them a new
  7 days. The grace now counts from the first time the rule applied to them
  and resumes when a rule applies again, until they set it up.

## 0.30.0

Organisation: people, groups, roles and policies. An administrator can run
UniHub for a company: add people with a setup link, put them in groups with
managers, and set the rules for everyone or a group. The first start after
the upgrade runs database upgrades 27 and 28, which make the earliest active
administrator the **owner**; nobody is signed out (see
[Upgrading](docs/UPGRADING.md#0300-organisation)).

### Added

- **People.** Server → People (formerly Users) lists everyone with their
  role, groups, sign-in state (Active, Invited, Not set up, Inactive,
  two-factor due) and last activity, filtered by group. **Add person**
  creates the account at once and gives either a **setup link** to copy
  (single use, valid 7 days, shown once, renewed or revoked from the person's
  page) or a first password the administrator types. It works in every
  sign-up mode. The link opens a page that shows the person the rules that
  apply to them before they choose a password.
- **Owner.** One person is the owner. Only the owner makes or removes
  administrators: deactivating, activating or deleting another administrator,
  or changing their password, two-factor authentication or setup link, is the
  owner's too, so one administrator can neither remove another nor sign in as
  them. Only the owner changes the owner's own sign-in, and nobody can
  demote, deactivate or delete the owner. Signing someone's devices out stays
  open to every administrator. The owner hands ownership to another active administrator from that
  person's page. "User" is now shown as **Member**.
- **Groups and managers.** Server → Groups lists Everyone (every active
  person) and the groups; a person can be in several. An administrator names
  **managers**, who find their groups under **Your groups** in More and in
  the Settings panel: they rename their group, add and remove members (choosing from the
  names and emails of active people) and read its rules, but cannot set
  rules, name managers, create or delete groups or open Server pages.
- **Rules per group.** Server → Policies has a **Rules for** chooser:
  Everyone, or one group. A group can only make a rule stricter, and for a
  person in several groups the strictest applies. Each row names Everyone's
  value, Everyone's page names the groups that set a key and flags groups
  that disagree, and the changed-rules notice reaches only the people whose
  own rules changed. Deleting a group takes its rules with it, and the page
  says so first.
- **New policies**, each for Everyone or a group:
  - **Two-factor authentication required.** Each person it reaches without
    it gets 7 days, with a reminder at every start; then they are guided to
    set it up and can only do that or sign out. Administrators are included,
    and turning it off is refused while it is required. Before saving, the
    page says how many people lack it and who is already counting down.
  - **Shortest password** (12, 14, 16 or 20 characters) for every password
    set from then on; existing passwords keep working.
  - **Longest time signed in** (30, 14, 7 days or 1 day since sign-in), on
    top of the 21-day idle rule; older sessions end at their next use.
  - **Modules and pages:** Mail, Calendar and ToDo, Contacts, Recordings and
    Music, or only the Music page, off and locked with the reason; their data
    stays and comes back when allowed again.
  - **Notifications show at most** everything, the sender or nothing.
  - **Contacts on the phone:** forbidden, the Android app removes UniHub's
    contacts from the phone at its next sync; they stay in UniHub.
  - **Offline reading:** forbidden, new offline copies are refused and each
    browser deletes its own copy as soon as it learns the rule (a device
    that never comes back online keeps it).
- **A person's devices.** An administrator sees a person's devices on their
  page and signs one or all of them out, with their password; the activity
  log records it. Deactivating someone signs them out everywhere and keeps
  their data, groups and manager roles for when they come back.

### Changed

- **Sign-in limits survive a restart.** The attempt limits are kept in the
  database instead of in memory; the limits themselves are unchanged.
- **Rights by permission.** The Server pages, menu entries and buttons follow
  what the person may do (owner, administrator or member) instead of the role
  name; greyed controls give the server's reason.

### Pinned interface pictures

- New pictures, dark and light: `people` (wide), `person` (wide), `groups`
  (wide), `group-policies` (wide: a group's rules), `invite` (phone: the
  setup-link page) and `two-factor-required` (phone: the prompt after the
  7 days).
- Changed pictures, dark and light, wide: `admin-policies` (the Rules for
  chooser and the new rule groups) and `admin-policies-app-lock`.

## 0.29.0

App lock: fingerprint and face. UniHub can ask for a fingerprint, a face or a
PIN before it shows what you lock, and an administrator can require it. The
first start after the upgrade runs database upgrade 26, which gives every
signed-in device a record of its own; nobody is signed out (see
[Upgrading](docs/UPGRADING.md#0290-app-lock)). The lock runs on the device:
read [App lock](docs/APP_LOCK.md#limits) for what it does not protect.

### Added

- **App lock.** Settings → App lock locks the whole app or chosen modules
  on this device. The Android app unlocks with a fingerprint or face, or the
  phone's PIN, pattern or password; a browser and the installed web app use a
  UniHub PIN of 6 to 12 digits kept in that browser. **Ask again** every time
  UniHub opens, or after 1, 5 or 15 minutes in the background; in the app
  also as soon as the phone locks. Turning the lock on asks for the unlock
  once, and weakening it asks first.
- **What a lock covers asks first everywhere.** A locked module's page, its
  sections on Today, its rows in the search, its counts in the navigation and
  the Settings sections that reach it show a lock instead; one unlock opens
  them all.
- **While locked, notifications carry no content** on that device ("New
  Email", "Event reminder"), and tapping one asks for the unlock before its
  page opens. Other devices keep their own detail.
- **The Android app hides itself.** Its recent-apps picture shows only the
  UniHub mark while the lock is on, and an administrator can block
  screenshots in the app.
- **Wrong PINs.** Five wrong UniHub PINs cost nothing; after that each try
  waits longer, the lock screen counts down the tries left, and the tenth signs
  the device out. **Forgot PIN? Sign out** does the same at any time.
  Signing out removes the PIN and the offline copy from the device;
  recordings not uploaded yet stay.
- **Administrators can require the lock.** Server settings → Policies → App
  lock requires the lock for the whole app or chosen modules, sets the
  longest time in the background, and can block screenshots in the Android
  app. Everyone confirms the changed rules first; a device that does not lock
  enough then shows **Your administrator requires the app lock** with **Turn
  on the app lock**. The server refuses what the device asks for meanwhile,
  administrators' own devices included. The Android app's contacts sync keeps
  working, and signing out, the password and two-factor settings stay open.
- **Devices.** Settings → Security → Devices lists each browser and app
  where you are signed in, with its last use, its lock and whether it gets
  notifications, and signs another one out. The activity log records it.

### Changed

- **Signed-in devices became Devices.** The list shows each device with a
  live sign-in once, and a browser that signs in again joins its earlier
  device instead of adding a row.
- **One push channel per device.** A browser or app that had registered a
  second channel keeps the one used last; it registers again at its next
  start.

### Android app

- Bridge level 3: the app lock with Android's BiometricPrompt, and on Android
  10 the phone's credential screen. The 0.28.x apps get the UniHub PIN and a
  hint to update. See [Android](docs/ANDROID.md#app-lock).

### Pinned interface pictures

- New pictures, dark and light: `settings-app-lock` (wide and phone),
  `lock-app` (phone: the whole-app lock screen), `lock-module` (wide: a
  module's lock screen), `lock-required` (phone: the administrator's prompt),
  `admin-policies-app-lock` (wide: the Policies page at its App lock group)
  and `devices` (wide: Settings → Security with Devices).
- Changed pictures, dark and light, wide: `settings-appearance`,
  `settings-pages`, `settings-backup`, `bin` and `admin-policies`; the
  Settings panel in them lists App lock.

## 0.28.4

For installers: MariaDB 13 is supported and every port can be chosen. No
database upgrade and nothing changes for an existing installation (see
[Upgrading](docs/UPGRADING.md#0284-mariadb-13)).

### Added

- **MariaDB 13 is supported and tested.** Every release now runs its
  database tests, and backs up and restores a whole installation, on
  MariaDB 13.0 as well as on 11.8 LTS. 13 is the version the TrueNAS catalog
  installs. The Compose file stays on 11.8 LTS, which MariaDB maintains
  until 2028; 13.0 is one of its quarterly releases, maintained only until
  the next one.

### Fixed

- **`UNIHUB_HTTP_PORT=4000` works.** 0.28.3 refused it because the API
  listens on 4000 inside the container; the API now moves to 4001 when
  Nginx is given that port.
- **`ALLOWED_ORIGINS` accepts an address however it is written.** An entry
  with capital letters, `:443`, a trailing slash or a path was compared
  letter by letter with what the browser sends and never matched, so
  sign-in failed. Each entry is now read as the origin it means.
- **A busy server no longer looks dead to the health check.** While all
  database connections are in use, the API answers the check with "busy"
  after a wait. That wait was longer than Nginx allows for the check, so
  the answer became an error. It now arrives in time.
- **No "Aborted connection" warning in MariaDB's log at every start.** The
  start-up check of the database now closes its connection properly.

## 0.28.3

For installers: the image starts in two more ways. No database upgrade and
nothing changes for an existing installation (see
[Upgrading](docs/UPGRADING.md#0283-any-user-any-port)).

### Added

- **The image runs as any user.** Started with `docker run --user` (`user:`
  in Compose, the user and group of a TrueNAS app), the whole container,
  Nginx included, runs as that user and needs no Linux capability. The
  uploads storage must be writable by that user. Started as before, as root,
  nothing changes.
- **`UNIHUB_HTTP_PORT`** sets the port Nginx listens on inside the container
  (80 unless set). The image's health check follows it.

### Changed

- **`TRUST_PROXY_HEADERS=true` is set in the image**, as the Compose file
  always set it. Every request reaches the API through the image's own
  Nginx; started without the setting, all visitors counted as one address
  for the sign-in limits. Behind your own HTTPS proxy, `TRUSTED_PROXY_CIDRS`
  still has to name that proxy. A deployment that sets
  `TRUST_PROXY_HEADERS` to `false` keeps its value.

## 0.28.2

A fix after 0.28.1. No database upgrade and no configuration change (see
[Upgrading](docs/UPGRADING.md#0282-folder-delete-across-servers)).

### Fixed

- **Deleting a mail folder deletes only the folder you saw.** Deleting a
  folder at the mail server worked by its name alone. A second try, or a
  request still waiting while the first ran, could delete a folder that
  another mail app had created again under the same name in the meantime. The
  folder list now tells UniHub which copy of the folder you saw on each
  server (its UIDVALIDITY, and its MAILBOXID where the server has one), and
  UniHub checks each copy just before deleting it; an incomplete or
  malformed answer from the server deletes nothing. A folder another app
  replaced under the same name and UIDVALIDITY (only its MAILBOXID differs)
  is treated as a new folder at the next sync, also when the server gives
  its messages the numbers the old folder's had used: they are read as new
  mail (also where an unfinished move into the old folder had been told one
  of those numbers), and deleting the new folder later keeps the old
  folder's mail. A
  folder that changed is
  left alone and the dialog asks you to look again; nothing is deleted on any
  server.
- **"Does not exist" is no longer taken as deleted.** When a server answered
  a folder deletion with "does not exist" but without the standard code that
  says so, UniHub also counted the folder as deleted if the server's folder
  list (which can be incomplete) left it out, and removed its mail in
  UniHub. It now counts a folder as gone only when the server says so with
  that code; otherwise the folder stays and the dialog asks you to try again
  after a refresh.
- **The dialog shows what happened on each server.** A folder on several
  mail accounts that was deleted on some servers only showed a short notice.
  The dialog now lists each account with its result: deleted, changed since
  you saw it, not deleted by the server, unknown (the server did not answer),
  or not tried yet.
- A page opened before the update asks you to reload UniHub before it
  deletes a folder at the mail server.

## 0.28.1

Fixes after 0.28.0. No database upgrade and no configuration change (see
[Upgrading](docs/UPGRADING.md#0281-fixes-after-0280)).

### Fixed

- **Read and star stay as you set them in a Download account.** A message
  you marked read, unread, starred or unstarred in UniHub could switch back
  at a later sync when another mail app had changed it on the server.
  Download now takes read and star from the server only once, when a message
  is first imported; after that, only your changes in UniHub count. Sync
  accounts still follow the server.
- **The Add task dialog fits a long email subject.** Making a task from a
  message with a long subject widened the dialog's form beyond the dialog, so
  on phones it scrolled sideways and cut off labels and the Cancel and Add
  task buttons. The subject is now shortened on one line, and the same
  dialog layout no longer lets a long folder name widen the Mail folders
  dialog.
- **Record no longer starts a second recording while the microphone question
  is still open.** On the Recordings page, another tap on Record while the
  browser or Android still asked for the microphone started a second capture
  that wrote into the same recording, and Stop could leave the first
  microphone on. Record now waits, disabled with a spinner, until the
  microphone answers; a refused microphone returns the page to its idle
  state, and a start abandoned by leaving the page or switching accounts
  releases the microphone when it answers late.
- **Clearing all mail accounts also deletes the stored messages.** Settings →
  Delete data → Mail accounts removed the accounts, their mail and the
  attachment files, but left each message's original file in the server's
  uploads, where nobody could see it but it still took space. It is now
  deleted as when one account is deleted.
- **There is always an administrator left.** Two administrators removing,
  demoting or deactivating each other at the same moment could both succeed
  and leave the server without one, and the only administrator could delete
  their own account in Settings. Now one of the two changes is refused, and
  the last administrator's account cannot be deleted.
- **An administrator's change of a person checks the administrator again as
  it happens.** Resetting a password, changing a role, deactivating or
  deleting a person went through even if the administrator was signed out,
  lost the administrator role or changed their password while it waited.
  Now it is refused and nothing changes, as for the other administrator
  changes since 0.28.0.

## 0.28.0

Data safety: encrypted backups that hold only your own data and open outside
UniHub, a bin for what you delete, a backup of the whole installation, and
rules an administrator sets for what may be deleted. The first start after
the upgrade runs database upgrade 25, which takes longer on large calendars;
back up first (see [Upgrading](docs/UPGRADING.md#0280-data-safety)).

### Added

- **A bin for what you delete.** Deleted contacts, events and tasks (also
  synced ones), lists with their events, and recordings go to the bin instead
  of being gone at once; mail keeps its Trash folders. Every delete says
  "Moved to the bin" with Undo. Each page's panel has a Bin entry to restore
  or delete for good, and Settings → Bin shows everything together. When the
  bin holds many items, it shows the newest and a Show older items row at the
  end loads the rest. Restore brings an item back as it was: a contact with
  its photo, values and UIDs, a task with its subtasks, done state and place
  in the list, a recording with its file. Several contacts deleted together,
  a merge, or a list with its events come back together. Settings → Delete
  data deletes what a page shows; what is in that page's bin stays until the
  bin is emptied, and its confirmation says so.
- **Synced events and tasks come back to their calendar.** Deleting an event
  or task of a CalDAV calendar still deletes it at the provider, and UniHub
  keeps it in the bin with its own details. Restoring it creates it at the
  provider again with the same identity, and its done state and subtasks
  come back. When its calendar is read-only now or gone, the bin asks which
  of your calendars or lists it should go to, for example when its calendar
  went with its account and you connected the account again. A repeating
  event whose dates have their own changes or details waits in the bin until
  a calendar can take it whole. Deleting one date of a repeating server event
  is not kept in the bin.
- **Choose how long the bin keeps items:** 7, 30 or 90 days or until you
  delete them (30 to start with). Changing it applies to what is already in
  the bin. While an administrator does not allow deleting from the bin for
  good, it keeps items at least as long as the minimum they set (30 or 90
  days or for good), and the shorter choices are greyed out with the reason.
- **The bin is in your backups.** Items in the bin travel with their section
  (contacts, calendar, recordings) and come back into the bin with the time
  they had left: a recording with its file, a contact with its photo.
- **Data-safety rules for administrators.** Server settings → Policies sets,
  for everyone on the server: which mail modes new accounts may use and
  which one they start in, whether mail is deleted at the provider (each
  person's choice, never, or always for new Download accounts), whether
  backups always include downloaded mail, whether people may create, restore
  or delete backups, how long a backup is kept at least before its owner can
  delete it (30, 90 or 365 days; nothing is deleted automatically), and
  whether people may add or remove mail and calendar accounts, delete
  UniHub's copy of an account's mail, delete their UniHub account, use
  Delete data, or delete from the bin for good. Every rule starts as UniHub
  behaved before, so nothing changes until an administrator changes one, and
  changing one deletes nothing. Saving asks for the administrator's password,
  and the activity log records each changed rule with its old and new value.
- **A rule shows where it applies.** A control a rule forbids stays where it
  is, greyed out, with the reason in plain words; a backup younger than the
  minimum says from which date it can be deleted. The server refuses the
  action anyway, and every refusal says why.
- **Deleting checks once more as it happens.** Every step that deletes,
  clears, removes an account or erases mail at the provider asks again at
  the moment it acts whether the rules allow it, whether its page is
  switched on and whether a restore of it is running; a rule changed, a page
  switched off or a restore started while it waited stops it before
  anything is deleted. Emptying the bin stopped part-way says how many items
  already went. When another change holds what the step needs for too long,
  it answers "Another change is in progress. Try again in a moment." and
  changes nothing.
- **A restore follows the rules in force.** A restore that a newer rule of
  the administrator forbids is refused with the reason, also one that was
  already waiting to start, and applies nothing.
- **Everyone is told when the rules change.** After an administrator changes
  a rule, everyone sees the rules in force once at the next start and
  confirms them with OK; closed without OK, the notice comes back at the next
  start. Settings → Profile lists them at any time, and the sign-up form
  lists them before an account is made.
- **An administrator can act for a person.** Admin → Users → a person shows
  their mail and calendar accounts (without credentials), backups and bin.
  With their own password, an administrator adds, changes or removes an
  account, deletes UniHub's copy of an account's mail, deletes a backup,
  empties the bin or deletes one item for good, and deletes a page's data
  for that person, also where a rule forbids the person to. The activity log
  records each action with the person concerned.
- **Instance backup.** With a destination (`INSTANCE_BACKUP_DIR`, a mount of
  its own) and its own key (`INSTANCE_BACKUP_KEY` or `_FILE`) set, UniHub
  backs up the whole installation, the database and every stored file,
  encrypted, daily and on "Back up now", keeping the newest ones. The time
  of the daily run (UTC) and how many are kept are set on the page with the
  administrator's password and apply without a restart; until then
  `INSTANCE_BACKUP_TIME` (03:30 UTC) and `INSTANCE_BACKUP_KEEP` (14) apply.
  A backup counts only after it has been read back whole with the key; a
  failed one leaves no file, and a run never writes over another run's file
  (also on a share without hard links). Files deleted while a backup copies
  are removed after it. The destination is for UniHub alone. Without the settings it is off and
  the server runs as before. The backup holds none of the installation's
  keys; keep them in a password manager. Server settings → Instance backup
  shows its status, its destination and key fingerprint, the schedule, the
  last and next run and "Back up now"; there is no download from the web
  page.
- **Restore command.** `node /app/api/src/instance-restore.js --file
  <backup> --key-file <key>` restores an instance backup into an empty
  installation and signs everyone out; mail accounts stay paused until
  reconnected, and no queued provider operation runs again. `--verify-only`
  checks a backup with the key ([Data recovery](docs/DATA_RECOVERY.md#instance-backup)).
- **Secrets as files.** Every secret can be a file, `NAME_FILE`, for example a
  Compose secret; `docker-compose.yml` shows how. Setting both with different
  values, or an unreadable file, stops the start with a message naming the
  setting.

### Changed

- **A backup holds what only UniHub has.** Contacts, local lists and tasks,
  recordings, settings and the connections of your accounts are in it. So is
  UniHub's own state on synced events and tasks: ToDo state, done time,
  subtasks, the email a task was made from, and your replies to invitations
  (UniHub keeps those to itself). What a provider holds downloads again after
  the accounts reconnect and is no longer copied: CalDAV and subscription
  events, and Sync-mode mail that is on the server. A Sync-mode message that
  UniHub keeps on its own stays in the backup: a draft or UniHub's own sent
  copy, Legacy mail, mail filed in another account, and mail that is gone from
  the server.
- **"Include downloaded mail"** decides whether Download-mode mail is in a
  backup; it starts on, because that mail may be the only copy. An account
  that deletes mail at the provider always includes its mail; the choice is
  then checked and greyed with the reason.
- **Every backup is a password-protected ZIP file that opens outside
  UniHub.** 7-Zip, Keka, Ark, WinRAR or `7z x` open it with its recovery
  password (AES-256). Inside are your mail as `.eml` files by account and
  folder, contacts as a vCard file, local calendars and tasks as iCalendar
  files, and recordings as their original files, ready for programs such as
  Thunderbird ([how to open one](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md#opening-a-backup-outside-unihub)).
  To restore into UniHub, upload the file unchanged; on another server it
  needs its recovery password. The backup of one mail account is the same
  kind of file. Backups made by 0.27 (`.unihub-backup`) still restore, as do
  unencrypted ones from before; the "Encrypt backups" switch is gone, and a
  backup from before 0.28 is marked "Not encrypted, made before 0.28" and
  still downloads and restores.
- **Uploaded restore archives are removed seven days after the upload,**
  never while a restore validates or runs from one; before, they stayed until
  deleted. After those seven days an upload can no longer be unlocked or
  started; upload the backup again. Backups you made are never removed automatically.
- **Backup and restore is a list of settings:** what to back up, "Include
  downloaded mail", what the backup holds and what it leaves out with counts,
  and the backups on this server. The
  review of a backup to restore lists the same, with the server's notes, also
  for old archives.
- **A restored calendar of a mail account links to it on the next change or
  sync,** and the mail account's calendar setting says so until then;
  opening the setting changes nothing.
- **Changing or turning off a mail account's calendar acts only on what you
  saw.** When another change got there first, for example another mail
  account took the calendar over, it is refused with "The calendar of this
  mail account changed meanwhile. Try again." and nothing is removed.
- **Your account changes take turns.** A second change to your mail or
  calendar accounts, from another tab or device, waits for the first instead
  of running into it, and starts from what the first left. When an account
  changed anyway while you edited it, the change is refused with "This
  account changed in the meantime. Try again.", writes nothing, and keeps
  what you typed while the account is read again.
- **A folder deleted on only some of its servers says where.** When a
  folder on several mail accounts is deleted and one server fails after
  others succeeded, UniHub stops and says on which accounts it went and on
  which it is still there. On the accounts where it went, it is gone in
  UniHub at once; deleting it again finishes on the others.
- **Adding an account under a rule set during its sign-in test.** When an
  administrator changes a rule while UniHub tests the sign-in of a new mail
  or calendar account, adding it is refused with the rule's reason and your
  entries stay in the dialog; for a mail mode or a provider deletion the
  rule requires, the dialog then fills in and locks the required values and
  the next try succeeds. A new mail account whose calendar a rule refused
  is added and says that its calendar wasn't connected, and why.
- **Restoring an older backup** brings back only what a new backup would
  hold and says what it left out. The ToDo state, subtasks and replies of its
  synced items wait for the calendar's next sync and are applied to the item
  with the same title and start for 30 days.
- **Backups download through a single-use download ticket** instead of a link
  that needs the session; the Android app can resume the download for an
  hour. The Android app no longer gives your session to Android's downloader:
  it gets only the ticket or the app update, which needs no sign-in. Install
  the new app when it is offered; older apps keep downloading with the
  tickets, and the new app saves a backup of a 0.27 server to Downloads
  itself.
- **Merged contacts are in the same bin.** Undoing a merge works as before for
  30 days, also by restoring a merged contact from the bin; after that, the
  merged-away contacts stay for the rest of your retention and come back on
  their own.
- **Deleting your UniHub account asks for your password,** and a wrong one
  deletes nothing.
- **Delete data for mail accounts waits for the provider.** It is refused
  while a change sent to a provider has an unknown outcome, as deleting one
  account with its mail already was. When calendars are connected from those
  accounts, it is also refused while Calendar is switched off or being
  restored.
- Startup refuses an instance backup key shorter than 32 bytes or equal to
  another secret (also written another way, such as base64 for hex), and a
  backup destination inside the stored files.

### Fixed

- **Turning on a calendar for a second mail account keeps the first one's
  task state.** When two mail accounts or aliases share a calendar login,
  turning the calendar on for the second deleted the calendars of the first
  and downloaded them again, losing the ToDo state, subtasks and replies
  UniHub kept on their events. The calendars now move to the second mail
  account with everything on them.
- **A task moved to another list before a restore no longer comes back
  twice.** Local tasks, lists and recordings now carry a stable identity, and
  a restore finds them by it wherever they are: Replace puts the task back as
  it was in the backup, Keep existing leaves it where you moved it. Moving a
  task between lists and calendars keeps its identity.
- **A synced task keeps its done state and subtasks through a restore.**
  After restoring a backup, the first sync of a server calendar brought its
  tasks back without the ToDo state, done time, subtasks and source email
  UniHub had kept for them. They now wait for the task, with every subtask
  however many it has, and are added when the sync brings it back.
- **Merging Gmail copies of one message keeps what the removed copy held.**
  When a confirmed Sync account merges copies of one Gmail message, the
  removed copy's snooze, filing history and tasks now go to the kept
  message. Copies with two different snoozes stay apart, and copies with a
  reminder or notification still pending merge once it has been delivered,
  so none is lost or sent twice. A kept copy whose content never loaded is
  downloaded. A task made from a copy while it is merged away is refused
  instead of linking a missing email. The confirmation counts only the
  copies the merge actually removes.
- **A move to another calendar no longer leaves the item twice, or writes
  when it should not.** A move interrupted in 0.27 after the server stored the
  copy, whose retry the server then refused, ended without looking and left
  the item in both calendars; it now checks what the server holds and keeps
  the copy it finds. A move that waited no longer writes to the server after
  Calendar was switched off, a calendar restore began or the account was
  paused meanwhile; it waits until they allow it again.
- **A change that waited is refused once its sign-in no longer holds.**
  Deleting your own account, an administrator's change for a person, and
  saving the rules or the instance backup's schedule check again, just
  before they act, that the session is still signed in, the password the
  same and the administrator still one; otherwise nothing changes.
- **A download in the Android app no longer closes the app** when Android's
  download service has not started yet, for example right after the phone
  starts; the app says the file could not be saved, and you can try again.

### Pinned interface pictures

- New pictures `settings-backup` (wide) and `bin` (wide and phone), dark
  and light: Backup and restore and the Bin, designed under P-29 and D29 for
  0.28.0.
- Changed pictures: the Settings panel gains its Bin entry
  (`settings-appearance`, `settings-pages`, wide) and the Contacts panel its
  Bin view (`contact-detail`, `contact-editor`, `merge-review`, wide); the
  list chooser (`new-task`, wide and phone) keeps the chosen list's name in
  front and puts the account annotation at the end of the control, and its
  options wrap a long name with the dot on the first line.
- Changed pictures `admin-policies` (wide, dark and light): the Backups
  rules read as a minimum (`backup.server_retention_days`), "Keep users' backups at least" and
  "Deleting backups", with the bin minimum row; wording only, same layout.

## 0.27.2

A fix for writing mail. No database upgrade and no configuration change (see
[Upgrading](docs/UPGRADING.md#0272-send-later-and-save-as-template)).

### Fixed

- **Send later at a picked time no longer sometimes sends the message at
  once,** and **Save as template no longer sends the message** you are
  writing. Confirming either dialog was also taken as Send.

## 0.27.1

Fixes for the Android app and for many changes saved at once. No database
upgrade; install the new Android app when it is offered (see
[Upgrading](docs/UPGRADING.md#0271-follow-up-fixes)).

### Fixed

- **"Open in app" always asks to connect to that server.** Opened from the
  link while the app was closed, the app sometimes showed its own "Connect to
  your UniHub" screen instead of the question "Connect to <server>?", most
  often in the first minutes after the phone had started: Android then
  applies its theme colours and rebuilds every app's screen, and the rebuilt
  screen forgot the link. The question now stays until you answer it, also
  when Android rebuilds the screen for another reason, and a link you already
  answered is not asked again. Needs the new app.
- **Many changes at the same moment no longer stop the server.** Saving a
  calendar item or task, marking, starring or moving mail, disconnecting or
  deleting a mail account, and committing a contacts import each waited for a
  second database connection while holding its first one. With enough of them
  at once, they waited for each other forever and UniHub stopped answering
  until it was restarted. Each now does its checks on the connection it
  already holds.
- **A restore no longer stops the server while many changes wait for it.**
  Changes accepted just before a restore began could wait for the items it
  was writing with every database connection, while the restore needed one
  more to record its progress; nothing answered until those changes gave up
  after 50 seconds (the database's lock wait timeout). A restore now records its progress and checks for
  cancellation on connections of their own.

### Security

- **Zod updated to 4.6.7** (advisory GHSA-mrhx-c7xc-m3w5: memory exhaustion
  while validating oversized collections). UniHub uses it only to check the
  sign-in form's address and password in the browser, which has no such
  collections, so it was not exploitable here.

## 0.27.0

ToDo and calendar: your own order, and the list you choose. One automatic
database upgrade; back up first (see
[Upgrading](docs/UPGRADING.md#0270-todo-and-calendar-order-and-defaults)).

### Added

- **Put your tasks in your own order.** Drag a task by its ≡ handle within
  its section (Overdue, Today, Later, No date): with a mouse once it moves a
  few pixels, on a phone after holding the handle for a moment, so a swipe
  still scrolls. With the keyboard, Tab to the handle, press Space, move with
  the arrow keys and press Space again; each step is announced. Move up and
  Move down are in every task's menu too. The order is kept on every device
  and after a reload, in All lists and in each list.
- **Dates still come first.** A task you never moved stays at its date's
  place, and a new task lands at its date (or at the end of No date).
  Changing a task's date or time in UniHub returns it to its date's place in
  its new section; a change from the calendar server keeps your place. Done
  stays in the order things were finished. A task dropped outside its
  section goes back where it was.
- **Subtasks and pages too.** Subtasks drag by their handle, with Move up and
  Move down in their menu. Settings → Pages and modules has a handle and a
  menu per page; the navigation rail and the bottom bar follow at once.
- **Choose the list when creating a task.** New task has a List chooser,
  grouped into "On this UniHub" and each calendar account. A list that cannot
  take the task is greyed out with the reason ("Tasks without a date stay in
  UniHub", "Read-only", "Sync is paused"). New event groups its calendars the
  same way and preselects your default.
- **Move a task to another list.** "Move to another list" in a task's menu
  moves it between your UniHub lists, calendar accounts and their calendars;
  the event dialog moves a single event the same way. The task keeps its done
  state, subtasks, linked email and place in your order. When the calendar
  server has not confirmed yet, it says "Moving…" and UniHub finishes in the
  background; until then the task stays where it was, and the move can be
  cancelled. If the item changed on the server meanwhile, the move is
  refused, the item is refreshed, and moving it again works. Restoring a
  backup ends a move as a cancel would (nothing is deleted at any server)
  when Replace brings the task back before its new copy was stored, or when
  the restore changes the server or login of a calendar the move uses; a
  move that is only removing the old copy otherwise finishes. While a
  calendar restore runs, changes to calendar items are refused with a
  message and can be made again afterwards. Recurring events still
  cannot be moved.
- **Default task list and calendar.** Settings → General → "New tasks go to"
  and "New events go to", beside "Reminder for new events" (with the Calendar
  module on). Leave them on "Let UniHub choose" for the previous behaviour. A
  list that is gone, read-only or paused is named, and new items go to
  UniHub's choice instead. Creating a task from an email starts with the list
  this device used last, else your default.

### Changed

- **The order lives in UniHub.** It is not written to CalDAV servers, so
  another calendar app shows your tasks in its own order (UniHub does not
  sync CalDAV task lists yet).
- **Offline reading shows your order** without handles (it stays read-only).

### Fixed

- **A moved event or task shows once.** Before, when the old copy could not
  be removed from the calendar server, the item came back beside its new
  copy at the next sync, and a move retried after a lost connection could
  create a second copy. A move is now recorded first and finished or adopted
  after a failure; a calendar server that changed the old copy meanwhile
  keeps it as its own item instead of losing those changes.
- **Changes to one item no longer overlap.** An edit, a move, a deletion and
  the sync that touches the same item now run one after another, so a late
  answer cannot undo a newer change; a change that waited too long says so
  and can be tried again.

### Database upgrade

- Upgrade step 24 adds the task order (`task_order`, keyed by the item's
  identity, so a synced task keeps its place after a full re-sync) and the
  move journal (`calendar_event_moves`), and gives events an order key.
- Backups use data schema 6, with the task order and the default list and
  calendar. An older UniHub cannot read them; 0.27.0 reads every older backup
  (without an order: every task keeps its date's place). The move journal is
  never part of a backup.

### API

- `PUT /api/calendar/events/:id/position` places a task between two
  neighbours; `POST /api/calendar/events/:id/move` moves an item to another
  calendar (202 with `move_pending` while the server has not confirmed), and
  `DELETE /api/calendar/events/:id/move` cancels a pending move. Events carry
  `sort_rank`, `hand_ordered` and `move_pending`; `GET
  /api/calendar/calendars` marks `default_for_tasks`, `default_for_events`,
  `write_block` and `takes_undated_tasks` (`api/src/contracts/tasks.ts`).
- New errors: `409 CALENDAR_MOVE_PENDING`, `409 CALENDAR_EVENT_CHANGED`,
  `409 CALDAV_CONFLICT` on a move, `400 CALENDAR_MOVE_UNSUPPORTED` and
  `400 CALENDAR_RECURRING_MOVE`.
- Settings: `default_task_list_id` and `default_calendar_id`.

### Pinned interface pictures

- `todo-drag`, `new-task` (wide and phone) and `settings-pages` (wide), dark
  and light: the drag handle, the list chooser and the pages order, designed
  under P-29 and D31 for 0.27.0.

## 0.26.0

Contacts: complete fields and duplicate handling. Two automatic database
upgrades; back up first, and install the new Android app (see
[Upgrading](docs/UPGRADING.md#0260-contacts-complete-fields-and-duplicate-handling)).

### Added

- **Every field a contact card has.** A contact holds any number of email
  addresses and phone numbers, each with a label (Mobile, Work, Home, Fax,
  Pager, … or your own) and one marked as preferred; postal addresses;
  websites, messaging addresses, related people and nicknames; categories;
  a birthday and an anniversary, with or without the year; title, middle
  name, suffix and the name it is shown as; and the department. Before,
  UniHub kept three emails and three numbers without labels.
- **Contact photos.** Choose any picture in the editor (JPEG, PNG, WebP,
  HEIC from an iPhone, AVIF, GIF); UniHub turns it upright, makes it square
  and small, and removes its location and other metadata. Nothing to crop.
  Photos show in the list and the detail, and come and go with vCard files.
  A picture that cannot be used says so in the editor; the rest of the
  contact is still saved.
- **A new contact detail and editor.** The detail groups numbers, emails,
  addresses, dates, websites, messaging and related people, each with a copy
  button; categories and notes; and, folded away, the other details an
  import brought along. The editor has a row per value with its label, the
  preferred star and remove, and "Add field" for the rarer fields; on a
  phone it fills the screen.
- **Import shows what it will do before writing anything.** Import contacts
  reads vCard 4.0, 3.0 and 2.1 files (from iPhones, Android phones, Outlook
  and other apps) and Google and Outlook CSV exports, in any of the usual
  character sets. You see the format, how many contacts are new, already
  there or likely duplicates, any warnings, and the first names of the file,
  so garbled umlauts show before they are saved. Choose per match whether
  to merge, add or skip (or for all at once), look at the differences under
  "Review conflicts", then import with a progress bar. An interrupted import
  continues where it stopped. Importing a file again does not add its
  contacts twice; details UniHub has no field for are kept and exported
  again.
- **Export in the format the other app reads.** vCard 4.0 (recommended,
  with photos and every detail), vCard 3.0 for older apps, Google CSV or
  Outlook CSV, for all contacts or the selected ones ("Export selected").
- **Possible duplicates, reviewed before merging.** Contacts → Possible
  duplicates lists contacts that look like the same person, with how sure
  UniHub is and why ("Same email anna@example.com", "Same name, order
  swapped"). "Review and merge" shows the contacts side by side (stacked on
  a phone): every number, email and other value is kept, and where only one
  value can stay (the name, the company, the birthday, the photo …) you
  choose it. "Not the same person" is remembered on every device. "Merge
  all high-confidence" merges, after a confirmation, only the groups where
  nothing has to be chosen.
- **Undo a merge for 30 days.** After merging, Undo is offered right away,
  and Contacts → Recently merged lists every merge of the last 30 days with
  its Undo, imports that merged into a contact included. Undo brings the
  merged contacts back as they were.
- **Edits are not lost to a change made elsewhere.** If a contact was changed
  on another device while you edited it, Save says so and keeps your edits:
  load the other version, or save yours anyway.
- **The Android app syncs every contact field.** With a 0.26.0 server the
  phone and UniHub share the whole name, every number, email, postal address,
  web and messaging address, relation and nickname with their labels, the
  organisation, department and job title, birthday, anniversary, favourite
  and photo. Contacts merged in UniHub (also "Merge all") leave the phone
  without asking about "too many deletions", and an edit made in UniHub while
  the phone syncs is no longer overwritten. Updating the app keeps the synced
  contacts: what only the phone had (a fourth number, addresses, birthdays,
  labels, the photo) goes to UniHub, and nothing is added twice. Notes stay
  in UniHub. Photos move at most 200 per sync and not on a metered network.
  With an older server the app keeps syncing names, three numbers and three
  emails as before ([Android](docs/ANDROID.md#contacts-on-the-phone)).

### Changed

- **Merging is never automatic or permanent any more.** The old "Merge
  duplicates" merged every match at once, kept only three emails and three
  numbers and one company, and deleted the rest for good. It is gone; merges
  go through the review (or "Merge all high-confidence") and can be undone.
- **vCard export is 4.0 by default and keeps the labels.** Before, it wrote
  vCard 3.0 and called every number a mobile number.
- **Search and suggestions use every value.** The contacts search finds a
  contact by any email or number (numbers also by their digits, so "0171 12"
  finds "+49 171 12…"), nickname, category or department; the composer
  suggests every email of a contact, the preferred one first. Offline
  search does the same; offline, contacts show their initials instead of
  photos.
- **The Android apps of 0.25.1, 0.25.0 and 0.24.3 keep working.** They show
  and edit the first three emails and numbers as before; the values they
  cannot show (a fourth number, labels, addresses) stay in UniHub when they
  save. The 0.26.0 app syncs every field.

### Fixed

- **Umlauts and other accented letters in older vCard files.** Names in
  vCard 2.1 files from older phones (quoted-printable, or ISO-8859-1 and
  windows-1252) were imported garbled; they now read as written.
- **Notices stay with their account.** A notice shown just before switching
  accounts or signing out (for example "Merged into …") no longer appears
  for the next account, and an answer that arrives after the switch shows
  and saves nothing.

### Database upgrade

- Upgrade step 22 copies every contact's emails and numbers unchanged into
  the new table of labelled values, gives every contact a vCard UID and a
  version, and checks the copy contact by contact; step 23 then removes the
  old columns (`email`…`email3`, `phone`…`phone3`, `avatar_url`).
- Backups use data schema 5, with contact values, kept details, photos and
  "Not the same person" choices. An older UniHub cannot read them; 0.26.0
  reads every older backup. Merges and their undo are not part of backups.

### API

- Contacts follow the vCard model in `api/src/contracts/contacts.ts`: a
  full body with labelled lists, a `version` (or `If-Match`) on every full
  update and 409 `VERSION_CONFLICT` when it is stale; the input rules are in
  [Contacts](docs/CONTACTS.md#writing-a-contact-input-contract-d17). New
  routes for photos, import, export, duplicates, merges and undo. The flat
  3+3 fields stay for the older Android apps and are deprecated.
- Removed: `POST /api/contacts/merge-duplicates`, its `/preview` and the
  JSON `POST /api/contacts/import`.

### Pinned interface pictures

- `contact-detail`, `contact-editor` and `merge-review`, each wide and on a
  phone, dark and light: the new contact screens, designed under D29 for
  0.26.0.

## 0.25.1

Follow-up fixes for 0.25: interrupted sends, the start screen, the phone
composer, notification settings and app updates in the Android app. No
database upgrade; install the new Android app once from Files (see
[Upgrading](docs/UPGRADING.md#0251-follow-up-fixes)).

### Fixed

- **A send interrupted by a server restart no longer blocks its draft for ten
  minutes.** After about two minutes the draft can be edited, deleted or sent
  again: pressing Send then says the message may have been sent, and Send
  again sends it once. Nothing is sent twice.
- **Screen readers reach notices while a dialog is open.** The "Send again"
  action after a send with an unknown outcome, and every other notice shown
  over the composer or another dialog, stays in the accessibility tree.
- **The Android app installs its update without the Files app.** When the
  update has downloaded, the app opens Android's installer itself (or, if it
  was in the background, its "UniHub update downloaded" notification does).
  The first time, Android asks to allow UniHub to install apps. Before, the
  download manager's notification led to "isn't allowed to install unknown
  apps from this source". The app installs only itself, signed with the same
  key: any other file at the update's address is deleted and the app says
  that nothing was installed. Needs the new app; this update itself still has
  to be opened from Files once.
- **Opening UniHub shows one start screen.** A cold start went through
  "Loading UniHub…", "Loading…", "Opening UniHub…" over a half-built bottom
  bar, a blank page and a false "No mail account yet" before the mail
  appeared. Now one "Opening UniHub…" screen stays until the start page shows,
  and Mail says "Loading mail…" until its accounts are known. In the Android
  app (Android 13 and later, with the new app) the splash screen also follows
  UniHub's light or dark theme instead of the phone's, from the second start.
- **The phone composer no longer jumps to the top of a long message while you
  type.** When the keyboard changed its height (its suggestion strip after
  Enter) or the new line went below the screen, the composer scrolled back to
  the start of the message. It now moves only as far as the line you are
  writing needs.
- **Each mail account's notification settings are one visible group.** In
  Settings → Notifications the account's address looked like just another
  row, so it was hard to see where one account's settings ended and the next
  began, worst in the OLED look. The address now stands at the left with
  more space above it, and the account's rows are indented beneath it, so the
  only lines across the whole list are the account boundaries, in every look.

### Development

- `scripts/local-db.sh` keeps its socket under `TMPDIR` when
  `XDG_RUNTIME_DIR` is unset, and the database tests write their temporary
  files to the caller's `TMPDIR` instead of replacing it.

## 0.25.0

Mail on the phone: the composer and attachments. One automatic database
upgrade; install the new Android app (see
[Upgrading](docs/UPGRADING.md#0250-mail-on-the-phone-composer-and-attachments)).

### Added

- **Phone composer modelled on Apple Mail.** On a phone, To holds the
  recipients as chips: a typed address becomes a chip on a comma, on Enter or
  when you leave the field; tap a chip for its full address and to remove it,
  or press Backspace in the empty field to edit the last one. Cc, Bcc and From
  are folded into one line, "Cc/Bcc, From: <account>", that opens into three
  rows on tap (open from the start when a draft or reply already has a Cc or
  Bcc). Subject is one row; the message fills the rest, the header rows scroll
  away when you tap into the message, and the formatting toolbar is one row
  that scrolls sideways, pinned above the buttons so it sits above the
  keyboard while you write. Wide windows keep the previous composer.
- **The page follows the keyboard in the browser and the PWA.** The browser
  is asked to shrink the page above the on-screen keyboard
  (`interactive-widget=resizes-content`); where it shrinks only the visible
  area, the composer follows that height instead of staying under the
  keyboard.
- **Remove a mail account together with its mail.** "Disconnect mail
  account?" now offers two choices: disconnect and keep the mail, or remove
  the account with UniHub's copy of its mail, attachments and linked calendar.
  The second continues in the existing preview with its counts and the typed
  address confirmation. Only UniHub's copy is deleted; the provider keeps its
  mail.
- **Snoozed messages can stay in their folder.** Settings > Mail > Snooze has
  a new choice, **Snoozed messages**: *Hide until due* (as before, the
  default) or *Keep in the folder*. Kept, a snoozed message stays in its
  folder and conversation with a "Snoozed until …" mark and still counts as
  unread, and it still comes back with a notification at its time. The
  Snoozed view lists it either way. Changing the choice applies at once to
  messages already snoozed.
- **Open with, Save to Downloads and Share in the Android app.** The
  attachment viewer in the app offers Android's own "Open with" and "Share"
  sheets and saves to Downloads. The app fetches the file with a download
  link that works once, for one minute, for that file only; the app's sign-in
  never leaves it. Copies made for other apps are deleted after six hours and
  when you sign out. Browsers keep Download as before.

### Changed

- **Removing a mail account is recorded.** Disconnecting a mail account and
  deleting it with UniHub's copy of its mail each add an entry to the
  activity log (Settings > Server settings > Activity), with the account's
  id and how many messages and events were removed, never its address. The
  provider's mail is not touched.

### Fixed

- **Files picked in the Android app arrived empty on Android 16.** A file
  chosen in Android's picker reached the page as 0 bytes on Android 16, so a
  recording upload was refused and an attachment was empty. The app now
  passes the picked files so that the WebView can read them. Apps up to
  0.24.3 have this problem; install the new app from the server. The app
  copies up to 3.9 GB per pick while the phone keeps 256 MB free, and names
  any file it left out and why.
- **The keyboard in the Android app.** The app now makes room for the
  keyboard itself on every Android version (before only from Android 15),
  so the page ends at the keyboard on Android 10 to 16.

### Database upgrade

- Upgrade step 21 adds the table of download links (`file_tickets`). It is
  not part of backups.

### Release checks

- **The Android app is tested against a real server.** Every pull request
  now runs the Android app on the Android 16 emulator against the image it
  built, and against the earlier server releases it supports, instead of a
  stub page; the apps of those earlier releases run against the new image.
  Each run connects, signs in with and without a two-factor code, stays
  signed in after the app is ended, uploads a file picked in Android's
  document picker, records with the microphone after Android asks for
  permission, downloads the recording unchanged, and signs out; with an app
  and a server from 0.25.0 it also opens a mailed PDF with "Open with…",
  shares a photo and saves it to Downloads unchanged. The results
  appear as a table in the run (see the
  [release contract](docs/RELEASE_CONTRACT.md)).

### Pinned interface pictures

- `composer-phone-dark` and `composer-phone-light` show the new phone composer
  (the folded "Cc/Bcc, From" line and the toolbar above the buttons), the
  design chosen under decision D29 for 0.25.0.

## 0.24.3

Follow-up fixes for 0.24: PDFs, attachments, links from tasks, signatures,
sending, reply subjects and chords. No database upgrade and no configuration
change (see [Upgrading](docs/UPGRADING.md#0243-follow-up-fixes)).

### Fixed

- **PDFs did not open.** The container served the PDF viewer's worker
  (`.mjs`) with a type browsers refuse to run as a script, so every PDF
  failed with "Setting up fake worker failed". It is now served as
  JavaScript.
- **While UniHub restarted, the app reported a missing endpoint.** Requests
  that reached the container while the API was starting got a 404 page. They
  now get a 502 with the message that UniHub is starting or restarting, which
  the app treats as a temporary outage.
- **Files picked in the Android app were not attached.** When the picker
  allowed several files, the app ignored them. Every picked file is attached
  now.
- **On a wide window the attachments were out of view.** In the compose
  dialog the Attachments section sat below the visible part. The message box
  now gets shorter when the window is not tall enough, so the section shows,
  and files just added scroll into view.
- **Open in Mail from a task kept loading.** The message opened from a task
  (or from a notification or search link) was loaded again and again, and
  its read mark repeated. It now opens once.
- **A signature lost its line breaks in plain text.** A signature written as
  two lines ("Sam Sender", then the company on the next line) became one line
  in plain-text mail. Save the signature again in Settings → Mail to store
  the corrected plain version; the same fix applies to templates and the
  plain-text part of formatted mail.
- **Sending a saved draft showed no progress.** Send went back to normal
  while the draft was still being sent, and a second press showed "Attachment
  error". Send now shows "Sending…" until the draft has gone, and a second
  press waits for the first.
- **Long chords were cut without a word.** Chords over 10,000 characters were
  saved shortened while Music said "Chords saved". They are now refused with
  the limit and their length, and the editor stays open to shorten them. A
  new recording with chords that long is refused before it is queued.
- **A failed Save draft left an error behind in the browser console** after
  its message. It no longer does.
- **Replies to replies said "Re: Re:".** A reply or forward now adds its
  prefix only when the subject does not already carry it (also "AW:", "SV:"
  or "WG:" from other mail apps).

## 0.24.2

Attachments stay in reach on a phone. No database upgrade and no configuration
change (see [Upgrading](docs/UPGRADING.md#0242-phone-attachments)).

### Fixed

- **On a phone the attachments were below the screen.** The phone composer
  kept its Attachments section under the message, which fills the screen, so
  adding or seeing a file meant scrolling past the whole message. The attach
  button (a paperclip) now follows Image URL in the message's toolbar, and each
  attached file shows there as a small square with its type (`.pdf`, `.jpg`).
  A mark on the square says whether the draft holds it: a spinner while it is
  saved, a green check once it is, red when saving failed. Tap the square for
  the name and size, to remove it, or to try a failed save again. Many files
  scroll sideways in the row. The composer on wide screens is unchanged.

### Pinned interface pictures

- The phone composer's reference pictures (Dark and Light) show the paperclip
  after Image URL, as the maintainer asked on 2026-10-24
  (PROJECT-PREFERENCES P-26).

## 0.24.1

The phone composer gets the screen. No database upgrade and no configuration
change (see [Upgrading](docs/UPGRADING.md#0241-phone-composer)).

### Fixed

- **Writing on a phone left one line above the keyboard.** The composer sat
  between the page header and the bottom bar, with each label on a row of its
  own, so with the keyboard open only one line of the message showed. On
  phones the composer now fills the screen from the top, its header is
  compact, and From, To, Cc, Bcc and Subject each take one row with the label
  beside the field. Once you write in the message, the fields scroll away and
  the message keeps the space above the keyboard. The title reads "New
  message". The composer on wide screens is unchanged.

### Pinned interface pictures

- The phone composer's reference pictures (Dark and Light) show the
  full-screen, compact composer the maintainer asked for on 2026-10-24
  (PROJECT-PREFERENCES P-26).

## 0.24.0

Notifications, settings and mail essentials: settings per account, mail
account and calendar, notifications you can filter, signatures, reply all,
templates, sending later, snooze and conversations. One automatic database
upgrade; no configuration change is needed (see
[Upgrading](docs/UPGRADING.md#0240-notifications-settings-and-mail-essentials)).

### Added

- **Settings → General: Calendar.** The week start (Monday, Sunday or
  Saturday) and the reminder a new event starts with follow the account.
- **Settings → Mail.** A page of its own (the sender rules moved to *Mail
  rules* next to it): the account new messages are sent from, the compose
  format (formatted or plain text), the optional compose features
  *Templates*, *Send later* and *Format switch*, each off until switched on
  and only then shown in the composer, the message appearance while reading
  (match the app's theme, simplified, original or decided per message),
  conversations, the number of preview lines in the list, the snooze times
  offered, the mail templates (add, edit, delete) and a signature per mail
  account, written as formatted text with its plain version derived for
  plain-text mail.
- **Settings → Notifications: what is announced.** Per mail account:
  notifications on or off, which folders announce new mail (all folders
  except the ticked ones, or only the ticked ones; new accounts leave out
  Junk, Sent, Drafts, Trash and Archive) and how much a notification shows
  (sender and subject, sender only, or nothing but "New email"). For
  reminders: how much they show (title and time, or only "Event reminder"),
  and notifications on or off per calendar. The server applies every choice
  before a notification leaves it.
- **Settings an administrator fixed** are shown greyed out with "Set by your
  administrator" instead of disappearing; where a policy only sets a minimum
  privacy level, the less private choices are greyed out the same way.
- **Mail: reply all and signatures.** The reader and the row menu offer
  Reply all, which writes to the sender and everyone on To and Cc, without
  your own address or anyone twice, from the account that received the
  message. A new message, reply or forward starts with the signature of the
  account it is sent from (above the quoted message), in formatted or plain
  text; while nothing is written yet, it follows a change of the From account.
- **Mail: optional compose features, off until you switch them on.** Settings,
  Mail lists three new switches: Templates, Send later and the text-format
  switch. With none on, the composer looks as before. Templates and the format
  switch end the formatting toolbar row (plain text keeps a one-row strip for
  them); the Templates menu inserts a template where you are writing (the
  subject only while it is empty) and offers "Save as template". Switching a
  formatted message to plain text asks first. Send later turns Send into a
  split button: in 1 hour, tomorrow morning, Monday morning before a weekend,
  or a date and time of your own; the draft is saved first and the message
  waits in Drafts, with Undo on the confirmation. On phones the composer's
  footer is one row: Add task is an icon and Cancel is folded into the close
  control.
- **Mail: scheduled sends in Drafts.** A scheduled draft shows its time with
  "Cancel schedule" and "Edit time"; one that could not be sent says "Not sent"
  with "Send now" and "Reschedule"; one whose outcome is unknown says so and is
  never retried by itself. A draft can still be opened and edited until it is
  being sent.
- **Mail: snooze.** Snooze a message from the reader or the row menu for the
  times chosen in Settings (or a date and time of your own); it leaves its
  list at once, with Undo, and comes back at that time with a notification. The
  new Snoozed view lists what is waiting, each with its return time and
  "Unsnooze"; a message that just came back carries a "Back from snooze" mark.
  Offline, these actions are disabled.
- **Mail: conversations.** With "Threaded view" on in Settings, Mail, each
  list shows conversations: who took part, how many messages (and unread), the
  latest subject and preview. Opening one shows its messages in the reader,
  the newest in full and the earlier ones folded to one line each. Off, the
  list is as before.

### Fixed

- **Switches had no tap area on touch screens.** Every switch in Settings now
  has the 44 px tap area the other small controls have.
- **In-page reminders respected neither the reminder detail level nor a
  calendar's notification switch.** The reminder an open, offline page shows
  itself now follows both, as the server's reminders do: at the "nothing"
  level it says only "Event reminder" or "ToDo reminder", and a calendar
  switched off stays quiet.
- **The mail reader's Mark read/unread and star stay on the top row.** They
  sat centred beside the reply buttons and drifted between rows as the
  buttons wrapped; where the reader has room they now sit beside the back
  arrow. On a phone they still follow the buttons, as before.

### Pinned interface pictures

- The reference pictures of the mail reader (wide), the phone composer and
  Settings → Appearance (wide), in Dark and Light, are replaced: Reply all,
  Snooze and the Snoozed folder; the one-row phone composer footer of compose
  layout A; the new Mail section in Settings (approved by the maintainer on
  2026-10-24, PROJECT-PREFERENCES P-27); and the reader's flag buttons on the
  top row, the fix for the misalignment the maintainer reported that day.

## 0.23.3

> **Security update: install it promptly.** This release replaces the Node.js
> runtime in the image to stop trusting certificates that anyone can forge.
> No database upgrade and no configuration change (see
> [Upgrading](docs/UPGRADING.md#0233-security-update)).

### Security

- **The server no longer trusts the compromised eMudhra certificates.** In
  October 2026 the Indian certificate authority eMudhra was found to have eight
  intermediate certificates whose private keys could be worked out from the
  certificates themselves, so anyone could make a certificate for any website
  that chains to its *emSign ECC Root CA - G3*. Browsers and phone systems
  blocked them, but UniHub's server checks the certificates of mail servers
  (IMAP and SMTP), calendar servers and subscriptions (CalDAV and ICS) and push
  services against the root list built into Node.js, which still trusted that
  root up to 0.23.2. Someone able to intercept the server's connections could
  therefore pose as your mail or calendar provider and receive the stored
  password and the data. This includes mail accounts with a confirmed
  certificate fingerprint, because UniHub also accepts any certificate that
  this root list vouches for. The image now runs on Node.js 26.12.1, which
  drops that root and refuses certificate chains containing the compromised
  keys, also through their cross-signature by Sectigo. Nothing in UniHub can
  show whether this was used against an installation; if the server's
  connections could have been intercepted (a network or VPN you do not
  control), change the mail and calendar passwords stored in UniHub.
- **Node.js 26.12.1 also fixes certificate host name checks** that accepted a
  certificate for the wrong host when the address was written in unusual forms
  (full-width digits, non-canonical IPv4 notation, names that loosely resolve to
  an IP address), along with its other October 2026 security fixes.
- **The image pins its Node.js release by version and digest,** so rebuilding
  an older UniHub release no longer picks up whichever Node.js 26 is current,
  and the release checks fail if the image runs a different Node.js or still
  trusts the eMudhra root.

## 0.23.2

Two mail fixes found in the first use of 0.23.1: marking a message read no
longer gets stuck when another mail app has moved it, and attachments of a
draft stay as you left them while it saves. No database upgrade and no
configuration change (see [Upgrading](docs/UPGRADING.md#0232-mail-fixes)).

### Fixed

- **Marking a message read or starred no longer gets stuck when another mail
  app moved it.** When another app or a mail rule archived a message (on Gmail,
  for example) before UniHub noticed, the change waited for you with "provider
  change needs review", and Retry failed the same way. UniHub now finds the
  message where it is now and sets it there. If it has not seen the new place
  yet, the change waits for the next sync instead of asking you.
- **Mail sync says why a change waits.** A change that waits or needs your
  attention now says so in plain words when UniHub knows the reason, for
  example that the message was moved on the server.
- **Draft attachments stay as you left them.** An attachment removed while the
  draft was being saved came back, and the next save kept it. Draft saves now
  run one after the other, each file is uploaded once, and what you remove stays
  removed.
- **Sending or discarding a new message right after you started it** no longer
  leaves a copy in Drafts: when its first save is still running, Send sends that
  draft and Discard deletes it.

## 0.23.1

Fixes found in the reviews and first use of 0.23.0: a message is never sent
twice by itself, PDFs open on older phones, replies stay in their
conversation, the phone composer keeps room for the message, and admin
actions are confirmed and limited separately from sign-in. No database upgrade
and no configuration change (see [Upgrading](docs/UPGRADING.md#0231-fixes)).

### Fixed

- **A message whose sending was cut off is never sent twice by itself.** When
  the connection to the mail server ended after the message had been handed
  over, UniHub treated the send as failed, and pressing Send again could
  deliver it a second time. UniHub now says that the email may have been sent
  and asks you to check Sent; "Send again" sends it anyway if you choose to,
  while that message is still open. A message closed while its attachments
  are still being prepared is not sent.
  A send interrupted by a server restart no longer stays "already being sent"
  until the message is closed: after two minutes it is reported the same way.
- **PDF attachments open on older phones and browsers.** The viewer showed
  "Could not show this PDF" for ordinary PDFs where the browser engine (for
  example an Android WebView that is not fully up to date) lacks some very new
  JavaScript features. It now uses a build of the PDF library that works
  there, shows images in scanned PDFs (JPEG 2000, JBIG2), and names the
  reason under the message when a PDF still cannot be shown.
- **Replies stay in the conversation at the recipient.** A reply sent from
  UniHub carried no reference to the message it answered, so the recipient's
  mail program showed it as a new conversation. Replies now carry the
  standard In-Reply-To and References headers. A reply saved as a draft and
  finished later from Drafts does not have them yet.
- **Edits made while a draft is being saved are kept.** Text typed while the
  automatic draft save was running counted as saved when that save ended, so
  closing the message did not ask and the newest text could be lost. It is
  now saved by the next draft save, and "Save draft" when closing keeps the
  message open if you went on writing. A save, send or Discard that ends after
  its message was closed no longer changes or closes the message opened
  since.
- **The keyboard no longer squeezes the message out of the phone composer.**
  With the keyboard open, From, To, Subject and the buttons kept their space
  and the message had almost none. On a short screen the fields now scroll
  away while you write. The compact phone composer follows in 0.25.0.
- **No duplicate background work when the database connection drops.** If
  the API process lost its database session briefly, a second API process
  (for example the next one during an update) could start mail sync and
  notifications while the first still ran them for up to 30 seconds, and a
  calendar sync already running could still write. A process now waits 15
  seconds after taking over; the first one notices within 10, does no more
  background work and stops its running calendar syncs. Background work
  starts 15 seconds after the server starts; if starting it fails, the
  process tries again instead of running only part of it.
- **Calendar sync no longer redoes work on every run.** An event that the
  server's listing kept leaving out, although the server still had it, was
  downloaded and written again on every sync; now only when it changed.
  Calendars whose name and permissions did not change are no longer
  rewritten either.
- **Deleting or deactivating a user asks for your password,** like changing
  their role, password or two-factor authentication already did.
- **Failed sign-ins no longer lock an admin out of admin actions.** Confirming
  an admin action with your password has its own limit, separate from signing
  in, and only wrong passwords count towards it.

## 0.23.0

Hardening across the server, mail, calendar and the apps: hashed sessions,
an activity log, signed-in devices, pinned mail certificates, verified calendar
deletions, sending a message once, bundled fonts and pinch zoom. Two automatic
database upgrades; no configuration change is needed (see
[Upgrading](docs/UPGRADING.md#0230-hardening)).

### Added

- **Signed-in devices.** Settings > Security lists the browsers and apps
  signed in to your account, with the address and day of last use, and signs
  out any one of them except the one you are using.
- **The encryption key can be changed without losing saved sign-ins.** With
  `ENCRYPTION_KEY_PREVIOUS` set to the old key, mail and calendar passwords,
  authenticator keys and the push key stored before the change stay readable,
  and new values use the new key (docs/INSTALLATION.md, Changing the
  encryption key). Stored secrets now carry a format version (`v1:`); older
  values are read as before.
- **Activity log for administrators.** Settings > Server settings > Activity
  shows sign-ins, failed sign-ins, password and two-factor changes and every
  admin action on accounts and sign-up, kept for a year.

### Fixed

- **The Android app tells you when it does not fit the server.** Connecting
  the app to a server that needs a newer app (or another app version) now says
  so and points to the server's app download, instead of opening pages that
  may not work. The app also pauses its page's media and animations while it
  is in the background.
- **A message is sent once, even when Send is pressed again.** When the answer
  to Send got lost (a weak mobile connection, a server restart) and you pressed
  Send again, the message went out twice. Each composed message now carries a
  key: a repeat gets the first answer, and a repeat while the first send is
  still running is refused with a hint to check Sent.
- **Calendar sync removes only what the server confirms is gone.** An event,
  or a whole calendar with its events and ToDo state, was deleted as soon as
  one listing from the server left it out, so a server hiccup or an
  incomplete answer could wipe them. UniHub now asks the server about each
  missing entry and removes it only when the server says it no longer exists.
  A subscription that suddenly returns no events keeps the saved ones and
  shows an error instead.
- **A confirmed mail server is trusted only with the certificate you
  confirmed.** Confirming a mail server whose certificate could not be
  verified turned certificate checks off for that account's IMAP and SMTP
  connections for good, so anyone able to intercept the connection later could
  read the password and mail. The confirmation now shows the IMAP and the SMTP
  certificate with their fingerprints, and the account connects only while the
  server presents one of those (or a certificate that verifies). A different
  one stops the connection before the password is sent, and editing the
  account shows it for confirmation. Accounts confirmed earlier keep the
  certificate their next connection sees.
- **A draft's HTML is made inert before it reaches the editor.** Opening a
  draft put its stored HTML into the message editor as it was. A draft written
  in another client that quoted a hostile message (the provider's Drafts
  folder brings such drafts in) could therefore run scripts and event handlers
  in the app. The draft now passes through the same sanitizer as displayed
  mail before it enters the editor; everything the editor's own toolbar writes
  (bold, italic, underline, lists, colour, size, links, images, quotes) is
  kept. The editor also shows a draft's body when the compose dialog opens for
  the first time in a session, where it used to come up empty.
- **SVG attachments open with no access to the app.** The attachment viewer
  showed an SVG from a same-origin `blob:` address, so the browser's own "Open
  image in new tab" could run the file's scripts with this app's session. SVG
  is now drawn from a `data:` address, which is identical in the viewer and has
  no origin when opened on its own; "Open in new tab" stays unavailable for it.
- **Reading mail works after an email was shown over another page.** Once an
  email had been opened from a task or event, marking any message read on the
  Mail page failed inside the list cache and the reader showed "(No content)"
  without a request. The over-the-page email has its own cache entry, and the
  list update skips entries that are not lists.
- **Login cookies are secure however the container is started.** The `Secure`
  flag on the session and CSRF cookies depended on `NODE_ENV=production` being
  passed by the Compose file; an installer form that left it out (Portainer,
  TrueNAS) got a healthy container whose cookies could travel over plain HTTP.
  The image now sets production mode itself; a `NODE_ENV` entry stays harmless.
- **Deleting a user as an administrator removes their files.** The admin
  "Delete user" action removed the person's rows and recordings but left their
  mail attachments, raw mail copies and generated backup archives on the
  server, where the storage overview showed them as orphaned with no way to
  remove them. Both the admin action and "Delete my account" now use one
  deletion path that stops the person's mail work, deletes their rows and then
  removes every file under the configured roots. Deleting a user whose restore
  is still running is refused (409) instead of leaving the restore writing for
  a vanished account.
- **Mail sending library updated for security fixes.** Nodemailer 10.1.7 and
  mailparser 3.9.46 fix, among others, a shared DNS cache that could present
  one SMTP server's name to another account's connection, recipient-domain
  checks that a crafted address could bypass, and slow parsing of crafted
  address lists.
- **A huge mail or calendar feed no longer stalls the server.** Converting a
  very large HTML email to text, or reading a very large calendar
  subscription, ran on the process that serves every user. HTML over 2 Mi
  characters is now shown but not converted for search and previews, and a
  subscription may be at most 8 MiB and 10,000 entries; a larger one shows an
  error and keeps its last synced entries instead of being imported in part.
- **Server errors can be traced in the log.** A request that fails with a
  server error now returns a request id (`requestId`, and `X-Request-Id` on
  every response), and every log line written while handling it carries the
  same id. `UNIHUB_LOG_FORMAT=json` writes JSON log lines for a log collector.
- **A second UniHub container on the same database no longer duplicates mail
  work.** Only one API process at a time runs the mail sync, IDLE sessions and
  timers; another one logs a warning, serves requests and takes over when the
  first stops.
- **Admins confirm with their password before changing someone's password or
  role.** Resetting two-factor authentication already asked for it; setting a
  new password and making someone an admin (or removing that) now ask too, so
  an unattended admin session cannot be used to take over an account.
- **Session tokens are stored hashed.** The database kept a copy of every
  signed-in session's token, so anyone holding a database dump or a copy of
  the volume could sign in as any of those users for up to 21 days. It now
  keeps only a hash; existing sign-ins stay valid through the upgrade.
- **Restarts finish what they can.** Stopping or updating the container now
  lets requests in progress and running mail jobs finish (up to 8 seconds),
  and hands any job still running to the next start at once instead of after
  a 30-second wait. Compose gives the container 15 seconds to stop.
- **The interface fonts load in the installed app.** Inter and JetBrains Mono
  were requested from Google Fonts, which the app's own security policy
  refused, so an installed UniHub showed the system's fallback fonts. Both
  fonts now ship with the app: no request leaves your server for them, and they
  also work offline.
- **Pinch zoom works on phones.** The page forbade zooming, which locked out
  anyone who needs larger text, in Android browsers and in the Android app.
  Pinch zoom now works everywhere; iPhones keep their behaviour of not zooming
  into a text field when it is tapped.
- **ToDo rows fit the screen with a long email subject.** A task made from an
  email with a long subject was wider than the list: on phones its menu, the
  "Show email" button and the subtasks were cut off, and the page scrolled
  sideways. The subject is now shortened inside the row.
- **Browsers stay on HTTPS.** Behind an HTTPS reverse proxy, UniHub now sends
  `Strict-Transport-Security` (one year), so a browser that has reached it
  securely never falls back to plain HTTP, where a network attacker could read
  or change the page. Plain-HTTP requests are unaffected.
- **The Android app survives a crash of its page renderer.** When Android
  ended the WebView's renderer (a very large mail, or memory pressure while the
  app was in the background), the whole app closed and its notification
  service stopped with it until the next restart. The app now replaces the
  page and loads it again from the server.
- **Internal error text no longer shown to the browser.** When a calendar,
  recording or notification request failed inside the server (for example a
  database or file system error), the browser showed the raw internal message.
  Such failures now show the request's own message ("Failed to update event")
  and keep the details in the server log. A refusal the server meant for you
  (not found, conflict, invalid input) keeps its text and now also keeps its
  status instead of being reported as a server error.
- **One refused message no longer stalls its mailbox.** A message whose rows
  the database refused (for example a sender name, Message-ID or attachment
  name or type longer than its column) was downloaded and refused again by
  every body job and kept every older queued message in that mailbox from
  loading. Overlong header values are now cut to their column lengths (the
  stored raw message keeps the originals), and a message the database still
  refuses is set aside like an unparsable one so the rest of the mailbox loads.
- **Theme flash and remote images in the deployed image.** The container's
  Content Security Policy refused the page's inline theme script, so a Light or
  System-light user, and anyone with a chosen look, saw the dark default first
  on every load; the same policy refused remote images in HTML mail even after
  "Load remote images". The theme script is now the file `/theme-init.js`, and
  the page policy leaves remote images to the mail frame's own per-message
  consent, which still blocks them until asked.
- **Security headers on every file.** The service worker, `/assets/`, the
  manifest and icons were served without the security headers because their
  caching headers replaced them (nginx inheritance). Every response now carries
  them, and the deprecated `X-XSS-Protection` filter is turned off (`0`).
- **Long chord sheets, contact notes and passphrases save.** Ordinary writes
  were limited to 1000 bytes including the JSON itself, so a Music chord sheet
  beyond a few lines, a contact with longer notes or a sign-in with a long
  passphrase was refused with a message about attachments. The default is now
  16 KiB, with room for recordings (256 KiB), contacts (64 KiB) and password
  routes (4 KiB); a refused request shows the server's actual limit, and the
  attachment hint appears only when composing mail.
- **Sent attachments are saved with the Sent copy or not at all.** The copy
  of a sent message wrote its attachment files and rows one by one after the
  message row, outside its transaction and to a fixed folder that ignored the
  configured attachment root; an interruption could leave a Sent copy marked
  as having attachments that were missing, and a moved root made the files
  undownloadable and undeletable. The Sent copy now stages its files like
  drafts and imports and commits the message and attachment rows together; a
  failed copy removes the staged files and still reports the message as sent,
  so it is never sent twice.
- **Mail account settings are checked before they are saved.** A port that
  was not a number was tested against the old port and then stored as typed,
  a display name longer than its column or a missing provider reached the
  database and came back as the database driver's message, and the email
  address was never checked to be one. Adding and changing an account now
  checks and normalizes every field first and answers with a plain message;
  the connection test and the saved account use the same values. Every mail
  route answers an unexpected failure with a short message instead of the
  database's text.
- **Sent mail stays out of the server log.** A leftover debugging hook printed
  the recipients and subject of every sent message to the container log (and
  tried to write them to a file). It is removed; a failed send logs only the
  error kind.
- **A display name no longer changes the sender address.** The From header is
  built from the account's name and address separately, so a display name that
  contains `<` and `>` (for example a pasted address) is quoted instead of
  becoming the envelope sender.
- **Plain-text drafts with attachments are sent as text.** A text draft with an
  attachment was sent as HTML, collapsing line breaks and treating `<` as
  markup; only an empty body with attachments still uses the HTML placeholder.
- **Changing the time of a whole series with attendees no longer reports an
  error.** The server accepted the change and the occurrences were rebuilt, but
  the attendee rows were then written for the replaced occurrence id and the
  edit answered "Failed to update event". The local update is skipped once the
  occurrences are rebuilt, and the dialog's "Series updated" answer is returned.
- **A synced event can no longer lose its calendar.** An update with
  `calendar_id: null` on an event linked to a calendar server (reachable
  through the API, not the dialog) detached it locally, so later edits stayed
  local until the next sync overwrote them. It is now refused with a message;
  move or delete the event instead.
- **Contact fields are checked before they are saved.** A name, phone,
  email, company or title longer than its column reached the database and the
  dialog saw "Failed to create contact". Creating and editing a contact now
  trims every field except the notes, and refuses one that does not fit (with
  the limit in the message) or that is neither text nor a number. An email
  field still keeps whatever was typed, and a contact imported without a name
  can still be edited, so contacts from phones and vCards keep syncing. Editing
  a contact that is not yours, or no longer exists, answers "Contact not found"
  instead of succeeding with no contact.
- **vCard import keeps a card with an over-long field.** An `ORG`, `NOTE` or
  other value longer than its column was reported as a failed card with the
  database's message; the card is now imported with that field cut to the
  column size.
- **Merging duplicates is all-or-nothing per group.** The kept contact's
  update and the removal of its duplicates were separate statements, so an
  interruption between them could leave a merged primary with its duplicates
  still present and wrong counts; each group now commits in one transaction,
  and a group whose kept contact vanished since the listing is skipped.
- **A `%` or `_` in a search matches that character.** Contacts search and
  the mail list's search treated `%` and `_` as wildcards (so `100%` matched
  everything containing `100`); they now match literally, as in global search
  and recordings, which share the one escaper.

### Internal

- `COOKIE_SECURE` in `api/src/config.ts` is the one `NODE_ENV` read; `database.ts` exports
  `MIGRATIONS` and `LATEST_MIGRATION_ID`, checked without a database by
  `api/tests/database-migration-list.test.cts` (consecutive ids, unique kebab-case names,
  inventory `introducedIn` bounds, the `-- Through migration N.` header that
  `docker/mariadb/schema.sql` now carries); `initDatabase` throws its startup refusals
  (server.ts logs and exits) instead of calling `process.exit`; `docker/start.sh` skips the
  uploads ownership scan once the marker `/app/uploads/.owned-by-<uid>` exists.
- `api/src/services/user-lifecycle.ts::deleteUser(userId, { actor })` owns account
  deletion for both routes (restore refusal, mail stop, cascade delete in `withTransaction`,
  file removal under the roots, stream close); `BACKUP_ARCHIVES_ROOT` overrides the backup
  archive root for tests, like the mail and recording roots.
- One error contract at the request boundary (`api/src/http/errors.ts`): `ApiError` with
  `badRequest`/`unauthorized`/`forbidden`/`notFound`/`conflict`, and `clientError(error, fallback)`
  used by the request handler, the mail `routeError` helper and the calendar, recording and
  notification routes; the notification services throw typed 400/401 errors instead of plain
  errors matched by a regular expression. Responses are `{ error, code?, status }`
  (docs/ARCHITECTURE.md, Request Handling).
- The mail attachment and raw-message roots, and the checks that a stored
  path lies inside them, are defined once in `api/src/services/mail-storage.ts`
  and used by mail, the admin storage overview, account deletion and backup.
- Mail routes share one `routeError` helper (`api/src/routes/mail-route-helpers.ts`)
  and the account routes one input parser (`api/src/services/mail-account-input.ts`).
- Mail job kinds and operation states are declared once (`api/src/services/mail-engine/job-kinds.ts`,
  `operation-states.ts`) and the SQL lists, due predicate and retry/cancel rules are built from them;
  one idempotency-key grammar (`CLIENT_KEY_PATTERN`) is shared by the route, the writeback service,
  the receipt store and restore. The unused `mail-sync-state.ts` module and unused mail exports are removed.
- The deadlock-retrying `withTransaction` helper moved from the mail engine to
  `api/src/services/transactions.ts` (exported from `services/database.ts` and still from
  `mail-engine/repository.ts`), typed with `SqlExecutor` so any service can use it.
- Contact input normalization (`normalizeContactInput`, `boundContactFields`) and the
  duplicate merge (`mergeDuplicateGroups`) live in `api/src/services/contacts.ts`; the routes
  read `:id` from `req.params`; `escapeLike` is shared from `api/src/services/sql.ts`.
- Every API route is declared with a spec (`api/src/http/route.ts`: `auth`, `module`,
  `restoreSection`, `body`, `csrf`, `response`) and `request-handler.ts` reads only the spec;
  `mergeRouteTables` refuses duplicate keys and `assertRouteTable` checks the table at startup
  (admin level under `/api/admin/`, module under `/api/<module>/`, a restore section on every
  write, a write route for every section, every key resolving). The notifications, admin, auth,
  settings, modules, system, offline, search and events files declare native specs; the admin
  role check and the per-route 401 lines moved to the boundary, admin routes read `:id` from
  `req.params`, and the two live streams are declared `response: 'stream'` (the `__handled`
  return is gone). Calendar, mail, contacts, recordings and backup still derive their policy
  through `api/src/routes/legacy-spec.ts`, pinned by `route-spec.test.cts`.
  `routes-policy.test.cts` walks the production table through the real boundary (401 without
  a session, 403 for a non-admin on every admin route, the public, CSRF and restore
  declarations).
- The restore write policy left the backup catalog: `WRITE_PATHS` is replaced by
  `restoreSection` on the specs (a prefix table in `legacy-spec.ts` for the derived files);
  `api/src/routes/restore-sections.ts::getRestoreSectionForWrite(method, path)` looks it up
  over the route table. CSRF exemptions are the matched spec's `csrf` (`'none'` for sign-in and
  sign-up, `'background-header'` for the service-worker routes) instead of URL matching in
  `auth.ts`; the cookie/header token compare is constant-time.
- `services/module-lifecycle.ts::applyModuleChange(userId, previous, next)` owns what a
  changed module choice means for running work; the mail hook
  (`mail-sync-control.ts::onMailModuleChanged`) replaces the six lazy requires in
  `routes/modules.ts`, and the toggle tests moved to the service.
- `api/src/services/realtime.ts` fronts both live channels (the browser event bus and the
  Android notification stream bus): `publishToUser(s)`, `closeSession`, `closeUser`,
  `isOnline`, `setUserModules`, `stats`, and the mail and calendar producers moved there from
  `server-events.ts`. Sign-out, password and two-factor changes and deactivation now end the
  user's Android stream at once instead of at its next 45-second session check.
- The nine periodic timers and their startup resets moved from `app.ts` to
  `api/src/services/background-work.ts::startBackgroundWork()`, which returns `stop()`;
  `everyInterval` returns `{ run, stop }`. Shutdown stops the timers as well as the IDLE
  sessions (docs/ARCHITECTURE.md, Scheduled Jobs, now lists all nine).
- Import layering is checked by `npm run lint` (docs/ARCHITECTURE.md, Layering): security/ and
  http/ import no services or routes, routes do not import `db` or split `req.url`, views call the
  API through `src/lib/` feature modules, and `scripts/import-graph.mts` fails on a static import
  cycle. The files that predate a rule are listed in `eslint.boundaries.js`, which only shrinks.
  The mail read, star and attachment routes read their id from `req.params`.
- `android/scripts/build-apk.sh` reads the version from `package.json` independent of its
  formatting and stops on anything but `major.minor.patch`; the server ignores app metadata with
  version code 0 or an empty version name instead of advertising it. docs/ANDROID_COMPATIBILITY.md
  lists the 0.22.4 window.
- CI names third-party actions by commit SHA; `.github/dependabot.yml` proposes action, npm,
  Docker and Gradle updates; each run reports `npm audit` for shipped dependencies; a monthly
  workflow deletes `candidate-*` images older than 30 days that no release adopted
  (docs/RELEASE_CONTRACT.md).
- `api/src/log.ts` is the API logger (area, fields, request id via `AsyncLocalStorage`, text or
  JSON); the request boundary, startup, background work, timers, auth, database, health and user
  deletion use it, and `no-console` with a shrink-only list in `eslint.boundaries.js` covers the
  remaining 36 files.
- `api/src/services/sessions.ts` owns every session query by token (create, find, renew, lock,
  end, end others, end all); routes and the notification services call it. Upgrade step 18
  (`session-token-hashes`) hashes existing tokens in place.
- `api/tests/helpers/test-database.cts` (`withTestDatabase`, `startTestApi`) replaces the copied
  setup of new database tests; a golden-path test runs sign-in, sign-up, CSRF, contact ownership
  and sign-out through the real HTTP stack.
- Feature modules throw `ApiError` (`src/lib/api-error.ts`: message, status, the server's `code`
  and request id) through `unwrap()`; an error state shows the request id of a server failure.
  The admin pages, the sign-in page, Security settings and the compose hook call the API through
  `admin-api.ts`, `auth-api.ts`, `account-api.ts` and `mail-compose-api.ts`; the list of views
  allowed to use the API client directly shrank from 28 to 23.
- `sendEmail` takes `{ userId, accountId }` and loads the account with its owner, so a draft's
  stored account reference cannot send from another user's account.
- `api/src/services/settings.ts` owns the account preferences (one declaration of keys, defaults
  and allowed values) and the sign-up mode; the settings, auth and admin routes call it. A stored
  sign-up mode that is not one of the three reads as closed.
- Admin routes name a permission (`api/src/security/permissions.ts`) that the request boundary
  checks; `defineRoutes()` refuses an admin route without one. Upgrade step 19 (`audit-log`) adds
  the activity log, written by `api/src/services/audit.ts` inside the change's transaction where
  there is one; sessions record their address and user agent.

## 0.22.4

New mail is announced again. No database upgrade and no app update; the
server does it.

### Fixed

- **No notification for new mail.** Since the durable mail engine of 0.11, the
  server recorded a new message without ever queuing its "New Email"
  notification, so neither a browser nor the Android app heard about new mail
  while reminders, event and sign-in notices worked. A message that arrives
  after a folder's first pass is now announced as soon as its content is
  downloaded, with the sender and subject. The first import of an account or
  folder, a UIDVALIDITY reset, older history and messages the server already
  shows as read stay quiet, as do Sent, Drafts, Trash and Archive.

## 0.22.3

Contacts on the phone sync both ways. Install the app again from Settings →
General → Install; the server is unchanged.

### Changed

- **Contacts you add, change or delete on the phone now reach UniHub.**
  Contacts apps can edit UniHub's contacts on the phone, and a contact saved
  in the phone's UniHub account is added to UniHub. That includes the phone's
  own contacts when Android offers to move them into the account after you
  choose UniHub as the place to save contacts. A phone contact with the same
  email address or number as one in UniHub is joined to it, not added twice.
  When both sides changed the same detail, UniHub's version is kept. Notes
  still stay in UniHub, and a change from the phone keeps them. Photos,
  addresses, birthdays and more than three numbers or addresses stay on the
  phone. Deleting many contacts on the phone at once waits for Android's
  "Too many deletions" question.

### Fixed

- **Contacts moved into the UniHub account were deleted.** The 0.22.0 and
  0.22.1 apps removed every contact in the UniHub account that did not come
  from UniHub, so contacts Android moved there from the phone were deleted at
  the next sync instead of being added. If that happened on your phone,
  restore them from a backup of the phone's contacts; after the update, moving
  them in again adds them to UniHub.
- **Signing out keeps the phone's own contacts.** Signing out still removes
  UniHub's contacts from the phone, but no longer a contact the phone has not
  sent yet or one with details only the phone holds.

## 0.22.2

Live updates and app notifications behind your own reverse proxy. No database
upgrade.

### Fixed

- **Notifications in the Android app stayed "waiting" behind Nginx Proxy
  Manager** and other Nginx-based reverse proxies. Such a proxy held back the
  app's notification stream until its buffer filled, and could hold back the
  pages' live updates the same way. UniHub now tells the proxy not to buffer
  either stream, so notifications arrive at once without a custom location in
  the proxy. A custom location you added for 0.22.1 can stay or go. Update the
  server; the app needs no update.

## 0.22.1

### Added

- **Notifications in the Android app.** The app now shows UniHub's
  notifications (new mail, new events and tasks, reminders, recording and
  sign-in notices) like any phone app, also while it is closed. Your server
  sends them straight to the app over the app's own connection: no Google,
  Apple or other push service is involved, and each notification is encrypted
  for your phone. After signing in, the app asks once; Settings →
  Notifications turns them on and off and shows their state, and the ongoing
  "Connected" notification Android requires has a **Turn off** action and can
  be hidden. Notifications that arrive while the phone is offline are shown
  when it reconnects. When the phone is set to hide sensitive content on the
  lock screen, it shows only "New notification" there. Update
  the server and install the app again from Settings → General → Install.

## 0.22.0

### Added

- **Contacts on the phone.** The Android app can put your UniHub contacts in
  the phone's own contacts, so the Phone app, WhatsApp, Messages and other
  apps show their names. Once you are signed in, the app asks once; later,
  Android's Settings → Accounts → Add account → UniHub asks again. The phone
  gets names, phone numbers, email addresses, company and job title, never
  notes, as a read-only copy that follows UniHub: changes arrive when you
  leave the app and every few hours. Signing out or turning off the Contacts
  module empties it, another user signing in replaces it; removing the UniHub account in
  Android's settings or connecting the app to another server deletes it. The
  server needs nothing new for it: install the app again from Settings →
  General → Install.

- Pinned the existing interface with twelve synthetic desktop/phone reference
  screens and browser checks for themes, visible rows, panel preferences,
  keyboard focus and touch targets. Initial references preserve the current
  appearance; the documented ToDo overflow and recording-tag touch defects
  remain open bugs. Future baseline changes require an intentional decision.

### Fixed

- **A second tab can save after another tab reloads.** With UniHub open in
  two tabs, loading or refreshing one of them (for example with "Refresh now"
  on the update notice) made the other tab's next save fail, so a contact
  typed there could not be added until that tab was reloaded too. Opening a
  page now keeps the security token the other tabs already use; signing in
  still issues a new one, and signing out removes it.

## 0.21.4

### Fixed

- **The Android app opens again.** On Android 12 and newer, the app closed
  as soon as it started, and "Open in app" seemed to do nothing because it
  started the same crash. The app set the colour of the status bar icons
  before its window was ready, which these Android versions do not allow.
  Install the app again from the install card or Settings → General →
  Install; it updates the installed one.
- Every build now starts the app on Android emulators (Android 10 and 16)
  and checks the first start, "Open in app" and a start with a saved server
  before an image is published.

## 0.21.3

### Fixed

- **The in-app update applies again.** Since 0.19.2, "Refresh now" on the
  "UniHub update ready" notice often ended in "The update could not be
  applied". Every request to the server passed through the app's service
  worker, and the browser would not switch to the new version while any such
  request was still open, even one the page had already given up on. Requests
  to the server no longer pass through the worker, so only a running recording
  upload can delay the switch. The first update after installing 0.21.3 may
  still fail once, because the worker already installed in the browser has the
  old behaviour: close every UniHub tab and the Android app, or restart the
  browser, and open UniHub again. The failure notice now says what is holding
  the update back instead of blaming the connection.

## 0.21.2

### Fixed

- Recipients keep their display name: a message to `Jane Doe <jane@example.com>`
  now arrives with "Jane Doe" in its To or Cc header again, and drafts and the
  Sent copy show the name too. 0.21.1 had reduced every recipient to the bare
  address.

## 0.21.1

### Added

- **Looks** for the dark and the light theme, under Settings → Appearance,
  chosen per device. Dark: Default, **OLED black** (every surface true black,
  so those pixels stay off), **Dim** (soft grey, no pure black or white),
  **High contrast** (7:1 text, strong borders, thick focus outline),
  **Colour-safe** (warnings, errors and success in colours that stay apart
  with red-green colour blindness) and **Neon** (deep violet, glowing edges).
  Light: Default, **Paper** (warm off-white for long reading), **High
  contrast** and **Colour-safe**. Your accent colour works on top of every
  look; the Android app's status bar follows the look's page colour.
- The composer has **Cc** and **Bcc**, behind small Cc and Bcc buttons at the
  right end of To. A message needs at least one recipient in any of the three.
  The reader shows **Cc** under **To**: on received mail (for messages
  downloaded from now on) and on messages you send or save as drafts, which
  also keep their Bcc in your own copy.
- Contacts can be selected with the mouse: Ctrl/Cmd+click adds one, Shift+click
  adds a range. Escape clears the selection, Delete asks to delete it, and
  **Set company…** writes a company or job title to all selected contacts at
  once.

### Changed

- Controls on touch screens are visibly larger, about 15 percent: buttons,
  inputs, chips, menu rows, checkboxes, the done circle and the bottom bar
  glyphs, so you can tell what you are about to press. Nothing changes
  for a mouse.
- On wide windows the panel of a page (mail accounts and folders, contact
  lists, calendars, settings sections) can be folded away from its header; it
  then opens from the scope in the page title, as on phones. Each page's
  choice is remembered on the device.
- The mail reader can be dragged wider or narrower at its left edge on wide
  windows (double-click resets it); the width is remembered on the device.
- Tasks, songs and recordings show everything at once: description, subtasks,
  the email a task came from, chords and details are on the row, nothing folds
  away. Press the circle at the start of a song or recording to play it.

### Fixed

- Picking a contact in the composer closes the suggestion list; it opens
  again when you type. Escape closes it without leaving the field.
- Deleting more than about 25 selected contacts no longer fails with "Request
  body too large"; up to 5000 can be deleted at once.
- A recipient written as "Doe, Jane" <jane@example.com> is kept as one
  address; a saved draft no longer turns it into two broken ones.
- When a page's panel opens as a sheet, closing it puts keyboard focus back
  on the scope button in the page title instead of losing it; folding or
  pinning the panel keeps focus on the button that replaces the one you pressed.

## 0.21.0

The Android app, delivered by your own server. No database upgrade.

### Added

- **Android app.** Each UniHub image now carries a matching Android app. On an
  Android phone the install card offers **Android app** next to **Web app**:
  **Download**, open the file, allow the browser to install apps if asked, then
  **Open in app**, which connects the app to this server. The app shows
  UniHub's own pages, so it always matches the server's version. You sign in
  in the app as in the browser, two-factor codes included, and the status bar
  follows UniHub's light or dark theme. Notifications in the app come in a
  later release; keep the web app for them until then. Needs Android 10 or newer.
- **Settings → General → Install** offers the Android app and the web app at
  any time. Inside the app it shows the app version, the server, a newer app
  when the server has one (also in the attention tray), and **Change server**.
- `GET /api/version` tells apps which server they reached and which Android
  app it carries, before signing in.

### Changed

- Building the image also builds the Android app (Android SDK and Gradle).
  `--build-arg UNIHUB_ANDROID=0` leaves it out. See
  [Android app](docs/ANDROID.md) for the signing key.

## 0.20.0

Turn an email into a task. Database upgrade 16 runs at startup and adds two
fields to tasks and events; nothing else changes.

### Added

- **Add task from an email.** In the reader (and the message's right-click
  menu) **Add task** makes a task with the subject as its title, in a list of
  your choice, and keeps the email with it. Lists are your own calendars; a
  new one can be made right there. Give the task a day, with a reminder, and
  it shows in the calendar; without a day it waits under No date.
- **Back to the email.** The task shows the email it came from in ToDo, on
  Today and in the Calendar event, with its sender, date and attachment names
  and **Open email**. If the email is later removed from UniHub, the task
  keeps that summary and says so.
- The reader lists the tasks made from the open message, each leading to its
  row in ToDo; a mail row shows a small task mark when one exists. Mail shows
  no tasks while Calendar is turned off, and a task cannot be linked to an
  email while Mail is turned off or being restored.
- Offline reading shows the email summary on tasks too. Backups carry the link
  and the summary.
- **Show email** on a task or event shows the email over the page you are on
  (a column on the right on wide windows, a sheet on phones) instead of leaving
  for Mail. You can reply or forward right there, and **Open in Mail** still
  goes to the full page. **Set aside** (or dragging the sheet down on a phone)
  shrinks it to a small bar while you copy something from the page; bringing
  it back keeps a reply you had started.
- The link from a task or event to its email can be removed (the small
  unlink icon next to **Show email**); **Undo** in the message that follows
  links the email again while it is still in UniHub.
- A draft can become a task too: **Add task** in the compose form (and in a
  draft row's menu) saves the draft and links the task to it; the task shows
  "Draft to …" and **Open draft**.
- **Accent colour.** Settings has a new **Appearance** section (the theme
  choice moved there from General) with six accent colours: Blue, Indigo,
  Violet, Pink, Teal and Green. The accent colours buttons, links, the
  selected page, the UniHub mark and the page icon in the browser tab. It is
  saved with your account, so every device and the app follow; warning and
  delete colours stay as they are.
- **Delete a folder on the mail server.** Custom folders can be deleted again
  from the folder dialog. A folder that exists only in UniHub moves its
  messages and rules back to Inbox. A folder on the mail server is deleted
  together with its server copy and the messages in it, after you tick that
  choice; if the server refuses, nothing changes in UniHub. A message the
  server still has elsewhere (on Gmail, another label or All Mail) moves to
  that folder; drafts, mail kept only in UniHub and messages with a change
  still on its way to the server stay too and move to Drafts or Inbox.
- **Attachments open in UniHub.** An attachment row in the reader (and in the
  email shown over a task) opens a viewer: images, PDFs (drawn by UniHub, so
  phones without a PDF viewer work too, with selectable text), plain text and
  CSV, HTML without scripts or remote images, audio and video. Previous and
  next move through a message's attachments; the arrow keys do too. Other file
  types offer Download, as before.

### Changed

- **Send from.** A new message written from All accounts starts from the
  account chosen under Settings → General → Mail (the first account until you
  choose one), so From is never empty. Choosing another account in the From
  field of a message no longer switches the Mail page to that account. A reply
  always comes from the account that received the message. Restoring a
  backup keeps this choice on the restored account, or returns to the first
  account when that account is not part of the restore.
- ToDo and Music no longer hide their views and lists in a side panel or
  behind the title. The views (Open, Today, Overdue, …) and the lists are a row
  of chips above the list on every window size.
- Tasks from emails are offered only the lists that show in ToDo; a task that
  still lands in a hidden list says so in ToDo with a link to the Calendar.
  "Tomorrow" is the next calendar day in your timezone, also on the night the
  clocks change.
- The email shown over a page asks to save or discard an unsaved reply before
  it closes, opens the full Mail page or switches to another email, as the
  Mail page does. Dialogs and menus opened from it show above it.
- Long PDFs keep only the pages near the view drawn, so a hundred-page file no
  longer holds every page in memory.
- On touch screens, small controls are easier to hit: icon buttons, the task
  and message checkboxes, chips, menu and list rows get a larger tap area
  without growing on screen or changing the layout for a mouse.

### Fixed

- **A busy server no longer looks like a sign-out, and no longer restarts.**
  When the database was slow, the API's one-second and thirty-second timers
  kept starting new runs on top of unfinished ones; each waited for a
  database connection until the pool (50) was full and every request queued
  behind them, which showed as "Loading UniHub…" for a long time. Timers now
  skip a tick while the previous run is still going. A failure in the
  periodic mail sync could also end the API process unnoticed, which
  restarted the container; it is handled, and any such failure is now logged
  with its cause. The container's health check reports a saturated pool as
  busy (200) rather than as failed, so nothing restarts a server that is
  merely working through a queue; the pool counts are logged every minute
  while that lasts. A database that stops answering while connections are
  free, or a pool that stays full for ten minutes without one answer, is
  still reported as failed (503), and waiting checks share one query instead
  of each adding one to the queue. A failure during startup ends the process,
  so the container restarts rather than staying up without serving.
- When the server gave no answer (restarting, busy, or the proxy answered
  502), the app showed the sign-in page. It now says the server is not
  answering, keeps the session and retries on its own. Reloading after
  **Load new version** therefore no longer needs a new sign-in.
- The waiting screen retries only after the previous check has finished, so a
  server that answers slowly can still be reached, and the state clears on
  sign-in and sign-out.

## 0.19.4

Two refinements to how UniHub follows mail moved in another app. No
database upgrade and no configuration change.

### Fixed

- When a message exists in several places on the server, UniHub now acts on
  the copy it saw most recently. Before, it could pick an older copy that had
  meanwhile been deleted too, so a star or move failed until that folder was
  checked again.
- Retry on an account switched to Download no longer changes the message's
  folder in UniHub; in Download mode the folder is yours, not the server's.

## 0.19.3

Mail actions feel immediate without hiding what the server has confirmed,
and fixes for cases where UniHub and the mail server slowly drifted apart.
No database upgrade and no configuration change.

### Changed

- **Mail changes look done at once.** Moving or trashing a message takes it
  out of the list, closes it in the reader and updates the folder's unread
  count immediately; marking read or starring already did. A message opens
  from its row right away with its sender, subject and date while the body
  loads, and is marked read at that moment. If UniHub rejects a request, the
  rows and counts return to how they were and a message says so.
- **One quiet pending mark.** Instead of "Saving change…" and "awaiting
  provider" text in every row, a small hollow dot on the row and in the reader
  marks a read or star change the provider has not confirmed yet. Its tooltip
  (and screen-reader text) names the change; nothing is disabled while it
  waits. The sync button's count and panel keep showing all waiting changes.
- **Shorter confirmations.** After a move or trash the notice says only where
  the message went ("Moved to Archive") and, for a synced account, "Waiting
  for the server". Undo stays for local (Download) accounts.
- Marking many messages read or starred refreshes the view once, not once
  per message.

### Fixed

- **Read and star changes made on the server after the first sync are
  picked up.** Each check of read, starred and deleted state now covers all
  mail up to the moment it starts; before, mail that arrived after the
  account's first full check was left out of later checks.
- **A message moved or archived in another mail app can be changed from
  UniHub again.** UniHub kept acting on the message's old place on the server,
  so starring, reading or moving it failed, the message jumped back and the
  change waited for review; Retry did not help. UniHub now follows the copy
  the server still has, and Retry recovers changes already stuck this way.
- **On Gmail, a message moved to Trash leaves Archive, Important and labels at
  once** instead of reappearing there until the slower checks of those
  folders caught up.
- **Sort now** sorts what the Inbox shows, so mail archived in another app is
  no longer sorted and Gmail mail first seen in All Mail is no longer missed.
- **Folders deleted or renamed on the server** no longer keep showing their
  old mail; they show as empty, and moving mail into them is refused. The
  mail stays in All mail and comes back into the folder if the folder
  returns.
- **Switching an account from Sync to Download** applies changes that had not
  been sent yet to UniHub's copy, instead of leaving them waiting forever.
- The unread count next to an account counts each message once and only mail
  that is in a folder, so it matches the folder counts.
- An account's "last synced" time updates after every successful sync.
- The pending changes panel shows when a waiting change is retried again.
- **Mail actions work when the web app and the API use different
  addresses.** The API now allows the request headers mail changes send, so
  the browser no longer drops them and reports that UniHub did not answer.
- When UniHub does not answer a mail change, the message says so in plain
  words.
- A message that fails to open is no longer left marked as read.

## 0.19.2

A new, calmer layout for every page, and groundwork in the API for the
planned native app. Database upgrade 15 runs at startup; it only formalises
tables and indexes that existing installations already have.

### Changed

- **One layout for all pages.** On desktop a slim navigation rail replaces the
  sidebar, and each page has an optional panel next to it (mail folders, task
  lists, calendars, contact lists, settings sections). On phones the page's
  own header is the top bar, its panel opens from the button next to the page
  title, and the bottom bar stays.
- **Rows instead of cards.** Mail, tasks, contacts, recordings, music and
  settings show plain rows with one main action each; further actions are in
  the row's menu or appear once the row is opened.
- **One place for things that need you.** Mail changes to review, failed mail
  or calendar syncs and a waiting app update are collected in Attention (rail
  and More) instead of separate banners.
- **Calendar** shows the selected day next to the month or week, dots instead
  of event names on phones, and opens an event only once its calendar is
  known, so the question about repeating server events is always asked.
- **Contacts** open in a detail pane with email addresses and phone numbers
  as links. Deleting a contact or merging duplicates now asks first, and
  views such as Favorites and Possible duplicates are in the panel.
- **Settings** has sections instead of tabs: General, Profile, Security,
  Notifications, Offline reading, Pages and modules, Mail rules, Backup and
  restore, and Delete data. Preferences save as soon as they change. Admins
  find Server settings and Users in the same panel.
- **Today, ToDo, Recordings and Music** use the same rows and panels. The
  command palette can create a task and lists pages in your order.
- Less text on screen, sentence-case labels throughout, and the sign-in page
  shows only the form.

### Fixed

- A mail row no longer shows a stray "0" when the message has no attachment.

### Under the hood

- The API matches routes from its route table instead of hand-written path
  rules, and declares request size limits next to it.
- Requests that sign in with an `Authorization: Bearer` header and no
  session cookie no longer need a CSRF token, so a native client can write.
  Browser requests are checked as before.
- Notification delivery goes through a transport interface (Web Push today),
  ready for a second kind of device.
- All schema setup runs through the numbered upgrade steps (step 15), not
  partly at startup and partly after the server is listening.
- Browser code has one place for device features (`platform.ts`) and typed
  in-app events; each feature owns its API calls and refresh rules. A test
  keeps the browser's and server's module lists in sync.
- framer-motion is no longer a dependency.

## 0.19.1

The remaining tests, fixture generators, development tools and the PostCSS
configuration are now authored in TypeScript. The application runtime,
database schema and backup format are unchanged from 0.19.0.

- API tests and helpers use `.cts` and run directly on Node.js 26. They are
  type-checked against the API modules they load directly and the database
  driver's types;
  deliberate test doubles and malformed inputs are marked as such. The release
  gate still requires every database test to run without skips. Historical
  backup archives and fixture data are unchanged.
- Root development scripts and the PostCSS configuration use `.mts`.
  `npm run typecheck` now also checks API tests, root scripts, Tailwind and
  Vitest configuration. The ESLint configuration stays JavaScript, so editors
  and plain `npx eslint` keep working without extra flags.
- Existing 0.18.2 and 0.19.0 installations use the same database migration
  history and need no additional configuration or schema migration.

## 0.19.0

The API and the two browser workers are now written in TypeScript and
compiled before they run. UniHub works the same as before: the same pages,
routes, database and backup format. No database upgrade runs at startup.

### Changed

- **The API is compiled from TypeScript.** Routes, services, security helpers
  and the `mail-rollout` operator command are checked in strict mode and
  compiled to the same CommonJS layout as before. The image holds only the
  compiled code and the production dependencies. `/app/api/server.js` and
  `/app/api/mail-rollout.js` are where they were. The development scripts
  in `api/scripts/` are type-checked TypeScript that Node runs directly.
- **New databases start from the 0.16.0 schema.** Every installation since
  0.16.0 began with an empty MariaDB database, so the upgrade steps for
  databases from 0.9.x to 0.15.x never ran on existing data. They are
  replaced by one step that creates the same tables and records the same
  upgrade history. A new database is the same as one created by 0.18.2, and
  existing databases are not changed.
- **The browser workers are compiled too.** The notification service worker
  and the recording worklet keep their URLs (`/sw-custom.js`,
  `/audio-recorder-worklet.js`). Installed apps and push subscriptions keep
  working.
- **The image runs on Node.js 26.** The container, CI and the package
  manifests move from Node 24 to Node 26.

### Upgrade

- With the container image there is nothing to do: pull and restart. The
  database is not changed, and backups from earlier versions restore as
  before.
- Running the API from source (not the image) now needs Node.js 26 and its
  development dependencies to compile it: `npm --prefix api ci`, then
  `npm --prefix api start`, which builds `api/dist/` first.
- A new installation needs an empty database. UniHub no longer adds its
  tables to a database that already holds other tables or data without an
  upgrade history. A first setup by an earlier release that stopped partway
  is refused too: start 0.18.2 once to finish it.

## 0.18.2

A calendar connected from a mail account no longer keeps its own copy of the
mail password. It reads the mail account's login each time it syncs or saves
a change. This removes a whole group of cases where the copy and the mail
account got out of step. Database upgrade 14 runs at startup. See
[Calendar](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/CALENDAR.md).

### Changed

- **A linked calendar follows its mail account.** A new mail password or a
  reconnect applies to the calendar right away, also when Calendar was turned
  off or being restored at the time. While the mail account is disconnected,
  or paused by a restore, the calendar is shown as paused with "The mail
  account is disconnected" and syncs again once the mail account is
  reconnected. Disconnecting mail no longer switches the calendar off; a
  calendar you paused yourself stays paused.
- **Restored mail calendars find their mail account.** A calendar restored
  from a backup that belonged to a mail account is no longer restored paused
  for lack of a password. It finds the mail account with its address and uses
  that login. From backups of older versions, the copied mail password of a
  marked mail calendar is left out (one from before 0.17 never uses its copy
  while a mail account with its address exists), and a calendar that only a
  mail disconnect had switched off comes back on.
- **Collapsed sidebars stay collapsed.** On desktop, the app navigation and
  the mail account and folder list remember whether you collapsed them, also
  after a reload. The choice is kept in this browser.

### Upgrade

- The upgrade removes the copied mail passwords from linked calendars, and
  turns calendars that were switched off only by a mail disconnect back on.
  They sync once their mail account is connected.

## 0.18.1

Removes a mail account together with its local data in one step, reconnects
accounts that a restore paused, and ends offline mode by itself once UniHub is
reachable again. No database upgrade. See [Disconnect and purge](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/MAIL_MODES.md#disconnect-and-purge)
and [Offline](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/OFFLINE.md).

### Added

- **Disconnect and delete local data in one step.** The Disconnect dialog now
  also offers **delete local data…**. It shows what will be removed (emails,
  attachments, raw messages and the linked calendar with its events) and asks
  for the account address. Confirming disconnects the account and removes it
  with that data from UniHub. Mail and events at the provider are not touched.
  The account and its calendar are removed together or not at all. A delete
  that is blocked (unresolved provider changes, mail filed in another account,
  a linked calendar while Calendar is turned off or being restored) changes
  nothing.

### Changed

- **Deleting a disconnected account's data** (the bin icon) also lists the
  linked calendar and its events, and is confirmed with the account address
  instead of the account ID. The server checks the typed address too.

### Fixed

- **Accounts paused by a restore can be reconnected, with their saved
  password.** A restore pauses every mail account so Sync cannot remove
  restored mail before you check it again. Entering the password in the account
  settings did not switch such an account back on, and resuming it from the
  sync overview was refused. Now **Save** in the account settings reconnects
  it. When the backup included the password (credentials restored), leave the
  field empty: UniHub tests the saved password with the provider and uses it,
  so no new app password is needed. The sidebar shows such an account as
  **Paused** instead of **Disconnected**. Do not disconnect it first:
  Disconnect deletes the saved password.
- **Disconnect also stops the linked calendar.** Disconnecting a mail account
  now cancels a sync or event change of its linked calendar that is running at
  that moment, and no later one uses the mail password again, also when
  Calendar was turned off at the time. Reconnecting the mail account resumes
  the calendar, also when that was missed at the time (Calendar off, or a
  failed update), and a missed password change reaches it the same way; a
  calendar you paused yourself stays paused.
- **Offline mode ends by itself.** One request that failed in the network (a
  restart, a proxy hiccup) switched the open app to read-only offline mode until
  **Retry connection** was clicked or the page was reloaded, even though
  everything else kept loading. Writes then failed with "Offline mode is
  read-only". The next answer from UniHub now ends offline mode, and a refused
  write checks the connection so a retry a moment later works.

## 0.18.0

Backups can now include any mix of sections, and a new **Account settings**
backup sets up mail and calendar accounts again without importing their content.
No database upgrade. See [Account Settings Backup](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md#account-settings-backup).

### Added

- **Choose what to back up.** In **Settings > Data Management > Create a
  backup**, the section buttons (Settings, Contacts, Calendar/ToDo, Mail,
  Recordings) are now selectors. Pick one or more and press **Backup** to create
  one backup with all of them. **Create full backup** works as before.
- **Account settings backup.** The new **Account settings** selector backs up
  only your mail and calendar account connections: servers, logins, Sync or
  Archive mode, and the sync and trash windows. Restoring it signs in to each
  account as if you had just added it, then downloads mail and calendars from
  the provider according to those settings. No emails, events or files are in
  the backup. Accounts that are already connected are left unchanged. Local
  calendars are calendar content and are not included.

### Changed

- **Turning Mail back on resumes a Sync you asked for.** A Sync that was
  waiting while Mail was turned off now continues when Mail is turned on, also
  with background sync off. Background sync work still waits for the next Sync.
- **Clearer backup names.** Saved backups and restore reviews show section
  names, such as "Settings, Account settings backup", instead of internal IDs.

### Fixed

- **A new calendar account's first sync is not lost.** If UniHub restarted
  right after a calendar account was connected or restored, or Calendar was
  off, its first sync waited for background sync. It now runs once Calendar is
  on, also with background sync off.
- **Several calendar subscriptions in one restore.** Restoring a backup with
  more than one calendar subscription (ICS feed) without an email address kept
  only the first; with **Replace matching** the others overwrote it.
  Subscriptions are now matched by their feed address.
- **Saved backup buttons on phones.** Download, Review for restore and Delete
  no longer overflow the backup card on narrow screens.

## 0.17.4

Makes recordings safe to close the app on, and lets each page be shown, hidden
and ordered on its own: Calendar and ToDo, Recordings and Music, and Today. No
database upgrade. See [Recordings on the device](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/RECORDINGS.md#recordings-on-the-device)
and [Modules](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/MODULES.md).

### Added

- **Recordings are kept on the device until they are uploaded.** A recording is
  written to the browser's storage every 2 seconds while it runs and stays
  there until the server has stored it. If the app or the browser closes before
  **Stop**, the next visit to Recordings offers it as a recovered draft. The
  new **On this device** list shows drafts, waiting uploads with their progress,
  and files the server refused, each with Download.
- **Uploads continue after the app is closed.** The upload runs while UniHub is
  open, on any page. When it is closed, the service worker finishes it where the
  browser allows (Background Sync in Chrome, Edge and Android). If it cannot,
  the device shows **Recording not uploaded yet**, or **Sign in to finish
  uploading** when the session ended. If the browser stops the worker before it
  can say so (iOS), the server sends that notice as a push after 10 minutes
  without progress. Notifications need permission in Settings → Notifications.
- **Pages can be hidden and ordered one by one.** Settings → Modules now lists
  **Pages** (Mail, Calendar, ToDo, Contacts, Recordings, Music, Today), each with
  **Show in navigation** and its place in the order. Music and Today are regular
  pages in the sidebar and mobile bar instead of fixed links under More.
- **Music as start page.** Settings → General → Default start page offers Music.

### Changed

- **Modules switch their pages on and off together.** The **Modules** list keeps
  **Enabled** and **Background work**. Calendar and ToDo still share one module,
  and so do Recordings and Music, now named **Recordings and Music**. A module
  hidden before this release keeps all its pages hidden until changed.
- **Uploads resume without duplicates.** The browser picks the upload ID, so
  repeating a start after a lost answer resumes the same upload, and a chunk or
  completion whose answer was lost is not stored twice. Every 512 KiB chunk is
  checked with SHA-256 on the server.

### Fixed

- **Volume swelling and fading in recordings.** UniHub already asked the
  browser to turn off automatic gain control, noise suppression and echo
  cancellation, but some browsers ignore that request. Recording now checks what
  was applied, asks again, and warns when one is still on. A recording also
  survives the microphone being taken away (it stops and keeps the audio) and
  the browser suspending audio (it resumes and says so).

### Documentation

- [Recordings on the device](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/RECORDINGS.md#recordings-on-the-device)
  describes capture, recovery, the upload queue and the notifications.
- [Modules](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/MODULES.md)
  covers pages and how they relate to modules.

## 0.17.3

Makes two-factor authentication easier to set up and to recover from, and
hides the empty Legacy mail view. No database upgrade. See [Two-factor authentication](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/AUTH_ADMIN_SETTINGS.md#two-factor-authentication).

### Added

- **QR code for setup.** **Settings > Security > Set Up 2FA** shows a QR code to
  scan with an authenticator app, the setup key, and an **Open in authenticator
  app** link for an app on the same device. The code is drawn in the browser;
  the secret is not sent anywhere else. Before, setup showed only the key and
  the raw `otpauth://` link.
- **Admins can reset another user's 2FA.** For a user who lost both the
  authenticator and the recovery codes, **Admin > Users** has a **Reset 2FA**
  button on accounts with 2FA, marked with a **2FA** badge. The admin confirms
  with their own password. The user is signed out everywhere and signs in with
  their password. Admins cannot reset their own 2FA this way; the docs describe
  what to do if the only admin is locked out.

### Changed

- **Turning on 2FA signs out your other devices.** Sessions opened with the
  password alone end when 2FA is enabled, as they already did when it is
  disabled. The device you set it up on stays signed in. Setup now asks for
  your password, so a browser left signed in is not enough to turn on 2FA with
  someone else's authenticator and lock you out.
- **Legacy mail view is hidden when empty.** The **Legacy** entry in the mail
  account list holds mail that the 0.10.5 folder migration could not file. It
  is now listed only while it holds mail, so installations without such mail no
  longer show **Legacy (0)**. A view left on Legacy switches to All accounts
  once it is empty.

### Fixed

- **After an `ENCRYPTION_KEY` change.** The authenticator key is stored
  encrypted with `ENCRYPTION_KEY`, so after that key changes authenticator codes
  stop working. Recovery codes always kept working for sign-in. Now Settings
  says what happened and how to fix it: turn 2FA off with a recovery code and
  set it up again. Generating new recovery codes in that state used up the
  recovery code entered and then failed with a server error; it now refuses
  before checking the code.

### Documentation

- [Two-factor authentication](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/AUTH_ADMIN_SETTINGS.md#two-factor-authentication)
  covers setup, `ENCRYPTION_KEY` changes, the admin reset and turning 2FA off in
  the database when the only admin is locked out.

## 0.17.2

Makes turning on the calendar of an existing mail account clearer. No
database upgrade. See [Calendar](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/CALENDAR.md#connecting-a-calendar).

### Changed

- **Connect calendar button.** While a mail account's calendar is off, its
  Calendar section has a **Connect calendar** button, and Enter in the address
  field connects too. It uses the typed address, or finds the server when the
  field is empty. Before, Enter did nothing while the calendar was off, so an
  address could only be used through the switch.
- **Saving does not change the calendar, and the section says so.** The
  Calendar section applies its changes right away; **Save** on the mail account
  never turned the calendar on, which was easy to miss.
- **The last error stays visible.** When connecting fails, the error appears
  below the section until the next attempt instead of only in a toast that
  disappears.

### Documentation

- [Calendar](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/CALENDAR.md)
  explains what a self-hosted server such as Stalwart needs: CalDAV over HTTPS
  under a hostname with a valid certificate. The MX hostname alone is not
  enough.

## 0.17.1

Fixes four calendar sync problems found in review after 0.17.0. A small
database upgrade runs at startup. See [Calendar](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/CALENDAR.md)
and [Upgrading](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/UPGRADING.md#0171-calendar-sync-fixes).

### Fixed

- **An unreadable event no longer deletes its local copy.** When a calendar
  server sends an event UniHub cannot parse, the last readable version stays,
  with its ToDo state and subtasks. The sync status says how many entries could
  not be read, and the next sync tries them again, also for unreadable copies
  0.17.0 had already stored. Before, the event and its ToDo state were removed
  and the sync reported success.
- **Turning off a mail account's calendar respects the Calendar module.** The
  Calendar section's requests are refused while the Calendar module is off or a
  calendar restore runs, so they can no longer delete calendar data then.
- **Events from before 0.17 are not deleted or moved only locally.** Until the
  first sync has replaced them, deleting or moving one is refused with "This
  event is still being synced", as editing already was. Before, the event was
  removed in UniHub only and came back with the next sync.
- **A calendar account added on its own is not taken over by a mail account.**
  Only calendars that belonged to a mail account (from 0.16 or earlier, or
  linked before a backup) are linked by address when the mail account's
  settings are opened. Before, any calendar account with the same address was
  linked, so turning off or disconnecting the mail account also affected it.
  The startup upgrade marks the calendar accounts 0.17.0 linked, so a backup
  taken right after upgrading still links them again when restored. For one
  restored from a 0.17.0 backup, turn the calendar on in the mail account's
  settings: an account with the same server and login is now taken over with
  its events and ToDo state instead of being replaced.

## 0.17.0

Calendars now sync both ways with the login you already use for mail. UniHub
needs no OAuth app, API key or other setup on the server.
See [Calendar](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/CALENDAR.md)
and [Upgrading](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/UPGRADING.md#0170-calendar-sync).

### Added

- **Calendar settings on the mail account.** The edit dialog of a mail account
  has a Calendar section: turn it on or off, see the status, the last sync, the
  server that was found and the synced calendars, sync now, or enter a
  different address. Turning it off removes the imported calendars and events
  from UniHub; nothing changes on the server.
- **Finds the calendar server by itself.** From the email address and IMAP
  server, UniHub tries built-in providers (iCloud, Fastmail, Yahoo,
  mailbox.org, Posteo), DNS SRV records and `/.well-known/caldav`. This covers
  Stalwart, Nextcloud, Radicale, Baïkal, SOGo, mailcow and other CalDAV
  servers that publish it; otherwise enter the address once. New mail accounts
  try this by default.
- **Real sync.** Every account syncs every 15 minutes and on demand. Only
  changed events are downloaded. Recurring events, exceptions, time zones and
  event reminders are supported. New events from the server send a
  notification, and open pages update live.
- **Changes go back to the server.** Creating, editing, deleting and moving
  events in a CalDAV calendar writes them to the server. For repeating events
  you choose this event or all events. An event changed elsewhere in the
  meantime is never overwritten: UniHub refreshes it and asks you to try again.
- **Subscriptions.** Any ICS or webcal address can be added as a read-only
  calendar. This is how Gmail, Outlook and Exchange calendars appear: paste the
  calendar's secret (Google) or published (Outlook) ICS link.
- **Calendar page.** Add CalDAV accounts and subscriptions directly; each
  account shows its sync status, with sync now, pause and resume. Read-only
  calendars and events are marked as such.

### Changed

- Calendars imported by earlier versions start syncing; their first sync
  replaces the imported events, so their ToDo status starts empty.
- Synced calendars start with auto-ToDo off.

### Known limitations

- Google and Microsoft calendars are read-only; their two-way APIs need OAuth.
  Exchange Web Services is not supported.
- Attendees and RSVP are not synced.
- Changing the time of a whole repeating series resets the ToDo status and
  subtasks of its events.
- A color set on a single synced event is replaced by the calendar color.

## 0.16.0

**Breaking: UniHub now runs on MariaDB instead of MySQL, and there is no in-place
upgrade.** 0.16.0 is for new installations. An existing 0.15.x installation that
pulls 0.16.0 stops at startup with a message and leaves its data untouched. Pin
`ghcr.io/mrksrus/selfhost-unihub:0.15.1` to keep it running, or move to a new
installation with account backups. See
[Upgrading](https://github.com/mrksrus/selfhost-unihub/blob/main/docs/UPGRADING.md#0160-mariadb).

### Changed

- **MariaDB 11.8 LTS.** The database container is now `mariadb:11.8`
  (supported until 2030). Any MariaDB 10.11 or later works if you bring your
  own server. UniHub refuses MySQL and older MariaDB versions at startup,
  before it changes anything.
- **One file to install.** `docker-compose.yml` no longer mounts files from the
  repository. Download it, set the two passwords and start it; the app creates
  its database tables itself. This also works in Portainer, Dockge and similar
  tools that take only a Compose file.
- **New names in the Compose file.** The database service is `unihub-db`, its
  volume is `mariadb_data`, and the `.env` fields are `UNIHUB_DB_PASSWORD` and
  `UNIHUB_DB_ROOT_PASSWORD`. The MySQL configuration file
  `docker/mysql/conf/custom.cnf` is gone; its settings are now options of the
  database service.
- **Health check.** The database uses MariaDB's own `healthcheck.sh`, and the
  app container starts only once the database reports ready.

## 0.15.1

### Fixed

- **Notifications stopped after 3 weeks.** A sign-in lasted 21 days from
  sign-in, however often UniHub was used. When it ended, that device's
  notifications stopped without any sign. Now:
  - A sign-in lasts 21 days from the last time UniHub was used on that device,
    so opening the app now and then keeps it signed in.
  - When an unused device has 2 days left, it gets a "Notifications will stop
    soon" notification.
  - After signing in again, notifications on that device turn back on by
    themselves if they were on before. This also happens when the browser's
    push service replaced the subscription.
- **Pushes are never dropped silently.** A push the device cannot show (for
  example for an account that is not signed in there) now shows a generic
  "You have a new notification" notice without content. Some browsers revoke
  subscriptions that receive pushes without a notification.
- **Install card appeared too often.** It now has **Install**, **Later** and
  **No**. Later asks again after a day, and so does cancelling the browser's
  install dialog. No stops asking in that browser. A card that is ignored
  appears at most once a day.

### Changed

- **Notification status per device.** Settings → Notifications shows the last
  notification delivered to this device, any unresolved delivery problem, and
  until when the device stays signed in. The text about how often mail is
  checked was wrong (it said every 10 minutes) and was removed.

### After updating

Reload UniHub, or accept the update prompt, so the new service worker is used.
Devices that were already signed out need to sign in once. See
[Upgrading](docs/UPGRADING.md#0151-sliding-sessions).

## 0.15.0

### Changed

- **Today page.** The Dashboard is now a short Today page with three cards:
  agenda, tasks and unread mail. The count tiles and the search hint are gone.
  It is called Today in the sidebar, on More, in the command palette and in the
  start page setting. The address stays `/dashboard`.
- **Sort now works on Sync accounts.** Settings → Mail → Sender rules → **Sort
  now** used to skip Sync accounts. It now moves matching inbox mail on every
  account. On a Sync account each move is also queued for the mail server, the
  same way as moving a message by hand. A message is skipped when its target
  folder has no folder on that account's server, or when it was moved while
  sorting ran. The result says how many messages moved, how many will also move
  on the server, and how many were skipped.
- **Shorter texts.** The More page is a plain list of links. Settings → Modules,
  Offline reading and Sender rules have shorter descriptions. The Mail settings
  card is now called Sender rules.

### Fixed

- **Large downloads.** Backup, recording and attachment downloads no longer go
  through the app's service worker, which could cut them off (seen in Brave at
  about 100 MB). Downloads now send `ETag` and `Last-Modified` and honour
  `If-Range`, so a browser can resume an interrupted download. Recordings and
  attachments are streamed by nginx without buffering, like backups already were.

### After updating

Reload UniHub, or accept the update prompt, so the browser installs the new
service worker. Until then downloads still go through the old one. See
[Upgrading](docs/UPGRADING.md#0150-downloads-and-sort-now).

## 0.14.0

**This release permanently deletes all Notes.** Export any note you want to keep
before updating (open the note and use **Download Markdown**, or keep a 0.13.x
backup that includes Notes). Database upgrade 11 removes them on first start.

### Removed

- **Notes.** The Notes page, its API, search results, command palette entries and
  backup section are gone. Database upgrade 11 drops the `notes`,
  `note_revisions`, `note_attachments` and `note_links` tables and deletes the
  attachment files under `/app/uploads/notes`. If that folder cannot be deleted
  (for example because it is a separate mount), UniHub logs a warning and starts
  normally; delete the folder by hand.
- A Notes start page falls back to the default start page.
- Older backups that contain Notes still import. Notes are skipped with a
  warning and everything else is restored.

### New

- **Module order.** Settings → Modules has up and down buttons for each module.
  The sidebar, the mobile bar and the More page follow this order. The mobile
  bar shows the first four pages (Calendar and ToDo count as two); the rest are
  on More. The order is saved per user and included in settings backups.

### Changed

- The default mobile bar is now Mail, Calendar, ToDo and Contacts. Recordings
  moved to More. Move Recordings up in Settings → Modules to bring it back.

### After updating

Check the log for `[DB] Could not remove old note attachments` and delete the
named folder if it appears. See [Upgrading](docs/UPGRADING.md#0140-notes-removed).

## 0.13.3

### Fixes

- **Marking mail read no longer fails for messages without a server link.** In
  a Sync account, UniHub's own copy of sent mail and mail kept from before the
  account used Sync are not linked to a server message. Changing such a message
  failed with "Sync this account before changing this message on the provider",
  and a bulk action that included one (for example marking all unread mail
  read) failed for every selected message. Read, star, move and delete on these
  messages now change only UniHub, and the rest of the selection is sent to the
  server as usual.
- **Extra local copies are cleaned up.** When such a local copy is the same
  message as one downloaded from the server (same Message-ID header, sender and
  subject, dated within a day), Sync removes the local copy and keeps the
  downloaded one, after the account's Sync confirmation. Local copies without
  a downloaded twin are kept. The mode-switch preview counts them.
- A message whose server link is damaged now says so, with the number of
  affected messages, instead of asking you to sync the account.

## 0.13.2

### Fixes

- **A large message no longer blocks every message behind it.** A message had
  30 seconds to download in full, which large Gmail messages often missed;
  since contents download newest first, the same message was tried again in
  every job and the messages behind it stayed at "Loading message". A message
  now has up to 5 minutes, and a download that stops sending data is still cut
  off after 30 seconds. A message that misses the deadline is set aside so the
  rest continue; **Sync now** tries it again.
- **Messages up to 50 MiB are downloaded** (previously 32 MiB), the largest
  message Gmail accepts.

## 0.13.1

### Fixes

- **Messages no longer stay at "Loading message" on large accounts.** Message
  contents were downloaded one at a time at the lowest priority, behind
  read/star and presence checks that on large Gmail accounts run almost
  continuously, so thousands of messages could wait for days. Contents now
  download in batches of up to 25, newest first, ahead of those background
  checks. Messages whose download stopped after an error resume within five
  minutes instead of only when new mail arrives.

## 0.13.0

Read the [upgrade notes](docs/UPGRADING.md#0130-sync-follows-the-server) first:
existing Sync accounts remove nothing until you confirm them.

### Improvements

- **Download and Sync are two distinct mail modes.** Download keeps importing
  and archiving as before and never changes the server. Sync now behaves like a
  full mail client with the server as the source of truth: mail deleted on the
  server is removed from UniHub together with its stored files, moves and
  read/star changes made elsewhere are followed, and your own read, star, move
  and delete still go to the server (delete moves to Trash).
- **Retention windows for Sync accounts.** Choose how much mail UniHub keeps
  (2 weeks, 1, 3, 6 or 12 months, or all) and, separately, how long Trash and
  Spam are kept (default 30 days). Older messages, by the date the server
  received them, are not downloaded and existing local copies are removed; they
  stay on the server.
- **Gmail messages exist once.** In Sync mode a Gmail message is one item whose
  labels are the folders it appears in. Copies stored per label by earlier
  versions are merged by Gmail's message id (never by header or content), with
  read and star taken from Gmail. All Mail is synced as a label, so archived
  mail stays; a message is removed only when it is gone from every label and
  All Mail.
- **The account settings explain both modes** and show, before saving, how many
  local emails a change would remove (not on the server, outside the windows,
  duplicate Gmail copies). Switching to Sync asks you to type the account's
  address and offers a backup of just that account's mail first.
- **Upgrade safety gate.** Accounts that were already in Sync mode keep all
  local mail after upgrading. The mail view and sync panel show how many local
  emails confirming would remove; nothing is removed until you confirm with the
  account address. The removal then runs in the background in small batches.
- **Gmail All Mail warning.** When Gmail's All Mail is hidden from IMAP, UniHub
  keeps mail that disappears from every label (it may only be archived), files
  it in Archive, and asks you to enable "Show in IMAP" for All Mail.
- **Per-account mail backup.** A backup job can now export a single mail
  account (its mail, files and sync evidence); it is listed, downloaded and
  restored like any other backup.

### Changes

- Switching from Sync to Download deletes nothing; it stops sending changes to
  the server.
- Restoring a backup leaves Sync accounts unconfirmed, so restored local copies
  are not removed until you confirm again.

## 0.12.1

### Fixes

- **Gmail sync no longer stalls after updating to 0.12.0.** The new IMAP library
  reads Gmail's stable message id, which the old one never did. Mail imported
  before 0.12.0 was stored as one local copy per Gmail label, so the same id
  appeared on several copies and every sync window containing such a message
  failed with "Gmail identity belongs to another local item", leaving the Gmail
  queue to back up. Such copies now keep their own entry, as before 0.12.0, and
  the conflict is recorded for review instead of failing the sync. Nothing is
  merged or deleted.
- **Failed mail jobs are logged.** Each failed sync job now writes one
  `[MAIL JOB] <kind> failed for account <id>: <reason>` line to the container
  log (no addresses or mail content). Before, failures were only visible in the
  database.

## 0.12.0

### Improvements

- **Mail sync and server-change status update live.** The app now receives
  sync progress, provider change outcomes and new-mail notices over a
  Server-Sent Events stream (`/api/events`) instead of asking the server every
  few seconds. Status changes appear within about a second, and an idle app
  sends far fewer requests. If the stream is unavailable (for example behind a
  proxy that buffers responses), the app falls back to the previous polling.
  A custom reverse proxy in front of UniHub should not buffer `/api/events`;
  see [architecture](docs/ARCHITECTURE.md#live-status-events).

- **New IMAP library.** Mail now talks to IMAP servers through the maintained
  [ImapFlow](https://imapflow.com/) library instead of `imap-simple`/`node-imap`,
  which were no longer maintained. Sync, read/star/move writebacks, folder
  listing and creation, the connection test and optional server deletion behave
  as before: moves still require native IMAP MOVE (never COPY plus delete),
  conditional flag changes still respect concurrent server changes, and
  certificate checks, the trusted-host policy and confirmed self-signed
  certificates apply unchanged. Small visible differences: the account
  connection test opens INBOX read-only, a newly created remote folder is also
  subscribed (and an already existing one counts as present instead of
  failing), and connection-test error details may be worded differently.
  Server deletion now has the same per-command time limit as sync.

- **New mail arrives within seconds.** For each mail account with background
  sync on, UniHub now keeps one read-only IMAP IDLE connection to INBOX, so the
  server announces new mail and UniHub imports it right away instead of
  checking every 30 seconds. In Sync mode, read/star changes and deletions
  made on other devices also prompt the regular flag and deletion checks
  (which still run at most every 15 minutes). While IDLE works for an
  account, the regular INBOX check runs only every 5 minutes as a safety net;
  servers without IDLE keep the 30-second check. A rejected login stops IDLE for
  that account until its settings change. Up to 50 accounts use IDLE at once
  (`UNIHUB_MAIL_IDLE_MAX_SESSIONS`, `0` turns it off). See
  [mail sync](docs/MAIL_SYNC.md#imap-idle-for-inbox).

### Removed

- **The Games module is gone.** Its page, navigation entries, module setting and
  `/api/games` endpoints were removed. Saved module settings that still mention
  Games are ignored, so nothing else changes for existing accounts. Saved Tetris
  scores stay in the database but are no longer used or included in new
  backups; older backups that contain them still import, with a warning that the
  scores were skipped. Game progress saved only in the browser is no longer read.
  See [upgrading](docs/UPGRADING.md#0120-games-removed).

## 0.11.1

### Security

- **The API no longer runs as root in the container.** The Node API runs as the
  `unihub` user (uid/gid 10001) without capabilities; Nginx is unchanged. The
  first start after updating hands `/app/uploads` over to that user. If you
  bind-mount uploads from the host, it must be writable by uid 10001. See
  [upgrading](docs/UPGRADING.md#0111-non-root-api).

### Fixes

- **Retried mail actions no longer fail on a database deadlock.** Two identical
  requests with the same `Idempotency-Key` (for example a move or read change
  resent after a slow response) could deadlock and one of them failed. The
  second request now waits and returns the first one's result.
- **Correct due times on MySQL servers not set to UTC.** The API now switches
  every database connection to UTC. Before, a MySQL server with a different
  default time zone shifted scheduled work, expiries and timestamps by hours.

### Maintenance

- Removed the retired pre-0.11 mail sync code and other unused mail helpers.
- Mail has one job runner. Read/star/move changes now run on the same durable
  scheduler as sync instead of a separate in-process queue. One worker slot is
  kept free for these changes, so a click starts right away even while other
  accounts are syncing long folders.
- Split the three largest API files (mail service, mail routes, backup service)
  into smaller modules by area. No behavior change.
- Upgraded pre-0.9.23 installations now get the same calendar colour default as
  fresh installs (migration 9).
- `docker/mysql/init/01-schema.sql` is generated from the app's own upgrades
  (`scripts/local-mysql.sh schema-dump`) and checked by a MySQL test; the legacy
  baseline upgrade is frozen and every schema change is a numbered migration.
- Frontend: strict TypeScript, and unused pages, UI components and 18 packages
  removed.
- Development: an on-demand local MySQL 8.4 (`scripts/local-mysql.sh`, nothing runs
  at boot) and deterministic sample data (`npm run db:dev`). See
  [development](docs/DEVELOPMENT.md#local-mysql-and-sample-data).
- Release notes are collected in this changelog.

## 0.11.0

*Calmer mail sync and a stable baseline*

0.11.0 finishes the durable mail engine that shipped as a preview in
[0.10.13](docs/RELEASE_0.10.13.md). It fixes the queues that stopped draining on real
Gmail, iCloud and self-hosted accounts, moves sync status out of the way, and
cleans up the UI and code that later work builds on.

**Back up MySQL and uploads before updating.** No new migration is required
compared with 0.10.13; updating from 0.10.12 or older runs the 0.10.13
migrations. See [upgrading](docs/UPGRADING.md).

### Mail sync fixes

- **Queues no longer starve.** One busy account's backlog could fill the
  scheduler's candidate window and stop every other account from syncing. Only
  accounts that can run now are considered.
- **Database deadlocks are retried.** Lock conflicts between the scheduler and
  the due-work pass were aborting whole passes and failing sync jobs. Deadlocked
  transactions now run again, and the due-work pass skips a contended row
  instead of stopping.
- **Gmail sync no longer fails on duplicate system folders.** A second mailbox
  that looks like a system folder (for example a label "Sent" next to
  `[Gmail]/Sent Mail`) becomes its own folder instead of failing every sync.
- **iCloud sync no longer fails on out-of-spec mod-sequences.** An invalid
  `HIGHESTMODSEQ`/`MODSEQ` is treated as "no CONDSTORE" for that mailbox.
- **A failing change no longer blocks the others.** It is counted, backs off,
  ends in "needs attention" after 8 attempts, and its reason is written to the
  server log (`[MAIL OPERATION]`, never to the database or UI).
- **Accept server state.** A sent move whose result cannot be proven can now be
  resolved from the sync panel: UniHub stops tracking it, sends nothing to the
  provider and syncs the account again.
- Finished mail jobs are pruned after 7 days, and lease recovery runs every
  15 seconds instead of on every scheduler poll.

### Interface

- **Sync status lives in the sync button.** The pending-changes sentence and the
  per-account rows above the mail list are gone. The toolbar sync button shows a
  spinner while syncing (✕ on hover on desktop), a badge with the number of
  changes waiting for the server, and an amber dot when something needs you. It
  opens a sync panel (popover on desktop, bottom sheet on phones) with each
  account's status, Cancel / Sync now, the waiting changes with Retry, Discard
  and Accept server state, and a Background sync switch.
- The only inline notice above the list is one line when changes need your
  decision: "N changes need your attention · Review".
- Consistent loading, empty and error-with-retry states on Contacts, Calendar,
  Todo, Recordings, Music, Notes, Dashboard, Admin users and Settings. Failed
  loads no longer look like empty lists, Save preferences is disabled until
  preferences have loaded, and 2FA status errors no longer offer "Set up 2FA".
- One toast system (the unused `sonner` toaster was removed).

### Under the hood

- `MailPage.tsx` is split into focused components and hooks.
- New real-MySQL integration tests cover job pruning, the claim filter, the
  due-work back-off, Accept server state, mailbox epoch changes and deadlock
  retry.
- Flaky frontend tests were fixed.

### Not verified before release

- The new interface was not reviewed in a browser before publishing (desktop and
  phone, dark and light). Please report anything that looks off.
- Provider behaviour was fixed from live diagnostics; confirm on your accounts
  that the change count goes down after updating. If one change keeps failing,
  `docker logs unihub 2>&1 | grep "MAIL OPERATION"` shows why.

### Compatibility and limits

- Native IMAP MOVE is required for provider moves.
- CONDSTORE is provider-dependent. Without it (including iCloud mailboxes with
  invalid mod-sequences), a change made by another client between UniHub's read
  and write cannot be detected atomically.
- Backups use data schema 4, which 0.10.12 and older cannot read.

## 0.10.13

*Durable mail engine preview*

This release ships the new durable mail engine planned for 0.11.0, plus review
fixes. 0.11.0 follows once the UI and stability work in
[the roadmap](docs/ROADMAP_0.11.0.md) (P2) is done. The engine itself is described in
[the 0.11.0 notes](docs/RELEASE_0.11.0.md).

**Back up MySQL and uploads before updating.** Database migrations run on
startup and cannot be undone by switching back to an older image. Backups made by
this version use data schema 4, which 0.10.12 and older cannot read.

### Changed

- Mail changes (read, star, move) are durable operations with explicit
  accepted / pending / confirmed / needs-attention states. A move that may have
  reached the provider is never sent twice.
- Mail sync runs as bounded, resumable jobs per folder and stream instead of one
  long scan per account.
- One IMAP session per account is reused between jobs, bulk changes run in
  batches of up to 50 on one connection, and the periodic wake-up only follows
  INBOX every 30 seconds. Full folder discovery runs at most every 5 minutes.
- The bundled `docker-compose.yml` uses MySQL 8.4 LTS. Switch the database image
  as a separate step after the application update; see [upgrading](docs/UPGRADING.md).
  Comments in the file list the image tag and pull policy options.

### Fixed

- Stuck operations: every state has a working Retry or Discard, and the due-work
  pass backs off per operation (15 s up to 1 h) instead of retrying every second.
- The Mail background setting is respected and no longer cleared by a single
  foreground action.
- Follow-up syncs after a change are no longer treated as manual refreshes.
- Operator canary holds can only be released with `mail-rollout.js release`.

### Known limits

- A move that was sent but whose outcome cannot be proven stays in
  needs-attention and cannot be discarded yet.
- Native IMAP MOVE is required for provider moves.

## 0.10.12

*Working provider writes and independent mail jobs*

### Fixed

- Correct conditional IMAP flag commands. The pinned `imap@0.8.19` library
  omitted the parentheses around `UNCHANGEDSINCE`, causing real servers to reject
  read/star updates. A narrow, version-checked protocol adapter sends the correct
  single-UID flag delta and treats tagged `MODIFIED` responses as conflicts. It
  does not remove conflict checks or replace all of a message's flags.
- Mail sync is queued per account instead of treating any account's active sync
  as completion for everyone else. The API acknowledges acceptance promptly;
  owner-scoped status reports queued/running/progress/finished/error/cancelled
  states. At most two complete account syncs run concurrently.
- Read/star/move intents are accepted in a short database transaction rather
  than waiting for an account's entire provider scan. Provider commands remain
  serialized per account. Opposite flag intents are protected from stale worker
  completions; bulk acceptance retains all-or-nothing validation.
- An independent due-work pass runs at startup and every 30 seconds. Both direct
  and scheduled writebacks share a four-connection bound. Accounts waiting for
  sync do not consume independent provider-worker slots.
- Long syncs service accepted provider changes at safe checkpoints. A move
  invalidates and restarts the snapshot instead of applying stale location data;
  flags are read again before committing confirmed metadata.
- Verified, unambiguous new messages are imported during the scan, so later
  inventory churn does not discard their progress. Adjacent body reads reuse
  the selected folder; a bounded cache avoids duplicate reads where safe.
- The browser no longer says “Sync complete” for a queued or already-running
  request. Progress and cancellation are account-scoped. Other messages, views
  and accounts remain usable while a request/provider job is active.
- Background jobs are discovered without a reload; status polling recovers from
  temporary errors. Mail lists refresh during progressing imports at a bounded
  cadence without repeatedly refreshing the open reader or all other queries.
- Bulk actions deduplicate matching requests, preserve newer flag edits, and
  distinguish provider-pending acceptance from an actual failure.

### Safety and limits

No queue reset, account-mode change, historical flag upload, new schema migration,
volume, secret, or Compose change is required relative to 0.10.11. Existing
**pending** user intents can resume through the due worker. Failed/conflicting
operations still need review; uncertain provider moves are not blindly replayed.

Network confirmation is necessarily asynchronous: immediate UI feedback means
an intent was accepted, not that a disconnected provider has already applied it.
Busy job pools show queued work instead of pretending it completed. Reconciliation
of location/missing state is deliberately deferred if a complete consistent
inventory cannot be established; verified new imports remain saved. A continually
changing mailbox can therefore still report a reconciliation error.

The protocol adapter intentionally fails closed if its pinned IMAP dependency
changes. Dependency upgrades must rerun the actual-wire regression tests and
review the adapter. Providers without safe IMAP MOVE retain the existing safe
failure behavior; there is no unsafe COPY/EXPUNGE fallback.

### Validation and reproducibility

Before publication, **124 frontend tests** passed, along with TypeScript and lint
(zero errors; three existing unrelated Fast Refresh warnings). The API release
gate passed **394 tests with zero skips** against disposable MySQL 8 and Node 24.
The production Dockerfile also built successfully and reported version 0.10.12.
The publication workflow additionally requires container smoke checks before
pushing the tested image.

The IMAP regressions use the installed library over a local protocol peer, rather
than only mocking `addFlagsSince`/`delFlagsSince` method calls.

The opt-in [live mail acceptance test](docs/LIVE_MAIL_TESTING.md) uses normal public
API authentication/actions plus independent IMAP readback. It tests delivery,
incoming sync/content, prompt actions, rapid reversals, incoming external-client
changes, folder creation and moves with exact body preservation. A pending UI
flag or successful HTTP response alone cannot pass the test. Use a dedicated test
mailbox; this is not automatically run against an operator's personal messages.

A passing test on one provider is not a guarantee for all providers or networks.
Account backup/import/restore remain ALPHA.

### Updating

Keep a consistent database/uploads/configuration backup and existing encryption
keys. Follow [Upgrading](docs/UPGRADING.md) for older installations. Refresh the browser
or PWA after installing the new image so its UI and API contract match.

## 0.10.11

*Correct mail flags and responsive interactions*

### Fixed

- Mail list, detail and draft responses now explicitly decode database flags.
  MySQL can return computed flags as strings: JavaScript previously interpreted
  `"0"` as true, making unstarred or unread messages appear starred/read even
  though the Starred folder and stored flags were correct.
- Read and star actions keep list/detail caches consistent during a slow request,
  block duplicate submissions, preserve newer edits across stale detail responses,
  and roll back only the failed flag without undoing a concurrent successful edit.
- Accepted queued changes remain visible until provider settlement; pending UI
  distinguishes saving the request from waiting for the mail provider. An unstarred
  message leaves the Starred list without losing its open reader.
- Failed bulk flag actions show an error. A rejected bulk read no longer looks
  applied, even if the subsequent list refresh also fails.
- Provider-writeback polling no longer invalidates itself after every poll.
- A busy account rejects competing mutations/retries immediately with HTTP 409
  before queuing a write. No delayed action is applied after that rejection.
- IMAP has a 60-second socket inactivity timeout and 120-second per-command
  deadline, rather than a whole-import deadline. Cancellation closes stalled
  transport; account locks are retained through cleanup and durable outcome
  handling so another writer cannot race an uncertain provider result.

### Behavior and limits

This does not rewrite stored mail flags, change account modes, shorten successful
large imports to two minutes, or upload historical local flags. The provider stays
authoritative in Sync mode. A busy-account error means nothing was changed: retry
when syncing or the other operation finishes. This release does not permit
simultaneous provider mutations on the same account. Connection/authentication
cancellation can still await its handshake/socket timeout; arbitrary database
stalls are not covered by the IMAP command deadline.

### Validation

Before publication, the full frontend suite passed **113 tests**; TypeScript and
lint passed (three existing unrelated Fast Refresh warnings). The complete API
release gate passed **372 tests with no skips** using disposable MySQL 8 and
Node 24 containers on an isolated network, without production data or mounts.
Coverage includes MySQL string-valued flags, pending/confirmed state, rollback,
filters/counts, ownership isolation, stalled IMAP cancellation and slow UI actions.

The release workflow additionally requires frontend checks, the zero-skip MySQL
API gate, production image build, and container startup/authentication/recording/
backup smoke checks before publishing the tested image. Provider-write tests use
simulated mail servers; no live mailbox mutation was used as a release test.

### Updating

Keep existing volumes, settings and encryption keys. No new schema migration or
Compose change is required relative to 0.10.10. Earlier installations still need
the [upgrade guide](docs/UPGRADING.md). Retain a consistent database/uploads/config
backup, then refresh the browser/PWA after updating the container.

Account backup, import and restore remain ALPHA.

## 0.10.10

*Immediate mail read state and working retries*

Read/unread actions update the visible mail list immediately. In Sync mode,
accepted read and star changes stay visible while provider confirmation is
pending, including after a page reload. Message details, filters, unread counts
and account/folder badges use the same pending state. Mail shows a pending label;
failed or conflicting requests fall back to the last confirmed state.

The provider remains authoritative. UniHub sends the targeted IMAP flag request
and reads it back before updating confirmed storage. A full mailbox download is
not required to confirm a flag change, although an active account sync can delay
the write behind its account lock. This release does not change sync scheduling.

The Retry button for failed provider changes now reaches the parameterized API
handler instead of returning 404.

### Why the previous image workflow failed

The workflow for commit `2781d72` stopped in the API test step, before Docker
construction or publication. The mail-filing test distinguished list and detail
queries by looking for `SELECT *`. The pending-state query uses `SELECT emails.*`
and computed flags, so the mock incorrectly applied list-filter assertions to a
detail request. The real MySQL pending-state integration test passed in that run.

The fixture now distinguishes the request by its owner-scoped ID lookup and
returns the computed flag fields. It checks successful responses and flag values
alongside the existing provider-identity assertions. The release workflow runs
the full API suite with disposable MySQL 8 and no skipped checks, frontend tests,
lint/typecheck/build, and container startup/auth/recording smoke checks before
publishing the tested image.

### Updating

Keep existing volumes, configuration and encryption keys. No new migration or
Docker/YAML change is required relative to 0.10.9. Earlier installations must
still follow the [upgrade guide](docs/UPGRADING.md). Refresh the browser/PWA after
updating the container.

Provider tests use simulated mail-server responses; this release has not been
verified against a live mailbox. Account backup, import and restore remain ALPHA.

## 0.10.9

*Two-way mail updates*

Sync mode now sends new read/unread changes, stars and folder moves from UniHub
back to the email provider. Moving mail to Trash uses the provider's mapped Trash
folder. Changes made at the provider continue to flow into UniHub.

Only new explicit actions are sent. Upgrading does not upload historical local
differences. Download mode and retained local-only messages keep their existing
behavior. Pending or failed provider changes are visible in the mail UI.

### Interrupted updates and conflicts

Commands survive an app restart. UniHub checks the provider before at most one
safe automatic retry. It preserves provider state when an interrupted flag update
cannot be reconciled safely. Flag changes use conditional writes where supported;
servers without CONDSTORE retain a small race between checking and writing.
Uncertain moves are never blindly repeated. Moves require native IMAP MOVE and
an existing mapped folder on the same account.

This release does not add draft mirroring, remote folder rename/deletion,
permanent server deletion, cross-account transfers or browser-offline editing.
Existing SMTP sending is unchanged. See [mail modes](docs/MAIL_MODES.md) for details.

### Updating an existing installation

Keep existing volumes, configuration and encryption keys. Migration 5 adds the
outgoing-command table without rewriting existing messages or changing account
modes. No new Docker/YAML changes are required relative to 0.10.8. Installations
older than 0.10.8 must still apply its Nginx capability correction; see
[the upgrade guide](docs/UPGRADING.md). An image downgrade does not undo migrations.

**Account backup, import and restore remain ALPHA.** Keep independent, consistent
backups of MySQL, uploads, configuration and secrets. Outgoing commands are
excluded from account archives; restoring mail clears destination commands so
old actions cannot be replayed against a provider.

### Verification

Focused protocol and UI checks passed, including durable-command tests on MySQL.
All 131 recovery checks passed with no skipped checks, including historical
upgrades and production export/restore. TypeScript and the production build
passed. Mail-server responses were simulated; this release has not been tested
against the maintainer's live Gmail account. GitHub's image workflow additionally
runs the full API/frontend checks and container startup/auth/recording smoke test.

## 0.10.8

*Fix restricted-container Nginx startup*

The reference Compose file dropped capabilities that Nginx needs to access its
owned log/temp paths and start workers as the nginx user/group. A fresh catalog
installation exposed permission errors and a restart loop. The application image
smoke test previously used Docker's default capabilities and missed this.

The app now retains `CHOWN`, `DAC_OVERRIDE`, `NET_BIND_SERVICE`, `SETGID` and
`SETUID` while still dropping all other capabilities and keeping
`no-new-privileges`. The release smoke test now uses those same restrictions.
These permissions apply inside the container; no privileged mode or Docker socket
mount is added. The API/supervisor still run as root, as before.

### Updating an existing installation

**An image update alone does not fix saved custom-app YAML.** Update the `unihub`
service's `cap_add` list to the five capabilities above, matching the reference
Compose file. Keep `cap_drop: ALL`, `no-new-privileges`, the same volumes and keys.
The proposed TrueNAS catalog includes the corrected settings.

No new database migrations, archive format changes or data changes are introduced.
The five-minute MySQL readiness allowance is unchanged and ends when ready.

**Account backup, import and restore remain ALPHA.** Keep independent backups of
the database, uploads, configuration and secrets. Do not rely solely on account
archives before deleting mail from your email provider.

## 0.10.7

*Mark account backup and restore ALPHA*

Account backup creation, import and restore are experimental. Data Management,
export/import headings, the recovery-password dialog and the mail server-deletion
setting now say ALPHA. Installation, backup and compatibility documentation carry
the same status. These features remain available; no data is removed.

Do not rely on account archives as your only copy of important data. Keep an
independent, consistent backup of MySQL, uploads, deployment configuration and
secrets, especially before deleting messages from the email provider.

### Upgrading

This release changes UI wording, documentation and version metadata only.
There are no new database migrations, archive format changes or deployment-setting
changes. Existing 0.10.6 installations keep the same volumes, keys and credentials.
For older versions, follow [the upgrade guide](docs/UPGRADING.md).

The 0.10.6 image remains unchanged. Its release notes now also identify account
backup/import/restore as ALPHA; the visible UI labels require 0.10.7.

## 0.10.6

*Durable recovery, mail sync and privacy*

### Updating an existing installation

Direct updates from 0.10.3, 0.10.4 and 0.10.5 use the existing additive folder
migration plus a new upgrade ledger. The source mail accounts, provider UIDs,
messages and files are preserved. Completed database repairs no longer repeat
on every restart. Required upgrade failures stop startup with the failed step
rather than continuing with an incomplete schema. The MySQL wait still allows
five minutes and continues on the first successful authenticated connection.

Retain a consistent database/uploads/configuration snapshot before updating.
Changing back to an older image is not a database rollback. New schema-3 backups
cannot be read by releases that only understand schemas 1 or 2.

### Mail and navigation

Recovered mail uses the same local filing account in list, detail, sender rules,
unread counts and new offline snapshots. Original provider identity is retained.
Rules no longer file recovered messages into another account's hidden folder,
and concurrent manual filing is protected. Refresh an existing offline snapshot
to obtain the new identity metadata; missing historical snapshot fields cannot
be reconstructed offline.

Folder navigation is searchable, custom folders can collapse, and selected
account context remains visible. Virtual views cannot supply a sending/sync
account. Collapsed navigation has accessible labels, the shell uses dynamic
viewport height, and navigation respects the user's reduced-motion setting.

### Account modes and email privacy

Accounts now offer Download or Sync from email server. Existing installations stay
in Download and keep their deletion preference. Switching to Sync requires
confirmation, follows provider read/star/folder changes, and disables automatic
server deletion. Missing server messages remain as labeled local copies. Switching
back leaves deletion off until explicitly enabled again. Local UniHub changes do
not write back to the provider in this release. See [mail modes](docs/MAIL_MODES.md)
for matching, label support, cancellation and account-identity limits.

Remote images remain blocked even in original appearance. A default-on filter can
block suspected tracking pixels after other images are allowed. Re-blocking and
navigation reset are supported. Resource loading through CSS, SVG, srcset and
embedded content is removed. This can simplify sender formatting. Detection is
imperfect; explicitly loaded images still expose the requesting IP and open time.
Stored originals are unchanged. No proxy or automatic prefetching is introduced.

### Backups and imports (ALPHA)

**ALPHA: account backup, import and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of MySQL, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

Creation and restore are enabled again. Schema 3 preserves account-scoped folder
metadata, filing/Legacy state, rule overrides, translated recovery journals and
completion markers, completed transcripts and server-side Tetris scores. The UI
gets its section list from the server's shared recovery catalog. Section exports
read selected data instead of loading all mail for a contacts-only backup.

Schema-1 and schema-2 archives select their readers automatically. Older archives
cannot provide fields or bytes they never contained; warnings explain defaults.
Unknown data and incomplete schema-3 files are rejected. Conflicting folder
ownership or a merge that would make restored mail invisible fails and rolls
back. Optional deleted historical account references are reported and cleared;
live references remain required. This can reject an unsafe merge that previously
appeared successful. Use a clean destination account when scopes conflict.

Browser-only game progress, other users, sessions and deployment configuration
are not included. Uploaded archives remain retained while automatic expiry is
paused; successful restores and explicit deletion still remove their upload.
Generated backups remain until deleted. No installation Dockerfile or Compose
changes are required.

Recovery hardening also preserves separate calendar events with matching titles
and times, and separate contacts sharing an email address. Repeated imports
prefer matching content and keep distinct destination rows. Events with distinct
content retain their own subtasks and attendees. Fully indistinguishable duplicate
parents cannot provide historical identity that the archive never recorded.

Schema-3 ZIP readers now require valid SHA-256 metadata in `checksums.json`;
archives missing it are rejected. Older readers' compatibility behavior remains.
Recovery declarations are checked for section membership, file handling and parent
mappings against actual MySQL foreign keys. CI now requires database tests to run
and pass before image publication; no installation Compose change is needed.

### Optional modules, Notes and workspace layout

Settings now separates navigation visibility, feature access and supported
background work for each built-in module. Pausing keeps data and full-backup
coverage. Calendar and ToDo stay together. Settings and recovery remain available.
Queued notifications keep their attempt state while paused; already-issued network
operations may finish, and expired notifications are not replayed on resume.

Notes adds text/Markdown editing, explicit saves, text revisions, Trash, linked
notes, bounded attachments and readable Markdown downloads. Revision conflicts
preserve the editor draft rather than overwriting another device's changes. Notes
is online-only for now. Migration 4 is additive; schema-3 recovery includes all
four Notes tables and attachment bytes, including disabled Notes and trashed notes.
See [Modules and Notes](docs/MODULES.md) for limits and recovery behavior.

Wide desktop mail now shows folders, list and reader together; mobile retains its
account/folder context when returning from a message. Data Management separates
creation, existing downloads and import review, and distinguishes archive counts
from restored/skipped results. Module settings are included in new device snapshots;
refresh older snapshots to get current choices.

### Validation scope

Focused checks cover populated historical upgrades, repeated startup, actual
MySQL field coverage, current encrypted recovery, frozen historical archives,
folder conflicts, cancellation, ownership, mail consistency and navigation.
Synthetic MySQL fixtures are not a restoration of a particular live deployment.
See [Recovery contracts](docs/DATA_RECOVERY.md) for the check locations and maintenance
rules. Release publication is separate from preparing these source changes.

## 0.10.5

*Reconcile old folders against the mail server*

This release replaces the 0.10.4 “leave everything under Legacy shared” approach
with an automatic, account-by-account reconciliation. Direct upgrades from
0.10.3 are supported; installing 0.10.4 first is not required.

### What happens to existing mail

After a successful server folder listing:

1. An exact, case-sensitive local display-name match connects to that existing
   server folder. Previously saved mappings and recognized system-folder metadata
   take precedence. Local mail stays in the connected folder. No remote folders
   are created, renamed or deleted by reconciliation.
2. For local-only folders, one unique match between the message's To recipients
   and the user's configured account addresses sends that message to that
   account's local Inbox. Folder-name case differences are not guessed away.
3. Unmatched or ambiguous recipients remain in their original folders in a
   dedicated **Legacy** account view. Private-relay addresses are not guessed.
   Mail waiting for an unavailable server is also visible there.

Inbox, Sent, Drafts and Trash retain their existing behavior; drafts are excluded.
Other local-only filing folders, including Important and Archive when not linked
to a recognized server folder, are included. New provider folders are mirrored
by the existing sync logic, but reconciliation never manufactures server folders
from obsolete local names.

Legacy is a UI view, not a login or a new mail-provider account. Select messages,
choose their receiving account and destination folder, then use **Recover selected
mail**. Source account IDs and IMAP UIDs remain intact; a separate local filing
account controls where recovered mail appears. This preserves sync identity and
avoids making a message from one server look as though it originated on another.
The source account still owns its imported data. Deleting a source account is
blocked while it has mail recovered into another account, preventing accidental
loss through account deletion.

### Upgrade safeguards and limits

- Folder-list failures abort reconciliation; an INBOX fallback is never evidence
  that other folders do not exist.
- One transaction per source account records original assignments, changes local
  filing and commits a completion marker. Interrupted work rolls back. Restarts
  do not repeat completed moves or undo later manual organization.
- Existing sender rules for disconnected folders receive an account-specific
  Inbox override, preventing old rules from immediately refilling those folders.
  Editing a rule removes its migration override; new rules are unaffected.
- The database retains original folder/account assignments and the prior provider
  mappings for audit. This is **not a full backup or a one-click undo feature**.
- Bodies, attachments, message IDs, read/star flags and source IMAP identity are
  not rewritten. No provider-side email moves or deletions are issued by this
  migration. Existing optional server-deletion settings retain their behavior.

The first successful sync performs the migration, automatically on the normal
server sync interval or via Sync on a selected account. Failed/offline accounts
wait for a later successful sync. No manual SQL script is needed. Use the same
MySQL database, uploads volume and encryption keys. Dockerfile/YAML changes are
not required; the existing five-minute readiness wait is unchanged.

**Back up the database, uploads and configuration at the server level before
updating.** Application backup creation/import/restore remain disabled, as in
0.10.4. Existing completed backup downloads remain available. Do not downgrade
against the migrated database: restore the complete pre-update infrastructure
snapshot with its matching application version instead.

## 0.10.4

*Account folders and backup suspension*

### Folders

- New custom folders belong to one mail account. Select that account before
  creating a folder; creation no longer affects every connected account.
- Existing custom folders remain under a collapsible **Legacy shared** section.
  Their contents, IDs, slugs and provider mappings are preserved.
- Provider special-use markers recognize localized Sent, Drafts, Archive, Trash,
  Important and Junk folders. Existing mappings take precedence, so improved
  icons do not silently reorganize old mail.
- Account-specific folders are filtered by the selected account and labelled
  with their account in All Accounts. Mixed-account moves into an account folder
  are rejected completely. Sender rules follow the same account boundary.
- Moves remain local grouping changes. No IMAP MOVE or automatic folder deletion
  is introduced. Source account identity stays intact.

### Backups — temporarily unavailable

**Backup creation, import/validation and restore are disabled in the UI and API.**
They return HTTP 503 while the data model evolves. This also blocks old cached
clients. Existing completed backups and their recovery passwords remain
available for download. Interrupted jobs are marked failed with an explanation;
archives are retained and automatic restore-upload expiry is paused.

Use an infrastructure backup of MySQL, uploads and deployment configuration.
Contact vCard import/export and individual mail/recording downloads are unchanged.

### Updating

Update an existing 0.10.3 installation using the same database, volumes and keys.
The folder schema migration adds nullable columns; it does not reassign existing
folders or emails. The populated v0.9.23.0 upgrade regression also remains part
of verification; earlier 0.9.x variants have not all been tested individually.
No Dockerfile or YAML changes are needed. The five-minute MySQL readiness limit
is unchanged and exits immediately when the authenticated connection succeeds.
Finish any running backup/restore before updating. An older app does not
understand new folder scopes: rollback requires a matching pre-upgrade
infrastructure snapshot. See [Upgrading](docs/UPGRADING.md).

### Notifications

No notification-code change is included. Vanadium on GrapheneOS can depend on
sandboxed Google Play services for background Web Push. Notification permission
alone does not establish that delivery is configured correctly. See the
[GrapheneOS usage guide](https://grapheneos.org/usage#sandboxed-google-play) and
[Vanadium PWA discussion](https://discuss.grapheneos.org/d/7043-forum-notifications-any-way-to-enable-push).

## 0.10.3

*Backup reliability and automatic format detection*

This release fixes gaps in backup completeness and restoration. It preserves
provider-folder mappings, separate messages and files, and restored attachment
links, with automatic readers for older backups.

### Backup and restore corrections

- Include account-specific provider-folder mappings and remap both parent IDs
  with ownership checks during restore.
- Preserve distinct source messages, attachments and recordings even when their
  Message-ID, filename, size or other matching metadata repeats.
- Rewrite attachment URLs in restored email HTML to the new attachment IDs;
  preserve original EML, attachment and audio bytes.
- Read related database rows from one consistent snapshot. Reject newly created
  backups when selected files are missing, unreadable, unsupported audio, or
  change while being archived. Original files remain untouched.
- Import incomplete historical archives with warnings without clearing good
  existing file references. Skip unavailable new recordings and their links
  instead of rolling back unrelated recoverable data.
- Prevent late cancellation from invalidating a completed restore. Honor accepted
  cancellation before committing. Preserve restored files when a database commit
  acknowledgement is lost, then check the durable transaction outcome.
- Reject exports exceeding the import upload limit rather than offering a file
  the application cannot restore.

### Upgrade and compatibility

**Existing 0.10.x installations can update in place with the same database,
uploads and keys. No database migration, folder reorganization, Dockerfile or
Compose change is introduced.** Existing live data is not rewritten by this
update. The five-minute maximum MySQL readiness wait still ends immediately
when an authenticated connection succeeds.

**New backups use data schema 2. UniHub 0.10.3 automatically imports schemas 1
and 2, but 0.10.2 and earlier cannot import new schema-2 backups.** Keep a
pre-update archive or consistent database/uploads/configuration backup if
recovery onto an older release may be necessary. ZIP packaging and the encrypted
container remain version 1. The manifest identifies the data version and producer;
unknown future versions are rejected before import.

Schema-1 archives omitted provider-folder mappings. Their local folders and
email account/source-folder identities remain importable, but mappings absent
from the archive cannot be reconstructed; existing destination mappings stay
unchanged. Folder behavior in the application is unchanged by this release.

The tested older upgrade/export baseline is **0.9.23.0**, not every historical
0.9.x release. An account restore merges one user's data; it is not a full server
rollback. See [Upgrading](docs/UPGRADING.md) and [Backup and Restore](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md).

A single uploaded archive remains limited to **3900 MiB** (about 3.81 GiB),
including encryption overhead. ZIP64 and automatic section splitting are not
implemented. Export smaller sections where possible, and retain consistent
MySQL/uploads backups for larger datasets. Missing historical file bytes cannot
be recovered from an archive that never included them.

### Validation

The backup changes passed 247 API tests with no skips, 73 frontend tests, lint,
type checking, production/image builds and container checks before release
preparation. CI reruns the checks for the release commits.

Tests exercise production export/restore jobs against disposable MySQL, every
supported data section, repeated conflict modes, different deployment keys,
duplicate metadata, missing/corrupt files and commit/cancellation failures.
Frozen plain and encrypted archives were generated by the actual 0.9.23.0
exporter. A running-container HTTP test creates, downloads, uploads, unlocks and
restores an encrypted backup, checks contact content and exact WAV bytes, and
verifies user isolation. These synthetic tests do not constitute a restore of
any particular live installation.

## 0.10.2

This release corrects backup ownership, outbound network validation, login and
two-factor authentication, and request/service failure handling. It also reduces
recording overhead and limits simultaneous audio conversion on older hardware.

### Security corrections

- **Backup ownership:** newly restored objects receive fresh IDs unless matched
  to existing data owned by the restoring user. Updates always include the owner;
  linked records are remapped and checked. A restore cannot overwrite another
  user's data by supplying its IDs. Keep existing, Replace and Keep both remain
  supported. Unexpected foreign or inconsistent relationships reject the restore.
- **Mail and calendar connections:** DNS is checked immediately before each
  connection, including background workers. Connections use the checked address
  while preserving the original hostname for TLS certificate verification.
  DNS failures and private/special-use address tricks fail closed. The existing
  administrator-controlled `TRUSTED_MAIL_HOSTS` exception still supports private
  mail/CalDAV servers.
- **Calendar credentials:** CalDAV requires HTTPS and validates every redirect
  and discovered URL. Credentials stay within the explicitly configured server
  origin. Responses and connection time are bounded. Restored account settings
  that fail network policy remain inactive with an explanatory warning.
- **Request handling and recovery:** malformed request addresses return a client
  error instead of escaping the request error handler. A service supervisor
  terminates the container if the API or nginx stops, allowing the existing
  Docker restart policy to recover it. Shutdown signals reach both services.
- **Login protection:** separate user and short IP attempt budgets replace the
  five-hour shared-IP lockout. Successful authentication never resets counters.
  Trusted proxies are resolved from the actual connection through a configured
  `X-Forwarded-For` chain; untrusted forwarded values are ignored. See the
  [authentication guide](docs/AUTH_ADMIN_SETTINGS.md#rate-limiting) for exact limits.
- **Two-factor login:** session creation uses the user's ID, and challenge
  consumption, recovery-code removal and session insertion are atomic. Recovery
  codes and challenges cannot be reused concurrently. Session cookies are sent
  only after commit. New JWTs include random identifiers so simultaneous logins
  cannot collide; existing sessions remain compatible.
- **Audio input:** uploads/restores identify supported audio from file signatures
  instead of trusting its supplied content type. HTML/playlists cannot be served
  as restored recordings. MP3 conversion uses an explicit supported demuxer and
  file-only input protocols.
- **Dependencies:** patched mail parsing, MySQL client and other dependencies.
  React Router moves to the patched v7 declarative router; application routes
  and deployment requirements stay the same. Dependency audits and the full
  application checks are rerun with the locked versions used for this image.

### Recording efficiency

Microphone recording remains uncompressed mono PCM WAV. Original audio remains
the normal playback source; saving a recording does not automatically convert it.
MP3 export remains optional, with a user-triggered playback fallback if the
browser cannot decode the original format.

The capture worklet batches 4,096 samples per transfer instead of sending every
128-sample render block: 32 times fewer messages for full batches, while retaining
the same PCM samples. Capture uses the microphone's reported sample rate where
available instead of forcing 44.1 kHz. Uploads read and verify 512 KiB chunks rather
than copying and hashing a complete recording in browser memory.

One MP3 conversion runs at a time, with one decoder/encoder thread, bounded queue,
15-minute conversion deadline and 500 MiB output ceiling. A busy queue asks the
user to retry. Existing cached exports remain usable; originals are retained.
This reduces avoidable overhead but does not establish that Linux microphone or
driver-related popping is resolved on every device.

### Upgrade and configuration notes

**Existing 0.10.x installations can update in place using the same database,
uploads and keys. This patch adds no database migration.** Existing data IDs and
stored audio are not rewritten. Legacy restorable ZIP and encrypted backup
formats remain supported, subject to the new ownership and media validation.

**0.9.23.0 remains the tested in-place upgrade baseline for 0.10.x.** Earlier
0.9.x and customized schemas need a rehearsal on a copy; they are not all verified.
Keep a consistent backup of MySQL, uploads and configuration before upgrading.
An image-only downgrade is not a verified rollback. See [Upgrading](docs/UPGRADING.md).

There are intentional compatibility restrictions:

- For an extra HTTPS reverse proxy, configure `UNIHUB_TRUSTED_PROXY_CIDRS` in the
  supplied Compose `.env` (runtime variable: `TRUSTED_PROXY_CIDRS`) to include the
  bundled loopback proxy and only your actual proxy addresses. See the
  [configuration example](docs/AUTH_ADMIN_SETTINGS.md#trusted-proxies). An image pull
  alone cannot add this environment variable to an existing container.
- Private mail/calendar hosts require the administrator's existing allowlist.
  Cross-origin CalDAV discovery now requires explicitly configuring the final
  server URL rather than silently forwarding credentials there.
- New audio uploads/restores accept recognized WAV, MP3, M4A/MP4 audio, Ogg, WebM,
  FLAC, AAC and AIFF files. Files merely labeled as audio are rejected. Existing
  original files remain available, but MP3 conversion requires a supported format.
- Imported records get fresh IDs when no same-owner match exists. Backups with
  missing, foreign or inconsistent parent references fail instead of linking to
  unrelated data. Invalid network settings are restored inactive with warnings.

The **300-second maximum MySQL wait** is unchanged and ends immediately after an
authenticated connection succeeds. The **360-second health startup grace** is
unchanged. The only Compose addition is explicit proxy trust configuration;
service supervision is implemented inside the image.

### Validation

Release checks include API and frontend tests, lint, TypeScript and production
build, MySQL 8 two-user restore and authentication regressions, the populated
0.9.23.0 migration/restart test, and a built-container smoke test. The container
smoke checks production authentication, file handling, audio conversion,
malformed-request handling and container exit after an essential service dies.
CI results accompany the published release.

Synthetic audio tests cover PCM sample preservation, chunk integrity, queue
limits and supported-format conversion. Actual microphone behavior and background
PWA notification delivery still require checking on the intended device.

## 0.10.1

This documentation and licensing release makes UniHub's maintenance approach,
usage terms and upgrade procedure explicit. The application features introduced
in 0.10.0 remain the same.

### Maintenance and documentation

UniHub is AI-written code maintained using OpenAI models, primarily **GPT 6
Astra**, with AI-assisted security reviews, regression tests and release checks.
The README now describes the project directly and welcomes feedback. A security
document explains the review process and private vulnerability reporting.

Documentation has been reviewed against the implementation, including mail
import transactions, streamed attachment downloads, session/cache isolation,
contacts pagination, calendar notifications, offline reading, backups and
deployment settings.

### License

Starting with **0.10.1**, project-owned code and documentation use **PolyForm
Noncommercial 1.0.0**: noncommercial use is free, and commercial use is welcome
under a separate paid written agreement. See Licensing for how to send a
commercial licence enquiry. See [Licensing](licenses/LICENSING.md).

The project is source-available. Earlier releases retain the permissions they
were supplied with; this change is prospective. Third-party components retain
their own licenses. The image now includes the project license, third-party
notices and collected frontend dependency notices under `/app/licenses`.

### Upgrading from 0.9.x

**0.9.23.0 is the tested schema baseline for an in-place upgrade to 0.10.x.**
The migration regression starts with that release's actual schema and populated
synthetic records, runs production initialization twice, and checks preservation
of users, mail/calendar data, encrypted credentials, attachment metadata and
custom folder settings. It also verifies new sync progress and encrypted VAPID
identity across restart. File contents and external mail providers are outside
that schema test.

Earlier 0.9.x versions and customized databases are not all runtime-verified.
Rehearse those upgrades on an isolated copy. Keep a consistent pre-upgrade backup
of MySQL, uploads and configuration. Preserve deployment keys and volume
mappings. **An image-only downgrade is not a verified rollback procedure.**
The [upgrade guide](docs/UPGRADING.md) includes the commands and recovery path.

Retain the **300-second maximum MySQL wait**, which ends when an authenticated
probe succeeds, and **360-second application health startup grace**. Older
Compose files with explicit values need those values updated. The first mail
sync revalidates old imports and can take longer. Device notifications and
offline reading require opt-in after the upgrade.

### Validation

Publication requires the API suite, including the populated MySQL 8 upgrade and
fresh-install checks, frontend tests, lint, TypeScript and production build,
followed by the built-container startup/authentication/file/conversion smoke
test. The container smoke also checks that licensing notices and metadata are
present. CI results are linked from the GitHub release.

Actual minimized/locked-screen PWA notification delivery still needs checking
on the intended device; browser and OS policies are not reproduced by CI.

## 0.10.0

This release adds a black, white and blue appearance, server-driven Web Push, opt-in offline reading, and a focused mail/state refactor.

### Changes

- Dark mode defaults to black backgrounds, white text and blue accents. Light/System remain available in Settings. HTML mail has a dark reading view and an explicit original-format option.
- Notifications use persistent encrypted VAPID keys, per-device subscriptions, a transactional outbox, retries and service-worker delivery. Calendar reminders survive restarts and revalidate edits/cancellations and restores. Notification links open the specific item. Enable and test notifications in Settings.
- Offline reading saves the latest 100 full non-draft emails across accounts, all contacts and calendar entries in a bounded 32 MiB snapshot. The offline view is read-only; attachments remain online. Snapshot ownership and clearing are enforced across tabs and in-flight requests.
- Private query state is isolated per signed-in user. Generic service-worker API caches are removed. Temporary network errors and confirmed session revocation are handled separately.
- Routes and games load lazily. The main production JavaScript bundle decreased from 1,061.79 kB (310.01 kB gzip) to approximately 610.92 kB (196.21 kB gzip). Service-worker precaching still downloads the offline-capable chunks during installation.
- Mail search is debounced and cancellable; stale reader responses cannot reopen or replace a later selection. Shared query invalidation refreshes lists, counts and dashboard previews.
- Backup status polling runs only for active jobs in the active tab. Contact pagination no longer silently stops at 2,000 records.
- Default folder creation preserves renamed/reordered system folders. A 1,000-message routing fixture now uses three SQL calls to load its folder/rule context instead of 11,000 repeated calls.
- Draft replacements and imported attachment metadata commit atomically. Per-folder IMAP UID/UIDVALIDITY progress preserves retryability, including new folders and incomplete imports. Attachment downloads stream from disk; request parsing preserves split UTF-8 characters and rejects invalid JSON.
- Builds now enforce TypeScript checking. Node 24 is used in both Docker stages and CI. Image publication is gated by tests and a container smoke test.

### Upgrade

**0.9.23.0 is the checked upgrade baseline.** The changes are designed for an in-place upgrade using the existing database, uploads and keys. The subsequent 0.10.1 validation adds a populated 0.9.23.0 schema migration/restart test; earlier 0.9.x versions and locally modified schemas are not all runtime-verified. Rehearse those upgrades on an isolated copy first. See the [upgrade guide](docs/UPGRADING.md) for the procedure and exact validation scope.

**Keep a matching pre-upgrade database/uploads/configuration backup. An image-only downgrade is not a verified rollback path.** Preserve the Compose project/volume mappings and encryption keys; changing them can make data appear missing or credentials unreadable.

Volumes and required environment variables remain unchanged. MySQL readiness now allows up to five minutes (300 seconds) for slower hosts, and startup continues immediately after an authenticated check succeeds. The probe uses the same driver and DATABASE_URL/MYSQL_* configuration as the API. The application image and supplied Compose health checks allow 360 seconds for startup. Update older Compose files that explicitly set a 120-second readiness budget or shorter health-check grace period; pulling the image alone cannot override an explicit Compose environment setting. Custom timing overrides remain supported.

Database migrations are additive. Keep a backup of the database and uploads before upgrading, and retain the existing ENCRYPTION_KEY: it also protects the deployment's new Web Push private key.

The first mail sync after upgrading revalidates existing imports and establishes per-folder progress, so it can take longer. Historical first imports and UIDVALIDITY resets do not send a flood of notifications. Existing calendar colors are preserved.

After upgrading over HTTPS, open Settings and enable notifications on each device. Test once with the PWA minimized. Mail discovery still follows the server's roughly ten-minute IMAP sync interval. Browser permission, OS settings and connectivity affect delivery; closed-app alarms while completely offline require native scheduling.

Enable Offline reading separately on each device, and wait for the saved timestamp. App updates prompt before reload so you can save edits first.

See [PWA notifications](docs/PWA.md), [Offline reading and appearance](docs/OFFLINE.md), and [Mail sync](docs/MAIL_SYNC.md).

### Validation

The refactor is covered by frontend state/lifecycle tests and API regression tests, including optional MySQL tests. CI uses MySQL 8 for real SQL, production schema initialization/reinitialization, stable encrypted VAPID identity and session-revocation cascades. A built-container smoke test checks Node 24, Nginx/API health, authentication/CSRF, isolated recording storage, byte/range downloads, MP3 conversion and cleanup before publication.

The black/blue sign-in layout was checked at desktop and phone widths. A real two-tab service-worker update test confirmed that the requesting tab refreshes while the other retains its unsaved input and can refresh later. Actual minimized/locked-screen delivery still needs verification on the intended phone/browser; CI does not simulate its OS policies.

## 0.9.20.0

This release replaces the previous foreground backup import flow with a durable,
encrypted backup and restore system designed for large mail archives and
long-running restores.

### Highlights

#### Encrypted, Portable Backups

- Backup encryption is enabled by default.
- Encrypted backups use the `.unihub-backup` extension.
- Each encrypted backup receives a unique recovery password.
- Recovery passwords can be revealed only once. Save the password before
  downloading the backup.
- Encrypted backups can restore mail and calendar credentials on another UniHub
  installation, even when the destination uses a different `ENCRYPTION_KEY`.
- Unencrypted `.zip` backups remain available and existing restorable UniHub ZIP
  backups are still supported.

#### Background Backup and Restore Jobs

- Backup creation, validation, and restore now continue without an open browser
  connection.
- Closing the page or hitting a reverse-proxy timeout no longer stops a running
  restore.
- Interrupted jobs are recovered after an application restart.
- Data Management now shows job status, phase, progress, start/end times, file
  size, warnings, errors, and restored counts.
- Running backup and restore jobs can be stopped before their final commit.
- Failed retained uploads can be retried without uploading the archive again.

#### Server-Retained Restore Points

- Completed backups remain available on the server until manually deleted.
- A retained backup can be validated and restored directly without downloading
  and uploading it again.
- Uploaded backup archives expire after seven days.
- Successfully restored uploaded archives are removed, while restore history is
  retained until manually deleted.
- Server-retained backups are a convenience feature, not a replacement for
  off-server backups.

#### Safer Restore Behavior

- Restore remains merge-based and does not delete unrelated existing data.
- Conflict modes support keeping existing data, replacing matching items, or
  keeping both where the schema permits it.
- Same-name local calendars merge by default.
- Existing matched accounts keep their current credentials by default.
- Database changes are restored in a transaction.
- Files are checksum-verified and cleaned up when a restore fails or is
  cancelled before commit.
- Only sections affected by an active restore become temporarily read-only.
- Mail sync and server-side mail deletion pause during a mail restore.
- Restored mail accounts always have **Delete Emails on Server disabled**.

### Backup Contents

Full backups can include:

- user display settings
- contacts
- calendar accounts, calendars, events, ToDos, attendees, and subtasks
- mail accounts, folders, sender rules, emails, raw `.eml` files, attachments,
  and mail scores
- recordings, recording files, tags, and tag links

Section backups are available for Mail, Calendar/ToDo, Contacts, Recordings, and
Settings.

User login password hashes, roles, sessions, 2FA secrets, and mail
server-deletion queue entries are not restored.

### Fixes

- Fixed `Invalid string length` failures while creating large backups.
- Added streaming and range support for large backup downloads.
- Fixed large binary backup uploads being parsed as text or JSON.
- Fixed attachment validation incorrectly reporting existing files as missing.
- Fixed restore failures caused by ISO timestamps being inserted directly into
  MySQL `DATETIME` columns.
- Fixed calendar restore parameter ordering that could cause
  `Incorrect arguments to COM_STMT_EXECUTE`.
- Improved restore compatibility for existing UniHub backup ZIP files.
- Improved cleanup of partial backup and restore files.
- Added clearer backup, validation, restore, cancellation, and recovery-password
  errors in Data Management.

### Upgrade Notes

This update requires an application redeploy/restart so the backend can create
the new backup job tables and start the background workers.

Add the following optional variable to your deployment:

```env
UNIHUB_BACKUP_MASTER_KEY=<strong-random-secret>
```

`UNIHUB_BACKUP_MASTER_KEY` protects server-retained archive keys. When it is not
set, UniHub falls back to `UNIHUB_ENCRYPTION_KEY`.

Important:

- Do not use `UNIHUB_JWT_SECRET` as the backup master key.
- Do not change or lose an existing `UNIHUB_ENCRYPTION_KEY`.
- Do not change `UNIHUB_BACKUP_MASTER_KEY` while relying on automatic restore
  for server-retained encrypted backups.
- Download important backups and store them away from the UniHub server.
- Keep each recovery password separate from its backup file.
- Back up the MySQL and uploads volumes independently for full infrastructure
  disaster recovery.

### Compatibility and Limits

- Existing restorable UniHub `.zip` backups remain accepted.
- Encrypted `.unihub-backup` files are portable using their recovery password.
- The upload request limit is 3900 MiB.
- The inner archive currently uses ZIP32. ZIP64 is not yet supported, so very
  large backups may still exceed archive size, offset, or entry-count limits.
- Only one restore is processed globally at a time.

### Documentation

See the [Backup and Restore Guide](https://github.com/mrksrus/selfhost-unihub/blob/v0.41.1/docs/BACKUP_RESTORE.md) for backup contents,
encryption details, recovery-password handling, restore merge rules, retention,
API endpoints, and troubleshooting.
