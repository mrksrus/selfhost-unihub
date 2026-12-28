import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ApiError, unwrap } from '@/lib/api-error';
import { revealOnce } from '@/lib/reveal-once';
import type {
  InstanceBackupDownloadRequest, InstanceBackupKeyRequest, InstanceBackupKeyResponse, InstanceBackupRemoveLegacyRequest, InstanceBackupRemoveLegacyResponse, InstanceBackupRunResponse,
  InstanceBackupSettingsRequest, InstanceBackupStatus, InstanceRestoreRequest, InstanceRestoreStatus,
} from '../../api/src/contracts/instance-backup';
import type { FileTicketResponse } from '../../api/src/contracts/files';
import type { PersonalBackupsRemoveRequest, PersonalBackupsRemoveResponse, PersonalBackupsStatus } from '../../api/src/contracts/export';
import { t } from '@/i18n';
import { formatTime } from '@/i18n/format';

export type { InstanceBackupRun, InstanceBackupStatus, InstanceRestoreCandidate, InstanceRestoreStatus } from '../../api/src/contracts/instance-backup';
export type { PersonalBackupsRemoveResponse, PersonalBackupsStatus } from '../../api/src/contracts/export';

// Admin › Backups, for whoever holds server.settings: the status, the
// schedule, the generated key (shown once), the download of a backup and,
// on a new installation, the owner's restore. Every change asks for the
// administrator's password; the server decides everything.

export const instanceBackupQueryKey = ['admin', 'instance-backup'] as const;

export async function fetchInstanceBackup(signal?: AbortSignal): Promise<InstanceBackupStatus> {
  const status = unwrap(await api.get<InstanceBackupStatus>('/admin/instance-backup', { signal }));
  if (!status) throw new Error(t('The server did not answer with the instance backup status.'));
  return status;
}

export const instanceBackupQueryOptions = queryOptions({
  queryKey: instanceBackupQueryKey,
  queryFn: ({ signal }) => fetchInstanceBackup(signal),
});

/** What an administrator sets: whether the daily run is on, "HH:MM" UTC, how many backups to keep (1 to 1000) and whether synced mail is in. */
export interface InstanceBackupSchedule { scheduled: boolean; time_utc: string; keep: number; include_synced_mail: boolean }
export const INSTANCE_BACKUP_KEEP_MIN = 1;
export const INSTANCE_BACKUP_KEEP_MAX = 1000;

/**
 * Saves the schedule with the administrator's password (PUT
 * /api/admin/instance-backup/settings, InstanceBackupSettingsRequest); the
 * answer is the status as now set. The worker picks the change up within a
 * minute; a lower count removes the oldest backups at the next verified
 * success, never at once.
 */
export async function saveInstanceBackupSchedule(schedule: InstanceBackupSchedule, currentPassword: string): Promise<InstanceBackupStatus> {
  const status = unwrap(await api.put<InstanceBackupStatus>('/admin/instance-backup/settings', { ...schedule, current_password: currentPassword } satisfies InstanceBackupSettingsRequest));
  if (!status) throw new Error(t('The server did not answer with the instance backup status.'));
  return status;
}

/** Why backups are off, in the server's words (services/instance-backup.ts), with what to do. */
export function backupsOffReason(status: InstanceBackupStatus) {
  switch (status.destination_problem) {
    case 'not_mounted': return t('Backups are off: /app/uploads is not a mounted volume, so a backup would be lost with the container. Mount storage at /app/uploads (see Installation).');
    case 'not_writable': return t('Backups are off: the server cannot write {destination}. Give the folder to uid 10001.', { destination: status.destination });
    case 'missing': return t('Backups are off: {destination} does not exist. Is its volume mounted?', { destination: status.destination });
  }
  if (!status.key_source) return t('Backups start when the first run of this installation is over; the key is made then.');
  return t('Backups are off: the server refused its backup settings. Its log says why.');
}

