import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { isWithinInterval, parseISO } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useNotificationEventLink } from '@/hooks/use-notification-event-link';
import { PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { useCalendarView, type CalendarViewMode } from '@/hooks/use-calendar-view';
import { useCalendarAccounts } from '@/hooks/use-calendar-accounts';
import { useCalendarLayout } from '@/hooks/use-calendar-layout';
import { useSetCalendarView } from '@/hooks/use-calendar-shares';
import { useEventActions } from '@/hooks/use-event-actions';
import { calendarApi, calendarQueryKeys, eventDays, localDatetimeToIso, zonedDay, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import { placeCalendar, shownStrips, tickCalendar } from '@/lib/calendar-strips';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, RefreshFailed } from '@/components/ui/page-states';
import { NarrowOnly, PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { CalendarPanel } from '@/components/calendar/CalendarPanel';
import { BinView } from '@/components/bin/BinView';
import { CalendarGrid, SelectedDay } from '@/components/calendar/CalendarGrid';
import { WeekHours, type WeekStrip } from '@/components/calendar/WeekHours';
import { StripsDialog } from '@/components/calendar/StripsDialog';
import { stripName } from '@/components/calendar/strip-words';
import { MailDragArea } from '@/components/mail/MailDragArea';
import { EventDialog, type EventDialogTarget } from '@/components/calendar/EventDialog';
import { AccountCalendarsDialog, AddCalendarAccountDialog, AddCalendarDialog, CalendarSettingsDialog } from '@/components/calendar/CalendarAccountDialogs';
import { useSystemBack } from '@/hooks/use-system-back';
import { atLeast, isReached, ownerName } from '@/components/calendar/calendar-access';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { t, tc } from '@/i18n';
import { formatPattern } from '@/i18n/format';

const NO_IDS: string[] = [];
const MODES: { id: CalendarViewMode; label: string }[] = [{ id: 'day', label: t('Day') }, { id: 'work', label: t('Work week') }, { id: 'week', label: t('Week') }, { id: 'month', label: t('Month') }];

function ModeSwitch({ value, onChange, modes = MODES, className }: { value: CalendarViewMode; onChange: (mode: CalendarViewMode) => void; modes?: typeof MODES; className?: string }) {
  return (
    <div role="radiogroup" aria-label={t('Calendar view')} className={cn('inline-flex rounded-full bg-muted p-0.5', className)}>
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
  const view = useCalendarView(timezone);
  const actions = useEventActions();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<EventDialogTarget>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  const [addingCalendarTo, setAddingCalendarTo] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<CalendarCalendar | null>(null);
  const [calendarsOf, setCalendarsOf] = useState<string | null>(null);
  const [stripsOpen, setStripsOpen] = useState(false);
  // A phone shows one strip at a time: the strip its chip names, or with "All" every ticked calendar.
  const [chip, setChip] = useState<number | null>(null);
  const setView = useSetCalendarView();
  const phone = useMediaQuery(PHONE_QUERY);
  // From 1280 px the picked day's list stands beside the period and New event floats under it; below, the
  // period takes the whole width, where a floating button would cover it, so New event stands in the header.
  const full = useMediaQuery('(max-width: 1279px)');
  // A phone's week is a list of days either way, so its switch has no work week.
  const mode = phone && view.viewMode === 'work' ? 'week' : view.viewMode;
  const hours = !phone && mode !== 'day' && mode !== 'month';

  // The person's own calendars are ticked as this device's layout says; a calendar
  // they reach follows their view of it, which is the same on every device.
  const calendarsKnown = !!data.calendarsQuery.data;
  const layout = useCalendarLayout(data.calendars, calendarsKnown);
  const { shownIds } = layout;
  const byId = useMemo(() => new Map(data.calendars.map(calendar => [calendar.id, calendar])), [data.calendars]);
  const named = (ids: readonly string[]) => ids.flatMap(id => byId.get(id) ?? []);
  // The strips that are drawn, each with its ticked calendars.
  const strips = useMemo((): WeekStrip[] => shownStrips(layout.layout).map(strip => ({ index: strip.index, calendars: strip.ids.flatMap(id => byId.get(id) ?? []) })), [layout.layout, byId]);
  const tellServer = (calendar: CalendarCalendar, shown: boolean) => {
    // A reached calendar is on or off in the person's own view of it, on every device.
    if (isReached(calendar)) setView.mutate({ id: calendar.id, is_visible: shown });
    // An archived calendar keeps only its name and colour changes; on or off stays this device's.
    else if (!calendar.archived) data.updateCalendar.mutate({ id: calendar.id, data: { is_visible: shown } });
  };
  const show = (calendar: CalendarCalendar, shown: boolean) => {
    layout.update(current => tickCalendar(current, calendar.id, shown));
    tellServer(calendar, shown);
  };
  // A calendar moved to a strip is shown there: one that was not ticked is ticked.
  const place = (calendar: CalendarCalendar, index: number, own: boolean) => {
    if (!shownIds.includes(calendar.id)) tellServer(calendar, true);
    layout.update(current => placeCalendar(tickCalendar(current, calendar.id, true), calendar.id, index, own));
  };
  // The period's days are dates in the person's zone: fetch from that zone's midnights, not this device's.
  const zoned = (date: Date) => localDatetimeToIso(formatPattern(date, "yyyy-MM-dd'T'HH:mm:ss.SSS"), timezone);
  const filters = {
    includeTodos: false, includeDone: true, calendarIds: shownIds,
    rangeStart: zoned(view.range.start), rangeEnd: zoned(view.range.end),
  };
  // A request without calendars would answer every event: none is sent until the ticked calendars are
  // known, nor when none is ticked. Once the calendars are known, a calendar no longer listed (a revoked share) draws nothing.
  const eventsQuery = useQuery({ queryKey: calendarQueryKeys.list(filters), queryFn: ({ signal }) => calendarApi.fetchEvents(filters, signal), enabled: layout.selectionKnown && shownIds.length > 0 });
  const eventsData = shownIds.length === 0 ? undefined : eventsQuery.data;
  const events = useMemo(() => !eventsData ? [] : calendarsKnown ? eventsData.filter(event => !event.calendar_id || byId.has(event.calendar_id)) : eventsData,
    [eventsData, calendarsKnown, byId]);

  // A device without a kept layout has none to tick in until the calendars are known.
  const [tickWhenKnown, setTickWhenKnown] = useState<string | null>(null);
  const { update: updateLayout } = layout;
  useEffect(() => {
    if (!tickWhenKnown || !calendarsKnown) return;
    updateLayout(current => tickCalendar(current, tickWhenKnown, true));
    setTickWhenKnown(null);
  }, [tickWhenKnown, calendarsKnown, updateLayout]);
  useNotificationEventLink((event) => {
    view.selectDay(parseISO(eventDays(event, timezone).first));
    if (event.calendar_id) setTickWhenKnown(event.calendar_id);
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
  useSystemBack(binOpen && (() => setBinOpen(false)));
  // What was deleted from a calendar others share waits in that calendar's own bin, for everyone who may edit it.
  const sharedBins = data.calendars.filter(calendar => isReached(calendar) && atLeast(calendar, 'edit'));
  const binOf = binOpen ? sharedBins.find(calendar => calendar.id === params.get('calendar')) : undefined;

  const calendarsReady = !data.accountsQuery.isLoading && !data.calendarsQuery.isLoading;
  // An empty place in a strip starts the event in a calendar of that strip: the default one, else the first that takes events.
  const newEvent = (date?: Date, timed = false, strip?: WeekStrip) => setDialog({
    kind: 'new', date: date ?? view.selectedDate, timed,
    calendarId: strip?.calendars.some(calendar => calendar.default_for_events) ? undefined : strip?.calendars.find(calendar => !calendar.write_block)?.id,
  });
  const openEvent = (event: CalendarEvent) => setDialog({ kind: 'edit', event });
  const longTitle = mode === 'month' ? formatPattern(view.currentDate, 'MMMM yyyy')
    : mode === 'day' ? formatPattern(view.currentDate, 'EEEE d MMMM')
    : t('{start} to {end}', { start: formatPattern(view.range.start, 'd MMM'), end: formatPattern(view.range.end, 'd MMM yyyy') });
  const shortTitle = mode === 'month' ? formatPattern(view.currentDate, 'MMM yyyy')
    : mode === 'day' ? formatPattern(view.currentDate, 'EEE d MMM')
    : t('{start} to {end}', { start: formatPattern(view.range.start, 'd MMM'), end: formatPattern(view.range.end, 'd MMM') });
  const title = <><span className="md:hidden">{shortTitle}</span><span className="hidden md:inline">{longTitle}</span></>;
  const showingToday = isWithinInterval(zonedDay(new Date(), timezone), view.range);
  const shownCount = shownIds.length;
  const scope = (data.calendars.length === 0 || shownCount === data.calendars.length ? t('All calendars')
    : shownCount === 0 ? t('No calendars') : t('{shown} of {count} calendars', { shown: shownCount, count: data.calendars.length })) + (hours && strips.length > 1 ? t(', {count} strips', { count: strips.length }) : '');
  const picked = phone && mode === 'week' ? strips.find(strip => strip.index === chip) : undefined;
  const listed = picked ? events.filter(event => picked.calendars.some(calendar => calendar.id === event.calendar_id)) : events;
  const [previous, next] = mode === 'day' ? [t('Previous day'), t('Next day')] : mode === 'month' ? [t('Previous month'), t('Next month')] : [t('Previous week'), t('Next week')];
  const periodNav = (
    <>
      <Button variant="ghost" size="icon" aria-label={previous} onClick={() => view.shiftPeriod(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <Button variant="outline" size="sm" disabled={showingToday} onClick={view.goToday}>{t('Today')}</Button>
      <Button variant="ghost" size="icon" aria-label={next} onClick={() => view.shiftPeriod(1)}><ChevronRight aria-hidden="true" /></Button>
    </>
  );
  const newButton = <Button size="icon" aria-label={t('New event')} onClick={() => newEvent()}><Plus aria-hidden="true" /></Button>;

  const panel = (
    <CalendarPanel data={data} shownIds={shownIds} onShow={show} layout={layout} onStrips={() => setStripsOpen(true)} onNewEvent={() => newEvent()} newInHeader={full && !binOpen}
      onAddAccount={() => setAddingAccount(true)} onAddCalendar={setAddingCalendarTo} onCalendarSettings={setSettingsFor} onAccountCalendars={setCalendarsOf}
      binOpen={binOpen} onOpenBin={() => setBinOpen(true)} />
  );

  // The bin shows in place of the grid, under its own header. The panel and its
  // dialogs (a new event, a new account or calendar, a calendar's settings)
  // belong to both views, so they stay mounted here whichever is shown.
  const header = binOpen ? (
    <PageHeader title={t('Calendar')} scope={t('Bin')} back={
      <Button variant="ghost" size="icon" aria-label={t('Back to the calendar')} onClick={() => setBinOpen(false)}><ChevronLeft aria-hidden="true" /></Button>
    }>
      {sharedBins.length > 0 && (
        <div className="px-4 pb-3 md:px-6">
          <ChipGroup label={t('Deleted from')}>
            <Chip icon={Trash2} selected={!binOf} onSelect={() => setBinOpen(true)}>{t('My calendars')}</Chip>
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
    <PageHeader title={title} scope={scope} updating={eventsQuery.isLoading} actions={<>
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
    {eventsQuery.error && !eventsQuery.data && <ErrorState className="mb-4" title={t('Could not load events')} error={eventsQuery.error}
      onRetry={() => void eventsQuery.refetch()} retrying={eventsQuery.isFetching} />}
    <RefreshFailed query={eventsQuery} what={tc('shown', 'the calendar')} />
  </>;
  const selectedDay = <SelectedDay date={view.selectedDate} events={events} timezone={timezone} onOpen={openEvent} onNew={newEvent} />;

  return (
    // A calendar is dragged from the list, or from a strip's edge, onto a strip of the week or between two.
    <MailDragArea selectedIds={NO_IDS} subjectOf={id => byId.get(id.slice(id.indexOf(':') + 1))?.name ?? ''} onDrop={([id], target) => {
      const calendar = byId.get(id.slice(id.indexOf(':') + 1));
      if (calendar) place(calendar, Number(target.slice(target.indexOf(':') + 1)), target.startsWith('between'));
    }}>
    <PageShell panel={panel} panelLabel={t('Calendars')}>
      {header}
      {binOpen ? <PageBody width="reading"><BinView key={binOf?.id ?? 'own'} module="calendar" calendar={binOf} /></PageBody> : hours ? (
        // The week with hours fills the page under the header and does not scroll; only a very low window does.
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 pt-5">
          {eventsNotice}
          <div className="flex min-h-0 flex-1 gap-4">
            <WeekHours className="min-w-0 flex-1" view={view} events={events} strips={strips} timezone={timezone} onOpen={openEvent} onNew={newEvent}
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
              {phone && mode === 'week' && strips.length > 1 && (
                <ChipGroup label={t('Strip')} className="mb-3">
                  <Chip selected={!picked} onSelect={() => setChip(null)}>{t('All')}</Chip>
                  {strips.map(strip => (
                    <Chip key={strip.index} selected={picked === strip} onSelect={() => setChip(strip.index)}>
                      {strip.calendars.map(calendar => <span key={calendar.id} aria-hidden="true" className="mr-0.5 inline-block size-2 rounded-full" style={{ backgroundColor: calendar.color }} />)}
                      {' '}{stripName(strip.calendars)}
                    </Chip>
                  ))}
                </ChipGroup>
              )}
              <CalendarGrid view={view} events={mode === 'week' ? listed : events} timezone={timezone} onOpen={openEvent} onNew={newEvent} />
            </div>
          )}
        </PageBody>
      )}
      {/* The dialog waits for calendars and accounts: whether an event is read-only
          or on a server (and so asks about repeating events) depends on them. */}
      <EventDialog target={calendarsReady ? dialog : null} onClose={() => setDialog(null)} calendars={data.calendars} accounts={data.accounts} actions={actions} timezone={timezone} events={events} />
      <AddCalendarAccountDialog open={addingAccount} onOpenChange={setAddingAccount} data={data} />
      <AddCalendarDialog accountId={addingCalendarTo} onClose={() => setAddingCalendarTo(null)} data={data} />
      <CalendarSettingsDialog calendar={settingsFor} onClose={() => setSettingsFor(null)} data={data} strips={layout.layout.strips.map(named)} onPlace={place} />
      <StripsDialog open={stripsOpen} onClose={() => setStripsOpen(false)} state={layout} calendars={data.calendars} />
      <AccountCalendarsDialog account={data.accounts.find(account => account.id === calendarsOf) ?? null} onClose={() => setCalendarsOf(null)} />
    </PageShell>
    </MailDragArea>
  );
};

export default CalendarPage;
