import type { FixtureValue } from './helpers/test-types.cts';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const {
  zonedWallTimeToUtc,
  allDayDates,
  allDayRange,
  resolveUserTimeZone,
  expandCalendarObject,
  splitIcsFeed,
  MAX_FEED_OBJECTS,
  createEventIcs,
  updateEventIcs,
  removeOccurrenceIcs,
  objectUid,
} = require('../dist/src/services/calendar-ical') as typeof import('../src/services/calendar-ical');

const BERLIN_TZ = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];

function calendar(...lines: FixtureValue[]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Test//EN', ...lines, 'END:VCALENDAR'].join('\r\n');
}

const window = { windowStartMs: Date.UTC(2026, 0, 1), windowEndMs: Date.UTC(2027, 0, 1), userTimeZone: 'Europe/Berlin' };

test('time zone helpers convert wall time across DST', () => {
  assert.equal(zonedWallTimeToUtc({ year: 2026, month: 1, day: 15, hour: 9 }, 'Europe/Berlin'), Date.UTC(2026, 0, 15, 8));
  assert.equal(zonedWallTimeToUtc({ year: 2026, month: 7, day: 15, hour: 9 }, 'Europe/Berlin'), Date.UTC(2026, 6, 15, 7));
  // A time the clocks skip goes forward by the gap, east and west of Greenwich.
  assert.equal(zonedWallTimeToUtc({ year: 2027, month: 3, day: 28, hour: 2, minute: 30 }, 'Europe/Berlin'), Date.UTC(2027, 2, 28, 1, 30));
  assert.equal(zonedWallTimeToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, 'America/New_York'), Date.UTC(2027, 2, 14, 7, 30));
  assert.equal(resolveUserTimeZone('Not/AZone'), Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  assert.equal(resolveUserTimeZone('America/New_York'), 'America/New_York');
});

test('single events keep their zone, description, location and alarms', () => {
  const result = expandCalendarObject(calendar(...BERLIN_TZ,
    'BEGIN:VEVENT', 'UID:one@example.test', 'DTSTAMP:20260101T000000Z', 'SUMMARY:Planning', 'DESCRIPTION:Line one\\nLine two', 'LOCATION:Room 1',
    'DTSTART;TZID=Europe/Berlin:20260715T090000', 'DTEND;TZID=Europe/Berlin:20260715T100000',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER;RELATED=END:-PT60M', 'END:VALARM',
    'END:VEVENT'), window);
  assert.equal(result.uid, 'one@example.test');
  assert.equal(result.recurring, false);
  assert.equal(result.occurrences.length, 1);
  const [event] = result.occurrences;
  assert.equal(event.startMs, Date.UTC(2026, 6, 15, 7));
  assert.equal(event.endMs, Date.UTC(2026, 6, 15, 8));
  assert.equal(event.description, 'Line one\nLine two');
  assert.equal(event.location, 'Room 1');
  assert.deepEqual(event.reminders, [0, 15]);
  assert.equal(event.recurrenceId, '');
});

test('all-day events span local midnights in the user zone', () => {
  const [event] = expandCalendarObject(calendar('BEGIN:VEVENT', 'UID:day', 'DTSTART;VALUE=DATE:20260310', 'SUMMARY:Holiday', 'END:VEVENT'), window).occurrences;
  assert.equal(event.allDay, true);
  assert.equal(event.startMs, Date.UTC(2026, 2, 9, 23));
  assert.equal(event.endMs, Date.UTC(2026, 2, 10, 23));
});

