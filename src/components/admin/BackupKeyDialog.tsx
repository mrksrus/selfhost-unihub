import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Download } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { instanceBackupQueryKey, revealInstanceKey, shortFingerprint } from '@/lib/instance-backup-api';
import { RevealAlreadyShown, RevealUncertain } from '@/lib/reveal-once';
import { copyText, saveFile } from '@/lib/platform';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';

// The backup key, shown once after the administrator's password: show the
// generated key, or replace it with a new one. Without the key no backup can
// be restored, so the dialog with the key cannot be closed (Escape, outside
// click, Close) until "I have saved the key" is ticked. A reveal whose answer
// was lost counts as shown on the server: `onLost(true)` lets the page say so,
// and a key that arrived ends that.

const TEXT = {
  reveal: {
    title: 'Show the backup key?',
    description: 'The key is shown once, now. Save it outside this server, in a password manager or on paper: without it no backup can be restored, by anyone.',
    action: 'Show the key',
  },
  replace: {
    title: 'Replace the backup key?',
    description: 'A new key is made and shown once. Backups made so far still need the current key; the next backup uses the new one.',
    action: 'Replace the key',
  },
} as const;

export function BackupKeyDialog({ how, open, onClose, onLost }: { how: 'reveal' | 'replace'; open: boolean; onClose: () => void; onLost: (lost: boolean) => void }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const [shown, setShown] = useState<{ key: string; key_fingerprint: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // Counts up on every close: a Copy or Save that finishes after it acknowledges nothing.
  const opening = useRef(0);
  const reveal = useSecretMutation({
    mutationFn: (password: string) => revealInstanceKey(password, how),
    onSuccess: answer => { setShown(answer); setSaved(false); onLost(false); onClose(); },
    onError: (error: Error) => {
      if (error instanceof RevealUncertain || error instanceof RevealAlreadyShown) { onLost(true); onClose(); return; }
      toast({ title: 'The key was not shown', description: error.message, variant: 'destructive' });
    },
    onSettled: () => { void client.invalidateQueries({ queryKey: instanceBackupQueryKey }); },
  });
  const closeKey = () => { opening.current++; setShown(null); setSaved(false); };
  const keep = (work: Promise<boolean>) => {
    const at = opening.current;
    void work.then(done => { if (at === opening.current) setSaved(current => current || done); });
  };
  const copy = () => { if (shown) keep(copyText(shown.key).then(copied => { toast({ title: copied ? 'Copied' : 'Could not copy', variant: copied ? undefined : 'destructive' }); return copied; })); };
  const save = () => {
    if (!shown) return;
    const blob = new Blob([`UniHub backup key\nFingerprint: ${shown.key_fingerprint}\nKey: ${shown.key}\n`], { type: 'text/plain;charset=utf-8' });
    keep(saveFile(blob, `unihub-backup-key-${shown.key_fingerprint.slice(0, 8)}.txt`).then(() => true, () => { toast({ title: 'Could not save the file', variant: 'destructive' }); return false; }));
  };
  const text = TEXT[how];

  return <>
    <PasswordConfirmDialog open={open} onClose={() => { if (!reveal.isPending) onClose(); }} title={text.title} description={text.description}
      actionLabel={text.action} pending={reveal.isPending} onConfirm={password => reveal.mutate(password)} />
    <Dialog open={!!shown} onOpenChange={next => { if (!next && saved) closeKey(); }}>
      <DialogContent onEscapeKeyDown={event => { if (!saved) event.preventDefault(); }} onPointerDownOutside={event => { if (!saved) event.preventDefault(); }}
        onInteractOutside={event => { if (!saved) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>The backup key</DialogTitle>
          <DialogDescription>Shown this once. Save it outside this server: without it no backup can be restored, by anyone.</DialogDescription>
        </DialogHeader>
        {shown && <div className="space-y-3">
          <p className="select-all break-all rounded-field bg-muted p-3 font-mono text-sm" aria-label="Backup key">{shown.key}</p>
          <p className="text-xs text-muted-foreground">Fingerprint <span className="font-mono">{shortFingerprint(shown.key_fingerprint)}</span>; every backup made with this key carries it.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}><Copy aria-hidden="true" />Copy</Button>
            <Button variant="outline" size="sm" onClick={save}><Download aria-hidden="true" />Save as file</Button>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-accent" checked={saved} onChange={event => setSaved(event.target.checked)} />
            <span>I have saved the key.</span>
          </label>
          <div className="flex justify-end">
            <Button onClick={closeKey} disabled={!saved}>Close</Button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