/** A kept backup that holds chat history under the old encryption, or was made before that was counted. */
export const holdsOldChatHistory = (run: InstanceBackupStatus['runs'][number]) => run.status === 'succeeded' && !run.removed && run.legacy_chat_copies !== 0;

/** Removes those backups but the newest, with the administrator's password; answers how many went. */
export async function removeOldChatBackups(currentPassword: string) {
  return unwrap(await api.post<InstanceBackupRemoveLegacyResponse>('/admin/instance-backup/remove-legacy', { current_password: currentPassword } satisfies InstanceBackupRemoveLegacyRequest))?.removed ?? 0;
}

/** Why the server refused to start a run, in the page's words. */
const REFUSED: Record<string, string> = {
  INSTANCE_BACKUP_OFF: t('Backups are off: the page says why.'),
  INSTANCE_BACKUP_RUNNING: t('A backup is already running; it shows on the page when it finishes.'),
  INSTANCE_BACKUP_NOT_READY: t('The server is not ready for background work yet. Try again in a moment.'),
};

/** Starts a run now; the answer is the running run (202). */
export async function runInstanceBackup() {
  try {
    const answer = unwrap(await api.post<InstanceBackupRunResponse>('/admin/instance-backup/run'));
    if (!answer?.run) throw new Error(t('The server did not answer with the started run.'));
    return answer.run;
  } catch (error) {
    if (error instanceof ApiError && error.code && REFUSED[error.code]) throw new Error(REFUSED[error.code]);
    throw error;
  }
}

const post = async <T>(path: string, body: unknown, noAnswer: string) => {
  const answer = unwrap(await api.post<T>(path, body));
  if (!answer) throw new Error(noAnswer);
  return answer;
};

/** The generated key, once (reveal), or a new one (replace), with the administrator's password; the outcome is classified (lib/reveal-once.ts). */
const readKey = (data: Record<string, unknown>) => typeof data.key === 'string' && typeof data.key_fingerprint === 'string' ? data as unknown as InstanceBackupKeyResponse : undefined;
export const revealInstanceKey = (currentPassword: string, how: 'reveal' | 'replace') =>
  revealOnce(`/admin/instance-backup/key/${how}`, { current_password: currentPassword } satisfies InstanceBackupKeyRequest, readKey);

/** Why the last key shown in this tab may not have been saved; the stored flag holds no key material. */
export type KeyLost = 'uncertain' | 'already' | 'unsaved';
const keyFlag = (userId: string) => `unihub.backup-key-lost.${userId}`;
export function keyLostHere(userId: string | undefined): KeyLost | null {
  try { return userId ? sessionStorage.getItem(keyFlag(userId)) as KeyLost | null : null; } catch { return null; }
}
export function markKeyLost(userId: string | undefined, why: KeyLost | null) {
  if (!userId) return;
  try { if (why) sessionStorage.setItem(keyFlag(userId), why); else sessionStorage.removeItem(keyFlag(userId)); } catch { /* storage off: the page still says it until it is left */ }
}

/** A download ticket for one kept backup, with the administrator's password; the download is in the security log. */
export const instanceBackupTicket = (runId: string, currentPassword: string) =>
  post<FileTicketResponse>(`/admin/instance-backup/runs/${encodeURIComponent(runId)}/download`, { current_password: currentPassword } satisfies InstanceBackupDownloadRequest, t('The server did not answer with a download.'));

/** Removes the note of a failed restore; the answer is the status. */
export const dismissLastRestore = () => post<InstanceBackupStatus>('/admin/instance-backup/restore/dismiss', {}, t('The server did not answer with the instance backup status.'));

// ── The first run: the owner of a new installation starts empty or restores ──

