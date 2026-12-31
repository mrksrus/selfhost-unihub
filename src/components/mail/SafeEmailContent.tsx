import { useMemo, useState } from 'react';
import { useTheme } from 'next-themes';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { emailSrcDoc, messageLink, prepareEmailHtml, remoteImageAddress } from '@/lib/email-privacy';
import { lineBreaks, parseForText, separateBlocks } from '@/lib/html-text';
import { parseMailto } from '@/lib/mailto';
import { fetchRemoteImageTicket, mailQueryKeys } from '@/lib/mail-api';
import type { MailRemoteImages, ReadingFormat } from '@/lib/settings-api';
import { t } from '@/i18n';

interface SafeEmailContentProps {
  emailId: string;
  bodyHtml: string | null;
  bodyText: string | null;
  /** The account's reading format; the behaviour before 0.24 when not given. */
  readingFormat?: ReadingFormat;
  /** How remote images start (Settings, Mail); blocked while the setting is not known. */
  remoteImages?: MailRemoteImages;
  /** Decrypted without a confirmed signature inside: changed content could carry addresses that leak the text, so remote images are never loaded. */
  couldBeChanged?: 'unsigned' | 'unconfirmed';
  /** UniHub's composer page for an email link in the message (useEmailLink); without it the link opens the device's mail app. */
  composeLink?: ((link: string) => string | null) | null;
}

// Designed mail (layout tables, backgrounds, several images) reads better in
// its original appearance; mail written as text reads better simplified.
function looksDesigned(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const content = template.content;
  const layoutTables = Array.from(content.querySelectorAll('table')).filter(table => table.querySelectorAll('td').length > 1).length;
  const backgrounds = content.querySelectorAll('[bgcolor], [background], [style*="background"]').length;
  return layoutTables > 0 || backgrounds > 1 || content.querySelectorAll('img').length > 2;
}

// Which appearance a message opens in, from the account's reading format
// (Settings, Mail). 'theme' is the behaviour before 0.24 (P-14): the reading
// view in the dark theme, the original appearance in the light one.
function opensOriginal(format: ReadingFormat, dark: boolean, bodyHtml: string) {
  if (format === 'original') return true;
  if (format === 'simplified') return false;
  if (format === 'auto') return looksDesigned(bodyHtml);
  return !dark;
}

interface TextPart { text: string; href?: string; anchor: Element | null }
/** The reading view: a message's text, its links the only thing kept of its HTML. */
function readableParts(html: string, composeLink: SafeEmailContentProps['composeLink'], all = false) {
  const content = parseForText(html, all);
  const links = new Map<Element, string>();
  content.querySelectorAll('a[href]').forEach(node => {
    const link = node.getAttribute('href')!.trim(), href = messageLink(link, composeLink);
    if (!href) return;
    links.set(node, href);
    // A link's address stays readable where its text does not already show it.
    const address = parseMailto(link)?.to.join(', ') ?? link.replace(/^tel:/i, '');
    if (address && !node.textContent?.includes(address)) node.append(` (${address})`);
  });
  separateBlocks(content);
  content.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
  const parts: TextPart[] = [];
  const texts = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const anchor = texts.currentNode.parentElement?.closest('a') ?? null, text = texts.currentNode.nodeValue ?? '', last = parts.at(-1);
    if (last?.anchor === anchor) last.text += text;
    else parts.push({ text, anchor, href: anchor ? links.get(anchor) : undefined });
  }
  const breaks = lineBreaks();
  for (const part of parts) part.text = breaks(part.text);
  while (parts.length && !parts[0].text.trim()) parts.shift();
  while (parts.length && !parts.at(-1)!.text.trim()) parts.pop();
  if (parts.length) {
    parts[0].text = parts[0].text.trimStart();
    parts.at(-1)!.text = parts.at(-1)!.text.trimEnd();
  }
  return parts;
}

// A keyed child discards both choices on navigation, including A -> B -> A.
export function SafeEmailContent(props: SafeEmailContentProps) {
  return <MessageContent key={props.emailId} {...props} />;
}

