import type { RouteRequest } from '../types';
import type { ActivityListResponse } from '../contracts/activity';

import { defineRoutes } from '../http/route';
import { listAllActivity, listOwnActivity, listResourceActivity } from '../services/activity';

// The Activity log's three views (contracts/activity.ts): everything for
// whoever reads the security log, a person's own, and a shared calendar's
// or address book's for its managers (the access service decides).
type Request = RouteRequest & { url: string; params: Record<string, string> };
const queryOf = (req: Request) => Object.fromEntries(new URL(req.url || '/', 'http://localhost').searchParams);

export = defineRoutes({
  'GET /api/admin/activity': { auth: 'admin', permission: 'audit.read', module: null, restoreSection: null, handler: async (req: Request) =>
    ({ ...await listAllActivity(queryOf(req)) } satisfies ActivityListResponse) },

  'GET /api/activity': { auth: 'user', module: null, handler: async (req: Request, userId: string) =>
    ({ ...await listOwnActivity(userId, queryOf(req)) } satisfies ActivityListResponse) },

  'GET /api/activity/resources/:kind/:id': { auth: 'user', module: null, handler: async (req: Request, userId: string) =>
    ({ ...await listResourceActivity(userId, req.params.kind, req.params.id, queryOf(req)) } satisfies ActivityListResponse) },
});
