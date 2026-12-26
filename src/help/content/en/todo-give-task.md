---
id: todo-give-task
section: todo
title-user: Give a task to someone
title-admin: Assigning tasks
search: assign, assignee, delegate, allocate work, hand over, hand off, responsible, transfer responsibility, team task, who does what, workload, reassign, unassign, take back, my tasks
---

## user

1. Open **ToDo** and find the task.
2. Press **⋯** at the end of the task's row and choose **Assign…**.
3. Choose the person under **Can see this list**, or type their name and choose them.

![The list below the task shows two people under Can see this list and a tick beside Nobody.](img:todo-give-task-picker)

4. If UniHub asks whether to share the list, the person cannot see it yet. **Share and assign** lets them read the whole list and add subtasks. Press it only if you want that; otherwise press **Cancel**.

The task now shows the person's initials. They find it under **Assigned to me**, also when no **Task for you** notification reaches them.

They can start the task and tick it off. You get a notification when they finish it.

To change the person, choose **Assign…** again and pick someone else or **Nobody**.

### If it does not work

- **Assign…** is grey: the list belongs to a calendar outside UniHub. Move the task to one of UniHub's own lists first.
- **Ask … to share the list**: only someone who manages the list can let that person see it. Ask the person named there.
- **Nobody by that name within your reach**: check the spelling, or ask your administrator.

Related: [Split a task between several people](help:todo-projects) · [Take a task from your group's list](help:groups-take-task)

## admin

A task: row menu (**⋯**) or board line › **Assign…**, or **Assigned to** in **New task** and **Edit task**. A subtask: its own menu › **Assign…**.

### How it works

- Assigning needs one of UniHub's own lists that is shown in ToDo (otherwise 400 `TASK_NOT_ASSIGNABLE`). A list synced from CalDAV, Google, Microsoft 365 or Exchange also takes no due dates on subtasks.
- Assigning needs **Can edit** on the list. With **Can add subtasks**, a person can assign the subtasks they added. The assignee has to be active, have Calendar on and have **Can read** or more.
- Someone who manages the list is offered **Share to assign** for a person who cannot see it; the same step gives that person **Can add subtasks**.
- Being assigned adds one right: changing the state (To do, In progress, Done), also on a list the person can only read. It takes no right away.
- The picker lists the people who already see the list. Searching also finds the people in the giver's groups, or every active person when the rule **Who members may share calendars and task lists with** is **Anyone in the organisation**. Administrators find everyone.
- Notifications: "Task for you" to the assignee, at most one per item in 10 minutes and only while they can read the list. "Task done" to the giver when someone else finishes it.
- A project is a task with subtasks. Each subtask has a state and can have its own assignee and due date. Finishing every subtask does not finish the task.

### Limits

- A task cannot move to a synced list while it is assigned, or while one of its subtasks has an assignee or a due date (409 `TASK_PLANNED`).
- An assignee who loses access (share removed, left the group, Calendar off, deactivated) stays on the task; the initials then read "Given to <name>, who no longer sees this list". Deleting the person clears the assignee.
- A person's list has no **Hand back task**. An assignee who can edit the list chooses **Nobody** under **Assign…**; otherwise someone who can edit it reassigns the task. A group ToDo list has **Hand back task**.

### When it fails

- "This person cannot see the list. Ask its owner to share it with them.": someone who manages the list has to share it first.
- "Calendar and ToDo are off for this person.": check the assignee's modules before trying again.
