import { de } from 'date-fns/locale/de';
import admin from './admin';
import calendar from './calendar';
import chat from './chat';
import contacts from './contacts';
import mail from './mail';
import organisation from './organisation';
import recordings from './recordings';
import security from './security';
import settings from './settings';
import shell from './shell';
import todo from './todo';

// The German catalogue, one file per area; loaded only by a German page.
// A text is a string, a count's text [one, other].
export default new Map(Object.entries({ ...shell, ...calendar, ...todo, ...contacts, ...recordings, ...mail, ...chat, ...settings, ...admin, ...security, ...organisation }) as [string, string | readonly [string, string]][]);
export const dateLocale = de;
