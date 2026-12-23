import german from './de/recordings';
import { texts, type Entry } from './texts';

// The text layer of the recording service worker; its build puts this file in
// place of index.ts (vite.config.ts). A classic worker script has no storage
// and cannot load a chunk, so the device's language decides, as for the
// worker's other notice, and the German of its own area is bundled.
export const language = globalThis.navigator?.language?.toLowerCase().startsWith('de') ? 'de' : 'en';
export const { t, tc, tn, lower } = texts(language, new Map(language === 'de' ? Object.entries(german) as [string, Entry][] : []));
