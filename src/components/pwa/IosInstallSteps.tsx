import { ExternalLink, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openInIosAppHref } from '@/lib/platform';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';

export const IOS_GUIDE_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/IOS.md';

/** The iPhone app: it is installed from a computer, so the page can only lead to the guide and, afterwards, into the app. */
export function IosAppSteps({ onOpen }: { onOpen?: () => void }) {
  return (
    <div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>{t('Install the app from a computer. The guide shows how.')}</li>
        <li>{rich('Come back to this page and tap <b>Open in app</b>.', { b: text => <span className="font-medium text-foreground">{text}</span> })}</li>
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">{t('Needs iOS 26 or newer. The app is not in the App Store yet, and it shows notifications only while it is open.')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" asChild>
          <a href={IOS_GUIDE_URL} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" />
            {t('Install guide')}
          </a>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={openInIosAppHref()} onClick={onOpen}>{t('Open in app')}</a>
        </Button>
      </div>
    </div>
  );
}

/** The web app on the Home Screen: the browser's own menu adds it, so there is nothing to press here. */
export function HomeScreenSteps() {
  return (
    <div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>{rich('Tap <b>Share</b> in the browser.', { b: text => <><Share aria-hidden="true" className="inline h-3.5 w-3.5 align-text-bottom text-foreground" /> <span className="font-medium text-foreground">{text}</span></> })}</li>
        <li>{rich('Choose <b>Add to Home Screen</b>.', { b: text => <span className="font-medium text-foreground">{text}</span> })}</li>
        <li>{t('Open UniHub from the Home Screen and sign in there.')}</li>
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">{t('This web app can notify you while it is closed. It locks with a UniHub PIN and puts no contacts on the iPhone.')}</p>
    </div>
  );
}
