import { addDays, addHours, addMinutes, addMonths, addWeeks, isSameDay, isSameYear, isThisYear, set } from 'date-fns';
import type { SnoozeChoice } from '@/lib/settings-api';
import { t, tn } from '@/i18n';
import { formatPattern } from '@/i18n/format';

// The times Snooze and Send later offer (0.24). "Morning" is 08:00 in the
// browser's local time; "tomorrow" and "next week" land on that hour so a
// message comes back (or goes out) at the start of a working day.
export const MORNING_HOUR = 8;

export const morningOf = (date: Date) => set(date, { hours: MORNING_HOUR, minutes: 0, seconds: 0, milliseconds: 0 });
export const tomorrowMorning = (now: Date) => morningOf(addDays(now, 1));
/** Monday 08:00 of the next week; on a Sunday that is tomorrow. */
export function nextMondayMorning(now: Date) {
  const ahead = (8 - now.getDay()) % 7 || 7;
  return morningOf(addDays(now, ahead));
}

export interface WhenChoice { id: string; label: string; at: Date }

/** When a snooze choice ends. */
export function snoozeChoiceTime(choice: SnoozeChoice, now: Date): Date {
  switch (choice) {
    case '1h': return addHours(now, 1);
    case '3h': return addHours(now, 3);
    case 'tomorrow': return tomorrowMorning(now);
    case '1d': return addDays(now, 1);
    case '2d': return addDays(now, 2);
    case 'next_week': return nextMondayMorning(now);
    case '1w': return addWeeks(now, 1);
    case '2w': return addWeeks(now, 2);
    case '1mo': return addMonths(now, 1);
  }
}

const SNOOZE_LABELS: Record<SnoozeChoice, string> = {
  '1h': t('In 1 hour'), '3h': t('In 3 hours'), tomorrow: t('Tomorrow morning'), '1d': t('In 1 day'), '2d': t('In 2 days'),
  next_week: t('Next week'), '1w': t('In 1 week'), '2w': t('In 2 weeks'), '1mo': t('In 1 month'),
};
export const snoozeChoiceLabel = (choice: SnoozeChoice) => SNOOZE_LABELS[choice];

/** When a message arrived, in full, as the reader and a quote's header show it, in the person's time zone. */
export const messageDate = (value: string, timeZone: string | null) => formatPattern(new Date(value), 'd MMM yyyy, HH:mm', timeZone);

/** What happens to a snoozed message (Settings > Mail: Snoozed messages), for the snooze time pickers. */
export const snoozeDescription = (keep: boolean) => keep
  ? t('The message stays in its folder. At this time you get a notification.')
  : t('The message leaves its list and comes back at this time, with a notification.');

/** The person's snooze choices (Settings, Mail) as menu entries; unknown tokens are left out. */
export function snoozeChoices(choices: readonly string[], now = new Date()): WhenChoice[] {
  return choices.filter((choice): choice is SnoozeChoice => choice in SNOOZE_LABELS)
    .map(choice => ({ id: choice, label: snoozeChoiceLabel(choice), at: snoozeChoiceTime(choice, now) }));
}

/** Send later: in a minute, in 15 minutes, in an hour, tomorrow morning, and Monday morning before a weekend. */
export function sendLaterChoices(now = new Date()): WhenChoice[] {
  const choices: WhenChoice[] = [
    { id: '1m', label: t('In 1 minute'), at: addMinutes(now, 1) },
    { id: '15m', label: t('In 15 minutes'), at: addMinutes(now, 15) },
    { id: '1h', label: t('In 1 hour'), at: addHours(now, 1) },
    { id: 'tomorrow', label: t('Tomorrow morning'), at: tomorrowMorning(now) },
  ];
  // On a Friday or Saturday the next working morning is Monday's; on a Sunday
  // "tomorrow morning" already is.
  if (now.getDay() === 5 || now.getDay() === 6) choices.push({ id: 'monday', label: t('Monday morning'), at: nextMondayMorning(now) });
  return choices;
}

/** The send delays Settings offers (compose_send_delay), in seconds. */
export const SEND_DELAYS = [
  { seconds: 0, label: t('Off') }, { seconds: 30, label: t('30 seconds') }, { seconds: 60, label: t('1 minute') },
  { seconds: 300, label: t('5 minutes') }, { seconds: 900, label: t('15 minutes') },
];
export const sendDelayLabel = (seconds: number) => SEND_DELAYS.find(delay => delay.seconds === seconds)?.label ?? tn('{count} second', '{count} seconds', seconds);

/** A time in the near future, as short as the distance allows: "10:41", "Fri 08:00", "15 Jun 08:00", "15 Jun 2027 08:00". */
export function formatWhen(value: Date | string, now = new Date()) {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  if (isSameDay(date, now)) return formatPattern(date, 'HH:mm');
  if (date.getTime() - now.getTime() < 6 * 24 * 60 * 60 * 1000 && date > now) return formatPattern(date, 'EEE HH:mm');
  return formatPattern(date, isThisYear(date) && isSameYear(date, now) ? 'd MMM HH:mm' : 'd MMM yyyy HH:mm');
}

/** The value of a datetime-local input for a date, in local time. */
export const toDateTimeLocal = (date: Date) => formatPattern(date, "yyyy-MM-dd'T'HH:mm");
/** The date a datetime-local input holds; null while it holds none. */
export function fromDateTimeLocal(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
