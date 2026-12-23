import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { AndroidInstallSteps } from '@/components/pwa/AndroidInstallSteps';
import {
  formatSize, installWebApp, markInstalled, remindLater, useAndroidAppUpdate, useServerVersion, useWebInstallAvailable,
} from '@/lib/install-prompt';
import { androidApp, canInstallAndroidApp, changeAppServer, downloadFromServer } from '@/lib/platform';
import { t } from '@/i18n';

/** The apps for this server: the Android app and the web app, or, inside the app, its version and server. */
export default function InstallSettings() {
  const app = androidApp();
  if (app) return <AndroidAppSettings versionName={app.versionName} />;
  return <InstallOffers />;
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
            ? t('Version {versionName}, {size}.', { versionName: download.versionName, size: formatSize(download.size) })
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
