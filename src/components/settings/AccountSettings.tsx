import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import type { User } from '@/contexts/auth-context';
import { useAuth } from '@/contexts/useAuth';
import { can } from '@/lib/permissions';
import { api } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { invalidateBookQueries } from '@/lib/address-books-api';
import { directoryApi, directoryQueryKeys } from '@/lib/directory-api';
import { usePolicies } from '@/hooks/use-policies';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { RulesList } from '@/components/policies/PolicyNoticeDialog';
import { MyGroups } from '@/components/organisation/MyGroups';
import { DirectoryEntryForm } from '@/components/settings/DirectoryEntryForm';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUserSettings } from '@/hooks/use-settings';
import type { UserSettingValues } from '@/lib/settings-api';
import { t } from '@/i18n';

const DEVICE_TIME_ZONE = '';
// Each language by its own name, never translated.
const LANGUAGES: { value: UserSettingValues['language']; label: string }[] = [
  // i18n-skip: each language by its own name
  { value: 'auto', label: t('Same as this device') }, { value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' },
];

/** Settings › Profile, "Language": saved at once; the page reloads in the new language once the server has it. */
function LanguageRow() {
  const { values, change, unavailable } = useUserSettings();
  return (
    <SettingsRow label={t('Language')} description={t('Pages, notifications and mails from UniHub.')} htmlFor="profile-language">
      <Select value={values.language} disabled={unavailable} onValueChange={value => change({ language: value as UserSettingValues['language'] })}>
        <SelectTrigger id="profile-language" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
        <SelectContent>
          {LANGUAGES.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </SettingsRow>
  );
}
const timeZones = (() => {
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
    return [...(intl.supportedValuesOf?.('timeZone') ?? [])].sort();
  } catch {
    return [];
  }
})();

/**
 * Settings → Profile, "Rules on this server": the data rules in force
 * for this person, always readable, the same words as the notice dialog.
 */
export function RulesOnThisServer() {
  const { user, isOffline } = useAuth();
  const { rules, loaded } = usePolicies();
  return (
    <SettingsSection title={t('Rules on this server')} description={t('Your administrator can set rules for everyone on this server and stricter ones for a group. These apply to you; you are told when you join and whenever one of them changes.')}>
      <SettingsBlock>
        {isOffline ? <p className="text-sm text-muted-foreground">{t('The rules need a connection.')}</p>
          : !loaded ? <p role="status" className="text-sm text-muted-foreground">{t('Loading the rules…')}</p>
          : <RulesList rules={rules} className="text-sm" />}
        {can(user, 'server.settings') && loaded && <p className="mt-3 text-xs text-muted-foreground">{t('You set these under Admin › Policies; they apply to you too.')}</p>}
      </SettingsBlock>
    </SettingsSection>
  );
}

/**
 * Settings → Profile, "Company directory": the phone, job title and
 * department colleagues see beside the account's name and email. It is
 * read and saved with Contacts off too.
 */
function DirectorySettings() {
  const { user, isOffline } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const queryKey = [...directoryQueryKeys.all, 'me'];
  const mine = useQuery({ queryKey, queryFn: ({ signal }) => directoryApi.mine(signal), enabled: !!user && !isOffline });
  const save = useSessionMutation({
    mutationFn: directoryApi.updateMine,
    onSuccess: answer => {
      client.setQueryData(queryKey, answer);
      // Company shows the entry too.
      void invalidateBookQueries(client);
      toast({ title: t('Directory entry saved') });
    },
    onError: (error: Error) => toast({ title: t('Could not save the directory entry'), description: error.message, variant: 'destructive' }),
  });
  return (
    <SettingsSection className="mt-10" title={t('Company directory')} description={t('What colleagues see about you in the Company address book, beside your name and email. Everyone with an account on this server can read it.')}>
      {isOffline ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('The directory entry needs a connection.')}</p></SettingsBlock>
        : mine.data ? <DirectoryEntryForm id="directory" entry={mine.data} pending={save.isPending} saveLabel={t('Save directory entry')} onSave={input => save.mutate(input)} />
        : mine.error ? <SettingsBlock><ErrorState title={t('Could not load your directory entry')} error={mine.error} onRetry={() => void mine.refetch()} retrying={mine.isFetching} /></SettingsBlock>
        : <SettingsBlock><LoadingState compact label={t('Loading your directory entry…')} /></SettingsBlock>}
    </SettingsSection>
  );
}

export default function AccountSettings() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [timezone, setTimezone] = useState(user?.timezone ?? DEVICE_TIME_ZONE);

  useEffect(() => {
    setFullName(user?.full_name || '');
    setTimezone(user?.timezone ?? DEVICE_TIME_ZONE);
  }, [user?.full_name, user?.timezone]);

  const save = useMutation({
    mutationFn: async () => {
      const response = await api.put<{ user: User }>('/auth/profile', { full_name: fullName.trim(), timezone: timezone === DEVICE_TIME_ZONE ? null : timezone });
      if (response.error) throw new Error(response.error);
      return response.data?.user;
    },
    onSuccess: updated => { if (updated) setUser(updated); toast({ title: t('Profile saved') }); },
    onError: (error: Error) => toast({ title: t('Could not save the profile'), description: error.message, variant: 'destructive' }),
  });

  const changed = fullName.trim() !== (user?.full_name || '') || timezone !== (user?.timezone ?? DEVICE_TIME_ZONE);
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (<>
    <form onSubmit={submit}>
      <SettingsSection title={t('Profile')}>
        <SettingsRow label={t('Email')}>
          <span className="text-sm">{user?.email}</span>
        </SettingsRow>
        <SettingsRow label={t('Name')} htmlFor="profile-name">
          <Input id="profile-name" className="w-full sm:w-64" value={fullName} onChange={event => setFullName(event.target.value)} autoComplete="name" />
        </SettingsRow>
        <SettingsRow label={t('Time zone')} description={t('Used for calendar and task dates and times.')} htmlFor="profile-timezone">
          <select id="profile-timezone" value={timezone} onChange={event => setTimezone(event.target.value)}
            className="h-10 w-full rounded-field bg-muted px-3 sm:w-64 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
            <option value={DEVICE_TIME_ZONE}>{t('Use this device\'s time zone')}</option>
            {/* A saved zone this browser does not list (such as UTC) still shows as chosen. */}
            {(timezone && !timeZones.includes(timezone) ? [timezone, ...timeZones] : timeZones).map(zone => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </SettingsRow>
        <LanguageRow />
        <SettingsBlock className="flex justify-end">
          <Button type="submit" disabled={!changed || save.isPending}>
            {save.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save profile')}
          </Button>
        </SettingsBlock>
      </SettingsSection>
    </form>
    <DirectorySettings />
    <RulesOnThisServer />
    <MyGroups />
  </>);
}
