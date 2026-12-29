// iCalendar (RFC 5545) reading and writing for synced calendars. Everything
// here is synchronous: ical.js keeps a process-wide timezone registry, and a
// calendar's own VTIMEZONE definitions are registered and removed again
// without yielding, so concurrent syncs never see each other's zones.
import crypto from 'crypto';
import { forbidden } from '../http/errors';

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time> & { timezone?: string };
interface WallTime { year: number; month: number; day: number; hour?: number; minute?: number; second?: number }
interface Fields {
  title?: unknown;
  description?: unknown;
  location?: unknown;
  startMs?: number;
  endMs?: number;
  allDay?: boolean;
  reminders?: unknown;
}
interface TimeOptions { allDayValue?: Time; template?: Time | null; userTimeZone?: string; tzid?: string }
interface ApplyOptions { template?: { start: Time | null; end: Time | null }; userTimeZone: string; tzid?: string }
interface Occurrence extends ReturnType<typeof occurrenceFromComponent> { recurrenceId: string }
const ICAL: typeof import('ical.js').default = require('ical.js');

const MAX_OCCURRENCES_PER_SERIES = 1000;
const MAX_RECURRENCE_STEPS = 20000;
const MAX_REMINDERS = 5;
const PRODID = '-//UniHub//Calendar//EN';
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const formatters = new Map<string, Intl.DateTimeFormat>();
function zoneFormatter(timeZone: string) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return formatters.get(timeZone)!;
}

function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try { zoneFormatter(timeZone); return true; } catch { return false; }
}

function utcToZonedFields(ms: number, timeZone: string) {
  const parts = Object.fromEntries(zoneFormatter(timeZone).formatToParts(new Date(ms))
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

function zoneOffsetMs(ms: number, timeZone: string) {
  const f = utcToZonedFields(ms, timeZone);
  return Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second) - Math.floor(ms / 1000) * 1000;
}

// Wall-clock time in an IANA zone to UTC. A time skipped by a DST change moves
// forward by the gap, as most calendar clients do.
function zonedWallTimeToUtc({ year, month, day, hour = 0, minute = 0, second = 0 }: WallTime, timeZone: string) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const guess = wall - zoneOffsetMs(wall, timeZone);
  const corrected = wall - zoneOffsetMs(guess, timeZone);
  // Skipped: neither moment shows this time, and they are the gap apart.
  return wallClock(corrected, timeZone) === wall ? corrected : Math.max(guess, corrected);
}

// A zone by its IANA name, or one an object brings with it (VTIMEZONE).
type Zone = string | InstanceType<typeof ICAL.Timezone>;
/** A moment as the zone's clock shows it, counted as UTC counts it. */
function wallClock(ms: number, zone: Zone) {
  if (typeof zone === 'string') return ms + zoneOffsetMs(ms, zone);
  const { year, month, day, hour, minute, second } = utcTime(ms).convertToZone(zone);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}
function fromWallClock(wall: number, zone: Zone) {
  const date = new Date(wall);
  const fields = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() };
  return typeof zone === 'string' ? zonedWallTimeToUtc(fields, zone) : ICAL.Time.fromData({ ...fields, isDate: false }, zone).toUnixTime() * 1000;
}
// A time moved as its clock in the zone shows it: by the edited date's move, measured on that date (the anchor), so a date on the other side of a clock change keeps its hour.
const shiftInZone = (ms: number, deltaMs: number, anchorMs: number, zone: Zone) => deltaMs === 0 ? ms
  : fromWallClock(wallClock(ms, zone) + wallClock(anchorMs + deltaMs, zone) - wallClock(anchorMs, zone), zone);

// A date's first moment in a zone: midnight, or an hour later where that night's clock change skips it.
const dayStart = ({ year, month, day }: WallTime, timeZone: string) => zonedWallTimeToUtc({ year, month, day }, timeZone);

function startsDay(ms: number, timeZone: string) {
  const { day, hour, minute, second } = utcToZonedFields(ms, timeZone);
  return (!hour && !minute && !second) || day !== utcToZonedFields(ms - 1, timeZone).day;
}

function resolveUserTimeZone(value: unknown): string {
  if (isValidTimeZone(value)) return value;
  const server = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isValidTimeZone(server) ? server : 'UTC';
}

