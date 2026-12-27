import { prepareEmailHtml } from '@/lib/email-privacy';
import { t } from '@/i18n';

const MAIL_ATTACHMENT_MAX_COUNT = 20;
const MAIL_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;
const MAIL_ATTACHMENTS_TOTAL_MAX_BYTES = 25 * 1024 * 1024;

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const plainTextToHtml = (value: string) =>
  escapeHtml(value || '')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\n/g, '<br>'))
    .map((paragraph) => `<p>${paragraph || '<br>'}</p>`)
    .join('');

/**
 * Stored draft HTML before it becomes the editor's live DOM. A draft can come
 * from another client through the provider's Drafts folder, so it is as
 * untrusted as any message: the mail reader's projection removes scripts,
 * handlers, forms and non-HTTP links while keeping everything the composer's
 * toolbar produces. Remote images are the writer's own content here.
 */
export const sanitizeComposeHtml = (html: string) =>
  html ? prepareEmailHtml(html, { allowRemoteImages: true, blockSuspectedTrackers: false }).html : '';

/**
 * A message's HTML as a reply or forward quotes it: the reader's projection
 * with the pictures the message carries itself, unless they are more than
 * `maxPictureBytes` together, and no other. The composer would load a remote
 * one straight from the sender's server, and a tracking image would go on to
 * the next reader. The description of one left out stays as text.
 */
export const quotedHtml = (html: string, maxPictureBytes = Infinity) => {
  const template = document.createElement('template');
  const shown = prepareEmailHtml(html, { allowRemoteImages: false, blockSuspectedTrackers: true }).html;
  template.innerHTML = shown;
  const withPictures = pictureBytes(shown) <= maxPictureBytes;
  for (const image of template.content.querySelectorAll('img')) {
    if (!withPictures || !image.getAttribute('src')?.startsWith('data:')) image.replaceWith(image.alt);
  }
  return template.innerHTML;
};

/** The size in bytes of the pictures written into a body: they are sent as files and count as such. */
export const pictureBytes = (html: string) =>
  Array.from(html.matchAll(/"data:image\/\w+;base64,([^"]+)"/g), ([, data]) => data.length * 3 / 4).reduce((total, size) => total + size, 0);

export const sanitizeReturnTo = (value: string | null) => {
  if (!value) return null;
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\t\r\n]/.test(value) || /^https?:\/\//i.test(value)) return null;
  if (value.startsWith('/auth')) return null;
  return value;
};

export const isComposeHtmlEmpty = (value: string) =>
  !value
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();

/** A plain-text body is text as typed: `<alice@example.test>` is content, not a tag. */
export const isComposeBodyEmpty = (value: string, format: 'rich' | 'plain' = 'rich') =>
  format === 'plain' ? !value.trim() : isComposeHtmlEmpty(value);

export const isComposeMeaningful = (
  form: { to: string; cc: string; bcc: string; subject: string; body: string },
  newAttachmentsCount: number,
  existingAttachmentsCount = 0,
  format: 'rich' | 'plain' = 'rich'
) =>
  Boolean(
    form.to.trim() ||
    form.cc.trim() ||
    form.bcc.trim() ||
    form.subject.trim() ||
    !isComposeBodyEmpty(form.body, format) ||
    newAttachmentsCount > 0 ||
    existingAttachmentsCount > 0
  );

/** Why a file cannot be attached beside files of these sizes and the pictures in the text; null when it can. */
export const attachmentRefusal = (sizes: number[], file: { size: number }, pictures = 0) =>
  file.size === 0 ? t('The file is empty.')
    : file.size > MAIL_ATTACHMENT_MAX_BYTES ? t('Larger than the 15 MB attachment limit.')
    : sizes.length >= MAIL_ATTACHMENT_MAX_COUNT ? t('You can attach at most {mailAttachmentMaxCount} files.', { mailAttachmentMaxCount: MAIL_ATTACHMENT_MAX_COUNT })
    : sizes.reduce((total, size) => total + size, file.size + pictures) > MAIL_ATTACHMENTS_TOTAL_MAX_BYTES ? t('Attachments exceed the 25 MB total limit.') : null;
