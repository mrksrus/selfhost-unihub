import { t } from '@/i18n';
import { formatPattern } from '@/i18n/format';
/** "today", "yesterday", "3 days ago" or a date, for when a device was last used. */
export function lastActiveLabel(iso: string, now = new Date()) {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((day(now) - day(new Date(iso))) / 86_400_000);
  if (days <= 0) return t('today');
  if (days === 1) return t('yesterday');
  if (days < 7) return t('{days} days ago', { days });
  // The day as the lines beside it write theirs ("signed in since 2 May 2026").
  return t('on {date}', { date: formatPattern(new Date(iso), 'd MMM yyyy') });
}
