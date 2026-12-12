import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KeyboardShortcuts } from '@/components/KeyboardShortcuts';
import { MoveSheet, type MoveTarget } from '@/components/ui/move-sheet';
import { Toaster } from '@/components/ui/toaster';
import { undoNotice } from '@/components/ui/undo-notice';
import { toast } from '@/hooks/use-toast';
import { useState } from 'react';

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(cleanup);

const folders = ['Inbox', 'Archive', 'Projects', 'Receipts', 'Travel', 'Family', 'Taxes', 'Garden'];
const sheet = (targets: MoveTarget[], onPick = vi.fn(), onClose = vi.fn()) => {
  render(<MoveSheet open onClose={onClose} moving="Re: Design review" find="Find a folder" targets={targets} onPick={onPick} />);
  return { onPick, onClose, dialog: screen.getByRole('dialog', { name: 'Move to' }) };
};

it('moves with one tap, finds a place by its name, and leaves the current place and a refused one greyed with the reason', () => {
  const { onPick, onClose, dialog } = sheet([
    ...folders.map(label => ({ id: label.toLowerCase(), label, here: label === 'Inbox' })),
    { id: 'server', label: 'Work server', reason: 'Tasks without a date stay in UniHub' },
  ]);
  expect(dialog).toHaveTextContent('Re: Design review');
  expect(within(dialog).getByRole('option', { name: /Inbox.*It is here/ })).toHaveAttribute('aria-disabled', 'true');
  expect(within(dialog).getByRole('option', { name: /Work server.*Tasks without a date stay in UniHub/ })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(within(dialog).getByRole('option', { name: /Work server/ }));
  fireEvent.click(within(dialog).getByRole('option', { name: /Inbox/ }));
  expect(onPick).not.toHaveBeenCalled();

  // The search matches names only, wherever in the name.
  fireEvent.change(within(dialog).getByPlaceholderText('Find a folder'), { target: { value: 'ax' } });
  expect(within(dialog).getAllByRole('option').map(option => option.textContent)).toEqual(['Taxes']);
  fireEvent.click(within(dialog).getByRole('option', { name: 'Taxes' }));
  expect(onPick).toHaveBeenCalledExactlyOnceWith('taxes');
  expect(onClose).toHaveBeenCalled();
});

it('has no search field for a few places, and the arrow keys work at once', () => {
  const { onPick, dialog } = sheet(folders.slice(0, 3).map(label => ({ id: label.toLowerCase(), label, here: label === 'Inbox' })));
  expect(within(dialog).queryByRole('combobox')).toBeNull();
  // Focus is on the list, whose first place that takes the item is chosen.
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
  expect(onPick).toHaveBeenCalledExactlyOnceWith('projects');
});

it('opens the list of keyboard shortcuts with "?", but not while typing or with a dialog open', () => {
  function Host() {
    const [open, setOpen] = useState(false);
    return <><input aria-label="Title" /><KeyboardShortcuts open={open} onOpenChange={setOpen} /></>;
  }
  render(<Host />);
  const other = document.body.appendChild(document.createElement('div'));
  other.setAttribute('role', 'dialog');
  fireEvent.keyDown(document.body, { key: '?' });
  expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  other.remove();
  fireEvent.keyDown(screen.getByLabelText('Title'), { key: '?' });
  expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  fireEvent.keyDown(document.body, { key: '?' });
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveTextContent('Search, or go to a page');
});

it('presses the Undo of the notice on screen with Ctrl+Z or Cmd+Z by the key\'s place, but not while a text field has the keyboard or a dialog is open', async () => {
  const undo = vi.fn();
  render(<><input aria-label="Title" /><KeyboardShortcuts open={false} onOpenChange={() => {}} /><Toaster /></>);
  // No notice: the key is left to the browser.
  expect(fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true);
  act(() => { toast({ title: 'Moved to Trash', ...undoNotice('Undo the move', undo) }); });
  await screen.findByRole('button', { name: 'Undo' });
  expect(fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true);
  fireEvent.keyDown(document.body, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
  // On a QWERTZ layout the key that types "z" stands where Y does.
  fireEvent.keyDown(document.body, { key: 'z', code: 'KeyY', ctrlKey: true });
  const dialog = document.body.appendChild(document.createElement('div'));
  dialog.setAttribute('role', 'dialog');
  expect(fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true);
  dialog.remove();
  expect(undo).not.toHaveBeenCalled();
  // A layout without a Latin Z: the same key types another letter.
  expect(fireEvent.keyDown(document.body, { key: 'я', code: 'KeyZ', metaKey: true })).toBe(false);
  expect(undo).toHaveBeenCalledTimes(1);
});
