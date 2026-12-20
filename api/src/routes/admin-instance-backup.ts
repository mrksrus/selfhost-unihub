import type { ServerResponse } from 'node:http';
import type { RouteRequest } from '../types';
import type { InstanceBackupKeyResponse, InstanceBackupRemoveLegacyResponse, InstanceBackupRunResponse, InstanceBackupStatus, InstanceRestoreStatus } from '../contracts/instance-backup';
import type { FileTicketResponse } from '../contracts/files';
import type { AuthRequest, RouteResponse } from '../types';
import { defineRoutes } from '../http/route';
import { clientError, notFound } from '../http/errors';
import { backupFileForDownload, getInstanceBackupStatus, inCallerTransaction, removeLegacyBackups, startInstanceBackup, updateInstanceBackupSchedule } from '../services/instance-backup';
import { replaceInstanceKey, revealInstanceKey, useGeneratedKey } from '../services/instance-backup-key';
import { keyFingerprint } from '../services/instance-backup-format';
import { dismissLastRestore, finishFirstRun, restoreStatus, startRestoreHere } from '../services/instance-restore-here';
import { createFileTicket } from '../services/file-tickets';
import { confirmPasswordHash } from '../security/reauthentication';
import { getAuthTokenFromRequest } from '../auth';
import { asCaller } from '../services/caller-proof';
import { isWorkerOwner } from '../services/worker-owner';
import { recordAudit, recordAuditAfter } from '../services/audit';
import { log } from '../log';

// The instance backup's admin page (contracts/instance-backup.ts): its state,
// "Back up now", the schedule, the generated key (shown once, replaced), the
// download of a backup and the first run's restore. The folder and an
// environment key are read-only here. Every change asks the password again.

type Handler = (req: RouteRequest, userId: string, body: unknown, res: ServerResponse) => Promise<RouteResponse>;
const password = (body: unknown) => (body as { current_password?: unknown } | null)?.current_password;

/** The route's work after the administrator's password, as the caller it proved (caller-proof.ts). */
function withPassword(work: (req: RouteRequest, userId: string, body: unknown) => Promise<object>): Handler {
  return async (req, userId, body, res) => {
    const confirmed = await confirmPasswordHash(userId, password(body), res);
    if ('refused' in confirmed) return confirmed.refused;
    try {
      return { ...await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'server.settings', passwordHash: confirmed.passwordHash }, () => work(req, userId, body)) };
    } catch (error) {
      return clientError(error, 'The instance backup could not do that');
    }
  };
}

const keyAnswer = (key: string): InstanceBackupKeyResponse => ({ key, key_fingerprint: keyFingerprint(Buffer.from(key, 'base64')) });
const admin = { auth: 'admin', permission: 'server.settings', module: null, restoreSection: null } as const;

