import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCalendarLayout } from '@/hooks/use-calendar-layout';
import { saveDeviceSettings } from '@/lib/devices-api';
import { ApiError } from '@/lib/api-error';
import { tickCalendar } from '@/lib/calendar-strips';
import { toast } from '@/hooks/use-toast';
import type { CalendarCalendar } from '@/lib/calendar-api';

vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'person' }, isOffline: false }) }));
vi.mock('@/hooks/use-app-lock', () => ({ useAppLock: () => ({ settingsLoaded: true, settings: { calendar_layout: { value: [] } } }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/devices-api', () => ({ saveDeviceSettings: vi.fn(), fetchCalendarLayouts: vi.fn(async () => []) }));

const calendar = (id: string) => ({ id, is_visible: true, mine: true }) as unknown as CalendarCalendar;
const CALENDARS = [calendar('a'), calendar('b'), calendar('c')];

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('the layout kept on the server for other devices', () => {
  it('sends quick changes one after the other, so the last one is kept, and says once when the server refuses it', async () => {
    const answers: { resolve: () => void; reject: (error: Error) => void }[] = [];
    vi.mocked(saveDeviceSettings).mockImplementation(() => new Promise((resolve, reject) => { answers.push({ resolve: () => resolve({} as never), reject }); }));
    const { result } = renderHook(() => useCalendarLayout(CALENDARS, true));

    act(() => result.current.update(current => tickCalendar(current, 'a', false)));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    act(() => result.current.update(current => tickCalendar(current, 'b', false)));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    // The second waits for the first, which could otherwise arrive last.
    expect(saveDeviceSettings).toHaveBeenCalledTimes(1);
    await act(async () => { answers[0].resolve(); await vi.advanceTimersByTimeAsync(0); });
    expect(saveDeviceSettings).toHaveBeenCalledTimes(2);
    expect(vi.mocked(saveDeviceSettings).mock.calls[1][0]).toEqual({ calendar_layout: ['a,b,c', 'off:a,b'] });

    await act(async () => { answers[1].reject(new ApiError({ status: 400, error: 'Invalid value for calendar_layout', code: 'SETTING_INVALID' })); await vi.advanceTimersByTimeAsync(0); });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'This layout cannot be copied to another device' }));
  });
});