test('an all-day event keeps its date where the clocks skip that midnight, and has none in a zone its start is no midnight in', () => {
  for (const [zone, date, start] of [['America/Santiago', '2026-09-06', Date.UTC(2026, 8, 6, 4)], ['Africa/Cairo', '2026-04-24', Date.UTC(2026, 3, 23, 22)], ['America/Santiago', '2026-09-05', Date.UTC(2026, 8, 5, 4)]] as const) {
    const [event] = expandCalendarObject(calendar('BEGIN:VEVENT', 'UID:day', `DTSTART;VALUE=DATE:${date.replace(/-/g, '')}`, 'SUMMARY:Holiday', 'END:VEVENT'), { ...window, userTimeZone: zone }).occurrences;
    assert.equal(event.startMs, start);
    assert.deepEqual(allDayDates({ all_day: 1, all_day_zone: zone }, event.startMs, event.endMs), { start_date: date, end_date: date });
    const range = allDayRange(event.startMs, event.endMs, zone);
    assert.deepEqual([String(range.start), Date.parse(String(range.end)) - Date.parse(date)], [date, 86400000]);
    assert.deepEqual(allDayDates({ all_day: 1, all_day_zone: 'Asia/Tokyo' }, event.startMs, event.endMs), {});
  }
});

test('an all-day series saved or moved for all dates around a clock change stays as many days long', () => {
  // The day the clocks go forward: at 02:00 in Berlin, at midnight (which that day has not) in Santiago and Havana.
  for (const [userTimeZone, change] of [['Europe/Berlin', '2027-03-28'], ['America/Santiago', '2027-09-05'], ['America/Havana', '2027-03-14']] as const) {
    const day = (offset: number) => new Date(Date.parse(change) + offset * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
    const midnight = (offset: number) => expandCalendarObject(calendar('BEGIN:VEVENT', 'UID:day', `DTSTART;VALUE=DATE:${day(offset)}`, 'END:VEVENT'),
      { windowStartMs: 0, windowEndMs: Date.UTC(2100, 0, 1), userTimeZone }).occurrences[0].startMs;
    for (const length of [1, 2]) {
      // Weekly, from one week before the change or on it, with a date removed; the date a week or more later is the one saved.
      for (const [first, from, to] of [[0, 14, 14], [0, 14, 16], [-7, 0, 0], [-7, 0, 2], [-7, 14, 12], [-14, -7, 0]]) {
        const series = calendar('BEGIN:VEVENT', 'UID:s', 'SUMMARY:Fair', `DTSTART;VALUE=DATE:${day(first)}`, `DTEND;VALUE=DATE:${day(first + length)}`, 'RRULE:FREQ=WEEKLY;COUNT=5', `EXDATE;VALUE=DATE:${day(first + 21)}`, 'END:VEVENT');
        const saved = updateEventIcs(series, { startMs: midnight(to), endMs: midnight(to + length) - 60000, allDay: true }, { recurrenceId: day(from), scope: 'series', previousStartMs: midnight(from), userTimeZone });
        const by = to - from;
        assert.deepEqual([/DTSTART;VALUE=DATE:(\d+)/, /DTEND;VALUE=DATE:(\d+)/, /EXDATE;VALUE=DATE:(\d+)/].map(line => line.exec(saved)?.[1]),
          [day(first + by), day(first + by + length), day(first + by + 21)], `${userTimeZone}, ${length} day(s), first ${first}, ${from} to ${to}`);
      }
    }
  }
});

const SERIES = calendar(...BERLIN_TZ,
  'BEGIN:VEVENT', 'UID:series', 'SUMMARY:Standup', 'DTSTART;TZID=Europe/Berlin:20260302T090000', 'DTEND;TZID=Europe/Berlin:20260302T091500',
  'RRULE:FREQ=WEEKLY;COUNT=6', 'EXDATE;TZID=Europe/Berlin:20260309T090000', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:series', 'RECURRENCE-ID;TZID=Europe/Berlin:20260316T090000', 'SUMMARY:Standup (moved)',
  'DTSTART;TZID=Europe/Berlin:20260316T110000', 'DTEND;TZID=Europe/Berlin:20260316T111500', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:series', 'RECURRENCE-ID;TZID=Europe/Berlin:20260323T090000', 'STATUS:CANCELLED',
  'DTSTART;TZID=Europe/Berlin:20260323T090000', 'DTEND;TZID=Europe/Berlin:20260323T091500', 'END:VEVENT');

test('recurring series expand with EXDATE, overrides, cancellations and DST', () => {
  const result = expandCalendarObject(SERIES, window);
  assert.equal(result.recurring, true);
  assert.equal(result.rrule, 'FREQ=WEEKLY;COUNT=6');
  const byId = Object.fromEntries(result.occurrences.map((item) => [item.recurrenceId, item]));
  assert.deepEqual(Object.keys(byId), ['20260302T080000Z', '20260316T080000Z', '20260330T070000Z', '20260406T070000Z']);
  assert.equal(byId['20260316T080000Z'].title, 'Standup (moved)');
  assert.equal(byId['20260316T080000Z'].startMs, Date.UTC(2026, 2, 16, 10));
  // After the switch to summer time 09:00 local is 07:00 UTC.
  assert.equal(byId['20260330T070000Z'].startMs, Date.UTC(2026, 2, 30, 7));
});

test('occurrence edits add an override and occurrence deletes add an EXDATE', () => {
  const edited = updateEventIcs(SERIES, { title: 'Only this one' }, { recurrenceId: '20260406T070000Z', scope: 'occurrence', userTimeZone: 'Europe/Berlin' });
  const afterEdit = expandCalendarObject(edited, window).occurrences;
  assert.equal(afterEdit.find((item) => item.recurrenceId === '20260406T070000Z')!.title, 'Only this one');
  assert.equal(afterEdit.find((item) => item.recurrenceId === '20260302T080000Z')!.title, 'Standup');

  const removed = removeOccurrenceIcs(edited, '20260406T070000Z', { userTimeZone: 'Europe/Berlin' });
  const ids = expandCalendarObject(removed, window).occurrences.map((item) => item.recurrenceId);
  assert.deepEqual(ids, ['20260302T080000Z', '20260316T080000Z', '20260330T070000Z']);
});

test('moving one occurrence of a series moves the series and its overrides', () => {
  const previousStartMs = Date.UTC(2026, 2, 30, 7);
  const moved = updateEventIcs(SERIES, { startMs: previousStartMs + 3600000, endMs: previousStartMs + 3600000 + 900000, allDay: false },
    { recurrenceId: '20260330T070000Z', scope: 'series', previousStartMs, userTimeZone: 'Europe/Berlin' });
  assert.match(moved, /DTSTART;TZID=Europe\/Berlin:20260302T100000/);
  const occurrences = expandCalendarObject(moved, window).occurrences;
  assert.equal(occurrences[0].startMs, Date.UTC(2026, 2, 2, 9));
  // Overrides follow the series by their original time and keep their own time.
  assert.equal(occurrences.length, 4);
  const override = occurrences.find((item) => item.title === 'Standup (moved)');
  assert.equal(override!.recurrenceId, '20260316T090000Z');
  assert.equal(override!.startMs, Date.UTC(2026, 2, 16, 10));
});

test('a synced series moved for all dates over a clock change keeps every date at its time by the clock, each once, whatever the server writes', () => {
  // Weekends at 09:00 from 13 March to 11 April 2027 (the clocks go forward on 28 March), two dates removed and two changed to 15:00.
  const dates = [13, 14, 20, 21, 27, 28, 34, 35, 41, 42], removed = [21, 35], changed = [20, 34];
  const text = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15);
  const local = (day: number, hour: number, minute = 0) => text(Date.UTC(2027, 2, day, hour, minute));
  const inZone = (zone: string, day: number, hour: number, minute = 0) => { const date = new Date(Date.UTC(2027, 2, day)); return zonedWallTimeToUtc({ year: 2027, month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour, minute }, zone); };
  const utc = (zone: string, day: number, hour: number) => `:${text(inZone(zone, day, hour))}Z`;
  const named = (tzid: string) => (day: number, hour: number) => `;TZID=${tzid}:${local(day, hour)}`;
  const windows = 'W. Europe Standard Time';
  type Form = (day: number, hour: number) => string;
  const shapes: [string, string, string[], Form, Form][] = [
    ['CalDAV and Google', 'Europe/Berlin', BERLIN_TZ, named('Europe/Berlin'), named('Europe/Berlin')],
    ['an Exchange zone name, single dates in UTC', 'Europe/Berlin', BERLIN_TZ.map(line => line.replace('Europe/Berlin', windows)), named(windows), (day, hour) => utc('Europe/Berlin', day, hour)],
    ['a zone named but not described', 'Europe/Berlin', [], named('Europe/Berlin'), named('Europe/Berlin')],
    ['no zone', 'Europe/Berlin', [], (day, hour) => `:${local(day, hour)}`, (day, hour) => `:${local(day, hour)}`],
    ['UTC', 'UTC', [], (day, hour) => utc('UTC', day, hour), (day, hour) => utc('UTC', day, hour)],
  ];
  for (const [shape, zone, head, written, single] of shapes) {
    // The end is the last date itself; where the times name no known zone, the evening of that day.
    const series = calendar(...head, 'BEGIN:VEVENT', 'UID:w', 'SUMMARY:Duty', `DTSTART${written(13, 9)}`, `DTEND${written(13, 10)}`, `RRULE:FREQ=WEEKLY;BYDAY=SA,SU;UNTIL${utc(zone, 42, head.length || zone === 'UTC' ? 9 : 20).replace(':', '=')}`,
      ...removed.map(day => `EXDATE${single(day, 9)}`), 'END:VEVENT',
      ...changed.flatMap(day => ['BEGIN:VEVENT', 'UID:w', `RECURRENCE-ID${single(day, 9)}`, 'SUMMARY:Changed', `DTSTART${written(day, 15)}`, `DTEND${written(day, 16)}`, 'END:VEVENT']));
    const range = { ...window, windowStartMs: Date.UTC(2027, 0, 1), windowEndMs: Date.UTC(2027, 11, 31) };
    assert.equal(expandCalendarObject(series, range).occurrences.length, 8, shape);
    // Saturday to Sunday onto the change and back, two weeks earlier and later at another time, and the time alone.
    for (const [from, to, hour, minute] of [[27, 28, 9, 0], [28, 27, 9, 0], [34, 20, 10, 30], [14, 35, 8, 0], [28, 28, 11, 0]] as const) {
      const [previousStartMs, startMs] = [inZone(zone, from, 9), inZone(zone, to, hour, minute)];
      const moved = expandCalendarObject(updateEventIcs(series, { startMs, endMs: startMs + 3600000, allDay: false },
        { recurrenceId: `${text(previousStartMs)}Z`, scope: 'series', previousStartMs, userTimeZone: 'Europe/Berlin' }), range).occurrences;
      const at = (day: number) => inZone(zone, day + to - from, hour, minute);
      assert.deepEqual(moved.map(date => [date.recurrenceId, date.title, new Date(date.startMs).toISOString(), date.endMs - date.startMs]).sort(),
        dates.filter(day => !removed.includes(day)).map(day => [`${text(at(day))}Z`, changed.includes(day) ? 'Changed' : 'Duty', new Date(changed.includes(day) ? inZone(zone, day, 15) : at(day)).toISOString(), 3600000]).sort(),
        `${shape}: ${from} to ${to}`);
    }
  }
});

