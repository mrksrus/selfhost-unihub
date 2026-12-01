import type { GraphEvent } from '../src/services/calendar-graph';
const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { eventIcs, graphFields, fieldsOfIcs } = require('../dist/src/services/calendar-graph') as typeof import('../src/services/calendar-graph');
const { expandCalendarObject } = require('../dist/src/services/calendar-ical') as typeof import('../src/services/calendar-ical');

// A Microsoft Graph event as UniHub stores it (iCalendar text the CalDAV
// pipeline expands) and UniHub's fields as Graph takes them back.
const utc = (iso: string) => ({ dateTime: `${iso}.0000000`, timeZone: 'UTC' });
const expand = (ics: string, timeZone = 'Europe/Berlin') => expandCalendarObject(ics, { windowStartMs: Date.UTC(2026, 0, 1), windowEndMs: Date.UTC(2028, 0, 1), userTimeZone: timeZone });
const event = (fields: Partial<GraphEvent>): GraphEvent => ({ id: 'AAMk-1', changeKey: 'ck', type: 'singleInstance', subject: 'Planning',
  start: utc('2026-12-07T09:00:00'), end: utc('2026-12-07T10:00:00'), isAllDay: false, attendees: [], isOrganizer: true, iCalUId: 'ical-1', ...fields });

test('a single event: fields, UTC times, one reminder, UniHub\'s UID before Microsoft\'s', () => {
  const ics = eventIcs(event({ body: { content: 'Bring numbers' }, location: { displayName: 'Room 2' }, isReminderOn: true, reminderMinutesBeforeStart: 15,
    singleValueExtendedProperties: [{ id: 'String {9F3A1C52-6D2E-4B8A-A7C1-3E5D0B4F8A21} Name UniHubUid', value: 'unihub-uid' }] }), null);
  const { uid, occurrences: [one] } = expand(ics);
  assert.equal(uid, 'unihub-uid');
  assert.deepEqual([one.title, one.description, one.location, one.startMs, one.endMs, one.reminders, one.recurrenceId],
    ['Planning', 'Bring numbers', 'Room 2', Date.UTC(2026, 11, 7, 9), Date.UTC(2026, 11, 7, 10), [15], '']);
  assert.equal(expand(eventIcs(event({}), null)).uid, 'ical-1');
  assert.doesNotMatch(ics, /ORGANIZER/, 'not a meeting');
});

