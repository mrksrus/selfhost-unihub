// "Export my data": what one person owns, as files other programs open.
//
//   Mail/<account>/<folder>/<NNNNN> <date> <subject>.eml   the stored original
//   Contacts/Contacts.vcf                                  vCard 4.0
//   Calendars/<calendar>.ics                               events and tasks
//   Recordings/<title>.<ext>, Music/<title>.<ext>          as stored
//   README.txt                                             what is here, what is not
//
// Every query carries the person: a shared address book, a group's or the
// organisation's calendar and chats (end-to-end encrypted) are never inside.
// Without "provider copies" Sync-mode mail the provider holds (the instance
// backup's rule) and the entries of calendars synced from a provider are left
// out. Names are portable to Windows, macOS and Linux (portableName) and unique
// within their folder, compared as those file systems compare them (PathTree).
import type { RowDataPacket } from 'mysql2/promise';
import type { ZipEntry } from './export-zip';
import fs from 'node:fs';
import path from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer';
import { db } from '../state';
import { buildExport } from './contacts-export';
import { parseDatetimeToMillis } from './calendar';
import { allDayRange, allDayZone, isValidTimeZone, resolveUserTimeZone } from './calendar-ical';
import { mailPathUnderRoot, rawRoot } from './mail-storage';
import { parseStoredRecipients } from './mail-recipients';
import { providerCopySql } from './instance-backup-scope';
import { RECORDINGS_ROOT } from './recordings';
import { placeholders } from './sql';

const ICAL: typeof import('ical.js').default = require('ical.js');

type Row = RowDataPacket & Record<string, unknown>;
const EXPORT_SECTIONS = ['mail', 'contacts', 'calendar', 'recordings'] as const;
type ExportSection = typeof EXPORT_SECTIONS[number];
const PAGE = 500;
const PRODID = '-//UniHub//Export//EN';
// Windows reserves these device names, with or without an extension.
const RESERVED_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;
// Control characters, the characters Windows forbids in a name, and
// direction overrides, which could make "gpj.exe" read as "exe.jpg".
// eslint-disable-next-line no-control-regex -- the control characters are what it refuses
const UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f-\u009f<>:"/\\|?*\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function truncateBytes(value: string, maxBytes: number) {
  let out = '';
  let bytes = 0;
  for (const character of value) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > maxBytes) break;
    out += character;
    bytes += size;
  }
  return out;
}

/**
 * One file or folder name that Windows, macOS and Linux all accept, at most
 * maxBytes of UTF-8: no forbidden or control characters, no trailing dot or
 * space, no leading dot (a hidden file, or "..") and no reserved device name.
 */
function portableName(value: unknown, { maxBytes = 120, fallback = 'Untitled' }: { maxBytes?: number; fallback?: string } = {}) {
  let name = String(value ?? '').normalize('NFC').replace(UNSAFE_CHARACTERS, '_').replace(/\s+/g, ' ').trim();
  name = truncateBytes(name, maxBytes).replace(/[. ]+$/, '').replace(/^\.+/, dots => '_'.repeat(dots.length));
  if (!name) name = fallback;
  if (RESERVED_NAME.test(name.split('.')[0].trimEnd())) name = `_${name}`;
  return name;
}

interface PathNode { path: string; names: Set<string>; folders: Map<string, PathNode>; files: number }
// Names as case-insensitive file systems compare them, a little more
// strictly: through upper case first, so letters with several lower-case
// forms (Σ, σ, ς) or an upper-case form of two letters (ß, SS) meet.
const folded = (name: string) => name.normalize('NFC').toUpperCase().toLowerCase().normalize('NFC');
const pathNode = (at: string): PathNode => ({ path: at, names: new Set(), folders: new Map(), files: 0 });

/**
 * The names of an archive as a tree: in each folder, files and subfolders
 * share one set of names, so a file never takes a name a folder needs and
 * "Memo" and "memo" never meet. A folder is found again by the identity of
 * what it stands for, so two sources whose portable names agree get two
 * folders: "Work_Docs" and "Work_Docs (2)".
 */
