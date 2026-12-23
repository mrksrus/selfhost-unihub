import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { can } from '@/lib/permissions';
import { useAuth } from '@/contexts/useAuth';
import { callsCheckQueryKey, checkCallsBetweenNetworks, defaultLanguageQueryKey, fetchDefaultLanguage, fetchSignupMode, fetchStorageOverview, saveDefaultLanguage, saveSignupMode, signupModeQueryKey, storageQueryKey, type SignupMode, type StorageUser } from '@/lib/admin-api';
import { t, type Language } from '@/i18n';
import { microsoftRegistrationQueryOptions, registrationWarning } from '@/lib/microsoft-api';
import { googleRegistrationQueryOptions, googleRegistrationWarning } from '@/lib/google-api';
import { SERVER_MAIL_FAILURES, serverMailQueryOptions } from '@/lib/server-mail-api';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LoadingState } from '@/components/ui/page-states';
import { useToast } from '@/hooks/use-toast';
import { KeyRound, Loader2 } from 'lucide-react';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ROW_LINK } from '@/components/admin/person-words';
import { ChatEncryptionCard } from '@/components/admin/ChatEncryptionCard';
import { cn } from '@/lib/utils';

const CALLS_PROXY_DOCS_URL = 'https://github.com/mrksrus/selfhost-unihub/blob/main/docs/UPGRADING.md#0351-calls-between-networks';
const CALLS_CHECK = {
  working: ['working', 'Calls that cannot connect directly go through UniHub\'s own web connection, encrypted on the two devices.'],
  blocked: ['blocked by the reverse proxy', 'The reverse proxy in front of UniHub does not pass WebSockets, so calls between networks connect only directly. Switch on WebSocket support in the reverse proxy.'],
  unknown: ['could not be checked', 'This browser could not complete UniHub\'s check. Load the page again to check once more; if it stays so, check that Chat is on for you.'],
  pending: ['checking…', 'This browser is checking whether the reverse proxy passes WebSockets.'],
} as const;

