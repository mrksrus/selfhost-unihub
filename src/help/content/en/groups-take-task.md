---
id: groups-take-task
section: groups
title-user: Take a task from your group's list
title-admin: Group calendars and group ToDo lists
search: claim, volunteer, pick up, grab, take over, self-assign, assign to me, assign myself, free task, unassigned, pool, backlog, team board, kanban, hand back, release, group calendar, team calendar, rota, announcement, information only
---

## user

1. Open **ToDo**.
2. Choose your group's list. Tasks to take are only there, not in the group calendar.
3. Find a task without initials. Nobody has it yet.
4. Press **⋯** at the end of its row and choose **Take task**.

![The open ⋯ menu beside the unassigned task starts with Take task.](img:groups-take-task-menu)

The notice **In progress and yours** appears, and the task shows your initials.

To see who has what, choose **Board** and then **By person**. Tasks nobody has are under **Free to take**.

If you cannot do the task after all, press **⋯** on its row and choose **Hand back task**. It is free again.

### If it does not work

- **This task has been taken or closed**: someone took or finished it first. Refresh and choose another free task.
- No **Take task** in the menu: someone has the task already, or you are not in this group.

Related: [Give a task to someone](help:todo-give-task) · [See your groups](help:groups-your-groups)

## admin

A group manager: the group's page › Calendars and task lists › **New calendar or list**. An administrator: Admin › Calendars › **New calendar**, with the group under **For**. Under **Create**, choose **Group calendar** or **Group ToDo list** (the window's title follows your choice), set **Name** and **Color**, then **Create calendar** or **Create list**.

### How it works

- Both belong to the group, not to a person. The group's managers and administrators manage them.
- **Group calendar:** members get **Can add subtasks**. They read the events, set their own reminders and add subtasks. Its events do not show in ToDo.
- **Group ToDo list:** members get **Can edit**. They add tasks, give them to each other and move them.
- **Take task**, or a click on the circle of a free task, starts the task and assigns it to the member. The server checks membership and assignment while it holds the row's lock, so one task cannot go to two people.
- A member frees only their own task in progress: **Hand back task** or **Back to To do**.
- Someone who edits the list can start a task without taking it: **Move to In progress, keep it free**.
- **Start current members with change notifications on** applies to the members at creation only. Later members turn on **Notify me of others' changes** in the calendar's settings themselves.
- Joining the group gives its access at once. Leaving takes the access away and deletes nothing.

### Letting members edit a group calendar's events

The group's page › Calendars and task lists, or Admin › Calendars › the calendar's menu (**Actions for <name>**) › **Share** › **What <group> may do** › **Can edit**. This covers the whole calendar: members can then change and delete every event in it.

### Limits

- A group calendar made before 0.42.1 has ToDo on and counts as a list.
- An archived list takes no tasks.
- The person whose task someone else takes over is not told.
