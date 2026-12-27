import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, RotateCcw } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { hasCode } from '@/lib/api-error';
import {
  dismissLastRestore, finishFirstRun, pollRestore, serverAnswers, firstRunQueryKey, instanceBackupQueryKey, instanceBackupQueryOptions, pastedKeyFingerprint, restoreQueryKey, restoreStatus, shortFingerprint, startRestore,
  type InstanceRestoreCandidate,
} from '@/lib/instance-backup-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioRow } from '@/components/ui/radio';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { t } from '@/i18n';
import { formatDate, formatNumber } from '@/i18n/format';
import { rich } from '@/i18n/rich';

// The first run of a new installation (D267, D271): its owner, alone and
// signed in, chooses to start empty or to restore a backup from the backup
// folder. Shown instead of every page while the first run is open. The
// server checks the whole file with the key before it replaces anything,
// then restarts; the page follows the check, waits for the server to come
// back and opens the sign-in page.

const POLL_MS = 2000;
const formatDay = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const formatBytes = (bytes: number) => bytes < 1024 ** 3 ? `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB` : `${formatNumber(bytes / 1024 ** 3, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`;
const candidateLine = (candidate: InstanceRestoreCandidate) =>
  t('{day} · UniHub {version} · {size} · key {key}…', { day: formatDay(candidate.created_at), version: candidate.app_version, size: formatBytes(candidate.size_bytes), key: shortFingerprint(candidate.key_fingerprint) });

type Phase = 'form' | 'checking' | 'restoring' | 'restarting';

