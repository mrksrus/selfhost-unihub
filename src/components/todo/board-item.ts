import type { AssignTo, TaskActions } from '@/hooks/use-task-actions';
import type { CalendarCalendar, CalendarEvent, CalendarSubtask, TaskAssignee } from '@/lib/calendar-api';
import type { TaskState } from '@/lib/tasks';

// What the board's line and its views share about an item.

/** The control of a line that takes the focus once the line is drawn in its new place. */
export interface Refocus { id: string; part: 'menu' | 'circle' }

/** What a board shows as a line: a task, or a subtask of a project (`subtask` set, `task` its project). */
export interface Item {
  id: string;
  title: string;
  state: TaskState;
  assignee: TaskAssignee | null;
  task: CalendarEvent;
  subtask?: CalendarSubtask;
  /** The list it is in, which decides its colour, its rights and whom its picker offers; none for a task without a list. */
  list?: CalendarCalendar;
  /** The person may change it: edit a task, or for a subtask also one they added where they contribute. */
  edits: boolean;
  /** The person may give it to someone: they may change it and its list takes assignees. */
  mayAssign: boolean;
  /** Why the person cannot move it between states; null when they can. */
  locked: string | null;
  /** Starting it gives it to the person, who may then only start it. */
  takes: boolean;
}

/** A free item of a group's list for a member who cannot edit it: the server takes only its start from them. */
export const startsOnly = (item: Item) => item.takes && !item.edits;
/** `free`: the item is given from where the board shows what nobody has, so the server gives it only while nobody has it. */
export const assignItem = (actions: TaskActions, item: Item, person: AssignTo, share?: boolean, free?: boolean) => {
  if (item.subtask) actions.assignSubtask(item.task.id, item.subtask.id, person, share, free);
  else actions.assign.mutate({ id: item.id, person, share, free });
};
/** The id of a line's menu button: what the menu opened gives the focus back to it. */
export const menuButtonId = (id: string) => `line-menu-${id}`;
