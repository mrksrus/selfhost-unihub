import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Download } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useSecretMutation } from '@/hooks/use-secret-mutation';
import { instanceBackupQueryKey, markKeyLost, revealInstanceKey, shortFingerprint, type KeyLost } from '@/lib/instance-backup-api';
import { RevealAlreadyShown, RevealUncertain } from '@/lib/reveal-once';
import { copyText, saveFile } from '@/lib/platform';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';

// The backup key, shown once after the administrator's password: show the
// generated key, or replace it with a new one. Without the key no backup can
// be restored, so the dialog with the key cannot be closed (Escape, outside
// click, Close, Back, leaving the page) until "I have saved the key" is ticked.
// A reveal whose answer was lost counts as shown on the server: `onLost` lets
// the page say so, and a key that arrived ends that. The reason also stays in
// this tab's sessionStorage, for this account, until the tick and Close: a
// reload or a route change that got past the guard still asks for a new key.

const TEXT = {
  reveal: {
    title: t('Show the backup key?'),
    description: t('The key is shown once, now. Save it outside this server, in a password manager or on paper: without it no backup can be restored, by anyone.'),
    action: t('Show the key'),
  },
  replace: {
    title: t('Replace the backup key?'),
    description: t('A new key is made and shown once. Backups made so far still need the current key; the next backup uses the new one.'),
    action: t('Replace the key'),
  },
} as const;

export function BackupKeyDialog({ how, open, onClose, onLost }: { how: 'reveal' | 'replace'; open: boolean; onClose: () => void; onLost: (lost: KeyLost | null) => void }) {
  const { toast } = useToast();
  const { user } = useAuth();
  const client = useQueryClient();
  const [shown, setShown] = useState<{ key: string; key_fingerprint: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // Counts up on every close: a Copy or Save that finishes after it acknowledges nothing.
  const opening = useRef(0);
  const reveal = useSecretMutation({
    mutationFn: (password: string) => revealInstanceKey(password, how),
    onSuccess: answer => { markKeyLost(user?.id, 'unsaved'); setShown(answer); setSaved(false); onLost(null); onClose(); },
    onError: (error: Error) => {
      if (error instanceof RevealUncertain || error instanceof RevealAlreadyShown) {
        const why = error instanceof RevealAlreadyShown ? 'already' : 'uncertain';
        markKeyLost(user?.id, why); onLost(why); onClose(); return;
      }
      toast({ title: t('The key was not shown'), description: error.message, variant: 'destructive' });
    },
    onSettled: () => { void client.invalidateQueries({ queryKey: instanceBackupQueryKey }); },
  });
  const closeKey = () => { opening.current++; markKeyLost(user?.id, null); setShown(null); setSaved(false); };
  const holding = !!shown && !saved;
  useEffect(() => {
    if (!holding) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    // BrowserRouter has no blocker: a capturing listener on window runs before the router's, swallows Back and puts this page back.
    const here = { state: window.history.state as unknown, url: window.location.href };
    const stay = (event: PopStateEvent) => { event.stopImmediatePropagation(); window.history.pushState(here.state, '', here.url); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('popstate', stay, true);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('popstate', stay, true); };
  }, [holding]);
  const keep = (work: Promise<boolean>) => {
    const at = opening.current;
    void work.then(done => { if (at === opening.current) setSaved(current => current || done); });
  };
  const copy = () => { if (shown) keep(copyText(shown.key).then(copied => { toast({ title: copied ? t('Copied') : t('Could not copy'), variant: copied ? undefined : 'destructive' }); return copied; })); };
  const save = () => {
    if (!shown) return;
    const blob = new Blob([t('UniHub backup key\nFingerprint: {fingerprint}\nKey: {key}\n', { fingerprint: shown.key_fingerprint, key: shown.key })], { type: 'text/plain;charset=utf-8' });
    keep(saveFile(blob, `unihub-backup-key-${shown.key_fingerprint.slice(0, 8)}.txt`).then(() => true, () => { toast({ title: t('Could not save the file'), variant: 'destructive' }); return false; }));
  };
  const text = TEXT[how];

  return <>
    <PasswordConfirmDialog open={open} onClose={() => { if (!reveal.isPending) onClose(); }} title={text.title} description={text.description}
      actionLabel={text.action} pending={reveal.isPending} onConfirm={password => reveal.mutate(password)} />
    <Dialog open={!!shown} onOpenChange={next => { if (!next && saved) closeKey(); }}>
      <DialogContent onEscapeKeyDown={event => { if (!saved) event.preventDefault(); }} onPointerDownOutside={event => { if (!saved) event.preventDefault(); }}
        onInteractOutside={event => { if (!saved) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{t('The backup key')}</DialogTitle>
          <DialogDescription>{t('Shown this once. Save it outside this server: without it no backup can be restored, by anyone.')}</DialogDescription>
        </DialogHeader>
        {shown && <div className="space-y-3">
          <p className="select-all break-all rounded-field bg-muted p-3 font-mono text-sm" aria-label={t('Backup key')}>{shown.key}</p>
          <p className="text-xs text-muted-foreground">{rich('Fingerprint <code>{fingerprint}</code>; every backup made with this key carries it.', { code: text => <span className="font-mono">{text}</span> }, { fingerprint: shortFingerprint(shown.key_fingerprint) })}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}><Copy aria-hidden="true" />{t('Copy')}</Button>
            <Button variant="outline" size="sm" onClick={save}><Download aria-hidden="true" />{t('Save as file')}</Button>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-accent" checked={saved} onChange={event => setSaved(event.target.checked)} />
            <span>{t('I have saved the key.')}</span>
          </label>
          <div className="flex justify-end">
            <Button onClick={closeKey} disabled={!saved}>{t('Close')}</Button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