test('a synced series on fixed days of the month or year keeps its day: a move of all dates to another day is refused, another time of day is not', () => {
  const [startMs, day] = [Date.UTC(2027, 0, 11, 9), 86400000];
  const save = (rule: string, by: number) => updateEventIcs(calendar('BEGIN:VEVENT', 'UID:m', 'DTSTART:20270111T090000Z', 'DTEND:20270111T100000Z', `RRULE:${rule}`, 'END:VEVENT'),
    { startMs: startMs + by, endMs: startMs + by + 3600000, allDay: false }, { recurrenceId: '20270111T090000Z', scope: 'series', previousStartMs: startMs, userTimeZone: 'Europe/Berlin' });
  for (const rule of ['FREQ=MONTHLY;BYDAY=2MO', 'FREQ=MONTHLY;BYMONTHDAY=11', 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2', 'FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=11']) {
    assert.throws(() => save(rule, day), { code: 'CALENDAR_READ_ONLY', status: 403 }, rule);
    assert.match(save(rule, 3600000), /DTSTART:20270111T100000Z/, rule);
  }
  // Made all day: on another day, or with a removed date, its dates would no longer fit.
  const allDay = (day: number, ...lines: string[]) => updateEventIcs(calendar('BEGIN:VEVENT', 'UID:a', 'DTSTART:20270111T090000Z', 'DTEND:20270111T100000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO', ...lines, 'END:VEVENT'),
    { startMs: Date.UTC(2027, 0, day), endMs: Date.UTC(2027, 0, day + 1) - 60000, allDay: true }, { recurrenceId: '20270111T090000Z', scope: 'series', previousStartMs: startMs, userTimeZone: 'UTC' });
  assert.throws(() => allDay(12), { code: 'CALENDAR_READ_ONLY' });
  assert.throws(() => allDay(11, 'EXDATE:20270118T090000Z'), { code: 'CALENDAR_READ_ONLY' });
  assert.match(allDay(11), /DTSTART;VALUE=DATE:20270111/);
  // Without named days the rule follows its first date.
  for (const rule of ['FREQ=MONTHLY', 'FREQ=YEARLY', 'FREQ=WEEKLY;BYDAY=MO', 'FREQ=DAILY;INTERVAL=3']) assert.match(save(rule, day), /DTSTART:20270112T090000Z/, rule);
});

test('created events round-trip through expansion', () => {
  const startMs = Date.UTC(2026, 4, 12, 10);
  const { uid, ics } = createEventIcs({ title: 'Review', description: 'Notes', location: null, startMs, endMs: startMs + 3600000, allDay: false, reminders: [10] },
    { userTimeZone: 'Europe/Berlin' });
  assert.equal(objectUid(ics), uid);
  const [event] = expandCalendarObject(ics, window).occurrences;
  assert.equal(event.title, 'Review');
  assert.equal(event.startMs, startMs);
  assert.deepEqual(event.reminders, [10]);

  const allDay = createEventIcs({ title: 'Trip', startMs: Date.UTC(2026, 5, 1, 22), endMs: Date.UTC(2026, 5, 3, 22), allDay: true }, { userTimeZone: 'Europe/Berlin' }).ics;
  assert.match(allDay, /DTSTART;VALUE=DATE:20260602/);
  assert.match(allDay, /DTEND;VALUE=DATE:20260604/);
});

test('subscription feeds are split per UID with their time zones', () => {
  const feed = splitIcsFeed(calendar('X-WR-CALNAME:Team', ...BERLIN_TZ,
    'BEGIN:VEVENT', 'UID:a', 'DTSTART:20260101T100000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'DTSTART;TZID=Europe/Berlin:20260101T100000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'RECURRENCE-ID:20260108T090000Z', 'DTSTART:20260108T120000Z', 'END:VEVENT'));
  assert.equal(feed.name, 'Team');
  assert.deepEqual(feed.objects.map((item) => item.uid), ['a', 'b']);
  assert.match(feed.objects[1].ics, /BEGIN:VTIMEZONE/);
  assert.equal((feed.objects[1].ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.equal(splitIcsFeed(feed.objects[0].ics).objects[0].etag, feed.objects[0].etag, 'Unchanged events keep their ETag');
});

test('a feed with more entries than the cap is refused as a whole, not imported in part', () => {
  const events = (count: number) => Array.from({ length: count }, (_, index) => ['BEGIN:VEVENT', `UID:event-${index}`, 'DTSTART:20260101T100000Z', 'END:VEVENT']).flat();
  assert.equal(splitIcsFeed(calendar(...events(MAX_FEED_OBJECTS))).objects.length, MAX_FEED_OBJECTS);
  const tooLarge = () => Object.assign(new Error('too large'), { code: 'ICS_TOO_LARGE' });
  assert.throws(() => splitIcsFeed(calendar(...events(MAX_FEED_OBJECTS + 1)), { tooLarge }), { code: 'ICS_TOO_LARGE' });
});