class PathTree {
  private root = pathNode('');

  private free(parent: PathNode, base: string, extension: string) {
    let name = `${base}${extension}`;
    for (let copy = 2; parent.names.has(folded(name)); copy += 1) name = `${base} (${copy})${extension}`;
    parent.names.add(folded(name));
    return name;
  }

  folder(parent: PathNode | null, name: string, identity = name) {
    const at = parent || this.root;
    const known = at.folders.get(identity);
    if (known) return known;
    const chosen = this.free(at, name, '');
    const node = pathNode(at.path ? `${at.path}/${chosen}` : chosen);
    at.folders.set(identity, node);
    return node;
  }

  file(parent: PathNode, base: string, extension = '') {
    parent.files += 1;
    return `${parent.path}/${this.free(parent, base, extension)}`;
  }
}

const flag = (value: unknown) => value === true || value === 1 || value === '1';
const utcDate = (value: unknown) => {
  const ms = parseDatetimeToMillis(value);
  return ms === null ? 'undated' : new Date(ms).toISOString().slice(0, 10);
};
const utcTime = (ms: number) => ICAL.Time.fromJSDate(new Date(ms), true);
function addText(component: InstanceType<typeof ICAL.Component>, name: string, value: unknown) {
  if (value != null && String(value).trim() !== '') component.addPropertyWithValue(name, String(value));
}
// A ToDo state as iCalendar says it; UniHub's own states as an X- property.
const TASK_STATUS: Readonly<Record<string, string>> = Object.freeze({ done: 'COMPLETED', cancelled: 'CANCELLED', in_progress: 'IN-PROCESS' });

/**
 * One calendar's events and tasks as iCalendar: a VEVENT per event, a VTODO
 * per ToDo-only item (undated: UniHub stores placeholder times) and each
 * checklist point as a VTODO related to its parent. Times in UTC; all-day
 * events as dates in timeZone. A repeating event is written once, as its
 * series stores it. A provider calendar's (`synced`) repeating event is
 * stored as its dates, one row each with the series' UID: each is written
 * as an event of its own, without the rule.
 */
