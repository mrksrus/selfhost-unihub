import { useAuth } from '@/contexts/useAuth';
import { can } from '@/lib/permissions';
import { PageBody } from '@/components/layout/PageShell';
import { PageTabs, useTab } from '@/components/settings/PageTabs';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SecurityChecks } from '@/components/security/SecurityChecks';
import { SecurityEvents } from '@/components/security/SecurityEvents';
import { SecurityNetworks } from '@/components/security/SecurityNetworks';
import { SecurityReview } from '@/components/security/SecurityReview';
import { t } from '@/i18n';

const TABS = [['review', t('Review')], ['events', t('Events')], ['networks', t('Networks')], ['checks', t('Checks')]] as const;

// Admin › Security: what the checks flagged, the security events, where
// people sign in from, and the checks themselves. Open to whoever reads the
// security log; each decision and setting asks the server for its own right.
const AdminSecurity = () => {
  const { user } = useAuth();
  const tab = useTab(TABS);
  return (
    <SettingsShell active="admin-security" title={t('Security')}>
      <PageBody width="wide">
        {!can(user, 'audit.read') ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p> : (
          <>
            <PageTabs label={t('Security')} tabs={TABS} tab={tab} />
            {tab === 'review' && <SecurityReview />}
            {tab === 'events' && <SecurityEvents />}
            {tab === 'networks' && <SecurityNetworks />}
            {tab === 'checks' && <SecurityChecks />}
          </>
        )}
      </PageBody>
    </SettingsShell>
  );
};

export default AdminSecurity;
