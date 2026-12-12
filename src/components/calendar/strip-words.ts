// The strips of the week and a device's layout, in the words Calendar's screens share.
import { formatDistanceToNowStrict } from 'date-fns';
import type { CalendarCalendar } from '@/lib/calendar-api';
import { parseLayout } from '@/lib/calendar-strips';
import type { DeviceCalendarLayout } from '@/lib/devices-api';

/** A strip by its first calendar, "Office move +1". */
export const stripName = (calendars: readonly Pick<CalendarCalendar, 'name'>[]) => `${calendars[0]?.name ?? 'Empty'}${calendars.length > 1 ? ` +${calendars.length - 1}` : ''}`;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const usedAgo = (device: DeviceCalendarLayout) => `Used ${formatDistanceToNowStrict(new Date(device.last_seen_at), { addSuffix: true })}`;

/** What a device's layout holds: its strips, and how many of its calendars are ticked. */
export function layoutSummary(device: DeviceCalendarLayout) {
  const layout = parseLayout(device.layout) ?? { strips: [], off: [] };
  const all = layout.strips.flat();
  return { strips: count(layout.strips.length, 'strip'), ticked: `${all.filter(id => !layout.off.includes(id)).length} of ${count(all.length, 'calendar')} ticked` };
}
