import type { Lang } from '../i18n';
import { tr } from '../i18n';

// The names UniHub gives are stored in English and read in the reader's
// language for as long as they are unchanged. A name a person typed is never
// touched: only the calendar UniHub made with an account carries the mark
// 'local-default', so a second calendar somebody calls "Default" keeps its name.

/** A calendar's name for a reader. */
const calendarName = (lang: Lang, row: { [column: string]: unknown; name?: unknown; external_id?: unknown }) =>
  row.external_id === 'local-default' && row.name === 'Default' ? tr(lang, 'Default') : String(row.name ?? '');

/** A calendar account's name for a reader. */
const calendarAccountName = (lang: Lang, row: { [column: string]: unknown; provider?: unknown; display_name?: unknown }) =>
  row.display_name == null || row.display_name === '' ? null
    : row.provider === 'local' && row.display_name === 'Local Calendar' ? tr(lang, 'Local Calendar') : String(row.display_name);

/** The company directory's name as an address book. */
const companyName = (lang: Lang) => tr(lang, 'Company');

export { calendarName, calendarAccountName, companyName };
