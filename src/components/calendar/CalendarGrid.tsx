import { useMemo } from 'react';
import { eachDayOfInterval, isSameDay, isSameMonth } from 'date-fns';
import { CheckCircle2, MapPin, Plus, Repeat } from 'lucide-react';
import { eventDays, eventTimeRange, formatEventTime, zonedDay, type CalendarEvent } from '@/lib/calendar-api';
import type { CalendarView } from '@/hooks/use-calendar-view';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/ui/section-card';
import { isRepeating } from '@/components/calendar/repeat';
import { t, tc } from '@/i18n';
import { formatPattern } from '@/i18n/format';
import { WEEKDAYS_SHORT, dayWithEvents } from '@/components/calendar/repeat';

const dayKey = (date: Date) => formatPattern(date, 'yyyy-MM-dd');

/** An event on one of the days it covers; `day`, `first` and `last` are day keys. */
interface DayEvent { event: CalendarEvent; day: string; first: string; last: string }

// Days are the person's zone's days (Settings), as the week's hours are, not this device's.
function eventsByDay(events: CalendarEvent[], timezone: string | null) {
  const spans = events.map(event => ({ event, ...eventDays(event, timezone) }))
    .sort(({ event: a }, { event: b }) => Number(b.all_day) - Number(a.all_day) || a.start_time.localeCompare(b.start_time));
  return (date: Date): DayEvent[] => {
    const day = dayKey(date);
    return spans.filter(({ first, last }) => first <= day && day <= last).map(span => ({ ...span, day }));
  };
}

/** A small colored pill inside a month cell. */
function Pill({ event, day, first, timezone, onOpen }: DayEvent & { timezone: string | null; onOpen: (event: CalendarEvent) => void }) {
  return (
    <button type="button" onClick={(click) => { click.stopPropagation(); onOpen(event); }}
      title={`${event.title}, ${eventTimeRange(event, timezone)}`}
      className="flex w-full min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] leading-4 hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ backgroundColor: `${event.color}26`, boxShadow: `inset 2px 0 0 ${event.color}` }}>
      {!event.all_day && day === first && <span className="shrink-0 tabular-nums text-muted-foreground">{formatEventTime(event.start_time, 'HH:mm', timezone)}</span>}
      <span className={cn('min-w-0 truncate', event.todo_status === 'done' && 'line-through opacity-70')}>{event.title}</span>
    </button>
  );
}