test('an all-day event lands on its day, also when Microsoft gives the day\'s start in another zone', () => {
  for (const [start, end] of [['2026-12-24T00:00:00', '2026-12-25T00:00:00'], ['2026-12-23T23:00:00', '2026-12-24T23:00:00'], ['2026-12-24T05:00:00', '2026-12-25T05:00:00']]) {
    const [day] = expand(eventIcs(event({ isAllDay: true, start: utc(start), end: utc(end) }), null)).occurrences;
    assert.equal(day.allDay, true);
    assert.equal(new Date(day.startMs).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' }), '2026-12-24');
  }
  // A mailbox at +13:00: Outlook's day from its own midnight, UniHub's own from UTC midnight.
  for (const [start, end] of [['2026-11-30T11:00:00', '2026-12-01T11:00:00'], ['2026-12-01T00:00:00', '2026-12-02T00:00:00']]) {
    const [day] = expand(eventIcs(event({ isAllDay: true, start: utc(start), end: utc(end) }), null, 'Pacific/Auckland'), 'Pacific/Auckland').occurrences;
    assert.equal(new Date(day.startMs).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' }), '2026-12-01');
  }
});

test('a series: every listed date, a changed date under its original start, a cancelled one and a cancelled first date missing', () => {
  const master = event({ type: 'seriesMaster', subject: 'Weekly' });
  const date = (day: number, fields: Partial<GraphEvent> = {}) => event({ id: `AAMk-1-${day}`, type: 'occurrence', subject: 'Weekly',
    start: utc(`2026-12-${day}T09:00:00`), end: utc(`2026-12-${day}T10:00:00`), originalStart: `2026-12-${day}T09:00:00Z`, ...fields });
  // The 7th (the series' first date) was cancelled, the 14th moved to 11:00, the 21st kept, the 28th cancelled.
  const ics = eventIcs(master, [date(14, { type: 'exception', subject: 'Weekly (late)', start: utc('2026-12-14T11:00:00'), end: utc('2026-12-14T12:00:00') }), date(21)]);
  const { occurrences } = expand(ics);
  assert.deepEqual(occurrences.map(item => [item.recurrenceId, item.title, new Date(item.startMs).toISOString()]), [
    ['20261214T090000Z', 'Weekly (late)', '2026-12-14T11:00:00.000Z'],
    ['20261221T090000Z', 'Weekly', '2026-12-21T09:00:00.000Z'],
  ]);
});

test('a meeting is marked, and its join address is added to its notes once', () => {
  const join = 'https://teams.example.test/l/meetup-join/1';
  const meeting = event({ attendees: [{}], organizer: { emailAddress: { address: 'sam@contoso.example.test' } }, body: { content: 'Agenda' }, onlineMeeting: { joinUrl: join } });
  const ics = eventIcs(meeting, null);
  assert.match(ics, /\nORGANIZER:mailto:sam@contoso\.example\.test/);
  assert.equal(expand(ics).occurrences[0].description, `Agenda\n${join}`);
  assert.equal(expand(eventIcs({ ...meeting, body: { content: `Join: ${join}` } }, null)).occurrences[0].description, `Join: ${join}`);
  assert.match(eventIcs(event({ isOrganizer: false }), null), /\nORGANIZER:/, 'someone else\'s event in the calendar is a meeting too');
  assert.doesNotMatch(eventIcs(event({ onlineMeeting: { joinUrl: join } }), null), /teams/, 'an editable event\'s notes stay as they are');
});

test('an event UniHub cannot read throws; a cancelled one has no dates', () => {
  assert.throws(() => eventIcs(event({ start: undefined }), null));
  assert.throws(() => eventIcs(event({ start: { dateTime: '2026-12-07T09:00:00', timeZone: 'W. Europe Standard Time' } }), null));
  assert.deepEqual(expand(eventIcs(event({ isCancelled: true }), null)).occurrences, []);
});

test('fields back to Graph: UTC, midnight to midnight for all-day, the first reminder, only what changed', () => {
  assert.deepEqual(graphFields({ title: 'Dentist' }, 'Europe/Berlin'), { subject: 'Dentist' });
  assert.deepEqual(graphFields({ startMs: Date.UTC(2026, 11, 7, 8), endMs: Date.UTC(2026, 11, 7, 9), allDay: false, reminders: [10, 60] }, 'Europe/Berlin'), {
    isAllDay: false, start: { dateTime: '2026-12-07T08:00:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-07T09:00:00', timeZone: 'UTC' },
    isReminderOn: true, reminderMinutesBeforeStart: 10 });
  // An all-day day as UniHub stores it in Berlin: from 23:00 UTC the day before.
  assert.deepEqual(graphFields({ startMs: Date.UTC(2026, 11, 23, 23), endMs: Date.UTC(2026, 11, 24, 23), allDay: true, reminders: [] }, 'Europe/Berlin'), {
    isAllDay: true, start: { dateTime: '2026-12-24T00:00:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-25T00:00:00', timeZone: 'UTC' }, isReminderOn: false });
  const fields = fieldsOfIcs(eventIcs(event({ isReminderOn: true, reminderMinutesBeforeStart: 5, location: { displayName: 'Room 2' } }), null), 'UTC');
  assert.deepEqual(graphFields(fields, 'UTC'), { subject: 'Planning', body: { contentType: 'text', content: '' }, location: { displayName: 'Room 2' },
    isAllDay: false, start: { dateTime: '2026-12-07T09:00:00', timeZone: 'UTC' }, end: { dateTime: '2026-12-07T10:00:00', timeZone: 'UTC' },
    isReminderOn: true, reminderMinutesBeforeStart: 5 });
});