export const firstRunQueryKey = ['admin', 'first-run'] as const;
export const restoreQueryKey = ['admin', 'instance-backup', 'restore'] as const;
export const restoreStatus = async (signal?: AbortSignal) => {
  const answer = unwrap(await api.get<InstanceRestoreStatus>('/admin/instance-backup/restore', { signal }));
  if (!answer) throw new Error(t('The server did not answer with the restore.'));
  return answer;
};
/** The restore while it runs, unwrapped: 503 RESTORE_IN_PROGRESS while the installation is replaced, no answer while it restarts. */
export const pollRestore = () => api.get<InstanceRestoreStatus>('/admin/instance-backup/restore');
/** The server answers again (GET /api/version is public and is answered during a restore too). */
export const serverAnswers = async () => !(await api.get('/version')).error;
/** "Start with an empty installation": the first run ends and the server makes its backup key. */
export const finishFirstRun = () => post<InstanceBackupStatus>('/admin/instance-backup/first-run/done', {}, t('The server did not answer with the instance backup status.'));
/** Checks the whole file with the key, then replaces this installation and restarts (202). */
export const startRestore = (request: InstanceRestoreRequest) => post<InstanceRestoreStatus>('/admin/instance-backup/restore', request, t('The server did not answer with the restore.'));

/** "3f9a 12c4": the start of a key's fingerprint, as the pages show it. */
export const shortFingerprint = (fingerprint: string) => fingerprint.slice(0, 8).replace(/^(.{4})/, '$1 ');

/** What "Save as file" writes. The server reads the key from it (api/src/config.ts decodeKeyText): the key stays last, after its label. */
export const keyFileText = (answer: InstanceBackupKeyResponse) =>
  t('UniHub backup key\nFingerprint: {fingerprint}\nKey: {key}\n', { fingerprint: answer.key_fingerprint, key: answer.key });

/**
 * The fingerprint of a pasted key, read as the server reads it (hex, else
 * base64, alone or in the saved file; api/src/config.ts decodeKeyText,
 * instance-backup-format.ts keyFingerprint). Only to say which key was
 * pasted; null without WebCrypto.
 */
export async function pastedKeyFingerprint(text: string): Promise<string | null> {
  const value = /:\s*(\S+)$/.exec(text.trim())?.[1] ?? text.trim();
  let bytes: Uint8Array;
  if (/^(?:[0-9a-f]{2})+$/i.test(value)) bytes = Uint8Array.from(value.match(/../g)!.map(pair => parseInt(pair, 16)));
  else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    try { bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), c => c.charCodeAt(0)); } catch { return null; }
  } else return null;
  if (!globalThis.crypto?.subtle) return null;
  // i18n-skip: hashed with the key, as the server does
  const prefix = new TextEncoder().encode('unihub instance backup key fingerprint v1\0');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...prefix, ...bytes])));
  return [...digest.slice(0, 8)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// ── The personal backups of releases before 0.42 ──

export const personalBackupsQueryKey = ['admin', 'personal-backups'] as const;
export const personalBackupsStatus = async (signal?: AbortSignal) => {
  const answer = unwrap(await api.get<PersonalBackupsStatus>('/admin/personal-backups', { signal }));
  if (!answer) throw new Error(t('The server did not answer with the old personal backups.'));
  return answer;
};
export const removePersonalBackups = (currentPassword: string) =>
  post<PersonalBackupsRemoveResponse>('/admin/personal-backups/remove', { current_password: currentPassword } satisfies PersonalBackupsRemoveRequest, t('The server did not answer with the removal.'));

/**
 * The UTC time of day as the administrator's clock shows it, with the zone's
 * name: "05:30 CEST". Today's date decides the offset; the profile's time
 * zone wins over the browser's. Null when the time is not "HH:MM".
 */
export function localTimeOf(timeUtc: string, timeZone?: string | null, today = new Date()): string | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeUtc)) return null;
  const [hours, minutes] = timeUtc.split(':').map(Number);
  const at = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hours, minutes));
  try {
    return formatTime(at, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) });
  } catch {
    return formatTime(at, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
  }
}
