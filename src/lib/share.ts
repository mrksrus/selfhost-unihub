// What another app shared, on its way from the /share page to the composer or
// the contact import (src/pages/SharePage.tsx). Held in memory only, taken
// once, and dropped when the session ends (SessionQueryProvider).
import { discardShared, type SharedItems } from '@/lib/platform';

let handed: SharedItems | null = null;

export function handShared(items: SharedItems) { handed = items; }

export function takeShared() {
  const items = handed;
  handed = null;
  return items;
}

export function endSharedSession() {
  handed = null;
  void discardShared();
}

export type ShareKind = 'calendar' | 'contact' | 'mail';

const CALENDAR_TYPES = ['text/calendar', 'application/ics'];
const CONTACT_TYPES = ['text/vcard', 'text/x-vcard', 'text/directory'];

/** One calendar or contact file is offered to its import; its first lines must say so, whatever its name or type claims. */
export async function shareKind(items: SharedItems): Promise<ShareKind> {
  if (items.files.length !== 1) return 'mail';
  const [file] = items.files;
  const type = file.type.split(';')[0].trim().toLowerCase();
  const head = /^\uFEFF?\s*BEGIN:(VCALENDAR|VCARD)\b/i.exec(await file.slice(0, 4096).text())?.[1].toUpperCase();
  if (head === 'VCALENDAR' && (CALENDAR_TYPES.includes(type) || /\.(ics|ical|icalendar)$/i.test(file.name))) return 'calendar';
  if (head === 'VCARD' && (CONTACT_TYPES.includes(type) || /\.(vcf|vcard)$/i.test(file.name))) return 'contact';
  return 'mail';
}
