// The week's strips: how high each strip is and how it draws, from the height the
// strips really get. A strip is the week of one stack of calendars; one strip
// holding every calendar is the ordinary week. Nothing here reads the screen, the
// zoom or the events themselves, so a week pages without its scale jumping.

/** CSS px. The hour ranges are the hours a strip shows: all of them, or the core when it is low. */
export const STRIP = {
  DAY_HEAD: 32,
  GAP: 8,
  /** Inside a strip, above and below its grid together. */
  PAD: 8,
  ALLDAY_ROW: 22,
  ALLDAY_PAD: 6,
  /** A strip without timed events. */
  SLIM_MIN: 40,
  DAY: [6, 22],
  CORE: [8, 20],
  /** Px an hour the 16-hour day needs; below it the hours narrow to the core. */
  PPH_DAY: 28,
  /** Below it a block is no longer where its time is: compact. */
  PPH_MIN: 8,
  /** Hour lines are never closer than this. */
  LINE_GAP: 40,
  STEPS: [1, 2, 3, 4, 6],
  PILL: 20,
  /** Compact shows at least two events per day. */
  COMPACT_MIN: 52,
  RIBBON_MIN: 24,
  RIBBON_MAX: 48,
  RIBBON_GAP: 4,
} as const;

export interface StripInput {
  /** An event with a time is in the shown week. */
  timed: boolean;
  /** The most all-day events any day of the week has. */
  allDayRows: number;
}

export interface HoursStrip {
  mode: 'hours';
  height: number;
  /** The height of the hours alone. */
  grid: number;
  range: readonly [number, number];
  /** Px per hour. */
  pph: number;
  /** A line stands at every clock hour this divides. */
  step: number;
  /** The least a block is high. */
  minEvent: number;
  /** All-day lines shown. */
  allDayRows: number;
}

export type StripLayout =
  | HoursStrip
  | { mode: 'compact'; height: number; /** Lines per day. */ rows: number }
  | { mode: 'slim'; height: number; allDayRows: number }
  | { mode: 'ribbon'; height: number; /** The strips this last ribbon stands for, when not all fit. */ joins?: number }
  | { mode: 'joined'; height: 0 };

const stepFor = (pph: number) => STRIP.STEPS.find(step => step * pph >= STRIP.LINE_GAP) ?? 6;
const slimHeight = (strip: StripInput) => Math.max(STRIP.SLIM_MIN, Math.min(strip.allDayRows, 2) * STRIP.ALLDAY_ROW + 14);

/**
 * @param height CSS px for the row of day names plus every strip, measured on the page.
 * @param input One entry per strip that has a shown calendar, top to bottom.
 */
