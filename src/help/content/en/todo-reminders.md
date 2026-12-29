---
id: todo-reminders
section: todo
title-user: Get reminded of a task
title-admin: Task reminders and notifications
search: alarm, alert, due date notification, deadline warning, task assigned notification, someone finished my task, no reminder, reminder not working, snooze, nag, push
---

## user

Only a task with a date has reminders. A task under **No date** has none.

1. Open **ToDo**, press **⋯** at the end of the task's row and choose **Edit**.
2. Under **Reminders (up to 3)**, press **Add reminder**. It adds one **15 minutes before**.

![The new reminder, 15 minutes before, appears between At event time and Add reminder.](img:todo-reminders-edit)

3. Press **Save changes**.

A new task with a date starts with one reminder, **At event time**. For a task made from an email with a day and no time, **Remind me in the morning** means 9:00.

The reminder shows the task's title and when it starts, for example **Event starts in 15 minutes**, **Event starts tomorrow at 09:00** or **Event is starting now**. It says "Event" for a task too. It does not come if the task is done by then.

It names the day and time only with a time zone saved under **Settings** › **Profile**. Without one it says the hours, for example **Event starts in 24 hours**.

There is no extra notification when a task is due today or overdue. A subtask's due date sends no reminder. Look at **Today**, or at the view **Overdue** in ToDo.

**What else tasks tell you**

- **Task for you**: someone gave you a task or a subtask.
- **Task done**: someone finished a task you gave them.
- **Task handed back**: someone gave such a task back.

**Turn them on or off**

Open **Settings** › **Notifications**. Under **Reminders**, each list has a switch. It covers the list's reminders and the three notifications above.

### If it does not work

- Nothing arrives: see [Get notifications on this device](help:start-notifications).
- Reminders stopped: open **Settings** › **Pages and modules** and turn on **Background work** for **Calendar and ToDo**.
- It says only **Event reminder** or **ToDo reminder**: under **What a reminder shows**, choose **Title and time**.

Related: [Add a task and tick it off](help:todo-add-task) · [Move a task to today, another time or another list](help:todo-move-date) · [Give a task to someone](help:todo-give-task)

## admin

A task's reminders: its row menu › **Edit** › **Reminders (up to 3)**. Each person's switches: Settings › Notifications › **Reminders**, one per calendar (every task list is a calendar), and **What a reminder shows**. There is no separate switch for tasks, for "Task for you", or for reminders as against new items.

### How it works

- Only a dated task has reminders; a new one gets "At event time". An undated task has none, and a subtask's due day sends none.
- Reminders are per person: the calendar's owner sets them, and anyone else with **Can read** or more sets their own.
- The server checks reminders every 30 seconds. A reminder is dropped if the task is done or cancelled by then. A late one, for example after a restore from the bin, says the time that is left; a task restored after its start sends none.
- Reminder text: the task's title, with "Event is starting now", "Event starts in <n> minutes" (or hours), "Event starts tomorrow at <time>" or "Event starts on <date> at <time>", for tasks too; one for all day says "All day today", "All day tomorrow" or "All day on <date>". Days and times are in the person's saved time zone. Without one the text stays at hours or minutes, and an all-day one says the day in the event's own zone, or only "All day" when that is not known. At the detail **Nothing, just “Event reminder”**: "ToDo reminder" for a task without a calendar time, otherwise "Event reminder".
- "Task for you": "<actor>: <title>", for a subtask "<subtask> in <task>".
- "Task done": "<actor> finished <title>", to whoever gave the task, when someone else sets it done.
- "Task handed back": "<actor> handed back <title>", to whoever gave it, when its holder uses **Hand back task** or moves their own group item from In progress back to To do.
- These three are one kind (`task-assigned`). They go only to the person concerned, never to whoever acted, at most one per item and person in 10 minutes. They are delivered only while the recipient still reads the list and, for "Task for you", is still the assignee. They follow the calendar's switch and the reminder detail and expire after 7 days. **Notify me of others' changes** does not apply to them.
- "New ToDo": for an item that arrives from a synced calendar server.

### Limits

- No "due today" and no "overdue" notification; only the reminders.
- With **Background work** of Calendar and ToDo off (Settings › Pages and modules, each person's own switch), reminders stop.
- Admin › Policies › Notifications › **Notifications show at most** (`notifications.detail`) caps the detail. A reminder keeps its title and time unless the policy allows no details.
