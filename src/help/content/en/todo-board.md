---
id: todo-board
section: todo
title-user: See your tasks on a board
title-admin: The board
search: kanban, columns, cards, swimlanes, Trello, drag task, move card, card stuck, card will not move, cannot drag, team board, who does what, workload, status view, overview
---

## user

1. Open **ToDo** and choose **Board** under **View**.
2. Choose how the board is sorted:

- **By project**: a card for each task with subtasks, and **Single tasks** for the rest.
- **By state**: **To do**, **In progress** and **Done**.
- **By person**: **Free to take**, **You** and a card for each other person.

![With By person selected, the board shows the cards Free to take and You.](img:todo-board-person)

3. To move a line, press its circle: once for **In progress**, again for **Done**. Or drag the line onto another state. On a touch screen, hold it for a moment first.

Under **By person**, dragging a line onto a person's card gives it to them. Its state stays.

The board shows the list chosen under **List**. A line cannot be dragged into another project.

A click on a line's title renames it. To open the task, press **⋯** on the line and choose **Open task**. With a mouse, point at the line to see **⋯**.

### If it does not work

- A line will not move: press **⋯** on it. The grey line at the top of the menu says why, for example that someone else has the task.
- **This task is done. Open it again to change its subtasks.**: press the task's circle to open it again.
- **Changed in the meantime**: someone else took or moved the line first. Nothing was changed.

Related: [Split a task between several people](help:todo-projects) · [Take a task from your group's list](help:groups-take-task) · [Give a task to someone](help:todo-give-task)

## admin

ToDo › **Board**, then **By project** (default), **By state** or **By person**. The board is a view of the tasks ToDo loads and stores nothing of its own. A move shows on every open board without a reload.

### Who may move what

- A task's state: **Can edit** on the list, or being the assignee.
- A subtask's state: **Can edit**, or **Can add subtasks** for a subtask the person added, or being its assignee.
- Giving an item: **Can edit**; for a subtask also **Can add subtasks** on one the person added. Only on UniHub's own lists that are shown in ToDo.
- Reordering a project's subtasks: **Can edit** only. The order of single tasks is each person's own.
- On a group's task list, a member takes a free open item by starting it and frees their own by moving it from In progress back to To do. The same write changes the assignee.

### How it works

- Starting a subtask starts its task in the same write, unless the task is done or cancelled. Finishing every subtask does not finish the task: By state then lists the project as a line of its own under In progress.
- A drop on another state does what the circle does. By person, a drop on a person's card assigns and never changes the state; a drop on **Free to take** takes the item from its holder. Nothing drops onto another project.

### When it fails

A line that cannot move names the reason as the greyed first entry of its menu and in the circle's tooltip.

- "<name> has this. Only <name> or someone who can edit the list can move it."
- "This task is done. Open it again to change its subtasks."
- "Moving needs a connection.": offline or still loading; the whole board is read-only.
- "Changed in the meantime" with "This task has been taken or closed. Refresh the board.": the server refused an attempt to take an item, release it or assign a free item to someone.
- "Could not update the task" with "You cannot change this calendar.": the person's level on the list does not cover the change.