function formatBytes(value: number | null | undefined) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 ? size.toFixed(1) : size.toFixed(2)} ${units[unitIndex]}`;
}

function formatUserLabel(user: StorageUser) {
  if (user.full_name && user.email) return `${user.full_name} (${user.email})`;
  return user.email || user.full_name || user.user_id;
}

/** Server settings › Language: the installation's default (people choose their own in Settings › Profile). */
function DefaultLanguage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: defaultLanguageQueryKey, queryFn: ({ signal }) => fetchDefaultLanguage(signal) });
  const save = useMutation({
    mutationFn: saveDefaultLanguage,
    onSuccess: language => { queryClient.setQueryData(defaultLanguageQueryKey, language); toast({ title: t('Default language changed') }); },
    onError: (error: Error) => toast({ title: t('Could not change the default language'), description: error.message, variant: 'destructive' }),
  });
  return (
    <SettingsSection title={t('Language')}>
      <SettingsRow label={t('Default language')} htmlFor="default-language"
        description={t('For devices set to a language other than English or German, and for mails and notifications until the person has used UniHub. Each person can choose their own.')}>
        {!query.data ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" /> : (
          <Select value={query.data} onValueChange={language => save.mutate(language as Language)} disabled={save.isPending}>
            <SelectTrigger id="default-language" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {/* Each language by its own name, never translated. */}
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="de">Deutsch</SelectItem>
            </SelectContent>
          </Select>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

const AdminSettings = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: server, isLoading } = useQuery({
    queryKey: signupModeQueryKey,
    queryFn: ({ signal }) => fetchSignupMode(signal),
    enabled: can(user, 'server.settings'),
  });

  const signupMode = server?.mode ?? 'disabled';

  // From this browser, as a call's device would reach UniHub: the server cannot see its own reverse proxy.
  const callsCheck = useQuery({
    queryKey: callsCheckQueryKey,
    queryFn: checkCallsBetweenNetworks,
    enabled: can(user, 'server.settings'),
    retry: false,
  });
  const [callsState, callsWords] = CALLS_CHECK[callsCheck.isPending ? 'pending' : callsCheck.data ?? 'unknown'];

  const microsoft = useQuery({ ...microsoftRegistrationQueryOptions, enabled: can(user, 'server.settings') }).data;
  const microsoftWarning = registrationWarning(microsoft?.registration);
  const google = useQuery({ ...googleRegistrationQueryOptions, enabled: can(user, 'server.settings') }).data;
  const googleWarning = googleRegistrationWarning(google?.registration);
  const serverMail = useQuery({ ...serverMailQueryOptions, enabled: can(user, 'server.settings') }).data;

  const { data: storageOverview, isLoading: storageLoading } = useQuery({
    queryKey: storageQueryKey,
    queryFn: ({ signal }) => fetchStorageOverview(signal),
    enabled: can(user, 'storage.read'),
  });

  const updateSignupMode = useMutation({
    mutationFn: (mode: SignupMode) => saveSignupMode(mode),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: signupModeQueryKey });
      toast({ title: 'Signup settings updated' });
    },
    onError: (err: Error) => {
      toast({ title: 'Failed to update settings', description: err.message, variant: 'destructive' });
    },
  });

  const body = !can(user, 'server.settings') ? (
    <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
  ) : (
    <>
      <SettingsSection title="Sign-ups">
        <SettingsRow label="Who can create an account" htmlFor="signup-mode"
          description={signupMode === 'open' ? 'Anyone can sign up and use UniHub right away.'
            : signupMode === 'approval' ? 'Anyone can sign up, and an administrator activates them under People.'
            : 'Nobody can sign up. Existing accounts keep working.'}>
          {isLoading ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" /> : (
            <Select value={signupMode} onValueChange={mode => updateSignupMode.mutate(mode as SignupMode)} disabled={updateSignupMode.isPending}>
              <SelectTrigger id="signup-mode" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="open">Anyone</SelectItem>
                <SelectItem value="approval">Anyone, with approval</SelectItem>
                <SelectItem value="disabled">Nobody</SelectItem>
              </SelectContent>
            </Select>
          )}
        </SettingsRow>
      </SettingsSection>

      <DefaultLanguage />

      <SettingsSection title="Mail providers">
        <SettingsRow label="Microsoft 365" description={microsoftWarning ? <span className="text-warning">{microsoftWarning}</span>
          : !microsoft ? 'People connect a Microsoft 365 mailbox by signing in at Microsoft.'
          : microsoft.registration ? `Set up. ${microsoft.accounts} connected ${microsoft.accounts === 1 ? 'mailbox' : 'mailboxes'}.`
          : 'Not set up. People connect a Microsoft 365 mailbox by signing in at Microsoft once you enter an app registration.'}>
          <Button asChild variant="outline"><Link to="/admin/microsoft">{microsoft && !microsoft.registration ? 'Set up' : 'Open'}</Link></Button>
        </SettingsRow>
        <SettingsRow label="Google" description={googleWarning ? <span className="text-warning">{googleWarning}</span>
          : !google ? 'People connect a Gmail or Google Workspace mailbox by signing in at Google.'
          : google.registration ? `Set up. ${google.accounts} connected ${google.accounts === 1 ? 'mailbox' : 'mailboxes'}.`
          : 'Not set up. People connect a Gmail or Google Workspace mailbox by signing in at Google once you enter an OAuth client.'}>
          {/* Named apart from the row above: two links called "Open" side by side tell a screen reader nothing. */}
          <Button asChild variant="outline"><Link to="/admin/google" aria-label={google && !google.registration ? 'Set up Google' : 'Open Google'}>{google && !google.registration ? 'Set up' : 'Open'}</Link></Button>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Mail from UniHub">
        <SettingsRow label="Server mail" description={!serverMail ? 'The mail server UniHub itself sends from: setup links and password reset links.'
          : !serverMail.settings ? 'Not set up. Setup links are copied and sent by hand, and nobody can reset a password by email.'
          : serverMail.settings.last_failure ? <span className="text-warning">The last mail was not sent. {SERVER_MAIL_FAILURES[serverMail.settings.last_failure.reason]}</span>
          : `Set up. UniHub sends as ${serverMail.settings.from_address}.`}>
          <Button asChild variant="outline"><Link to="/admin/server-mail">{serverMail && !serverMail.settings && can(user, 'admins.manage') ? 'Set up' : 'Open'}</Link></Button>
        </SettingsRow>
      </SettingsSection>

      {can(user, 'users.manage') && <SettingsSection title="Mail security">
        <SettingsRow label="S/MIME certificates" description="The certificates mail accounts sign with, and the issuers this server trusts.">
          <Button asChild variant="outline"><Link to="/admin/smime">Open</Link></Button>
        </SettingsRow>
      </SettingsSection>}

      <SettingsSection title="Calls">
        <SettingsRow label={`Calls between networks: ${callsState}`}
          description={<span className="block max-w-prose">{callsWords}{' '}
            <a href={CALLS_PROXY_DOCS_URL} target="_blank" rel="noopener noreferrer" className={cn(ROW_LINK, 'text-accent underline underline-offset-2')}>What the reverse proxy needs</a></span>} />
        {server?.callsRelayLeftover && <SettingsRow label="Relay for calls: removed"
          description={<span className="block max-w-prose">The relay for calls was removed in 0.36.0. The TURN_ variables in your configuration do nothing now. Remove them, and close ports 3478 and 49160 to 49200 on the router and firewall.</span>} />}
      </SettingsSection>

      <ChatEncryptionCard />

      <SettingsSection title="Storage">
        {storageLoading ? <SettingsBlock><LoadingState compact label="Scanning storage…" /></SettingsBlock>
          : !storageOverview ? <SettingsBlock><p className="text-sm text-muted-foreground">Storage overview is unavailable.</p></SettingsBlock>
          : (
            <>
              <SettingsBlock>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                  {[
                    ['Total', formatBytes(storageOverview.totals.bytes), `${storageOverview.totals.files} files`],
                    ['Users', String(storageOverview.totals.users), `${storageOverview.totals.active_users} active`],
                    ['Emails', String(storageOverview.totals.emails), `${storageOverview.totals.mail_accounts} accounts`],
                    ['Records', String(storageOverview.totals.contacts + storageOverview.totals.calendar_events), `${storageOverview.totals.contacts} contacts, ${storageOverview.totals.calendar_events} events and tasks`],
                  ].map(([label, value, detail]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{value}</dd>
                      <dd className="text-xs text-muted-foreground">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </SettingsBlock>
              {storageOverview.sections.map(section => (
                <SettingsRow key={section.key} label={section.label}
                  description={<>
                    {[`${section.files} files`, section.tracked_items !== undefined && `${section.tracked_items} tracked`, section.ready_items !== undefined && `${section.ready_items} ready`,
                      !!section.former_colleagues?.files && `${formatBytes(section.former_colleagues.bytes)} in ${section.former_colleagues.files} files from former colleagues`].filter(Boolean).join(', ')}
                    {(!section.path_exists || section.scan_error) && <span className="block text-destructive">{section.scan_error || 'The storage folder does not exist yet.'}</span>}
                  </>}>
                  <span className="text-sm font-medium tabular-nums">{formatBytes(section.bytes)}</span>
                </SettingsRow>
              ))}
            </>
          )}
      </SettingsSection>

      {storageOverview && (
        <SettingsSection title="Storage per person" description={`Last scanned ${new Date(storageOverview.generated_at).toLocaleString()}.`}>
          {(storageOverview.users || []).length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">No stored files yet.</p></SettingsBlock>
            : storageOverview.users.map(storageUser => {
              const share = storageOverview.totals.bytes > 0 ? Math.min(100, (storageUser.bytes / storageOverview.totals.bytes) * 100) : 0;
              const sections = storageUser.sections || {};
              return (
                <SettingsBlock key={storageUser.user_id} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-sm font-medium">
                      {formatUserLabel(storageUser)}
                      {storageUser.orphaned ? <span className="font-normal text-warning"> (no longer has an account)</span> : !storageUser.is_active ? <span className="font-normal text-muted-foreground"> (inactive)</span> : null}
                    </p>
                    <p className="shrink-0 text-sm tabular-nums">{formatBytes(storageUser.bytes)} <span className="text-muted-foreground">({share.toFixed(1)}%)</span></p>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${share}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Attachments {formatBytes(sections.mail_attachments?.bytes)}, raw mail {formatBytes(sections.mail_raw?.bytes)}, recordings {formatBytes(sections.recordings?.bytes)}, exports {formatBytes(sections.exports?.bytes)}, chat files {formatBytes(sections.chat_files?.bytes)}. {storageUser.files} files.
                  </p>
                </SettingsBlock>
              );
            })}
        </SettingsSection>
      )}

      <SettingsSection title="Deployment secrets">
        <SettingsBlock>
          <p className="flex gap-3 text-sm text-muted-foreground">
            <KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>UniHub checks only that JWT_SECRET and ENCRYPTION_KEY have at least 32 characters. Keep them long, random, unique and stored outside the app. Changing ENCRYPTION_KEY needs planning, because stored mail and calendar sign-ins depend on it.</span>
          </p>
        </SettingsBlock>
        {!!server?.shortKeys.length && <SettingsRow label={`${server.shortKeys.join(' and ')}: too short`}
          description={<span className="block max-w-prose text-warning">{server.shortKeys.join(' and ')} {server.shortKeys.length > 1 ? 'have' : 'has'} fewer than 32 characters and could be guessed. A new installation refuses such a key. Changing it can make stored passwords or old backups unreadable: read the upgrade notes for 0.40.11 first.</span>} />}
      </SettingsSection>

    </>
  );

  return (
    <SettingsShell active="admin-settings" title="Server settings">
      <PageBody width="reading">{body}</PageBody>
    </SettingsShell>
  );
};

export default AdminSettings;
