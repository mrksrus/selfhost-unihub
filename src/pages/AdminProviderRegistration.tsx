import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { copyText } from '@/lib/platform';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import {
  MICROSOFT_SETUP_GUIDE_URL, microsoftRegistrationQueryOptions, registrationWarning, removeMicrosoftRegistration, saveMicrosoftRegistration, secretDaysLeft,
  testMicrosoftRegistration, type MicrosoftAudience, type MicrosoftRegistration, type MicrosoftTestResponse,
} from '@/lib/microsoft-api';
import {
  GOOGLE_SETUP_GUIDE_URL, googleRegistrationQueryOptions, googleRegistrationWarning, removeGoogleRegistration, saveGoogleRegistration,
  type GoogleRegistration, type GoogleRegistrationResponse,
} from '@/lib/google-api';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@/lib/sign-in-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { ROW_LINK, formatDay } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';
import { t, tc, tn } from '@/i18n';
import { HelpLink } from '@/help/HelpLink';

// Server › Microsoft 365 and Server › Google: the registration people sign in
// through at that provider, one page with each provider's own fields. The
// secret is write-only; saving and removing ask for the administrator's
// password, and a change that makes every connected mailbox sign in again
// names their number first.

// What both providers' registrations hold, and what only Microsoft's has.
type Stored = GoogleRegistration & Partial<Pick<MicrosoftRegistration, 'tenant_id' | 'audience' | 'secret_expires_on'>>;
type Data = Omit<GoogleRegistrationResponse, 'registration'> & { registration: Stored | null };

const PAGES = {
  microsoft: {
    name: 'Microsoft 365', guide: MICROSOFT_SETUP_GUIDE_URL, // i18n-skip: a product name
    intro: t('People connect a Microsoft 365 mailbox and its calendar by signing in at Microsoft. For that, UniHub needs an app registration in your organisation\'s Microsoft Entra admin center.'),
    redirect: t('Enter it at Microsoft as the registration\'s redirect URI, platform “Web”. Microsoft sends people back to exactly this address.'),
    noAddress: t('Microsoft only sends people back to an HTTPS address. Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) to set this up; until then nothing can be saved.'),
    section: t('App registration'), copied: t('Copied from the registration at {at}. Saving asks for your password.', { at: SIGN_IN_PROVIDERS.microsoft.name }), clientId: t('Application (client) ID'), clientIdHint: t('On the registration\'s Overview.'),
    secretHint: t('The secret\'s Value, not its ID. Microsoft shows it only once.'),
  },
  google: {
    name: 'Google', guide: GOOGLE_SETUP_GUIDE_URL, // i18n-skip: a product name
    intro: t('People connect a Gmail or Google Workspace mailbox and its calendars by signing in at Google. For that, UniHub needs an OAuth client of your own at Google.'),
    redirect: t('Enter it at Google as an “Authorized redirect URI” of the client, type “Web application”. Google sends people back to exactly this address.'),
    noAddress: t('Google only sends people back to an HTTPS address under a domain name, not to an IP address or a name without a dot. Open UniHub at such an address, one of its allowed addresses (ALLOWED_ORIGINS), to set this up; until then nothing can be saved.'),
    section: t('OAuth client'), copied: t('Copied from the client at {at}. Saving asks for your password.', { at: SIGN_IN_PROVIDERS.google.name }), clientId: t('Client ID'), clientIdHint: t('It ends in .apps.googleusercontent.com.'),
    secretHint: t('Google shows it only once, when the client is created.'),
  },
} as const;

// The kind of app chosen at Google decides who can connect; UniHub cannot widen or narrow it.
const GOOGLE_KINDS: [kind: string, means: string, avoid?: boolean][] = [
  [t('Internal'), t('For a Google Workspace organisation. Everyone in it can connect, without a warning from Google.')],
  [t('External, in production'), t('For private Google accounts. Each person passes Google\'s warning “Google hasn\'t verified this app” once; Google allows 100 people at most.')],
  [t('Personal'), t('For a server with one person. Only the Google account that created the client can connect.')],
  [t('External, in testing'), t('Do not use it: Google ends every sign-in after 7 days.'), true],
];

const AUDIENCES: [MicrosoftAudience, string][] = [
  ['organisation', t('This organisation only')],
  ['organisations', t('Any organisation')],
  ['any', t('Any organisation and private Microsoft accounts')],
];