function withCalendarTimezones<T>(root: Component, fn: () => T): T {
  const registered = [];
  try {
    for (const vtimezone of root.getAllSubcomponents('vtimezone')) {
      const tzid = vtimezone.getFirstPropertyValue('tzid') as string | null;
      if (!tzid || tzid === 'UTC' || ICAL.TimezoneService.has(tzid)) continue;
      ICAL.TimezoneService.register(new ICAL.Timezone(vtimezone));
      registered.push(tzid);
    }
    return fn();
  } finally {
    for (const tzid of registered) ICAL.TimezoneService.remove(tzid);
  }
}

// Component.toJSON() returns the live jCal array; copies must be deep.
function cloneComponent(component: Component) {
  return new ICAL.Component(JSON.parse(JSON.stringify(component.toJSON())));
}

function parseIcs(ics: unknown) {
  const text = String(ics || '');
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Not an iCalendar object');
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw new Error('Not an iCalendar object');
  return root;
}

// The zone a time is written in: UTC or the object's own VTIMEZONE; a TZID
// without one when it is an IANA name; otherwise (floating, a date) the user's.
function zoneOf(time: Time, userTimeZone: string): Zone {
  if (!time.isDate && time.zone?.tzid && time.zone.tzid !== 'floating') return time.zone;
  return !time.isDate && isValidTimeZone(time.timezone) ? time.timezone : userTimeZone;
}

function icalTimeToMillis(time: Time, userTimeZone: string) {
  if (time.isDate) return dayStart(time, userTimeZone);
  const zone = zoneOf(time, userTimeZone);
  return typeof zone === 'string' ? zonedWallTimeToUtc(time, zone) : time.toUnixTime() * 1000;
}