function MessageContent({ emailId, bodyHtml, bodyText, readingFormat: format = 'theme', remoteImages = 'blocked', couldBeChanged, composeLink }: SafeEmailContentProps) {
  // null follows the setting (and the reading format) until this message is switched by hand.
  const [allowChoice, setAllowChoice] = useState<boolean | null>(null);
  const [trackersChoice, setTrackersChoice] = useState<boolean | null>(null);
  const [chosen, setOriginal] = useState<boolean | null>(null);
  const allowRemoteContent = !couldBeChanged && (allowChoice ?? remoteImages !== 'blocked');
  const blockSuspectedTrackers = trackersChoice ?? remoteImages !== 'allowed';
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const original = useMemo(() => chosen ?? opensOriginal(format, dark, bodyHtml || ''), [chosen, format, dark, bodyHtml]);
  const readingLabel = dark ? t('Dark reading view') : t('Reading view');
  // The images come through UniHub with a ticket for this message; the sender's servers are never asked by the browser.
  const ticketQuery = useQuery({
    queryKey: mailQueryKeys.remoteImages(emailId),
    queryFn: ({ signal }) => fetchRemoteImageTicket(emailId, signal),
    enabled: allowRemoteContent && original && /<img\b/i.test(bodyHtml || ''),
    // The ticket lasts 30 minutes.
    staleTime: 20 * 60_000,
    retry: false,
  });
  const ticket = allowRemoteContent ? ticketQuery.data?.ticket : undefined;
  const prepared = useMemo(() => prepareEmailHtml(bodyHtml || '', {
    allowRemoteImages: !!ticket,
    blockSuspectedTrackers,
    composeLink,
    remoteImageUrl: ticket ? href => remoteImageAddress(ticket, href) : undefined,
  }), [bodyHtml, ticket, blockSuspectedTrackers, composeLink]);
  // Some senders put HTML into the text part, so the reading view reads the HTML part when there is one.
  const readable = useMemo(() => {
    if (!bodyHtml) return [];
    const shown = readableParts(bodyHtml, composeLink);
    // A message that is only its title or text its sender hid shows that rather than nothing.
    return shown.length || bodyText?.trim() ? shown : readableParts(bodyHtml, composeLink, true);
  }, [bodyHtml, bodyText, composeLink]);
  if (bodyHtml && !original) {
    return <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-row bg-muted p-3">
        <span className="text-sm text-muted-foreground">{readingLabel}</span>
        {/* On a line of its own where both do not fit, and on two where its words alone do not. */}
        <Button type="button" size="sm" variant="outline" className="ml-auto h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-right touch:min-h-10" onClick={() => setOriginal(true)}>{t('Original email appearance')}</Button>
      </div>
      <div className="whitespace-pre-wrap break-words text-foreground">
        {readable.length ? readable.map((part, index) => part.href
          ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer"
              className="rounded-sm text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:-my-3 touch:py-3">{part.text}</a>
          : part.text) : bodyText || t('(No text content. Open the original email to view it.)')}
      </div>
    </div>;
  }
  if (bodyHtml) {
    const srcDoc = emailSrcDoc(prepared.html, !!ticket);

    return (
      <div className="space-y-3">
        <Button type="button" size="sm" variant="outline" onClick={() => setOriginal(false)}>{readingLabel}</Button>
        {prepared.remoteImages > 0 && couldBeChanged && (
          <p className="rounded-row bg-muted p-3 text-sm text-muted-foreground">
            {couldBeChanged === 'unsigned' ? t('Remote images stay blocked: this message was encrypted but not signed, so its content could have been changed on the way.')
              : t('Remote images stay blocked: the signature inside this encrypted message is not confirmed, so its content could have been changed on the way.')}
          </p>
        )}
        {prepared.remoteImages > 0 && !couldBeChanged && (
          <div className="space-y-3 rounded-row bg-muted p-3">
            <p className="text-sm text-muted-foreground">
              {!allowRemoteContent ? t('Remote images are blocked for this email.')
                : ticketQuery.isError ? t('Remote images could not be loaded right now.') : t('Remote images are loaded through UniHub for this email.')}
              {' '}{t('UniHub fetches them for you, so their servers never see your address or device, but they can tell that the message was opened. Blocking them again cannot undo a request already made. These choices reset when you leave this message.')}
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={blockSuspectedTrackers} onChange={event => setTrackersChoice(event.target.checked)} className="mt-1" />
              <span>{prepared.suspectedTrackers > 0 ? t('Block suspected tracking images ({count} suspected).', { count: prepared.suspectedTrackers }) : t('Block suspected tracking images.')}
                {' '}{t('Detection can miss trackers or block useful images. Clicked links may still track you.')}</span>
            </label>
            <Button type="button" variant="secondary" size="sm" onClick={() => setAllowChoice(!allowRemoteContent)}>
              {allowRemoteContent ? t('Block remote images again') : t('Load remote images')}
            </Button>
          </div>
        )}
        <iframe
          title={`email-${emailId}`}
          srcDoc={srcDoc}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          className="h-[min(70dvh,720px)] min-h-[320px] w-full rounded-row bg-background"
        />
      </div>
    );
  }

  return (
    <div className="whitespace-pre-wrap text-foreground break-words">
      {bodyText || t('(No content)')}
    </div>
  );
}
