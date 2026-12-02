import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, UserCheck } from 'lucide-react';
import type { TaskActions } from '@/hooks/use-task-actions';
import type { CalendarCalendar, CalendarEvent } from '@/lib/calendar-api';
import { dueDay, subtaskState, type AssignedItem, type TaskSection } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { ROW_LINK } from '@/components/admin/person-words';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/page-states';
import { StateCircle } from '@/components/todo/TaskMarks';

const SECTIONS: { id: TaskSection; label: string; tone?: 'warning' }[] = [
  { id: 'overdue', label: 'Overdue', tone: 'warning' }, { id: 'today', label: 'Today' }, { id: 'later', label: 'Later' }, { id: 'undated', label: 'No date' },
];

/** The address of a project's board: its subtasks as cards. */
const projectBoard = (task: Pick<CalendarEvent, 'id' | 'calendar_id'>) => `/todo?view=board&project=${encodeURIComponent(task.id)}${task.calendar_id ? `&list=${encodeURIComponent(task.calendar_id)}` : ''}`;

/** A subtask given to the person, as a row of its own: its state, the project it belongs to, its due day, list and who gave it. */
function SubtaskItem({ task, subtask, list, actions, timezone }: Required<AssignedItem> & { list?: CalendarCalendar; actions: TaskActions; timezone: string | null }) {
  const state = subtaskState(subtask);
  const due = subtask.due_date ? dueDay(subtask.due_date, timezone) : null;
  return (
    <li className="grid grid-cols-[auto_1fr_auto] gap-x-3 border-b border-border py-3">
      <StateCircle state={state} title={subtask.title} onToggle={() => actions.setSubtaskState(task.id, subtask.id, 'done')} />
      <div className="min-w-0">
        <p className="break-words font-medium">{subtask.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="min-w-0">in <Link to={projectBoard(task)} className={cn(ROW_LINK, 'font-medium text-foreground')}>{task.title}</Link></span>
          {due && <span className={cn(due.section === 'overdue' && 'text-warning')}>{due.section === 'overdue' ? `Overdue · ${due.label}` : due.label}</span>}
          {state === 'in_progress' && <span className="text-accent">In progress</span>}
          {list && <span className="inline-flex min-w-0 items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: list.color }} /><span className="truncate">{list.name}</span></span>}
          {subtask.assigned_by_name && <span className="min-w-0 truncate">from {subtask.assigned_by_name}</span>}
        </p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="-my-1 -mr-1 text-muted-foreground" aria-label={`More actions for ${subtask.title}`}><MoreHorizontal aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => actions.setSubtaskState(task.id, subtask.id, state === 'in_progress' ? 'open' : 'in_progress')}>{state === 'in_progress' ? 'Back to To do' : 'Start'}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.assignSubtask(task.id, subtask.id, null)}>Hand back</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/**
 * "Assigned to me": what colleagues gave the person, in ToDo's date sections.
 * A task is its ordinary row; a subtask is a row of its own that names its
 * project. Nothing is dragged here: tasks and subtasks stand in date order.
 */
export function AssignedToMe({ sections, taskRow, listOf, actions, timezone }: {
  sections: Record<TaskSection, AssignedItem[]>; taskRow: (task: CalendarEvent) => ReactNode;
  listOf: (task: CalendarEvent) => CalendarCalendar | undefined; actions: TaskActions; timezone: string | null;
}) {
  const shown = SECTIONS.filter(section => sections[section.id].length);
  if (!shown.length) return <EmptyState icon={UserCheck} title="Nothing is given to you" description="Tasks and subtasks colleagues give you show up here." />;
  return shown.map(section => (
    <section key={section.id} aria-label={section.label} className="mb-6 last:mb-0">
      <h2 className={cn('mb-1 text-sm font-medium', section.tone === 'warning' ? 'text-warning' : 'text-muted-foreground')}>{section.label}</h2>
      <ul>
        {sections[section.id].map(({ task, subtask }) => subtask
          ? <SubtaskItem key={subtask.id} task={task} subtask={subtask} list={listOf(task)} actions={actions} timezone={timezone} />
          : taskRow(task))}
      </ul>
    </section>
  ));
}
