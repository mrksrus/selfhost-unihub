import type { RouteRequest } from '../types';
import type { ProviderCalendarsResponse, ProviderCalendarSwitchResponse } from '../contracts/calendar-providers';
import { defineRoutes } from '../http/route';
import { calendarErrorResponse } from '../services/calendar-sync';
import { providerCalendars, switchProviderCalendar } from '../services/calendar-providers';

// The calendars of an account from a calendar server (services/calendar-providers.ts).
// Owner-scoped, gated by the Calendar module and refused while its section is
// restored. Taking a calendar out names accounts.remove in its service, as the
// body chooses it (routes-policy.test.cts).
type Request = RouteRequest & { params: Record<string, string> };

const route = { auth: 'user' as const, module: 'calendar', restoreSection: 'calendar' };

export = defineRoutes({
  'GET /api/calendar/accounts/:id/calendars': { ...route, handler: async (req: Request, userId: string) => {
    try {
      const answer: ProviderCalendarsResponse = await providerCalendars(userId, req.params.id);
      return { ...answer };
    } catch (error) { return calendarErrorResponse(error, 'Could not read the calendars of this account'); }
  } },

  'PUT /api/calendar/accounts/:id/calendars': { ...route, body: { limit: 4096 }, handler: async (req: Request, userId: string, body: unknown) => {
    try {
      const answer: ProviderCalendarSwitchResponse = await switchProviderCalendar(userId, req.params.id, body);
      return { ...answer };
    } catch (error) { return calendarErrorResponse(error, 'Could not change the calendars of this account'); }
  } },
});
