# ToDo

Covers the ToDo page (the views, the task rows, the board, the task dialogs), the task parts of Settings › Calendar and ToDo and Settings › Notifications, and Mail's **Add task**.

## todo-add-task

**Add a task and tick it off**

- **Can do:** everyone adds tasks to their own lists, and to lists shared with them at **Can edit** or more; the assignee of a task may also change its state.
- **Where:** ToDo (**Aufgaben**) › **New task** (**Neue Aufgabe**); on a phone the **+** in the top bar; also from Today and the command palette. Dialog: **Title** (**Titel**), **List** (**Liste**), **Assigned to** (**Zugewiesen an**), **Notes** (**Notizen**), **Give it a time in the calendar** (**Eine Zeit im Kalender geben**) with **Start** (**Beginn**), **End** (**Ende**), **Location** (**Ort**) › **Create task** (**Aufgabe erstellen**). The circle in front of a task, or the row's **⋯** › **Edit** (**Bearbeiten**) › **Edit task** (**Aufgabe bearbeiten**) with **Reminders (up to 3)**, **Add reminder** (**Erinnerung hinzufügen**), **Save changes** (**Änderungen speichern**).
- **Limits and messages:** "Task created" ("Aufgabe erstellt"). "Choose a start and an end" ("Wähle Beginn und Ende") when the time is on but incomplete. "Choose another list" with the list's reason: "Read-only", "Sync is paused", "Tasks without a date stay in UniHub" ("Aufgaben ohne Datum bleiben in UniHub"), "Assigned and planned tasks stay in UniHub's lists". Without edit rights the circle is greyed: "Only people who can edit this list, or the person a task is given to, tick it". ToDo's menus offer **Cancel task** (**Aufgabe streichen**), not delete; a cancelled task leaves every view.
- **How it works:** a task is a row of `calendar_events` with `todo_status` (empty for **To do** / **Offen**, `in_progress`, `done`, `cancelled`); a task without a date has `is_todo_only`. The circle goes To do › **In progress** (**In Arbeit**) › **Done** (**Erledigt**), and on a done task back to open. A new dated task gets one reminder, **At event time** (**Zum Terminbeginn**). Views: **Open** (**Offen**) with the sections **Overdue** (**Überfällig**), **Today** (**Heute**), **Later** (**Später**), **No date** (**Ohne Datum**); **Assigned to me**, **Done**, **Board**. The order within a section is each person's own (`task_order`). ToDo and Calendar are one module.
- **Rules:** `modules.calendar` (**Calendar and ToDo** on Admin › Policies).
- **More:** [Calendar](../CALENDAR.md) · [Modules](../MODULES.md)

## todo-lists

**Keep tasks in separate lists**

- **Can do:** everyone makes any calendar they can see into a ToDo list, shows one list or all, and sets the list new tasks go to.
- **Where:** a calendar's settings in Calendar › **Show its events in ToDo** (**Termine dieses Kalenders in Aufgaben anzeigen**); also when adding a calendar. ToDo › **List** (**Liste**) chips, or the sidebar, with **All lists** (**Alle Listen**). Settings › **Calendar and ToDo** › **New tasks go to** (**Neue Aufgaben kommen in**). Per task: **List** in **New task**, or **Move to another list**.
- **Limits and messages:** the **List** chips appear only with more than one list. **Not shown in ToDo** (**Nicht in Aufgaben angezeigt**) marks a calendar that is not a list. A list synced from CalDAV, Google, Microsoft 365 or Exchange keeps only dated tasks ("Tasks without a date stay in UniHub") and takes no assignees or subtask due dates; **In progress** is kept in UniHub and not sent to the server. A task opened from a link in a hidden list: "This task is in a list hidden from ToDo." with **Open in Calendar** (**Im Kalender öffnen**).
- **How it works:** a list is a calendar with `auto_todo_enabled` on `calendar_calendars`; switching it off removes the calendar's events from ToDo and deletes nothing. The default is on for a new UniHub calendar and off for new server calendars and imported files. **New tasks go to** is `default_task_list_id` (empty: UniHub chooses). **New task** in ToDo starts with the list that is shown, when it takes a task without a date, else with that default. Group ToDo lists show among the lists; group calendars do not.
- **More:** [Calendar](../CALENDAR.md)

## todo-board

**The board**

