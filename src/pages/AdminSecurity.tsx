import { useAuth } from '@/contexts/useAuth';
import { can } from '@/lib/permissions';
import { PageBody } from '@/components/layout/PageShell';
import { PageTabs, useTab } from '@/components/settings/PageTabs';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SecurityChecks } from '@/components/security/SecurityChecks';
import { SecurityEvents } from '@/components/security/SecurityEvents';
import { SecurityNetworks } from '@/components/security/SecurityNetworks';
import { SecurityReview } from '@/components/security/SecurityReview';

const TABS = [['review', 'Review'], ['events', 'Events'], ['networks', 'Networks'], ['checks', 'Checks']] as const;

// Admin › Security: what the checks flagged, the security events, where
// people sign in from, and the checks themselves. Open to whoever reads the
// security log; each decision and setting asks the server for its own right.
const AdminSecurity = () => {
  const { user } = useAuth();
  const tab = useTab(TABS);
  return (
    <SettingsShell active="admin-security" title="Security">
      <PageBody width="wide">
        {!can(user, 'audit.read') ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p> : (
          <>
            <PageTabs label="Security" tabs={TABS} tab={tab} />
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
