import { CHAT_MANIFEST } from '../modules/chat';
import { s } from '../i18n';

// Built-in modules, then those with a manifest (modules/).
const MODULE_CATALOG = Object.freeze([
  { id: 'mail', label: s('Mail'), backgroundSupported: true },
  { id: 'calendar', label: s('Calendar and ToDo'), backgroundSupported: true },
  { id: 'contacts', label: s('Contacts'), backgroundSupported: false },
  { id: 'recordings', label: s('Recordings and Music'), backgroundSupported: false },
  CHAT_MANIFEST.module,
].map(module => Object.freeze({ ...module, visible: true, enabled: true, background: true })));

// Pages in the navigation. A module can have several pages; they are shown,
// hidden and ordered one by one, but enabling a module still enables all of
// them. Today belongs to no module.
const PAGE_CATALOG = Object.freeze([
  { id: 'mail', label: s('Mail'), module: 'mail' },
  { id: 'calendar', label: s('Calendar'), module: 'calendar' },
  { id: 'todo', label: s('ToDo'), module: 'calendar' },
  { id: 'contacts', label: s('Contacts'), module: 'contacts' },
  { id: 'recordings', label: s('Recordings'), module: 'recordings' },
  { id: 'music', label: s('Music'), module: 'recordings' },
  ...CHAT_MANIFEST.pages,
  { id: 'today', label: s('Today'), module: null },
].map(page => Object.freeze(page)));

// Removed modules whose choices may still be stored in user_settings or backups.
// They are ignored when read and rejected in new updates.
const RETIRED_MODULE_IDS = Object.freeze(['games', 'notes']);

// A module's API lives under /api/<module id>. Route files not yet declared
// with specs derive their module gate from this; a route elsewhere that touches
// a module (the /api/settings/clear-* actions) declares `module` on its spec.
const MODULE_IDS = MODULE_CATALOG.map(module => module.id);
const MODULE_PATH_PATTERN = new RegExp(`^/api/(${MODULE_IDS.join('|')})(?:/|$)`);

function getModuleForPath(pathname: string) {
  const match = MODULE_PATH_PATTERN.exec(pathname);
  return match ? match[1] : null;
}
export { MODULE_CATALOG, PAGE_CATALOG, RETIRED_MODULE_IDS, getModuleForPath };
