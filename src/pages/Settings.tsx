import { lazy, Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useModules } from '@/hooks/use-modules';
import { usePolicies } from '@/hooks/use-policies';
import { useAuth } from '@/contexts/useAuth';
import { useAiAccessShown } from '@/lib/ai-access-api';
import { useAppLock } from '@/hooks/use-app-lock';
import { LockScreen } from '@/components/app-lock/LockScreen';
import { AppLockRequiredPrompt } from '@/components/app-lock/AppLockRequiredPrompt';
import { LoadingState } from '@/components/ui/page-states';
import { PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { SettingsPanel, SettingsShell } from '@/components/settings/SettingsPanel';
import { SETTINGS_SECTIONS, settingsSectionFrom } from '@/components/settings/settings-sections';
import { BIN_MODULES } from '@/components/settings/settings-values';
import CalendarSettings from '@/components/settings/CalendarSettings';
import AppearanceSettings from '@/components/settings/AppearanceSettings';
import AccountSettings from '@/components/settings/AccountSettings';
import SecuritySettings from '@/components/settings/SecuritySettings';
import AiAccessSettings from '@/components/settings/AiAccessSettings';
import AppLockSettings from '@/components/settings/AppLockSettings';
import NotificationSettings from '@/components/pwa/NotificationSettings';
import { NotificationChoices } from '@/components/settings/NotificationChoices';
import OfflineSettings from '@/components/offline/OfflineSettings';
import InstallSettings from '@/components/pwa/InstallSettings';
import ModuleSettings from '@/components/settings/ModuleSettings';
import MailSettings from '@/components/settings/MailSettings';
import MailRuleSettings from '@/components/settings/MailRuleSettings';
import ChatSettings from '@/components/settings/ChatSettings';
import DeleteDataSettings from '@/components/settings/DeleteDataSettings';
import BinSettings from '@/components/settings/BinSettings';
import { t } from '@/i18n';

const ExportSettings = lazy(() => import('@/components/settings/ExportSettings'));

// This device first, then what is announced per account and calendar.
function NotificationsSection() {
  return <><NotificationSettings /><NotificationChoices /></>;
}

// Reading without a connection, and the app that does it best.
function OfflineSection() {
  return <><OfflineSettings /><InstallSettings /></>;
}

const SECTION_VIEWS = {
  appearance: AppearanceSettings,
  account: AccountSettings,
  security: SecuritySettings,
  'ai-access': AiAccessSettings,
  'app-lock': AppLockSettings,
  notifications: NotificationsSection,
  offline: OfflineSection,
  pages: ModuleSettings,
  mail: MailSettings,
  'mail-rules': MailRuleSettings,
  chat: ChatSettings,
  calendar: CalendarSettings,
  bin: BinSettings,
  delete: DeleteDataSettings,
} as const;

const Settings = () => {
  const [params] = useSearchParams();
  const { isEnabled } = useModules();
  const { user } = useAuth();
  const ai = useAiAccessShown(usePolicies().policies, user);
  const lock = useAppLock();
  const phone = useMediaQuery(PHONE_QUERY);
  // On a phone the list is the page and a section opens from it; wide windows show the list beside the section and start on Profile.
  const section = settingsSectionFrom(params, id => {
    const module = SETTINGS_SECTIONS.find(entry => entry.id === id)?.module;
    return (!module || isEnabled(module)) && (id !== 'ai-access' || ai);
  }) ?? (phone ? null : 'account');
  const entry = SETTINGS_SECTIONS.find(entry => entry.id === section);
  const label = entry?.label ?? t('Settings');
  // A section of a locked module asks for the unlock in place; Export my
  // data and Delete data reach every module, so they ask while any lock is
  // on, and the Bin while a module it holds items of is locked.
  const reachesEverything = section === 'export' || section === 'delete';
  const lockedArea = entry?.module && lock.locked(entry.module) ? entry.module
    : reachesEverything && (lock.status === 'locked' || lock.status === 'setup') ? 'app'
      : section === 'bin' && BIN_MODULES.some(moduleId => lock.locked(moduleId)) ? 'app' : null;

  // Export jobs keep polling while the page is open, so the section stays
  // mounted (hidden) once visited instead of restarting on every visit. A
  // relock hides it and pauses the polling until the unlock.
  const [exportVisited, setExportVisited] = useState(section === 'export' && !lockedArea);
  useEffect(() => { if (section === 'export' && !lockedArea) setExportVisited(true); }, [section, lockedArea]);
  const exportShown = section === 'export' && !lockedArea;

  const View = !section || section === 'export' || lockedArea ? null : SECTION_VIEWS[section];

  if (!section) return (
    <PageShell>
      <PageHeader title={t('Settings')} />
      <PageBody width="reading"><SettingsPanel page /></PageBody>
    </PageShell>
  );
  return (
    <SettingsShell active={section} title={label}>
      <PageBody width="reading">
        {lockedArea && (lock.status === 'setup'
          ? <AppLockRequiredPrompt area={lockedArea} variant="inline" />
          : <LockScreen area={lockedArea} variant="inline" title={lockedArea === 'app' ? t('Unlock to continue') : undefined}
              description={lockedArea === 'app' ? t('{label} reaches what the app lock protects.', { label }) : undefined} />)}
        {View && <View />}
        {exportVisited && (
          <div hidden={!exportShown}>
            <Suspense fallback={<LoadingState compact label={t('Loading Export my data…')} />}>
              <ExportSettings active={exportShown} />
            </Suspense>
          </div>
        )}
      </PageBody>
    </SettingsShell>
  );
};

export default Settings;