export default function FirstRun() {
  const { signOut } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const [phase, setPhase] = useState<Phase>('form');
  const status = useQuery({ queryKey: restoreQueryKey, queryFn: ({ signal }) => restoreStatus(signal), enabled: phase === 'form', retry: false });
  const candidates = status.data?.candidates ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const candidate = candidates.find(entry => entry.file_name === chosen && entry.restorable) ?? null;
  const [key, setKey] = useState('');
  const [password, setPassword] = useState('');
  const [keyProblem, setKeyProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const start = useSessionMutation({
    mutationFn: finishFirstRun,
    onSuccess: answer => { client.setQueryData(instanceBackupQueryKey, answer); client.setQueryData(firstRunQueryKey, false); },
    onError: (error: Error) => {
      // The first run ended meanwhile (another person, a stored file): the app opens as usual.
      if (hasCode(error, 'FIRST_RUN_OVER')) client.setQueryData(firstRunQueryKey, false);
      else toast({ title: t('Could not start'), description: error.message, variant: 'destructive' });
    },
  });
  const restore = useSecretMutation({
    mutationFn: ({ file, keyText, currentPassword }: { file: InstanceRestoreCandidate; keyText: string; currentPassword: string }) =>
      startRestore({ file_name: file.file_name, key: keyText, current_password: currentPassword }),
    onSuccess: () => { setFailure(null); setPhase('checking'); },
    onError: (error: Error, { file, keyText }) => {
      if (hasCode(error, 'INSTANCE_RESTORE_KEY_WRONG')) {
        // Only to say which key was pasted; the server decided.
        void pastedKeyFingerprint(keyText).then(yours => setKeyProblem(yours ? t('This is not the key of this backup. Its key starts {its}; yours starts {yours}.', { its: shortFingerprint(file.key_fingerprint), yours: shortFingerprint(yours) })
          : t('This is not the key of this backup. Its key starts {its}.', { its: shortFingerprint(file.key_fingerprint) })));
      } else if (hasCode(error, 'FIRST_RUN_OVER')) client.setQueryData(firstRunQueryKey, false);
      else setFailure(error.message);
    },
  });
  const dismiss = useSessionMutation({ mutationFn: dismissLastRestore, onSuccess: () => { void client.invalidateQueries({ queryKey: restoreQueryKey }); } });

  // After the start: the check, then the restore (every request but /api/version answers 503), then the restart.
  useEffect(() => {
    if (phase === 'form') return;
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      if (phase === 'restarting') {
        // The restored installation has its own sessions: sign in with an account from the backup.
        if (await serverAnswers()) { window.location.assign('/auth'); return; }
      } else {
        const answer = await pollRestore();
        if (stopped) return;
        if (answer.data?.state === 'failed') { setFailure(answer.data.error ?? t('The backup did not pass the check.')); setPhase('form'); return; }
        if (answer.data?.state === 'restoring' || answer.code === 'RESTORE_IN_PROGRESS') { if (phase !== 'restoring') setPhase('restoring'); }
        // Gone or signed out: the process ended after the restore (a quick one between two polls too).
        else if (!answer.data) { setPhase('restarting'); return; }
      }
      if (!stopped) timer = window.setTimeout(() => { void tick(); }, POLL_MS);
    };
    timer = window.setTimeout(() => { void tick(); }, POLL_MS);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [phase]);

  // A page opened again while the server checks or restores follows it; a failed check shows its reason.
  const serverState = status.data?.state;
  useEffect(() => { if (serverState === 'checking' || serverState === 'restoring') setPhase(serverState); }, [serverState]);
  const shownFailure = failure ?? (serverState === 'failed' ? status.data?.error ?? null : null);
  const working = phase !== 'form';
  const lastRestore = status.data?.last_restore;
  const folder = useQuery(instanceBackupQueryOptions).data?.destination ?? t('the backup folder');

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg">
        <div className="mb-8 flex flex-col items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent text-lg font-semibold text-accent-foreground">{t('U')}</span>
          <h1 className="text-2xl font-semibold tracking-tight">{t('Set up this installation')}</h1>
        </div>
        <Card>
          <CardContent className="space-y-6 pt-6">
            {working ? (
              <div role="status" className="flex items-start gap-3 text-sm">
                <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin" />
                <p>{phase === 'checking' ? t('Checking the whole backup…') : t('Restoring. UniHub restarts when it is done; sign in with an account from the backup.')}</p>
              </div>
            ) : <>
              {lastRestore && !lastRestore.ok && (
                <div role="alert" className="space-y-2 rounded-field bg-destructive/10 px-3 py-2 text-sm">
                  <p>{rich('The restore of <b>{file}</b> did not finish: {reason}. This installation is empty again.', { b: text => <span className="break-all font-mono">{text}</span> }, { file: lastRestore.file, reason: lastRestore.error ?? t('no reason was recorded') })}</p>
                  <Button variant="outline" size="sm" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>{t('Dismiss')}</Button>
                </div>
              )}
              <section aria-labelledby={`${id}-start`} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 id={`${id}-start`} className="text-sm font-medium">{t('Start with an empty installation')}</h2>
                  <p className="text-sm text-muted-foreground">{t('Daily backups start on their own; save their key under Admin › Backups.')}</p>
                </div>
                <Button className="shrink-0" disabled={start.isPending || restore.isPending} onClick={() => start.mutate()}>
                  {start.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Start')}
                </Button>
              </section>
              <section aria-labelledby={`${id}-restore`} className="space-y-3">
                <div>
                  <h2 id={`${id}-restore`} className="text-sm font-medium">{t('Restore from a backup')}</h2>
                  <p className="text-sm text-muted-foreground">{t('A backup file brings its own owner account, people and rules. Restore only a file you trust.')}</p>
                </div>
                {status.isLoading ? <LoadingState compact label={t('Looking for backups…')} />
                  : status.error ? <ErrorState title={t('Could not look for backups')} error={status.error} onRetry={() => void status.refetch()} retrying={status.isFetching} />
                  : candidates.length === 0 ? <div className="space-y-2 text-sm text-muted-foreground">
                    <p>{t('No backup in {folder}. Copy a .uhib file there, readable by uid 10001, and reload.', { folder })}</p>
                    <Button variant="outline" size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}><RotateCcw aria-hidden="true" />{t('Reload')}</Button>
                  </div>
                  : <form className="space-y-4" onSubmit={event => {
                    event.preventDefault();
                    if (!candidate || !key.trim() || !password) return;
                    setKeyProblem(null); setFailure(null);
                    restore.mutate({ file: candidate, keyText: key, currentPassword: password });
                    setPassword('');
                  }}>
                    <fieldset className="space-y-1">
                      <legend className="mb-1 text-sm text-muted-foreground">{t('Backups found in {folder}:', { folder })}</legend>
                      {candidates.map(entry => (
                        <RadioRow key={entry.file_name} id={`${id}-${entry.file_name}`} name={`${id}-file`} value={entry.file_name}
                          checked={chosen === entry.file_name} disabled={!entry.restorable || restore.isPending}
                          onChange={() => { setChosen(entry.file_name); setKeyProblem(null); }}
                          label={candidateLine(entry)} description={entry.restorable ? undefined : t('Made by a newer UniHub; update first.')} />
                      ))}
                    </fieldset>
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-key`}>{t('Backup key')}</Label>
                      <Input id={`${id}-key`} value={key} autoComplete="off" spellCheck={false} className="font-mono" placeholder={t('Paste the key')}
                        aria-invalid={!!keyProblem} aria-describedby={keyProblem ? `${id}-key-problem` : undefined}
                        onChange={event => { setKey(event.target.value); setKeyProblem(null); }} />
                      {keyProblem && <p id={`${id}-key-problem`} role="alert" className="text-sm text-destructive">{keyProblem}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-password`}>{t('Your password')}</Label>
                      <Input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} />
                    </div>
                    {shownFailure && <p role="alert" className="text-sm text-destructive">{shownFailure}</p>}
                    <div className="flex justify-end">
                      <Button type="submit" disabled={!candidate || !key.trim() || !password || restore.isPending || start.isPending}>
                        {restore.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Restore and restart')}
                      </Button>
                    </div>
                  </form>}
              </section>
            </>}
          </CardContent>
        </Card>
        {!working && <div className="mt-4 flex justify-center"><Button variant="ghost" size="sm" onClick={() => void signOut()}>{t('Sign out')}</Button></div>}
      </div>
    </div>
  );
}
