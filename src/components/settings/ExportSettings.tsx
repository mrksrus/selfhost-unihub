import { Fragment, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, FileDown, Loader2, Square, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionScope } from '@/lib/session-scope';
import { useAuth } from '@/contexts/useAuth';
import { EXPORT_ACTIVE, OPEN_EXPORT, exportApi, exportQueryKeys, type ExportJob, type ExportSection } from '@/lib/export-api';
import { RevealAlreadyShown, RevealUncertain } from '@/lib/reveal-once';
import { ApiError } from '@/lib/api-error';
import { copyText, downloadTicket, saveFile } from '@/lib/platform';
import { jobPollInterval } from '@/lib/job-polling';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PolicyNote } from '@/components/ui/policy-note';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { t } from '@/i18n';
import { formatDate, formatBytes } from '@/i18n/format';

// Settings › Export my data: a copy of the person's own data in formats other
// apps read (.eml, .vcf, .ics, audio), in a password-protected ZIP. It cannot
// be loaded back; the administrator's backup protects the installation. The
// server decides what may be exported: a data.export rule greys Create with
// its reason, while existing exports stay downloadable and deletable. The
// password is shown once, before the first download, and a ready export is
// removed after the server's number of days.

const formatWhen = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const formatDay = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'long' });
const SECTION_LABELS: Record<ExportSection, string> = { mail: t('Mail'), contacts: t('Contacts'), calendar: t('Calendar and ToDo'), recordings: t('Recordings and Music') };
const PHASES: Record<string, string> = { queued: t('Waiting'), collecting: t('Collecting'), encrypting: t('Encrypting'), cancelling: t('Stopping') };
const NO_JOBS: ExportJob[] = [];

