// The strips of the week and a device's layout, in the words Calendar's screens share.
import type { CalendarCalendar } from '@/lib/calendar-api';
import { parseLayout } from '@/lib/calendar-strips';
import type { DeviceCalendarLayout } from '@/lib/devices-api';
import { t, tn } from '@/i18n';
import { formatAgo } from '@/i18n/format';

/** A strip by its first calendar, "Office move +1". */
export const stripName = (calendars: readonly Pick<CalendarCalendar, 'name'>[]) => `${calendars[0]?.name ?? t('Empty')}${calendars.length > 1 ? ` +${calendars.length - 1}` : ''}`;

export const usedAgo = (device: DeviceCalendarLayout) => t('Used {ago}', { ago: formatAgo(new Date(device.last_seen_at)) });

/** What a device's layout holds: its strips, and how many of its calendars are ticked. */
export function layoutSummary(device: DeviceCalendarLayout) {
  const layout = parseLayout(device.layout) ?? { strips: [], off: [] };
  const all = layout.strips.flat();
  return { strips: tn('{count} strip', '{count} strips', layout.strips.length),
    ticked: tn('{ticked} of {count} calendar ticked', '{ticked} of {count} calendars ticked', all.length, { ticked: all.filter(id => !layout.off.includes(id)).length }) };
}