export function layoutStrips(height: number, input: readonly StripInput[]): { gap: number; strips: StripLayout[] } {
  const n = input.length;
  if (!n) return { gap: STRIP.GAP, strips: [] };
  // With nothing timed anywhere the strips still show their hours: an empty week is a week.
  const anyTimed = input.some(strip => strip.timed);
  const strips = input.map(strip => ({ ...strip, timed: strip.timed || !anyTimed }));
  const timed = strips.filter(strip => strip.timed).length;
  const avail = height - STRIP.DAY_HEAD - STRIP.GAP * n;
  // A strip without timed events is drawn low and leaves its room to the others.
  const slim = strips.reduce((sum, strip) => sum + (strip.timed ? 0 : slimHeight(strip)), 0);
  const slimStrip = (strip: StripInput): StripLayout => ({ mode: 'slim', height: slimHeight(strip), allDayRows: Math.min(strip.allDayRows, 2) });

  // Hours. Every timed strip gets the same grid, so one scale holds down the page.
  const share = (avail - slim) / timed;
  const cap = share >= 360 ? 3 : share >= 200 ? 2 : 1;
  const allDay = (strip: StripInput) => {
    const rows = Math.min(strip.allDayRows, cap);
    return rows ? rows * STRIP.ALLDAY_ROW + STRIP.ALLDAY_PAD : 0;
  };
  const fixed = strips.reduce((sum, strip) => sum + (strip.timed ? allDay(strip) + STRIP.PAD : 0), 0);
  const grid = Math.floor((avail - slim - fixed) / timed);
  const range = grid / (STRIP.DAY[1] - STRIP.DAY[0]) >= STRIP.PPH_DAY ? STRIP.DAY : STRIP.CORE;
  const pph = grid / (range[1] - range[0]);
  if (pph >= STRIP.PPH_MIN) {
    return { gap: STRIP.GAP, strips: strips.map(strip => !strip.timed ? slimStrip(strip) : {
      mode: 'hours', height: grid + allDay(strip) + STRIP.PAD, grid, range, pph, step: stepFor(pph),
      minEvent: pph >= 20 ? 18 : 16, allDayRows: Math.min(strip.allDayRows, cap),
    }) };
  }

  // Compact: events as lines of time and title, all-day ones first.
  const high = Math.floor((avail - slim) / timed);
  if (high >= STRIP.COMPACT_MIN) {
    return { gap: STRIP.GAP, strips: strips.map(strip => !strip.timed ? slimStrip(strip)
      : { mode: 'compact', height: high, rows: Math.floor((high - STRIP.PAD) / STRIP.PILL) }) };
  }

  // Ribbons: one line per strip, the day as a bar from left to right. Strips
  // that do not fit even so share the last ribbon.
  const room = height - STRIP.DAY_HEAD;
  const fit = Math.max(1, Math.floor(room / (STRIP.RIBBON_MIN + STRIP.RIBBON_GAP)));
  const shown = Math.min(n, fit);
  const each = Math.min(STRIP.RIBBON_MAX, Math.floor(room / shown) - STRIP.RIBBON_GAP);
  return { gap: STRIP.RIBBON_GAP, strips: strips.map((_, index): StripLayout => index < shown - 1 || n <= fit
    ? { mode: 'ribbon', height: each }
    : index === shown - 1 ? { mode: 'ribbon', height: each, joins: n - shown + 1 } : { mode: 'joined', height: 0 }) };
}

/** A timed event's part on one day, in hours of that day (0 to 24). */
export interface DayPart<T> { item: T; start: number; end: number }

export interface Block<T> extends DayPart<T> {
  top: number;
  height: number;
  /** Its column among the blocks it overlaps, and how many columns they share. */
  column: number;
  columns: number;
  /** It began before the shown hours and is cut at their edge. */
  cutTop: boolean;
}

/** At most this many blocks stand side by side; further ones are counted. */
const MAX_COLUMNS = 3;

/**
 * Where the blocks of one day stand. Blocks whose rectangles overlap as drawn (so
 * also a short event at its least height) stand side by side, each in the first
 * free column. `more` are the groups' blocks that found no column, with the top
 * of the first one.
 */
export function placeBlocks<T>(parts: readonly DayPart<T>[], strip: Pick<HoursStrip, 'range' | 'pph' | 'grid' | 'minEvent'>): { blocks: Block<T>[]; more: { top: number; items: T[] }[] } {
  const [from, to] = strip.range;
  const items = parts.filter(part => part.end > from && part.start < to).map((part): Block<T> => {
    const height = Math.max((Math.min(part.end, to) - Math.max(part.start, from)) * strip.pph - 1, strip.minEvent);
    // A block never reaches past the grid: it is moved up instead.
    const top = Math.max(0, Math.min((Math.max(part.start, from) - from) * strip.pph, strip.grid - height));
    return { ...part, top, height, column: 0, columns: 1, cutTop: part.start < from };
  }).sort((a, b) => a.top - b.top || b.height - a.height);

  const blocks: Block<T>[] = [];
  const more: { top: number; items: T[] }[] = [];
  let group: Block<T>[] = [];
  let groupEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    for (const block of group) {
      let column = ends.findIndex(end => end <= block.top + 0.5);
      if (column < 0) column = ends.length;
      ends[column] = block.top + block.height;
      block.column = column;
    }
    const hidden = group.filter(block => block.column >= MAX_COLUMNS);
    if (hidden.length) more.push({ top: hidden[0].top, items: hidden.map(block => block.item) });
    for (const block of group) {
      block.columns = Math.min(ends.length, MAX_COLUMNS);
      if (block.column < MAX_COLUMNS) blocks.push(block);
    }
    group = [];
    groupEnd = -1;
  };
  for (const block of items) {
    if (group.length && block.top >= groupEnd - 0.5) flush();
    group.push(block);
    groupEnd = Math.max(groupEnd, block.top + block.height);
  }
  flush();
  return { blocks, more };
}
