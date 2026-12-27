import { useId, useState } from 'react';
import { can } from '@/lib/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, Loader2, Play } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import {
  holdsOldChatHistory, INSTANCE_BACKUP_KEEP_MAX, keyLostHere, INSTANCE_BACKUP_KEEP_MIN, dismissLastRestore, instanceBackupQueryKey, instanceBackupQueryOptions, instanceBackupTicket, localTimeOf,
  personalBackupsQueryKey, personalBackupsStatus, backupsOffReason, removeOldChatBackups, removePersonalBackups, runInstanceBackup, saveInstanceBackupSchedule, shortFingerprint,
  type InstanceBackupRun, type InstanceBackupSchedule, type KeyLost, type PersonalBackupsRemoveResponse,
} from '@/lib/instance-backup-api';
import { downloadTicket } from '@/lib/platform';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { BackupKeyDialog } from '@/components/admin/BackupKeyDialog';
import { t, tc, tn } from '@/i18n';
import { rich } from '@/i18n/rich';
import { formatDayTime, formatFixed } from '@/components/admin/person-words';
import { HelpLink } from '@/help/HelpLink';

// Admin › Backups: the whole installation, encrypted with the backup key,
// into a folder of this server's storage (or INSTANCE_BACKUP_DIR), daily
// unless switched off. The key is the one thing an administrator must not
// click past, so its card is the page's only loud element. The folder and an
// environment key are read-only; every change asks for the password. A new
// installation's owner restores on the first-run page; later restores are a
// command in the image.

const formatBytes = (bytes: number) => bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 ** 3 ? `${formatFixed(bytes / 1024 ** 2)} MB` : `${formatFixed(bytes / 1024 ** 3, 2)} GB`;
const formatWhen = formatDayTime;
const RUN_STATUS: Record<InstanceBackupRun['status'], string> = { running: t('Running'), succeeded: t('Succeeded'), failed: t('Failed') };
const KEEP_MIN = INSTANCE_BACKUP_KEEP_MIN;
const KEEP_MAX = INSTANCE_BACKUP_KEEP_MAX;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEY_LOST: Record<KeyLost, string> = {
  uncertain: t('The key was shown but did not arrive. Replace it and save the new one.'),
  already: t('The key was already shown, here or to another administrator. If it was not saved, replace it and save the new one.'),
  unsaved: t('The key was shown but its saving was not confirmed. If it was not saved, replace it and save the new one.'),
};

const fileName = (text: string) => <span className="break-all font-mono">{text}</span>;

function runLine(run: InstanceBackupRun) {
  return [RUN_STATUS[run.status], formatWhen(run.finished_at ?? run.started_at), run.size_bytes ? formatBytes(run.size_bytes) : null,
    run.trigger !== 'manual' ? t('scheduled') : run.actor_email ? t('started by {name}', { name: run.actor_email }) : t('started by an administrator'), run.removed ? t('file removed') : null].filter(Boolean).join(' · ');
}
// A run from before the copies were counted cannot say whether it holds any.
const oldChatMark = (run: InstanceBackupRun) => run.legacy_chat_copies === null ? t('From before 0.40.14: chat history in it is under the old encryption') : t('Holds chat history under the old encryption');

/** What the clean-up did, in one sentence. */
function removedLine(result: PersonalBackupsRemoveResponse) {
  return [tn('{count} file removed', '{count} files removed', result.removed), result.gone ? t('{count} already gone', { count: result.gone }) : null,
    result.refused ? tn('{count} left because it is not recognised or a link', '{count} left because they are not recognised or a link', result.refused) : null,
    result.failed ? t('{count} could not be removed (try again)', { count: result.failed }) : null].filter(Boolean).join(' · ') + '.';
}