function Registration({ provider, data }: { provider: SignInProvider; data: Data }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const microsoft = provider === 'microsoft';
  const page = PAGES[provider];
  const { name: at, note } = SIGN_IN_PROVIDERS[provider];
  const stored = data.registration;
  // The fields start from what the server holds and stay the administrator's own until they save.
  const [form, setForm] = useState({ client_id: stored?.client_id ?? '', tenant_id: stored?.tenant_id ?? '', secret: '', secret_expires_on: stored?.secret_expires_on ?? '',
    audience: stored?.audience ?? 'organisation' as MicrosoftAudience,
    redirect_origin: [window.location.origin, stored?.redirect_origin].find(origin => origin && data.origins.includes(origin)) ?? data.origins[0] ?? '' });
  const set = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));
  const [asking, setAsking] = useState<'save' | 'remove' | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [tested, setTested] = useState<MicrosoftTestResponse | null>(null);

  const redirectUri = form.redirect_origin ? `${form.redirect_origin}/api/oauth/${provider}/callback` : null;
  const changed = !stored || form.secret !== '' || (microsoft ? ['client_id', 'tenant_id', 'audience', 'redirect_origin'] as const : ['client_id', 'redirect_origin'] as const).some(field => form[field].trim() !== stored[field])
    || form.secret_expires_on !== (stored.secret_expires_on ?? '');
  const complete = !!form.client_id.trim() && (!microsoft || !!form.tenant_id.trim()) && !!form.redirect_origin && (!!form.secret || !!stored?.has_secret);
  // Another client ID, or none: the tokens of every connected mailbox stop working.
  const signInAgain = !!stored && data.accounts > 0 && (asking === 'remove' || form.client_id.trim() !== stored.client_id);
  const settled = (title: string) => { setAsking(null); setTested(null); void client.invalidateQueries({ queryKey: ['admin', provider] }); toast({ title }); };
  const refused = (title: string) => (error: Error) => {
    // The number of mailboxes changed meanwhile: the dialog names the new one.
    void client.invalidateQueries({ queryKey: ['admin', provider] });
    toast({ title, description: error.message, variant: 'destructive' });
  };
  const save = useSecretMutation({
    mutationFn: (password: string) => {
      const input = { client_id: form.client_id.trim(), redirect_origin: form.redirect_origin, secret: form.secret || undefined, current_password: password, ...(signInAgain ? { confirm_accounts: data.accounts } : {}) };
      return microsoft ? saveMicrosoftRegistration({ ...input, tenant_id: form.tenant_id.trim(), audience: form.audience, secret_expires_on: form.secret_expires_on || null }) : saveGoogleRegistration(input);
    },
    onSuccess: () => settled(t('{name} registration saved', { name: page.name })),
    onError: refused(t('Could not save the registration')),
  });
  const remove = useSecretMutation({
    mutationFn: (password: string) => (microsoft ? removeMicrosoftRegistration : removeGoogleRegistration)({ current_password: password, ...(data.accounts ? { confirm_accounts: data.accounts } : {}) }),
    onSuccess: () => settled(t('{name} registration removed', { name: page.name })),
    onError: refused(t('Could not remove the registration')),
  });
  const test = useMutation({
    mutationFn: testMicrosoftRegistration,
    onSuccess: setTested,
    onError: (error: Error) => toast({ title: t('Could not run the test'), description: error.message, variant: 'destructive' }),
  });
  const days = stored && microsoft ? secretDaysLeft({ secret_expires_on: stored.secret_expires_on ?? null }) : null;
  const warning = microsoft ? registrationWarning(stored as MicrosoftRegistration | null) : googleRegistrationWarning(stored);
  const mono = 'w-full font-mono text-xs sm:w-80';

  return (
    <>
      <p className={cn('max-w-prose text-sm text-muted-foreground', note ? 'mb-2' : 'mb-8')}>
        {page.intro}{' '}
        <a href={page.guide} target="_blank" rel="noopener noreferrer" className={cn(ROW_LINK, 'text-accent underline underline-offset-2')}>{t('The steps at {at}', { at })}</a>
      </p>
      {note && <p className="mb-8 max-w-prose text-sm text-muted-foreground">{note}</p>}

      {!microsoft && <SettingsSection title={t('Who can connect')}
        description={t('Every person on this server may connect a Google account. Which accounts Google lets in is decided by the kind of app you choose there when you create the client.')}>
        {GOOGLE_KINDS.map(([kind, means, avoid]) => <SettingsRow key={kind} label={kind} description={avoid ? <span className="text-warning">{means}</span> : means} />)}
      </SettingsSection>}

      <SettingsSection title={t('Redirect address')} description={page.redirect}>
        {redirectUri ? (
          <SettingsBlock className="space-y-2">
            <div className="flex items-stretch gap-2">
              {/* Whole on a phone too, and selected whole by one press, so it can be copied by hand where the clipboard is refused. */}
              <p aria-label={t('Address to enter at {at}', { at })} className="flex min-h-10 min-w-0 flex-1 select-all items-center break-all rounded-field bg-muted px-3 py-2 font-mono text-xs">{redirectUri}</p>
              <Button type="button" variant="outline" onClick={() => void copyText(redirectUri).then(setCopied)}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? t('Copied') : t('Copy')}
              </Button>
            </div>
            <p role="status" className="text-sm text-destructive empty:hidden">{copied === false ? t('Could not copy. Select the address and copy it by hand.') : ''}</p>
            {stored && !data.origins.includes(stored.redirect_origin) && <p className="text-sm text-warning">
              {t('The saved address, {address}, is no longer one of this server\'s. Save to use the address above, and change the redirect URI at {at} with it. Connected mailboxes are not affected.', { address: stored.redirect_origin, at })}
            </p>}
          </SettingsBlock>
        ) : (
          <SettingsBlock><p className="text-sm text-warning">{page.noAddress}</p></SettingsBlock>
        )}
        {data.origins.length > 1 && (
          <SettingsRow label={t('UniHub\'s address')} htmlFor={`${id}-origin`} description={t('The address people open UniHub at. Sign-ins run on it.')}>
            <Select value={form.redirect_origin} onValueChange={redirect_origin => { set({ redirect_origin }); setCopied(null); }}>
              <SelectTrigger id={`${id}-origin`} className={mono}><SelectValue /></SelectTrigger>
              <SelectContent>{data.origins.map(origin => <SelectItem key={origin} value={origin}>{origin}</SelectItem>)}</SelectContent>
            </Select>
          </SettingsRow>
        )}
      </SettingsSection>

      <SettingsSection title={page.section} description={page.copied}>
        {/* Google's client ID is about 70 characters: under its label it shows whole. */}
        <SettingsRow label={page.clientId} htmlFor={`${id}-client`} stack={!microsoft}
          description={stored && data.accounts > 0 ? tn('Another client ID makes the {count} connected mailbox sign in again.', 'Another client ID makes the {count} connected mailboxes sign in again.', data.accounts) : page.clientIdHint}>
          <Input id={`${id}-client`} className={microsoft ? mono : 'w-full font-mono text-xs'} autoComplete="off" spellCheck={false} value={form.client_id} onChange={event => set({ client_id: event.target.value })} />
        </SettingsRow>
        {microsoft && <SettingsRow label={t('Directory (tenant) ID')} htmlFor={`${id}-tenant`} description={t('On the registration\'s Overview.')}>
          <Input id={`${id}-tenant`} className={mono} autoComplete="off" spellCheck={false} value={form.tenant_id} onChange={event => set({ tenant_id: event.target.value })} />
        </SettingsRow>}
        <SettingsRow label={t('Client secret')} htmlFor={`${id}-secret`}
          description={stored?.has_secret ? t('Saved. It is never shown again; leave the field empty to keep it.') : page.secretHint}>
          <Input id={`${id}-secret`} type="password" className={mono} autoComplete="off" placeholder={stored?.has_secret ? t('Saved') : undefined}
            value={form.secret} onChange={event => set({ secret: event.target.value })} />
        </SettingsRow>
        {microsoft && <SettingsRow label={t('Secret expires on')} htmlFor={`${id}-expires`} description={t('The date beside the secret at Microsoft. UniHub cannot read it there, and tells administrators 30 and 7 days before.')}>
          <Input id={`${id}-expires`} type="date" className="w-full sm:w-44" value={form.secret_expires_on} onChange={event => set({ secret_expires_on: event.target.value })} />
        </SettingsRow>}
        {microsoft && <SettingsRow label={t('Who may sign in')} htmlFor={`${id}-audience`} description={t('Must equal “Supported account types” of the registration at Microsoft.')}>
          <Select value={form.audience} onValueChange={audience => set({ audience: audience as MicrosoftAudience })}>
            <SelectTrigger id={`${id}-audience`} className="w-full sm:w-80"><SelectValue /></SelectTrigger>
            <SelectContent>{AUDIENCES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>}
        <SettingsBlock className="flex justify-end">
          <Button onClick={() => setAsking('save')} disabled={!changed || !complete}>{stored ? t('Save changes…') : t('Save…')}</Button>
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title={t('Status')}>
        {/* Google has no request that proves a secret without a person: the first sign-in is the test. */}
        {!microsoft && <SettingsRow label={t('Test')} description={stored ? t('Connect your own mailbox to test: Mail, Add mail account, “Gmail (sign in with Google)”.') : t('Save the registration first, then connect your own mailbox to test.')} />}
        {microsoft && <SettingsRow label={t('Test')} description={tested
          ? <span role="status" className={tested.result === 'ok' ? 'text-success' : 'text-destructive'}>{tested.message}</span>
          : !stored ? t('Save the registration first.')
          : t('Asks Microsoft for an app token with the saved client ID, secret and tenant ID. The redirect address is proven by the first sign-in.')}>
          <Button variant="outline" onClick={() => test.mutate()} disabled={!stored || changed || test.isPending}>
            {test.isPending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{tc('action', 'Test')}
          </Button>
        </SettingsRow>}
        <SettingsRow label={t('Mailboxes connected')} description={stored ? t('Mail accounts that sign in through this registration.') : t('None: nobody can sign in with {at} yet.', { at })}>
          <span className="font-mono text-sm tabular-nums">{data.accounts}</span>
        </SettingsRow>
        {stored && !microsoft && warning && <SettingsRow label={t('Client ID and secret')}
          description={<span className="text-destructive">{warning} {t('Refused since {day}.', { day: formatDay(stored.refused_since!) })}</span>} />}
        {stored && microsoft && <SettingsRow label={t('Secret\'s expiry')} description={warning
          ? <span className={stored.refused_since || (days ?? 1) <= 7 ? 'text-destructive' : 'text-warning'}>{warning}{stored.refused_since && ' '}{stored.refused_since && t('Refused since {day}.', { day: formatDay(stored.refused_since) })}</span>
          : days === null ? t('No expiry date entered: UniHub cannot warn before it expires.') : t('Expires on {day}.', { day: formatDay(`${stored.secret_expires_on}T00:00`) })}>
          {days !== null && days >= 0 && <span className="font-mono text-sm tabular-nums">{tn('{count} day left', '{count} days left', days)}</span>}
        </SettingsRow>}
        {stored && <SettingsRow tone="destructive" label={t('Remove the registration')}
          description={t('Nobody can sign in with {at} until one is entered again. Connected mailboxes keep their mail and wait.', { at })}>
          <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking('remove')}>{t('Remove…')}</Button>
        </SettingsRow>}
      </SettingsSection>

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} destructive={asking === 'remove' || signInAgain} pending={save.isPending || remove.isPending}
        title={asking === 'remove' ? t('Remove the {name} registration?', { name: page.name }) : t('Save the {name} registration?', { name: page.name })}
        description={asking === 'remove' ? t('Nobody can sign in with {at} until a registration is entered again. No mail is deleted.', { at })
          : t('People sign in at {at} through this registration from now on. The secret is stored encrypted and is not shown again.', { at })}
        actionLabel={asking === 'remove' ? t('Remove registration') : t('Save registration')}
        onConfirm={password => (asking === 'remove' ? remove : save).mutate(password)}>
        {signInAgain && <p role="alert" className="rounded-field bg-warning/10 px-3 py-2 text-sm">
          {asking === 'remove' ? tn('The {count} connected mailbox stops syncing and sending until a registration with the same client ID is entered again.', 'The {count} connected mailboxes stop syncing and sending until a registration with the same client ID is entered again.', data.accounts)
            : tn('The client ID changed: the {count} connected mailbox will have to sign in again. Their mail is kept.', 'The client ID changed: the {count} connected mailboxes will have to sign in again. Their mail is kept.', data.accounts)}
        </p>}
      </PasswordConfirmDialog>
    </>
  );
}