- **Can do:** everyone sees the tasks of one list or all lists as a board and moves items between states and people, within their rights.
- **Where:** ToDo › **Board** › **Group by** (**Gruppieren nach**): **By project** (**Nach Projekt**, the default), **By state** (**Nach Status**), **By person** (**Nach Person**). A line's circle, its title (click to rename), its initials or **Assign…**, and **⋯**: **Open task** (**Aufgabe öffnen**), **Move to …** (**Nach … verschieben**), **Move to In progress, keep it free** (**Nach In Arbeit verschieben, frei lassen**), **Assign…** (**Zuweisen…**), **Due date…** (**Fälligkeitsdatum…**), **Move up** (**Nach oben**), **Move down** (**Nach unten**), **Delete** (**Löschen**). By person: **Free to take** (**Frei zum Übernehmen**), **You** (**Du**), a card per person, **Give a free item** (**Freien Eintrag zuweisen**) and **Take a free item** (**Freien Eintrag übernehmen**).
- **Limits and messages:** a line that cannot move shows its reason greyed at the top of its menu and in the circle's tooltip: "<name> has this. Only <name> or someone who can edit the list can move it.", "This task is done. Open it again to change its subtasks.", "Moving needs a connection." ("Verschieben braucht eine Verbindung."; offline or loading, the whole board is read-only). A refused take or release: "Changed in the meantime" ("Inzwischen geändert") with "This task has been taken or closed. Refresh the board." Other refusals: "Could not update the task" ("Aufgabe konnte nicht aktualisiert werden") with the server's text. A touch drag starts after a 250 ms hold; By person leaves done items out.
- **How it works:** the board stores nothing of its own; it is a view of the tasks ToDo loads, and a move refreshes every open board. A task's state needs **Can edit** or being the assignee; a subtask's state needs **Can edit**, **Can add subtasks** for one the person added, or being its assignee. Giving needs **Can edit** (for a subtask also **Can add subtasks** on one the person added), on UniHub lists shown in ToDo only. Reordering a project's subtasks needs **Can edit**. A drop on another state does what the circle does; By person a drop on a card assigns without changing the state, and on **Free to take** frees the item. Nothing drops onto another project. Starting a subtask starts its task in the same write unless the task is done or cancelled; finishing every subtask does not finish the task.
- **More:** [Calendar](../CALENDAR.md)

## todo-move-date

**Move a task to today, another time or another list**

- **Can do:** everyone who can edit a list changes a task's date, takes it away, reorders tasks and moves them to another list.
- **Where:** the task's **⋯**: **Do today** (**Heute erledigen**), **Move to another time** (**Auf andere Zeit verschieben**) › **New start** (**Neuer Beginn**), optional end › **Move** (**Verschieben**), **No date** (**Ohne Datum**), **Move to another list** (**In andere Liste verschieben**) › **New list** (**Neue Liste**) › **Move**; on a phone a sheet where a tap moves at once. With a mouse the sun (**Do today**) and the calendar with a clock appear on the row. In **Open**, drag by the ≡ handle onto **Today**, **Later** or **No date**, or within a section.
- **Limits and messages:** **No date** is greyed on a repeating task: "A repeating task keeps its date" ("Eine Serienaufgabe behält ihr Datum"). **Later** asks for a time; an undated task cannot go there. **Overdue** takes no drop. On a task due today the sun takes the date away. A server list refuses undated, assigned or planned tasks ("Tasks without a date stay in UniHub", "Assigned and planned tasks stay in UniHub's lists"; the server answers 409 `TASK_PLANNED`). Offline nothing can be reordered. While a server has not confirmed a move: "Still being moved to …" with **Cancel move** (**Verschieben abbrechen**). Notices: "… is due today", "… has no date now", "Task moved to …".
- **How it works:** a list move is `POST /api/calendar/events/:id/move` (cancelled with `DELETE` on the same route); subtasks, the done state and the email link go with the task. The order is `PUT /api/calendar/events/:id/position`, stored per person in `task_order`.
- **More:** [Calendar](../CALENDAR.md)

## todo-reminders

**Task reminders and notifications**

