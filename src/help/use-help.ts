import { useQuery } from '@tanstack/react-query';
import { isLanguage, language, type Language } from '@/i18n';
import { loadArticles, type Reader } from './content';

// What this device remembers of Help: the reader and the articles' language.
const READER_KEY = 'unihub:help:reader';
const LANGUAGE_KEY = 'unihub:help:language';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Storage may be disabled. */ } };

/** The reader last chosen here; User the first time, for administrators too. */
export const storedReader = (): Reader => read(READER_KEY) === 'admin' ? 'admin' : 'user';
export const storeReader = (reader: Reader) => write(READER_KEY, reader);
/** The articles' language: the one chosen on the Help page, else the app's. */
export const storedHelpLanguage = (): Language => { const stored = read(LANGUAGE_KEY); return isLanguage(stored) ? stored : language; };
export const storeHelpLanguage = (chosen: Language) => write(LANGUAGE_KEY, chosen);

/** An article's address, or Help's own; `reader` keeps the reader in a link. */
export const helpHref = (id?: string, reader?: Reader | null) => `/help${id ? `/${id}` : ''}${reader ? `?for=${reader}` : ''}`;

export function useHelpArticles(chosen: Language, enabled = true) {
  // The articles are part of the app, not an answer of the server: they load offline too.
  return useQuery({ queryKey: ['help-articles', chosen], queryFn: () => loadArticles(chosen), enabled, staleTime: Infinity, gcTime: Infinity, retry: false, networkMode: 'always', placeholderData: previous => previous });
}

/** The articles the screens link to with a "?": few, and each has to exist (docs/HELP.md). */
export const LINKED_ARTICLES = ['mail-download-or-sync', 'chat-passphrase', 'calendar-share', 'contacts-shared-books', 'todo-board',
  'admin-rules', 'admin-backups', 'admin-google-sign-in', 'admin-microsoft-365', 'account-ai-access'] as const;
