import { language } from '.';

export { dateLocale } from '.';

// Dates and numbers follow the page's language (not the browser's): its
// regional variant when the device has one (de-AT, en-US), else German or
// British style.
const deviceLanguages = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
export const locale = deviceLanguages.find(tag => String(tag).split('-')[0].toLowerCase() === language) ?? (language === 'de' ? 'de-DE' : 'en-GB');

export const formatDate = (date: Date | number, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(locale, options).format(date);
export const formatTime = (date: Date | number, options: Intl.DateTimeFormatOptions = { timeStyle: 'short' }) => new Intl.DateTimeFormat(locale, options).format(date);
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value);
