// Admin › Logs (api/src/routes/logs.ts): the Activity log's retention, the app
// log's level, and the app log's days. A day is downloaded with a file ticket.
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { createFileTicket } from '@/lib/file-tickets-api';
import type { AppLogQuery, AppLogSearchResponse, LogsSummaryResponse, LogSettings, SaveLogSettingsRequest } from '../../api/src/contracts/logs';
import { t } from '@/i18n';

export { APP_LOG_PROVIDERS, APP_LOG_SECTIONS } from '../../api/src/contracts/logs';
export type { ActivityRetentionDays, AppLogLevel, AppLogLine, AppLogSearchResponse, LogsSummaryResponse, LogSettings } from '../../api/src/contracts/logs';

/** What the viewer asks for: a range of kept days and the chosen filters (`before` is the page's own). */
export type AppLogFilter = Omit<AppLogQuery, 'before'> & { from: string; to: string };

export const logsQueryKeys = {
  summary: ['admin', 'logs'] as const,
  app: (filter: AppLogFilter) => ['admin', 'logs', 'app', filter] as const,
};

export async function fetchLogsSummary(signal?: AbortSignal): Promise<LogsSummaryResponse> {
  const answer = unwrap(await api.get<LogsSummaryResponse>('/admin/logs', { signal }));
  if (!answer?.settings) throw new Error(t('The server did not answer with the log settings.'));
  return answer;
}

export async function saveLogSettings(change: SaveLogSettingsRequest): Promise<LogSettings> {
  const answer = unwrap(await api.put<{ settings: LogSettings }>('/admin/logs/settings', change));
  if (!answer?.settings) throw new Error(t('The server did not answer with the log settings.'));
  return answer.settings;
}

/** A page of the lines of a range of days, newest first; `before` is the `next` of the page above it. */
export async function fetchAppLog(filter: AppLogFilter, before: string | null, signal?: AbortSignal): Promise<AppLogSearchResponse> {
  const query = new URLSearchParams(Object.entries({ ...filter, before }).filter((pair): pair is [string, string] => !!pair[1]));
  const answer = unwrap(await api.get<AppLogSearchResponse>(`/admin/logs/app?${query}`, { signal }));
  return { from: answer?.from ?? filter.from, to: answer?.to ?? filter.to, lines: answer?.lines ?? [], next: answer?.next ?? null, scanned_bytes: answer?.scanned_bytes ?? 0 };
}

/** The ticket of a day's file, for `downloadTicket` (lib/platform.ts). */
export async function prepareAppLogDownload(day: string): Promise<{ url: string; filename: string }> {
  const ticket = await createFileTicket({ kind: 'app-log', id: day });
  return { url: ticket.url, filename: ticket.filename || `unihub-${day}.log` };
}
