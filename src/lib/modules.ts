import { t } from '@/i18n';
export type ModuleId = 'mail' | 'calendar' | 'contacts' | 'recordings' | 'chat';
export type ModulePreference = { id: ModuleId; label: string; visible: boolean; enabled: boolean; background: boolean; backgroundSupported?: boolean };
// Pages are shown, hidden and ordered one by one. Enabling stays per module, so
// Calendar and ToDo, or Recordings and Music, are still switched on together.
export type PageId = 'mail' | 'calendar' | 'todo' | 'contacts' | 'recordings' | 'music' | 'chat' | 'today';
export type PagePreference = { id: PageId; label: string; module: ModuleId | null; visible: boolean };
const routeModules: Record<string, ModuleId> = { mail: 'mail', calendar: 'calendar', todo: 'calendar', contacts: 'contacts', recordings: 'recordings', music: 'recordings', chat: 'chat',
  'address-books': 'contacts', directory: 'contacts' };
const routePages: Record<string, PageId> = { mail: 'mail', calendar: 'calendar', todo: 'todo', contacts: 'contacts', recordings: 'recordings', music: 'music', chat: 'chat', dashboard: 'today' };
const moduleIds = new Set<string>(Object.values(routeModules));
// Same as PAGE_CATALOG in api/src/services/module-catalog.ts (checked by src/test/module-catalog-parity.test.ts).
export const PAGE_CATALOG: Omit<PagePreference, 'visible'>[] = [
  { id: 'mail', label: t('Mail'), module: 'mail' },
  { id: 'calendar', label: t('Calendar'), module: 'calendar' },
  { id: 'todo', label: t('ToDo'), module: 'calendar' },
  { id: 'contacts', label: t('Contacts'), module: 'contacts' },
  { id: 'recordings', label: t('Recordings'), module: 'recordings' },
  { id: 'music', label: t('Music'), module: 'recordings' },
  { id: 'chat', label: t('Chat'), module: 'chat' },
  { id: 'today', label: t('Today'), module: null },
];
const pageIds = new Set<string>(PAGE_CATALOG.map(page => page.id));
const MODULE_LABELS: Record<ModuleId, string> = { mail: t('Mail'), calendar: t('Calendar and ToDo'), contacts: t('Contacts'), recordings: t('Recordings and Music'), chat: t('Chat') };
/** The server names modules and pages in English: the page shows its own words for the ones it knows. */
export const ownLabels = <T extends { modules: ModulePreference[]; pages?: PagePreference[] }>(data: T): T => ({
  ...data,
  modules: data.modules.map(module => ({ ...module, label: MODULE_LABELS[module.id] ?? module.label })),
  pages: data.pages?.map(page => ({ ...page, label: PAGE_CATALOG.find(entry => entry.id === page.id)?.label ?? page.label })),
});
// Snapshots saved before a module was removed (Games in 0.12.0, Notes in 0.14.0) may still list it.
export const knownModules = (modules: ModulePreference[]) => modules.filter(module => moduleIds.has(module.id));
export const moduleForPath = (path: string) => routeModules[path.split('?')[0].split('/')[1]];
export const pageForPath = (path: string) => routePages[path.split('?')[0].split('/')[1]];
// Pages as the server would report them before any page was set up: in module
// order, each following its module's "Show in navigation", Today last. Used for
// device snapshots saved before 0.17.4 and until the page list has loaded.
export function defaultPages(modules: ModulePreference[]): PagePreference[] {
  const known = knownModules(modules);
  const order = [...known.map(module => module.id), ...PAGE_CATALOG.map(page => page.module).filter((id): id is ModuleId => !!id)];
  const ranked = [...PAGE_CATALOG].sort((a, b) => (a.module ? order.indexOf(a.module) : order.length) - (b.module ? order.indexOf(b.module) : order.length));
  return ranked.map(page => ({ ...page, visible: page.module ? known.find(module => module.id === page.module)?.visible !== false : true }));
}
export const knownPages = (pages: PagePreference[]) => pages.filter(page => pageIds.has(page.id));
// Old device snapshots predate module settings; preserve their existing read-only behavior.
export const legacyOfflineModules: ModulePreference[] = Object.entries(MODULE_LABELS).map(([id, label]) => ({ id: id as ModuleId, label, visible: true, enabled: true, background: true, backgroundSupported: id === 'mail' || id === 'calendar' }));
