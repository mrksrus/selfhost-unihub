import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { createFileTicket } from '@/lib/file-tickets-api';
import { revealOnce } from '@/lib/reveal-once';
import type { AdminExportDeleteRequest, AdminExportsResponse, ExportCapabilities, ExportCreateRequest, ExportJob, ExportJobResponse, ExportJobsResponse } from '../../api/src/contracts/export';
import { t } from '@/i18n';

export type { ExportCapabilities, ExportJob, ExportSection } from '../../api/src/contracts/export';

// Settings › Export my data: a copy of the person's data in formats other
// apps read, in a password-protected ZIP. The password is shown once before
// the first download; the archive leaves through a download ticket (F9),
// never with the session cookie.

export const EXPORT_ACTIVE: readonly ExportJob['status'][] = ['queued', 'running', 'cancelling'];
export const exportQueryKeys = { capabilities: ['export', 'capabilities'] as const, jobs: ['export', 'jobs'] as const };

const required = <T>(value: T | undefined, missing: string): T => {
  if (value === undefined) throw new Error(missing);
  return value;
};
const job = (id: string) => `/export/jobs/${encodeURIComponent(id)}`;

export const exportApi = {
  capabilities: async (signal?: AbortSignal) => required(unwrap(await api.get<ExportCapabilities>('/export', { signal })), t('The server did not answer with the export capabilities.')),
  jobs: async (signal?: AbortSignal) => required(unwrap(await api.get<ExportJobsResponse>('/export/jobs', { signal })), t('The server did not answer with the exports.')).jobs ?? [],
  create: async (request: ExportCreateRequest) => required(unwrap(await api.post<ExportJobResponse>('/export/jobs', request)), t('The server did not answer with the export.')).job,
  cancel: async (id: string) => { unwrap(await api.post(`${job(id)}/cancel`)); },
  delete: async (id: string) => { unwrap(await api.delete(job(id))); },
  /** The password, once; the outcome is classified (lib/reveal-once.ts). */
  revealPassword: (id: string) => revealOnce(`${job(id)}/password`, undefined, data => typeof data.password === 'string' ? data.password : undefined),
  /** The download ticket; the caller hands it to downloadTicket (lib/platform.ts) only if the session is still the same. */
  download: async (exported: Pick<ExportJob, 'id'>) => {
    const ticket = await createFileTicket({ kind: 'export-archive', id: exported.id });
    return { url: ticket.url, filename: ticket.filename || `unihub-export-${exported.id}.zip` };
  },
};

/** An administrator's view of a person's exports (never a password or a ticket) and their deletion with the password. */
export async function fetchAdminUserExports(userId: string, signal?: AbortSignal) {
  return unwrap(await api.get<AdminExportsResponse>(`/admin/users/${encodeURIComponent(userId)}/exports`, { signal }))?.exports ?? [];
}
export async function deleteAdminUserExport(userId: string, jobId: string, currentPassword: string) {
  unwrap(await api.delete(`/admin/users/${encodeURIComponent(userId)}/exports/${encodeURIComponent(jobId)}`, { current_password: currentPassword } satisfies AdminExportDeleteRequest));
}

/** How to open an export: the tools that read AES ZIP files (the built-in ones in Windows and macOS do not). */
export const OPEN_EXPORT = t('The export is a password-protected ZIP file. Open it with 7-Zip, Keka, Ark or WinRAR and its password; inside is an ordinary ZIP with your mail as .eml files, contacts as a .vcf file, calendars as .ics files and your recordings.');
