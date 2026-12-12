import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { eachDayOfInterval, format, isSameDay, isWeekend } from 'date-fns';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { eventTimeRange, formatEventTime, zonedDayTime, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import type { CalendarView } from '@/hooks/use-calendar-view';
import { layoutStrips, placeBlocks, STRIP, type Block, type DayPart, type HoursStrip } from '@/lib/calendar-strips';
import { cn } from '@/lib/utils';

/** The strip's left edge with the hour labels. */
const GUTTER = 56;
/** The day names and one ribbon: the least the week can be drawn in. A lower page scrolls. */
const MIN_HEIGHT = STRIP.DAY_HEAD + STRIP.RIBBON_GAP + STRIP.RIBBON_MIN;
const HOUR_MS = 3_600_000;

/** An instant as hours on the account's wall clock, counted as UTC counts them, so every day is 24 apart. */
function wallHours(instant: string | Date, timezone: string | null) {
  const { day, time } = zonedDayTime(instant, timezone);
  return Date.parse(`${day}T${time}:00Z`) / HOUR_MS;
}

interface WeekDay {
  date: Date;
  /** Its midnight, in wall hours. */
  at: number;
  allDay: CalendarEvent[];
  /** The timed events' parts on this day, by start. */
  parts: DayPart<CalendarEvent>[];
}

/** Every event on each day it touches; one that lasts 24 hours or longer counts as all-day. */
function splitByDay(events: readonly CalendarEvent[], days: Date[], timezone: string | null): WeekDay[] {
  const spans = events.map(event => {
    const start = wallHours(event.start_time, timezone);
    // An event without length still stands at its time.
    return { event, start, end: Math.max(wallHours(event.end_time, timezone), start + 1 / 60) };
  }).sort((a, b) => a.start - b.start);
  return days.map(date => {
    const at = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / HOUR_MS;
    const here = spans.filter(span => span.start < at + 24 && span.end > at);
    const whole = (span: typeof spans[number]) => span.event.all_day || span.end - span.start >= 24;
    return {
      date, at, allDay: here.filter(whole).map(span => span.event),
      parts: here.filter(span => !whole(span)).map(span => ({ item: span.event, start: Math.max(span.start - at, 0), end: Math.min(span.end - at, 24) })),
    };
  });
}

/** The time, kept current for the line for now. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The height the element really has: the strips are sized from it, never from the screen. */
function useHeight() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => setHeight(node.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, Math.max(height, MIN_HEIGHT)] as const;
}

interface Handlers {
  timezone: string | null;
  /** What a screen reader and the tooltip say about an event. */
  describe: (event: CalendarEvent) => string;
  onOpen: (event: CalendarEvent) => void;
  /** Events of this day are not all shown: the day's own list has them. */
  onMore: (day: Date) => void;
}

