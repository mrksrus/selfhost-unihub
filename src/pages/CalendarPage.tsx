import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { format, isToday } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useNotificationEventLink } from '@/hooks/use-notification-event-link';
import { PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { useCalendarView, type CalendarViewMode } from '@/hooks/use-calendar-view';
import { useCalendarAccounts } from '@/hooks/use-calendar-accounts';
import { useEventActions } from '@/hooks/use-event-actions';
import { calendarApi, calendarQueryKeys, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, RefreshFailed } from '@/components/ui/page-states';
import { NarrowOnly, PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { CalendarPanel } from '@/components/calendar/CalendarPanel';
import { BinView } from '@/components/bin/BinView';
import { CalendarGrid, SelectedDay } from '@/components/calendar/CalendarGrid';
import { WeekHours } from '@/components/calendar/WeekHours';
import { EventDialog, type EventDialogTarget } from '@/components/calendar/EventDialog';
import { AddCalendarAccountDialog, AddCalendarDialog, CalendarSettingsDialog } from '@/components/calendar/CalendarAccountDialogs';
import { atLeast, isReached, ownerName } from '@/components/calendar/calendar-access';
import { Chip, ChipGroup } from '@/components/ui/chips';

const MODES: { id: CalendarViewMode; label: string }[] = [{ id: 'day', label: 'Day' }, { id: 'work', label: 'Work week' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }];

function ModeSwitch({ value, onChange, modes = MODES, className }: { value: CalendarViewMode; onChange: (mode: CalendarViewMode) => void; modes?: typeof MODES; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Calendar view" className={cn('inline-flex rounded-full bg-muted p-0.5', className)}>
      {modes.map(mode => (
        <button key={mode.id} type="button" role="radio" aria-checked={value === mode.id} onClick={() => onChange(mode.id)}
          className={cn('h-8 rounded-full px-3.5 text-sm touch:h-9 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === mode.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
          {mode.label}
        </button>
      ))}
    </div>
  );
}

const CalendarPage = () => {
  const { user } = useAuth();
  const timezone = user?.timezone ?? null;
  const data = useCalendarAccounts();
  const view = useCalendarView(data.calendars);
  const actions = useEventActions();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<EventDialogTarget>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  const [addingCalendarTo, setAddingCalendarTo] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<CalendarCalendar | null>(null);
  const phone = useMediaQuery(PHONE_QUERY);
  // From 1280 px the picked day's list stands beside the period and New event floats under it; below, the
  // period takes the whole width, where a floating button would cover it, so New event stands in the header.
  const full = useMediaQuery('(max-width: 1279px)');
  // A phone's week is a list of days either way, so its switch has no work week.
  const mode = phone && view.viewMode === 'work' ? 'week' : view.viewMode;
  const hours = !phone && mode !== 'day' && mode !== 'month';

  // The person's own calendars are shown as this browser last chose; a calendar
  // they reach follows their view of it, which is the same on every device.
  // Until the calendars are known, the browser's last choice stands.
  const calendarsKnown = !!data.calendarsQuery.data;
  const shownIds = useMemo(() => !calendarsKnown ? view.selectedCalendarIds
    : data.calendars.filter(calendar => isReached(calendar) ? calendar.is_visible : view.selectedCalendarIds.includes(calendar.id)).map(calendar => calendar.id),
  [calendarsKnown, data.calendars, view.selectedCalendarIds]);
  const shownCalendars = useMemo(() => data.calendars.filter(calendar => shownIds.includes(calendar.id)), [data.calendars, shownIds]);
  const filters = {
    includeTodos: false, includeDone: true, calendarIds: shownIds,
    rangeStart: view.range.start.toISOString(), rangeEnd: view.range.end.toISOString(),
  };
  // No calendar switched on shows nothing; a request without calendars would answer every event.
  const eventsQuery = useQuery({ queryKey: calendarQueryKeys.list(filters), queryFn: ({ signal }) => calendarApi.fetchEvents(filters, signal), enabled: !calendarsKnown || shownIds.length > 0 });
  const events = (calendarsKnown && shownIds.length === 0 ? undefined : eventsQuery.data) ?? [];

  useNotificationEventLink((event) => {
    view.selectDay(new Date(event.start_time));
    if (event.calendar_id) view.showCalendar(event.calendar_id, true);
    setDialog({ kind: 'edit', event });
  });

  // Today and the command palette link here to start a new event.
  useEffect(() => {
    if (params.get('action') !== 'new') return;
    setDialog({ kind: 'new' });
    const next = new URLSearchParams(params);
    next.delete('action');
    setParams(next, { replace: true });
  }, [params, setParams]);

  // ?view=bin shows the deleted events, tasks and calendars in place of the grid.
  const binOpen = params.get('view') === 'bin';
  const setBinOpen = (open: boolean, calendarId?: string) => {
    const next = new URLSearchParams(params);
    if (open) next.set('view', 'bin'); else next.delete('view');
    if (open && calendarId) next.set('calendar', calendarId); else next.delete('calendar');
    setParams(next, { replace: true });
  };
  // What was deleted from a calendar others share waits in that calendar's own bin, for everyone who may edit it.
  const sharedBins = data.calendars.filter(calendar => isReached(calendar) && atLeast(calendar, 'edit'));
  const binOf = binOpen ? sharedBins.find(calendar => calendar.id === params.get('calendar')) : undefined;

  const calendarsReady = !data.accountsQuery.isLoading && !data.calendarsQuery.isLoading;
  const newEvent = (date?: Date, timed = false) => setDialog({ kind: 'new', date: date ?? view.selectedDate, timed });
  const openEvent = (event: CalendarEvent) => setDialog({ kind: 'edit', event });
  const longTitle = mode === 'month' ? format(view.currentDate, 'MMMM yyyy')
    : mode === 'day' ? format(view.currentDate, 'EEEE d MMMM')
    : `${format(view.range.start, 'd MMM')} to ${format(view.range.end, 'd MMM yyyy')}`;
  const shortTitle = mode === 'month' ? format(view.currentDate, 'MMM yyyy')
    : mode === 'day' ? format(view.currentDate, 'EEE d MMM')
    : `${format(view.range.start, 'd MMM')} to ${format(view.range.end, 'd MMM')}`;
  const title = <><span className="md:hidden">{shortTitle}</span><span className="hidden md:inline">{longTitle}</span></>;
  const showingToday = mode === 'day' ? isToday(view.currentDate) : view.range.start <= new Date() && new Date() <= view.range.end;
  const shownCount = shownIds.length;
  const scope = data.calendars.length === 0 || shownCount === data.calendars.length ? 'All calendars'
    : shownCount === 0 ? 'No calendars' : `${shownCount} of ${data.calendars.length} calendars`;
  const period = mode === 'work' ? 'week' : mode;
  const periodNav = (
    <>
      <Button variant="ghost" size="icon" aria-label={`Previous ${period}`} onClick={() => view.shiftPeriod(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <Button variant="outline" size="sm" disabled={showingToday} onClick={view.goToday}>Today</Button>
      <Button variant="ghost" size="icon" aria-label={`Next ${period}`} onClick={() => view.shiftPeriod(1)}><ChevronRight aria-hidden="true" /></Button>
    </>
  );
  const newButton = <Button size="icon" aria-label="New event" onClick={() => newEvent()}><Plus aria-hidden="true" /></Button>;

  const panel = (
    <CalendarPanel data={data} shownIds={shownIds} onShow={view.showCalendar} onNewEvent={() => newEvent()} newInHeader={full && !binOpen}
      onAddAccount={() => setAddingAccount(true)} onAddCalendar={setAddingCalendarTo} onCalendarSettings={setSettingsFor}
      binOpen={binOpen} onOpenBin={() => setBinOpen(true)} />
  );

  // The bin shows in place of the grid, under its own header. The panel and its
  // dialogs (a new event, a new account or calendar, a calendar's settings)
  // belong to both views, so they stay mounted here whichever is shown.
  const header = binOpen ? (
    <PageHeader title="Calendar" scope="Bin" back={
      <Button variant="ghost" size="icon" aria-label="Back to the calendar" onClick={() => setBinOpen(false)}><ChevronLeft aria-hidden="true" /></Button>
    }>
      {sharedBins.length > 0 && (
        <div className="px-4 pb-3 md:px-6">
          <ChipGroup label="Deleted from">
            <Chip icon={Trash2} selected={!binOf} onSelect={() => setBinOpen(true)}>My calendars</Chip>
            {sharedBins.map(calendar => (
              <Chip key={calendar.id} color={calendar.color} selected={binOf?.id === calendar.id} onSelect={() => setBinOpen(true, calendar.id)}>
                {calendar.name}{calendar.owner_kind === 'user' && ` · ${ownerName(calendar)}`}
              </Chip>
            ))}
          </ChipGroup>
        </div>
      )}
    </PageHeader>
  ) : (
    <PageHeader title={title} scope={scope} updating={eventsQuery.isFetching} actions={<>
      <div className="hidden items-center gap-1 md:flex">
        <ModeSwitch value={mode} onChange={view.setViewMode} className="mr-2" />
        {periodNav}
      </div>
      {full ? newButton : <NarrowOnly>{newButton}</NarrowOnly>}
    </>}>
      {/* Phones get the view switch and period buttons on their own row. */}
      <div className="flex items-center gap-1 px-4 pb-2 md:hidden">
        <ModeSwitch value={mode} onChange={view.setViewMode} modes={MODES.filter(one => one.id !== 'work')} className="mr-auto" />
        {periodNav}
      </div>
    </PageHeader>
  );

  const eventsNotice = <>
    {eventsQuery.error && !eventsQuery.data && <ErrorState className="mb-4" title="Could not load events" error={eventsQuery.error}
      onRetry={() => void eventsQuery.refetch()} retrying={eventsQuery.isFetching} />}
    <RefreshFailed query={eventsQuery} what="the calendar" />
  </>;
  const selectedDay = <SelectedDay date={view.selectedDate} events={events} timezone={timezone} onOpen={openEvent} onNew={newEvent} />;

  return (
    <PageShell panel={panel} panelLabel="Calendars">
      {header}
      {binOpen ? <PageBody width="reading"><BinView key={binOf?.id ?? 'own'} module="calendar" calendar={binOf} /></PageBody> : hours ? (
        // The week with hours fills the page under the header and does not scroll; only a very low window does.
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 pt-5">
          {eventsNotice}
          <div className="flex min-h-0 flex-1 gap-4">
            <WeekHours className="min-w-0 flex-1" view={view} events={events} calendars={shownCalendars} timezone={timezone} onOpen={openEvent} onNew={newEvent}
              onMore={day => { view.selectDay(day); if (full) view.setViewMode('day'); }} />
            {!full && <div className="w-[19rem] shrink-0 overflow-y-auto pb-20">{selectedDay}</div>}
          </div>
        </div>
      ) : (
        <PageBody width="full" className="md:py-5">
          {eventsNotice}
          {/* A period the device has not held shows its grid at once; the header says that its events are on the way. */}
          {mode === 'month' ? (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
              <CalendarGrid view={view} events={events} timezone={timezone} onOpen={openEvent} onNew={newEvent} />
              {selectedDay}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl">
              <CalendarGrid view={view} events={events} timezone={timezone} onOpen={openEvent} onNew={newEvent} />
            </div>
          )}
        </PageBody>
      )}
      {/* The dialog waits for calendars and accounts: whether an event is read-only
          or on a server (and so asks about repeating events) depends on them. */}
      <EventDialog target={calendarsReady ? dialog : null} onClose={() => setDialog(null)} calendars={data.calendars} accounts={data.accounts} actions={actions} timezone={timezone} events={events} />
      <AddCalendarAccountDialog open={addingAccount} onOpenChange={setAddingAccount} data={data} />
      <AddCalendarDialog accountId={addingCalendarTo} onClose={() => setAddingCalendarTo(null)} data={data} />
      <CalendarSettingsDialog calendar={settingsFor} onClose={() => setSettingsFor(null)} data={data} />
    </PageShell>
  );
};

export default CalendarPage;
