import { useId, useState } from 'react';
import { can } from '@/lib/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Play } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import {
  holdsOldChatHistory, INSTANCE_BACKUP_KEEP_MAX, INSTANCE_BACKUP_KEEP_MIN, instanceBackupQueryKey, instanceBackupQueryOptions, localTimeOf, removeOldChatBackups, runInstanceBackup, saveInstanceBackupSchedule,
  type InstanceBackupRun, type InstanceBackupSchedule,
} from '@/lib/instance-backup-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ErrorState, LoadingState } from '@/components/ui/page-states';
import { PageBody } from '@/components/layout/PageShell';
import { SettingsShell } from '@/components/settings/SettingsPanel';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';

// Server settings → Instance backup (D4): the whole installation, encrypted
// with its own key, to a mount the environment names. Destination and key
// are read-only status from the environment (F10: a compromised admin
// session cannot redirect backups); the schedule (the daily run, off by
// default; time in UTC, how many to keep; defaults 03:30 and 14) is set here
// with the administrator's password. Restore is a command in the image,
// never a web action. A backup cannot be changed once written, so one from
// before a person's chat history was protected again is marked, and all of
// them but the newest can be removed at once.

const formatBytes = (bytes: number) => bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
const formatWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const RUN_STATUS: Record<InstanceBackupRun['status'], string> = { running: 'Running', succeeded: 'Succeeded', failed: 'Failed' };
const MISSING: Record<'destination' | 'key', string> = { destination: 'INSTANCE_BACKUP_DIR', key: 'INSTANCE_BACKUP_KEY or INSTANCE_BACKUP_KEY_FILE' };
const KEEP_MIN = INSTANCE_BACKUP_KEEP_MIN;
const KEEP_MAX = INSTANCE_BACKUP_KEEP_MAX;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function runLine(run: InstanceBackupRun) {
  return [RUN_STATUS[run.status], formatWhen(run.finished_at ?? run.started_at), run.size_bytes ? formatBytes(run.size_bytes) : null,
    run.trigger === 'manual' ? `started by ${run.actor_email ?? 'an administrator'}` : 'scheduled', run.removed ? 'file removed' : null].filter(Boolean).join(' · ');
}
// A run from before the copies were counted cannot say whether it holds any.
const oldChatMark = (run: InstanceBackupRun) => run.legacy_chat_copies === null ? 'From before 0.40.14: chat history in it is under the old encryption' : 'Holds chat history under the old encryption';

/** The fields of the schedule dialog, checked before the password is asked for. */
function ScheduleFields({ value, onChange, timeZone }: { value: InstanceBackupSchedule; onChange: (next: InstanceBackupSchedule) => void; timeZone?: string | null }) {
  const id = useId();
  const local = localTimeOf(value.time_utc, timeZone);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex items-center justify-between gap-3 sm:col-span-2">
        <Label htmlFor={`${id}-scheduled`}>Daily backup</Label>
        <Switch id={`${id}-scheduled`} checked={value.scheduled} onCheckedChange={scheduled => onChange({ ...value, scheduled })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-time`}>Time (UTC)</Label>
        <Input id={`${id}-time`} type="time" required step={60} value={value.time_utc} onChange={event => onChange({ ...value, time_utc: event.target.value })} />
        <p className="text-xs text-muted-foreground">{local ? `${local} for you.` : 'Hours and minutes, UTC.'}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-keep`}>Backups kept</Label>
        <Input id={`${id}-keep`} type="number" required min={KEEP_MIN} max={KEEP_MAX} inputMode="numeric" value={value.keep} onChange={event => onChange({ ...value, keep: Number(event.target.value) })} />
        <p className="text-xs text-muted-foreground">The oldest beyond this number is removed after a verified success.</p>
      </div>
    </div>
  );
}

