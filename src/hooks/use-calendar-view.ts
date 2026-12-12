import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, addMonths, endOfDay, endOfMonth, endOfWeek, isWithinInterval, startOfDay, startOfMonth, startOfWeek, subDays, subMonths } from 'date-fns';
import type { CalendarCalendar } from '@/lib/calendar-api';
import { selectUserSetting, userSettingsQueryOptions, type UserSettingValues } from '@/lib/settings-api';

/** 'work' is the work week: Monday to Friday with their hours, the weekend as one column. */
export type CalendarViewMode = 'day' | 'work' | 'week' | 'month';

// Kept in this browser: where the calendar was left, and when it was last on screen.
const STORAGE_VIEW_KEY = 'calendar_view_mode';
const STORAGE_CURRENT_DATE_KEY = 'calendar_current_date';
const STORAGE_SELECTED_DATE_KEY = 'calendar_selected_date';
const STORAGE_LAST_SEEN_KEY = 'calendar_last_seen';
const STORAGE_SELECTED_CALENDAR_IDS_KEY = 'calendar_selected_ids';
type WeekStartsOn = 0 | 1 | 6;
// The account's week start (Settings, General); Monday until it is known.
const WEEK_STARTS_ON: Record<UserSettingValues['week_start'], WeekStartsOn> = { monday: 1, sunday: 0, saturday: 6 };

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Storage may be disabled. */ }
}
/** How long the calendar has been out of sight, in milliseconds; never seen counts as always. */
const timeAway = () => Date.now() - Number(read(STORAGE_LAST_SEEN_KEY));
function readDate(key: string) {
  const raw = read(key);
  const date = raw ? new Date(raw) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function viewDateRange(viewMode: CalendarViewMode, baseDate: Date, weekStartsOn: WeekStartsOn = 1) {
  const week = { weekStartsOn };
  if (viewMode === 'day') return { start: startOfDay(baseDate), end: endOfDay(baseDate) };
  // The work week holds the whole week too: its weekend column lists Saturday and Sunday.
  if (viewMode !== 'month') return { start: startOfWeek(baseDate, week), end: endOfWeek(baseDate, week) };
  return { start: startOfWeek(startOfMonth(baseDate), week), end: endOfWeek(endOfMonth(baseDate), week) };
}

/** Which period and which calendars the Calendar page shows. */
export function useCalendarView(calendars: CalendarCalendar[]) {
  const weekStart = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('week_start') }).data ?? 'monday';
  const weekStartsOn = WEEK_STARTS_ON[weekStart];
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    const raw = read(STORAGE_VIEW_KEY);
    return raw === 'day' || raw === 'work' || raw === 'week' || raw === 'month' ? raw : 'month';
  });
  const [currentDate, setCurrentDate] = useState(() => readDate(STORAGE_CURRENT_DATE_KEY));
  const [selectedDate, setSelectedDate] = useState(() => readDate(STORAGE_SELECTED_DATE_KEY));
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<string[]>(() => {
    try {
      const parsed: unknown = JSON.parse(read(STORAGE_SELECTED_CALENDAR_IDS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });

  // Until the user chooses, show the calendars marked visible (or all of them).
  useEffect(() => {
    if (selectedCalendarIds.length > 0 || calendars.length === 0) return;
    const visible = calendars.filter(calendar => calendar.is_visible).map(calendar => calendar.id);
    setSelectedCalendarIds(visible.length > 0 ? visible : calendars.map(calendar => calendar.id));
  }, [calendars, selectedCalendarIds.length]);

  useEffect(() => { write(STORAGE_VIEW_KEY, viewMode); }, [viewMode]);
  useEffect(() => { write(STORAGE_CURRENT_DATE_KEY, currentDate.toISOString()); }, [currentDate]);
  useEffect(() => { write(STORAGE_SELECTED_DATE_KEY, selectedDate.toISOString()); }, [selectedDate]);
  useEffect(() => { write(STORAGE_SELECTED_CALENDAR_IDS_KEY, JSON.stringify(selectedCalendarIds)); }, [selectedCalendarIds]);
  useEffect(() => { if (viewMode === 'day') setCurrentDate(selectedDate); }, [viewMode, selectedDate]);

  // The calendar came back on screen (the page opened, or UniHub returned from the background) after this long out of sight.
  const [back, setBack] = useState(() => ({ away: timeAway() }));
  // A day chosen since then (a notification's event, an arrow) is not taken away again.
  const moved = useRef(false);
  useEffect(() => {
    const seen = () => write(STORAGE_LAST_SEEN_KEY, String(Date.now()));
    const onVisibility = () => {
      if (document.hidden) return seen();
      moved.current = false;
      setBack({ away: timeAway() });
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', seen);
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', seen); seen(); };
  }, []);
  const returnTo = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('calendar_return') }).data;
  const returnAfter = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('calendar_return_after') }).data;
  // Before the page is painted, so the place left behind is never shown first.
  useLayoutEffect(() => {
    if (!returnTo || returnTo === 'stay' || returnAfter === undefined || moved.current || back.away < returnAfter * 60_000) return;
    const today = new Date();
    setCurrentDate(today);
    setSelectedDate(picked => returnTo === 'period' && isWithinInterval(picked, viewDateRange(viewMode, today, weekStartsOn)) ? picked : today);
    // Once for each return, and once more when the settings arrive after it: a setting changed while the page is open moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back, returnTo === undefined]);

  const range = useMemo(() => viewDateRange(viewMode, currentDate, weekStartsOn), [viewMode, currentDate, weekStartsOn]);

  const shiftPeriod = useCallback((direction: -1 | 1) => {
    moved.current = true;
    if (viewMode === 'month') {
      setCurrentDate(prev => direction > 0 ? addMonths(prev, 1) : subMonths(prev, 1));
      return;
    }
    const days = viewMode === 'day' ? 1 : 7;
    const move = (date: Date) => direction > 0 ? addDays(date, days) : subDays(date, days);
    setCurrentDate(move);
    setSelectedDate(move);
  }, [viewMode]);

  const goToday = useCallback(() => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDate(today);
  }, []);

  /** Shows a day: selects it and moves the period there. */
  const selectDay = useCallback((day: Date) => {
    moved.current = true;
    setSelectedDate(day);
    setCurrentDate(day);
  }, []);

  const showCalendar = useCallback((calendarId: string, shown: boolean) => {
    setSelectedCalendarIds(prev => shown ? Array.from(new Set([...prev, calendarId])) : prev.filter(id => id !== calendarId));
  }, []);

  return { viewMode, setViewMode, currentDate, selectedDate, selectedCalendarIds, range, weekStartsOn, shiftPeriod, goToday, selectDay, showCalendar };
}

export type CalendarView = ReturnType<typeof useCalendarView>;
