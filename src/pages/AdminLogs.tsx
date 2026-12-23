import { useAuth } from '@/contexts/useAuth';
import { can } from '@/lib/permissions';
import { PageBody } from '@/components/layout/PageShell';
import { PageTabs, useTab } from '@/components/settings/PageTabs';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { LogsActivity } from '@/components/security/LogsActivity';
import { LogsAppLog } from '@/components/security/LogsAppLog';
import { t } from '@/i18n';

const TABS = [['activity', t('Activity')], ['app', t('App log')]] as const;

// Admin › Logs: what people changed (the Activity log, when it is on) and
// what the server itself reports (the app log). Security events are on
// Admin › Security.
const AdminLogs = () => {
  const { user } = useAuth();
  const tab = useTab(TABS);
  return (
    <SettingsShell active="admin-logs" title={t('Logs')}>
      <PageBody width="wide">
        {!can(user, 'audit.read') ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p> : (
          <>
            <PageTabs label={t('Logs')} tabs={TABS} tab={tab} />
            {tab === 'activity' ? <LogsActivity /> : <LogsAppLog />}
          </>
        )}
      </PageBody>
    </SettingsShell>
  );
};

export default AdminLogs;