const AdminInstanceBackup = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const query = useQuery({ ...instanceBackupQueryOptions, enabled: can(user, 'server.settings'), refetchInterval: data => data.state.data?.running ? 3000 : false });
  const run = useMutation({
    mutationFn: runInstanceBackup,
    onSuccess: () => { void client.invalidateQueries({ queryKey: instanceBackupQueryKey }); toast({ title: 'Backup started', description: 'It runs in the background and shows below when it finishes.' }); },
    onError: (error: Error) => toast({ title: 'Could not start the backup', description: error.message, variant: 'destructive' }),
  });
  const status = query.data;

  // The schedule dialog: the fields start from what the server reports at the
  // moment it opens, and stay the administrator's own until Save or Cancel.
  // The status keeps polling while a backup runs; a changed answer must not
  // replace what they are typing.
  const [editing, setEditing] = useState(false);
  const [schedule, setSchedule] = useState<InstanceBackupSchedule>({ scheduled: false, time_utc: '03:30', keep: 14 });
  const openEditor = () => { if (status) setSchedule({ scheduled: status.scheduled, time_utc: status.time_utc, keep: status.keep }); setEditing(true); };
  const scheduleValid = TIME.test(schedule.time_utc) && Number.isInteger(schedule.keep) && schedule.keep >= KEEP_MIN && schedule.keep <= KEEP_MAX;
  const saveSchedule = useSecretMutation({
    mutationFn: (currentPassword: string) => saveInstanceBackupSchedule(schedule, currentPassword),
    onSuccess: answer => {
      client.setQueryData(instanceBackupQueryKey, answer);
      setEditing(false);
      toast({ title: 'Schedule saved', description: answer.scheduled ? `Daily at ${answer.time_utc} UTC, keeping ${answer.keep}.` : 'The daily backup is off.' });
    },
    onError: (error: Error) => toast({ title: 'Could not save the schedule', description: error.message, variant: 'destructive' }),
  });
  const local = status ? localTimeOf(status.time_utc, user?.timezone) : null;

  const old = status?.kept.legacy ?? 0;
  const [removing, setRemoving] = useState(false);
  const removeOld = useSecretMutation({
    mutationFn: removeOldChatBackups,
    onSuccess: removed => {
      void client.invalidateQueries({ queryKey: instanceBackupQueryKey });
      setRemoving(false);
      toast({ title: removed === 1 ? '1 backup removed' : `${removed} backups removed` });
    },
    onError: (error: Error) => toast({ title: 'Could not remove the backups', description: error.message, variant: 'destructive' }),
  });

  const body = !can(user, 'server.settings') ? <p className="text-sm text-muted-foreground">Only administrators can see this page.</p>
    : query.isLoading ? <LoadingState label="Loading the instance backup…" />
    : query.error || !status ? <ErrorState title="Could not load the instance backup" error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
    : (
      <>
        <p className="mb-8 max-w-prose text-sm text-muted-foreground">
          <span className="font-medium text-warning">Experimental, off by default. </span>
          A backup of the whole installation: the database and every file, encrypted with the instance key. Keep the key, ENCRYPTION_KEY and BACKUP_MASTER_KEY in a password manager; without them a backup cannot be read.
        </p>
        <SettingsSection title="Status">
          <SettingsRow label={status.enabled ? 'On' : 'Off'} description={status.enabled
            ? status.scheduled ? `Runs daily at ${status.time_utc} UTC${status.next_run_at ? `; next ${formatWhen(status.next_run_at)}` : ''}.`
              : 'The daily backup is off until you turn it on under Schedule. Back up now works.'
            : `Set ${status.missing.map(part => MISSING[part]).join(' and ')} in the server's environment, then restart. The server runs normally without a backup.`}>
            <Button onClick={() => run.mutate()} disabled={!status.enabled || status.running || run.isPending}>
              {status.running || run.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Play aria-hidden="true" />}
              {status.running ? 'Backing up…' : 'Back up now'}
            </Button>
          </SettingsRow>
          <SettingsRow label="Last run" description={status.last_run ? runLine(status.last_run) : 'No run yet.'}>
            {status.last_run?.error && <span className="text-sm text-destructive">{status.last_run.error}</span>}
          </SettingsRow>
          {status.last_success && status.last_success.id !== status.last_run?.id && (
            <SettingsRow label="Last success" description={runLine(status.last_success)} />
          )}
          <SettingsRow label="Kept at the destination" description={status.enabled ? `${status.kept.count} ${status.kept.count === 1 ? 'backup' : 'backups'}, ${formatBytes(status.kept.bytes)}; the oldest beyond ${status.keep} is removed after a verified success.` : 'Nothing while the backup is off.'} />
          {old > 0 && (
            <SettingsRow label={`${old === 1 ? '1 older backup holds' : `${old} older backups hold`} chat history under the old encryption`}
              description={<span className="block max-w-prose">Made before those messages were protected again, which a backup cannot catch up on. The newest backup always stays. Copies kept elsewhere (off-site copies, storage snapshots) are yours to delete.</span>}>
              <Button variant="outline" onClick={() => setRemoving(true)}>{old === 1 ? 'Remove it…' : 'Remove them…'}</Button>
            </SettingsRow>
          )}
        </SettingsSection>
        <SettingsSection title="Schedule"
          description={`Daily, at a time of your choosing, once you turn it on; it is off by default. Saving asks for your password.${status.schedule_source === 'environment' ? ` Until you set one, the server's environment or its defaults (${status.schedule_defaults?.time_utc ?? '03:30'} UTC, keep ${status.schedule_defaults?.keep ?? 14}) hold.` : ''}`}
          action={<Button size="sm" variant="outline" onClick={openEditor}>Change schedule…</Button>}>
          <SettingsRow label="Daily backup" description={status.scheduled ? 'On.' : 'Off: no backup runs by itself.'} />
          <SettingsRow label="Time" description={local ? `${local} for you. The run starts at this UTC time every day.` : 'The run starts at this UTC time every day.'}>
            <span className="font-mono text-sm tabular-nums">{status.time_utc} UTC</span>
          </SettingsRow>
          <SettingsRow label="Backups kept" description="The oldest beyond this number is removed after a verified success.">
            <span className="font-mono text-sm tabular-nums">{status.keep}</span>
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Destination and key" description="Read from the server's environment when it starts; they cannot be changed here, so a signed-in administrator cannot redirect backups.">
          <SettingsRow label="Destination" description={status.destination ? 'INSTANCE_BACKUP_DIR, a mount outside the uploads folder.' : 'Not configured: set INSTANCE_BACKUP_DIR to a mount outside the uploads folder, then restart.'}>
            <span className="break-all font-mono text-sm">{status.destination ?? 'Not configured'}</span>
          </SettingsRow>
          <SettingsRow label="Key" description={status.key_fingerprint ? 'INSTANCE_BACKUP_KEY or INSTANCE_BACKUP_KEY_FILE; its fingerprint marks every file.' : 'Not configured: set INSTANCE_BACKUP_KEY or INSTANCE_BACKUP_KEY_FILE (at least 32 random bytes), then restart.'}>
            <span className="font-mono text-sm">{status.key_fingerprint ?? 'Not configured'}</span>
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Runs">
          {status.runs.length === 0 ? <SettingsBlock><p className="text-sm text-muted-foreground">No runs yet.</p></SettingsBlock>
            : status.runs.map(entry => (
              <SettingsRow key={entry.id} label={entry.file_name ?? (entry.status === 'running' ? 'Backing up…' : 'No file written')}
                description={<>{runLine(entry)}{holdsOldChatHistory(entry) && <span className="block text-warning">{oldChatMark(entry)}</span>}</>}>
                {entry.error && <span className="text-sm text-destructive">{entry.error}</span>}
              </SettingsRow>
            ))}
        </SettingsSection>
        <SettingsSection title="Restore" description="Never from the web. On an empty installation, run in the image:">
          <SettingsBlock>
            <pre className="overflow-x-auto rounded-field bg-muted p-3 font-mono text-xs"><code>{status.restore_command}</code></pre>
          </SettingsBlock>
        </SettingsSection>
      </>
    );

  return (
    <SettingsShell active="admin-instance-backup" title="Instance backup">
      <PageBody width="reading">{body}</PageBody>
      <PasswordConfirmDialog open={editing} onClose={() => { if (!saveSchedule.isPending) setEditing(false); }} title="Change the schedule?"
        description="Whether the daily run is on, its time and how many backups the destination keeps. Nothing already written is deleted by a change; the oldest beyond the number goes after the next verified success."
        actionLabel="Save schedule" pending={saveSchedule.isPending} confirmDisabled={!scheduleValid} onConfirm={password => saveSchedule.mutate(password)}>
        <ScheduleFields value={schedule} onChange={setSchedule} timeZone={user?.timezone} />
        {!scheduleValid && <p role="alert" className="text-sm text-destructive">Choose a time as hours and minutes and a number of backups between {KEEP_MIN} and {KEEP_MAX}.</p>}
      </PasswordConfirmDialog>
      <PasswordConfirmDialog open={removing} onClose={() => { if (!removeOld.isPending) setRemoving(false); }} title={old === 1 ? 'Remove the older backup?' : `Remove ${old} older backups?`}
        description="The backups that hold chat history under the old encryption, or were made before 0.40.14, are deleted from the destination, except the newest backup, which always stays. This cannot be undone."
        actionLabel={old === 1 ? 'Remove 1 backup' : `Remove ${old} backups`} destructive pending={removeOld.isPending} onConfirm={password => removeOld.mutate(password)}>
        {status?.last_success && holdsOldChatHistory(status.last_success) && (
          <p className="text-sm">The newest backup holds such history too, and stays. Once everyone has finished under Server settings › Chat encryption, run Back up now and remove it the same way.</p>
        )}
      </PasswordConfirmDialog>
    </SettingsShell>
  );
};

export default AdminInstanceBackup;