const AdminProviderRegistration = ({ provider }: { provider: SignInProvider }) => {
  const { user } = useAuth();
  const allowed = can(user, 'server.settings');
  const { name } = PAGES[provider];
  // Each provider's own request: one not set up, refused or down never shows on the other's page.
  const microsoft = useQuery({ ...microsoftRegistrationQueryOptions, enabled: allowed && provider === 'microsoft' });
  const google = useQuery({ ...googleRegistrationQueryOptions, enabled: allowed && provider === 'google' });
  const query = provider === 'microsoft' ? microsoft : google;
  return (
    <SettingsShell active="admin-settings" title={name}
      actions={<HelpLink article={provider === 'google' ? 'admin-google-sign-in' : 'admin-microsoft-365'} reader="admin" label={t('Help with setting up {name}', { name })} />}>
      <PageBody width="reading">
        {!allowed ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p>
          : query.isLoading ? <LoadingState label={t('Loading the {name} registration…', { name })} />
          : query.error || !query.data ? <ErrorState title={t('Could not load the {name} registration', { name })} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          // Remounted when the provider or the stored registration changes, so the fields follow a save or a removal.
          : <Registration key={`${provider}-${query.data.registration?.changed_at ?? 'none'}`} provider={provider} data={query.data} />}
      </PageBody>
    </SettingsShell>
  );
};

export default AdminProviderRegistration;
