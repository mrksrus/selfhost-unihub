import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { eachDayOfInterval, isSameDay, isWeekend } from 'date-fns';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { eventDays, eventTimeRange, formatEventTime, zonedDayTime, type CalendarCalendar, type CalendarEvent } from '@/lib/calendar-api';
import type { CalendarView } from '@/hooks/use-calendar-view';
import { useMediaQuery } from '@/hooks/use-mobile';
import { layoutStrips, placeBlocks, STRIP, type Block, type DayPart, type HoursStrip, type StripLayout } from '@/lib/calendar-strips';
import { MailRowGrip } from '@/components/mail/MailDragArea';
import { cn } from '@/lib/utils';
import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';
import { dayWithEvents } from '@/components/calendar/repeat';

/** The left edge of the one strip with its hour labels; several strips also name their calendars there. */
const GUTTER = 56, GUTTER_NAMED = 150, GUTTER_NAMED_NARROW = 112;
/** How far into a strip the place between two strips takes a dragged calendar. */
const BETWEEN_REACH = 20;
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
    return { event, ...eventDays(event, timezone), start, end: Math.max(wallHours(event.end_time, timezone), start + 1 / 60) };
  }).sort((a, b) => a.start - b.start);
  return days.map(date => {
    const at = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / HOUR_MS;
    const key = formatPattern(date, 'yyyy-MM-dd');
    const here = spans.filter(span => span.first <= key && key <= span.last);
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

const tint = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, hsl(var(--card)))`; // i18n-skip: CSS
const SMALL = 'rounded-[5px] text-[11px] leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
const startTime = (event: CalendarEvent, timezone: string | null) => formatEventTime(event.start_time, 'HH:mm', timezone);
const startsOn = (event: CalendarEvent, day: Date, timezone: string | null) => eventDays(event, timezone).first === formatPattern(day, 'yyyy-MM-dd');

/** One event as a line of title and, on the day it starts, its time, as in Month. */
function Line({ event, day, prefix, timezone, describe, onOpen }: { event: CalendarEvent; day: Date; prefix?: string } & Handlers) {
  const lead = [prefix, !event.all_day && startsOn(event, day, timezone) && startTime(event, timezone)].filter(Boolean).join(' ');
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
      {shown.map(entry => <Line key={entry.event.id} {...entry} {...handlers} />)}
      {hidden.length > 0 && <More onClick={() => handlers.onMore(hidden[0].day)}>{t('{count} more', { count: hidden.length })}</More>}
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

function BlockButton({ block, day, strip, timezone, describe, onOpen }: { block: Block<CalendarEvent>; day: Date; strip: HoursStrip } & Handlers) {
  const event = block.item;
  // What a block says follows from its height: the title, then its time under it, then the title on two lines.
  const withTime = block.height >= strip.minEvent + 14;
  // A start on an earlier day names that day, as the day's own list does.
  const start = startsOn(event, day, timezone) ? startTime(event, timezone) : formatEventTime(event.start_time, 'EEE HH:mm', timezone);
  const time = block.cutTop ? t('from {time}', { time: start }) : start;
  return (
    <button type="button" onClick={() => onOpen(event)} title={describe(event)} aria-label={describe(event)}
      className={cn('absolute overflow-hidden py-px text-left hover:brightness-125 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        strip.pph < 20 ? 'rounded-[5px] px-1.5 text-[11px] leading-[14px]' : 'rounded-[7px] px-[7px] text-xs leading-4')}
      style={{
        top: block.top, height: block.height, left: `calc(${block.column / block.columns * 100}% + 2px)`, width: `calc(${100 / block.columns}% - 5px)`,
        backgroundColor: tint(event.color, 22), boxShadow: `inset 3px 0 0 ${event.color}`,
      }}>
      {/* A button centres what it holds; the text starts at the block's top. */}
      <span className="block h-full">
        {withTime ? <>
          <b className={cn('font-semibold', block.height >= strip.minEvent + 30 ? 'line-clamp-2' : 'block truncate', event.todo_status === 'done' && 'line-through opacity-70')}>{event.title}</b>
          <span className="block tabular-nums text-muted-foreground">{time}</span>
        </> : (
          // One line only: the title first, and its time beside it where it fits whole; a time that does not wraps out of sight instead of being cut.
          // The time may reach into the block's right padding, as text that fits always could; a cut title keeps the padding.
          <span className="-mr-1.5 flex max-h-[1lh] flex-wrap overflow-hidden">
            <b className={cn('max-w-[calc(100%-0.375rem)] truncate font-semibold', event.todo_status === 'done' && 'line-through opacity-70')}>{event.title}</b>
            <span className="whitespace-pre tabular-nums text-muted-foreground"> {time}</span>
          </span>
        )}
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
  const edge = (parts: DayPart<CalendarEvent>[], Icon: typeof ChevronUp, several: (count: number) => string, place: string) => parts.length > 0 && (
    <More className={cn('absolute inset-x-[3px] z-[2] bg-muted', place)} onClick={() => parts.length === 1 ? handlers.onOpen(parts[0].item) : handlers.onMore(day.date)}>
      <Icon aria-hidden="true" className="size-[11px] shrink-0" />
      {/* The time of an event that began on an earlier day is not this day's: the title alone, as in Month. */}
      <span className="truncate">{parts.length > 1 ? several(parts.length) : startsOn(parts[0].item, day.date, handlers.timezone) ? `${startTime(parts[0].item, handlers.timezone)} ${parts[0].item.title}` : parts[0].item.title}</span>
    </More>
  );
  return (
    <div onClick={add} className={cn('relative min-w-0 cursor-cell border-l border-border first:border-l-0', nowHour >= 0 && nowHour < 24 && 'bg-accent/[.06]')}>
      {lines.map(hour => <i key={hour} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-border/70" style={{ top: (hour - from) * strip.pph }} />)}
      {edge(day.parts.filter(part => part.end <= from), ChevronUp, count => t('{count} earlier', { count }), 'top-0.5')}
      {blocks.map(block => <BlockButton key={block.item.id} block={block} day={day.date} strip={strip} {...handlers} />)}
      {more.map(group => <More key={group.top} className="absolute right-0.5 z-[2] bg-muted" style={{ top: group.top + 1 }} onClick={() => handlers.onMore(day.date)}>{t('{count} more', { count: group.items.length })}</More>)}
      {edge(day.parts.filter(part => part.start >= to), ChevronDown, count => t('{count} later', { count }), 'bottom-0.5')}
      {nowHour > from && nowHour < to && (
        <div aria-hidden="true" style={{ top: (nowHour - from) * strip.pph - 1 }}
          className="pointer-events-none absolute -left-px right-0 z-[3] border-t-2 border-accent before:absolute before:-left-1 before:-top-[5px] before:size-2 before:rounded-full before:bg-accent" />
      )}
    </div>
  );
}

/** One strip of the week: the calendars it shows, and its place among all the strips of the device. */
export interface WeekStrip { index: number; calendars: readonly CalendarCalendar[] }

/** What a calendar dragged onto a strip, or between two, is dropped on; `own` is a strip of its own before that place. */
const stripTarget = (index: number, own = false) => `${own ? 'between' : 'strip'}:${index}`;

interface Props {
  view: CalendarView;
  events: readonly CalendarEvent[];
  /** The strips top to bottom, each with the calendars on show in it; they name the strip and each event's calendar. */
  strips: readonly WeekStrip[];
  timezone: string | null;
  onOpen: (event: CalendarEvent) => void;
  /** A new event on this day; `timed` when the date's time of day is meant too, in the strip that was clicked. */
  onNew: (date: Date, timed: boolean, strip?: WeekStrip) => void;
  onMore: (day: Date) => void;
  className?: string;
}

const NO_STRIP: WeekStrip[] = [{ index: 0, calendars: [] }];

/**
 * The week, or the work week, with hours, once per strip. It fills the height
 * it is given and never scrolls: how each strip draws (hours, lines of events,
 * or one bar per day) follows from that height alone.
 */
export function WeekHours({ view, events, strips: given, timezone, onOpen, onNew, onMore, className }: Props) {
  const strips = given.length ? given : NO_STRIP;
  const work = view.viewMode === 'work';
  const now = wallHours(useNow(), timezone);
  const [measure, height] = useHeight();
  const narrow = useMediaQuery('(max-width: 1023px)');
  const gutter = strips.length === 1 ? GUTTER : narrow ? GUTTER_NAMED_NARROW : GUTTER_NAMED;
  const weeks = useMemo(() => {
    const dates = eachDayOfInterval(view.range);
    const place = new Map(strips.flatMap((strip, at) => strip.calendars.map(calendar => [calendar.id, at] as const)));
    const lists = strips.map((): CalendarEvent[] => []);
    // An event whose calendar no strip names stands in the first.
    for (const event of events) lists[place.get(event.calendar_id ?? '') ?? 0].push(event);
    return lists.map(list => splitByDay(list, dates, timezone));
  }, [events, strips, view.range, timezone]);
  const shown = (week: WeekDay[]) => work ? week.filter(day => !isWeekend(day.date)) : week;
  const { gap, strips: layouts } = layoutStrips(height, weeks.map(week => ({
    timed: shown(week).some(day => day.parts.length > 0), allDayRows: Math.max(0, ...shown(week).map(day => day.allDay.length)),
  })));

  const names = useMemo(() => new Map(strips.flatMap(strip => strip.calendars.map(calendar => [calendar.id, calendar.name]))), [strips]);
  const handlers: Handlers = {
    timezone, onOpen, onMore,
    describe: event => [event.title, eventTimeRange(event, timezone), event.calendar_id && names.get(event.calendar_id)].filter(Boolean).join(', '),
  };
  const days = shown(weeks[0]);
  const columns = `repeat(${days.length}, minmax(0, 1fr))${work ? ' minmax(0, 0.62fr)' : ''}`;
  const isNow = (day: WeekDay) => now >= day.at && now < day.at + 24;
  const drawn = strips.map((strip, at) => ({ strip, layout: layouts[at], at })).filter(entry => entry.layout.mode !== 'joined');
  // A calendar dragged from the list or from a strip's edge: every strip takes it, and so does every place between two.
  const dragging = !!useDndContext().active;
  const reach = (layout: StripLayout | undefined) => layout ? Math.min(BETWEEN_REACH, layout.height / 4) : 0;

  return (
    <div ref={measure} className={cn('flex flex-col', className)} style={{ minHeight: MIN_HEIGHT }}>
      <div className="grid h-8 shrink-0 items-center text-[13px] text-muted-foreground" style={{ gridTemplateColumns: `${gutter}px ${columns}` }}>
        <span />
        {days.map(day => {
          const selected = isSameDay(day.date, view.selectedDate);
          return (
            <button key={day.at} type="button" onClick={() => view.selectDay(day.date)} aria-label={dayLabel(weeks, day)} aria-pressed={selected} aria-current={isNow(day) ? 'date' : undefined}
              className={cn('tap-area ml-1.5 h-6 justify-self-start rounded-full px-2 tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isNow(day) ? 'bg-accent font-semibold text-accent-foreground hover:text-accent-foreground' : selected && 'bg-muted font-semibold text-foreground')}>
              {formatPattern(day.date, 'EEE d')}
            </button>
          );
        })}
        {work && <span className="ml-1.5 px-2">{t('Weekend')}</span>}
      </div>
      {drawn.map(({ strip, layout, at }, order) => {
        // The last ribbon of a page too low for all of them stands for every strip from its place on.
        const joined = layout.mode === 'ribbon' && layout.joins ? strips.slice(at) : [strip];
        const week = weeks[at].map((day, index) => joined.length === 1 ? day
          : { ...day, allDay: weeks.slice(at).flatMap(other => other[index].allDay), parts: weeks.slice(at).flatMap(other => other[index].parts) });
        return (
          <div key={strip.index} className="relative shrink-0" style={{ paddingTop: gap }}>
            {dragging && <Between target={stripTarget(strip.index, true)} top={-reach(drawn[order - 1]?.layout)} height={reach(drawn[order - 1]?.layout) + gap + reach(layout)} line={reach(drawn[order - 1]?.layout) + gap / 2} />}
            <Strip strip={strip} calendars={joined.flatMap(one => one.calendars)} joins={joined.length} layout={layout} week={week} work={work} named={strips.length > 1} gutter={gutter} columns={columns}
              now={now} droppable={dragging && joined.length === 1} onNew={onNew} {...handlers} />
            {dragging && order === drawn.length - 1
              && <Between target={stripTarget(joined[joined.length - 1].index + 1, true)} top={gap + layout.height - reach(layout)} height={reach(layout) + gap} line={reach(layout) + gap / 2} />}
          </div>
        );
      })}
    </div>
  );
}

/** The place between two strips, above the first or below the last: a calendar dropped here gets a strip of its own. */
function Between({ target, top, height, line }: { target: string; top: number; height: number; line: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: target, data: { target, label: t('A strip of its own') } });
  return (
    <div ref={setNodeRef} aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-20" style={{ top, height }}>
      <i className={cn('absolute inset-x-0 -translate-y-1/2', isOver ? 'h-1 rounded-full bg-accent' : 'border-t-2 border-dashed border-accent/40')} style={{ top: line }} />
    </div>
  );
}

/** The calendars of a strip in its left edge, as many as fit; each name can be dragged to another strip. `labels` are the tops of the hour labels there. */
function Names({ calendars, room, labels = [] }: { calendars: readonly CalendarCalendar[]; room: number; labels?: number[] }) {
  const lines = Math.max(1, Math.floor((room - 10) / 18));
  const shown = calendars.slice(0, calendars.length > lines ? lines - 1 || 1 : lines);
  // A name beside an hour's label ends before it; the others have the whole edge.
  const beside = (line: number) => labels.some(top => top < 8 + line * 18 + 16 && top + 14 > 8 + line * 18);
  return (
    <div className="absolute left-2.5 right-1.5 top-2 flex flex-col gap-0.5 text-xs leading-4">
      {shown.map((calendar, line) => (
        <MailRowGrip key={calendar.id} id={`edge:${calendar.id}`} disabled={false}>
          {grip => (
            <span ref={grip.ref} onMouseDown={grip.onMouseDown} className={cn('flex min-w-0 cursor-grab items-center gap-1.5', beside(line) && 'mr-10')}>
              <i className="size-[7px] shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
              <span className="truncate">{calendar.name}</span>
            </span>
          )}
        </MailRowGrip>
      ))}
      {calendars.length > shown.length && <span className="text-muted-foreground">+{calendars.length - shown.length}</span>}
    </div>
  );
}

interface StripProps extends Handlers {
  strip: WeekStrip;
  /** The calendars drawn here: the strip's own, or those of every strip its ribbon stands for. */
  calendars: readonly CalendarCalendar[];
  joins: number;
  layout: StripLayout;
  week: WeekDay[];
  work: boolean;
  /** Several strips: each names its calendars in its edge. */
  named: boolean;
  gutter: number;
  columns: string;
  now: number;
  /** A calendar is being dragged and this strip takes it. */
  droppable: boolean;
  onNew: Props['onNew'];
}

function Strip({ strip, calendars, joins, layout, week, work, named, gutter, columns: template, now, droppable, onNew, ...handlers }: StripProps) {
  const label = calendars.map(calendar => calendar.name).join(', ') || t('Week');
  const target = stripTarget(strip.index);
  const { setNodeRef, isOver } = useDroppable({ id: target, disabled: !droppable, data: { target, label } });
  const days = work ? week.filter(day => !isWeekend(day.date)) : week;
  const columns = { gridTemplateColumns: template };
  const isNow = (day: WeekDay) => now >= day.at && now < day.at + 24;
  const all = (day: WeekDay) => [...day.allDay, ...day.parts.map(part => part.item)].map(event => ({ event, day: day.date }));
  // The weekend of a work week: both days as lines in one narrow column, each event once.
  const weekendEntries = week.filter(day => isWeekend(day.date))
    .flatMap(day => all(day).map(entry => ({ ...entry, prefix: formatPattern(day.date, 'EEEEEE') })))
    .filter((entry, index, list) => list.findIndex(other => other.event.id === entry.event.id) === index);
  const weekend = (rows: number) => work && (
    <div className="min-w-0 border-l border-border bg-foreground/[.025] px-[3px] py-1"><Lines entries={weekendEntries} rows={rows} {...handlers} /></div>
  );
  const section = (children: ReactNode, round = 'rounded-card') => (
    <section ref={setNodeRef} aria-label={label} className={cn('flex shrink-0 overflow-hidden bg-card', round, isOver && 'ring-2 ring-inset ring-accent')} style={{ height: layout.height }}>{children}</section>
  );
  const edge = (children?: ReactNode) => <div aria-hidden="true" className="relative shrink-0 border-r border-border" style={{ width: gutter }}>{children}</div>;
  const hourLabel = 'absolute right-[7px] text-[11px] leading-[14px] tabular-nums text-muted-foreground/80';
  const allDayRow = (rows: number, className: string, height: number) => (
    <div className={cn('grid shrink-0', className)} style={{ ...columns, height }}>
      {days.map(day => (
        <div key={day.at} className={cn('min-w-0 border-l border-border px-[3px] pt-[3px] first:border-l-0', isNow(day) && 'bg-accent/[.06]')}>
          <Lines entries={day.allDay.map(event => ({ event, day: day.date }))} rows={rows} {...handlers} />
        </div>
      ))}
      {work && <div className="border-l border-border bg-foreground/[.025]" />}
    </div>
  );

  if (layout.mode === 'hours') {
    const [from, to] = layout.range;
    const allDayHeight = layout.allDayRows ? layout.allDayRows * STRIP.ALLDAY_ROW + STRIP.ALLDAY_PAD : 0;
    const top = allDayHeight + STRIP.PAD / 2;
    const labels: number[] = [];
    for (let hour = from + 1; hour < to; hour++) if (hour % layout.step === 0) labels.push(hour);
    const labelTop = (hour: number) => top + (hour - from) * layout.pph - 7;
    return section(<>
      {edge(<>
        {named ? <Names calendars={calendars} room={layout.height} labels={labels.map(labelTop)} />
          : layout.allDayRows > 0 && <span className={cn(hourLabel, 'left-0.5 whitespace-nowrap text-right [&:lang(de)]:tracking-tighter')} style={{ top: 7 }}>{t('All day')}</span>}
        {labels.map(hour => <span key={hour} className={hourLabel} style={{ top: labelTop(hour) }}>{String(hour).padStart(2, '0')}:00</span>)}
      </>)}
      <div className="flex min-w-0 flex-1 flex-col">
        {layout.allDayRows > 0 && allDayRow(layout.allDayRows, 'border-b border-border', allDayHeight)}
        <div className="grid shrink-0" style={{ ...columns, height: layout.grid, marginTop: STRIP.PAD / 2 }}>
          {days.map(day => <HoursDay key={day.at} day={day} strip={layout} now={now} onNew={(date, timed) => onNew(date, timed, strip)} {...handlers} />)}
          {weekend(Math.floor((layout.grid - STRIP.PAD) / STRIP.PILL))}
        </div>
      </div>
    </>);
  }
  if (layout.mode === 'slim') {
    // No event with a time this week: only its all-day lines, low, so the other strips get the room.
    return section(<>
      {edge(named && <Names calendars={calendars} room={layout.height} />)}
      <div className="flex min-w-0 flex-1 flex-col justify-center">{allDayRow(layout.allDayRows, '[&>div]:border-transparent', Math.max(layout.allDayRows, 1) * STRIP.ALLDAY_ROW + 2)}</div>
    </>);
  }
  if (layout.mode === 'compact') {
    return section(<>
      {edge(named && <Names calendars={calendars} room={layout.height} />)}
      <div className="grid min-w-0 flex-1" style={columns}>
        {days.map(day => (
          <div key={day.at} className={cn('min-w-0 border-l border-border px-[3px] py-1 first:border-l-0', isNow(day) && 'bg-accent/[.06]')}>
            <Lines entries={all(day)} rows={layout.rows} {...handlers} />
          </div>
        ))}
        {weekend(layout.rows)}
      </div>
    </>);
  }
  // A ribbon: each day is a bar from morning to evening with its events as blocks; the day's own list names them.
  const [from, to] = STRIP.DAY;
  const x = (hour: number) => (Math.min(Math.max(hour, from), to) - from) / (to - from) * 100;
  return section(<>
    {edge(named && (
      <span className="absolute inset-y-0 left-2.5 right-1.5 flex items-center text-xs">
        {calendars.map(calendar => <i key={calendar.id} className="-mr-[3px] size-[7px] shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />)}
        <span className="ml-2.5 truncate">{joins > 1 ? t('{count} strips', { count: joins }) : `${calendars[0]?.name ?? ''}${calendars.length > 1 ? ` +${calendars.length - 1}` : ''}`}</span>
      </span>
    ))}
    <div className="grid min-w-0 flex-1" style={columns}>
      {days.map(day => (
        <button key={day.at} type="button" onClick={() => handlers.onMore(day.date)} aria-label={dayLabel([week], day)}
          className={cn('relative min-w-0 border-l border-border first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', isNow(day) && 'bg-accent/[.06]')}>
          {day.allDay.map(event => <i key={event.id} className="absolute inset-x-0.5 inset-y-[5px] rounded-[3px] opacity-35" style={{ backgroundColor: event.color }} />)}
          {day.parts.map(part => <i key={part.item.id} className="absolute inset-y-[5px] min-w-[3px] rounded-[3px]" style={{ backgroundColor: part.item.color, left: `${x(part.start)}%`, width: `${Math.max(x(part.end) - x(part.start), 3)}%` }} />)}
          {isNow(day) && <i className="absolute inset-y-px w-0.5 bg-foreground" style={{ left: `${x(now - day.at)}%` }} />}
        </button>
      ))}
      {work && <div className="border-l border-border bg-foreground/[.025]" />}
    </div>
  </>, 'rounded-[10px]');
}

/** A day's name for a screen reader, with the events every one of these weeks has on it. */
function dayLabel(weeks: WeekDay[][], day: WeekDay) {
  const count = weeks.reduce((sum, week) => { const same = week.find(other => other.at === day.at); return sum + (same ? same.allDay.length + same.parts.length : 0); }, 0);
  return dayWithEvents(day.date, count);
}