export = defineRoutes({
  'GET /api/admin/instance-backup': { auth: 'admin', permission: 'server.settings', module: null, handler: async () => {
    const status: InstanceBackupStatus = await getInstanceBackupStatus();
    return { ...status };
  } },

  'POST /api/admin/instance-backup/run': { auth: 'admin', permission: 'server.settings', module: null, restoreSection: null, body: { limit: 1024 },
    handler: async (req: RouteRequest, userId: string) => {
      // The worker owner runs the backup; another process (a handover) does not start one.
      if (!isWorkerOwner()) return { error: 'The server is starting its background work; try again in a minute.', code: 'INSTANCE_BACKUP_NOT_READY', status: 503 };
      try {
        const { run, done } = await startInstanceBackup({ trigger: 'manual', actorId: userId });
        done.catch(error => log.error('INSTANCE BACKUP', 'Run ended unexpectedly', error, { run: run.id }));
        await recordAuditAfter({ action: 'admin.instance_backup_started', actorId: userId, req, details: { run: run.id } });
        const response: InstanceBackupRunResponse = { run };
        return { ...response, status: 202 };
      } catch (error) {
        return clientError(error, 'Could not start the instance backup');
      }
    } },

  'PUT /api/admin/instance-backup/settings': { auth: 'admin', permission: 'server.settings', module: null, restoreSection: null, body: { limit: 2048 },
    handler: async (req: RouteRequest, userId: string, body: unknown, res: ServerResponse) => {
      const confirmed = await confirmPasswordHash(userId, (body as { current_password?: unknown } | null)?.current_password, res);
      if ('refused' in confirmed) return confirmed.refused;
      return { ...await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'server.settings', passwordHash: confirmed.passwordHash },
        () => updateInstanceBackupSchedule(userId, body, { req })) };
    } },

  'POST /api/admin/instance-backup/remove-legacy': { auth: 'admin', permission: 'server.settings', module: null, restoreSection: null, body: { limit: 1024 },
    handler: async (req: RouteRequest, userId: string, body: unknown, res: ServerResponse) => {
      const confirmed = await confirmPasswordHash(userId, (body as { current_password?: unknown } | null)?.current_password, res);
      if ('refused' in confirmed) return confirmed.refused;
      return { ...await asCaller({ userId, token: getAuthTokenFromRequest(req), permission: 'server.settings', passwordHash: confirmed.passwordHash },
        () => removeLegacyBackups(userId, req as AuthRequest)) } satisfies InstanceBackupRemoveLegacyResponse;
    } },

  // The generated key, once; then never again.
  'POST /api/admin/instance-backup/key/reveal': { ...admin, body: { limit: 2048 },
    handler: withPassword(async (req, userId) => keyAnswer(await inCallerTransaction(connection => revealInstanceKey(connection, userId, req as AuthRequest)))) },

  // A new generated key, shown in this answer; backups made before need the old one.
  'POST /api/admin/instance-backup/key/replace': { ...admin, body: { limit: 2048 },
    handler: withPassword(async (req, userId) => {
      const key = await inCallerTransaction(connection => replaceInstanceKey(connection, userId, req as AuthRequest));
      useGeneratedKey(key);
      return keyAnswer(key);
    }) },

  // A ticket for one backup file (file-tickets.ts kind instance-backup), with its security entry.
  'POST /api/admin/instance-backup/runs/:id/download': { ...admin, body: { limit: 2048 },
    handler: withPassword(async (req, userId) => {
      const runId = String(req.params?.id ?? '');
      const file = await backupFileForDownload(runId);
      if (!file) throw notFound('INSTANCE_BACKUP_FILE_NOT_FOUND', 'This backup has no file in the backup folder any more.');
      const ticket: FileTicketResponse = await inCallerTransaction(async connection => {
        await recordAudit({ action: 'admin.instance_backup_downloaded', actorId: userId, req: req as AuthRequest, details: { run: runId, file: file.filename, bytes: file.size } }, connection);
        return createFileTicket(userId, getAuthTokenFromRequest(req), { kind: 'instance-backup', id: runId }, connection, { ownRoute: true });
      });
      return ticket;
    }) },

  // The first run (the owner alone on a new installation): its restore, or starting empty.
  'GET /api/admin/instance-backup/restore': { ...admin, handler: async (_req: RouteRequest, userId: string) => {
    try {
      const status: InstanceRestoreStatus = await restoreStatus(userId);
      return { ...status };
    } catch (error) { return clientError(error, 'Could not read the restore'); }
  } },

  'POST /api/admin/instance-backup/restore': { ...admin, body: { limit: 4096 },
    handler: withPassword(async (_req, userId, body) => {
      const input = (body ?? {}) as { file_name?: unknown; key?: unknown };
      const status: InstanceRestoreStatus = await startRestoreHere({ fileName: input.file_name, keyText: input.key, userId });
      return { ...status, status: 202 };
    }) },

  'POST /api/admin/instance-backup/first-run/done': { ...admin, body: { limit: 1024 }, handler: async (_req: RouteRequest, userId: string) => {
    try {
      await finishFirstRun(userId);
      return { ...await getInstanceBackupStatus() };
    } catch (error) { return clientError(error, 'Could not end the first run'); }
  } },

  'POST /api/admin/instance-backup/restore/dismiss': { ...admin, body: { limit: 1024 }, handler: async () => {
    await dismissLastRestore();
    return { ...await getInstanceBackupStatus() };
  } },
});
