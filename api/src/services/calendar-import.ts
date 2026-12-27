import { davRequest } from '../security/caldav-transport';
import { normalizeIcsFeedUrl, validateDavUrlPolicy } from './caldav';
import crypto from 'node:crypto';
import { badRequest } from '../http/errors';
import { withTransaction } from './transactions';
import { ensureDefaultLocalCalendarForUser } from './calendar';
import { expandCalendarObject, resolveUserTimeZone, splitIcsFeed } from './calendar-ical';

// A file is an independent local snapshot. Never execute alarms, follow URLs or send replies on import.
export async function importCalendar(userId: string, input: { ics?: unknown; timeZone?: unknown; name?: unknown }) {
  const invalid = () => badRequest('CALENDAR_FILE_INVALID', 'Choose an iCalendar file with up to 100 individual events. For repeating events use a subscription.');
  const raw = typeof input?.ics === 'string' ? input.ics.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '') : null;
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 512 * 1024 || !/^BEGIN:VCALENDAR\s*$/im.test(raw) ||
    (raw.match(/^BEGIN:VEVENT\s*$/gim)?.length ?? 0) > 100 ||
    // A time zone's daylight-saving rules are RRULE lines too; only an event's own rules make it repeat.
    /^(RRULE|RDATE|RECURRENCE-ID|BEGIN:VTODO|METHOD:(?!PUBLISH\b|REQUEST\b))/im.test(raw.replace(/^BEGIN:VTIMEZONE[ \t]*$(?:(?!^BEGIN:VTIMEZONE)[\s\S])*?^END:VTIMEZONE[ \t]*$/gim, ''))) throw invalid();
  const zone = resolveUserTimeZone(input.timeZone);
  const parse = () => {
    const { name, objects } = splitIcsFeed(raw);
    if (!objects.length || objects.length > 100) throw invalid();
    const entries = objects.map(({ ics }) => {
      const result = expandCalendarObject(ics, { userTimeZone: zone, windowStartMs: -8640000000000000, windowEndMs: 8640000000000000, maxOccurrences: 2 });
      const entry = result.occurrences[0];
      if (result.recurring || result.occurrences.length !== 1 || !entry || entry.cancelled || !Number.isFinite(entry.startMs) || !Number.isFinite(entry.endMs)) throw invalid();
      return entry;
    });
    if (entries.length !== raw.match(/^BEGIN:VEVENT\s*$/gim)?.length) throw invalid();
    return { name, entries };
  };
  let parsed;
  try { parsed = parse(); } catch { throw invalid(); }
  const { entries } = parsed;
  const name = ((typeof input.name === 'string' && input.name.trim()) || parsed.name || 'Imported calendar').slice(0, 100);
  const id = crypto.randomUUID();
  await withTransaction(async cx => {
    const { accountId } = await ensureDefaultLocalCalendarForUser(userId, cx);
    await cx.execute(`INSERT INTO calendar_calendars (id, user_id, account_id, name, color, is_visible, auto_todo_enabled, read_only, is_primary)
      VALUES (?, ?, ?, ?, '#2563eb', TRUE, FALSE, FALSE, FALSE)`, [id, userId, accountId, name]);
    for (const entry of entries) {
      await cx.execute(`INSERT INTO calendar_events
        (id, user_id, calendar_id, title, description, location, start_time, end_time, all_day, all_day_zone, is_todo_only, reminders)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, '[]')`,
      [crypto.randomUUID(), userId, id, entry.title, entry.description, entry.location, new Date(entry.startMs), new Date(entry.endMs), entry.allDay, entry.allDay ? zone : null]);
    }
  });
  return { calendarId: id, count: entries.length, name };
}

// Discover only an explicit calendar link. The user reviews it before Connect fetches that feed.
export async function discoverFeed(input: { url?: unknown; html?: unknown }) {
  const missing = () => badRequest('NO_CALENDAR_LINK', 'No single iCalendar link found. Use the calendar’s iCal or webcal subscription address.');
  const limit = 512 * 1024;
  let page = input?.html;
  let base: string | undefined;
  if (typeof input?.url === 'string') {
    try {
      base = normalizeIcsFeedUrl(input.url);
      if ((await validateDavUrlPolicy(base)).error) throw missing();
      const response = await davRequest(base, { method: 'GET', anonymous: true, accept: 'text/html, text/calendar', maxBytes: limit });
      page = response.text;
    } catch { throw missing(); }
  }
  if (typeof page !== 'string' || Buffer.byteLength(page) > limit) throw missing();
  const links = new Set<string>();
  for (const [tag] of page.matchAll(/<(?:a|link)\s[^<>]{1,4096}>/gi)) {
    const href = /\shref\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag);
    const raw = (href?.[1] ?? href?.[2] ?? '').replace(/&amp;/gi, '&');
    if (!raw || !(/^webcals?:/i.test(raw) || /\.ics(?:[?#]|$)/i.test(raw) || /\stype\s*=\s*['"]text\/calendar['"]/i.test(tag))) continue;
    try {
      const link = new URL(raw, base);
      if (link.username || link.password || !['https:', 'webcal:', 'webcals:'].includes(link.protocol)) continue;
      links.add(normalizeIcsFeedUrl(link.href));
    } catch { continue; }
    if (links.size > 1) throw missing();
  }
  if (!links.size) throw missing();
  return { url: [...links][0] };
}