export default function ExportSettings({ active }: { active: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const scope = useSessionScope();
  const client = useQueryClient();
  const enabled = !!user && active;
  const capabilitiesQuery = useQuery({ queryKey: exportQueryKeys.capabilities, queryFn: ({ signal }) => exportApi.capabilities(signal), enabled });
  const jobsQuery = useQuery({ queryKey: exportQueryKeys.jobs, queryFn: ({ signal }) => exportApi.jobs(signal), enabled,
    refetchInterval: query => jobPollInterval(query.state.data, active, 3000) });
  const capabilities = capabilitiesQuery.data;
  const jobs = jobsQuery.data ?? NO_JOBS;
  const sections = capabilities?.sections ?? [];
  const refresh = () => { void client.invalidateQueries({ queryKey: exportQueryKeys.jobs }); };
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });

  // Every section the person has, unless they took one out.
  const [left, setLeft] = useState<ExportSection[]>([]);
  const chosen = sections.map(section => section.id).filter(id => !left.includes(id));
  const toggle = (id: ExportSection) => setLeft(current => current.includes(id) ? current.filter(entry => entry !== id) : [...current, id]);
  const [providerCopies, setProviderCopies] = useState(false);
  const allowed = capabilities?.allowed === true;

  const create = useSessionMutation({
    mutationFn: () => exportApi.create({ sections: chosen, provider_copies: providerCopies }),
    onSuccess: () => { refresh(); toast({ title: t('Export started'), description: t('It shows below while it is made.') }); },
    onError: (error: Error) => {
      // A rule this page did not know yet: the server's words, and the capabilities read again.
      if (error instanceof ApiError && error.code === 'POLICY_FORBIDS') void client.invalidateQueries({ queryKey: exportQueryKeys.capabilities });
      failed(t('Could not start the export'))(error);
    },
  });
  const cancel = useSessionMutation({ mutationFn: (job: ExportJob) => exportApi.cancel(job.id), onSuccess: refresh, onError: failed(t('Could not stop the export')) });
  const remove = useSessionMutation({ mutationFn: (job: ExportJob) => exportApi.delete(job.id), onSuccess: () => { refresh(); toast({ title: t('Export deleted') }); }, onError: failed(t('Could not delete the export')) });
  // The ticket goes to the browser or the app only in the session-guarded callback: a late answer starts no download.
  const download = useSessionMutation({ mutationFn: (job: ExportJob) => exportApi.download(job), onSuccess: ticket => downloadTicket(ticket), onError: failed(t('Could not download the export')) });

  // The password, shown once before the first download. The dialog cannot be
  // dismissed while the reveal runs or until the shown password is saved, and
  // an answer shows only for the export it was asked for. A reveal that was
  // refused, lost or already used keeps the dialog open with what happened.
  const [passwordJob, setPasswordJob] = useState<ExportJob | null>(null);
  const passwordJobNow = useRef<ExportJob | null>(null);
  // Counts up on every open and close: a Copy or Save that finishes later acknowledges nothing.
  const opening = useRef(0);
  const [password, setPassword] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<{ kind: 'uncertain' | 'already_shown' | 'refused'; message: string } | null>(null);
  const openPassword = (job: ExportJob) => { opening.current++; passwordJobNow.current = job; setPasswordJob(job); setPassword(null); setSaved(false); setProblem(null); };
  const closePassword = () => { opening.current++; passwordJobNow.current = null; setPasswordJob(null); setPassword(null); setSaved(false); setProblem(null); };
  const reveal = useSecretMutation({
    mutationFn: (job: ExportJob) => exportApi.revealPassword(job.id),
    onSuccess: (shown, job) => { refresh(); if (passwordJobNow.current?.id === job.id) setPassword(shown); },
    onError: (error, job) => {
      refresh();
      const kind = error instanceof RevealUncertain ? 'uncertain' : error instanceof RevealAlreadyShown ? 'already_shown' : 'refused';
      if (passwordJobNow.current?.id === job.id) setProblem({ kind, message: error.message });
      else failed(t('Could not show the password'))(error);
    },
  });
  const thisOpening = () => { const at = opening.current; return () => !scope.ended && opening.current === at; };
  const savePassword = () => {
    if (!active || !passwordJob || !password) return;
    const still = thisOpening();
    const blob = new Blob([`UniHub export: ${formatWhen(passwordJob.created_at)}\nPassword: ${password}\n`], { type: 'text/plain;charset=utf-8' });
    saveFile(blob, `unihub-export-${passwordJob.id}-password.txt`).then(() => { if (still()) setSaved(true); })
      .catch(() => { if (still()) toast({ title: t('Could not save the file'), variant: 'destructive' }); });
  };
  const copyPassword = () => {
    if (!active || !password) return;
    const still = thisOpening();
    void copyText(password).then(copied => { if (still()) { setSaved(copied); toast({ title: copied ? t('Copied') : t('Could not copy'), variant: copied ? undefined : 'destructive' }); } });
  };
  const stays = reveal.isPending || (!!password && !saved);
  const openDownload = (job: ExportJob) => {
    if (job.password_available) openPassword(job);
    else if (job.password_revealed) download.mutate(job);
    else toast({ title: t('The password is not available'), description: t('Delete this export and make a new one.'), variant: 'destructive' });
  };

  const touchesProviders = chosen.includes('mail') || chosen.includes('calendar');
  const busy = create.isPending;

  return (<>
    <div className="mb-8 space-y-3">
      <p className="max-w-prose text-sm text-muted-foreground">
        {t('A copy of your data in formats other apps read. It cannot be loaded back into UniHub; your administrator\'s backup protects the installation.')}
      </p>
      {capabilitiesQuery.error && <ErrorState title={t('Could not check what can be exported')} error={capabilitiesQuery.error} onRetry={() => void capabilitiesQuery.refetch()} retrying={capabilitiesQuery.isFetching} />}
      {capabilitiesQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">{t('Checking what can be exported…')}</p>}
    </div>

    <SettingsSection title={t('Create an export')} description={t('Not in an export: chats (end-to-end encrypted), what others share with you, and settings.')}>
      <SettingsRow stack label={t('What to export')} description={capabilities && sections.length === 0 ? t('Every module is off for you: there is nothing to export.') : undefined}>
        <div className="flex flex-wrap gap-2">
          {sections.map(section => {
            const on = chosen.includes(section.id);
            return <Button key={section.id} type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} disabled={!allowed || busy} onClick={() => toggle(section.id)}>{SECTION_LABELS[section.id] ?? section.label}</Button>;
          })}
        </div>
      </SettingsRow>
      <SettingsRow label={t('Include mail and calendar entries my providers also hold')} htmlFor="export-provider-copies"
        description={t('Mail of Download-mode accounts is always in. This adds the mail of Sync-mode accounts and the calendars of calendar servers, which your providers keep anyway.')}>
        <Switch id="export-provider-copies" checked={providerCopies} onCheckedChange={setProviderCopies} disabled={!allowed || busy || !touchesProviders} />
      </SettingsRow>
      <SettingsBlock className="flex flex-col items-start gap-1 sm:items-end">
        <Button onClick={() => create.mutate()} disabled={!allowed || busy || chosen.length === 0}>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <FileDown aria-hidden="true" />}{t('Create export')}
        </Button>
        {capabilities && !allowed && <PolicyNote reason={capabilities.reason ?? t('Your administrator does not allow exports.')} />}
      </SettingsBlock>
    </SettingsSection>

    <SettingsSection title={t('Exports on this server')} description={capabilities ? t('Removed {keep_days} days after they are ready. Creating one does not download it to this device.', { keep_days: capabilities.keep_days }) : undefined}>
      {jobsQuery.isLoading ? <SettingsBlock><LoadingState compact label={t('Loading exports…')} /></SettingsBlock>
        : jobsQuery.error && jobs.length === 0 ? <SettingsBlock><ErrorState title={t('Could not load the exports')} error={jobsQuery.error} onRetry={() => void jobsQuery.refetch()} retrying={jobsQuery.isFetching} /></SettingsBlock>
        : jobs.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('No exports yet.')}</p></SettingsBlock>
        : jobs.map(job => {
          const running = EXPORT_ACTIVE.includes(job.status);
          const title = job.sections.map(id => SECTION_LABELS[id] ?? id).join(', ');
          const meta = [
            running ? `${PHASES[job.phase] ?? t('Working')} ${job.progress}%` : job.status === 'ready' ? null : job.status === 'failed' ? t('Failed') : t('Stopped'),
            formatWhen(job.completed_at ?? job.created_at),
            job.file_size ? formatBytes(job.file_size) : null,
            job.provider_copies ? t('with provider copies') : null,
            job.status === 'ready' && job.expires_at ? t('removed {day}', { day: formatDay(job.expires_at) }) : null,
          ].filter(Boolean);
          return (
            <div key={job.id} className="space-y-2 px-3.5 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{title}</p>
                  {/* A narrow row breaks the line between its parts only. */}
                  <p className="text-xs text-muted-foreground">{meta.map((part, index) => <Fragment key={index}><span className="whitespace-nowrap">{part}{index < meta.length - 1 && ' ·'}</span>{' '}</Fragment>)}</p>
                  {job.error && <p className="text-xs text-destructive">{job.error}</p>}
                  {job.downloaded_at && <p className="mt-1 max-w-prose text-xs text-muted-foreground">{OPEN_EXPORT}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1 touch:gap-3">
                  {job.status === 'ready' && <Button variant="outline" size="sm" onClick={() => openDownload(job)} disabled={download.isPending} aria-label={t('Download {title}', { title })}><Download aria-hidden="true" />{t('Download')}</Button>}
                  {running
                    ? <Button variant="outline" size="sm" onClick={() => cancel.mutate(job)} disabled={job.status === 'cancelling'} aria-label={t('Stop {title}', { title })}><Square aria-hidden="true" />{t('Stop')}</Button>
                    : <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove.mutate(job)} disabled={remove.isPending} aria-label={t('Delete {title}', { title })}><Trash2 aria-hidden="true" />{t('Delete')}</Button>}
                </div>
              </div>
              {running && <Progress value={job.progress} aria-label={t('{title} progress', { title })} />}
            </div>
          );
        })}
    </SettingsSection>

    {active && <Dialog open={!!passwordJob} onOpenChange={open => { if (!open && !stays) closePassword(); }}>
      <DialogContent onEscapeKeyDown={event => { if (stays) event.preventDefault(); }} onPointerDownOutside={event => { if (stays) event.preventDefault(); }}
        onInteractOutside={event => { if (stays) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{t('Export password')}</DialogTitle>
          <DialogDescription>{t('The export opens only with this password. It is shown once; save it somewhere safe before downloading.')}</DialogDescription>
        </DialogHeader>
        {password ? (
          <div className="space-y-3">
            <p className="select-all break-all rounded-field bg-muted p-3 font-mono text-sm" aria-label={t('Export password')}>{password}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={copyPassword}><Copy aria-hidden="true" />{t('Copy')}</Button>
              <Button variant="outline" size="sm" onClick={savePassword}><Download aria-hidden="true" />{t('Save as file')}</Button>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-accent" checked={saved} onChange={event => setSaved(event.target.checked)} />
              <span>{t('I have saved the password.')}</span>
            </label>
            <p className="text-xs text-muted-foreground">{OPEN_EXPORT}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closePassword} disabled={!saved}>{t('Close')}</Button>
              <Button disabled={!saved || download.isPending} onClick={() => { if (passwordJob) download.mutate(passwordJob); closePassword(); }}>
                <Download aria-hidden="true" />{t('Download export')}
              </Button>
            </div>
          </div>
        ) : problem ? (
          <div className="space-y-3">
            <div role="alert" className="space-y-2 text-sm">
              <p className="font-medium text-destructive">
                {problem.kind === 'uncertain' ? problem.message : problem.kind === 'already_shown' ? t('The password was already shown and cannot be shown again.') : t('The password was not shown.')}
              </p>
              {problem.kind === 'uncertain' && <p className="text-muted-foreground">{t('The server shows the password once and may have counted this attempt. Try again; if it answers that the password was already shown, it is lost.')}</p>}
              {problem.kind === 'already_shown' && <p className="text-muted-foreground">{t('Without the password this export cannot be opened. Delete it and create a new one.')}</p>}
              {problem.kind === 'refused' && <p className="text-muted-foreground">{problem.message}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closePassword}>{t('Close')}</Button>
              {problem.kind !== 'already_shown' && <Button onClick={() => { if (passwordJob) { setProblem(null); reveal.mutate(passwordJob); } }}>{t('Try again')}</Button>}
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={closePassword} disabled={reveal.isPending}>{t('Cancel')}</Button>
            <Button onClick={() => passwordJob && reveal.mutate(passwordJob)} disabled={reveal.isPending}>
              {reveal.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Show the password')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>}
  </>);
}
