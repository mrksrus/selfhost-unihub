import type { RouteRequest } from '../types';
import type { AppLogSearchResponse, LogSettings, LogsSummaryResponse } from '../contracts/logs';

import { defineRoutes } from '../http/route';
import { getLogSettings, listLogDays, readAppLog, saveLogSettings } from '../services/app-log';
import { activityOn } from '../services/activity';

// Admin › Logs (contracts/logs.ts): reading is for whoever reads the
// security log, the settings are server settings. A day's file is
// downloaded with a file ticket of kind 'app-log'.
type Request = RouteRequest & { url: string };
const admin = (permission: 'audit.read' | 'server.settings') => ({ auth: 'admin', permission, module: null, restoreSection: null } as const);

export = defineRoutes({
  'GET /api/admin/logs': { ...admin('audit.read'), handler: async () =>
    ({ settings: await getLogSettings(), activity: await activityOn(), days: await listLogDays() } satisfies LogsSummaryResponse) },

  'PUT /api/admin/logs/settings': { ...admin('server.settings'), body: { limit: 1024 }, handler: async (req: Request, userId: string, body: unknown) =>
    ({ settings: await saveLogSettings(userId, body, req) } satisfies { settings: LogSettings }) },

  'GET /api/admin/logs/app': { ...admin('audit.read'), handler: async (req: Request) => {
    const query = new URL(req.url || '/', 'http://localhost').searchParams;
    const get = (name: string) => query.get(name);
    return { ...await readAppLog({ from: get('from'), to: get('to'), level: get('level'), section: get('section'), provider: get('provider'),
      user: get('user'), q: get('q'), before: get('before') }) } satisfies AppLogSearchResponse;
  } },
});
