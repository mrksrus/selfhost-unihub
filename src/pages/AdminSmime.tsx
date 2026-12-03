import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { can } from '@/lib/permissions';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { mailQueryKeys } from '@/lib/mail-api';
import {
  SMIME_GUIDE_URL, certificateDay, expiryWords, fileBase64, importOutcomeLines, importSmimeFiles, removeSmimeCertificate, removeSmimeIssuer, smimeAdminQueryOptions, trustSmimeIssuer,
  type SmimeAdminResponse, type SmimeImportResult, type SmimeIssuer,
} from '@/lib/smime-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { SettingsPanel } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { ROW_LINK } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';

// Server › S/MIME certificates: .p12 files installed on the mail accounts
// whose address they name, the installed certificates and the issuers this
// server trusts. Every change asks for the administrator's password; keys and
// passwords never come back from the server.

type Certificate = SmimeAdminResponse['certificates'][number];
type SentFile = { name: string; data_base64: string; password?: string };
/** A file's outcome; `held` is the file itself, kept only while its own password can still be tried. */
type ResultRow = SmimeImportResult & { held?: string };
type Asking =
  | { kind: 'import'; files: SentFile[]; password: string; signByDefault: boolean; skipped: ResultRow[]; retry?: number }
  | { kind: 'remove'; certificate: Certificate }
  | { kind: 'trust'; certificate: string; name: string }
  | { kind: 'untrust'; issuer: SmimeIssuer };

const MAX_FILES = 50;
// The server reads no file above 64 kB and refuses a whole import that carries a much larger one: such a file is not sent.
const MAX_FILE_BYTES = 90_000;
const TONES = { success: 'text-success', muted: 'text-muted-foreground', warning: 'text-warning' };
const FAILED: Record<Asking['kind'], string> = {
  import: 'Could not install the certificates', remove: 'Could not remove the certificate', trust: 'Could not trust the issuer', untrust: 'Could not remove the issuer',
};
const tooLarge = (file: File): ResultRow => ({ name: file.name, outcome: 'too_large', addresses: [], accounts: [], issuer: null, issuer_trusted: null, not_after: null });
const fileCount = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

