import { useModules } from '@/hooks/use-modules';
import { useAppLock } from '@/hooks/use-app-lock';
import { LockedNotice } from '@/components/app-lock/LockedNotice';
import { mailQueryKeys } from '@/lib/mail-api';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { addDays, endOfDay, parseISO, startOfDay } from 'date-fns';
import { Plus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { api } from '@/lib/api';
import { SectionCard } from '@/components/ui/section-card';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { calendarApi, calendarQueryKeys, eventDays, formatEventTime, zonedDayTime, type CalendarEvent } from '@/lib/calendar-api';
import { useTaskActions } from '@/hooks/use-task-actions';
import { formatListDate } from '@/components/mail/mail-page-model';
import { isOverdue, orderTasks, taskState, taskWhen, tickRefusal } from '@/lib/tasks';
import { StateCircle } from '@/components/todo/TaskMarks';
import type { ReactNode } from 'react';
import { t, tc, tn } from '@/i18n';
import { formatPattern } from '@/i18n/format';

type EmailSummary = {
  id: string;
  subject: string | null;
  from_address: string;
  from_name: string | null;
  received_at: string;
};


function Section({ title, link, children }: { title: string; link?: { to: string; label: string }; children: ReactNode }) {
  return (
    <SectionCard label={title} title={title} className="mb-4 last:mb-0"
      action={link && <Link to={link.to} className="rounded-sm text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{link.label}</Link>}>
      {children}
    </SectionCard>
  );
}

/** One line of the schedule on a `day`: time, calendar color, title. A start or an end on another day names it, as in Calendar. */
function Slot({ event, timezone, day, label, now }: { event: CalendarEvent; timezone: string | null; day?: string; label?: string; now?: boolean }) {
  const { first, last } = eventDays(event, timezone);
  const time = (instant: string, its: string) => formatEventTime(instant, its === (day ?? first) ? 'HH:mm' : 'EEE HH:mm', timezone);
  return (
    <Link to={`/calendar?event=${encodeURIComponent(event.id)}`}
      className="grid grid-cols-[4.5rem_3px_1fr] items-stretch gap-3 rounded-row px-3 py-2.5 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <span className={cn('pt-0.5 text-sm tabular-nums', now ? 'font-semibold text-accent' : 'text-muted-foreground')}>{label ?? (event.all_day ? t('All day') : time(event.start_time, first))}</span>
      <span aria-hidden="true" className="rounded-full" style={{ backgroundColor: event.color || 'hsl(var(--calendar-color))' }} />
      <span className="min-w-0">
        <span className="block truncate">{event.title}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {event.all_day ? t('All day') : t('Until {time}', { time: time(event.end_time, last) })}{event.location ? `, ${event.location}` : ''}
        </span>
      </span>
    </Link>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="py-2.5 pl-24 pr-3 text-sm text-muted-foreground">{children}</p>;

const Dashboard = () => {
  const { user } = useAuth();
  const { canNavigate, isEnabled } = useModules();
  const lock = useAppLock();
  const mailLocked = lock.locked('mail');
  const calendarLocked = lock.locked('calendar');
  const timezone = user?.timezone ?? null;
  const actions = useTaskActions();
  const now = new Date();
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const weekEnd = endOfDay(addDays(now, 7));
  const showCalendar = canNavigate('/calendar');
  const showTasks = canNavigate('/todo');
  const showMail = canNavigate('/mail');

  const todayFilters = { includeTodos: false, includeDone: false, visibleOnly: true, rangeStart: todayStart.toISOString(), rangeEnd: todayEnd.toISOString() };
  const todayEventsQuery = useQuery({
    enabled: isEnabled('calendar') && showCalendar && !calendarLocked,
    queryKey: calendarQueryKeys.list(todayFilters),
    queryFn: ({ signal }) => calendarApi.fetchEvents(todayFilters, signal),
  });
  const weekFilters = { includeTodos: false, includeDone: false, visibleOnly: true, rangeStart: todayEnd.toISOString(), rangeEnd: weekEnd.toISOString() };
  const weekQuery = useQuery({
    enabled: isEnabled('calendar') && showCalendar && !calendarLocked,
    queryKey: calendarQueryKeys.list(weekFilters),
    queryFn: ({ signal }) => calendarApi.fetchEvents(weekFilters, signal),
  });
  const taskFilters = { includeTodos: true, includeDone: false, respectAutoTodo: true };
  const taskEventsQuery = useQuery({
    enabled: isEnabled('calendar') && showTasks && !calendarLocked,
    queryKey: calendarQueryKeys.list(taskFilters),
    queryFn: ({ signal }) => calendarApi.fetchEvents(taskFilters, signal),
  });
  // A task's list says whether the person may move it and whether starting it takes it, as in ToDo.
  const listsQuery = useQuery({
    enabled: isEnabled('calendar') && showTasks && !calendarLocked,
    queryKey: calendarQueryKeys.calendars,
    queryFn: ({ signal }) => calendarApi.fetchCalendars(signal),
  });
  const unreadEmailsQuery = useQuery({
    queryKey: mailQueryKeys.dashboardUnread,
    enabled: isEnabled('mail') && showMail && !mailLocked,
    queryFn: async ({ signal }) => {
      const response = await api.get<{ emails: EmailSummary[]; pagination?: { total: number } }>('/mail/emails?folder=inbox&limit=5&offset=0&is_read=false&include_count=true', { signal });
      if (response.error) throw new Error(response.error);
      return { emails: response.data?.emails || [], total: response.data?.pagination?.total ?? response.data?.emails?.length ?? 0 };
    },
  });

  // The range asked for also meets an all-day event of the day before or after, written in another time zone.
  const todayKey = zonedDayTime(now, timezone).day;
  const isToday = (event: CalendarEvent) => { const { first, last } = eventDays(event, timezone); return first <= todayKey && todayKey <= last; };
  const todayEvents = (todayEventsQuery.data ?? []).filter(event => !event.all_day || isToday(event)).sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.start_time.localeCompare(b.start_time));
  const nextEvents = (weekQuery.data ?? []).filter(event => !todayEvents.some(today => today.id === event.id) && !(event.all_day && eventDays(event, timezone).last < todayKey)).slice(0, 5);
  // Overdue first, then dated, then undated tasks, each in the person's own
  // order (the same rank ToDo uses, which is the date order until a task is
  // placed by hand).
  const activeTasks = orderTasks((taskEventsQuery.data ?? []).filter((event) => event.todo_status !== 'done' && event.todo_status !== 'cancelled'));
  const overdueTasks = activeTasks.filter(task => isOverdue(task));
  const shownTasks = [...overdueTasks, ...activeTasks.filter(task => !overdueTasks.includes(task) && !task.is_todo_only), ...activeTasks.filter(task => task.is_todo_only)].slice(0, 6);
  const unread = unreadEmailsQuery.data;
  const current = todayEvents.find(event => !event.all_day && new Date(event.end_time) > now);

  const summary = [
    showCalendar && todayEventsQuery.data && (todayEvents.length ? tn('{count} appointment today', '{count} appointments today', todayEvents.length) : t('Nothing scheduled today')),
    showTasks && taskEventsQuery.data && overdueTasks.length > 0 && tn('{count} task overdue', '{count} tasks overdue', overdueTasks.length),
    showMail && unread && unread.total > 0 && tn('{count} unread email', '{count} unread emails', unread.total),
  ].filter(Boolean) as string[];
  const sentence = summary.length ? `${summary.length > 1 ? t('{first} and {last}', { first: summary.slice(0, -1).join(', '), last: summary[summary.length - 1] }) : summary[0]}.`.replace(/^./, c => c.toUpperCase()) : null;

  return (
    <PageShell>
      <PageHeader title={t('Today')} className="md:hidden" />
      <PageBody width="wide" className="md:py-10">
        <div className="mb-8 flex flex-col gap-4 md:mb-10 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <p className="sr-only">{t('Today')}</p>
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{formatPattern(now, 'EEEE, d MMMM')}</h1>
            {sentence && <p className="mt-2 text-muted-foreground">{sentence}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {showTasks && <Button asChild variant="outline" size="sm"><Link to="/todo?action=new"><Plus aria-hidden="true" />{t('Task')}</Link></Button>}
            {showCalendar && <Button asChild variant="outline" size="sm"><Link to="/calendar?action=new"><Plus aria-hidden="true" />{t('Event')}</Link></Button>}
            {canNavigate('/contacts') && <Button asChild variant="outline" size="sm"><Link to="/contacts?action=new"><Plus aria-hidden="true" />{t('Contact')}</Link></Button>}
            {showMail && <Button asChild size="sm"><Link to="/mail?action=compose"><Plus aria-hidden="true" />{t('Email')}</Link></Button>}
          </div>
        </div>

        {!showCalendar && !showTasks && !showMail ? (
          <p className="text-muted-foreground">{t('Calendar, ToDo and Mail are hidden or turned off. Choose what to show in Settings.')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_1fr] lg:items-start">
            {showCalendar && (
              <div className="min-w-0">
                <Section title={tc('today', 'Schedule')} link={{ to: '/calendar', label: t('Calendar') }}>
                  {calendarLocked ? <LockedNotice area="calendar" description={t('Unlock to see today\'s events here.')} />
                    : todayEventsQuery.isLoading ? <LoadingState compact label={t('Loading today\'s events…')} />
                    : todayEventsQuery.isLoadingError ? <ErrorState title={t('Could not load today\'s events')} error={todayEventsQuery.error} onRetry={() => void todayEventsQuery.refetch()} retrying={todayEventsQuery.isFetching} />
                    : <>
                      {todayEvents.length === 0 && <Note>{t('Nothing scheduled today.')}</Note>}
                      {todayEvents.map(event => (
                        <Slot key={event.id} event={event} timezone={timezone} day={todayKey} now={event.id === current?.id} />
                      ))}
                    </>}
                </Section>
                {nextEvents.length > 0 && (
                  <Section title={t('Next days')}>
                    {nextEvents.map(event => (
                      <Slot key={event.id} event={event} timezone={timezone}
                        label={event.all_day ? formatPattern(parseISO(eventDays(event, timezone).first), 'EEE d') : formatEventTime(event.start_time, 'EEE HH:mm', timezone)} />
                    ))}
                  </Section>
                )}
              </div>
            )}
            <div className="min-w-0">
              {showTasks && (
                <Section title={t('Tasks')} link={{ to: '/todo', label: t('All tasks') }}>
                  {calendarLocked ? <LockedNotice area="calendar" description={t('Unlock to see open tasks here.')} />
                    : taskEventsQuery.isLoading ? <LoadingState compact label={t('Loading tasks…')} />
                    : taskEventsQuery.isLoadingError ? <ErrorState title={t('Could not load tasks')} error={taskEventsQuery.error} onRetry={() => void taskEventsQuery.refetch()} retrying={taskEventsQuery.isFetching} />
                    : shownTasks.length === 0 ? <p className="px-3 py-2.5 text-sm text-muted-foreground">{t('No open tasks.')}</p>
                    : <ul>
                      {shownTasks.map(task => {
                        const late = overdueTasks.includes(task);
                        const list = listsQuery.data?.find(calendar => calendar.id === task.calendar_id);
                        return (
                          <li key={task.id} className="flex items-start gap-3 px-3 py-2.5">
                            {/* An event is answered in its calendar's colour; one without a calendar keeps the accent. */}
                            <StateCircle state={taskState(task)} title={task.title} color={task.calendar_id ? task.color : undefined}
                              disabled={listsQuery.isPending} reason={tickRefusal(task, list, user?.id)} onState={next => actions.moveItem({ task }, next, list)} />
                            <Link to={late ? '/todo?view=overdue' : '/todo'} className="min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
                              <span className="block truncate">{task.title}</span>
                              <span className={cn('block text-sm', late ? 'text-warning' : 'text-muted-foreground')}>
                                {late ? t('Overdue since {day}', { day: formatEventTime(task.end_time, 'd MMM', timezone) }) : taskWhen(task, timezone)}
                                {taskState(task) === 'in_progress' && <span className="ml-3 text-accent">{t('In progress')}</span>}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>}
                </Section>
              )}
              {showMail && (
                <Section title={t('Unread mail')} link={{ to: '/mail', label: t('Inbox') }}>
                  {mailLocked ? <LockedNotice area="mail" description={t('Unlock to see unread mail here.')} />
                    : unreadEmailsQuery.isLoading ? <LoadingState compact label={t('Loading unread mail…')} />
                    : unreadEmailsQuery.isLoadingError ? <ErrorState title={t('Could not load unread mail')} error={unreadEmailsQuery.error} onRetry={() => void unreadEmailsQuery.refetch()} retrying={unreadEmailsQuery.isFetching} />
                    : !unread?.emails.length ? <p className="px-3 py-2.5 text-sm text-muted-foreground">{t('Inbox is caught up.')}</p>
                    : <ul>
                      {unread.emails.map(email => (
                        <li key={email.id}>
                          <Link to={`/mail?email=${email.id}`} className="flex items-start gap-3 rounded-row px-3 py-2.5 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{email.subject || t('(No subject)')}</span>
                              <span className="block truncate text-sm text-muted-foreground">{email.from_name || email.from_address}</span>
                            </span>
                            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{formatListDate(email.received_at)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>}
                </Section>
              )}
            </div>
          </div>
        )}
      </PageBody>
    </PageShell>
  );
};

export default Dashboard;
