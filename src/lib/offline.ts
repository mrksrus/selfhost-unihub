import { defaultPages, knownModules, knownPages, legacyOfflineModules, moduleForPath, type ModulePreference, type PagePreference } from '@/lib/modules';
import type { User } from '@/contexts/auth-context';
import { emitAppEvent } from '@/lib/app-events';
import { DEFAULT_USER_SETTINGS, defaultsResolved } from '@/lib/settings-defaults';
import { wordsOf } from '@/lib/html-text';
import { t } from '@/i18n';

type Row = Record<string, unknown>;
export interface OfflineSnapshot {
  version: 1;
  userId: string;
  savedAt: string;
  bytes: number;
  contacts: Row[];
  events: Row[];
  calendars: Row[];
  calendarAccounts: Row[];
  mailAccounts: Row[];
  folders: Row[];
  emails: Row[];
  user?: User;
  modules?: ModulePreference[];
  pages?: PagePreference[];
  /** The user keeps snoozed messages in the lists (snoozed_messages: 'keep'); older snapshots hide them. */
  keepSnoozed?: boolean;
  /** Company and the shared books seen when the copy was saved, each with its contacts; older snapshots have none. */
  books?: (Row & { id: string; contacts: Row[] })[];
  /** The company directory with each person's groups. */
  directory?: Row[];
}
interface SnapshotPointer { epoch: string; key: string; userId: string }
const DATABASE = 'unihub-offline-v1';
const STORE = 'snapshot';
const CHANGE_KEY = 'unihub:offline-change';
const EPOCH_KEY = 'unihub:offline-epoch';
const OWNER_PREFIX = 'unihub:offline-owner:';
/** The copy's hash and when the server last confirmed it (components/offline/OfflineBanner.tsx). */
export const OFFLINE_CONFIRMED_KEY = 'unihub:offline-confirmed';
export const OFFLINE_MAX_BYTES = 32 * 1024 * 1024;
let account: string | null = null;
let offlineMode = false;
let memory: { key: string; snapshot: OfflineSnapshot } | null = null;
let generation = 0;
let saveQueue: Promise<unknown> = Promise.resolve();

const identifier = () => crypto.randomUUID();
export function setOfflineAccount(userId: string | null) {
  if (account !== userId) generation++;
  account = userId;
}
export function setOfflineMode(value: boolean) {
  if (offlineMode === value) return;
  offlineMode = value;
  if (typeof window !== 'undefined') emitAppEvent('unihub:offline-mode');
}
export function isOfflineMode() { return offlineMode; }

function announceChange() {
  emitAppEvent('unihub:offline-data');
  try { localStorage.setItem(CHANGE_KEY, identifier()); } catch { /* Optional cross-tab signal. */ }
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if (event.key === CHANGE_KEY || event.key === EPOCH_KEY) {
    memory = null;
    generation++;
    emitAppEvent('unihub:offline-data');
  }
});