function calendarIcs(name: string, events: readonly Row[], subtasks: readonly Row[], timeZone: string, now = Date.now(), series: readonly Row[] = [], synced = false) {
  const calendar = new ICAL.Component('vcalendar');
  calendar.addPropertyWithValue('version', '2.0');
  calendar.addPropertyWithValue('prodid', PRODID);
  calendar.addPropertyWithValue('x-wr-calname', name);
  const byEvent = new Map<string, Row[]>();
  for (const subtask of subtasks) byEvent.set(String(subtask.event_id), [...(byEvent.get(String(subtask.event_id)) || []), subtask]);
  const written = new Set<string>();
  const uids = new Map<string, number>();
  for (const event of events) uids.set(String(event.uid || event.id), (uids.get(String(event.uid || event.id)) ?? 0) + 1);
  for (const row of series) {
    try {
      for (const vevent of new ICAL.Component(ICAL.parse(String(row.ics))).getAllSubcomponents('vevent')) calendar.addSubcomponent(vevent);
      written.add(String(row.id));
    } catch { /* unreadable: its dates are written one by one below */ }
  }
  for (const event of events) {
    if (written.has(String(event.series_id))) continue;
    const startMs = parseDatetimeToMillis(event.start_time);
    const endMs = parseDatetimeToMillis(event.end_time);
    if (startMs === null) continue;
    const task = flag(event.is_todo_only);
    const item = new ICAL.Component(task ? 'vtodo' : 'vevent');
    const own = String(event.uid || event.id);
    const uid = synced && uids.get(own)! > 1 ? `${own}-${event.id}` : own;
    item.addPropertyWithValue('uid', uid);
    item.addPropertyWithValue('dtstamp', utcTime(now));
    addText(item, 'summary', event.title);
    addText(item, 'description', event.description);
    addText(item, 'location', event.location);
    if (task) {
      // Undated: no DTSTART or DUE.
    } else if (flag(event.all_day)) {
      const range = allDayRange(startMs, endMs ?? startMs, allDayZone(event, startMs) ?? timeZone);
      item.addPropertyWithValue('dtstart', range.start);
      item.addPropertyWithValue('dtend', range.end);
    } else {
      item.addPropertyWithValue('dtstart', utcTime(startMs));
      item.addPropertyWithValue('dtend', utcTime(Math.max(endMs ?? startMs, startMs)));
    }
    if (!synced && typeof event.recurrence === 'string' && /^FREQ=[A-Z]+(;[A-Z]+=[A-Za-z0-9,:+-]+)*$/.test(event.recurrence)) {
      try { item.addPropertyWithValue('rrule', ICAL.Recur.fromString(event.recurrence)); } catch { /* not a rule iCalendar reads */ }
    }
    const state = typeof event.todo_status === 'string' ? event.todo_status : null;
    if (task) {
      item.addPropertyWithValue('status', (state && TASK_STATUS[state]) || 'NEEDS-ACTION');
      const doneMs = parseDatetimeToMillis(event.done_at);
      if (state === 'done' && doneMs !== null) item.addPropertyWithValue('completed', utcTime(doneMs));
    } else if (state === 'cancelled') {
      item.addPropertyWithValue('status', 'CANCELLED');
    }
    if (state) item.addPropertyWithValue('x-unihub-todo-status', state);
    calendar.addSubcomponent(item);
    for (const subtask of (byEvent.get(String(event.id)) || []).sort((a, b) => Number(a.position) - Number(b.position))) {
      const child = new ICAL.Component('vtodo');
      child.addPropertyWithValue('uid', `${uid}-subtask-${subtask.id}`);
      child.addPropertyWithValue('dtstamp', utcTime(now));
      addText(child, 'summary', subtask.title);
      child.addPropertyWithValue('status', flag(subtask.is_done) ? 'COMPLETED' : flag(subtask.in_progress) ? 'IN-PROCESS' : 'NEEDS-ACTION');
      const due = typeof subtask.due_date === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(subtask.due_date)?.[0]
        : subtask.due_date instanceof Date ? subtask.due_date.toISOString().slice(0, 10) : undefined;
      if (due) child.addPropertyWithValue('due', ICAL.Time.fromDateString(due));
      child.addPropertyWithValue('related-to', uid).setParameter('reltype', 'PARENT');
      calendar.addSubcomponent(child);
    }
  }
  return calendar.toString().replace(/\r?\n/g, '\r\n') + '\r\n';
}

const AUDIO_EXTENSIONS: Readonly<Record<string, string>> = Object.freeze({
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg',
  'audio/opus': 'opus', 'audio/webm': 'webm', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac',
});
function recordingExtension(row: Row) {
  for (const name of [row.original_filename, row.storage_path]) {
    const match = /\.([a-z0-9]{1,8})$/i.exec(String(name ?? ''));
    if (match) return `.${match[1].toLowerCase()}`;
  }
  return `.${AUDIO_EXTENSIONS[String(row.content_type ?? '').split(';')[0].trim().toLowerCase()] || 'bin'}`;
}

/** A stored file the person's row names, as a regular file inside its root and the person's folder there, links resolved; null otherwise. */
async function ownedFile(root: string, userId: string, stored: unknown) {
  if (typeof stored !== 'string' || !stored) return null;
  const base = path.join(path.resolve(root), userId);
  const resolved = path.resolve(stored);
  if (!resolved.startsWith(`${base}${path.sep}`)) return null;
  try {
    const [real, realBase] = await Promise.all([fs.promises.realpath(resolved), fs.promises.realpath(base)]);
    if (!real.startsWith(`${realBase}${path.sep}`)) return null;
    return (await fs.promises.stat(real)).isFile() ? real : null;
  } catch { return null; }
}

interface Counts { messages: number; composed: number; contacts: boolean; calendars: number; recordings: number; missing: number }

