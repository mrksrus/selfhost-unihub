# Groups

Covers a group from its members' and managers' side: Settings › Profile › Your groups, the group's page (`/groups/<id>`), group calendars and group ToDo lists in Calendar and ToDo.

## groups-your-groups

**See your groups**

- **Can do:** everyone sees the groups they are in, who manages each, and what each group gives them.
- **Where:** Settings › **Profile** (**Profil**) › **Your groups** (**Deine Gruppen**): each row **Member** (**Mitglied**) or **You manage it, <n> members** (**Du leitest sie, …**). A row opens the group's page with **Managers** (**Leitung**) and **Rules** (**Regeln**). People who manage a group also have **Your groups** in the Settings panel. The group's calendar: Calendar › **Groups** (**Gruppen**); its ToDo list: among the lists in ToDo; its chat: in Chat.
- **Limits and messages:** "You are in no group. The rules for everyone apply to you." ("Du bist in keiner Gruppe. Für dich gelten die Regeln für alle."). Nobody joins or leaves a group by themselves; a manager or an administrator adds and removes people. A group has only the calendars, lists and chat its managers made. Tasks to take are in a group ToDo list, never in a group calendar. "No such group" ("Keine solche Gruppe") with "It was deleted, or you are no longer in it."
- **How it works:** groups are `org_groups` with `org_group_members` (member or manager); "Everyone" is the built-in group of every active person. What a group gives reaches its members through `grants` to the group: joining gives it at once, leaving takes it away and deletes nothing. `GET /api/groups/:id` returns the managers to a member, and the member list and the group's rules only to those who manage it. A member sees only whether the group has rules of its own; the rules that apply to them are under Settings › Profile.
- **More:** [Auth, admin and settings](../AUTH_ADMIN_SETTINGS.md) · [Calendar](../CALENDAR.md)

## groups-take-task

**Group calendars and group ToDo lists**

- **Can do:** a group's managers and administrators create a group calendar (dates everyone should know) or a group ToDo list (work to share out). Members take free tasks from a group ToDo list and hand back their own.
- **Where:** the group's page › **Calendars** (**Kalender**) › **New calendar** (**Neuer Kalender**), or Admin › Calendars › **New calendar** with the group under **For** (**Für**). **Group calendar** (**Gruppenkalender**) or **Group ToDo list** (**Aufgabenliste der Gruppe**), **Name**, **Color** (**Farbe**), **Start current members with change notifications on** › **Create calendar** (**Kalender erstellen**) or **Create list** (**Liste erstellen**). In ToDo: **Take task** (**Aufgabe übernehmen**), or the circle of a free task; **Hand back task** (**Aufgabe zurückgeben**) or **Back to To do** (**Zurück zu Offen**); for an editor **Move to In progress, keep it free** (**Nach In Arbeit verschieben, frei lassen**). Board, By person: **Take a free item** (**Freien Eintrag übernehmen**).
- **Limits and messages:** "In progress and yours" ("In Arbeit und bei dir"), "Back in To do and free again" ("Wieder unter Offen und wieder frei"). "Only group members can claim their own work." "This task has been taken or closed. Refresh the board." ("Diese Aufgabe wurde übernommen oder geschlossen. Aktualisiere das Board."). A member frees only their own item in progress. The person whose task someone else takes over is not told. An archived list takes no tasks. A group calendar made before 0.42.1 has ToDo on and counts as a list.
- **How it works:** both are `calendar_calendars` rows with `group_id` and no owner (`user_id` empty), made by `POST /api/calendar/shared-calendars`. A group calendar has `auto_todo_enabled` off and gives the group **Can add subtasks**: members read events, set their own reminders and add subtasks. A group ToDo list has it on and gives **Can edit**: members add tasks, give them to each other and move them. A take is a start with a claim; the server checks membership and the current holder under the task's row lock, so one task cannot go to two people. The notification start applies to current members only (`calendar_views.notify_changes`); later members turn on **Notify me of others' changes** themselves. To let members edit a group calendar's events: **Share** › **What <group> may do** (**Was … darf**) › **Can edit** (**Darf bearbeiten**), for the whole calendar.
- **More:** [Calendar](../CALENDAR.md)

## groups-manage

**Group managers**

- **Can do:** a group's managers add and remove members, rename the group and make its calendars, ToDo lists and chat. Administrators create and delete groups, name managers and set a group's rules under Admin › Groups.
- **Where:** Settings › **Your groups** (**Deine Gruppen**) › the group: **Members** (**Mitglieder**) with **Add people** (**Personen hinzufügen**), **Remove** (**Entfernen**) beside a member, **Rename** (**Umbenennen**); **Calendars** with **New calendar** (**Neuer Kalender**); **Chat** with **New group chat** (**Neuer Gruppenchat**).
- **Limits and messages:** a manager cannot remove another manager: "Only an administrator removes a manager." ("Nur die Administration entfernt jemanden aus der Leitung."). **Calendars** shows only while Calendar is on for the manager, **Chat** only while Chat is on. A group without a manager: "This group has no manager. An administrator looks after it." ("Diese Gruppe hat keine Leitung. Die Administration kümmert sich um sie."). A membership change that would clash with a rule is refused (400 `POLICY_CONFLICT`). Nobody is told they were added; if the group's rules change their rules, "Your administrator changed the data rules" ("Deine Administration hat die Datenregeln geändert") opens at their next start.
- **How it works:** groups are flat; a membership is member or manager, and a manager is not a role. Routes: `PUT /api/groups/:id` (name), `GET /api/groups/:id/candidates`, `POST /api/groups/:id/members`, `DELETE /api/groups/:id/members/:userId`. A membership change takes the rules lock and reaches the person's modules, address books and calendars at once. A group chat that follows the group has exactly its members: whoever is added joins it, whoever is removed leaves it. Removing a person ends their access and deletes nothing. Deleting the group ends every member's access to its calendars and lists and to what is shared with it; its calendars become organisation calendars (Admin › Calendars).
- **More:** [Auth, admin and settings](../AUTH_ADMIN_SETTINGS.md) · [Chat](../CHAT.md)
