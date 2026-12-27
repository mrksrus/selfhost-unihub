---
id: start-search
section: start
title-user: Find anything in UniHub
title-admin: Search: what it covers
search: look up, command palette, quick search, global search, spotlight, jump to, hotkeys, key combinations, magnifying glass, cannot find, missing email, search page, full-text, search attachments, search messages, omnibox, keyboard commands
---

## user

1. Press **Search**. On a phone it is the magnifier at the top of each page. On a keyboard, press Ctrl K, or Cmd K on a Mac.

![On a phone, the magnifier at the top of the page, beside the page title.](img:start-search-magnifier)

2. Type at least two characters.
3. Choose a line under **Results**.

![The search for “garden” shows three results, with the task highlighted.](img:start-search-results)

An email opens. For a contact or a recording, its page opens and shows what matches your words. An event opens in **Calendar**, a task in **ToDo**, where the list moves to it. A task with a date that nobody has started or been given opens in **Calendar** too.

Search looks through your email, contacts, events, tasks and recordings. It does not look through Chat, files attached to emails or the Bin. To find a chat message, search inside **Chat**.

The same window gets you around. Under **Go to**, choose a page. Under **Create**, choose **New email**, **New event**, **New task** or **New contact**. **Keyboard shortcuts** lists the keys UniHub knows.

### If it does not work

- **… is locked: unlock to search it**: choose that line and unlock.
- A result is missing: you see six of each kind at most. Type more of its name or title.
- Nothing is found without a connection: search again when you have one.

Related: [Find your way around](help:start-pages) · [Read without a connection](help:start-offline)

## admin

**Search** (Ctrl K, Cmd K; on a phone the magnifier) opens one dialog, the command palette. There is no search page and nothing to set.

### How it works

- Results come from the server, from 2 characters on and 0.2 s after typing stops. **Create** and **Go to** filter by name at once.
- Contacts: names, company and contact values, in the person's own contacts, Company and the shared books they see.
- Mail: subject, sender name, sender address and body text, in all folders and accounts, newest first.
- Events and tasks: title, description and location, the person's own and those of calendars they can read. Calendars they see only as free/busy or "Times and titles" are left out.
- Recordings: title, description, file name and chords.
- A mail result opens the message. A contact or recording opens its page searched for the typed words. An event opens in Calendar, a task in ToDo. An item with a date counts as a task when it has a state (started, done, changed or moved in ToDo), is given to someone or is in a group ToDo list; otherwise it opens in Calendar, as a cancelled task does.

### Limits

- At most 6 results per kind: own contacts, Company contacts, shared-book contacts, mail, events and tasks, recordings.
- Not searched: Chat (end-to-end encrypted; Chat searches on the device), attachments' contents, the Bin, settings, Admin pages, and any module that is off for the person.
- A locked module's results are not listed. The row "<module> is locked: unlock to search it" offers the unlock.
- It does not work offline. The offline copy has page searches of its own.
- Mail, Contacts and Recordings have searches of their own on their pages; Settings has **Search settings**.
