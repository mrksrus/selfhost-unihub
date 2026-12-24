import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { can } from '@/lib/permissions';
import { fetchLabels, fetchNetworks, removeLabel, saveLabel, securityQueryKeys, type NetworkLabel, type NetworkLabelMode } from '@/lib/security-api';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorState } from '@/components/ui/page-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatDay } from '@/components/admin/person-words';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { LogTable } from '@/components/security/LogTable';
import { t, tc, tn } from '@/i18n';

const MODES: Record<NetworkLabelMode, string> = { allowed: t('Allowed'), flag: t('Flag') };
const MODE_WORDS: Record<NetworkLabelMode, string> = { allowed: t('Allowed: a sign-in from it is never flagged'), flag: t('Flag: every sign-in from it is flagged') };
const NO_SETTINGS = t('Only an administrator who may change server settings changes labels.');
// The server takes 2 MB of text.
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Name, Allowed or Flag, and the ranges as text or from a file; under a name that exists the ranges are replaced. */
function LabelDialog({ label, open, onClose }: { label: NetworkLabel | null; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<NetworkLabelMode>('allowed');
  const [text, setText] = useState('');
  const [skipped, setSkipped] = useState<number[] | null>(null);
  useEffect(() => { if (open) { setName(label?.name ?? ''); setMode(label?.mode ?? 'allowed'); setText(''); setSkipped(null); } }, [open, label]);

  const save = useSessionMutation({
    mutationFn: () => saveLabel(name.trim(), mode, text),
    onSuccess: answer => {
      void client.invalidateQueries({ queryKey: securityQueryKeys.labels });
      void client.invalidateQueries({ queryKey: securityQueryKeys.networks });
      toast({ title: t('{name} saved', { name: answer.label.name }), description: tn('{count} range', '{count} ranges', answer.label.range_count) });
      // Lines the server could not read stay on screen, by number, until the dialog is closed.
      if (answer.skipped_lines.length) setSkipped(answer.skipped_lines); else onClose();
    },
    onError: (error: Error) => toast({ title: t('Could not save the label'), description: error.message, variant: 'destructive' }),
  });
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) { toast({ title: t('The file is larger than 2 MB'), variant: 'destructive' }); return; }
    setText(await chosen.text());
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !save.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label ? t('Replace the ranges of {name}', { name: label.name }) : t('Add label')}</DialogTitle>
          <DialogDescription>{t('A name for networks you know: an office, a VPN, a provider. The name stands beside every address in it. Nothing is blocked.')}</DialogDescription>
        </DialogHeader>
        {skipped ? (
          <>
            <p role="status" className="text-sm"><span className="font-medium text-warning">{tn('{count} line could not be read:', '{count} lines could not be read:', skipped.length)}</span> {skipped.length > 50 ? t('{lines} and more. The other lines are saved.', { lines: skipped.slice(0, 50).join(', ') }) : t('{lines}. The other lines are saved.', { lines: skipped.join(', ') })}</p>
            <DialogFooter><Button type="button" onClick={onClose}>{t('Done')}</Button></DialogFooter>
          </>
        ) : (
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
            <div className="space-y-2">
              <Label htmlFor={`${id}-name`}>{t('Name')}</Label>
              <Input id={`${id}-name`} value={name} onChange={event => setName(event.target.value)} disabled={!!label} maxLength={64} autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-mode`}>{t('Sign-ins from these networks')}</Label>
              <Select value={mode} onValueChange={next => setMode(next as NetworkLabelMode)}>
                <SelectTrigger id={`${id}-mode`}><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(MODES) as NetworkLabelMode[]).map(entry => <SelectItem key={entry} value={entry}>{MODE_WORDS[entry]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-text`}>{t('Addresses and ranges')}</Label>
              <Textarea id={`${id}-text`} value={text} onChange={event => setText(event.target.value)} rows={6} spellCheck={false} className="font-mono text-xs" aria-describedby={`${id}-format`}
                placeholder={'203.0.113.0/24\n2001:db8::/48'} />
              <p id={`${id}-format`} className="text-xs text-muted-foreground">{label ? t('One address or range per line, or a CSV file with it in the first column. Lines that start with # are ignored. These replace the ranges saved now.')
                : t('One address or range per line, or a CSV file with it in the first column. Lines that start with # are ignored.')}</p>
              <input ref={file} type="file" accept=".txt,.csv,text/plain,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
              <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}>{t('Choose file')}</Button>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>{t('Cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !name.trim() || !text.trim()}>{save.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save label')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Admin › Security › Networks: where people signed in from, by network, and the labels that name networks. */
export function SecurityNetworks() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  const edits = can(user, 'server.settings');
  const networks = useQuery({ queryKey: securityQueryKeys.networks, queryFn: ({ signal }) => fetchNetworks(signal) });
  const labels = useQuery({ queryKey: securityQueryKeys.labels, queryFn: ({ signal }) => fetchLabels(signal) });
  const [editing, setEditing] = useState<{ label: NetworkLabel | null } | null>(null);
  const [removing, setRemoving] = useState<NetworkLabel | null>(null);
  const remove = useSessionMutation({
    mutationFn: (label: NetworkLabel) => removeLabel(label.name),
    onSuccess: (_done, label) => { setRemoving(null); toast({ title: t('{name} removed', { name: label.name }) }); },
    onError: (error: Error) => toast({ title: t('Could not remove the label'), description: error.message, variant: 'destructive' }),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: securityQueryKeys.labels }), client.invalidateQueries({ queryKey: securityQueryKeys.networks })]),
  });

  return (
    <>
      <SettingsSection title={t('Networks')} description={t('Where people signed in from, by network (the first three numbers of an IPv4 address). A network becomes known for a person when a flagged sign-in from it is marked Fine.')}>
        {networks.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading the networks…')}</p></SettingsBlock>}
        {networks.error && <SettingsBlock><ErrorState title={t('Could not load the networks')} error={networks.error} onRetry={() => void networks.refetch()} retrying={networks.isFetching} /></SettingsBlock>}
        {networks.isSuccess && !networks.data.length && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Nobody has signed in since the networks are noted.')}</p></SettingsBlock>}
        {!!networks.data?.length && (
          <LogTable label={t('Networks')} columns={[t('Last seen'), t('Network'), t('Label'), t('People'), t('Sign-ins'), t('First seen')]} rows={networks.data.map(network => ({
            key: network.network,
            cells: [
              formatDay(network.last_seen_at),
              <span className="font-medium">{network.network}</span>,
              network.label ? `${network.label.name} (${MODES[network.label.mode]})` : null,
              network.known_for ? t('{people}, known for {known}', { people: network.people, known: network.known_for }) : String(network.people),
              network.sign_ins,
              formatDay(network.first_seen_at),
            ],
          }))} />
        )}
      </SettingsSection>

      <SettingsSection title={t('Labels')} description={t('Names for networks you know. An Allowed label is never flagged; a Flag label flags every sign-in from it. Nothing is blocked: blocking belongs to your reverse proxy.')}
        action={<Button variant="outline" onClick={() => setEditing({ label: null })} disabled={!edits}>{tc('section', 'Add label')}</Button>}>
        {!edits && <SettingsBlock><p className="text-sm text-muted-foreground">{NO_SETTINGS}</p></SettingsBlock>}
        {labels.isLoading && <SettingsBlock><p className="text-sm text-muted-foreground">{t('Loading the labels…')}</p></SettingsBlock>}
        {labels.error && <SettingsBlock><ErrorState title={t('Could not load the labels')} error={labels.error} onRetry={() => void labels.refetch()} retrying={labels.isFetching} /></SettingsBlock>}
        {labels.isSuccess && !labels.data.length && <SettingsBlock><p className="text-sm text-muted-foreground">{t('No labels yet.')}</p></SettingsBlock>}
        {labels.data?.map(label => (
          <SettingsRow key={label.name}
            label={<span className="flex min-w-0 items-center gap-2"><span className="truncate">{label.name}</span><Badge variant={label.mode === 'flag' ? 'outline' : 'secondary'}>{MODES[label.mode]}</Badge></span>}
            description={tn('{count} range · saved {day}', '{count} ranges · saved {day}', label.range_count, { day: formatDay(label.updated_at) })}>
            <Button variant="outline" onClick={() => setEditing({ label })} disabled={!edits} aria-label={t('Replace the ranges of {name}', { name: label.name })}>{t('Replace')}</Button>
            <Button variant="outline" className="text-destructive" onClick={() => setRemoving(label)} disabled={!edits} aria-label={t('Remove {name}', { name: label.name })}>{t('Remove')}</Button>
          </SettingsRow>
        ))}
      </SettingsSection>

      <LabelDialog open={editing !== null} label={editing?.label ?? null} onClose={() => setEditing(null)} />
      <AlertDialog open={removing !== null} onOpenChange={open => { if (!open && !remove.isPending) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove {name}?', { name: removing?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('Its networks lose the name. Sign-ins from them are then checked like any other. Nothing else changes.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={event => { event.preventDefault(); if (removing) remove.mutate(removing); }} disabled={remove.isPending}>
              {remove.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}{t('Remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
