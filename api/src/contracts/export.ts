// Request and response shapes of "Export my data" (routes/export.ts) and of
// the administrator's routes for people's exports and the old personal
// backups. The frontend imports these as types only.

/** What an export can hold: Mail, Contacts, Calendar and ToDo, Recordings and Music. */
export type ExportSection = 'mail' | 'contacts' | 'calendar' | 'recordings';
export type ExportJobStatus = 'queued' | 'running' | 'cancelling' | 'ready' | 'failed' | 'cancelled';

/** GET /api/export */
export interface ExportCapabilities {
  /** False when a data.export policy forbids creating one; `reason` says why. Existing exports stay downloadable and deletable. */
  allowed: boolean;
  reason: string | null;
  /** The sections of the modules the person has on. */
  sections: { id: ExportSection; label: string }[];
  /** The "include mail and calendar entries my providers also hold" tick; off unless ticked. */
  provider_copies_default: false;
  /** Days a ready export stays on the server. */
  keep_days: number;
}

/** POST /api/export/jobs. `provider_copies` absent: false. */
export interface ExportCreateRequest {
  sections: ExportSection[];
  provider_copies?: boolean;
}

export interface ExportJob {
  id: string;
  status: ExportJobStatus;
  phase: string;
  progress: number;
  sections: ExportSection[];
  provider_copies: boolean;
  file_size: number | null;
  /** The password has not been shown yet: POST .../password answers it once. */
  password_available: boolean;
  password_revealed: boolean;
  error: string | null;
  created_at: string;
  completed_at: string | null;
  downloaded_at: string | null;
  /** When the server removes a ready export. */
  expires_at: string | null;
}

/** GET /api/export/jobs */
export interface ExportJobsResponse { jobs: ExportJob[] }
/** POST /api/export/jobs, GET /api/export/jobs/:id, POST .../cancel */
export interface ExportJobResponse { job: ExportJob }
/** POST /api/export/jobs/:id/password, once; 410 EXPORT_PASSWORD_SHOWN after. */
export interface ExportPasswordResponse { password: string }

/** GET /api/admin/users/:id/exports: never a password or a ticket. */
export interface AdminExportsResponse {
  exports: { id: string; status: ExportJobStatus; file_size: number | null; created_at: string; completed_at: string | null; expires_at: string | null }[];
}
/** DELETE /api/admin/users/:id/exports/:jobId */
export interface AdminExportDeleteRequest { current_password: string }

/** GET /api/admin/personal-backups: files of the personal backups of releases before 0.42 still there. */
export interface PersonalBackupsStatus {
  /** Files "Remove old personal backups" would remove. */
  files: number;
  /** Files it left at its last run (unknown ones, links, failed removals); null before it ran. */
  left: number | null;
}
/** POST /api/admin/personal-backups/remove, with the administrator's password. */
export interface PersonalBackupsRemoveRequest { current_password: string }
export interface PersonalBackupsRemoveResponse { removed: number; gone: number; refused: number; failed: number; left: number }
