import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { AndroidInstallSteps } from '@/components/pwa/AndroidInstallSteps';
import { HomeScreenSteps, IosAppSteps } from '@/components/pwa/IosInstallSteps';
import IphoneContactsSettings from '@/components/pwa/IphoneContactsSettings';
import {
  installWebApp, isStandaloneDisplay, markInstalled, remindLater, useAndroidAppUpdate, useServerVersion, useWebInstallAvailable,
} from '@/lib/install-prompt';
import { t } from '@/i18n';
import { formatDate, formatBytes } from '@/i18n/format';
import { androidApp, appInstall, canInstallAndroidApp, canInstallIosApp, changeAppServer, downloadFromServer, iosApp, iosAppAsBrowser } from '@/lib/platform';

/** The apps for this server: the Android app, the iPhone app and the web app, or, inside an app, its version and server. */
export default function InstallSettings() {
  const app = androidApp();
  if (app) return <AndroidAppSettings versionName={app.versionName} />;
  const iphone = iosApp();
  if (iphone) return iosAppAsBrowser() ? <IosAppAsBrowser version={iphone.version} /> : <><IosAppSettings version={iphone.version} /><IphoneContactsSettings /></>;
  if (canInstallIosApp()) return <IphoneInstallOffers />;
  return <InstallOffers />;
}

/** In the iPhone app: its version and server, and in whole sentences what this install can and cannot do. */
function IosAppSettings({ version }: { version: string }) {
  const install = useQuery({ queryKey: ['app-install'], queryFn: appInstall, staleTime: Infinity }).data;
  const expires = install?.expires ? formatDate(new Date(install.expires), { dateStyle: 'long' }) : null;
  // An install signed by the person's own Apple ID runs out; the App Store's does not.
  const sideloaded = install?.channel === 'sideload' || install?.channel === 'full';
  return (
    <SettingsSection title={t('App')}>
      <SettingsRow label={t('iPhone app')} description={t('Version {versionName}, connected to {host}.', { versionName: version, host: window.location.host })}>
        <Button size="sm" variant="outline" onClick={changeAppServer}>{t('Change server')}</Button>
      </SettingsRow>
      <SettingsRow label={t('This install')} description={<>
        <span className="block">{t('Notifications appear and calls ring only while UniHub is open.')}</span>
        {install && <span className="block">{install.widgets ? t('Calendar and ToDo widgets can be added from the iPhone’s Home Screen.') : t('This install has no widgets.')}</span>}
        {sideloaded && <span className="block">{expires ? t('This install expires on {expires}.', { expires }) : t('An install made with a free Apple ID expires after 7 days.')} {t('Refresh it with Sideloadly before then.')}</span>}
      </>} />
    </SettingsSection>
  );
}

/** The iPhone app showing the page as a browser would: nothing here can reach it, so there is nothing to press. */
function IosAppAsBrowser({ version }: { version: string }) {
  return (
    <SettingsSection title={t('App')}>
      <SettingsRow label={t('iPhone app')} description={t('Version {versionName}, connected to {host}. The app connected before this server was updated and shows UniHub as a browser would. Close the app and open it again to use everything it offers.', { versionName: version, host: window.location.host })} />
    </SettingsSection>
  );
}

/** In a browser on an iPhone: the iPhone app, and the web app the browser's own menu adds to the Home Screen. */
function IphoneInstallOffers() {
  return (
    <SettingsSection title={t('Install')}>
      <SettingsRow label={t('iPhone app')} description={t('Locks with Face ID and puts your UniHub contacts on this iPhone.')} />
      <SettingsBlock className="pt-0"><IosAppSteps onOpen={() => markInstalled()} /></SettingsBlock>
      {!isStandaloneDisplay() && <>
        <SettingsRow label={t('Web app on the Home Screen')} description={t('Adds UniHub to this iPhone like an app, without a computer.')} />
        <SettingsBlock className="pt-0"><HomeScreenSteps /></SettingsBlock>
      </>}
    </SettingsSection>
  );
}

function AndroidAppSettings({ versionName }: { versionName: string }) {
  const update = useAndroidAppUpdate();
  return (
    <SettingsSection title={t('App')}>
      <SettingsRow label={t('Android app')} description={t('Version {versionName}, connected to {host}.', { versionName, host: window.location.host })}>
        {update && (
          <Button size="sm" onClick={() => downloadFromServer(update.url, 'unihub.apk')}>
            {t('Update to {versionName}', { versionName: update.versionName })}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={changeAppServer}>{t('Change server')}</Button>
      </SettingsRow>
    </SettingsSection>
  );
}

function InstallOffers() {
  const download = useServerVersion().data?.android ?? null;
  const webAvailable = useWebInstallAvailable();
  const [steps, setSteps] = useState(false);
  const onPhone = canInstallAndroidApp();
  if (!download && !webAvailable) return null;

  return (
    <SettingsSection title={t('Install')}>
      {download && (
        <SettingsRow
          label={t('Android app')}
          description={onPhone
            ? t('Version {versionName}, {size}.', { versionName: download.versionName, size: formatBytes(download.size) })
            : t('For Android phones. Open UniHub in the phone’s browser to install it there.')}
        >
          {onPhone
            ? !steps && <Button size="sm" onClick={() => setSteps(true)}>{t('Get the app')}</Button>
            : <Button size="sm" variant="outline" asChild><a href={download.url} download="unihub.apk">{t('Download')}</a></Button>}
        </SettingsRow>
      )}
      {download && steps && (
        <SettingsBlock>
          <AndroidInstallSteps download={download} onDownload={() => markInstalled()} />
        </SettingsBlock>
      )}
      {webAvailable && (
        <SettingsRow label={t('Web app')} description={t('Adds UniHub to this device like an app.')}>
          <Button size="sm" variant="outline" onClick={() => void installWebApp().catch(() => remindLater())}>{t('Install')}</Button>
        </SettingsRow>
      )}
    </SettingsSection>
  );
}
