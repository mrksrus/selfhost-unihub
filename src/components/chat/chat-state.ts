// How the Chat screens read the engine, and the words they share.
import { useCallback, useSyncExternalStore } from 'react';
import { isThisYear, isToday, isYesterday } from 'date-fns';
import type { ChatCallEntry, ChatConversationSummary, ChatDeviceName, ChatEngine, ChatEngineSnapshot, ChatMember, ChatThreadItem, ChatThreadMessage } from '@/lib/chat/types';
import { deviceLabel } from '@/lib/devices-api';
import { MIN_PASSPHRASE_LENGTH } from '@/lib/chat/key-backup';
import { t, tn } from '@/i18n';
import { formatPattern } from '@/i18n/format';

const never = () => () => {};

function useEngineStore<T>(engine: ChatEngine | null, read: () => T): T {
  const subscribe = useCallback((notify: () => void) => (engine ? engine.subscribe(notify) : never()), [engine]);
  return useSyncExternalStore(subscribe, read);
}

/** The engine's snapshot, read again whenever the engine says something changed; null without an engine. */
export function useChatSnapshot(engine: ChatEngine | null): ChatEngineSnapshot | null {
  return useEngineStore(engine, () => (engine ? engine.snapshot() : null));
}

/** A conversation's items; null until the device's store was read. */
export function useChatThread(engine: ChatEngine, conversationId: string): ChatThreadItem[] | null {
  return useEngineStore(engine, () => engine.thread(conversationId));
}

/** A chat's people; null while they load and after a load that failed (asking again tries again). */
export function useChatMembers(engine: ChatEngine, conversationId: string): ChatMember[] | null {
  return useEngineStore(engine, () => engine.members(conversationId));
}

/** The person's devices by name, as Settings › Security and devices lists them. */
export const deviceNames = (devices: ChatDeviceName[]) => devices.map(deviceLabel).join(', ');

/** The longest message the server takes. */
export const MAX_MESSAGE_LENGTH = 8000;

export const chatHref = (conversationId: string) => `/chat?c=${encodeURIComponent(conversationId)}`;

export const messageTime = (iso: string) => formatPattern(new Date(iso), 'HH:mm');

/** A conversation's last activity in its row: the time today, then "Yesterday", then the date. */
export function listTime(iso: string) {
  const date = new Date(iso);
  if (isToday(date)) return formatPattern(date, 'HH:mm');
  if (isYesterday(date)) return t('Yesterday');
  return formatPattern(date, isThisYear(date) ? 'd MMM' : 'd MMM yyyy');
}

/** The heading over a day's messages. */
export function dayLabel(iso: string) {
  const date = new Date(iso);
  if (isToday(date)) return t('Today');
  if (isYesterday(date)) return t('Yesterday');
  return formatPattern(date, isThisYear(date) ? 'EEEE d MMMM' : 'd MMMM yyyy');
}

const CALL_ENDINGS = { missed: t('Missed call'), cancelled: t('Missed call'), busy: t('Missed call'), declined: t('Call declined'), failed: t('Call failed'), answered: t('Voice call') } as const;

/** A call's entry in words: "Voice call, 5 min" (a group chat's with its people: "Voice call, 4 people, 5 min"), or how it ended for this person. */
export function callEntryLine(call: ChatCallEntry, fromMe: boolean, group = false) {
  if (call.outcome === 'answered' && call.answered_at) {
    const minutes = Math.max(1, Math.round((Date.parse(call.ended_at) - Date.parse(call.answered_at)) / 60_000));
    return group ? t('Voice call, {people} people, {minutes} min', { people: call.people, minutes }) : t('Voice call, {minutes} min', { minutes });
  }
  return (fromMe || call.missed === false) && call.outcome !== 'declined' && call.outcome !== 'failed' ? t('No answer') : CALL_ENDINGS[call.outcome];
}

/** A call the person missed: the server says so; an entry stored before it did goes by its outcome. */
export const missedCall = (call: ChatCallEntry, fromMe: boolean) => !fromMe && (call.missed ?? (call.outcome === 'missed' || call.outcome === 'cancelled' || call.outcome === 'busy'));

