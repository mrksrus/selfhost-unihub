import type { ServerResponse } from 'node:http';
import type { AuthRequest, RouteRequest, RouteResponse } from '../types';
import type { ExportCapabilities, ExportJobResponse, ExportJobsResponse, ExportPasswordResponse, ExportSection, PersonalBackupsRemoveResponse, PersonalBackupsStatus } from '../contracts/export';
import { defineRoutes } from '../http/route';
import { badRequest, clientError, notFound } from '../http/errors';
import { log } from '../log';
import { getAuthTokenFromRequest } from '../auth';
import { confirmPasswordHash } from '../security/reauthentication';
import { asCaller } from '../services/caller-proof';
import { resolvePolicy } from '../services/settings';
import { getUserModules } from '../services/module-settings';
import { EXPORT_SECTIONS } from '../services/data-export';
import { KEEP_DAYS, cancelDataExportJob, deleteDataExportJob, getDataExportJob, listDataExportJobs, revealExportPassword, serializeJob, startDataExportJob } from '../services/export-jobs';
import { personalBackupsStatus, removeLegacyPersonalBackups } from '../services/legacy-personal-backups';
import { msg, s, tr, trMaybe } from '../i18n';
import { currentLanguage } from '../i18n/language';

// "Export my data" (contracts/export.ts, services/export-jobs.ts): the
// person's own exports. Creating one is refused by a data.export policy;
// downloading (an export-archive ticket, routes/files.ts) and deleting stay.
// Every job is looked up with the person's id: another person's is 404.
// Below, the administrator's "Remove old personal backups"
// (services/legacy-personal-backups.ts).
type Request = RouteRequest & { params: Record<string, string> };

const LABELS: Readonly<Record<ExportSection, string>> = { mail: s('Mail'), contacts: s('Contacts'), calendar: s('Calendar and ToDo'), recordings: s('Recordings and Music') };

function failed(error: unknown, fallback: string): RouteResponse {
  if (!(error as { status?: number }).status) log.error('EXPORT', fallback, error);
  return clientError(error, fallback);
}

/** The sections the person may export now: those of the modules they have on. */
async function availableSections(userId: string) {
  const on = new Set((await getUserModules(userId)).filter(module => module.enabled).map(module => module.id));
  return EXPORT_SECTIONS.filter(section => on.has(section));
}

const user = (handler: (req: Request, userId: string, body: unknown) => Promise<RouteResponse>) =>
  ({ auth: 'user' as const, module: null, handler: async (req: Request, userId: string, body: unknown) => {
    try { return await handler(req, userId, body); } catch (error) { return failed(error, 'The export could not do that'); }
  } });

export = defineRoutes({
  'GET /api/export': user(async (_req, userId) => {
    const policy = await resolvePolicy(userId, 'data.export'), lang = await currentLanguage();
    const capabilities: ExportCapabilities = { allowed: policy.allowed, reason: policy.allowed ? null : trMaybe(lang, policy.reason ?? null),
      sections: (await availableSections(userId)).map(id => ({ id, label: tr(lang, LABELS[id]) })), provider_copies_default: false, keep_days: KEEP_DAYS };
    return { ...capabilities };
  }),

  'GET /api/export/jobs': user(async (_req, userId) => {
    const response: ExportJobsResponse = { jobs: await listDataExportJobs(userId) };
    return { ...response };
  }),

  'GET /api/export/jobs/:id': user(async (req, userId) => {
    const job = await getDataExportJob(userId, req.params.id);
    if (!job) throw notFound('EXPORT_NOT_FOUND', 'Export not found');
    const response: ExportJobResponse = { job: serializeJob(job, await currentLanguage()) };
    return { ...response };
  }),

  'POST /api/export/jobs': { ...user(async (_req, userId, body) => {
    const input = (body ?? {}) as { sections?: unknown; provider_copies?: unknown };
    const available = await availableSections(userId);
    if (!Array.isArray(input.sections) || !input.sections.length || !input.sections.every(section => available.includes(section))) {
      throw badRequest('EXPORT_SECTIONS_INVALID', msg`sections lists one or more of ${available.join(', ') || 'no section: every module is off'}`);
    }
    if (input.provider_copies !== undefined && typeof input.provider_copies !== 'boolean') throw badRequest('EXPORT_PROVIDER_COPIES_INVALID', 'provider_copies is true or false');
    const response: ExportJobResponse = { job: await startDataExportJob(userId, EXPORT_SECTIONS.filter(section => (input.sections as unknown[]).includes(section)), input.provider_copies === true) };
    return { ...response, status: 202 };
  }), body: { limit: 1024 }, requires: ['data.export'] },

  // Once; the server keeps no copy after this answer.
  'POST /api/export/jobs/:id/password': { ...user(async (req, userId) => {
    const response: ExportPasswordResponse = { password: await revealExportPassword(userId, req.params.id) };
    return { ...response };
  }), body: { kind: 'none' } },

  'POST /api/export/jobs/:id/cancel': { ...user(async (req, userId) => {
    const response: ExportJobResponse = { job: await cancelDataExportJob(userId, req.params.id) };
    return { ...response, status: 202 };
  }), body: { kind: 'none' } },

  'DELETE /api/export/jobs/:id': { ...user(async (req, userId) => {
    await deleteDataExportJob(userId, req.params.id);
    return { deleted: true };
  }), body: { kind: 'none' } },

  // The personal backups of releases before 0.42 still on the server.
  'GET /api/admin/personal-backups': { auth: 'admin', permission: 'server.settings', module: null, handler: async () => {
    const status: PersonalBackupsStatus = await personalBackupsStatus();
    return { ...status };
  } },

  'POST /api/admin/personal-backups/remove': { auth: 'admin', permission: 'server.settings', module: null, body: { limit: 1024 },
    handler: async (req: RouteRequest, userId: string, body: unknown, res: ServerResponse) => {
      const confirmed = await confirmPasswordHash(userId, (body as { current_password?: unknown } | null)?.current_password, res);
      if ('refused' in confirmed) return confirmed.refused;
      try {
        const counts: PersonalBackupsRemoveResponse = await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'server.settings', passwordHash: confirmed.passwordHash },
          () => removeLegacyPersonalBackups(userId, req as AuthRequest));
        return { ...counts };
      } catch (error) { return failed(error, 'The old personal backups could not be removed'); }
    } },
});