// A message without a stored original, written from what UniHub stored of it.
async function composedMessage(userId: string, email: Row) {
  const [attachments] = await db.execute<Row[]>(
    'SELECT filename, content_type, storage_path, content_id FROM email_attachments WHERE email_id = ? AND user_id = ? ORDER BY created_at, id', [email.id, userId]);
  const files = [];
  for (const attachment of attachments) {
    const file = mailPathUnderRoot('attachment', attachment.storage_path as string);
    if (file && await fs.promises.stat(file).then(stat => stat.isFile(), () => false)) {
      files.push({ filename: String(attachment.filename || 'attachment'), contentType: String(attachment.content_type || 'application/octet-stream'), path: file,
        ...attachment.content_id ? { cid: String(attachment.content_id).replace(/^<|>$/g, '') } : {} });
    }
  }
  const received = parseDatetimeToMillis(email.received_at);
  const list = (value: unknown) => { try { return parseStoredRecipients(value); } catch { return []; } };
  return new MailComposer({
    from: email.from_name ? { name: String(email.from_name), address: String(email.from_address) } : String(email.from_address),
    to: list(email.to_addresses), cc: list(email.cc_addresses),
    subject: String(email.subject ?? ''),
    ...email.message_id ? { messageId: String(email.message_id) } : {},
    ...received !== null ? { date: new Date(received) } : {},
    ...email.in_reply_to ? { inReplyTo: String(email.in_reply_to) } : {},
    ...email.references_header ? { references: String(email.references_header) } : {},
    text: typeof email.body_text === 'string' ? email.body_text : undefined,
    html: typeof email.body_html === 'string' ? email.body_html : undefined,
    attachments: files,
  }).compile().build();
}

async function* mailEntries(userId: string, providerCopies: boolean, counts: Counts, tree: PathTree): AsyncGenerator<ZipEntry> {
  const [accounts] = await db.execute<Row[]>('SELECT id, email_address FROM mail_accounts WHERE user_id = ?', [userId]);
  const [folders] = await db.execute<Row[]>('SELECT slug, display_name FROM mail_folders WHERE user_id = ?', [userId]);
  const addresses = new Map(accounts.map(row => [String(row.id), row.email_address]));
  const names = new Map(folders.map(row => [String(row.slug), String(row.display_name || row.slug)]));
  const mailRoot = tree.folder(null, 'Mail');
  const folderOf = (email: Row) => {
    const accountId = String(email.mail_account_id ?? '');
    const slug = String(email.folder ?? '');
    const parts = String(names.get(slug) || slug || 'Inbox').split('/').filter(part => part.trim());
    // Deeper than eight levels, the rest joins the last folder's name.
    const levels = parts.length > 8 ? [...parts.slice(0, 7), parts.slice(7).join(' - ')] : parts.length ? parts : ['Inbox'];
    let node = tree.folder(mailRoot, portableName(addresses.get(accountId), { maxBytes: 64, fallback: 'Local mail' }), `account:${accountId}`);
    for (const [level, part] of levels.entries()) {
      const identity = `${accountId}\0${levels.slice(0, level + 1).join('/')}${level === levels.length - 1 ? `\0${slug}` : ''}`;
      node = tree.folder(node, portableName(part, { maxBytes: 64, fallback: 'Folder' }), identity);
    }
    return node;
  };
  const kept = providerCopies ? '' : ` AND NOT ${providerCopySql('e')}`;
  let after: [unknown, string] | null = null;
  for (;;) {
    const page: Row[] = (await db.query<Row[]>(
      `SELECT e.id, e.mail_account_id, e.folder, e.subject, e.received_at, e.raw_storage_path FROM emails e
       WHERE e.user_id = ?${after ? ' AND (e.received_at > ? OR (e.received_at = ? AND e.id > ?))' : ''}${kept}
       ORDER BY e.received_at, e.id LIMIT ${PAGE}`, after ? [userId, after[0], after[0], after[1]] : [userId]))[0];
    if (!page.length) break;
    after = [page[page.length - 1].received_at, String(page[page.length - 1].id)];
    for (const email of page) {
      const folder = folderOf(email);
      const base = portableName(`${String(folder.files + 1).padStart(5, '0')} ${utcDate(email.received_at)} ${String(email.subject ?? '').trim() || '(no subject)'}`, { maxBytes: 100 });
      const name = tree.file(folder, base, '.eml');
      const original = await ownedFile(rawRoot(), userId, email.raw_storage_path);
      counts.messages += 1;
      if (original) {
        yield { name, filePath: original };
        continue;
      }
      const [[stored]] = await db.execute<Row[]>(
        `SELECT id, message_id, subject, from_address, from_name, to_addresses, cc_addresses, body_text, body_html, received_at, in_reply_to, references_header
         FROM emails WHERE id = ? AND user_id = ?`, [email.id, userId]);
      if (!stored) continue;
      counts.composed += 1;
      yield { name, data: await composedMessage(userId, stored), modifiedAt: new Date(parseDatetimeToMillis(email.received_at) ?? Date.now()) };
    }
  }
}

