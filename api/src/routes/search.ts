import type { RouteRequest } from '../types';
import type { RowDataPacket } from 'mysql2/promise';
import { db } from '../state';
import { getUserModules } from '../services/module-settings';
import { escapeLike } from '../services/sql';
import { defineRoutes } from '../http/route';
import { contactSearchCondition, displayName } from '../services/contacts';
import { searchBooks } from '../services/address-books';
import { reachedCalendars } from '../services/calendar-shares';
import { tr } from '../i18n';
import { currentLanguage } from '../i18n/language';
import { allDayDates } from '../services/calendar-ical';
import { parseDatetimeToMillis } from '../services/calendar';

function isoDate(value: unknown) {
  return value instanceof Date ? value.toISOString() : (value || null);
}

export = defineRoutes({
  'GET /api/search': { auth: 'user', module: null, handler: async (req: RouteRequest, userId: string) => {

    try {
      const url = new URL(req.url!, `http://${req.headers.host}`);
      const q = (url.searchParams.get('q') || '').trim();
      const requestedLimit = Number.parseInt(url.searchParams.get('limit') || '8', 10);
      const perTypeLimit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 20) : 8;

      if (q.length < 2) {
        return { query: q, results: [] };
      }

      const modules = new Map((await getUserModules(userId)).map(module => [module.id, module.enabled]));
      const queryModule = (id: string, sql: string, params: string[]): Promise<[RowDataPacket[], unknown?]> => modules.get(id) ? db.execute<RowDataPacket[]>(sql, params) : Promise.resolve([[]]);
      const like = `%${escapeLike(q)}%`;
      const contactSearch = contactSearchCondition(q);
      const [contacts] = await queryModule('contacts',
        `SELECT c.id, c.first_name, c.middle_name, c.last_name, c.display_name, c.company,
           (SELECT v.value FROM contact_values v WHERE v.contact_id = c.id AND v.kind = 'email' ORDER BY v.position LIMIT 1) AS email,
           (SELECT v.value FROM contact_values v WHERE v.contact_id = c.id AND v.kind = 'phone' ORDER BY v.position LIMIT 1) AS phone
         FROM contacts c
         WHERE c.user_id = ? AND ${contactSearch.sql}
         ORDER BY c.is_favorite DESC, c.first_name ASC, c.last_name ASC
         LIMIT ${perTypeLimit}`,
        [userId, ...contactSearch.params]
      );

      // Company and the shared books the person sees; each result names its book.
      const shared = modules.get('contacts') ? await searchBooks(userId, q, perTypeLimit) : [];

      const [emails] = await queryModule('mail',
        `SELECT id, subject, from_address, from_name, folder, received_at,
           (SELECT f.display_name FROM mail_folders f WHERE f.user_id = emails.user_id AND f.slug = emails.folder) AS folder_name
         FROM emails
         WHERE user_id = ?
           AND (
             subject LIKE ? OR from_name LIKE ? OR from_address LIKE ? OR body_text LIKE ?
           )
         ORDER BY received_at DESC
         LIMIT ${perTypeLimit}`,
        [userId, like, like, like, like]
      );

      // The person's own events and those of calendars they read; free/busy ones are not searched.
      const lang = await currentLanguage();
      const read = modules.get('calendar') ? [...await reachedCalendars(userId)].filter(([, level]) => level !== 'freebusy' && level !== 'titles').map(([id]) => id) : [];
      const [events] = await queryModule('calendar',
        // ToDo shows the events of its lists too, so a dated item is a task only when something says so: a state, a person it is given to, a group's task list.
        `SELECT e.id, e.title, e.start_time, e.end_time, e.all_day, e.all_day_zone, e.is_todo_only, e.todo_status,
           (e.is_todo_only OR (COALESCE(c.auto_todo_enabled, TRUE) AND (e.todo_status IS NOT NULL OR e.assignee_id IS NOT NULL OR c.group_id IS NOT NULL))) AS is_task
         FROM calendar_events e LEFT JOIN calendar_calendars c ON c.id = e.calendar_id
         WHERE (e.user_id = ?${read.length ? ` OR e.calendar_id IN (${read.map(() => '?').join(', ')})` : ''})
           AND (e.title LIKE ? OR e.description LIKE ? OR e.location LIKE ?)
         ORDER BY e.start_time ASC
         LIMIT ${perTypeLimit}`,
        [userId, ...read, like, like, like]
      );

      const [recordings] = await queryModule('recordings',
        `SELECT id, title, description, recorded_at, created_at
         FROM recordings
         WHERE user_id = ?
           AND (
             title LIKE ?
             OR description LIKE ?
             OR original_filename LIKE ?
             OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.chords')), '') LIKE ?
           )
         ORDER BY recorded_at DESC, created_at DESC
         LIMIT ${perTypeLimit}`,
        [userId, like, like, like, like]
      );

      const results = [
        ...contacts.map((contact) => {
          const values = [{ kind: 'email', value: contact.email || '' }, { kind: 'phone', value: contact.phone || '' }].filter(value => value.value);
          return {
            id: `contact:${contact.id}`,
            type: 'contact',
            title: displayName(contact as Parameters<typeof displayName>[0], values) || tr(lang, 'Contact'),
            subtitle: contact.email || contact.company || contact.phone || '',
            href: `/contacts?search=${encodeURIComponent(q)}`,
            entity_id: contact.id,
          };
        }),
        ...shared.map(({ book, contact }) => ({
          id: `contact:${book.id}:${contact.id}`,
          type: 'contact',
          title: contact.display_name || tr(lang, 'Contact'),
          subtitle: [book.name, contact.email || contact.company || contact.phone].filter(Boolean).join(' • '),
          href: `/contacts?book=${encodeURIComponent(book.id)}&search=${encodeURIComponent(q)}`,
          entity_id: contact.id,
          book_id: book.id,
        })),
        ...emails.map((email) => ({
          id: `email:${email.id}`,
          type: 'mail',
          title: email.subject || tr(lang, '(No subject)'),
          subtitle: `${email.from_name || email.from_address} • ${email.folder_name || email.folder}`,
          // The page names a system folder by its role, in the reader's language.
          sender: email.from_name || email.from_address,
          folder: email.folder,
          folder_name: email.folder_name || email.folder,
          href: `/mail?email=${encodeURIComponent(email.id)}`,
          entity_id: email.id,
          date: isoDate(email.received_at),
        })),
        ...events.map((event) => ({
          id: `calendar:${event.id}`,
          type: Number(event.is_task) ? 'todo' : 'calendar',
          title: event.title,
          // The page writes the second line from these: the day in the person's zone and language, an all-day event by its own dates.
          all_day: !!Number(event.all_day),
          ...allDayDates(event, parseDatetimeToMillis(event.start_time), parseDatetimeToMillis(event.end_time)),
          undated: !!Number(event.is_todo_only),
          // ToDo lists no cancelled task; Calendar opens any item.
          href: Number(event.is_task) && event.todo_status !== 'cancelled' ? `/todo?task=${encodeURIComponent(event.id)}` : `/calendar?event=${encodeURIComponent(event.id)}`,
          entity_id: event.id,
          date: isoDate(event.start_time),
          status: event.todo_status || null,
        })),
        ...recordings.map((recording) => ({
          id: `recording:${recording.id}`,
          type: 'recording',
          title: recording.title,
          subtitle: recording.description || '',
          href: `/recordings?search=${encodeURIComponent(q)}`,
          entity_id: recording.id,
          date: isoDate(recording.recorded_at || recording.created_at),
        })),
      ];

      return { query: q, results };
    } catch (error) {
      console.error('Global search error:', error);
      return { error: 'Failed to search', status: 500 };
    }
  } },
});
