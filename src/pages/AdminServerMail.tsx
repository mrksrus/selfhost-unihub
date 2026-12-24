import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import {
  SERVER_MAIL_FAILURES, removeServerMail, saveServerMail, serverMailQueryOptions, testServerMail,
  type ServerMailResponse, type ServerMailSecurity, type ServerMailTestResponse,
} from '@/lib/server-mail-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { PolicyNote, SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { formatDayTime } from '@/components/admin/person-words';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';

// Server › Server mail: the mail server UniHub itself sends from (a new
// person's setup link, password reset links). Encrypted connections only;
// the password is write-only. Whoever controls it reads every reset link, so
// saving and removing are the owner's, with their password; the other
// administrators read the settings and send the test mail.

const OWNER_ONLY = t('Only the owner can set up or remove server mail.');
const SECURITY: [ServerMailSecurity, string, number][] = [['tls', 'TLS', 465], ['starttls', 'STARTTLS', 587]];
const certificateName = (value: Record<string, string> | null) => value?.CN || Object.entries(value ?? {}).map(([key, item]) => `${key}=${item}`).join(', ') || t('Unknown');

function ServerMail({ data }: { data: ServerMailResponse }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const owner = can(user, 'admins.manage');
  const stored = data.settings;
  // The fields start from what the server holds and stay the owner's own until they save.
  const [form, setForm] = useState({ host: stored?.host ?? '', port: String(stored?.port ?? 465), security: stored?.security ?? 'tls' as ServerMailSecurity, username: stored?.username ?? '', password: '',
    from_address: stored?.from_address ?? '', from_name: stored?.from_name ?? '',
    public_origin: [stored?.public_origin, window.location.origin].find(origin => origin && data.origins.includes(origin)) ?? data.origins[0] ?? '' });
  const set = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));
  const [asking, setAsking] = useState<'save' | 'trust' | 'remove' | null>(null);
  const [tested, setTested] = useState<ServerMailTestResponse | null>(null);

  const port = Number(form.port);
  const sameServer = !!stored && form.host.trim() === stored.host && port === stored.port;
  const changed = !stored || !sameServer || form.password !== '' || form.security !== stored.security || form.username.trim() !== (stored.username ?? '')
    || (['from_address', 'from_name', 'public_origin'] as const).some(field => form[field].trim() !== stored[field]);
  const complete = !!form.host.trim() && Number.isInteger(port) && port >= 1 && port <= 65535 && /^\S+@\S+$/.test(form.from_address.trim()) && !!form.from_name.trim() && !!form.public_origin
    && (!form.username.trim() || !!form.password || (!!stored?.has_password && !stored.password_unreadable));
  // What the test found, while it still speaks of the saved settings.
  const result = changed ? null : tested;
  const certificate = result && !result.sent ? result.certificate : undefined;

  const settled = (title: string) => { setAsking(null); void client.invalidateQueries({ queryKey: serverMailQueryOptions.queryKey }); toast({ title }); };
  const save = useSecretMutation({
    mutationFn: (password: string) => saveServerMail({ host: form.host.trim(), port, security: form.security, username: form.username.trim() || null, password: form.password || undefined,
      from_address: form.from_address.trim(), from_name: form.from_name.trim(), public_origin: form.public_origin,
      // A certificate confirmed by hand belongs to the server it came from: another host or port verifies strictly again.
      trusted_fingerprint256: asking === 'trust' ? certificate?.fingerprint256 ?? null : sameServer ? stored?.trusted_fingerprint256 ?? null : null, current_password: password }),
    onSuccess: () => settled(t('Server mail saved')),
    onError: (error: Error) => toast({ title: t('Could not save server mail'), description: error.message, variant: 'destructive' }),
  });
  const remove = useSecretMutation({
    mutationFn: removeServerMail,
    onSuccess: () => settled(t('Server mail removed')),
    onError: (error: Error) => toast({ title: t('Could not remove server mail'), description: error.message, variant: 'destructive' }),
  });
  const test = useMutation({
    mutationFn: testServerMail,
    onSuccess: answer => { setTested(answer); void client.invalidateQueries({ queryKey: serverMailQueryOptions.queryKey }); },
    onError: (error: Error) => toast({ title: t('Could not send the test mail'), description: error.message, variant: 'destructive' }),
  });
  const field = 'w-full sm:w-80';

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        {t('UniHub sends mail of its own through this mail server: a new person\'s setup link, when you choose to mail it, and the link of “Forgot password?” once Policies allow it. It connects encrypted or not at all.')}
      </p>
      {!owner && <PolicyNote reason={OWNER_ONLY} className="-mt-4 mb-8" />}

      <SettingsSection title={t('Mail server')} description={t('The SMTP server of your mail provider or your own. The same rules as for mail accounts apply: a server on a private address needs its name in TRUSTED_MAIL_HOSTS.')}>
        <SettingsRow label={t('Host')} htmlFor={`${id}-host`}>
          <Input id={`${id}-host`} className={`${field} font-mono text-xs`} autoComplete="off" spellCheck={false} placeholder="smtp.example.com" disabled={!owner} value={form.host} onChange={event => set({ host: event.target.value })} />
        </SettingsRow>
        <SettingsRow label={t('Security')} htmlFor={`${id}-security`} description={t('TLS from the first byte, or STARTTLS, which UniHub requires before it sends anything.')}>
          {/* Choosing the other kind moves the port along while it still is the first kind's usual one. */}
          <Select value={form.security} disabled={!owner} onValueChange={next => set({ security: next as ServerMailSecurity,
            ...(SECURITY.some(([kind, , usual]) => kind === form.security && usual === port) ? { port: String(SECURITY.find(([kind]) => kind === next)![2]) } : {}) })}>
            <SelectTrigger id={`${id}-security`} className={field}><SelectValue /></SelectTrigger>
            <SelectContent>{SECURITY.map(([value, label, usual]) => <SelectItem key={value} value={value}>{t('{label} (usually port {port})', { label, port: usual })}</SelectItem>)}</SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label={t('Port')} htmlFor={`${id}-port`}>
          <Input id={`${id}-port`} className="w-full font-mono text-xs sm:w-28" inputMode="numeric" autoComplete="off" disabled={!owner} value={form.port} onChange={event => set({ port: event.target.value })} />
        </SettingsRow>
        <SettingsRow label={t('User name')} htmlFor={`${id}-user`} description={t('Leave empty for a relay that takes mail from this server without a sign-in.')}>
          <Input id={`${id}-user`} className={field} autoComplete="off" spellCheck={false} disabled={!owner} value={form.username} onChange={event => set({ username: event.target.value })} />
        </SettingsRow>
        <SettingsRow label={t('Password')} htmlFor={`${id}-password`}
          description={stored?.password_unreadable ? <span className="text-warning">{t('The saved password cannot be read with this server\'s ENCRYPTION_KEY. Enter the password again.')}</span>
            : !form.username.trim() ? t('Enter a user name first: a password is only sent with one.')
            : stored?.has_password ? t('Saved. It is never shown again; leave the field empty to keep it.') : t('Stored encrypted and never shown again.')}>
          <Input id={`${id}-password`} type="password" className={field} autoComplete="off" placeholder={stored?.has_password ? t('Saved') : undefined} disabled={!owner || !form.username.trim()}
            value={form.password} onChange={event => set({ password: event.target.value })} />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={t('What the mails say')}>
        <SettingsRow label={t('Sender address')} htmlFor={`${id}-from`} description={t('An address this mail server may send from.')}>
          <Input id={`${id}-from`} type="email" className={field} autoComplete="off" placeholder="unihub@example.com" disabled={!owner} value={form.from_address} onChange={event => set({ from_address: event.target.value })} />
        </SettingsRow>
        <SettingsRow label={t('Organisation\'s name')} htmlFor={`${id}-name`} description={t('The sender\'s name, and how the mails name you: “Your UniHub account at …”.')}>
          <Input id={`${id}-name`} className={field} autoComplete="off" maxLength={80} disabled={!owner} value={form.from_name} onChange={event => set({ from_name: event.target.value })} />
        </SettingsRow>
        {data.origins.length === 0 ? (
          <SettingsBlock><p className="text-sm text-warning">
            {t('Mailed links need an HTTPS address. Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) to set this up; until then nothing can be saved.')}
          </p></SettingsBlock>
        ) : (
          <SettingsRow label={t('UniHub\'s address in the links')} htmlFor={`${id}-origin`}
            description={stored && !data.origins.includes(stored.public_origin)
              ? <span className="text-warning">{t('The saved address, {address}, is no longer one of this server\'s. Save to use the one chosen here.', { address: stored.public_origin })}</span>
              : data.origins.length < 2 ? t('Every mailed link starts with it, whatever address the request came from. This server has one address, so there is nothing to choose.')
              : t('Every mailed link starts with it, whatever address the request came from.')}>
            <Select value={form.public_origin} onValueChange={public_origin => set({ public_origin })} disabled={!owner || data.origins.length < 2}>
              <SelectTrigger id={`${id}-origin`} className={`${field} font-mono text-xs`}><SelectValue /></SelectTrigger>
              <SelectContent>{data.origins.map(origin => <SelectItem key={origin} value={origin}>{origin}</SelectItem>)}</SelectContent>
            </Select>
          </SettingsRow>
        )}
        <SettingsBlock className="flex flex-wrap items-center justify-end gap-3">
          <p className="text-sm text-muted-foreground">{t('Saving asks for your password.')}</p>
          <Button onClick={() => setAsking('save')} disabled={!owner || !changed || !complete}>{stored ? t('Save changes…') : t('Save…')}</Button>
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title={t('Status')}>
        <SettingsRow label={t('Test mail')} description={result
          ? <span role="status" className={result.sent ? 'text-success' : 'text-destructive'}>{result.sent ? t('Sent to {email}. Look for it in that mailbox.', { email: user?.email ?? '' }) : result.message}</span>
          : !stored ? t('Save the settings first.') : changed ? t('Save the changes first: the test uses the saved settings.') : t('A fixed text to your own address, {email}, with the saved settings.', { email: user?.email ?? '' })}>
          <Button variant="outline" onClick={() => test.mutate()} disabled={!stored || changed || test.isPending}>
            {test.isPending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{t('Send a test mail')}
          </Button>
        </SettingsRow>
        {certificate?.fingerprint256 && (
          <SettingsBlock className="space-y-3">
            <p className="text-sm font-medium">{t('The certificate this mail server showed')}</p>
            <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">{t('Issued to')}</dt><dd className="break-words">{certificateName(certificate.subject)}</dd>
              <dt className="text-muted-foreground">{t('Issued by')}</dt><dd className="break-words">{certificateName(certificate.issuer)}</dd>
              {certificate.valid_to && <><dt className="text-muted-foreground">{t('Valid until')}</dt><dd>{certificate.valid_to}</dd></>}
              <dt className="text-muted-foreground">{t('SHA-256 fingerprint')}</dt><dd className="break-all font-mono text-xs">{certificate.fingerprint256}</dd>
              {certificate.authorizationError && <><dt className="text-muted-foreground">{t('Why it failed')}</dt><dd className="text-warning">{certificate.authorizationError}</dd></>}
            </dl>
            <p className="max-w-prose text-sm text-muted-foreground">
              {t('Compare the fingerprint with the one on your mail server. If you trust it, UniHub sends through exactly this certificate, and stops when the server shows another one that cannot be verified.')}
            </p>
            <Button variant="outline" disabled={!owner} onClick={() => setAsking('trust')}>{t('Trust this certificate…')}</Button>
          </SettingsBlock>
        )}
        {stored?.trusted_fingerprint256 && <SettingsRow label={t('Certificate trusted by hand')}
          description={rich('It could not be verified and was confirmed here: <code>{fingerprint}</code>. Another host or port verifies strictly again.', { code: text => <span className="break-all font-mono text-xs">{text}</span> }, { fingerprint: stored.trusted_fingerprint256 })} />}
        {stored?.last_failure && <SettingsRow label={t('Last mail that was not sent')}
          description={<span className="text-warning">{t('{when}: {reason} The next mail that goes out clears this.', { when: formatDayTime(stored.last_failure.at), reason: SERVER_MAIL_FAILURES[stored.last_failure.reason] })}</span>} />}
        {stored && <SettingsRow tone="destructive" label={t('Remove server mail')} lock={owner ? undefined : OWNER_ONLY}
          description={t('Setup links are copied and sent by hand again, and nobody can reset a password by email. Reset links already mailed work until they expire.')}>
          <Button variant="outline" className="text-destructive hover:text-destructive" disabled={!owner} onClick={() => setAsking('remove')}>{t('Remove…')}</Button>
        </SettingsRow>}
      </SettingsSection>

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} destructive={asking === 'remove'} pending={save.isPending || remove.isPending}
        title={asking === 'remove' ? t('Remove server mail?') : asking === 'trust' ? t('Trust this certificate?') : t('Save server mail?')}
        description={asking === 'remove' ? t('UniHub sends no mail of its own until a mail server is entered again. No account and no mail is deleted.')
          : asking === 'trust' ? t('UniHub sends through this mail server although its certificate cannot be verified, as long as it shows exactly this one.')
          : t('Setup links you choose to mail and password reset links go through this mail server from now on. The password is stored encrypted and is not shown again.')}
        actionLabel={asking === 'remove' ? t('Remove server mail') : asking === 'trust' ? t('Trust certificate') : t('Save server mail')}
        onConfirm={password => (asking === 'remove' ? remove : save).mutate(password)} />
    </>
  );
}

const AdminServerMail = () => {
  const { user } = useAuth();
  const allowed = can(user, 'server.settings');
  const query = useQuery({ ...serverMailQueryOptions, enabled: allowed });
  return (
    <SettingsShell active="admin-settings" title={t('Server mail')}>
      <PageBody width="reading">
        {!allowed ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p>
          : query.isLoading ? <LoadingState label={t('Loading server mail…')} />
          : query.error || !query.data ? <ErrorState title={t('Could not load server mail')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          // Remounted when the stored settings change, so the fields follow a save or a removal.
          : <ServerMail key={query.data.settings?.changed_at ?? 'none'} data={query.data} />}
      </PageBody>
    </SettingsShell>
  );
};

export default AdminServerMail;