async function* contactEntries(userId: string, counts: Counts, scratch: string): AsyncGenerator<ZipEntry> {
  const file = await buildExport(userId, 'vcard4', null).catch(error => {
    if ((error as { code?: string }).code === 'NO_CONTACTS') return null;
    throw error;
  });
  if (!file) return;
  // Written to a file first: a vCard with photos can be larger than memory should hold.
  const out = await fs.promises.open(scratch, 'w', 0o600);
  try {
    for await (const slice of file.slices!) await out.write(slice);
  } finally {
    await out.close();
  }
  counts.contacts = true;
  yield { name: 'Contacts/Contacts.vcf', filePath: scratch };
}

async function* calendarEntries(userId: string, providerCopies: boolean, counts: Counts, tree: PathTree): AsyncGenerator<ZipEntry> {
  const [[user]] = await db.execute<Row[]>('SELECT timezone FROM users WHERE id = ?', [userId]);
  const timeZone = resolveUserTimeZone(isValidTimeZone(user?.timezone) ? user.timezone : 'UTC');
  const [calendars] = await db.execute<Row[]>(
    `SELECT c.id, c.name, a.provider FROM calendar_calendars c LEFT JOIN calendar_accounts a ON a.id = c.account_id AND a.user_id = c.user_id
     WHERE c.user_id = ? AND c.deleted_at IS NULL${providerCopies ? '' : " AND (a.id IS NULL OR a.provider = 'local')"}
     ORDER BY c.name, c.id`, [userId]);
  const root = tree.folder(null, 'Calendars');
  const owned: { id: string | null; name: string; synced?: boolean }[] = [
    ...calendars.map(row => ({ id: String(row.id), name: String(row.name || 'Calendar'), synced: row.provider != null && row.provider !== 'local' })), { id: null, name: 'Calendar' }];
  for (const calendar of owned) {
    const [events] = await db.execute<Row[]>(
      `SELECT * FROM calendar_events WHERE user_id = ? AND ${calendar.id === null ? 'calendar_id IS NULL' : 'calendar_id = ?'}`,
      calendar.id === null ? [userId] : [userId, calendar.id]);
    if (!events.length) continue;
    const ids = events.map(event => String(event.id));
    const subtasks: Row[] = [];
    for (let start = 0; start < ids.length; start += 1000) {
      const slice = ids.slice(start, start + 1000);
      const [rows] = await db.execute<Row[]>(`SELECT * FROM calendar_event_subtasks WHERE user_id = ? AND event_id IN (${placeholders(slice)})`, [userId, ...slice]);
      subtasks.push(...rows);
    }
    const [series] = calendar.id === null ? [[] as Row[]] : await db.execute<Row[]>(
      'SELECT s.id, s.ics FROM calendar_series s JOIN calendar_calendars c ON c.id = s.calendar_id WHERE s.calendar_id = ? AND c.user_id = ?', [calendar.id, userId]);
    counts.calendars += 1;
    yield { name: tree.file(root, portableName(calendar.name, { maxBytes: 100, fallback: 'Calendar' }), '.ics'), data: calendarIcs(calendar.name, events, subtasks, timeZone, Date.now(), series, calendar.synced) };
  }
}

