import { useMemo, useState } from 'react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { emailSrcDoc, prepareEmailHtml } from '@/lib/email-privacy';
import type { ReadingFormat } from '@/lib/settings-api';
import { t } from '@/i18n';

interface SafeEmailContentProps {
  emailId: string;
  bodyHtml: string | null;
  bodyText: string | null;
  /** The account's reading format; the behaviour before 0.24 when not given. */
  readingFormat?: ReadingFormat;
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

// A keyed child discards both choices on navigation, including A -> B -> A.
export function SafeEmailContent(props: SafeEmailContentProps) {
  return <MessageContent key={props.emailId} {...props} />;
}

function MessageContent({ emailId, bodyHtml, bodyText, readingFormat: format = 'theme', couldBeChanged, composeLink }: SafeEmailContentProps) {
  const [allowRemoteContent, setAllowRemoteContent] = useState(false);
  const [blockSuspectedTrackers, setBlockSuspectedTrackers] = useState(true);
  // null follows the reading format until this message is switched by hand.
  const [chosen, setOriginal] = useState<boolean | null>(null);
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const original = useMemo(() => chosen ?? opensOriginal(format, dark, bodyHtml || ''), [chosen, format, dark, bodyHtml]);
  const readingLabel = dark ? t('Dark reading view') : t('Reading view');
  const prepared = useMemo(() => prepareEmailHtml(bodyHtml || '', {
    allowRemoteImages: allowRemoteContent,
    blockSuspectedTrackers,
    composeLink,
  }), [bodyHtml, allowRemoteContent, blockSuspectedTrackers, composeLink]);
  const readableText = useMemo(() => {
    // Some senders put HTML into the text part, so the reading view reads the HTML part when there is one.
    if (!bodyHtml) return bodyText || t('(No content)');
    const template = document.createElement('template');
    template.innerHTML = bodyHtml;
    const content = template.content;
    content.querySelectorAll('script, style, noscript, template').forEach(node => node.remove());
    content.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
    // A link's address stays readable where its text does not already show it.
    content.querySelectorAll('a[href^="http"]').forEach(node => { const href = node.getAttribute('href') || ''; if (!node.textContent?.includes(href)) node.append(` (${href})`); });
    content.querySelectorAll('p, div, tr, li, h1, h2, h3').forEach(node => node.append('\n'));
    return content.textContent?.trim() || bodyText || t('(No text content. Open the original email to view it.)');
  }, [bodyText, bodyHtml]);
  if (bodyHtml && !original) {
    return <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-row bg-muted p-3">
        <span className="text-sm text-muted-foreground">{readingLabel}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setOriginal(true)}>{t('Original email appearance')}</Button>
      </div>
      <div className="whitespace-pre-wrap break-words text-foreground">{readableText}</div>
    </div>;
  }
  if (bodyHtml) {
    const srcDoc = emailSrcDoc(prepared.html, allowRemoteContent);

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
              {allowRemoteContent ? t('Remote images are allowed for this visit to this message.') : t('Remote images are blocked for this email.')}
              {' '}{t('Loading images can reveal your IP address and open time to their servers. Re-blocking cannot undo requests already sent. These choices reset when you leave this message.')}
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={blockSuspectedTrackers} onChange={event => setBlockSuspectedTrackers(event.target.checked)} className="mt-1" />
              <span>{prepared.suspectedTrackers > 0 ? t('Block suspected tracking images ({count} suspected).', { count: prepared.suspectedTrackers }) : t('Block suspected tracking images.')}
                {' '}{t('Detection can miss trackers or block useful images. Clicked links may still track you.')}</span>
            </label>
            <Button type="button" variant="secondary" size="sm" onClick={() => setAllowRemoteContent(allowed => !allowed)}>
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