/** The fields of the settings dialog, checked before the password is asked for. */
function ScheduleFields({ value, onChange, timeZone }: { value: InstanceBackupSchedule; onChange: (next: InstanceBackupSchedule) => void; timeZone?: string | null }) {
  const id = useId();
  const local = localTimeOf(value.time_utc, timeZone);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex items-center justify-between gap-3 sm:col-span-2">
        <Label htmlFor={`${id}-scheduled`}>{t('Daily backup')}</Label>
        <Switch id={`${id}-scheduled`} checked={value.scheduled} onCheckedChange={scheduled => onChange({ ...value, scheduled })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-time`}>{t('Time (UTC)')}</Label>
        <Input id={`${id}-time`} type="time" required step={60} value={value.time_utc} onChange={event => onChange({ ...value, time_utc: event.target.value })} />
        <p className="text-xs text-muted-foreground">{local ? t('{local} for you.', { local }) : t('Hours and minutes, UTC.')}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-keep`}>{t('Backups kept')}</Label>
        <Input id={`${id}-keep`} type="number" required min={KEEP_MIN} max={KEEP_MAX} inputMode="numeric" value={value.keep} onChange={event => onChange({ ...value, keep: Number(event.target.value) })} />
        <p className="text-xs text-muted-foreground">{t('The oldest beyond this number is removed after a verified success.')}</p>
      </div>
      <div className="flex items-center justify-between gap-3 sm:col-span-2">
        <Label htmlFor={`${id}-synced`}>{t('Include synced mail')}</Label>
        <Switch id={`${id}-synced`} checked={value.include_synced_mail} onCheckedChange={include_synced_mail => onChange({ ...value, include_synced_mail })} />
      </div>
    </div>
  );
}

