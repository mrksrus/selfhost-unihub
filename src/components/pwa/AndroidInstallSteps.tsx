import { Download, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type AndroidDownload } from '@/lib/install-prompt';
import { openInAndroidAppHref } from '@/lib/platform';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';
import { formatBytes } from '@/i18n/format';

/** Download the Android app from this server and connect it, in three short steps. */
export function AndroidInstallSteps({ download, onDownload }: { download: AndroidDownload; onDownload?: () => void }) {
  return (
    <div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>{t('Download and open the file.')}</li>
        <li>{t('If asked, allow your browser to install apps.')}</li>
        <li>{rich('Come back and tap <b>Open in app</b>.', { b: text => <span className="font-medium text-foreground">{text}</span> })}</li>
      </ol>
      <p className="mt-1 text-xs text-muted-foreground">{t('Needs Android 10 or newer.')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" asChild>
          <a href={download.url} download="unihub.apk" onClick={onDownload}>
            <Download className="h-4 w-4" />
            {t('Download · {size}', { size: formatBytes(download.size) })}
          </a>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={openInAndroidAppHref(download.url)}>
            <ExternalLink className="h-4 w-4" />
            {t('Open in app')}
          </a>
        </Button>
      </div>
    </div>
  );
}
