import { MyGroups } from '@/components/organisation/MyGroups';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { PageBody } from '@/components/layout/PageShell';
import { t } from '@/i18n';

/** Your groups, as a page of its own for people who manage one (Settings panel and More). */
const MyGroupsPage = () => (
  <SettingsShell active="groups" title={t('Your groups')}>
    <PageBody width="reading"><MyGroups /></PageBody>
  </SettingsShell>
);

export default MyGroupsPage;
