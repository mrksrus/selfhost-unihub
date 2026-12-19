// Admin › Logs (routes/logs.ts): the Activity log's retention, the app log's
// level, and its files. The Activity log is switched by the policy
// logs.activity (PUT /api/admin/policies). Besides the types, the fixed lists of
// sections and providers the app log's filters offer.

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

/** The app log's sections and providers: a line names them where known (log.ts). */
export const APP_LOG_SECTIONS = ['mail', 'calendar', 'tasks', 'contacts', 'chat', 'calls', 'recordings', 'files', 'auth', 'admin', 'backup', 'system'] as const;
export const APP_LOG_PROVIDERS = ['imap', 'smtp', 'caldav', 'carddav', 'ics', 'google', 'microsoft', 'ews', 'push'] as const;
export type AppLogSection = typeof APP_LOG_SECTIONS[number];
export type AppLogProvider = typeof APP_LOG_PROVIDERS[number];
export type AppLogLineLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * One line of the app log as written: time, level, area, message, and ids,
 * counts, codes and a provider's error text; never message content.
 */
export interface AppLogLine {
  time: string;
  level: AppLogLineLevel;
  area: string;
  msg: string;
  section?: AppLogSection;
  provider?: AppLogProvider;
  user_id?: string;
  account_id?: string;
  request_id?: string;
  [field: string]: unknown;
}

/**
 * GET /api/admin/logs/app?from=YYYY-MM-DD&to=YYYY-MM-DD&level=error,warn&section=mail,contacts&provider=imap,google&user=<id>&q=<text>&before=<cursor>
 * (audit.read): the lines of the UTC days from `from` to `to` (default both
 * today, at most 14 days apart), newest first. `level`, `section` and
 * `provider` are comma sets (level default error,warn); `user` a person's
 * id; `q` up to 100 characters, case-insensitive, in the message and text
 * fields. Up to 200 lines and 4 MB read a request: `next` is the `before` of
 * the next page (opaque), null at the start of `from`; a page may be short
 * when the read budget ended first (`scanned_bytes` says how much was read).
 * A day's download is the file ticket kind 'app-log' with the day as its id
 * (POST /api/files/tickets).
 */
export interface AppLogPageResponse { from: string; to: string; lines: AppLogLine[]; next: string | null; scanned_bytes: number }