function recurrenceKey(time: Time | null, userTimeZone: string) {
  if (!time) return '';
  if (time.isDate) return `${String(time.year).padStart(4, '0')}${String(time.month).padStart(2, '0')}${String(time.day).padStart(2, '0')}`;
  return new Date(icalTimeToMillis(time, userTimeZone)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function text(component: Component, name: string) {
  const value = component.getFirstPropertyValue(name);
  return value == null ? '' : String(value).trim();
}

// A UID as the object has it, byte for byte: UIDs that differ only by
// surrounding spaces name different items (calendar-overlays.ts compares
// them exactly). One of only spaces is none.
function rawUid(component: Component) {
  const value = component.getFirstPropertyValue('uid');
  const raw = value == null ? '' : String(value);
  return raw.trim() ? raw : null;
}

function alarmMinutes(vevent: Component, startMs: number, endMs: number) {
  const minutes = [];
  for (const alarm of vevent.getAllSubcomponents('valarm')) {
    const action = text(alarm, 'action').toUpperCase();
    if (action && !['DISPLAY', 'AUDIO', 'EMAIL'].includes(action)) continue;
    const triggerProp = alarm.getFirstProperty('trigger');
    const trigger = triggerProp?.getFirstValue();
    if (!trigger) continue;
    let before: number | undefined;
    if (trigger instanceof ICAL.Duration) {
      const seconds = trigger.toSeconds();
      const related = String(triggerProp!.getParameter('related') || 'START').toUpperCase();
      before = related === 'END' ? -(seconds + (endMs - startMs) / 1000) / 60 : -seconds / 60;
    } else if (trigger instanceof ICAL.Time) {
      before = (startMs - trigger.toUnixTime() * 1000) / 60000;
    }
    if (Number.isFinite(before) && before! >= 0 && before! <= 525600) minutes.push(Math.round(before!));
  }
  return [...new Set(minutes)].sort((a, b) => a - b).slice(0, MAX_REMINDERS);
}

function occurrenceFromComponent(vevent: Component, startTime: Time, endTime: Time | null, userTimeZone: string) {
  const allDay = !!startTime.isDate;
  const startMs = icalTimeToMillis(startTime, userTimeZone);
  let endMs = endTime ? icalTimeToMillis(endTime, userTimeZone) : startMs;
  if (allDay && endMs <= startMs) endMs = dayStart(
    { year: startTime.year, month: startTime.month, day: startTime.day + 1 }, userTimeZone);
  if (endMs < startMs) endMs = startMs;
  return {
    title: text(vevent, 'summary').slice(0, 255) || 'Untitled event',
    description: text(vevent, 'description') || null,
    location: text(vevent, 'location').slice(0, 500) || null,
    allDay,
    startMs,
    endMs,
    reminders: alarmMinutes(vevent, startMs, endMs),
    cancelled: text(vevent, 'status').toUpperCase() === 'CANCELLED',
  };
}

function eventEnd(vevent: Component, start: Time): Time {
  const end = (vevent.getFirstPropertyValue('dtend') as Time);
  if (end) return end;
  const duration = vevent.getFirstPropertyValue('duration') as InstanceType<typeof ICAL.Duration> | null;
  if (duration) { const copy = start.clone(); copy.addDuration(duration); return copy; }
  if (start.isDate) { const copy = start.clone(); copy.adjust(1, 0, 0, 0); return copy; }
  return start;
}

// One CalDAV object holds one UID: a master VEVENT and optional exceptions
// (RECURRENCE-ID). Returns every occurrence in the window, keyed by its
// original recurrence time so a moved occurrence keeps its identity.
function expandCalendarObject(ics: unknown, { windowStartMs, windowEndMs, userTimeZone, maxOccurrences = MAX_OCCURRENCES_PER_SERIES }: { windowStartMs: number; windowEndMs: number; userTimeZone: string; maxOccurrences?: number }) {
  const root = parseIcs(ics);
  return withCalendarTimezones(root, () => {
    const vevents = root.getAllSubcomponents('vevent');
    if (!vevents.length) return { uid: null, recurring: false, rrule: null, occurrences: [] };
    const master = vevents.find(item => !item.hasProperty('recurrence-id')) || null;
    const exceptions = vevents.filter(item => item !== master && item.hasProperty('recurrence-id'));
    const uid = rawUid(master || vevents[0]);
    const occurrences: Occurrence[] = [];
    const add = (vevent: Component, start: Time, end: Time | null, key: string) => {
      const occurrence = occurrenceFromComponent(vevent, start, end, userTimeZone);
      if (occurrence.cancelled) return;
      occurrences.push({ ...occurrence, recurrenceId: key });
    };

    const recurring = !!master && (master.hasProperty('rrule') || master.hasProperty('rdate'));
    if (master && master.hasProperty('dtstart') && !recurring) {
      const start = (master.getFirstPropertyValue('dtstart') as Time);
      add(master, start, eventEnd(master, start), '');
    } else if (recurring && master.hasProperty('dtstart')) {
      const event = new ICAL.Event(master, { exceptions });
      const iterator = event.iterator();
      let next;
      let steps = 0;
      while ((next = iterator.next()) && steps++ < MAX_RECURRENCE_STEPS && occurrences.length < maxOccurrences) {
        const details = event.getOccurrenceDetails(next);
        const startMs = icalTimeToMillis(details.startDate, userTimeZone);
        if (startMs > windowEndMs && icalTimeToMillis(next, userTimeZone) > windowEndMs) break;
        const endMs = icalTimeToMillis(details.endDate, userTimeZone);
        if (endMs < windowStartMs || startMs > windowEndMs) continue;
        add(details.item.component, details.startDate, details.endDate, recurrenceKey(details.recurrenceId, userTimeZone));
      }
    }
    // Exceptions without a master (an invitation to one occurrence) are
    // ordinary events with their own identity.
    if (!master) {
      for (const vevent of exceptions) {
        const start = (vevent.getFirstPropertyValue('dtstart') as Time);
        if (start) add(vevent, start, eventEnd(vevent, start), recurrenceKey((vevent.getFirstPropertyValue('recurrence-id') as Time), userTimeZone));
      }
    }
    const rrule = recurring && master.hasProperty('rrule') ? master.getFirstProperty('rrule')!.toICALString().replace(/^RRULE:/i, '') : null;
    return { uid, recurring, rrule, occurrences };
  });
}

// An ICS feed (subscription) holds many UIDs. Split it into one object per
// UID with the feed's VTIMEZONEs, so feeds and CalDAV share the same pipeline.
// Splitting copies the feed's time zones into every entry, all on the event
// loop; past this many entries the feed is refused as a whole (the caller keeps
// the last synced copy) rather than imported in part.
const MAX_FEED_OBJECTS = 10_000;

function splitIcsFeed(ics: unknown, { tooLarge = () => new Error('Too many calendar entries') }: { tooLarge?: () => Error } = {}) {
  const root = parseIcs(ics);
  const timezones = root.getAllSubcomponents('vtimezone');
  const byUid = new Map<string, Component[]>();
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const uid = text(vevent, 'uid') || `generated-${crypto.createHash('sha256').update(vevent.toString()).digest('hex').slice(0, 32)}`;
    if (!byUid.has(uid) && byUid.size >= MAX_FEED_OBJECTS) throw tooLarge();
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid)!.push(vevent);
  }
  const name = text(root, 'x-wr-calname') || null;
  const objects = [...byUid].map(([uid, vevents]) => {
    const calendar = new ICAL.Component('vcalendar');
    calendar.addPropertyWithValue('version', '2.0');
    calendar.addPropertyWithValue('prodid', PRODID);
    for (const tz of timezones) calendar.addSubcomponent(cloneComponent(tz));
    for (const vevent of vevents) calendar.addSubcomponent(cloneComponent(vevent));
    const body = calendar.toString();
    return { uid, ics: body, etag: crypto.createHash('sha256').update(body).digest('hex').slice(0, 40) };
  });
  return { name, objects };
}