async function* recordingEntries(userId: string, counts: Counts, tree: PathTree): AsyncGenerator<ZipEntry> {
  let after: [unknown, string] | null = null;
  for (;;) {
    const page: Row[] = (await db.query<Row[]>(
      `SELECT id, title, original_filename, content_type, storage_path, category, created_at FROM recordings
       WHERE user_id = ?${after ? ' AND (created_at > ? OR (created_at = ? AND id > ?))' : ''} ORDER BY created_at, id LIMIT ${PAGE}`,
      after ? [userId, after[0], after[0], after[1]] : [userId]))[0];
    if (!page.length) break;
    after = [page[page.length - 1].created_at, String(page[page.length - 1].id)];
    for (const row of page) {
      const file = await ownedFile(RECORDINGS_ROOT, userId, row.storage_path);
      if (!file) { counts.missing += 1; continue; }
      const folder = tree.folder(null, row.category === 'music' ? 'Music' : 'Recordings');
      counts.recordings += 1;
      yield { name: tree.file(folder, portableName(row.title, { maxBytes: 100, fallback: 'Recording' }), recordingExtension(row)), filePath: file };
    }
  }
}

// A count with its noun: "1 calendar", "2 calendars".
const some = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function readme(sections: readonly ExportSection[], providerCopies: boolean, counts: Counts) {
  const lines = [
    'Export my data (UniHub)', '=======================', '',
    `Made ${new Date().toISOString().slice(0, 10)}. What is here:`,
    ...sections.includes('mail') ? [`  Mail/          ${some(counts.messages, 'message as an .eml file', 'messages as .eml files')}, by account and folder`] : [],
    ...sections.includes('contacts') ? [`  Contacts/      ${counts.contacts ? 'your contacts as one vCard 4.0 file' : 'no contacts'}`] : [],
    ...sections.includes('calendar') ? [`  Calendars/     ${some(counts.calendars, 'calendar with its events and tasks as an iCalendar (.ics) file', 'calendars with their events and tasks as iCalendar (.ics) files')}`] : [],
    ...sections.includes('recordings') ? [`  Recordings/, Music/   ${some(counts.recordings, 'recording as its stored audio file', 'recordings as their stored audio files')}`] : [],
    '',
    'Not here: chats (end-to-end encrypted, the server cannot read them), settings,',
    'the security and activity logs, the bin, and anything others share with you',
    '(a shared address book, a group\'s or the organisation\'s calendar).',
    ...providerCopies ? [] : ['Mail and calendar entries your providers also hold were left out, as chosen.'],
    ...counts.composed ? [some(counts.composed, 'message had no stored original; it was written from what UniHub stored of it.', 'messages had no stored original; they were written from what UniHub stored of them.')] : [],
    ...counts.missing ? [some(counts.missing, 'recording was left out: its file is missing on the server.', 'recordings were left out: their files are missing on the server.')] : [],
    '',
    'Thunderbird: the ImportExportTools NG add-on imports a folder of .eml files.',
    'Contacts and calendars import with File > Import in most programs.', '',
  ];
  return lines.join('\r\n');
}

/**
 * The entries of one person's export, section by section, README last.
 * `scratch` is a path the contacts file may be written to first; the caller
 * removes it.
 */
async function* exportEntries(userId: string, sections: readonly ExportSection[], { providerCopies, scratch }: { providerCopies: boolean; scratch: string }): AsyncGenerator<ZipEntry> {
  const counts: Counts = { messages: 0, composed: 0, contacts: false, calendars: 0, recordings: 0, missing: 0 };
  const tree = new PathTree();
  if (sections.includes('mail')) yield* mailEntries(userId, providerCopies, counts, tree);
  if (sections.includes('contacts')) yield* contactEntries(userId, counts, scratch);
  if (sections.includes('calendar')) yield* calendarEntries(userId, providerCopies, counts, tree);
  if (sections.includes('recordings')) yield* recordingEntries(userId, counts, tree);
  yield { name: 'README.txt', data: readme(sections, providerCopies, counts) };
}

export { EXPORT_SECTIONS, exportEntries, portableName, calendarIcs };
export type { ExportSection };