const AdminBackups = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const allowed = can(user, 'server.settings');
  const query = useQuery({ ...instanceBackupQueryOptions, enabled: allowed, refetchInterval: data => data.state.data?.running ? 3000 : false });
  const personal = useQuery({ queryKey: personalBackupsQueryKey, queryFn: ({ signal }) => personalBackupsStatus(signal), enabled: allowed });
  const refresh = () => { void client.invalidateQueries({ queryKey: instanceBackupQueryKey }); };
  const failed = (title: string) => (error: Error) => toast({ title, description: error.message, variant: 'destructive' });
  const run = useMutation({
    mutationFn: runInstanceBackup,
    onSuccess: () => { refresh(); toast({ title: t('Backup started'), description: t('It runs in the background and shows below when it finishes.') }); },
    onError: failed(t('Could not start the backup')),
  });
  const status = query.data;

  // The settings dialog: the fields start from what the server reports at the
  // moment it opens, and stay the administrator's own until Save or Cancel.
  // The status keeps polling while a backup runs; a changed answer must not
  // replace what they are typing.
  const [editing, setEditing] = useState(false);
  const [schedule, setSchedule] = useState<InstanceBackupSchedule>({ scheduled: true, time_utc: '03:30', keep: 14, include_synced_mail: false });
  const openEditor = (change: Partial<InstanceBackupSchedule> = {}) => {
    if (status) setSchedule({ scheduled: status.scheduled, time_utc: status.time_utc, keep: status.keep, include_synced_mail: status.include_synced_mail, ...change });
    setEditing(true);
  };
  const scheduleValid = TIME.test(schedule.time_utc) && Number.isInteger(schedule.keep) && schedule.keep >= KEEP_MIN && schedule.keep <= KEEP_MAX;
  const saveSchedule = useSecretMutation({
    mutationFn: (currentPassword: string) => saveInstanceBackupSchedule(schedule, currentPassword),
    onSuccess: answer => {
      client.setQueryData(instanceBackupQueryKey, answer);
      setEditing(false);
      toast({ title: t('Settings saved'), description: answer.scheduled ? t('Daily at {time} UTC, keeping {keep}.', { time: answer.time_utc, keep: answer.keep }) : t('The daily backup is off.') });
    },
    onError: failed(t('Could not save the settings')),
  });
  const local = status ? localTimeOf(status.time_utc, user?.timezone) : null;

  const [keyDialog, setKeyDialog] = useState<'reveal' | 'replace' | null>(null);
  // The key was shown on the server but may not have been saved here: only a new key helps.
  const [keyLost, setKeyLost] = useState<KeyLost | null>(() => keyLostHere(user?.id));

  const [downloading, setDownloading] = useState<InstanceBackupRun | null>(null);
  // The ticket goes to the browser only in the session-guarded callback: a late answer starts no download.
  const download = useSecretMutation({
    mutationFn: ({ run: entry, password }: { run: InstanceBackupRun; password: string }) => instanceBackupTicket(entry.id, password),
    onSuccess: ticket => { setDownloading(null); downloadTicket(ticket); },
    onError: failed(t('Could not download the backup')),
  });

  const dismiss = useSessionMutation({ mutationFn: dismissLastRestore, onSuccess: answer => client.setQueryData(instanceBackupQueryKey, answer), onError: failed(t('Could not dismiss the note')) });

  const old = status?.kept.legacy ?? 0;
  const [removing, setRemoving] = useState(false);
  const removeOld = useSecretMutation({
    mutationFn: removeOldChatBackups,
    onSuccess: removed => { refresh(); setRemoving(false); toast({ title: tn('{count} backup removed', '{count} backups removed', removed) }); },
    onError: failed(t('Could not remove the backups')),
  });

  const [cleaning, setCleaning] = useState(false);
  const [cleaned, setCleaned] = useState<PersonalBackupsRemoveResponse | null>(null);
  const clean = useSecretMutation({
    mutationFn: removePersonalBackups,
    onSuccess: result => { setCleaned(result); setCleaning(false); void client.invalidateQueries({ queryKey: personalBackupsQueryKey }); },
    onError: failed(t('Could not remove the old personal backups')),
  });
  const leftovers = personal.data;
  const showLeftovers = !!leftovers && (leftovers.files > 0 || !!leftovers.left || !!cleaned);

  const keyCard = status && (keyLost && status.key_source === 'generated'
    ? { text: KEY_LOST[keyLost], action: t('Replace the key…'), how: 'replace' as const }
    : status.key_source === 'generated' && !status.key_shown
      ? { text: t('Backups are encrypted with a key this server made. Without it no backup can be restored, by anyone.'), action: t('Show the key…'), how: 'reveal' as const } : null);

  const body = !allowed ? <p className="text-sm text-muted-foreground">{t('Only administrators can see this page.')}</p>
    : query.isLoading ? <LoadingState label={t('Loading the backups…')} />
    : query.error || !status ? <ErrorState title={t('Could not load the backups')} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
    : (
      <>
        {status.last_restore && !status.last_restore.ok && (
          <div role="alert" className="mb-8 flex flex-col gap-3 rounded-row bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p>{status.last_restore.error
              ? rich('The restore of <code>{file}</code> did not finish: {error}. This installation is empty again.', { code: fileName }, { file: status.last_restore.file, error: status.last_restore.error })
              : rich('The restore of <code>{file}</code> did not finish: no reason was recorded. This installation is empty again.', { code: fileName }, { file: status.last_restore.file })}</p>
            <Button variant="outline" size="sm" className="shrink-0" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>{t('Dismiss')}</Button>
          </div>
        )}
        {keyCard && (
          <div role="region" aria-label={t('Save the backup key')} className="mb-8 flex flex-col gap-3 rounded-row bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-sm">
              <p className="flex items-center gap-2 font-medium"><KeyRound aria-hidden="true" className="h-4 w-4 text-warning" />{t('Save the backup key')}</p>
              <p>{keyCard.text}</p>
            </div>
            <Button className="shrink-0" onClick={() => setKeyDialog(keyCard.how)}>{keyCard.action}</Button>
          </div>
        )}
        <SettingsSection title={t('Status')}>
          <SettingsRow label={status.enabled ? t('On') : t('Off')} description={status.enabled
            ? status.scheduled ? status.next_run_at ? t('Daily at {time} UTC; next {when}.', { time: status.time_utc, when: formatWhen(status.next_run_at) }) : t('Daily at {time} UTC.', { time: status.time_utc })
              : t('The daily backup is switched off under Schedule. Back up now works.')
            : <span className="block max-w-prose">{backupsOffReason(status)}</span>}>
            <Button onClick={() => run.mutate()} disabled={!status.enabled || status.running || run.isPending}>
              {status.running || run.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Play aria-hidden="true" />}
              {status.running ? t('Backing up…') : t('Back up now')}
            </Button>
          </SettingsRow>
          <SettingsRow label={t('Last run')} description={status.last_run ? runLine(status.last_run) : t('No run yet.')}>
            {status.last_run?.error && <span className="text-sm text-destructive">{status.last_run.error}</span>}
          </SettingsRow>
          {status.last_success && status.last_success.id !== status.last_run?.id && (
            <SettingsRow label={t('Last success')} description={runLine(status.last_success)} />
          )}
          <SettingsRow label={t('Kept')} description={<span className="block max-w-prose">
            {status.destination_source === 'default'
              ? tn('{count} backup, {size}, in this server\'s storage. A backup here is lost together with that storage: download one now and then, or snapshot the volume.', '{count} backups, {size}, in this server\'s storage. A backup here is lost together with that storage: download one now and then, or snapshot the volume.', status.kept.count, { size: formatBytes(status.kept.bytes) })
              : tn('{count} backup, {size}, in {destination}.', '{count} backups, {size}, in {destination}.', status.kept.count, { size: formatBytes(status.kept.bytes), destination: status.destination })}
          </span>} />
          {old > 0 && (
            <SettingsRow label={tn('{count} older backup holds chat history under the old encryption', '{count} older backups hold chat history under the old encryption', old)}
              description={<span className="block max-w-prose">{t('Made before those messages were protected again, which a backup cannot catch up on. The newest backup always stays. Copies kept elsewhere (downloads, storage snapshots) are yours to delete.')}</span>}>
              <Button variant="outline" onClick={() => setRemoving(true)}>{old === 1 ? t('Remove it…') : t('Remove them…')}</Button>
            </SettingsRow>
          )}
        </SettingsSection>
        <SettingsSection title={t('What a backup holds')}
          description={t('Everything only UniHub holds: people, groups, rules, settings, calendars, tasks, contacts, recordings, chats (still encrypted), downloaded mail and the logs. Mail that providers hold comes back from them after a restore.')}>
          <SettingsRow label={t('Include synced mail')} htmlFor="backup-synced-mail" description={t('Larger backups; synced mail is there at once after a restore. Saving asks for your password.')}>
            <Switch id="backup-synced-mail" checked={status.include_synced_mail} onCheckedChange={include_synced_mail => openEditor({ include_synced_mail })} />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title={tc('backup', 'Schedule')}
          description={status.schedule_source === 'environment'
            ? t('Daily at the time below unless you switch it off. Saving asks for your password. Until you set one, the server\'s environment or its defaults ({time} UTC, keep {keep}) hold.', { time: status.schedule_defaults?.time_utc ?? '03:30', keep: status.schedule_defaults?.keep ?? 14 })
            : t('Daily at the time below unless you switch it off. Saving asks for your password.')}
          action={<Button size="sm" variant="outline" onClick={() => openEditor()}>{t('Change schedule…')}</Button>}>
          <SettingsRow label={t('Daily backup')} description={status.scheduled ? t('On.') : t('Off: no backup runs by itself.')} />
          <SettingsRow label={t('Time')} description={local ? t('{local} for you. The run starts at this UTC time every day.', { local }) : t('The run starts at this UTC time every day.')}>
            <span className="font-mono text-sm tabular-nums">{t('{time} UTC', { time: status.time_utc })}</span>
          </SettingsRow>
          <SettingsRow label={t('Backups kept')} description={t('The oldest beyond this number is removed after a verified success.')}>
            <span className="font-mono text-sm tabular-nums">{status.keep}</span>
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title={t('Folder and key')}>
          <SettingsRow label={t('Folder')} description={<>
            {status.destination_source === 'default' ? t('In this server\'s storage.') : t('Set by INSTANCE_BACKUP_DIR in the server\'s environment.')}
            {status.destination_warning && <span className="mt-1 block max-w-prose text-warning">{status.destination_warning}</span>}
          </>}>
            <span className="break-all font-mono text-sm">{status.destination}</span>
          </SettingsRow>
          <SettingsRow label={t('Key')} description={status.key_source === 'environment' ? t('From the server\'s environment.')
            : status.key_source === 'generated' ? t('Made by this server. Replacing it asks for your password and shows the new key once.') : t('Made when the first run of this installation is over.')}>
            {status.key_fingerprint && <span className="font-mono text-sm">{shortFingerprint(status.key_fingerprint)}</span>}
            {status.key_source === 'generated' && <Button variant="outline" size="sm" onClick={() => setKeyDialog('replace')}>{t('Replace the key…')}</Button>}
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title={t('Backup files')}>
          {status.runs.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">{t('No backups yet.')}</p></SettingsBlock>
            : status.runs.map(entry => (
              <SettingsRow key={entry.id} label={<span className="break-all">{entry.file_name ?? (entry.status === 'running' ? t('Backing up…') : t('No file written'))}</span>}
                description={<>{runLine(entry)}
                  {entry.downloadable && !entry.key_matches && <span className="block text-warning">{t('Needs the earlier key')}</span>}
                  {holdsOldChatHistory(entry) && <span className="block text-warning">{oldChatMark(entry)}</span>}
                  {entry.error && <span className="block text-destructive">{entry.error}</span>}</>}>
                {entry.downloadable && <Button variant="outline" size="sm" onClick={() => setDownloading(entry)} aria-label={t('Download {name}', { name: entry.file_name ?? '' })}><Download aria-hidden="true" />{t('Download…')}</Button>}
              </SettingsRow>
            ))}
        </SettingsSection>
        {showLeftovers && (
          <SettingsSection title={t('Old personal backups')} description={t('Earlier releases let people make their own backups. Their files are still on this server until you remove them; nothing else is touched.')}>
            <SettingsRow label={leftovers.files > 0 ? tn('{count} file to remove', '{count} files to remove', leftovers.files) : t('Nothing left to remove')}
              description={<span className="block max-w-prose">
                {cleaned ? removedLine(cleaned) : leftovers.left ? tn('{count} file stayed at the last removal: not recognised, a link, or not removable.', '{count} files stayed at the last removal: not recognised, a link, or not removable.', leftovers.left) : t('Only files the old backups recorded are removed.')}
              </span>}>
              {leftovers.files > 0 && <Button variant="outline" onClick={() => setCleaning(true)}>{t('Remove old personal backups…')}</Button>}
            </SettingsRow>
          </SettingsSection>
        )}
        <SettingsSection title={tc('heading', 'Restore')} description={t('On a new installation, sign in as its first administrator and choose Restore from a backup. Or run in the image:')}>
          <SettingsBlock>
            <pre className="overflow-x-auto rounded-field bg-muted p-3 font-mono text-xs"><code>{status.restore_command}</code></pre>
          </SettingsBlock>
        </SettingsSection>
      </>
    );

  return (
    <SettingsShell active="admin-backups" title={t('Backups')} actions={<HelpLink article="admin-backups" reader="admin" label={t('Help with backups and the backup key')} />}>
      <PageBody width="reading">{body}</PageBody>
      <PasswordConfirmDialog open={editing} onClose={() => { if (!saveSchedule.isPending) setEditing(false); }} title={t('Change the backup settings?')}
        description={t('Whether the daily run is on, its time, how many backups the folder keeps and whether synced mail is in them. Nothing already written is deleted by a change; the oldest beyond the number goes after the next verified success.')}
        actionLabel={t('Save')} pending={saveSchedule.isPending} confirmDisabled={!scheduleValid} onConfirm={password => saveSchedule.mutate(password)}>
        <ScheduleFields value={schedule} onChange={setSchedule} timeZone={user?.timezone} />
        {!scheduleValid && <p role="alert" className="text-sm text-destructive">{t('Choose a time as hours and minutes and a number of backups between {least} and {most}.', { least: KEEP_MIN, most: KEEP_MAX })}</p>}
      </PasswordConfirmDialog>
      {/* Stays mounted: the key it shows outlives the password step. */}
      <BackupKeyDialog how={keyDialog ?? 'replace'} open={!!keyDialog} onClose={() => setKeyDialog(null)} onLost={setKeyLost} />
      <PasswordConfirmDialog open={!!downloading} onClose={() => { if (!download.isPending) setDownloading(null); }} title={t('Download this backup?')}
        description={t('The file is encrypted; it opens only with the backup key. The download is recorded in the security log.')}
        actionLabel={t('Download')} pending={download.isPending} onConfirm={password => { if (downloading) download.mutate({ run: downloading, password }); }} />
      <PasswordConfirmDialog open={removing} onClose={() => { if (!removeOld.isPending) setRemoving(false); }} title={old === 1 ? t('Remove the older backup?') : t('Remove {count} older backups?', { count: old })}
        description={t('The backups that hold chat history under the old encryption, or were made before 0.40.14, are deleted from the folder, except the newest backup, which always stays. This cannot be undone.')}
        actionLabel={tn('Remove {count} backup', 'Remove {count} backups', old)} destructive pending={removeOld.isPending} onConfirm={password => removeOld.mutate(password)}>
        {status?.last_success && holdsOldChatHistory(status.last_success) && (
          <p className="text-sm">{t('The newest backup holds such history too, and stays. Once everyone has finished under Server settings › Chat encryption, run Back up now and remove it the same way.')}</p>
        )}
      </PasswordConfirmDialog>
      <PasswordConfirmDialog open={cleaning} onClose={() => { if (!clean.isPending) setCleaning(false); }} title={t('Remove old personal backups?')}
        description={t('The files the personal backups of earlier releases recorded are deleted from this server. Files it does not recognise, links and anything outside the old backup folder stay. Copies people downloaded are not affected. This cannot be undone.')}
        actionLabel={t('Remove')} destructive pending={clean.isPending} onConfirm={password => clean.mutate(password)} />
    </SettingsShell>
  );
};

export default AdminBackups;