function utcTime(ms: number) {
  return ICAL.Time.fromJSDate(new Date(ms), true);
}

function dateInZone(ms: number, timeZone: string, addDays = 0) {
  const f = utcToZonedFields(ms, timeZone);
  const date = new Date(Date.UTC(f.year, f.month - 1, f.day + addDays));
  return ICAL.Time.fromData({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), isDate: true });
}

// All-day events are stored from local midnight to the next local midnight.
// The end date is exclusive in iCalendar; an end at a non-midnight time on a
// later day (a hand-entered range) still covers that last day.
function allDayRange(startMs: number, endMs: number, timeZone: string) {
  const start = dateInZone(startMs, timeZone);
  let end = dateInZone(endMs, timeZone, startsDay(endMs, timeZone) ? 0 : 1);
  if (end.compare(start) <= 0) end = dateInZone(startMs, timeZone, 1);
  return { start, end };
}

/** Whole days between two dates. */
const daysBetween = (from: Time, to: Time) => (to.toUnixTime() - from.toUnixTime()) / 86400;
/** The first moment of the day that many days after the one a moment falls on. */
const daysAfter = (ms: number, days: number, timeZone: string) => icalTimeToMillis(dateInZone(ms, timeZone, days), timeZone);

/** The end (or, from a new end, the start) that keeps an all-day event as many days long as it was; zone: the new times', from: the old ones'. */
function allDaySameLength(moved: { startMs: number } | { endMs: number }, old: { startMs: number; endMs: number }, from: string, zone: string) {
  const { start, end } = allDayRange(old.startMs, old.endMs, from);
  const days = daysBetween(start, end);
  return 'startMs' in moved ? daysAfter(moved.startMs, days, zone) : daysAfter(moved.endMs - 1, 1 - days, zone);
}

interface AllDayRow { all_day?: unknown; all_day_zone?: unknown; [column: string]: unknown }
/** The zone an all-day row's midnights are written in; null when it is not known: none kept, or one the row's start is no midnight in (or the row has times). */
const allDayZone = (row: AllDayRow, startMs: number | null) => Number(row.all_day) && startMs !== null && isValidTimeZone(row.all_day_zone) && startsDay(startMs, row.all_day_zone) ? row.all_day_zone : null;

/** The dates an all-day row covers, both inclusive, the same for everyone; nothing for a row without a known zone. */
function allDayDates(row: AllDayRow, startMs: number | null, endMs: number | null): { start_date?: string; end_date?: string } {
  const zone = allDayZone(row, startMs);
  if (!zone || startMs === null || endMs === null) return {};
  const pad = (value: number, digits = 2) => String(value).padStart(digits, '0');
  const dateOf = (ms: number) => { const { year, month, day } = utcToZonedFields(ms, zone); return `${pad(year, 4)}-${pad(month)}-${pad(day)}`; };
  return { start_date: dateOf(startMs), end_date: dateOf(Math.max(startMs, endMs - 1)) };
}

