import type { RouteRequest, ApiError } from '../types';

import { defineRoutes } from '../http/route';
import { getOrderedUserModules, getUserPages, labelledIn, setUserModules } from '../services/module-settings';
import { requestLanguage } from '../i18n/language';
import { applyModuleChange } from '../services/module-lifecycle';

export = defineRoutes({
  'GET /api/modules': { auth: 'user', module: null, gates: 'exempt', handler: async (req: RouteRequest, userId: string) => {
    const lang = await requestLanguage(req);
    return { modules: labelledIn(lang, await getOrderedUserModules(userId)), pages: labelledIn(lang, await getUserPages(userId)) };
  } },
  'PUT /api/modules': { auth: 'user', module: null, handler: async (req: RouteRequest, userId: string, body: unknown) => {
    try {
      const previous = await getOrderedUserModules(userId);
      const modules = await setUserModules(userId, body);
      await applyModuleChange(userId, previous, modules);
      const lang = await requestLanguage(req);
      return { modules: labelledIn(lang, modules), pages: labelledIn(lang, await getUserPages(userId)) };
    }
    catch (error) { if ((error as ApiError).status === 400) return { error: (error as ApiError).message, status: 400 }; throw error; }
  } },
});
