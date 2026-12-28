import { format, formatDistanceToNowStrict } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { dateLocale, language } from '.';

export { dateLocale } from '.';

// Dates and numbers follow the page's language (not the browser's): its
// regional variant when the device has one (de-AT, en-US), else German or
// British style.
const deviceLanguages = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
export const locale = deviceLanguages.find(tag => String(tag).split('-')[0].toLowerCase() === language) ?? (language === 'de' ? 'de-DE' : 'en-GB');

export const formatDate = (date: Date | number, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(locale, options).format(date);
export const formatTime = (date: Date | number, options: Intl.DateTimeFormatOptions = { timeStyle: 'short' }) => new Intl.DateTimeFormat(locale, options).format(date);
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value);
/** A file size with the language's decimal sign: whole KB, MB with one decimal, GB and TB with two ("17,5 MB" in German). */
export function formatBytes(value: number | null | undefined) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  const unit = bytes < 1024 ** 3 ? 2 : bytes < 1024 ** 4 ? 3 : 4;
  const digits = unit === 2 ? 1 : 2;
  return `${formatNumber(bytes / 1024 ** unit, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${['MB', 'GB', 'TB'][unit - 2]}`;
}
/** Two days as a short range, the month once when both are in it: "15.–21. Juni", "28 Sept – 4 Oct". */
export function formatDayRange(start: Date, end: Date) {
  const dayMonth = { day: 'numeric', month: 'short' } as const;
  // The first day as the language writes it before a month ("15." in German); empty where the month comes first.
  const parts = new Intl.DateTimeFormat(locale, dayMonth).formatToParts(start);
  const day = parts.slice(0, parts.findIndex(part => part.type === 'month')).map(part => part.value).join('').trim();
  return day && start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
    ? `${day}–${formatDate(end, dayMonth)}` : `${formatDate(start, dayMonth)} – ${formatDate(end, dayMonth)}`;
}
/** Date and time in full digits, as a bare toLocaleString() writes them. */
export const formatDateTime = (date: Date | number) => formatDate(date, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });

// A date-fns pattern is written the English way ('EEEE d MMMM'); German puts
// a comma after the weekday, the day before the month and a dot after it ('EEEE, d. MMMM').
const germanPattern = (pattern: string) => pattern === 'd' ? pattern : pattern.replace(/EEEE (?=d)/, 'EEEE, ').replace(/\b(MMMM?) d\b/, 'd $1').replace(/\bd\b/, 'd.');
/** date-fns' format in the page's language, in a time zone when one is given. */
export function formatPattern(date: Date | number, pattern: string, timeZone?: string | null) {
  const shown = language === 'de' ? germanPattern(pattern) : pattern;
  return timeZone?.trim() ? formatInTimeZone(date, timeZone, shown, { locale: dateLocale }) : format(date, shown, { locale: dateLocale });
}
/** "5 minutes ago", "in 2 days". */
export const formatAgo = (date: Date | number) => formatDistanceToNowStrict(date, { addSuffix: true, locale: dateLocale });