/** An all-day event's times moved to another zone: from midnight to midnight there, on the same dates. */
function allDayIn(startMs: number, endMs: number, from: string, to: string) {
  const { start, end } = allDayRange(startMs, endMs, from);
  return { startMs: icalTimeToMillis(start, to), endMs: icalTimeToMillis(end, to) };
}

// Write a time in the zone the server copy used, or without one as it had it
// (read as the user's), so a recurring series keeps following its own DST
// rules; otherwise write UTC.
function setTimeProperty(vevent: Component, name: string, ms: number, { allDayValue, template, userTimeZone, tzid: zone }: TimeOptions) {
  vevent.removeAllProperties(name);
  if (allDayValue) {
    vevent.addPropertyWithValue(name, allDayValue);
    return;
  }
  const tzid = zone ?? (template && !template.isDate ? (template.zone?.tzid !== 'floating' ? template.zone?.tzid : (template as Time & { timezone?: string }).timezone) : null);
  const property = new ICAL.Property(name, vevent);
  if (tzid && tzid !== 'UTC' && ICAL.TimezoneService.has(tzid)) {
    property.setValue(utcTime(ms).convertToZone(ICAL.TimezoneService.get(tzid)));
    property.setParameter('tzid', tzid);
  } else if (tzid && tzid !== 'UTC' && isValidTimeZone(tzid)) {
    const f = utcToZonedFields(ms, tzid);
    property.setValue(ICAL.Time.fromData({ ...f, isDate: false }));
    property.setParameter('tzid', tzid);
  } else if (userTimeZone && !tzid && template && !template.isDate && template.zone?.tzid === 'floating') {
    property.setValue(ICAL.Time.fromData({ ...utcToZonedFields(ms, userTimeZone), isDate: false }));
  } else {
    property.setValue(utcTime(ms));
  }
  vevent.addProperty(property);
}

function setText(vevent: Component, name: string, value: unknown) {
  vevent.removeAllProperties(name);
  if (value != null && String(value).trim() !== '') vevent.addPropertyWithValue(name, String(value));
}

function setAlarms(vevent: Component, reminders: unknown) {
  for (const alarm of vevent.getAllSubcomponents('valarm')) vevent.removeSubcomponent(alarm);
  const values = [...new Set((Array.isArray(reminders) ? reminders : []).map(Number)
    .filter(value => Number.isSafeInteger(value) && value >= 0 && value <= 525600))].slice(0, MAX_REMINDERS);
  for (const minutes of values) {
    const alarm = new ICAL.Component('valarm');
    alarm.addPropertyWithValue('action', 'DISPLAY');
    alarm.addPropertyWithValue('description', 'Reminder');
    alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-minutes * 60));
    vevent.addSubcomponent(alarm);
  }
}

function touch(vevent: Component) {
  const now = utcTime(Date.now());
  vevent.updatePropertyWithValue('dtstamp', now);
  vevent.updatePropertyWithValue('last-modified', now);
  const sequence = Number(vevent.getFirstPropertyValue('sequence')) || 0;
  vevent.updatePropertyWithValue('sequence', sequence + 1);
}

function applyFields(vevent: Component, fields: Fields, { template, userTimeZone, tzid }: ApplyOptions) {
  if (fields.title !== undefined) setText(vevent, 'summary', fields.title);
  if (fields.description !== undefined) setText(vevent, 'description', fields.description);
  if (fields.location !== undefined) setText(vevent, 'location', fields.location);
  if (fields.startMs !== undefined && fields.endMs !== undefined) {
    vevent.removeAllProperties('duration');
    if (fields.allDay) {
      const range = allDayRange(fields.startMs, fields.endMs, userTimeZone);
      setTimeProperty(vevent, 'dtstart', fields.startMs, { allDayValue: range.start });
      setTimeProperty(vevent, 'dtend', fields.endMs, { allDayValue: range.end });
    } else {
      setTimeProperty(vevent, 'dtstart', fields.startMs, { template: template?.start, userTimeZone, tzid });
      setTimeProperty(vevent, 'dtend', fields.endMs, { template: template?.end || template?.start, userTimeZone, tzid });
    }
  }
  if (fields.reminders !== undefined) setAlarms(vevent, fields.reminders);
  touch(vevent);
}

