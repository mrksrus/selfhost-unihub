import { describe, expect, it } from 'vitest';
import { layoutStrips, placeBlocks, STRIP, type StripInput, type StripLayout } from '@/lib/calendar-strips';

const describeStrip = (strip: StripLayout) => strip.mode === 'hours' ? `${String(strip.range[0]).padStart(2, '0')}-${strip.range[1]}, ${strip.step} h, ${strip.pph.toFixed(1)}`
  : strip.mode === 'compact' ? `compact, ${strip.rows}` : `${strip.mode}, ${strip.height}`;
// The strips get the window's height less the page's header and padding; every strip has timed events and one all-day line.
const cell = (windowHeight: number, count: number) => describeStrip(layoutStrips(windowHeight - 120, Array.from({ length: count }, () => ({ timed: true, allDayRows: 1 }))).strips[0]);
/** One strip without all-day events whose hours are this high. */
const withGrid = (grid: number) => layoutStrips(grid + STRIP.DAY_HEAD + STRIP.GAP + STRIP.PAD, [{ timed: true, allDayRows: 0 }]).strips[0];

describe('the week\'s strips', () => {
  it('draws every window height and number of strips as the design\'s table says', () => {
    const table: Record<number, string[]> = {
      // 1, 2, 3, 4, 6 and 8 strips
      1300: ['06-22, 1 h, 69.0', '06-22, 2 h, 33.1', '08-20, 2 h, 28.2', '08-20, 2 h, 20.3', '08-20, 4 h, 12.3', '08-20, 6 h, 8.3'],
      1000: ['06-22, 1 h, 50.3', '08-20, 2 h, 31.7', '08-20, 3 h, 19.8', '08-20, 3 h, 14.0', '08-20, 6 h, 8.1', 'compact, 4'],
      900: ['06-22, 1 h, 44.0', '08-20, 2 h, 27.5', '08-20, 3 h, 17.1', '08-20, 4 h, 11.9', 'compact, 5', 'compact, 3'],
      700: ['06-22, 2 h, 31.5', '08-20, 3 h, 19.2', '08-20, 4 h, 11.5', 'compact, 6', 'compact, 3', 'compact, 2'],
      540: ['08-20, 2 h, 28.7', '08-20, 4 h, 12.5', 'compact, 5', 'compact, 4', 'compact, 2', 'ribbon, 44'],
    };
    for (const [windowHeight, row] of Object.entries(table)) {
      expect([1, 2, 3, 4, 6, 8].map(count => cell(Number(windowHeight), count)), `a window ${windowHeight} px high`).toEqual(row);
    }
  });

  it('changes its hours, its lines and its look exactly at the edges', () => {
    // The whole day needs 28 px an hour.
    expect(withGrid(448)).toMatchObject({ mode: 'hours', range: [6, 22], pph: 28 });
    expect(withGrid(447)).toMatchObject({ mode: 'hours', range: [8, 20] });
    // Hour lines are at least 40 px apart: every hour from 40 px an hour, then every 2, 3, 4 and 6 hours.
    expect([640, 639].map(grid => withGrid(grid)), '40 px an hour').toMatchObject([{ step: 1 }, { step: 2 }]);
    expect([240, 239].map(grid => withGrid(grid)), '20 px an hour').toMatchObject([{ step: 2, minEvent: 18 }, { step: 3, minEvent: 16 }]);
    expect([161, 159].map(grid => withGrid(grid)), '13.4 px an hour').toMatchObject([{ step: 3 }, { step: 4 }]);
    expect([120, 119].map(grid => withGrid(grid)), '10 px an hour').toMatchObject([{ step: 4 }, { step: 6 }]);
    // Below 8 px an hour a block is no longer where its time is.
    expect([96, 95].map(grid => withGrid(grid)), '8 px an hour').toMatchObject([{ mode: 'hours', pph: 8 }, { mode: 'compact', rows: 4 }]);
    // Compact needs room for two events a day.
    const high = (height: number) => layoutStrips(height + STRIP.DAY_HEAD + STRIP.GAP, [{ timed: true, allDayRows: 0 }]).strips[0];
    expect(high(52)).toEqual({ mode: 'compact', height: 52, rows: 2 });
    expect(high(51)).toEqual({ mode: 'ribbon', height: 48 });
  });

  it('draws a strip without timed events low, and an empty week with its hours', () => {
    const [work, holidays] = layoutStrips(900, [{ timed: true, allDayRows: 0 }, { timed: false, allDayRows: 1 }]).strips;
    expect(holidays).toEqual({ mode: 'slim', height: 40, allDayRows: 1 });
    expect(work).toMatchObject({ mode: 'hours', height: 900 - STRIP.DAY_HEAD - 2 * STRIP.GAP - 40 });
    expect(layoutStrips(900, [{ timed: false, allDayRows: 0 }]).strips[0]).toMatchObject({ mode: 'hours', range: [6, 22] });
  });

  it('is never higher than the page and never draws a strip without height', () => {
    const mixes: ((index: number) => StripInput)[] = [
      () => ({ timed: true, allDayRows: 1 }),
      index => ({ timed: index % 2 === 0, allDayRows: index % 4 }),
      index => ({ timed: index === 0, allDayRows: 5 }),
      () => ({ timed: false, allDayRows: 0 }),
    ];
    const wrong: string[] = [];
    // From the day names and one ribbon up to a tall monitor.
    for (let height = 60; height <= 2200; height += 3) {
      for (let count = 1; count <= 24; count++) {
        for (const [mix, strip] of mixes.entries()) {
          const { gap, strips } = layoutStrips(height, Array.from({ length: count }, (_, index) => strip(index)));
          const shown = strips.filter(one => one.mode !== 'joined');
          const used = STRIP.DAY_HEAD + shown.reduce((sum, one) => sum + gap + one.height, 0);
          if (strips.length !== count || used > height || shown.some(one => one.height <= 0)) wrong.push(`${height} px, ${count} strips, mix ${mix}: ${used} px`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('the blocks of a day', () => {
  const strip = { range: [8, 20] as const, pph: 20, grid: 240, minEvent: 18 };
  const part = (item: string, start: number, end: number) => ({ item, start, end });

  it('puts events at the same time side by side, also a short one drawn at its least height', () => {
    // A quarter of an hour is 5 px, drawn 18 px high: it reaches into the event that starts half an hour later.
    const { blocks } = placeBlocks([part('short', 9, 9.25), part('next', 9.5, 11), part('alone', 14, 15)], strip);
    expect(blocks.map(block => [block.item, block.column, block.columns, block.top])).toEqual([['short', 0, 2, 20], ['next', 1, 2, 30], ['alone', 0, 1, 120]]);
  });

  it('shows three side by side and counts a fourth', () => {
    const { blocks, more } = placeBlocks(['a', 'b', 'c', 'd'].map(item => part(item, 10, 11)), strip);
    expect(blocks.map(block => [block.item, block.column, block.columns])).toEqual([['a', 0, 3], ['b', 1, 3], ['c', 2, 3]]);
    expect(more).toEqual([{ top: 40, items: ['d'] }]);
  });

  it('cuts an event at the shown hours, keeps a late one inside the grid and leaves out what lies outside', () => {
    const { blocks } = placeBlocks([part('early', 6, 9), part('late', 19.75, 20), part('night', 21, 23), part('dawn', 5, 8)], strip);
    expect(blocks.map(block => [block.item, block.top, block.height, block.cutTop])).toEqual([['early', 0, 19, true], ['late', 222, 18, false]]);
  });
});
