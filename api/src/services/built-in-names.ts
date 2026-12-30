import type { Lang } from '../i18n';
import { tr } from '../i18n';

// The names UniHub gives are stored in English and read in the reader's
// language for as long as they are unchanged. A name a person typed is never
// touched: only the calendar UniHub made with an account carries the mark
// 'local-default', so a second calendar somebody calls "Default" keeps its name.
// An account has one such mark. A calendar that joins an account again (handed
// over, or back from the bin) keeps it with its own id behind it.
const BUILT_IN = 'local-default';
const isBuiltInCalendar = (mark: unknown) => mark === BUILT_IN || (typeof mark === 'string' && mark.startsWith(`${BUILT_IN}:`));
/** The mark a calendar takes along into another account, or back from the bin: null unless UniHub named it. */
const keptCalendarMark = (mark: unknown, calendarId: string) => isBuiltInCalendar(mark) ? `${BUILT_IN}:${calendarId}` : null;
/** In a query: `external_id LIKE …` finds the calendars UniHub named; the mark one takes along as its row moves. */
const BUILT_IN_CALENDAR_LIKE = `'${BUILT_IN}%'`;
const KEPT_CALENDAR_MARK_SQL = `IF(external_id LIKE ${BUILT_IN_CALENDAR_LIKE}, CONCAT('${BUILT_IN}:', id), NULL)`;

/** A calendar's name for a reader. */
const calendarName = (lang: Lang, row: { [column: string]: unknown; name?: unknown; external_id?: unknown }) =>
  isBuiltInCalendar(row.external_id) && row.name === 'Default' ? tr(lang, 'Default') : String(row.name ?? '');

/** A calendar account's name for a reader. */
const calendarAccountName = (lang: Lang, row: { [column: string]: unknown; provider?: unknown; display_name?: unknown }) =>
  row.display_name == null || row.display_name === '' ? null
    : row.provider === 'local' && row.display_name === 'Local Calendar' ? tr(lang, 'Local Calendar') : String(row.display_name);

/** The company directory's name as an address book. */
const companyName = (lang: Lang) => tr(lang, 'Company');

export { calendarName, calendarAccountName, companyName, keptCalendarMark, BUILT_IN_CALENDAR_LIKE, KEPT_CALENDAR_MARK_SQL };