/** One event as a row: used for the selected day and the day view. */
function EventLine({ event, day, first, last, timezone, onOpen }: DayEvent & { timezone: string | null; onOpen: (event: CalendarEvent) => void }) {
  // A start or an end on another day names it.
  const time = (instant: string, its: string) => formatEventTime(instant, its === day ? 'HH:mm' : 'EEE HH:mm', timezone);
  return (
    <li>
      <button type="button" onClick={() => onOpen(event)}
        className="grid w-full grid-cols-[5.5rem_3px_1fr] items-stretch gap-3 rounded-row px-3 py-2.5 text-left touch:py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="pt-0.5 text-sm tabular-nums text-muted-foreground">
          {event.all_day ? t('All day') : <>{time(event.start_time, first)}<span className="block text-xs">{time(event.end_time, last)}</span></>}
        </span>
        <span aria-hidden="true" className="rounded-full" style={{ backgroundColor: event.color }} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            {isRepeating(event) && <Repeat className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={t('Repeats')} />}
            <span className={cn('min-w-0 break-words', event.todo_status === 'done' && 'text-muted-foreground line-through')}>{event.title}</span>
            {event.todo_status === 'done' && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-label={tc('state', 'Done')} />}
          </span>
          {event.location && <span className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground"><MapPin aria-hidden="true" className="h-3.5 w-3.5" />{event.location}</span>}
        </span>
      </button>
    </li>
  );
}

interface GridProps {
  view: CalendarView;
  events: CalendarEvent[];
  timezone: string | null;
  onOpen: (event: CalendarEvent) => void;
  onNew: (date: Date) => void;
}

/** The period: a month of days, one day as a list, or on a phone the week as its days under each other. */
export function CalendarGrid({ view, events, timezone, onOpen, onNew }: GridProps) {
  const byDay = useMemo(() => eventsByDay(events, timezone), [events, timezone]);
  const today = zonedDay(new Date(), timezone);
  const { viewMode, currentDate, selectedDate, selectDay, weekStartsOn } = view;

  if (viewMode === 'day') {
    const list = byDay(selectedDate);
    return list.length === 0
      ? <DayEmpty date={selectedDate} onNew={onNew} />
      : <ul className="rounded-card bg-card p-1.5">{list.map(entry => <EventLine key={entry.event.id} {...entry} timezone={timezone} onOpen={onOpen} />)}</ul>;
  }

  const days = eachDayOfInterval(view.range);
  // Hours need a window's width: a phone's week is a list.
  if (viewMode !== 'month') {
    return <div className="space-y-3">{days.map(day => <SelectedDay key={dayKey(day)} date={day} events={events} timezone={timezone} onOpen={onOpen} onNew={onNew} />)}</div>;
  }
  const weekdays = [...WEEKDAYS_SHORT.slice(weekStartsOn), ...WEEKDAYS_SHORT.slice(0, weekStartsOn)];
  const limit = 3;

  return (
    // One card; the lines between the days are the grid itself.
    <div className="overflow-hidden rounded-card bg-card">
      <div aria-hidden="true" className="grid grid-cols-7 border-b border-border text-xs text-muted-foreground">
        {weekdays.map(day => <div key={day} className="px-3 py-2.5">{day}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day, index) => {
          const list = byDay(day);
          const selected = isSameDay(day, selectedDate);
          const outside = !isSameMonth(day, currentDate);
          return (
            <div key={dayKey(day)} onClick={() => selectDay(day)}
              className={cn('flex cursor-pointer flex-col gap-0.5 border-border p-1 transition-colors',
                index % 7 !== 6 && 'border-r', index < days.length - 7 && 'border-b',
                'min-h-[5.5rem] md:min-h-[6.75rem]', selected ? 'bg-muted' : 'hover:bg-muted/40', outside && 'text-muted-foreground/60')}>
              <button type="button" onClick={(click) => { click.stopPropagation(); selectDay(day); }}
                aria-label={dayWithEvents(day, list.length)}
                aria-pressed={selected} aria-current={isSameDay(day, today) ? 'date' : undefined}
                className={cn('tap-area mb-0.5 flex h-6 min-w-6 items-center justify-center self-start rounded-full px-1.5 text-xs tabular-nums touch:mb-1.5 touch:h-9 touch:min-w-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isSameDay(day, today) ? 'bg-accent font-semibold text-accent-foreground' : selected ? 'font-semibold text-foreground' : '')}>
                {formatPattern(day, 'd')}
              </button>
              {/* Phones show dots in the month; the selected day lists its events below. */}
              {list.length > 0 && (
                <span aria-hidden="true" className="flex flex-wrap gap-0.5 px-1 md:hidden">
                  {list.slice(0, 4).map(({ event }) => <span key={event.id} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: event.color }} />)}
                </span>
              )}
              <div className="hidden min-w-0 space-y-0.5 md:block">
                {list.slice(0, limit).map(entry => <Pill key={entry.event.id} {...entry} timezone={timezone} onOpen={onOpen} />)}
                {list.length > limit && <span className="block px-1.5 text-[11px] text-muted-foreground">{t('{count} more', { count: list.length - limit })}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DayEmpty({ date, onNew }: { date: Date; onNew: (date: Date) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-card bg-card py-3 pl-4 pr-3 text-sm text-muted-foreground">
      {t('Nothing on {day}.', { day: formatPattern(date, 'EEEE d MMMM') })}
      <Button variant="ghost" size="sm" onClick={() => onNew(date)}><Plus aria-hidden="true" />{t('Add event')}</Button>
    </div>
  );
}

/** The events of the selected day, shown next to (or below) the month and week. */
export function SelectedDay({ date, events, timezone, onOpen, onNew }: { date: Date; events: CalendarEvent[]; timezone: string | null; onOpen: (event: CalendarEvent) => void; onNew: (date: Date) => void }) {
  const list = useMemo(() => eventsByDay(events, timezone)(date), [events, date, timezone]);
  return (
    <SectionCard label={formatPattern(date, 'EEEE d MMMM')} className="self-start"
      title={<>{isSameDay(date, zonedDay(new Date(), timezone)) ? t('Today') : formatPattern(date, 'EEEE')}<span className="ml-1.5 font-normal text-muted-foreground">{formatPattern(date, 'd MMMM')}</span></>}
      action={<Button variant="ghost" size="sm" className="-mr-1.5 h-8" onClick={() => onNew(date)}><Plus aria-hidden="true" />{t('Add')}</Button>}>
      {list.length === 0
        ? <p className="px-3 py-2.5 text-sm text-muted-foreground">{t('Nothing scheduled.')}</p>
        : <ul>{list.map(entry => <EventLine key={entry.event.id} {...entry} timezone={timezone} onOpen={onOpen} />)}</ul>}
    </SectionCard>
  );
}