function currentPointer(): SnapshotPointer | null {
  try {
    const epoch = localStorage.getItem(EPOCH_KEY);
    if (!epoch) return null;
    const pointer = JSON.parse(localStorage.getItem(OWNER_PREFIX + epoch) || 'null');
    return pointer?.epoch === epoch && typeof pointer.key === 'string' && typeof pointer.userId === 'string' ? pointer : null;
  } catch { return null; }
}
function ensureEpoch() {
  const existing = localStorage.getItem(EPOCH_KEY);
  if (existing) return existing;
  const epoch = identifier();
  localStorage.setItem(EPOCH_KEY, epoch);
  return epoch;
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error(t('Offline storage is unavailable in this browser.'))); return; }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onerror = () => reject(request.error || new Error(t('Offline storage could not be opened.')));
    request.onblocked = () => reject(new Error(t('Close other UniHub tabs to update offline storage.')));
    request.onsuccess = () => resolve(request.result);
  });
}
async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request ? request.result : undefined); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error(t('Device storage is unavailable.'))); };
  });
}
async function deleteRecords(keys: string[]) {
  if (keys.length) await transact('readwrite', store => { keys.forEach(key => store.delete(key)); });
}
async function storedSnapshot(): Promise<OfflineSnapshot | null> {
  const pointer = currentPointer();
  if (!pointer) { memory = null; return null; }
  if (memory?.key === pointer.key) return memory.snapshot;
  const observed = generation;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(pointer.key);
    let snapshot: OfflineSnapshot | null = null;
    request.onsuccess = () => {
      const value = request.result;
      snapshot = value?.version === 1 && value.userId === pointer.userId && value.user?.id === pointer.userId ? value : null;
    };
    tx.oncomplete = () => {
      db.close();
      if (generation !== observed || currentPointer()?.key !== pointer.key) { resolve(null); return; }
      memory = snapshot ? { key: pointer.key, snapshot } : null;
      resolve(snapshot);
    };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
/** Whose offline copy this browser holds, from its pointer, without reading the copy. */
export const offlineOwner = () => currentPointer()?.userId ?? null;
export async function loadOfflineSession(): Promise<{ user: User; savedAt: string } | null> {
  const snapshot = await storedSnapshot().catch(() => null);
  return snapshot?.user ? { user: snapshot.user, savedAt: snapshot.savedAt } : null;
}
export async function getOfflineSnapshotInfo() {
  const expectedAccount = account;
  const snapshot = await storedSnapshot().catch(() => null);
  if (!snapshot || account !== expectedAccount || snapshot.userId !== account) return null;
  return { savedAt: snapshot.savedAt, bytes: snapshot.bytes, emails: snapshot.emails.length, contacts: snapshot.contacts.length, events: snapshot.events.length };
}
export async function clearOfflineData() {
  generation++;
  memory = null;
  const pointers: Array<{ storageKey: string; value: string; recordKey: string }> = [];
  // Rotating the epoch is the durable tombstone. A pending writer can publish
  // only to its old epoch and can never restore access after logout/clear.
  for (let index = 0; index < localStorage.length; index++) {
    const storageKey = localStorage.key(index);
    if (!storageKey?.startsWith(OWNER_PREFIX)) continue;
    const value = localStorage.getItem(storageKey);
    try {
      const pointer = JSON.parse(value || 'null');
      if (typeof pointer?.key === 'string') pointers.push({ storageKey, value: value!, recordKey: pointer.key });
    } catch { /* Ignore malformed legacy metadata. */ }
  }
  const previousEpoch = localStorage.getItem(EPOCH_KEY);
  localStorage.setItem(EPOCH_KEY, identifier());
  localStorage.removeItem('unihub:offline-owner');
  localStorage.removeItem(OFFLINE_CONFIRMED_KEY);
  announceChange();
  try {
    await deleteRecords(pointers.map(pointer => pointer.recordKey));
    if (previousEpoch && typeof indexedDB !== 'undefined') await transact('readwrite', store => { store.delete(keptRange(previousEpoch)); });
    pointers.forEach(pointer => {
      if (localStorage.getItem(pointer.storageKey) === pointer.value) localStorage.removeItem(pointer.storageKey);
    });
  } catch {
    throw new Error(t('Offline access is disabled, but the stored copy could not be removed. Close other tabs and retry clearing device data.'));
  }
}

/**
 * The sealed last view (lib/kept-view.ts): one record per list under the epoch, so every
 * clear removes them all and a late writer can only reach an epoch nothing reads. The
 * record's module and time are plain, so the open page's lists are read first and the
 * oldest dropped without opening any.
 */
export interface KeptLease { epoch: string; userId: string }
export interface KeptRecord { userId: string; module: string; at: number; iv: Uint8Array<ArrayBuffer>; sealed: ArrayBuffer }
const KEPT_PREFIX = 'kept:';
// Every record of an epoch, and the single record of earlier versions (its key is the bare prefix).
const keptRange = (epoch: string, module = '') => IDBKeyRange.bound(`${KEPT_PREFIX}${epoch}${module && `:${module}:`}`, `${KEPT_PREFIX}${epoch}${module && `:${module}:`}\uffff`);
const keptCurrent = (lease: KeptLease) => account === lease.userId && localStorage.getItem(EPOCH_KEY) === lease.epoch;
export function keptLease(userId: string): KeptLease | null {
  if (account !== userId) return null;
  try { return { epoch: ensureEpoch(), userId }; } catch { return null; }
}
/** The epoch's records by id, of one module or of all; records of anyone else are removed. */
export async function readKept(lease: KeptLease, module?: string): Promise<Map<string, KeptRecord>> {
  const found = new Map<string, KeptRecord>();
  if (!keptCurrent(lease)) return found;
  const db = await openDatabase();
  const others: IDBValidKey[] = [];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const cursor = tx.objectStore(STORE).openCursor(keptRange(lease.epoch, module));
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (!at) return;
      const record = at.value as KeptRecord;
      if (record?.userId === lease.userId && typeof record.module === 'string') found.set(String(at.key).slice(KEPT_PREFIX.length + lease.epoch.length + 1), record);
      else others.push(at.key);
      at.continue();
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
  if (others.length) await transact('readwrite', store => { others.forEach(key => store.delete(key)); });
  return keptCurrent(lease) ? found : new Map();
}
/** Writes and removes records by id in one go; ids are `<module>:<name>`. */
export async function writeKept(lease: KeptLease, put: Map<string, KeptRecord>, remove: string[]) {
  if (!keptCurrent(lease) || [...put.values()].some(record => record.userId !== lease.userId)) return;
  const key = (id: string) => `${KEPT_PREFIX}${lease.epoch}:${id}`;
  await transact('readwrite', store => {
    store.delete(KEPT_PREFIX + lease.epoch);
    remove.forEach(id => store.delete(key(id)));
    put.forEach((record, id) => store.put(record, key(id)));
  });
  if (!keptCurrent(lease)) await transact('readwrite', store => { store.delete(keptRange(lease.epoch)); });
}

/**
 * offline.copies forbidden (0.30): the server refuses new copies but cannot
 * erase one a browser holds, so the page deletes the signed-in person's own
 * copy when it reads the rule. A copy of nobody signed in here is left alone.
 * Returns whether a copy was deleted.
 */
export async function deleteOwnOfflineCopy() {
  const pointer = currentPointer();
  if (!account || pointer?.userId !== account) return false;
  await clearOfflineData();
  return true;
}

async function saveSnapshot(snapshot: OfflineSnapshot, user: User, epoch: string, observed: number, signal?: AbortSignal) {
  const stillCurrent = () => !signal?.aborted && generation === observed && account === user.id && localStorage.getItem(EPOCH_KEY) === epoch;
  if (!stillCurrent()) throw new Error(t('The account or offline setting changed. Offline data was not saved.'));
  if (snapshot.version !== 1 || snapshot.userId !== user.id) throw new Error(t('Offline data belongs to a different account.'));
  // Calendars others share carry their owner's user_id, and so do their events.
  const reached = new Set(Array.isArray(snapshot.calendars) ? snapshot.calendars.filter(row => row.permission != null && row.user_id !== user.id).map(row => row.id) : []);
  const shared = (name: string, row: Row) => (name === 'calendars' && reached.has(row.id)) || (name === 'events' && reached.has(row.calendar_id));
  for (const name of ['contacts', 'events', 'calendars', 'calendarAccounts', 'mailAccounts', 'folders', 'emails'] as const) {
    if (!Array.isArray(snapshot[name]) || snapshot[name].some(row => row.user_id != null && row.user_id !== user.id && !shared(name, row))) throw new Error(t('The server returned an invalid offline snapshot.'));
  }
  if (snapshot.emails.length > 100) throw new Error(t('Offline mail exceeds the 100-message limit.'));
  const safeUser: User = { id: user.id, email: user.email, full_name: user.full_name, avatar_url: user.avatar_url, timezone: user.timezone, role: user.role,
    permissions: user.permissions, manages_groups: user.manages_groups };
  const next = { ...snapshot, user: safeUser };
  let bytes: number;
  while ((bytes = new TextEncoder().encode(JSON.stringify(next)).length) !== next.bytes) next.bytes = bytes;
  if (bytes > OFFLINE_MAX_BYTES) throw new Error(t('Offline data exceeds the 32 MiB budget. Your previous snapshot was kept.'));
  const key = 'snapshot:' + identifier();
  const db = await openDatabase();
  if (!stillCurrent()) { db.close(); throw new Error(t('The account changed. Offline data was not saved.')); }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(next, key);
    const abort = () => { try { tx.abort(); } catch { /* Transaction already finished. */ } };
    signal?.addEventListener('abort', abort, { once: true });
    const finish = () => { signal?.removeEventListener('abort', abort); db.close(); };
    tx.oncomplete = () => { finish(); resolve(); };
    tx.onerror = tx.onabort = () => { finish(); reject(new Error(t('Device storage is full or unavailable. Your previous snapshot was kept.'))); };
  });
  if (!stillCurrent()) {
    await deleteRecords([key]).catch(() => {});
    throw new Error(t('The account or offline setting changed during sync.'));
  }
  const previous = currentPointer();
  const pointer: SnapshotPointer = { epoch, key, userId: user.id };
  try { localStorage.setItem(OWNER_PREFIX + epoch, JSON.stringify(pointer)); } catch {
    await deleteRecords([key]).catch(() => {});
    throw new Error(t('Device storage is unavailable. Your previous snapshot was kept.'));
  }
  // The epoch may change in another tab between the check and publication.
  // Its owner lives at a different key, so this writer cannot replace it.
  if (!stillCurrent()) {
    await deleteRecords([key]).catch(() => {});
    throw new Error(t('The account or offline setting changed during sync.'));
  }
  memory = { key, snapshot: next };
  announceChange();
  if (previous && previous.key !== key) await deleteRecords([previous.key]).catch(() => {});
}
export interface OfflineSaveToken { epoch: string; generation: number; userId: string }
export function captureOfflineSave(userId: string): OfflineSaveToken {
  if (account !== userId) throw new Error(t('The account changed. Offline data was not saved.'));
  return { epoch: ensureEpoch(), generation, userId };
}
export function saveOfflineSnapshot(snapshot: OfflineSnapshot, user: User, signal?: AbortSignal, token?: OfflineSaveToken): Promise<void> {
  let lease: OfflineSaveToken;
  try { lease = token ?? captureOfflineSave(user.id); } catch { return Promise.reject(new Error(t('Device storage is unavailable. Offline access was not enabled.'))); }
  if (lease.userId !== user.id) return Promise.reject(new Error(t('The account changed. Offline data was not saved.')));
  const { epoch, generation: observed } = lease;
  const operation = saveQueue.catch(() => {}).then(() => saveSnapshot(snapshot, user, epoch, observed, signal));
  saveQueue = operation;
  return operation;
}

