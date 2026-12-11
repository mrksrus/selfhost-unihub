import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCalendarView } from '@/hooks/use-calendar-view';
import { userSettingsQueryKey, type UserSettingValues } from '@/lib/settings-api';
import { userSettingsAnswer } from './settings-fixtures';

const NOW = new Date('2026-12-11T10:00:00Z');
const LEFT_AT = '2026-03-03T09:00:00.000Z';
const minute = 60_000;
const day = (date: Date) => date.toISOString().slice(0, 10);

// The calendar as it was left in this browser: a week in March, seen `minutesAgo` ago.
function open(values: Partial<UserSettingValues>, minutesAgo: number, picked = LEFT_AT) {
  localStorage.setItem('calendar_view_mode', 'week');
  localStorage.setItem('calendar_current_date', LEFT_AT);
  localStorage.setItem('calendar_selected_date', picked);
  localStorage.setItem('calendar_last_seen', String(NOW.getTime() - minutesAgo * minute));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(userSettingsQueryKey, userSettingsAnswer(values).data.settings);
  return renderHook(() => useCalendarView([]), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
const shown = (view: ReturnType<typeof open>) => [day(view.result.current.currentDate), day(view.result.current.selectedDate)];

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); });

it('goes to today once the calendar was out of sight for the minutes, stays within them, and never with "Stay where I was"', () => {
  // The default: today after 15 minutes.
  expect(shown(open({}, 14))).toEqual(['2026-03-03', '2026-03-03']);
  cleanup();
  expect(shown(open({}, 15))).toEqual(['2026-12-11', '2026-12-11']);
  cleanup();
  // Every time: also straight back.
  expect(shown(open({ calendar_return_after: 0 }, 0))).toEqual(['2026-12-11', '2026-12-11']);
  cleanup();
  expect(shown(open({ calendar_return: 'stay' }, 3 * 24 * 60))).toEqual(['2026-03-03', '2026-03-03']);
  cleanup();
  // This week: the picked day stays if it lies in the week now shown, otherwise today is picked.
  expect(shown(open({ calendar_return: 'period' }, 60, '2026-12-09T09:00:00.000Z'))).toEqual(['2026-12-11', '2026-12-09']);
  cleanup();
  expect(shown(open({ calendar_return: 'period' }, 60))).toEqual(['2026-12-11', '2026-12-11']);
});

it('counts the time UniHub spent in the background, and leaves a day chosen meanwhile alone until the next return', () => {
  const view = open({}, 0);
  const hide = (hidden: boolean) => act(() => { vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden); document.dispatchEvent(new Event('visibilitychange')); });
  hide(true);
  vi.setSystemTime(NOW.getTime() + 20 * minute);
  hide(false);
  expect(shown(view)).toEqual(['2026-12-11', '2026-12-11']);
  act(() => view.result.current.selectDay(new Date(LEFT_AT)));
  hide(true);
  vi.setSystemTime(NOW.getTime() + 25 * minute);
  hide(false);
  expect(shown(view)).toEqual(['2026-03-03', '2026-03-03']);
  vi.restoreAllMocks();
});