function Certificates({ data }: { data: SmimeAdminResponse }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const issuerPicker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState('');
  const [signByDefault, setSignByDefault] = useState(true);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [retryPasswords, setRetryPasswords] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);

  const act = useSecretMutation({
    mutationFn: ({ asking, current_password }: { asking: Asking; current_password: string }) => {
      switch (asking.kind) {
        case 'import': return importSmimeFiles({ current_password, password: asking.password, sign_by_default: asking.signByDefault, files: asking.files });
        case 'remove': return removeSmimeCertificate(asking.certificate.id, current_password);
        case 'trust': return trustSmimeIssuer({ current_password, certificate: asking.certificate });
        case 'untrust': return removeSmimeIssuer(asking.issuer.fingerprint256, current_password);
      }
    },
    onSuccess: (answer, { asking }) => {
      setAsking(null);
      void client.invalidateQueries({ queryKey: smimeAdminQueryOptions.queryKey });
      // The administrator's own accounts may sign now, or no longer.
      void client.invalidateQueries({ queryKey: mailQueryKeys.accounts });
      if (asking.kind !== 'import') { toast({ title: asking.kind === 'remove' ? 'Certificate removed' : asking.kind === 'trust' ? 'Issuer trusted' : 'Issuer removed' }); return; }
      const rows: ResultRow[] = (answer as SmimeImportResult[]).map((result, index) => ({ ...result, held: result.outcome === 'wrong_password' ? asking.files[index]?.data_base64 : undefined }));
      const { retry } = asking;
      if (retry !== undefined) { setResults(previous => (previous ?? []).map((row, index) => index === retry ? rows[0] ?? row : row)); return; }
      setResults([...rows, ...asking.skipped]);
      setRetryPasswords({});
      setFiles([]);
      setPassword('');
    },
    onError: (error: Error, { asking }) => toast({ title: FAILED[asking.kind], description: error.message, variant: 'destructive' }),
  });

  const choose = (chosen: FileList | null) => { if (chosen?.length) setFiles(Array.from(chosen)); };
  const install = async () => {
    try {
      const skipped = files.filter(file => file.size > MAX_FILE_BYTES).map(tooLarge);
      const sent = await Promise.all(files.filter(file => file.size <= MAX_FILE_BYTES).map(async file => ({ name: file.name, data_base64: await fileBase64(file) })));
      if (sent.length) setAsking({ kind: 'import', files: sent, password, signByDefault, skipped });
      else { setResults(skipped); setFiles([]); }
    } catch (error) {
      toast({ title: 'Could not read the files', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    }
  };
  const addIssuer = async (file: File | undefined) => {
    if (!file) return;
    try { setAsking({ kind: 'trust', certificate: await fileBase64(file), name: `the issuer in ${file.name}` }); }
    catch (error) { toast({ title: 'Could not read the file', description: error instanceof Error ? error.message : undefined, variant: 'destructive' }); }
  };

  const wanted = filter.trim().toLowerCase();
  const shown = wanted ? data.certificates.filter(certificate => [certificate.full_name, certificate.email_address, certificate.issuer].some(text => text?.toLowerCase().includes(wanted))) : data.certificates;
  const link = cn(ROW_LINK, 'text-accent underline underline-offset-2');

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        With a certificate, a mail account signs its messages (S/MIME), and recipients see that a message comes from that address and was not changed on the way.{' '}
        {data.available ? <>This server signs and checks with {data.version}.</> : <span className="text-warning">OpenSSL is not available on this server: nothing can be installed, signed or checked.</span>}
      </p>

      <SettingsSection title="Install certificates" description="Each .p12 or .pfx file is installed on every mail account whose address its certificate names. Installing asks for your password.">
        <SettingsBlock>
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-input px-3 py-3"
            onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files); }}>
            <input ref={picker} type="file" multiple accept=".p12,.pfx,application/x-pkcs12" className="sr-only" tabIndex={-1} aria-label="Certificate files"
              onChange={event => { choose(event.target.files); event.target.value = ''; }} />
            <Button type="button" variant="outline" onClick={() => picker.current?.click()}>Choose files…</Button>
            <p className="min-w-0 flex-1 text-sm text-muted-foreground" role="status">
              {files.length === 0 ? 'Or drop the files here. Up to 50 at once.'
                : files.length > MAX_FILES ? <span className="text-destructive">{fileCount(files.length)} chosen. At most {MAX_FILES} can be installed at once.</span>
                : <span className="break-words text-foreground">{files.length <= 3 ? files.map(file => file.name).join(', ') : `${fileCount(files.length)} chosen`}</span>}
            </p>
          </div>
        </SettingsBlock>
        <SettingsRow label="Password for all files" htmlFor={`${id}-password`} description="A file with another password can be tried again on its own row afterwards.">
          <Input id={`${id}-password`} type="password" autoComplete="new-password" className="w-full sm:w-64" value={password} onChange={event => setPassword(event.target.value)} />
        </SettingsRow>
        <SettingsRow label="Sign new messages by default on these accounts" htmlFor={`${id}-sign`} description="Each person can still switch signing off, for one message or for their account.">
          <Switch id={`${id}-sign`} checked={signByDefault} onCheckedChange={setSignByDefault} />
        </SettingsRow>
        <SettingsBlock className="flex justify-end">
          <Button onClick={() => void install()} disabled={!data.available || files.length === 0 || files.length > MAX_FILES}>Install…</Button>
        </SettingsBlock>
        {results && (
          <SettingsBlock>
            <h3 id={`${id}-results`} className="mb-2 text-sm font-medium">Result</h3>
            <ul aria-labelledby={`${id}-results`} className="divide-y divide-border">
              {results.map((row, index) => (
                <li key={index} className="py-3 first:pt-0 last:pb-0">
                  <p className="break-all font-mono text-xs text-muted-foreground">{row.name}</p>
                  {importOutcomeLines(row).map(line => <p key={line.text} className={cn('mt-0.5 break-words text-sm', TONES[line.tone])}>{line.text}</p>)}
                  {row.held && (
                    <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={event => {
                      event.preventDefault();
                      setAsking({ kind: 'import', files: [{ name: row.name, data_base64: row.held!, password: retryPasswords[index] ?? '' }], password: '', signByDefault, skipped: [], retry: index });
                    }}>
                      <Input type="password" autoComplete="new-password" aria-label={`Password for ${row.name}`} placeholder="This file's password" className="w-full sm:w-64"
                        value={retryPasswords[index] ?? ''} onChange={event => setRetryPasswords(previous => ({ ...previous, [index]: event.target.value }))} />
                      <Button type="submit" variant="outline" disabled={!retryPasswords[index]}>Try again…</Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </SettingsBlock>
        )}
        {data.unknown_issuers.map(issuer => (
          <SettingsRow key={issuer.subject} label={`Issuer not known: ${issuer.subject}`}
            description={<span className="block max-w-prose">Installed certificates were issued by {issuer.subject}, which this server does not know. Mail signed with them shows as “sender not confirmed” inside this server until you trust it.
              {!issuer.certificate && ' The files did not carry its certificate: add it under Trusted issuers.'}</span>}>
            {issuer.certificate && <Button variant="outline" onClick={() => setAsking({ kind: 'trust', certificate: issuer.certificate!, name: issuer.subject })}>Trust this issuer…</Button>}
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="Installed certificates" description="Those that have expired or expire soon come first.">
        {data.certificates.length > 0 && <SettingsBlock>
          <Input type="search" aria-label="Filter certificates" placeholder="Filter by person, address or issuer" className="w-full sm:w-80" value={filter} onChange={event => setFilter(event.target.value)} />
        </SettingsBlock>}
        {shown.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">{data.certificates.length ? 'No certificate matches.' : 'No certificates yet.'}</p></SettingsBlock>}
        {shown.map(certificate => {
          const expiry = expiryWords(certificate);
          return (
            <SettingsRow key={certificate.id} label={<span className="break-words">{certificate.full_name ? `${certificate.full_name}, ` : ''}{certificate.email_address}</span>}
              description={<span className="block break-words">
                <span className={expiry.className}>{expiry.text}.</span> Issued by {certificate.issuer}{certificate.issuer_trusted ? '' : ', which this server does not know'}.{' '}
                Installed by {certificate.source === 'admin' ? 'an administrator' : 'the person'}.{!certificate.can_sign && ' Cannot sign.'}</span>}>
              <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking({ kind: 'remove', certificate })}>Remove…</Button>
            </SettingsRow>
          );
        })}
      </SettingsSection>

      <SettingsSection title="Trusted issuers" description="A signature counts as confirmed when a trusted issuer vouches for the sender's certificate. The public authorities this server already knows need no entry; add your organisation's own or a partner's.">
        {data.issuers.length === 0 && <SettingsBlock><p className="text-sm text-muted-foreground">None added.</p></SettingsBlock>}
        {data.issuers.map(issuer => (
          <SettingsRow key={issuer.fingerprint256} label={<span className="break-words">{issuer.subject}</span>} description={`Valid until ${certificateDay(issuer.not_after)}. Added on ${certificateDay(issuer.added_at)}.`}>
            <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setAsking({ kind: 'untrust', issuer })}>Remove…</Button>
          </SettingsRow>
        ))}
        <SettingsBlock className="flex justify-end">
          <input ref={issuerPicker} type="file" accept=".pem,.crt,.cer,.der" className="sr-only" tabIndex={-1} aria-label="Issuer certificate file"
            onChange={event => { void addIssuer(event.target.files?.[0]); event.target.value = ''; }} />
          <Button variant="outline" onClick={() => issuerPicker.current?.click()}>Add issuer certificate…</Button>
        </SettingsBlock>
      </SettingsSection>

      <p className="max-w-prose text-sm text-muted-foreground">
        A key and a certificate in separate files become a .p12 with one command.{' '}
        <a href={SMIME_GUIDE_URL} target="_blank" rel="noopener noreferrer" className={link}>The administrator's guide</a>
      </p>

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} pending={act.isPending}
        destructive={asking?.kind === 'remove' || asking?.kind === 'untrust'}
        target={asking?.kind === 'remove' ? (asking.certificate.full_name ? `${asking.certificate.full_name} (${asking.certificate.email_address})` : asking.certificate.email_address) : undefined}
        title={asking?.kind === 'remove' ? 'Remove this certificate?' : asking?.kind === 'trust' ? 'Trust this issuer?' : asking?.kind === 'untrust' ? 'Stop trusting this issuer?'
          : `Install ${fileCount(asking?.files.length ?? 0)}?`}
        description={asking?.kind === 'remove' ? 'Its key is deleted from this server at once; the .p12 file is the only other copy. The account signs no more messages with it.'
          : asking?.kind === 'trust' ? `Mail signed with a certificate from ${asking.name} shows as “Signed” on this server from now on.`
          : asking?.kind === 'untrust' ? `Mail signed with a certificate from ${asking.issuer.subject} shows as “sender not confirmed” again.`
          : 'Each certificate is installed on every mail account whose address it names. The keys are stored encrypted and are never shown.'}
        actionLabel={asking?.kind === 'remove' ? 'Remove certificate' : asking?.kind === 'trust' ? 'Trust issuer' : asking?.kind === 'untrust' ? 'Remove issuer' : 'Install'}
        onConfirm={current_password => { if (asking) act.mutate({ asking, current_password }); }} />
    </>
  );
}

const AdminSmime = () => {
  const { user } = useAuth();
  const allowed = can(user, 'users.manage');
  const query = useQuery({ ...smimeAdminQueryOptions, enabled: allowed });
  return (
    <PageShell panel={<SettingsPanel active="admin-settings" />} panelLabel="Settings sections" panelId="settings">
      <PageHeader title="Settings" scope="S/MIME certificates" />
      <PageBody width="reading">
        {!allowed ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
          : query.isLoading ? <LoadingState label="Loading the certificates…" />
          : query.error || !query.data ? <ErrorState title="Could not load the certificates" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : <Certificates data={query.data} />}
      </PageBody>
    </PageShell>
  );
};

export default AdminSmime;
