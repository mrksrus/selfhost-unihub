const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { eventOf, itemFields } = require('../dist/src/services/calendar-ews') as typeof import('../src/services/calendar-ews');
const { eventIcs } = require('../dist/src/services/calendar-graph') as typeof import('../src/services/calendar-graph');
const { expandCalendarObject } = require('../dist/src/services/calendar-ical') as typeof import('../src/services/calendar-ical');
const { windowsZone } = require('../dist/src/services/windows-zones') as typeof import('../src/services/windows-zones');

// Exchange's item as UniHub stores it (through the Microsoft 365 mapping) and
// UniHub's fields as Exchange takes them back.
const expand = (ics: string, timeZone = 'Pacific/Auckland') => expandCalendarObject(ics, { windowStartMs: Date.UTC(2026, 0, 1), windowEndMs: Date.UTC(2028, 0, 1), userTimeZone: timeZone });
const item = (inner: string) => `<t:ItemId Id="AAMk-1" ChangeKey="ck"/><t:Subject>Plan &amp; review &#60;b&#62;</t:Subject>${inner}<t:UID>exchange-uid</t:UID>`;

test('an item: decoded fields, UTC times, the reminder, UniHub\'s UID before Exchange\'s, a meeting marked', () => {
  const single = item('<t:Body BodyType="Text">Bring numbers</t:Body><t:ReminderIsSet>true</t:ReminderIsSet><t:ReminderMinutesBeforeStart>15</t:ReminderMinutesBeforeStart>'
    + '<t:ExtendedProperty><t:ExtendedFieldURI PropertySetId="x" PropertyName="UniHubUid" PropertyType="String"/><t:Value>unihub-uid</t:Value></t:ExtendedProperty>'
    + '<t:Start>2026-12-07T09:00:00Z</t:Start><t:End>2026-12-07T11:00:00+01:00</t:End><t:Location>Room 2</t:Location><t:CalendarItemType>Single</t:CalendarItemType>');
  const { uid, occurrences: [one] } = expand(eventIcs(eventOf(single, 'AAMk-1'), null));
  assert.deepEqual([uid, one.title, one.description, one.location, one.startMs, one.endMs, one.reminders],
    ['unihub-uid', 'Plan & review <b>', 'Bring numbers', 'Room 2', Date.UTC(2026, 11, 7, 9), Date.UTC(2026, 11, 7, 10), [15]]);
  const meeting = eventIcs(eventOf(item('<t:Start>2026-12-07T09:00:00Z</t:Start><t:End>2026-12-07T10:00:00Z</t:End><t:IsMeeting>true</t:IsMeeting>'), 'AAMk-2'), null);
  assert.equal(expand(meeting).uid, 'exchange-uid');
  assert.match(meeting, /\nATTENDEE/, 'the mark that keeps writes away');
});

test('an all-day item lands on its day in the person\'s zone; a partial or malformed one cannot be stored', () => {
  // Midnight in Auckland, as Exchange answers it in UTC.
  const allDay = item('<t:Start>2026-12-23T11:00:00Z</t:Start><t:End>2026-12-24T11:00:00Z</t:End><t:IsAllDayEvent>true</t:IsAllDayEvent>');
  const [day] = expand(eventIcs(eventOf(allDay, 'AAMk-3'), null, 'Pacific/Auckland')).occurrences;
  assert.equal(new Date(day.startMs).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' }), '2026-12-24');
  for (const broken of [item('<t:End>2026-12-07T10:00:00Z</t:End>'), item('<t:Start>yesterday</t:Start><t:End>2026-12-07T10:00:00Z</t:End>')]) {
    assert.throws(() => eventIcs(eventOf(broken, 'AAMk-4'), null));
  }
});

test('UniHub\'s fields in Exchange\'s order, escaped; all-day from midnight to midnight in the person\'s zone', () => {
  const start = Date.UTC(2026, 11, 23, 11), end = Date.UTC(2026, 11, 24, 11);
  const fields = itemFields({ title: 'A <b> & "c"', description: null, location: 'Room', startMs: start, endMs: end, allDay: true, reminders: [30, 5] }, 'Pacific/Auckland');
  assert.deepEqual(fields.map(([uri]) => uri), ['item:Subject', 'item:Body', 'item:ReminderIsSet', 'item:ReminderMinutesBeforeStart',
    'calendar:Start', 'calendar:End', 'calendar:IsAllDayEvent', 'calendar:Location']);
  assert.deepEqual(fields.map(([, xml]) => xml).slice(0, 7), ['<t:Subject>A &#60;b&#62; &#38; &#34;c&#34;</t:Subject>', '<t:Body BodyType="Text"></t:Body>',
    '<t:ReminderIsSet>true</t:ReminderIsSet>', '<t:ReminderMinutesBeforeStart>30</t:ReminderMinutesBeforeStart>',
    '<t:Start>2026-12-24T00:00:00</t:Start>', '<t:End>2026-12-25T00:00:00</t:End>', '<t:IsAllDayEvent>true</t:IsAllDayEvent>']);
  assert.deepEqual(itemFields({ startMs: start, endMs: end, allDay: false, reminders: [] }, 'Pacific/Auckland').map(([, xml]) => xml),
    ['<t:ReminderIsSet>false</t:ReminderIsSet>', '<t:Start>2026-12-23T11:00:00.000Z</t:Start>', '<t:End>2026-12-24T11:00:00.000Z</t:End>', '<t:IsAllDayEvent>false</t:IsAllDayEvent>']);
});

test('every zone Node knows has a Windows name, or UTC', () => {
  const fallback = Intl.supportedValuesOf('timeZone').filter(zone => windowsZone(zone) === 'UTC' && !/^(Etc\/)?(UTC|GMT|UCT|Universal|Zulu)/.test(zone));
  assert.ok(fallback.length <= 3, `without a Windows name: ${fallback.join(', ')}`);
  assert.deepEqual(['Europe/Berlin', 'Asia/Kolkata', 'Asia/Calcutta', 'America/New_York', 'Pacific/Auckland', 'UTC', 'Mars/Olympus'].map(windowsZone),
    ['W. Europe Standard Time', 'India Standard Time', 'India Standard Time', 'Eastern Standard Time', 'New Zealand Standard Time', 'UTC', 'UTC']);
});