// rrule: a repeating event (a UniHub series), its times in userTimeZone (TZID)
// so a series keeps its wall-clock time across DST; the zone is also the
// calendar's X-WR-TIMEZONE, which places an all-day series' dates.
function createEventIcs(fields: Fields, { uid = crypto.randomUUID(), userTimeZone, rrule }: { uid?: string; userTimeZone: string; rrule?: string }) {
  const calendar = new ICAL.Component('vcalendar');
  calendar.addPropertyWithValue('version', '2.0');
  calendar.addPropertyWithValue('prodid', PRODID);
  if (rrule) calendar.addPropertyWithValue('x-wr-timezone', userTimeZone);
  const vevent = new ICAL.Component('vevent');
  vevent.addPropertyWithValue('uid', uid);
  vevent.addPropertyWithValue('created', utcTime(Date.now()));
  calendar.addSubcomponent(vevent);
  applyFields(vevent, fields, { userTimeZone, tzid: rrule && userTimeZone !== 'UTC' ? userTimeZone : undefined });
  if (rrule) vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(rrule));
  vevent.updatePropertyWithValue('sequence', 0);
  return { uid, ics: calendar.toString() };
}

function findMaster(root: Component) {
  return root.getAllSubcomponents('vevent').find(item => !item.hasProperty('recurrence-id')) || null;
}

function findException(root: Component, recurrenceId: string, userTimeZone: string) {
  return root.getAllSubcomponents('vevent').find(item => item.hasProperty('recurrence-id')
    && recurrenceKey((item.getFirstPropertyValue('recurrence-id') as Time), userTimeZone) === recurrenceId) || null;
}