const tint = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, hsl(var(--card)))`;
const SMALL = 'rounded-[5px] text-[11px] leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
const startTime = (event: CalendarEvent, timezone: string | null) => formatEventTime(event.start_time, 'HH:mm', timezone);

/** One event as a line of time and title. */
function Line({ event, prefix, timezone, describe, onOpen }: { event: CalendarEvent; prefix?: string } & Handlers) {
  const lead = [prefix, !event.all_day && startTime(event, timezone)].filter(Boolean).join(' ');
  return (
    <button type="button" onClick={() => onOpen(event)} title={describe(event)} aria-label={describe(event)}
      className={cn(SMALL, 'mb-0.5 flex h-[18px] w-full min-w-0 items-center gap-1 px-1.5 text-left hover:brightness-125')}
      style={{ backgroundColor: tint(event.color, 16), boxShadow: `inset 2px 0 0 ${event.color}` }}>
      {lead && <span className="shrink-0 tabular-nums text-muted-foreground">{lead}</span>}
      <span className={cn('min-w-0 truncate', event.todo_status === 'done' && 'line-through opacity-70')}>{event.title}</span>
    </button>
  );
}

/** As many lines as fit, then how many more there are. */
function Lines({ entries, rows, ...handlers }: { entries: { event: CalendarEvent; day: Date; prefix?: string }[]; rows: number } & Handlers) {
  const shown = entries.slice(0, entries.length > rows ? rows - 1 : rows);
  const hidden = entries.slice(shown.length);
  return (
    <>
      {shown.map(entry => <Line key={entry.event.id} event={entry.event} prefix={entry.prefix} {...handlers} />)}
      {hidden.length > 0 && <More onClick={() => handlers.onMore(hidden[0].day)}>{hidden.length} more</More>}
    </>
  );
}

function More({ onClick, className, style, children }: { onClick: () => void; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} style={style}
      className={cn(SMALL, 'flex h-4 max-w-full items-center gap-1 truncate px-1.5 text-muted-foreground hover:text-foreground', className)}>
      {children}
    </button>
  );
}

function BlockButton({ block, strip, timezone, describe, onOpen }: { block: Block<CalendarEvent>; strip: HoursStrip } & Handlers) {
  const event = block.item;
  // What a block says follows from its height: the title, then its time under it, then the title on two lines.
  const withTime = block.height >= strip.minEvent + 14;
  const time = <span className="tabular-nums text-muted-foreground">{block.cutTop && 'from '}{startTime(event, timezone)}</span>;
  return (
    <button type="button" onClick={() => onOpen(event)} title={describe(event)} aria-label={describe(event)}
      className={cn('absolute overflow-hidden py-px text-left hover:brightness-125 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        strip.pph < 20 ? 'rounded-[5px] px-1.5 text-[11px] leading-[14px]' : 'rounded-[7px] px-[7px] text-xs leading-4', !withTime && 'whitespace-nowrap')}
      style={{
        top: block.top, height: block.height, left: `calc(${block.column / block.columns * 100}% + 2px)`, width: `calc(${100 / block.columns}% - 5px)`,
        backgroundColor: tint(event.color, 22), boxShadow: `inset 3px 0 0 ${event.color}`,
      }}>
      {/* A button centres what it holds; the text starts at the block's top. */}
      <span className="block h-full">
        <b className={cn('font-semibold', withTime && (block.height >= strip.minEvent + 30 ? 'line-clamp-2' : 'block truncate'), event.todo_status === 'done' && 'line-through opacity-70')}>{event.title}</b>
        {withTime ? <span className="block">{time}</span> : <> {time}</>}
      </span>
    </button>
  );
}

/** One day of a strip with hours: its events where their time is. */
function HoursDay({ day, strip, now, onNew, ...handlers }: { day: WeekDay; strip: HoursStrip; now: number; onNew: (date: Date, timed: boolean) => void } & Handlers) {
  const [from, to] = strip.range;
  const { blocks, more } = placeBlocks(day.parts, strip);
  const lines: number[] = [];
  for (let hour = from + 1; hour < to; hour++) if (hour % strip.step === 0) lines.push(hour);
  const nowHour = now - day.at;
  const add = (click: MouseEvent<HTMLDivElement>) => {
    if (click.target !== click.currentTarget) return;
    const hour = from + (click.clientY - click.currentTarget.getBoundingClientRect().top) / strip.pph;
    const date = new Date(day.date);
    date.setHours(0, Math.min(Math.max(Math.floor(hour * 2), from * 2), to * 2 - 1) * 30, 0, 0);
    onNew(date, true);
  };
  // An event wholly outside the shown hours is never hidden: it is named at the day's edge.
  const edge = (parts: DayPart<CalendarEvent>[], Icon: typeof ChevronUp, word: string, place: string) => parts.length > 0 && (
    <More className={cn('absolute inset-x-[3px] z-[2] bg-muted', place)} onClick={() => parts.length === 1 ? handlers.onOpen(parts[0].item) : handlers.onMore(day.date)}>
      <Icon aria-hidden="true" className="size-[11px] shrink-0" />
      <span className="truncate">{parts.length === 1 ? `${startTime(parts[0].item, handlers.timezone)} ${parts[0].item.title}` : `${parts.length} ${word}`}</span>
    </More>
  );
  return (
    <div onClick={add} className={cn('relative min-w-0 cursor-cell border-l border-border first:border-l-0', nowHour >= 0 && nowHour < 24 && 'bg-accent/[.06]')}>
      {lines.map(hour => <i key={hour} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-border/70" style={{ top: (hour - from) * strip.pph }} />)}
      {edge(day.parts.filter(part => part.end <= from), ChevronUp, 'earlier', 'top-0.5')}
      {blocks.map(block => <BlockButton key={block.item.id} block={block} strip={strip} {...handlers} />)}
      {more.map(group => <More key={group.top} className="absolute right-0.5 z-[2] bg-muted" style={{ top: group.top + 1 }} onClick={() => handlers.onMore(day.date)}>{group.items.length} more</More>)}
      {edge(day.parts.filter(part => part.start >= to), ChevronDown, 'later', 'bottom-0.5')}
      {nowHour > from && nowHour < to && (
        <div aria-hidden="true" style={{ top: (nowHour - from) * strip.pph - 1 }}
          className="pointer-events-none absolute -left-px right-0 z-[3] border-t-2 border-accent before:absolute before:-left-1 before:-top-[5px] before:size-2 before:rounded-full before:bg-accent" />
      )}
    </div>
  );
}

interface Props {
  view: CalendarView;
  events: readonly CalendarEvent[];
  /** The calendars on show: they name the strip and each event's calendar. */
  calendars: readonly CalendarCalendar[];
  timezone: string | null;
  onOpen: (event: CalendarEvent) => void;
  /** A new event on this day; `timed` when the date's time of day is meant too. */
  onNew: (date: Date, timed: boolean) => void;
  onMore: (day: Date) => void;
  className?: string;
}

/**
 * The week, or the work week, with hours. It fills the height it is given and
 * never scrolls: how it draws (hours, lines of events, or one bar per day)
 * follows from that height alone.
 */
export function WeekHours({ view, events, calendars, timezone, onOpen, onNew, onMore, className }: Props) {
  const work = view.viewMode === 'work';
  const now = wallHours(useNow(), timezone);
  const [measure, height] = useHeight();
  const week = useMemo(() => splitByDay(events, eachDayOfInterval(view.range), timezone), [events, view.range, timezone]);
  const days = work ? week.filter(day => !isWeekend(day.date)) : week;
  const { gap, strips: [strip] } = layoutStrips(height, [{ timed: days.some(day => day.parts.length > 0), allDayRows: Math.max(0, ...days.map(day => day.allDay.length)) }]);

  const names = useMemo(() => new Map(calendars.map(calendar => [calendar.id, calendar.name])), [calendars]);
  const handlers: Handlers = {
    timezone, onOpen, onMore,
    describe: event => [event.title, eventTimeRange(event, timezone), event.calendar_id && names.get(event.calendar_id)].filter(Boolean).join(', '),
  };
  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))${work ? ' minmax(0, 0.62fr)' : ''}` };
  const isNow = (day: WeekDay) => now >= day.at && now < day.at + 24;
  const all = (day: WeekDay) => [...day.allDay, ...day.parts.map(part => part.item)].map(event => ({ event, day: day.date }));
  // The weekend of a work week: both days as lines in one narrow column, each event once.
  const weekendEntries = week.filter(day => isWeekend(day.date))
    .flatMap(day => all(day).map(entry => ({ ...entry, prefix: format(day.date, 'EEEEEE') })))
    .filter((entry, index, list) => list.findIndex(other => other.event.id === entry.event.id) === index);
  const weekend = (rows: number) => work && (
    <div className="min-w-0 border-l border-border bg-foreground/[.025] px-[3px] py-1"><Lines entries={weekendEntries} rows={rows} {...handlers} /></div>
  );
  const shell = 'flex shrink-0 overflow-hidden bg-card';
  const gutter = (children?: ReactNode) => <div aria-hidden="true" className="relative shrink-0 border-r border-border" style={{ width: GUTTER }}>{children}</div>;
  const label = calendars.map(calendar => calendar.name).join(', ') || 'Week';
  const hourLabel = 'absolute right-[7px] text-[11px] leading-[14px] tabular-nums text-muted-foreground/80';

  let body: ReactNode = null;
  if (strip.mode === 'hours') {
    const [from, to] = strip.range;
    const allDayHeight = strip.allDayRows ? strip.allDayRows * STRIP.ALLDAY_ROW + STRIP.ALLDAY_PAD : 0;
    const labels: number[] = [];
    for (let hour = from + 1; hour < to; hour++) if (hour % strip.step === 0) labels.push(hour);
    body = (
      <section aria-label={label} className={cn(shell, 'rounded-card')} style={{ height: strip.height, marginTop: gap }}>
        {gutter(<>
          {strip.allDayRows > 0 && <span className={hourLabel} style={{ top: 7 }}>All day</span>}
          {labels.map(hour => <span key={hour} className={hourLabel} style={{ top: allDayHeight + STRIP.PAD / 2 + (hour - from) * strip.pph - 7 }}>{String(hour).padStart(2, '0')}:00</span>)}
        </>)}
        <div className="flex min-w-0 flex-1 flex-col">
          {strip.allDayRows > 0 && (
            <div className="grid shrink-0 border-b border-border" style={{ ...columns, height: allDayHeight }}>
              {days.map(day => (
                <div key={day.at} className={cn('min-w-0 border-l border-border px-[3px] pt-[3px] first:border-l-0', isNow(day) && 'bg-accent/[.06]')}>
                  <Lines entries={day.allDay.map(event => ({ event, day: day.date }))} rows={strip.allDayRows} {...handlers} />
                </div>
              ))}
              {work && <div className="border-l border-border bg-foreground/[.025]" />}
            </div>
          )}
          <div className="grid shrink-0" style={{ ...columns, height: strip.grid, marginTop: STRIP.PAD / 2 }}>
            {days.map(day => <HoursDay key={day.at} day={day} strip={strip} now={now} onNew={onNew} {...handlers} />)}
            {weekend(Math.floor((strip.grid - STRIP.PAD) / STRIP.PILL))}
          </div>
        </div>
      </section>
    );
  } else if (strip.mode === 'compact') {
    body = (
      <section aria-label={label} className={cn(shell, 'rounded-card')} style={{ height: strip.height, marginTop: gap }}>
        {gutter()}
        <div className="grid min-w-0 flex-1" style={columns}>
          {days.map(day => (
            <div key={day.at} className={cn('min-w-0 border-l border-border px-[3px] py-1 first:border-l-0', isNow(day) && 'bg-accent/[.06]')}>
              <Lines entries={all(day)} rows={strip.rows} {...handlers} />
            </div>
          ))}
          {weekend(strip.rows)}
        </div>
      </section>
    );
  } else if (strip.mode === 'ribbon') {
    // Each day is a bar from morning to evening with its events as blocks; the day's own list names them.
    const [from, to] = STRIP.DAY;
    const x = (hour: number) => (Math.min(Math.max(hour, from), to) - from) / (to - from) * 100;
    body = (
      <section aria-label={label} className={cn(shell, 'rounded-[10px]')} style={{ height: strip.height, marginTop: gap }}>
        {gutter()}
        <div className="grid min-w-0 flex-1" style={columns}>
          {days.map(day => (
            <button key={day.at} type="button" onClick={() => onMore(day.date)} aria-label={dayLabel(day)}
              className={cn('relative min-w-0 border-l border-border first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', isNow(day) && 'bg-accent/[.06]')}>
              {day.allDay.map(event => <i key={event.id} className="absolute inset-x-0.5 inset-y-[5px] rounded-[3px] opacity-35" style={{ backgroundColor: event.color }} />)}
              {day.parts.map(part => <i key={part.item.id} className="absolute inset-y-[5px] min-w-[3px] rounded-[3px]" style={{ backgroundColor: part.item.color, left: `${x(part.start)}%`, width: `${Math.max(x(part.end) - x(part.start), 3)}%` }} />)}
              {isNow(day) && <i className="absolute inset-y-px w-0.5 bg-foreground" style={{ left: `${x(now - day.at)}%` }} />}
            </button>
          ))}
          {work && <div className="border-l border-border bg-foreground/[.025]" />}
        </div>
      </section>
    );
  }

  return (
    <div ref={measure} className={cn('flex flex-col', className)} style={{ minHeight: MIN_HEIGHT }}>
      <div className="grid h-8 shrink-0 items-center text-[13px] text-muted-foreground" style={{ gridTemplateColumns: `${GUTTER}px ${columns.gridTemplateColumns}` }}>
        <span />
        {days.map(day => {
          const selected = isSameDay(day.date, view.selectedDate);
          return (
            <button key={day.at} type="button" onClick={() => view.selectDay(day.date)} aria-label={dayLabel(day)} aria-pressed={selected} aria-current={isNow(day) ? 'date' : undefined}
              className={cn('tap-area ml-1.5 h-6 justify-self-start rounded-full px-2 tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isNow(day) ? 'bg-accent font-semibold text-accent-foreground hover:text-accent-foreground' : selected && 'bg-muted font-semibold text-foreground')}>
              {format(day.date, 'EEE d')}
            </button>
          );
        })}
        {work && <span className="ml-1.5 px-2">Weekend</span>}
      </div>
      {body}
    </div>
  );
}

function dayLabel(day: WeekDay) {
  const count = day.allDay.length + day.parts.length;
  return `${format(day.date, 'EEEE d MMMM')}${count ? `, ${count} ${count === 1 ? 'event' : 'events'}` : ''}`;
}
