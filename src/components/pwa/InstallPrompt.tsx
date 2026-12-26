import { useEffect, useRef, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AndroidInstallSteps } from '@/components/pwa/AndroidInstallSteps';
import { HomeScreenSteps, IosAppSteps } from '@/components/pwa/IosInstallSteps';
import {
  DECLINED_KEY, installPromptAllowed, installWebApp, isStandaloneDisplay, markInstalled, remindLater,
  useAndroidDownload, useWebInstallAvailable, write,
} from '@/lib/install-prompt';
import { t } from '@/i18n';
import { androidApp, canInstallIosApp, iosApp } from '@/lib/platform';

/**
 * Offers to install UniHub: the web app where the browser supports it, and on
 * Android phones the Android app this server carries. Choosing the Android app
 * shows its download with three short steps. An iPhone's browser has no
 * install dialog: it gets the iPhone app and the Home Screen steps.
 */
// The card mounts again when the session loads or the account changes: an offer on show is not held back by its own once-a-day wait.
let offered = false;

const InstallPrompt = () => {
  const webAvailable = useWebInstallAvailable();
  const android = useAndroidDownload();
  const iphone = canInstallIosApp();
  const [view, setView] = useState<'hidden' | 'offer' | 'android' | 'iphone' | 'home-screen'>('hidden');
  const decided = useRef(false);

  useEffect(() => {
    if (decided.current || (!webAvailable && !android && !iphone)) return;
    decided.current = true;
    if (androidApp() || iosApp() || isStandaloneDisplay() || (!offered && !installPromptAllowed())) return;
    // Ignoring the card also waits a day before showing it again.
    remindLater();
    offered = true;
    setView('offer');
  }, [webAvailable, android, iphone]);

  const close = () => { offered = false; setView('hidden'); };
  const handleWeb = () => {
    close();
    void installWebApp().catch(() => remindLater());
  };
  const handleLater = () => {
    remindLater();
    close();
  };
  const handleNo = () => {
    write(DECLINED_KEY, 'true');
    close();
  };

  if (view === 'hidden' || (view === 'offer' && !webAvailable && !android && !iphone)) return null;
  const steps = view === 'android' && android ? { title: t('Android app'), body: <AndroidInstallSteps download={android} onDownload={() => { offered = false; markInstalled(); }} /> }
    : view === 'iphone' ? { title: t('iPhone app'), body: <IosAppSteps onOpen={() => { offered = false; markInstalled(); }} /> }
    : view === 'home-screen' ? { title: t('Add to Home Screen'), body: <HomeScreenSteps /> } : null;

  return (
    <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-4 right-4 z-50 md:bottom-5 md:left-auto md:right-5 md:w-[360px]">
      <div className="rounded-row bg-popover p-3 shadow-lg">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
            {steps ? <Smartphone className="h-4 w-4" /> : <Download className="h-4 w-4" />}
          </div>
          {steps ? (
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-card-foreground">{steps.title}</p>
                <Button size="icon-xs" variant="ghost" className="-mr-1 -mt-1" onClick={close} aria-label={t('Close')}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="mt-1">{steps.body}</div>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-card-foreground">{t('Install UniHub')}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {iphone ? t('Use it like an app on this iPhone.') : android ? t('Use it like an app on this phone.') : t('Add it to this device for quicker access.')}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {android && (
                  <Button size="sm" onClick={() => setView('android')}>
                    <Smartphone className="h-4 w-4" />
                    {t('Android app')}
                  </Button>
                )}
                {iphone && (
                  <>
                    <Button size="sm" onClick={() => setView('iphone')}>
                      <Smartphone className="h-4 w-4" />
                      {t('iPhone app')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setView('home-screen')}>{t('Home Screen')}</Button>
                  </>
                )}
                {webAvailable && (
                  <Button size="sm" variant={android ? 'outline' : 'default'} onClick={handleWeb}>
                    <Download className="h-4 w-4" />
                    {android ? t('Web app') : t('Install')}
                  </Button>
                )}
                <Button size="sm" variant={iphone || (android && webAvailable) ? 'ghost' : 'outline'} onClick={handleLater}>
                  {t('Later')}
                </Button>
                <Button size="sm" variant="ghost" onClick={handleNo}>
                  {t('No')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default InstallPrompt;