const text = (value: unknown) => String(value ?? '');
const truthy = (value: unknown) => value === true || value === 1 || value === '1';
const numberParam = (params: URLSearchParams, key: string, fallback: number, cap: number) => {
  const value = Number.parseInt(params.get(key) || '',10); return Number.isFinite(value) ? Math.min(Math.max(0,value),cap) : fallback;
};
const filingAccount = (row: Row) => row.filing_account_id ?? row.mail_account_id;
const viewAccount = (row: Row) => truthy(row.is_legacy) ? 'legacy' : filingAccount(row);
const presentMail = (row: Row) => ({ ...row, source_mail_account_id: Object.prototype.hasOwnProperty.call(row, 'source_mail_account_id') ? row.source_mail_account_id : row.mail_account_id,
  mail_account_id: filingAccount(row), is_legacy: truthy(row.is_legacy), remote_missing: truthy(row.remote_missing) });
const newestFirst = (a: Row, b: Row) => Date.parse(text(b.received_at)) - Date.parse(text(a.received_at)) || text(b.id).localeCompare(text(a.id));
// Enough of a text part that holds HTML to reach its words behind a long style sheet.
const HTML_PREVIEW_LENGTH = 32_000;
const preview = (body: unknown) => {
  if (typeof body !== 'string') return body;
  const words = wordsOf(body.length > HTML_PREVIEW_LENGTH ? body.slice(0, HTML_PREVIEW_LENGTH) : body);
  return words.length > 240 ? words.slice(0, 240) + '...' : words;
};
// A message as the mail list shows it: a short text preview, no HTML.
const listRow = (row: Row) => ({ ...presentMail(row), body_html: null, body_text: preview(row.body_text) });
// Snoozed messages show only in the Snoozed view and in search, as online,
// unless the user keeps them in the lists.
const isSnoozed = (row: Row) => Date.parse(text(row.snoozed_until)) > Date.now();
const hiddenSnoozed = (snapshot: OfflineSnapshot, row: Row) => !snapshot.keepSnoozed && isSnoozed(row);
function mailRows(snapshot: OfflineSnapshot, params: URLSearchParams) {
  return snapshot.emails.filter(row => {
    const folder = params.get('folder');
    const accountId = params.get('account_id');
    if (accountId && accountId !== 'all' && viewAccount(row) !== accountId) return false;
    const query = (params.get('search') || '').trim().toLowerCase();
    const snoozed = isSnoozed(row);
    if (folder === 'snoozed') { if (!snoozed) return false; } else if (snoozed && !query && !snapshot.keepSnoozed) return false;
    if (folder && folder !== 'all' && folder !== 'starred' && folder !== 'snoozed' && row.folder !== folder) return false;
    if (folder === 'starred' && !truthy(row.is_starred)) return false;
    if (params.has('is_read') && truthy(row.is_read) !== (params.get('is_read') === 'true')) return false;
    if (params.has('is_starred') && truthy(row.is_starred) !== (params.get('is_starred') === 'true')) return false;
    return !query || [row.subject,row.from_name,row.from_address,row.body_text].some(value=>text(value).toLowerCase().includes(query));
  }).sort(newestFirst);
}
// A contact row of the snapshot in the read model the pages use (the vCard
// model of 0.26, api/src/contracts/contacts.ts ContactRecord). A snapshot saved
// before 0.26 holds the 3+3 columns instead (first_name, email…email3,
// phone…phone3, company); its rows are converted here, once, for every reader
// of offline contacts (the list, its search, the composer), so none of them
// meets a row without name parts or lists.
const LEGACY_EMAILS = ['email', 'email2', 'email3'];
const LEGACY_PHONES = ['phone', 'phone2', 'phone3'];
const optionalText = (value: unknown) => (text(value).trim() ? text(value) : null);
const listOf = (value: unknown) => (Array.isArray(value) ? value : []);
function legacyValues(row: Row, columns: string[]) {
  return columns.map(column => text(row[column]).trim()).filter(Boolean).map(value => ({ value, label: '', custom_label: null, preferred: false }));
}
export function offlineContact(row: Row): Row {
  const modern = Array.isArray(row.emails) && Array.isArray(row.phones) && !!row.name && typeof row.name === 'object';
  const emails = modern ? row.emails as Row[] : legacyValues(row, LEGACY_EMAILS);
  const phones = modern ? row.phones as Row[] : legacyValues(row, LEGACY_PHONES);
  const given = optionalText(row.first_name), family = optionalText(row.last_name), company = optionalText(row.company);
  const name = modern ? row.name : { display: null, given, family, middle: null, prefix: null, suffix: null };
  const organization = modern && row.organization && typeof row.organization === 'object' ? row.organization : { name: company, department: null };
  const derived = [given, family].filter(Boolean).join(' ') || company || text(emails[0]?.value) || text(phones[0]?.value);
  return {
    ...row,
    uid: row.uid ?? `urn:uuid:${text(row.id)}`,
    version: row.version ?? 1,
    display_name: typeof row.display_name === 'string' && row.display_name ? row.display_name : derived,
    name, organization,
    job_title: optionalText(row.job_title), notes: optionalText(row.notes),
    birthday: row.birthday && typeof row.birthday === 'object' ? row.birthday : null,
    anniversary: row.anniversary && typeof row.anniversary === 'object' ? row.anniversary : null,
    is_favorite: truthy(row.is_favorite),
    emails, phones,
    addresses: listOf(row.addresses), urls: listOf(row.urls), impp: listOf(row.impp), related: listOf(row.related),
    nicknames: listOf(row.nicknames), categories: listOf(row.categories),
    // Photos are never saved offline: the page shows initials.
    photo: null,
    kept_properties: typeof row.kept_properties === 'number' ? row.kept_properties : 0,
  };
}
const valuesOf = (row: Row, key: 'emails' | 'phones') => (row[key] as Row[]).map(entry => text(entry?.value).trim()).filter(Boolean);
function contactSearchText(row: Row) {
  const name = row.name as Row;
  const organization = row.organization as Row;
  const list = (value: unknown) => listOf(value).map(entry => typeof entry === 'string' ? entry : text((entry as Row)?.value));
  return [row.display_name, name.given, name.family, name.middle, name.prefix, name.suffix, name.display,
    organization.name, organization.department, row.job_title, ...list(row.nicknames), ...list(row.categories),
    ...valuesOf(row, 'emails'), ...valuesOf(row, 'phones')].map(text).filter(Boolean).join(' ').toLowerCase();
}
// The contacts route's filter, search and paging, for personal and book contacts alike.
function pageOfContacts(all: Row[], params: URLSearchParams) {
  let rows = all;
  const group = params.get('group');
  if (group === 'name_only' || group === 'number_or_email_only') {
    rows = rows.filter(row => {
      const name = row.name as Row;
      const hasName = [name.given, name.family, name.middle, name.display].some(value => text(value).trim());
      const hasAddress = valuesOf(row, 'emails').length > 0 || valuesOf(row, 'phones').length > 0;
      return group === 'name_only' ? hasName && !hasAddress : !hasName && hasAddress;
    });
  }
  const query = (params.get('q') || '').toLowerCase();
  // As the server: a query of digits and phone punctuation also matches numbers by their digits, without leading zeros.
  const digits = /^[\d\s+\-()./]+$/.test(query) ? query.replace(/\D/g, '').replace(/^0+/, '') : '';
  if (query) rows = rows.filter(row => contactSearchText(row).includes(query) || (digits.length >= 3 && valuesOf(row, 'phones').some(number => number.replace(/\D/g, '').includes(digits))));
  const offset=numberParam(params,'offset',0,10000000), limit=numberParam(params,'limit',2000,2000);
  return {contacts:rows.slice(offset,offset+limit),has_more:offset+limit<rows.length,offset};
}
export function resolveOfflineEndpoint(snapshot: OfflineSnapshot, endpoint: string): {data: unknown} | {error: string;status?:number} | null {
  const url = new URL(endpoint,'https://offline.invalid');
  const path = url.pathname.replace(/^\/api(?=\/)/,'');
  const params = url.searchParams;
  if (path.startsWith('/auth/')) return null;
  const modules = snapshot.modules ? knownModules(snapshot.modules) : legacyOfflineModules;
  if (path === '/modules') return { data: { modules, pages: snapshot.pages ? knownPages(snapshot.pages) : defaultPages(modules) } };
  const moduleId = moduleForPath(path);
  if (moduleId && !modules.some(module => module.id === moduleId && module.enabled)) return { error: t('This module was disabled when the offline copy was saved.'), status: 403 };
  if (path === '/contacts') return { data: pageOfContacts(snapshot.contacts.map(offlineContact), params) };
  if (path === '/address-books') return { data: { books: (snapshot.books ?? []).map(({ contacts: _contacts, ...book }) => book) } };
  if (path === '/directory') return { data: { entries: snapshot.directory ?? [] } };
  const bookMatch = path.match(/^\/address-books\/([^/]+)(\/contacts(?:\/([^/]+))?)?$/);
  if (bookMatch) {
    const book = (snapshot.books ?? []).find(row => row.id === decodeURIComponent(bookMatch[1]));
    if (!book) return { error: t('This address book is not in your offline snapshot.'), status: 404 };
    const { contacts, ...shown } = book;
    if (!bookMatch[2]) return { data: { book: shown } };
    if (!bookMatch[3]) return { data: pageOfContacts(contacts.map(offlineContact), params) };
    const contact = contacts.find(row => row.id === decodeURIComponent(bookMatch[3]));
    return contact ? { data: { contact: { ...offlineContact(contact), properties: [] } } } : { error: t('This contact is not in your offline snapshot.'), status: 404 };
  }
  if (path === '/calendar/accounts') return {data:{accounts:snapshot.calendarAccounts}};
  if (path === '/calendar/calendars') return {data:{calendars:snapshot.calendars.filter(row=>!params.get('account_id')||row.account_id===params.get('account_id'))}};
  // A task made from an email carries the email's header; the email itself
  // can be opened only while the snapshot holds it.
  const withSourceEmail = (row: Row) => {
    if (!row.source_email_id) return { ...row, source_email: null };
    let saved: Row = {};
    try { saved = (typeof row.source_email_json === 'string' ? JSON.parse(row.source_email_json) : row.source_email_json) || {}; } catch { saved = {}; }
    return { ...row, source_email: { email_id: row.source_email_id, subject: saved.subject ?? null, from_name: saved.from_name ?? null,
      from_address: saved.from_address ?? '', received_at: saved.received_at ?? null, attachments: Array.isArray(saved.attachments) ? saved.attachments : [],
      account: saved.account ?? null, available: snapshot.emails.some(email => email.id === row.source_email_id) } };
  };
  const eventMatch = path.match(/^\/calendar\/events\/([^/]+)$/);
  if (eventMatch) {
    const event = snapshot.events.find(row => row.id === decodeURIComponent(eventMatch[1]));
    return event ? { data: { event: withSourceEmail(event) } } : { error: t('This event is not in your offline snapshot.'), status: 404 };
  }
  if (path === '/calendar/events') {
    const ids=(params.get('calendar_ids')||'').split(',').map(id=>id.trim()).filter(Boolean);
    const calendars = new Map(snapshot.calendars.map(row=>[row.id,row]));
    const events=snapshot.events.filter(row=>{
      const calendar=calendars.get(row.calendar_id);
      if(params.get('include_todos')!=='true'&&truthy(row.is_todo_only))return false;
      if(params.get('include_done')==='false'&&['done','cancelled'].includes(text(row.todo_status)))return false;
      if(params.get('visible_only')==='true'&&calendar?.is_visible != null&&!truthy(calendar.is_visible))return false;
      if(params.get('respect_auto_todo')==='true'&&calendar?.auto_todo_enabled != null&&!truthy(calendar.auto_todo_enabled))return false;
      if(ids.length&&!ids.includes(text(row.calendar_id)))return false;
      if(params.get('range_start')&&Date.parse(text(row.end_time))<Date.parse(params.get('range_start')!))return false;
      if(params.get('range_end')&&Date.parse(text(row.start_time))>Date.parse(params.get('range_end')!))return false;
      return true;
    });
    // The snapshot carries each task's rank (sort_rank, 0.27); pages order by
    // it. Rows of an older snapshot have none and fall back to date order.
    const rank=(row:Row)=>typeof row.sort_rank==='number'?row.sort_rank:Date.parse(text(row.start_time));
    return {data:{events:events.sort((a,b)=>rank(a)-rank(b)||Date.parse(text(a.start_time))-Date.parse(text(b.start_time))).map(withSourceEmail)}};
  }
  if(path === '/mail/accounts') return {data:{accounts:snapshot.mailAccounts.map(row=>({...row,unread_count:snapshot.emails.filter(email=>viewAccount(email)===row.id&&!truthy(email.is_read)&&!hiddenSnoozed(snapshot,email)).length}))}};
  if(path === '/mail/emails') {
    const rows=mailRows(snapshot,params),limit=Math.max(1,numberParam(params,'limit',50,100)),offset=numberParam(params,'offset',0,10000000);
    const includeCount=params.get('include_count')!=='false';
    const emails=rows.slice(offset,offset+limit).map(listRow);
    return {data:{emails,pagination:{total:includeCount?rows.length:null,limit,offset,page:Math.floor(offset/Math.max(1,limit))+1,totalPages:includeCount?Math.ceil(rows.length/Math.max(1,limit)):null,hasMore:offset+limit<rows.length},offline:true}};
  }
  // Conversations among the saved messages (GET /api/mail/threads); a message
  // saved without a thread_key (before 0.24) is a conversation of its own.
  if(path === '/mail/threads') {
    const groups=new Map<string,Row[]>(),showSnoozed=params.get('folder')==='snoozed'||!!(params.get('search')||'').trim()||!!snapshot.keepSnoozed;
    for(const row of mailRows(snapshot,params)){const key=text(row.thread_key)||`email:${text(row.id)}`;groups.set(key,[...(groups.get(key)||[]),row]);}
    const all=[...groups.values()],limit=Math.max(1,numberParam(params,'limit',50,100)),includeCount=params.get('include_count')==='true';
    const cursorId=/^[0-9]{1,15}\.(.+)$/.exec(params.get('cursor')||'')?.[1];
    const offset=cursorId?all.findIndex(rows=>rows[0].id===cursorId)+1:numberParam(params,'offset',0,10000000);
    const threads=all.slice(offset,offset+limit).map(rows=>{
      const latest=rows[0],key=text(latest.thread_key)||null;
      const conversation=key?snapshot.emails.filter(row=>row.thread_key===key&&!truthy(row.is_draft)&&(showSnoozed||!isSnoozed(row))):rows;
      const senders=new Map<string,Row>();
      for(const row of [...conversation].sort(newestFirst)){const address=text(row.from_address).toLowerCase();if(address&&!senders.has(address))senders.set(address,row);}
      return {thread_key:key,latest:listRow(latest),message_count:rows.length,unread_count:rows.filter(row=>!truthy(row.is_read)).length,total_count:Math.max(conversation.length,1),
        has_attachments:rows.some(row=>truthy(row.has_attachments)),is_starred:rows.some(row=>truthy(row.is_starred)),
        participants:[...senders.values()].slice(0,5).map(row=>({address:text(row.from_address),name:row.from_name==null?null:text(row.from_name)}))};
    });
    const last=all[offset+limit-1]?.[0],hasMore=offset+limit<all.length;
    return {data:{threads,pagination:{total:includeCount?all.length:null,limit,offset,page:Math.floor(offset/limit)+1,totalPages:includeCount?Math.ceil(all.length/limit):null,hasMore,
      next_cursor:hasMore&&last?`${Date.parse(text(last.received_at))||0}.${text(last.id)}`:null},offline:true}};
  }
  const threadMatch=path.match(/^\/mail\/emails\/([^/]+)\/thread$/);
  if(threadMatch) {
    const anchor=snapshot.emails.find(row=>row.id===decodeURIComponent(threadMatch[1]));
    if(!anchor)return {error:t('This message is not in your offline snapshot.'),status:404};
    const key=text(anchor.thread_key)||null;
    const messages=(key?snapshot.emails.filter(row=>row.thread_key===key&&(row===anchor||!hiddenSnoozed(snapshot,row))):[anchor]).sort((a,b)=>newestFirst(b,a)).map(listRow);
    return {data:{thread_key:key,messages,truncated:false}};
  }
  if(/^\/mail\/emails\/[^/]+$/.test(path)) {
    const email=snapshot.emails.find(row=>row.id===decodeURIComponent(path.split('/').pop()!));
    return email ? {data:{email:presentMail(email)}} : {error:t('This message is not in your offline snapshot.'),status:404};
  }
  if(path === '/mail/folders') {
    const rows=mailRows(snapshot,params);
    const accountId=params.get('account_id');
    const legacyCounts=new Map<string,number>();
    for(const row of snapshot.emails.filter(row=>truthy(row.is_legacy))) {
      const slug=text(row.folder);
      legacyCounts.set(slug,(legacyCounts.get(slug)||0)+1);
    }
    const folders=[...snapshot.folders];
    for(const slug of legacyCounts.keys()) {
      if(!folders.some(folder=>folder.slug===slug)) folders.push({id:`legacy:${slug}`,slug,display_name:slug||t('(Unnamed folder)'),is_system:false,mail_account_id:null,position:999});
    }
    const visibleFolders=folders.filter(folder=>{
      if(!accountId||accountId==='all')return true;
      if(accountId==='legacy')return legacyCounts.has(text(folder.slug));
      if(truthy(folder.is_system)||folder.mail_account_id===accountId)return true;
      if(Array.isArray(folder.connected_account_ids))return folder.connected_account_ids.includes(accountId);
      // Older snapshots lack connection metadata. Keep their cached messages reachable.
      return rows.some(row=>row.folder===folder.slug);
    });
    return {data:{folders:visibleFolders.map(folder=>({...folder,connected_account_ids:folder.connected_account_ids||[],legacy_count:legacyCounts.get(text(folder.slug))||0,
      total_count:rows.filter(row=>row.folder===folder.slug).length,unread_count:rows.filter(row=>row.folder===folder.slug&&!truthy(row.is_read)).length}))}};
  }
  if(path === '/mail/unread-counts') {
    const unreadByFolder: Record<string,number> = {}, unreadByFolderAccount: Record<string,Record<string,number>> = {};
    for(const row of mailRows(snapshot,params)) {
      if(truthy(row.is_read))continue;
      const folder=text(row.folder), id=text(viewAccount(row));
      unreadByFolder[folder]=(unreadByFolder[folder]||0)+1;
      (unreadByFolderAccount[folder] ||= {})[id]=(unreadByFolderAccount[folder]?.[id]||0)+1;
      if(truthy(row.is_starred)&&folder!=='starred'){
        unreadByFolder.starred=(unreadByFolder.starred||0)+1;
        (unreadByFolderAccount.starred ||= {})[id]=(unreadByFolderAccount.starred[id]||0)+1;
      }
    }
    return {data:{unreadByFolder,...(params.get('include_by_account')==='true'?{unreadByFolderAccount}:{})}};
  }
  if(path === '/stats')return {data:{contacts:snapshot.contacts.length,upcomingEvents:snapshot.events.filter(row=>Date.parse(text(row.start_time))>=Date.now()&&!truthy(row.is_todo_only)&&!['done','cancelled'].includes(text(row.todo_status))).length,unreadEmails:snapshot.emails.filter(row=>!truthy(row.is_read)).length}};
  if(path === '/mail/accounts/counts') return {data:{counts:snapshot.mailAccounts.map(row=>({mail_account_id:row.id,total_count:snapshot.emails.filter(email=>viewAccount(email)===row.id).length,unread_count:snapshot.emails.filter(email=>viewAccount(email)===row.id&&!truthy(email.is_read)).length}))}};
  if(path === '/mail/stats') return {data:{total:snapshot.emails.length,unread:snapshot.emails.filter(row=>!truthy(row.is_read)).length,starred:snapshot.emails.filter(row=>truthy(row.is_starred)).length}};
  if(path === '/settings/preferences') return {data:{preferences:{email_link_behavior:'internal',default_start_page:'mail'}}};
  // Saved settings are not part of the snapshot; offline uses the defaults, and writing in UniHub stays inside it.
  if(path === '/settings/values') return {data:{settings:defaultsResolved({...DEFAULT_USER_SETTINGS,email_link_behavior:'internal'})}};
  if(path.startsWith('/mail/attachments/')) return {error:t('Attachments are available when you reconnect.'),status:503};
  return {error:t('This feature needs a connection to UniHub. Your offline mail, contacts and calendar are still available.'),status:503};
}
// `stillOffline` is checked after the snapshot read: a live API answer that
// arrived meanwhile wins, and this request just reports its own failure.
export async function readOfflineResponse<T>(endpoint: string, stillOffline: () => boolean = () => true): Promise<{data:T}|{error:string;status?:number}|null> {
  if(!account)return null;
  const observed=generation, expectedAccount=account;
  const snapshot=await storedSnapshot().catch(()=>null);
  if(!snapshot||generation!==observed||account!==expectedAccount||snapshot.userId!==account)return null;
  if(!stillOffline())return null;
  const response = resolveOfflineEndpoint(snapshot,endpoint);
  if (response && 'data' in response) setOfflineMode(true);
  return response as {data:T}|{error:string;status?:number}|null;
}
