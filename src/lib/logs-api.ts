// Admin › Logs (api/src/routes/logs.ts): the Activity log's retention, the app
// log's level, and the app log's days. A day is downloaded with a file ticket.
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { createFileTicket } from '@/lib/file-tickets-api';
import type { AppLogLine, AppLogPageResponse, LogsSummaryResponse, LogSettings, SaveLogSettingsRequest } from '../../api/src/contracts/logs';

export type { ActivityRetentionDays, AppLogLevel, AppLogLine, AppLogPageResponse, LogsSummaryResponse, LogSettings } from '../../api/src/contracts/logs';

export type AppLogFilter = { day: string; level: AppLogLine['level']; area: string };

export const logsQueryKeys = {
  summary: ['admin', 'logs'] as const,
  app: (filter: AppLogFilter) => ['admin', 'logs', 'app', filter] as const,
};

export async function fetchLogsSummary(signal?: AbortSignal): Promise<LogsSummaryResponse> {
  const answer = unwrap(await api.get<LogsSummaryResponse>('/admin/logs', { signal }));
  if (!answer?.settings) throw new Error('The server did not answer with the log settings.');
  return answer;
}

export async function saveLogSettings(change: SaveLogSettingsRequest): Promise<LogSettings> {
  const answer = unwrap(await api.put<{ settings: LogSettings }>('/admin/logs/settings', change));
  if (!answer?.settings) throw new Error('The server did not answer with the log settings.');
  return answer.settings;
}

/** A page of a day's lines, newest first; `before` is the `next` of the page above it. */
export async function fetchAppLog({ day, level, area }: AppLogFilter, before: number | null, signal?: AbortSignal): Promise<AppLogPageResponse> {
  const query = new URLSearchParams({ day, level, ...(area ? { area } : {}), ...(before === null ? {} : { before: String(before) }) });
  const answer = unwrap(await api.get<AppLogPageResponse>(`/admin/logs/app?${query}`, { signal }));
  return { day: answer?.day ?? day, lines: answer?.lines ?? [], next: answer?.next ?? null };
}

/** The ticket of a day's file, for `downloadTicket` (lib/platform.ts). */
export async function prepareAppLogDownload(day: string): Promise<{ url: string; filename: string }> {
  const ticket = await createFileTicket({ kind: 'app-log', id: day });
  return { url: ticket.url, filename: ticket.filename || `unihub-${day}.log` };
}
