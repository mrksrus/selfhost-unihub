// Request and response shapes of the download-ticket routes (F9, F11). The
// frontend imports these as types only; the rules are in
// services/file-tickets.ts.

/**
 * What a ticket can fetch. Each kind names its module on the server.
 * 'export-archive': one of the person's ready exports; its redemption opens a
 * download grant that allows Range requests for an hour, because exports are
 * large and the download manager resumes them. 'backup-archive' is its name
 * before 0.42, still accepted for an Android app from before the update.
 */
export type FileTicketKind = 'mail-attachment' | 'export-archive' | 'backup-archive' | 'app-log' | 'instance-backup';

/** POST /api/files/tickets */
export interface FileTicketRequest {
  kind: FileTicketKind;
  /** The record's id: the attachment's, the export job's for an export, or the day (YYYY-MM-DD) of an app log. */
  id: string;
}

/**
 * The ticket for one download. `url` (GET, no cookie needed) must be used
 * within `expires_at`; the file's name, type and size are those of that
 * answer. It answers once, except for an `export-archive` or `instance-backup`: its first use opens
 * a 60-minute grant in which the same URL answers again, with Range.
 */
export interface FileTicketResponse {
  url: string;
  expires_at: string;
  filename: string;
  content_type: string;
  size: number;
}