- **Can do:** everyone sets up to 3 reminders on a dated task and chooses per calendar whether reminders and task notices reach them.
- **Where:** the task's **⋯** › **Edit** › **Reminders (up to 3)** (**Erinnerungen (bis zu 3)**). Settings › **Notifications** (**Benachrichtigungen**) › **Reminders** (**Erinnerungen**): one switch per calendar and **What a reminder shows** (**Was eine Erinnerung zeigt**): **Title and time** (**Titel und Zeit**) or **Nothing, just “Event reminder”** (**Nichts, nur „Terminerinnerung“**).
- **Limits and messages:** an undated task has no reminders; a subtask's due day sends none. No "due today" or "overdue" notice. Texts: reminder with the task's title and "Event is starting now" ("Termin beginnt jetzt") "Event starts in <n> minutes" (or hours; from a day on "Event starts tomorrow at 09:00", "Event starts on Monday 9 February at 09:00"); one that comes late says the time that is left, or "Event has started" ("Termin hat begonnen"); all day "All day today", "All day tomorrow" or "All day on <date>"; without a saved time zone hours or minutes at any length ("Event starts in 24 hours") and for all day the day in the event's own zone, or only "All day" ("Ganztägig"); with no detail "ToDo reminder" ("Aufgabenerinnerung") or "Event reminder". "Task for you" ("Aufgabe für dich"): "<actor>: <title>"; "Task done" ("Aufgabe erledigt"): "<actor> finished <title>"; "Task handed back" ("Aufgabe zurückgegeben"): "<actor> handed back <title>". "New ToDo" ("Neue Aufgabe") for an item arriving from a synced calendar.
- **How it works:** reminders are per person (`calendar_reminders`): the owner's, or the person's own with **Can read** or more. The server checks due work every 30 seconds and drops a reminder whose task is done or cancelled. Back from the bin after its reminder was due, a task still sends it before its start and none once it has begun. The three task notices are one kind, `task-assigned`, sent only to the person concerned, never to whoever acted, at most one per item and person in 10 minutes, only while the recipient still reads the list (and, for "Task for you", is still the assignee); they follow the calendar's switch and the reminder detail and expire after 7 days. **Notify me of others' changes** does not apply to them. With **Background work** (**Arbeit im Hintergrund**) of Calendar and ToDo off under Settings › **Pages and modules**, reminders stop.
- **Rules:** `notifications.detail` (**Notifications show at most**) caps the detail; a reminder keeps its title and time unless no details are allowed.
- **More:** [Calendar](../CALENDAR.md)

## todo-subtasks

**Split a task into subtasks**

- **Can do:** people at **Can edit** add, rename, reorder and delete subtasks; at **Can add subtasks** they add subtasks and change only their own.
- **Where:** the task's **⋯** › **Add a subtask** (**Unteraufgabe hinzufügen**, only while it has none), then the field **Add a subtask** › **Add** (**Hinzufügen**). A subtask's box (start, then done) and its **⋯**: **Start** / **Back to To do** (**Zurück zu Offen**), **Assign…** (**Zuweisen…**), **Due date…** (**Fälligkeitsdatum…**), **Rename** (**Umbenennen**), **Move up** (**Nach oben**), **Move down** (**Nach unten**), **Delete** (**Löschen**). The progress "<done> of <total> done" ("<done>/<total> erledigt") opens the project's board.
- **Limits and messages:** finishing the last subtask does not finish the task. A done task's subtasks are read-only: "This task is done. Open it again to change its subtasks." On a server list **Assign…** and **Due date…** are greyed: "Assignees and due dates are for UniHub's own task lists." ("Zuweisungen und Fälligkeitsdaten gibt es nur in UniHubs eigenen Aufgabenlisten."); the server answers 400 `TASK_NOT_ASSIGNABLE`. A contributor changing someone else's subtask: "You can change only the points you added." A subtask's due day sends no reminder.
- **How it works:** rows of `calendar_event_subtasks` (`is_done`, `in_progress`, `due_date` as a day, `position`, `created_by`, `assignee_id`); routes under `/api/calendar/events/:id/subtasks`. Starting a subtask starts its task in the same write unless the task is done or cancelled. Progress counts done subtasks. A due day counts as overdue from the next day in the person's time zone. A contributor's new subtask goes to the end.
- **More:** [Calendar](../CALENDAR.md)

## todo-give-task

**Assigning tasks**

