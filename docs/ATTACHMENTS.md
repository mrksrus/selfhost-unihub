# Email Attachments Technical Documentation

## Overview

UniHub stores email attachments on disk and metadata in MariaDB. Attachments come
from two paths:

- IMAP sync, including regular attachments and inline `cid:` images
- SMTP compose, where sent attachments are saved with the sent-mail copy
  through the same staging path: the files are written first, then the Sent
  email row and its attachment rows commit in one transaction; a failed copy
  removes the staged files and still reports the message as sent

## Storage

### Filesystem

Attachment root:

```text
/app/uploads/attachments/<userId>/
```

`api/src/services/mail-storage.ts` is the only definition of this root and of
the raw-message root below; the environment variables
`MAIL_ATTACHMENT_UPLOAD_ROOT` and `MAIL_RAW_STORAGE_ROOT` override them (see
[Development](DEVELOPMENT.md)). Every reader and remover of a stored path
checks it against the root through that module: `mailPathUnderRoot` for a
path whose row already proved ownership, `ownedMailPath` for the owner's own
directory, and `realOwnedMailPath` (realpath, so a symlink cannot lead out)
before a file is removed.

Filename pattern during mail sync and send:

```text
<emailId>-<attachmentId>-<sanitized_filename>
```

The `uploads_data` Docker volume persists this path in the default Compose
deployment.

### Database

Table: `email_attachments`

| Column | Purpose |
| --- | --- |
| `id` | UUID primary key |
| `email_id` | Parent email |
| `user_id` | Owner, used for direct attachment authorization |
| `filename` | Original filename |
| `content_type` | MIME type from parser/send payload |
| `size_bytes` | Stored file size |
| `storage_path` | Absolute path under attachment root |
| `content_id` | CID for inline attachments, null for regular files |
| `created_at` | Insert timestamp |

## IMAP Sync Processing

An import stages the raw message and all parsed attachments before committing
the message metadata. Each attachment receives an ID and sanitized storage
filename. Inline `cid:` references are rewritten to authenticated attachment
URLs in the stored HTML. A received S/MIME signature (`smime.p7s`) is not
stored as an attachment: the reader shows it as a badge ([S/MIME](SMIME.md)).

The message, attachment rows, import-complete flag and eligible queue entries
commit in one database transaction. A failed attachment write leaves the import
incomplete and retryable; it is not silently accepted as a complete message.
Rollback removes newly staged files. An uncertain commit preserves the files
because their metadata may already have committed. See [Mail sync](MAIL_SYNC.md).

## Download Endpoint

`GET /api/mail/attachments/:id`

Behavior:

1. Requires authenticated session.
2. Selects the attachment by `id` and `user_id`.
3. Resolves the stored path.
4. Rejects paths outside the attachment root.
5. Checks the file and streams it from disk; disconnects close the stream.
6. Sends the first plain MIME type of the stored content type (a malformed one
   becomes `application/octet-stream`); a `.pdf`, `.jpg`/`.jpeg`, `.png` or
   `.txt` file name sets its own type.

The request handler sets `Content-Disposition: attachment` for raw attachment
responses. Inline images still load through the authenticated endpoint because
their `cid:` references are replaced before rendering.

## Frontend Rendering

HTML email content is rendered by
`src/components/mail/SafeEmailContent.tsx` inside:

```tsx
<iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={html} />
```

The sandbox blocks scripts, forms and same-origin access while allowing links
to open separate windows. Remote image loading requires approval scoped to the
selected email. Dark mode first offers a plain-text reading view extracted in
an inert template; the original HTML view is an explicit option. When HTML is
unavailable, the component renders the plain-text body.

Regular attachments are listed below the email body. Clicking one opens the
attachment viewer (`src/components/mail/AttachmentViewer.tsx`), which fetches
it with `api.getBlob('/mail/attachments/<id>')` and cookie credentials and
previews images, PDFs (drawn with pdf.js), text, HTML (the same inert
projection as HTML mail, in an empty sandbox), audio and video; other files
offer Download. The file extension decides the preview when the declared type
names none, and an image, audio or video file of an uncommon type is shown
from a data URL instead of a blob URL.

## Compose Attachments

`POST /api/mail/send` accepts base64-encoded attachment objects:

```json
{
  "filename": "report.pdf",
  "contentType": "application/pdf",
  "dataBase64": "..."
}
```

Limits enforced by the backend:

- max 20 attachments
- max 15 MB per attachment after base64 decode
- max 25 MB total decoded attachment bytes
- route request body cap: 40 MB (allows for base64 expansion and message text)

Sent attachments are written to the same attachment root and linked to the local
sent-mail copy.

## Cleanup Behavior

Attachment files are deleted when:

- a mail account is purged through `DELETE /api/mail/accounts/:id?purge=true`
  (a disconnect without purge keeps them;
  [Disconnect and purge](MAIL_MODES.md#disconnect-and-purge))
- the Sync policy job removes messages of a Sync account; a file goes once no
  remaining message refers to it
- all mail accounts are cleared through `POST /api/settings/clear-mail-accounts`
  (with the stored raw messages, as when one account is purged)
- the user account is deleted through `DELETE /api/settings/account`

There is no age-based attachment cleanup job.

## Security Notes

- Download authorization uses the attachment `user_id`.
- File serving has a path traversal guard.
- Email HTML is isolated in a sandboxed iframe.
- Attachment paths are not exposed as direct static files.
- State-changing mail routes require CSRF validation.

## Related Raw Email Storage

The mail sync service also stores raw imported email source below:

```text
/app/uploads/mail-raw/<userId>/
```

Those `.eml` files are used by backup/restore workflows and are cleaned up during
account deletion where applicable.

## Backup and Restore (ALPHA)

**ALPHA: account backup, import and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

Mail backups include, for each message the backup holds
([What is included](BACKUP_RESTORE.md#what-is-included)):

- each `email_attachments` metadata row
- each attachment file
- each raw `.eml` archive
- SHA-256 metadata used during validation and copy

Restore writes files into a job-specific directory below the appropriate user
storage root, verifies checksums while copying, and stores the new path in the
restored database row. Failed or cancelled restores remove files created by that
job.

A missing or unreadable attachment or raw archive fails the creation of a new
backup. An archive of an earlier release that marks such a file as already
missing restores with a warning. A file declared present in the backup but
missing or checksum-invalid causes validation to fail.

See [Backup and Restore Guide](BACKUP_RESTORE.md).

## Limitations

- No antivirus or malware scanning.
- No per-user attachment quota.
- No automatic cleanup for orphaned files outside explicit delete flows.
