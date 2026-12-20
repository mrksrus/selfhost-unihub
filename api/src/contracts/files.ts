// Request and response shapes of the download-ticket routes (F9, F11). The
// frontend imports these as types only; the rules are in
// services/file-tickets.ts.

/**
 * What a ticket can fetch. Each kind names its module and restore section on
 * the server. 'backup-archive' (0.28): one of the person's ready backups; its
 * redemption opens a download grant that allows Range requests for an hour,
 * because archives are large and the download manager resumes them.
 */
export type FileTicketKind = 'mail-attachment' | 'backup-archive' | 'app-log' | 'instance-backup';

/** POST /api/files/tickets */
export interface FileTicketRequest {
  kind: FileTicketKind;
  /** The record's id: the attachment's, the export job's for a backup archive, or the day (YYYY-MM-DD) of an app log. */
  id: string;
}

/**
 * The ticket for one download. `url` (GET, no cookie needed) must be used
 * within `expires_at`; the file's name, type and size are those of that
 * answer. It answers once, except for a `backup-archive`: its first use opens
 * a 60-minute grant in which the same URL answers again, with Range.
 */
export interface FileTicketResponse {
  url: string;
  expires_at: string;
  filename: string;
  content_type: string;
  size: number;
}
