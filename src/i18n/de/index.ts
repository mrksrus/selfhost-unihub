import { de } from 'date-fns/locale/de';
import admin from './admin';
import settings from './settings';

// The German catalogue, one file per area; loaded only by a German page.
// A text is a string, a count's text [one, other].
export default new Map<string, string | readonly [string, string]>(Object.entries({ ...settings, ...admin }));
export const dateLocale = de;
