import { ExternalLink, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openInIosAppHref } from '@/lib/platform';

export const IOS_GUIDE_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/IOS.md';

/** The iPhone app: it is installed from a computer, so the page can only lead to the guide and, afterwards, into the app. */
export function IosAppSteps({ onOpen }: { onOpen?: () => void }) {
  return (
    <div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>Install the app from a computer. The guide shows how.</li>
        <li>Come back to this page and tap <span className="font-medium text-foreground">Open in app</span>.</li>
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">Needs iOS 26 or newer. The app is not in the App Store yet, and it shows notifications only while it is open.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" asChild>
          <a href={IOS_GUIDE_URL} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" />
            Install guide
          </a>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={openInIosAppHref()} onClick={onOpen}>Open in app</a>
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
        <li>Tap <Share aria-hidden="true" className="inline h-3.5 w-3.5 align-text-bottom text-foreground" /> <span className="font-medium text-foreground">Share</span> in the browser.</li>
        <li>Choose <span className="font-medium text-foreground">Add to Home Screen</span>.</li>
        <li>Open UniHub from the Home Screen and sign in there.</li>
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">This web app can notify you while it is closed. It locks with a UniHub PIN and puts no contacts on the iPhone.</p>
    </div>
  );
}
