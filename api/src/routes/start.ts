import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { StartResponse } from '../contracts/start';
import { defineRoutes } from '../http/route';
import { generateCsrfToken, getAuthTokenFromRequest, getCsrfCookie, setCsrfCookie } from '../auth';
import { viewKey } from '../security/encryption';
import { getOrderedUserModules, getUserPages, labelledIn } from '../services/module-settings';
import { getDefaultLanguage, getEffectivePolicies, getSettings, policiesIn } from '../services/settings';
import { twoFactorRequirement } from '../services/sign-in-policies';
import { describeStartDevice } from '../services/devices';
import { currentUser } from '../services/sign-in';
import { startSecurity } from '../services/security-findings';
import { activityOn } from '../services/activity';
import { firstRunOpen } from '../services/instance-backup-key';
import { requestLanguage } from '../i18n/language';

// What a page needs before its first screen in one request (contracts/start.ts):
// each part as its own route answers it, all for the session's person. Like
// those routes it stays open under a required app lock or two-factor set-up,
// since the page needs it to show the prompt.
export = defineRoutes({
  'GET /api/start': { auth: 'user', module: null, gates: 'exempt', handler: async (req: RouteRequest, userId: string, _body: unknown, res: ServerResponse) => {
    const [user, modules, pages, effective, { refused, ...two_factor }, settings, device, default_language] = await Promise.all([
      currentUser(userId), getOrderedUserModules(userId), getUserPages(userId), getEffectivePolicies(userId),
      twoFactorRequirement(userId), getSettings('user', userId), describeStartDevice(userId, getAuthTokenFromRequest(req)), getDefaultLanguage(),
    ]);
    if (!user) return { error: 'User not found', status: 404 };
    const security = { activity: await activityOn(), ...await startSecurity(userId, device.device.id, user.permissions.includes('audit.read')) };
    // The browser's existing token, as GET /api/auth/me hands it: other open tabs hold it.
    const csrfToken = getCsrfCookie(req) || generateCsrfToken();
    setCsrfCookie(res, csrfToken);
    const firstRun = user.role === 'owner' && await firstRunOpen();
    // The person's texts in their language; the settings are at hand, so this costs no read.
    const lang = await requestLanguage(req, settings);
    return { user, csrfToken, modules: labelledIn(lang, modules), pages: labelledIn(lang, pages), policies: { ...policiesIn(lang, effective), two_factor }, settings, default_language, device, security,
      view_key: viewKey(userId, device.device.id), ...firstRun ? { first_run: true as const } : {} } satisfies StartResponse;
  } },
});