/** The second line of a conversation's row. */
export function lastMessageLine({ last_message: last, group }: ChatConversationSummary) {
  if (!last) return t('No messages yet');
  if (last.call) return callEntryLine(last.call, last.from_me, !!group);
  if (last.deleted) return t('Message deleted');
  if (last.text === null) return t('Message could not be read');
  // A message without text carries files.
  if (!last.text) return last.from_me ? t('You sent a file') : t('File');
  return last.from_me ? t('You: {text}', { text: last.text }) : last.text;
}

/** How far an own message got, once the server has it: "Read by 3 of 7" in a group chat, where the people who read it are known. */
export function deliveryLabel({ delivery, read_by: readBy }: ChatThreadMessage) {
  if (readBy?.people.length) return t('Read by {count} of {of}', { count: readBy.people.length, of: readBy.of });
  return delivery === 'sent' ? t('Sent') : delivery === 'delivered' ? t('Delivered') : delivery === 'read' ? t('Read') : null;
}

/** A length in minutes and seconds: of a voice message, or of the recording so far. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// Web addresses, mailto links and plain email addresses; a link does not end in the sentence's punctuation.
// An address starts only where a word starts, so a long run without "@" is scanned once, not from every character.
// Built at run time: Safari before 16.4 cannot compile the lookbehind, and this module loads with every page.
const LINK = (() => {
  const web = String.raw`https?:\/\/[^\s<>"]+[^\s<>".,:;!?)\]}']|mailto:[^\s<>"]+[^\s<>".,:;!?)\]}']`;
  try {
    return new RegExp(String.raw`(${web}|(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)`, 'gu');
  } catch {
    return new RegExp(`(${web})`, 'gu');
  }
})();

/**
 * A message's text in pieces: plain text, the web and email addresses in it
 * (an email address as a mailto link), and "@name" for each of `people`.
 * Nothing else becomes a link or a mention.
 */
export function textParts<P extends { name: string }>(text: string, people: P[] = []): { text: string; href?: string; mention?: P }[] {
  // The longest name first: "@Alex Example" is not a mention of an "Alex" who is in the chat too.
  const names = people.map(person => person.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  const mention = names.length ? new RegExp(`(@(?:${names.join('|')}))(?![\\p{L}\\p{N}])`, 'gu') : null;
  // split() with one capture group puts the addresses, and then the mentions, at the odd places.
  return text.split(LINK).flatMap<{ text: string; href?: string; mention?: P }>((part, index) => (index % 2 ? [{ text: part, href: /^(?:https?|mailto):/i.test(part) ? part : `mailto:${part}` }]
    : !mention ? [{ text: part }]
    // Not inside a word: the "@" of a mail address mentions nobody.
    : part.split(mention).map((piece, at, pieces) => (at % 2 && !/[\p{L}\p{N}]$/u.test(pieces[at - 1]) ? { text: piece, mention: people.find(person => piece === `@${person.name}`) } : { text: piece }))))
    .filter(part => part.text);
}

/** A passphrase's characters as the engine counts them. */
export const passphraseLength = (passphrase: string) => [...passphrase.normalize('NFC')].length;

/**
 * A rough hint, not a measure: 0 while too short, then weak, fair or strong.
 * Length counts most; one repeated character or one kind of character keeps
 * a short passphrase weak.
 */
export function passphraseStrength(passphrase: string): { level: 0 | 1 | 2 | 3; hint: string } {
  const length = passphraseLength(passphrase);
  const missing = MIN_PASSPHRASE_LENGTH - length;
  if (missing > 0) return { level: 0, hint: length ? tn('{count} more character', '{count} more characters', missing) : t('At least {minimum} characters', { minimum: MIN_PASSPHRASE_LENGTH }) };
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\d]/u].filter(kind => kind.test(passphrase)).length;
  if (new Set(passphrase.toLowerCase()).size < 6 || (length < 16 && kinds < 2)) return { level: 1, hint: t('Too weak. Make it longer, or use several unrelated words.') };
  if (length >= 20 && kinds >= 2) return { level: 3, hint: t('Strong.') };
  return { level: 2, hint: t('Fair. Longer is stronger: four or more unrelated words work well.') };
}
