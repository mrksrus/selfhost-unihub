import { useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { t, tc } from '@/i18n';

// The keys the app answers to, by where they work. A list of what exists: adding a row here adds no key.
const SHORTCUTS: { where: string; keys: { keys: string[]; does: string }[] }[] = [
  { where: t('Everywhere'), keys: [
    { keys: [t('Ctrl'), 'K'], does: t('Search, or go to a page') },
    { keys: ['?'], does: t('Show this list') },
    { keys: [t('Ctrl'), 'Z'], does: t('Undo, while its notice is on screen') },
    { keys: ['F8'], does: t('Go to a notice, for its Undo') },
  ] },
  { where: t('Mail'), keys: [
    { keys: [tc('key', 'Delete')], does: t('Move the ticked messages to Trash') },
    { keys: [t('Ctrl'), 'A'], does: t('Tick every message in the list') },
    { keys: [t('Esc')], does: t('Untick the messages') },
    { keys: [tc('key', 'Left'), tc('key', 'Right')], does: t('On the edge of the open message: make it wider or narrower') },
  ] },
  { where: t('Contacts'), keys: [
    { keys: [tc('key', 'Delete')], does: t('Delete the ticked contacts') },
    { keys: [t('Esc')], does: t('Untick the contacts') },
  ] },
  { where: t('On a drag handle'), keys: [
    { keys: [tc('key', 'Space')], does: t('Pick up, and drop') },
    { keys: [t('Arrow keys')], does: t('Move what is picked up') },
    { keys: [t('Esc')], does: t('Put it back') },
  ] },
];

/**
 * The list of keyboard shortcuts: opened with "?" (not while typing or with a dialog open) and from the search.
 * It also listens for Ctrl+Z, which presses the Undo of the notice on screen; it stays a text field's own and does nothing while a dialog is open.
 */
export function KeyboardShortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
      // The key by its place on the keyboard, so it is the same key on a layout without a Latin Z.
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.code === 'KeyZ') {
        // A held key presses it once; without a notice, or with a dialog open, the key stays the browser's.
        const undo = event.repeat || document.querySelector('[role="dialog"], [role="alertdialog"]') ? null : document.querySelector<HTMLElement>('[data-state="open"] [data-undo]');
        if (undo) { event.preventDefault(); undo.click(); }
        return;
      }
      if (event.key !== '?' || event.ctrlKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      onOpenChange(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenChange]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('Keyboard shortcuts')}</DialogTitle>
          <DialogDescription>{t('On a Mac, Cmd stands in for Ctrl.')}</DialogDescription>
        </DialogHeader>
        {SHORTCUTS.map(group => (
          <section key={group.where} aria-label={group.where}>
            <h3 className="mb-1 text-sm font-semibold">{group.where}</h3>
            <dl>
              {group.keys.map(row => (
                <div key={row.does} className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                  <dt className="text-muted-foreground">{row.does}</dt>
                  <dd className="flex shrink-0 gap-1">{row.keys.map(key => <kbd key={key} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px]">{key}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
