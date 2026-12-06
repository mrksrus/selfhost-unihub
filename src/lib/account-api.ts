/** "today", "yesterday", "3 days ago" or a date, for when a device was last used. */
export function lastActiveLabel(iso: string, now = new Date()) {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((day(now) - day(new Date(iso))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return `on ${new Date(iso).toLocaleDateString()}`;
}
