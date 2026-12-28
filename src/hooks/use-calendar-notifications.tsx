import { isOnline } from '@/lib/platform';
import { onAppEvent } from '@/lib/app-events';
import { useModules } from '@/hooks/use-modules';
import { useEffect } from 'react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/useAuth';
import { calendarApi, calendarQueryKeys, eventDays, formatEventTime, zonedDay, type CalendarEvent } from '@/lib/calendar-api';
import { calendarSettingsQueryOptions, selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';
import { pushEnabledForUser, showNotification } from '@/utils/service-worker';
import { useAfterStart } from '@/lib/start-phase';
import { t, tn } from '@/i18n';
import { formatPattern } from '@/i18n/format';

const DAY_MS = 86400000;
const NO_EVENTS: CalendarEvent[] = [];

/** The server's words for a reminder (notification-rules.ts), at the moment it shows. */
function reminderText(event: CalendarEvent, minutes: number, timezone: string | null) {
  const day = parseISO(eventDays(event, timezone).first);
  const ahead = differenceInCalendarDays(day, zonedDay(new Date(), timezone));
  const date = formatPattern(day, 'EEEE d MMMM');
  if (event.all_day) return ahead === 0 ? t('All day today') : ahead === 1 ? t('All day tomorrow') : t('All day on {date}', { date });
  if (minutes === 0) return t('Event is starting now');
  if (minutes < 60) return tn('Event starts in {count} minute', 'Event starts in {count} minutes', minutes);
  if (minutes < 1440 && minutes % 60 === 0) return tn('Event starts in {count} hour', 'Event starts in {count} hours', minutes / 60);
  const time = formatEventTime(event.start_time, 'HH:mm', timezone);
  return ahead === 0 ? t('Event starts today at {time}', { time }) : ahead === 1 ? t('Event starts tomorrow at {time}', { time }) : t('Event starts on {date} at {time}', { date, time });
}

export const useCalendarNotifications = () => {
  const { user } = useAuth();
  const timezone = user?.timezone ?? null;
  const { modules } = useModules();
  // After the start: a reminder due in its first seconds fires a moment late.
  const afterStart = useAfterStart();
  const active = afterStart && modules.some(module => module.id === 'calendar' && module.enabled && module.background);
  const queryClient = useQueryClient();
  // Nothing to load while this device shows no notifications; else the coming 8 days, a new range each day.
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const range = { includeTodos: true, includeDone: false, visibleOnly: true, rangeStart: new Date(today).toISOString(), rangeEnd: new Date(today + 9 * DAY_MS).toISOString() };
  const { data: events = NO_EVENTS } = useQuery({
    queryKey: calendarQueryKeys.list(range),
    queryFn: () => calendarApi.fetchEvents(range),
    enabled: !!user && active && pushEnabledForUser(user.id),
    staleTime: 60000,
    // Without a connection a new day keeps the reminders already loaded.
    placeholderData: keepPreviousData,
  });
  // The same choices the server applies to its reminders (notifications.ts,
  // calendarLevel): each calendar on or off, and how much a reminder shows.
  // Nothing is scheduled until both are known: a reminder already due would
  // otherwise show the event before the person's level arrived.
  const { data: detail } = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('reminder_notification_detail'), enabled: !!user && active });
  const { data: calendarSettings } = useQuery({ ...calendarSettingsQueryOptions, enabled: !!user && active });
  useEffect(() => {
    if (!user?.id || !active) return;
    const refresh = (detail: unknown) => {
      const data = detail as { userId?: string; kind?: string } | null;
      if (data?.userId === user.id && ['reminder', 'calendar', 'todo'].includes(data.kind ?? ''))
 void queryClient.invalidateQueries({ queryKey: calendarQueryKeys.all });
    };
    return onAppEvent('unihub:notification-data', refresh);
  }, [queryClient, user?.id, active]);
  // Best-effort local fallback while an offline page remains alive. Closed-app reminders come from the server.
  useEffect(() => {
    if (!user?.id || !active || !detail || !calendarSettings) return;
    const timers: number[] = [];
    const now = Date.now();
    for (const event of events) {
      if (event.todo_status === 'done' || event.todo_status === 'cancelled') continue;
      if (event.calendar_id && calendarSettings[event.calendar_id]?.notify_enabled.value === false) continue;
      const start = new Date(event.start_time).getTime();
      if (!Number.isFinite(start)) continue;
      const source = event.reminders?.length ? event.reminders : event.reminder_minutes == null ? [] : [event.reminder_minutes];
      for (const minutes of new Set(source.map(Number).filter(value => Number.isSafeInteger(value) && value >= 0))) {
        const due = start - minutes * 60000;
        if (due < now - 5 * 60000 || due > now + 7 * 86400000) continue;
        timers.push(window.setTimeout(() => {
          if (isOnline()
 || !pushEnabledForUser(user.id)) return;
          const { title, body } = detail === 'none'
            ? { title: event.is_todo_only ? t('ToDo reminder') : t('Event reminder'), body: '' }
            : { title: event.title, body: reminderText(event, minutes, timezone) };
          void showNotification(title, { body, data: {
            userId: user.id, module: 'calendar', dedupeKey: `reminder:${event.id}:${new Date(start).toISOString()}:${minutes}`, eventId: event.id, url: event.is_todo_only ? '/todo' : '/calendar',
          } });
        }, Math.max(0, due - now)));
      }
    }
    return () => timers.forEach(window.clearTimeout);
  }, [events, user?.id, timezone, active, detail, calendarSettings]);
};
