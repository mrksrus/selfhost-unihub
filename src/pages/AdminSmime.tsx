import { useId, useRef, useState, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { can } from '@/lib/permissions';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { mailQueryKeys } from '@/lib/mail-api';
import {
  SMIME_GUIDE_URL, accountOutcome, accountWho, certificateDay, expiryWords, fileBase64, importOutcomeLines, importSmimeFiles, mailServerProblem, removeSmimeCertificates, removeSmimeIssuer, saveSmimeMailServers,
  smimeAdminQueryOptions, trustSmimeIssuer,
  type SmimeAdminResponse, type SmimeImportResult, type SmimeIssuer, type SmimeRemoveResponse,
} from '@/lib/smime-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { SettingsPanel } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { SmimeAccountTable, type AccountLine } from '@/components/admin/SmimeAccountTable';
import { ROW_LINK } from '@/components/admin/person-words';
import { cn } from '@/lib/utils';

// Server › S/MIME certificates: the organisation's mail servers, .p12 files
// installed on the mail accounts whose login they name, the accounts that wait
// for the administrator's confirmation, the installed certificates and the
// issuers this server trusts. Every change asks for the administrator's
// password; keys and passwords never come back from the server.

type Certificate = SmimeAdminResponse['certificates'][number];
type SentFile = { name: string; data_base64: string; password?: string; install_anyway?: string[] };
/**
 * A file's outcome. `waits` marks an account that came back "address not confirmed": it keeps its row in the
 * confirm table whatever it becomes. `held` is the file itself with the password that opened it and the mail
 * servers listed when it was read, kept only while its own password can still be tried or an account still waits.
 */
type ResultRow = Omit<SmimeImportResult, 'accounts'> & {
  accounts: (SmimeImportResult['accounts'][number] & { waits?: boolean })[];
  held?: string; heldPassword?: string; servers?: string[];
};
type Asking =
  | { kind: 'import'; files: SentFile[]; password: string; signByDefault: boolean; skipped: ResultRow[]; retry?: number; confirm?: { rows: number[]; names: string[] } }
  | { kind: 'remove'; certificates: Certificate[]; replaced: string[] }
  | { kind: 'servers'; servers: string[] }
  | { kind: 'trust'; certificate: string; name: string }
  | { kind: 'untrust'; issuer: SmimeIssuer };
type Removal = { removed: number; refused: number; gone: number; chosen: number; without: string[]; older: string[] };

const MAX_FILES = 50;
// The server reads no file above 64 kB and refuses a whole import that carries a much larger one: such a file is not sent.
const MAX_FILE_BYTES = 90_000;
const TONES = { success: 'text-success', muted: 'text-muted-foreground', warning: 'text-warning' };
const FAILED: Record<Asking['kind'], string> = {
  import: 'Could not install the certificates', remove: 'Could not remove the certificates', servers: 'Could not save the mail servers', trust: 'Could not trust the issuer', untrust: 'Could not remove the issuer',
};
const tooLarge = (file: File): ResultRow => ({ name: file.name, outcome: 'too_large', addresses: [], accounts: [], issuer: null, issuer_trusted: null, not_after: null });
const count = (number: number, one: string) => `${number} ${number === 1 ? one : `${one}s`}`;
// Two certificates of one account differ by Replaced and the expiry.
const certificateWho = (certificate: Certificate) => `${accountWho(certificate)}${certificate.replaced ? ', Replaced' : ''}, ${expiryWords(certificate).text}`;
const host = (value: string | null) => (value ?? '').trim().toLowerCase();
// The forms keep the reading width; the two tables take the page's.
const FORM = 'max-w-3xl';

/** What the password dialog says for each change. */
function dialogWords(asking: Asking) {
  switch (asking.kind) {
    case 'import': return asking.confirm
      ? { title: `Install for ${count(asking.confirm.names.length, 'account')}?`, action: 'Install',
        description: 'Nothing confirmed that these addresses belong to these accounts: you do. Each account is checked again, and one that is refused stays in the list with the reason.' }
      : { title: `Install ${count(asking.files.length, 'file')}?`, action: 'Install',
        description: 'Each certificate is installed on the mail accounts of your mail servers whose login it names; the other accounts that name its address wait for your confirmation. The keys are stored encrypted and are never shown.' };
    case 'remove': return { title: `Remove ${count(asking.certificates.length, 'certificate')}?`, action: asking.certificates.length === 1 ? 'Remove certificate' : 'Remove certificates', destructive: true,
      description: 'The keys are deleted from this server at once; the .p12 files are the only other copies. An account that loses the certificate it signs with signs with an older one if it has one, and otherwise no more. Mail encrypted for a removed certificate that arrives later cannot be opened; mail already opened stays readable.' };
    case 'servers': return { title: 'Save the mail servers?', action: 'Save',
      description: asking.servers.length ? `From the next import on, certificates install by themselves on accounts that sign in to ${asking.servers.join(', ')}.` : 'No server will be listed: every certificate will wait for your confirmation.' };
    case 'trust': return { title: 'Trust this issuer?', action: 'Trust issuer', description: `Mail signed with a certificate from ${asking.name} shows as “Signed” on this server from now on.` };
    case 'untrust': return { title: 'Stop trusting this issuer?', action: 'Remove issuer', destructive: true, description: `Mail signed with a certificate from ${asking.issuer.subject} shows as “sender not confirmed” again.` };
  }
}

function Certificates({ data }: { data: SmimeAdminResponse }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const issuerPicker = useRef<HTMLInputElement>(null);
  const [servers, setServers] = useState(() => data.mail_servers.join('\n'));
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState('');
  const [signByDefault, setSignByDefault] = useState(true);
  const [installExpired, setInstallExpired] = useState(false);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [retryPasswords, setRetryPasswords] = useState<Record<number, string>>({});
  const [confirming, setConfirming] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [only, setOnly] = useState({ expired: false, replaced: false });
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  // The selection is cleared once the action is done, so its button is disabled: focus goes to the table's count.
  const confirmStatus = useRef<HTMLParagraphElement>(null), removeStatus = useRef<HTMLParagraphElement>(null);
  const focusAfter = useRef<RefObject<HTMLParagraphElement> | null>(null);

  const toRow = (result: SmimeImportResult, sent: SentFile | undefined, filesPassword: string): ResultRow => {
    const accounts = result.accounts.map(account => ({ ...account, waits: account.outcome === 'address_not_confirmed' }));
    const waits = accounts.some(account => account.waits);
    return { ...result, accounts, held: waits || result.outcome === 'wrong_password' ? sent?.data_base64 : undefined, ...(waits ? { heldPassword: sent?.password ?? filesPassword, servers: data.mail_servers } : {}) };
  };
  // The answer of "Install for selected": only the accounts that waited change, each in its own row.
  const confirmed = (answer: SmimeImportResult[], sent: SentFile[], rows: number[]) => (previous: ResultRow[] | null) => (previous ?? []).map((row, index) => {
    const at = rows.indexOf(index), got = answer[at];
    if (!got) return row;
    const accounts = row.accounts.map(account => !account.waits ? account : { ...account,
      outcome: (got.accounts.find(entry => entry.mail_account_id === account.mail_account_id)?.outcome ?? (sent[at].install_anyway?.includes(account.mail_account_id) ? got.outcome : account.outcome)) as typeof account.outcome });
    return accounts.some(account => account.outcome === 'address_not_confirmed') ? { ...row, accounts } : { ...row, accounts, held: undefined, heldPassword: undefined };
  });

  const act = useSecretMutation({
    mutationFn: ({ asking, current_password }: { asking: Asking; current_password: string }): Promise<unknown> => {
      switch (asking.kind) {
        case 'import': return importSmimeFiles({ current_password, password: asking.password, sign_by_default: asking.signByDefault, install_expired: installExpired, files: asking.files });
        case 'remove': return removeSmimeCertificates(asking.certificates.map(certificate => certificate.id), current_password);
        case 'servers': return saveSmimeMailServers(asking.servers, current_password);
        case 'trust': return trustSmimeIssuer({ current_password, certificate: asking.certificate });
        case 'untrust': return removeSmimeIssuer(asking.issuer.fingerprint256, current_password);
      }
    },
    onSuccess: (answer, { asking }) => {
      setAsking(null);
      void client.invalidateQueries({ queryKey: smimeAdminQueryOptions.queryKey });
      // The administrator's own accounts may sign now, or no longer.
      void client.invalidateQueries({ queryKey: mailQueryKeys.accounts });
      if (asking.kind === 'servers') { setServers(asking.servers.join('\n')); toast({ title: 'Mail servers saved' }); return; }
      if (asking.kind === 'remove') {
        const { results: outcomes, accounts } = answer as SmimeRemoveResponse;
        setRemoving(new Set());
        focusAfter.current = removeStatus;
        setRemoval({ removed: outcomes.filter(entry => entry.outcome === 'removed').length, refused: outcomes.filter(entry => entry.outcome === 'owner_only').length,
          gone: outcomes.filter(entry => entry.outcome === 'not_found').length, chosen: outcomes.length,
          without: accounts.filter(account => !account.signing_certificate_id).map(accountWho),
          // What signs now was marked Replaced before: the newer one is gone.
          older: accounts.filter(account => account.signing_certificate_id && asking.replaced.includes(account.signing_certificate_id)).map(accountWho) });
        return;
      }
      if (asking.kind !== 'import') { toast({ title: asking.kind === 'trust' ? 'Issuer trusted' : 'Issuer removed' }); return; }
      const imported = answer as SmimeImportResult[];
      const { retry, confirm } = asking;
      if (confirm) {
        // No notice: each row says what became of it.
        setResults(confirmed(imported, asking.files, confirm.rows));
        setConfirming(new Set());
        focusAfter.current = confirmStatus;
        return;
      }
      const rows = imported.map((result, index) => toRow(result, asking.files[index], asking.password));
      if (retry !== undefined) { setResults(previous => (previous ?? []).map((row, index) => index === retry ? rows[0] ?? row : row)); return; }
      setResults([...rows, ...asking.skipped]);
      setRetryPasswords({});
      setConfirming(new Set());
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

  const listed = [...new Set(servers.split(/[\s,]+/).filter(Boolean).map(entry => entry.toLowerCase()))];
  const serversProblem = listed.map(mailServerProblem).find(Boolean) ?? (listed.length > 50 ? 'At most 50 mail servers can be listed.' : null);

  // One row per account that waited, across every file of the import; `key` is the file's row and the account.
  const waiting: AccountLine[] = (results ?? []).flatMap((row, index) => row.accounts.filter(account => account.waits).map(account => {
    const open = account.outcome === 'address_not_confirmed';
    const login = row.addresses.includes(host(account.username)), server = (row.servers ?? []).includes(host(account.imap_host));
    const outcome = accountOutcome(account.outcome);
    return { ...account, key: `${index}:${account.mail_account_id}`, fixed: !open, who: `${accountWho(account)}, from ${row.name}`,
      under: <span className="break-all font-mono">{row.name}</span>,
      loginNote: open && !login ? 'Not the address in the certificate' : undefined, serverNote: open && !server ? 'Not one of your mail servers' : undefined,
      state: open ? <span className="text-warning">{login && server ? 'Not confirmed: it has not signed in to its mail server yet' : 'Not confirmed'}</span> : <span className={TONES[outcome.tone]}>{outcome.text}</span> };
  }));
  const installChosen = () => {
    const picked = waiting.filter(line => !line.fixed && confirming.has(line.key));
    const rows = [...new Set(picked.map(line => Number(line.key.split(':')[0])))].filter(index => results?.[index]?.held);
    const sent = rows.map(index => ({ name: results![index].name, data_base64: results![index].held!, password: results![index].heldPassword,
      install_anyway: picked.filter(line => line.key.startsWith(`${index}:`)).map(line => line.mail_account_id) }));
    setAsking({ kind: 'import', files: sent, password: '', signByDefault, skipped: [], confirm: { rows, names: picked.map(line => line.who!) } });
  };

  const wanted = filter.trim().toLowerCase();
  const shown = data.certificates.filter(certificate => (!wanted || [certificate.full_name, certificate.username, certificate.email_address, certificate.imap_host, certificate.issuer].some(text => text?.toLowerCase().includes(wanted)))
    && (!(only.expired || only.replaced) || (only.expired && certificate.expiry === 'expired') || (only.replaced && certificate.replaced)));
  const installed: AccountLine[] = shown.map(certificate => {
    const expiry = expiryWords(certificate);
    return { ...certificate, key: certificate.id, who: certificateWho(certificate),
      note: <>Issued by {certificate.issuer}{certificate.issuer_trusted ? '' : ', which this server does not know'}.{' '}
        Installed by {certificate.source === 'admin' ? 'an administrator' : 'the person'}.{!certificate.can_sign && ' Cannot sign.'}</>,
      state: <><span className={expiry.className}>{expiry.text}</span>{certificate.replaced && <span className="block font-medium">Replaced</span>}</> };
  });
  // A certificate that went meanwhile is no longer chosen.
  const chosen = data.certificates.filter(certificate => removing.has(certificate.id));
  const toggle = (which: 'expired' | 'replaced', label: string) => {
    const matches = data.certificates.filter(certificate => which === 'expired' ? certificate.expiry === 'expired' : certificate.replaced).length;
    return <Button type="button" size="sm" variant={only[which] ? 'secondary' : 'outline'} aria-pressed={only[which]} onClick={() => setOnly({ ...only, [which]: !only[which] })}>{label} ({matches})</Button>;
  };
  const link = cn(ROW_LINK, 'text-accent underline underline-offset-2');
  const words = asking && dialogWords(asking);
  const named = asking?.kind === 'remove' ? asking.certificates.map(certificateWho) : asking?.kind === 'import' ? asking.confirm?.names : undefined;

  return (
    <>
      <p className="mb-8 max-w-prose text-sm text-muted-foreground">
        With a certificate, a mail account signs its messages (S/MIME), and recipients see that a message comes from that address and was not changed on the way.{' '}
        {data.available ? <>This server signs and checks with {data.version}.</> : <span className="text-warning">OpenSSL is not available on this server: nothing can be installed, signed or checked.</span>}
      </p>

      <SettingsSection className={FORM} title="Organisation mail servers" description="Certificates install by themselves only on accounts that sign in to one of these servers; every other account waits for your confirmation below.">
        <SettingsRow stack label="Host names, one per line" htmlFor={`${id}-servers`} description={data.mail_servers.length === 0 ? 'No server is listed yet: every certificate waits for your confirmation.' : undefined}>
          <Textarea id={`${id}-servers`} className="min-h-[5.5rem] font-mono sm:max-w-md" spellCheck={false} autoCapitalize="none" placeholder="mail.example.org"
            aria-invalid={serversProblem ? true : undefined} aria-describedby={serversProblem ? `${id}-servers-problem` : undefined} value={servers} onChange={event => setServers(event.target.value)} />
          <Button variant="outline" className="self-end" disabled={!!serversProblem || listed.join() === data.mail_servers.join()} onClick={() => setAsking({ kind: 'servers', servers: listed })}>Save…</Button>
          {serversProblem && <p id={`${id}-servers-problem`} role="alert" className="w-full text-sm text-destructive">{serversProblem}</p>}
        </SettingsRow>
      </SettingsSection>

      <SettingsSection className={FORM} title="Install certificates" description="Each .p12 or .pfx file is installed on the mail accounts whose login its certificate names. Installing asks for your password.">
        <SettingsBlock>
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-input px-3 py-3"
            onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files); }}>
            <input ref={picker} type="file" multiple accept=".p12,.pfx,application/x-pkcs12" className="sr-only" tabIndex={-1} aria-label="Certificate files"
              onChange={event => { choose(event.target.files); event.target.value = ''; }} />
            <Button type="button" variant="outline" onClick={() => picker.current?.click()}>Choose files…</Button>
            <p className="min-w-0 flex-1 text-sm text-muted-foreground" role="status">
              {files.length === 0 ? 'Or drop the files here. Up to 50 at once.'
                : files.length > MAX_FILES ? <span className="text-destructive">{count(files.length, 'file')} chosen. At most {MAX_FILES} can be installed at once.</span>
                : <span className="break-words text-foreground">{files.length <= 3 ? files.map(file => file.name).join(', ') : `${count(files.length, 'file')} chosen`}</span>}
            </p>
          </div>
        </SettingsBlock>
        <SettingsRow label="Password for all files" htmlFor={`${id}-password`} description="A file with another password can be tried again on its own row afterwards.">
          <Input id={`${id}-password`} type="password" autoComplete="new-password" className="w-full sm:w-64" value={password} onChange={event => setPassword(event.target.value)} />
        </SettingsRow>
        <SettingsRow label="Sign new messages by default on these accounts" htmlFor={`${id}-sign`} description="Each person can still switch signing off, for one message or for their account.">
          <Switch id={`${id}-sign`} checked={signByDefault} onCheckedChange={setSignByDefault} />
        </SettingsRow>
        <SettingsRow label="Also install expired certificates" htmlFor={`${id}-expired`} description="To open older encrypted mail. They never sign.">
          <Switch id={`${id}-expired`} checked={installExpired} onCheckedChange={setInstallExpired} />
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
                  {row.outcome === 'wrong_password' && row.held && (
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

      {waiting.length > 0 && (
        <SettingsSection title="Address not confirmed" description="These accounts name a certificate's address, but nothing confirmed that it is theirs: the login is another address, the mail server is not one of yours, or the account has not signed in yet. Untick the ones that are not right, then install for the rest.">
          <SmimeAccountTable label="Accounts with an address that is not confirmed" stateHeading="Result" lines={waiting} selected={confirming} onSelect={setConfirming} statusRef={confirmStatus}
            action={<Button disabled={!data.available || !waiting.some(line => !line.fixed && confirming.has(line.key))} onClick={installChosen}>Install for selected…</Button>} />
        </SettingsSection>
      )}

      <SettingsSection title="Installed certificates" description="Those that have expired or expire soon come first.">
        {data.certificates.length > 0 && <SettingsBlock className="flex flex-wrap items-center gap-2">
          <Input type="search" aria-label="Filter certificates" placeholder="Filter by person, address, server or issuer" className="w-full sm:w-80" value={filter} onChange={event => setFilter(event.target.value)} />
          {toggle('expired', 'Expired')}{toggle('replaced', 'Replaced')}
        </SettingsBlock>}
        {removal && <SettingsBlock>
          <div role="status" className="space-y-1 text-sm">
            <p>Removed {removal.gone ? `${removal.removed} of ${count(removal.chosen, 'certificate')}; ${removal.gone} ${removal.gone === 1 ? 'was' : 'were'} already gone` : count(removal.removed, 'certificate')}.{removal.refused > 0 && ` ${count(removal.refused, 'certificate')} of an administrator's account stayed: only the owner changes those.`}</p>
            {removal.without.length > 0 && <p className="break-words text-warning">Without a signing certificate now: {removal.without.join('; ')}.</p>}
            {removal.older.length > 0 && <p className="break-words text-warning">An older certificate signs again for: {removal.older.join('; ')}.</p>}
          </div>
        </SettingsBlock>}
        {shown.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{data.certificates.length ? 'No certificate matches.' : 'No certificates yet.'}</p></SettingsBlock>
          : <SmimeAccountTable label="Installed certificates" stateHeading="Valid until" lines={installed} selected={new Set(chosen.map(certificate => certificate.id))} onSelect={setRemoving} statusRef={removeStatus}
            action={<Button variant="outline" className="text-destructive hover:text-destructive" disabled={chosen.length === 0}
              onClick={() => setAsking({ kind: 'remove', certificates: chosen, replaced: data.certificates.filter(certificate => certificate.replaced).map(certificate => certificate.id) })}>Remove selected…</Button>} />}
      </SettingsSection>

      <SettingsSection className={FORM} title="Trusted issuers" description="A signature counts as confirmed when a trusted issuer vouches for the sender's certificate. The public authorities this server already knows need no entry; add your organisation's own or a partner's.">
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

      <PasswordConfirmDialog open={asking !== null} onClose={() => setAsking(null)} pending={act.isPending} destructive={words?.destructive}
        title={words?.title ?? ''} description={words?.description ?? ''} actionLabel={words?.action ?? ''}
        onConfirm={current_password => { if (asking) act.mutate({ asking, current_password }); }}
        onCloseAutoFocus={event => { const to = focusAfter.current?.current; focusAfter.current = null; if (to) { event.preventDefault(); to.focus(); } }}>
        {named && <ul aria-label="Selected accounts" className="max-h-40 overflow-y-auto rounded-md border border-border px-3 py-2 text-sm">
          {named.map((who, index) => <li key={index} className="break-words">{who}</li>)}
        </ul>}
      </PasswordConfirmDialog>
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
      <PageBody>
        {!allowed ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
          : query.isLoading ? <LoadingState label="Loading the certificates…" />
          : query.error || !query.data ? <ErrorState title="Could not load the certificates" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          : <Certificates key={user?.id} data={query.data} />}
      </PageBody>
    </PageShell>
  );
};

export default AdminSmime;
