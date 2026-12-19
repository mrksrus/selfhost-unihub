// Admin › Logs (routes/logs.ts): the Activity log's retention, the app log's
// level, and its files. The Activity log is switched by the policy
// logs.activity (PUT /api/admin/policies). The frontend imports these as types, and the two lists of the viewer's filters.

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

/** The parts of UniHub a line can belong to: the viewer's Section filter. */
export const APP_LOG_SECTIONS = ['mail', 'calendar', 'tasks', 'contacts', 'chat', 'calls', 'recordings', 'files', 'auth', 'admin', 'backup', 'system'] as const;
export type AppLogSection = typeof APP_LOG_SECTIONS[number];
/** What a line can be about outside UniHub: the viewer's Provider filter. */
export const APP_LOG_PROVIDERS = ['imap', 'smtp', 'caldav', 'carddav', 'ics', 'google', 'microsoft', 'ews', 'push'] as const;
export type AppLogProvider = typeof APP_LOG_PROVIDERS[number];

/**
 * One line of the app log as written: time, level, area, message, and ids,
 * counts and codes. Where known it names the person and account it is about,
 * its section and, when it is about a provider, the provider (whose own error
 * text a line may carry; never message content).
 */
export interface AppLogLine {
  time: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  area: string;
  msg: string;
  user_id?: string;
  account_id?: string;
  provider?: AppLogProvider;
  section?: AppLogSection;
  request_id?: string;
  [field: string]: unknown;
}

/**
 * GET /api/admin/logs/app?day=YYYY-MM-DD&level=&area=&before= (audit.read):
 * the day's lines newest first, at least `level` (default warn) and of
 * `area` if given, up to 200; `next` is the `before` of the next page, null
 * at the start of the file. A day's download is the file ticket kind
 * 'app-log' with the day as its id (POST /api/files/tickets).
 * The query over a range of days below takes its place.
 */
export interface AppLogPageResponse { day: string; lines: AppLogLine[]; next: number | null }

/**
 * GET /api/admin/logs/app?from=&to=&level=&section=&provider=&user=&q=&before=
 * (audit.read). `from` and `to` are UTC days, both today by default, at most
 * 14 days apart and only kept days; `to` before `from` is refused. `level` is
 * a comma set of error, warn, info and debug (default `error,warn`);
 * `section` and `provider` are comma sets from the lists above; `user` is a
 * person's id; `q` is plain text of up to 100 characters, matched without
 * regard to case in the message and the line's text fields; `before` is the
 * `next` of the page above.
 */
export interface AppLogQuery {
  from?: string;
  to?: string;
  level?: string;
  section?: string;
  provider?: string;
  user?: string;
  q?: string;
  before?: string;
}

/**
 * The lines newest first across the days: at most 200, and at most 4 MB read
 * for one answer. `next` is an opaque cursor, null at the start of `from`;
 * when the reading budget ends before 200 lines it is set and the page is
 * short. `scanned_bytes` is how much of the files this answer read.
 */
export interface AppLogSearchResponse {
  from: string;
  to: string;
  lines: AppLogLine[];
  next: string | null;
  scanned_bytes: number;
}