// The original recurrence time in the form of the master's DTSTART (same
// value type and zone), as RECURRENCE-ID and EXDATE require.
function recurrenceTimeLike(master: Component, recurrenceId: string, userTimeZone: string): Time | { value: Time; tzid: string | null } {
  const start = (master.getFirstPropertyValue('dtstart') as Time);
  if (/^\d{8}$/.test(recurrenceId)) {
    return ICAL.Time.fromData({ year: Number(recurrenceId.slice(0, 4)), month: Number(recurrenceId.slice(4, 6)), day: Number(recurrenceId.slice(6, 8)), isDate: true });
  }
  const ms = Date.parse(recurrenceId.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
  if (!Number.isFinite(ms)) throw Object.assign(new Error('Invalid occurrence'), { status: 400 });
  const scratch = new ICAL.Component('vevent');
  setTimeProperty(scratch, 'x-time', ms, { template: start, userTimeZone });
  const property = scratch.getFirstProperty('x-time');
  return { value: property!.getFirstValue() as Time, tzid: property!.getParameter('tzid') as string | null };
}

function addTimeProperty(vevent: Component, name: string, time: Time | { value: Time; tzid: string | null }) {
  const property = new ICAL.Property(name, vevent);
  if ('value' in time && time.value) {
    property.setValue(time.value);
    if (time.tzid) property.setParameter('tzid', time.tzid);
  } else {
    property.setValue(time);
  }
  vevent.addProperty(property);
}

// Excluded and modified occurrences are identified by their original time, so
// they move with the series; otherwise they would no longer match anything.
// Of a synced series its extra dates and what its rule names move too: the end,
// and the weekdays with the day its week starts on. (The page sends a UniHub
// series its new rule itself.) `days`: how many days later the first date is.
// A rule that names other days (the 15th, the second Monday) would no longer fit a first date on another day, and dates could vanish at the provider: refused.
function shiftSeriesDates(root: Component, master: Component, days: number, userTimeZone: string, move: (ms: number) => number, synced: boolean) {
  const moved = (time: Time) => {
    if (!(time instanceof ICAL.Time)) return time;
    if (time.isDate) {
      const copy = time.clone();
      copy.adjust(days, 0, 0, 0);
      return copy;
    }
    const scratch = new ICAL.Component('vevent');
    setTimeProperty(scratch, 'x-time', move(icalTimeToMillis(time, userTimeZone)), { template: time, userTimeZone });
    return (scratch.getFirstPropertyValue('x-time') as Time);
  };
  const shift = (component: Component, name: string) => {
    for (const property of component.getAllProperties(name)) {
      const values = property.getValues().map(moved);
      if (property.isMultiValue) property.setValues(values);
      else property.setValue(values[0]);
    }
  };
  shift(master, 'exdate');
  for (const vevent of root.getAllSubcomponents('vevent')) {
    if (vevent !== master && vevent.hasProperty('recurrence-id')) shift(vevent, 'recurrence-id');
  }
  if (!synced) return;
  shift(master, 'rdate');
  const rule = master.getFirstPropertyValue('rrule') as InstanceType<typeof ICAL.Recur> | null;
  if (!rule) return;
  const turned = (weekday: number) => ((weekday + days) % 7 + 7) % 7;
  const byDay = (rule.parts.BYDAY ?? []) as string[];
  const weekdays = ['DAILY', 'WEEKLY'].includes(rule.freq) && byDay.every(day => WEEKDAYS.includes(day));
  if (days && Object.keys(rule.parts).some(part => /^BY.*(DAY|MONTH|WEEKNO|SETPOS)$/.test(part) && !(part === 'BYDAY' && weekdays))) {
    throw forbidden('CALENDAR_READ_ONLY', 'This event repeats on fixed days of the month or year, so UniHub cannot move all its dates to another day. Do that where the calendar comes from, or move one date. Nothing was changed.');
  }
  if (weekdays && byDay.length) {
    rule.parts.BYDAY = byDay.map(day => WEEKDAYS[turned(WEEKDAYS.indexOf(day))]);
    rule.wkst = turned(rule.wkst - 1) + 1;
  }
  if (rule.until) rule.until = moved(rule.until as Time);
  master.updatePropertyWithValue('rrule', rule);
}

// Edit an existing server copy in place so properties UniHub does not show
// (attendees, organizer, categories, X- properties) are preserved.
//   scope 'series': change the master; a time change shifts the series start
//     by the same amount the edited occurrence moved.
//   scope 'occurrence': create or update the exception for one occurrence.
function updateEventIcs(ics: unknown, fields: Fields, { recurrenceId = '', scope = 'series', previousStartMs, userTimeZone, tzid }: { recurrenceId?: string; scope?: string; previousStartMs?: number | null; userTimeZone: string; tzid?: string }) {
  const root = parseIcs(ics);
  return withCalendarTimezones(root, () => {
    const master = findMaster(root);
    const recurring = !!master && (master.hasProperty('rrule') || master.hasProperty('rdate'));
    if (recurring && recurrenceId && scope === 'occurrence') {
      let exception = findException(root, recurrenceId, userTimeZone);
      if (!exception) {
        exception = cloneComponent(master);
        for (const name of ['rrule', 'rdate', 'exdate', 'exrule']) exception.removeAllProperties(name);
        exception.removeAllProperties('recurrence-id');
        addTimeProperty(exception, 'recurrence-id', recurrenceTimeLike(master, recurrenceId, userTimeZone));
        root.addSubcomponent(exception);
      }
      const start = (exception.getFirstPropertyValue('dtstart') as Time);
      applyFields(exception, fields, { template: { start, end: (exception.getFirstPropertyValue('dtend') as Time) }, userTimeZone, tzid });
      return root.toString();
    }
    const target = master || (recurrenceId ? findException(root, recurrenceId, userTimeZone) : null) || root.getFirstSubcomponent('vevent');
    if (!target) throw Object.assign(new Error('The server copy has no event'), { status: 409 });
    const start = (target.getFirstPropertyValue('dtstart') as Time);
    const end = eventEnd(target, start);
    let next = fields;
    if (recurring && fields.startMs !== undefined && Number.isFinite(previousStartMs)) {
      // Moving one occurrence of a series by N minutes moves the whole series.
      const delta = fields.startMs - previousStartMs!;
      // Every date moves by the clock its rule repeats in: UniHub's own series (tzid) by its zone's, a synced one by its DTSTART's.
      const zone = tzid ?? zoneOf(start, userTimeZone);
      const move = (ms: number) => shiftInZone(ms, delta, previousStartMs!, zone);
      const first = icalTimeToMillis(start, userTimeZone);
      let days: number;
      if (fields.allDay) {
        // Dates, not hours: a day around a clock change has 23 or 25 of them, and may begin at 01:00.
        const range = allDayRange(fields.startMs, fields.endMs!, userTimeZone);
        days = daysBetween(dateInZone(previousStartMs!, userTimeZone), range.start);
        next = { ...fields, startMs: daysAfter(first, days, userTimeZone), endMs: daysAfter(first, days + daysBetween(range.start, range.end), userTimeZone) };
      } else {
        const dayOf = (ms: number) => Math.floor(wallClock(ms, zone) / 86400000);
        days = dayOf(move(first)) - dayOf(first);
        next = { ...fields, startMs: move(first), endMs: move(first) + fields.endMs! - fields.startMs };
      }
      if (!!fields.allDay !== !!start.isDate && !tzid && (days || master.hasProperty('exdate') || root.getAllSubcomponents('vevent').length > 1)) {
        // The dates its rule, removed and changed dates name would no longer fit.
        throw forbidden('CALENDAR_READ_ONLY', 'UniHub cannot switch all dates of this event between all day and a time of day. Do that where the calendar comes from, or change one date. Nothing was changed.');
      }
      if (delta && !!fields.allDay === !!start.isDate) shiftSeriesDates(root, master, days, userTimeZone, move, !tzid);
    }
    applyFields(target, next, { template: { start, end }, userTimeZone, tzid });
    return root.toString();
  });
}

// Remove one occurrence: drop its exception and add an EXDATE to the master.
// Returns null when nothing is left, so the caller deletes the whole object.
function removeOccurrenceIcs(ics: unknown, recurrenceId: string, { userTimeZone }: { userTimeZone: string }) {
  const root = parseIcs(ics);
  return withCalendarTimezones(root, () => {
    const exception = findException(root, recurrenceId, userTimeZone);
    if (exception) root.removeSubcomponent(exception);
    const master = findMaster(root);
    if (!master) return root.getAllSubcomponents('vevent').length ? root.toString() : null;
    addTimeProperty(master, 'exdate', recurrenceTimeLike(master, recurrenceId, userTimeZone));
    touch(master);
    return root.toString();
  });
}

/** A UniHub series' rule (RRULE text) and zone (X-WR-TIMEZONE); setting rrule replaces the rule, keeping removed and changed dates. */
function seriesRule(ics: unknown, rrule?: string) {
  const root = parseIcs(ics);
  const master = findMaster(root);
  const timeZone = resolveUserTimeZone(root.getFirstPropertyValue('x-wr-timezone'));
  if (rrule !== undefined && master) {
    master.updatePropertyWithValue('rrule', ICAL.Recur.fromString(rrule));
    touch(master);
  }
  const rule = master?.getFirstProperty('rrule')?.toICALString().replace(/^RRULE:/i, '') ?? null;
  return { rrule: rule, timeZone, ics: root.toString() };
}

const UID_MAX = 500;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * An object's iCal UID as UniHub stores it (the uid columns hold 500
 * characters): exactly, never shortened, since a shortened UID names another
 * item. Null for none, and for one the columns cannot hold: such an object
 * syncs like one without a UID, each row keyed by its own id and matched by
 * no UID (calendar-sync.ts storeObject, calendar-uid-upgrade.ts).
 */
function storableObjectUid(ics: unknown) {
  const uid = objectUid(ics);
  return uid && !LONE_SURROGATE.test(uid) && Array.from(uid).length <= UID_MAX ? uid : null;
}

function objectUid(ics: unknown) {
  try {
    const root = parseIcs(ics);
    const vevent = root.getFirstSubcomponent('vevent');
    return vevent ? rawUid(vevent) : null;
  } catch {
    return null;
  }
}

export {
  isValidTimeZone,
  resolveUserTimeZone,
  zonedWallTimeToUtc,
  shiftInZone,
  utcToZonedFields,
  allDayRange,
  allDayZone,
  allDayDates,
  allDayIn,
  allDaySameLength,
  expandCalendarObject,
  splitIcsFeed,
  MAX_FEED_OBJECTS,
  createEventIcs,
  updateEventIcs,
  removeOccurrenceIcs,
  seriesRule,
  objectUid,
  storableObjectUid,
  MAX_OCCURRENCES_PER_SERIES,
};
