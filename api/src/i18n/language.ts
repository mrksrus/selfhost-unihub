import type { IncomingMessage } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqlExecutor } from '../types';
import type { ResolvedSettings, UserSettingValues } from '../contracts/settings';
import type { Lang } from '.';

import { db } from '../state';
import { log, requestOrigin } from '../log';
import { getDefaultLanguage, getSettings, noteLanguageSeen, settingValues } from '../services/settings';
import { isLang } from '.';

/** The language of a push or a mail: the person's own choice, else the one a device of theirs last used, else the installation's default. */
// A failed read sends the push or the mail in English rather than not at all.
async function userLanguage(userId: string, executor: SqlExecutor = db): Promise<Lang> {
  try {
    const { language, language_seen } = await settingValues('user', userId, userId, executor);
    return language === 'auto' ? language_seen : language;
  } catch (error) {
    log.warn('i18n', 'Could not read the language of a person', undefined, error);
    return 'en';
  }
}

// The page's language: Accept-Language when its first tag is exactly en or
// de (the page sends its own; nothing else of the header is used).
function headerLanguage(req: IncomingMessage): Lang | null {
  const first = String(req.headers['accept-language'] ?? '').split(/[,;]/)[0].trim().toLowerCase();
  return isLang(first) ? first : null;
}

// Signed in: the person's own choice; with 'auto' the page's language, kept
// as the one last seen (written only when it changed), else the last seen.
// Signed out: the page's language, else the installation's default.
async function resolveLanguage(req: IncomingMessage, known?: ResolvedSettings<UserSettingValues>): Promise<Lang> {
  const userId = requestOrigin()?.userId;
  const header = headerLanguage(req);
  if (!userId) return header ?? getDefaultLanguage();
  const settings = known ?? await getSettings('user', userId);
  if (settings.language.value !== 'auto') return settings.language.value;
  if (!header) return settings.language_seen.value;
  if (settings.language_seen.source !== 'user' || settings.language_seen.value !== header) {
    await noteLanguageSeen(userId, header).catch(error => log.warn('i18n', 'Could not keep the language seen', undefined, error));
  }
  return header;
}

// Resolved once per request, and only when a text is rendered. A failure
// (the database is down) answers in English rather than not at all.
// `known`: the person's settings when the route has them at hand.
const languages = new WeakMap<IncomingMessage, Promise<Lang>>();
function requestLanguage(req: IncomingMessage, known?: ResolvedSettings<UserSettingValues>): Promise<Lang> {
  let language = languages.get(req);
  if (!language) {
    language = resolveLanguage(req, known).catch((): Lang => 'en');
    languages.set(req, language);
  }
  return language;
}

// The request a service runs for, so a stored English sentence it hands to
// the page (a worker's error) can be read in that request's language.
const requests = new AsyncLocalStorage<IncomingMessage>();
const withRequestLanguage = <T>(req: IncomingMessage, work: () => T) => requests.run(req, work);
/** The current request's language; English outside a request (a worker). */
function currentLanguage(): Promise<Lang> {
  const req = requests.getStore();
  return req ? requestLanguage(req) : Promise.resolve('en');
}

export { requestLanguage, userLanguage, withRequestLanguage, currentLanguage };