- **Can do:** a person at **Can edit** on a UniHub list gives a task or subtask to one person; at **Can add subtasks** they give the subtasks they added. The assignee changes the item's state.
- **Where:** the row's **⋯**, the person icon on the row, the initials, or a board line › **Assign…** (**Zuweisen…**); **Assigned to** (**Zugewiesen an**) in **New task** and **Edit task**; a subtask's own **⋯** › **Assign…**. Picker: **Name or email** (**Name oder E-Mail-Adresse**), **Me** (**Ich**), **Can see this list** (**Sehen diese Liste**), **Cannot see this list yet** (**Sehen diese Liste noch nicht**) with **Share to assign** (**Zum Zuweisen teilen**), **Nobody** (**Niemand**). The assignee: **Assigned to me** (**Mir zugewiesen**).
- **Limits and messages:** "This person cannot see the list. Ask its owner to share it with them." ("Diese Person kann die Liste nicht sehen. Bitte den Inhaber, sie mit ihr zu teilen."), "Calendar and ToDo are off for this person." ("Kalender und Aufgaben sind für diese Person aus."), "Nobody by that name within your reach." Not on server lists (400 `TASK_NOT_ASSIGNABLE`). An assigned task, or one whose subtask has an assignee or due date, cannot move to a server list (409 `TASK_PLANNED`). An assignee who loses access stays on the task: "Given to <name>, who no longer sees this list". A person's list has no **Hand back task**; the assignee picks **Nobody** if they can edit, otherwise an editor reassigns.
- **How it works:** `assignee_id` and `assigned_by` on `calendar_events` and `calendar_event_subtasks`; `PUT /api/calendar/events/:id/assignee`. The assignee must be active, have Calendar on and **Can read** or more. Being assigned adds only the right to change the state, also on a list the person can only read. **Share to assign**, then **Share and assign** (**Teilen und zuweisen**), offered to someone who manages the list, gives the person **Can add subtasks** in the same transaction. The picker lists those who see the list; searching adds the giver's reach. Deleting a person clears the assignee. Notices: "Task for you" and "Task done" (see `todo-reminders`).
- **Rules:** `calendar.reach` (**Who members may share calendars and task lists with**): **People in their own groups** or **Anyone in the organisation**; administrators reach everyone.
- **More:** [Calendar](../CALENDAR.md)

## todo-projects

**Split a task between several people**

- **Can do:** an editor of a UniHub list gives each part of a task to a person as a subtask with its own assignee and due day; each person starts and finishes their own part.
- **Where:** the task's subtasks (see `todo-subtasks`) › a subtask's **⋯** › **Assign…** (**Zuweisen…**) and **Due date…** (**Fälligkeitsdatum…**) › **Save**. The task's **⋯** › **Open as board** (**Als Board öffnen**). Each assignee finds their part under **Assigned to me** (**Mir zugewiesen**), with "in <project>".
- **Limits and messages:** a task has at most one assignee; several people means several subtasks. Finishing every part leaves the task open; By state then shows it as a line under **In progress** so it can be finished. **Assign…** and **Due date…** are greyed on a server list. Someone who cannot see the list yet is offered **Share and assign** (**Teilen und zuweisen**) by a manager of the list. "You can change only the points you added." for a contributor.
- **How it works:** a project is a task with subtasks; there is no project flag. Each subtask carries its own `assignee_id` and `due_date` in `calendar_event_subtasks`. The project's own board shows every subtask, done ones included; elsewhere a project card shows the 3 newest done.
- **More:** [Calendar](../CALENDAR.md)

## todo-from-email

**Make a task from an email**

- **Can do:** everyone with Mail and Calendar and ToDo on makes a task from an email or a draft and opens the email again from the task.
- **Where:** Mail › an open email › **Add task** (**Aufgabe hinzufügen**); also the row's right-click menu, a swipe on a phone, and the composer. Dialog: **From email** (**Aus E-Mail**), **Title**, **List** with **New list** › **Create**, **When** (**Wann**): **No date**, **Today**, **Tomorrow** (**Morgen**), **Choose a day** (**Tag wählen**), a time, **Remind me in the morning** (**Erinnere mich am Morgen**; with a time **Remind me** / **Erinnere mich**), **Assigned to**, **Note** (**Notiz**) › **Add task**. In ToDo the grey block with **Show email** (**E-Mail anzeigen**) and the broken chain **Remove the link to the email** (**Verknüpfung zur E-Mail entfernen**).
- **Limits and messages:** "Task added to …" ("Aufgabe zu … hinzugefügt"). "Mail is turned off. Enable it in Settings to link an email." A deleted email shows **No longer in UniHub** (**Nicht mehr in UniHub**). Only the person's own UniHub lists shown in ToDo are offered. An assignment refused after the task was made leaves it unassigned with the refusal as notice.
- **How it works:** the task keeps `source_email_id` and a snapshot in `source_email_json` (`api/src/services/email-tasks.ts`): subject, sender, date, account address and the names of at most 8 attachments, never the text or the files. The title is the subject without "Re:", "Fwd:" and similar. A day without a time makes a task from 09:00 to 09:30 in the person's zone, reminded at 09:00; with a time it lasts 30 minutes. People the task is given to or shared with never see the block. Mail marks an email with tasks and lists them in the reader.
- **Rules:** `modules.calendar` and `modules.mail`; the email part also needs the app lock where `app_lock.required` covers Mail.
- **More:** [Calendar](../CALENDAR.md)
