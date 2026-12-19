// Admin › Logs (routes/logs.ts): the Activity log's retention, the app log's
// level, and its files. The Activity log is switched by the policy
// logs.activity (PUT /api/admin/policies). The frontend imports these as types only.

export type ActivityRetentionDays = 30 | 90 | 180 | 365;
export type AppLogLevel = 'normal' | 'debug';

export interface LogSettings {
  activity_retention_days: ActivityRetentionDays;
  level: AppLogLevel;
  /** When Debug goes back to Normal by itself (24 hours after it was switched on); null while Normal. */
  debug_until: string | null;
}

/** GET /api/admin/logs (audit.read). */
export interface LogsSummaryResponse {
  settings: LogSettings;
  /** Whether the Activity log records now. */
  activity: boolean;
  /** The app log's files, newest first (UTC days, kept 14 days). */
  days: { day: string; bytes: number }[];
}

/** PUT /api/admin/logs/settings (server.settings): either or both; Debug starts its 24 hours now. Answers the settings. */
export interface SaveLogSettingsRequest { activity_retention_days?: ActivityRetentionDays; level?: AppLogLevel }

/** One line of the app log as written: time, level, area, message, and ids, counts and codes. */
export interface AppLogLine {
  time: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  area: string;
  msg: string;
  [field: string]: unknown;
}

/**
 * GET /api/admin/logs/app?day=YYYY-MM-DD&level=&area=&before= (audit.read):
 * the day's lines newest first, at least `level` (default warn) and of
 * `area` if given, up to 200; `next` is the `before` of the next page, null
 * at the start of the file. A day's download is the file ticket kind
 * 'app-log' with the day as its id (POST /api/files/tickets).
 */
export interface AppLogPageResponse { day: string; lines: AppLogLine[]; next: number | null }
