import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Trash2, MailOpen } from 'lucide-react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SwipeRow } from '@/components/ui/swipe-row';

// A row 300 px wide in a window 1024 px wide: a swipe counts from 100 px.
const original = Element.prototype.getBoundingClientRect;
beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.getBoundingClientRect = () => ({ x: 100, y: 0, left: 100, top: 0, width: 300, height: 72, right: 400, bottom: 72, toJSON() { return this; } }) as DOMRect;
});
afterEach(() => { cleanup(); vi.useRealTimers(); Element.prototype.getBoundingClientRect = original; });

function mount({ oneSided = false, disabled = false } = {}) {
  const calls = { read: vi.fn(), remove: vi.fn(), armed: vi.fn(), open: vi.fn(), menu: vi.fn() };
  render(
    <ul>
      <SwipeRow disabled={disabled} onArmed={calls.armed}
        left={{ label: 'Read', icon: MailOpen, tone: 'accent', run: calls.read }}
        right={oneSided ? undefined : { label: 'Delete', icon: Trash2, tone: 'destructive', leaves: true, run: calls.remove }}>
        {swipe => <li {...swipe.row} onContextMenu={calls.menu}>{swipe.band}<button type="button" style={swipe.style} onClick={calls.open}>Open the message</button></li>}
      </SwipeRow>
    </ul>,
  );
  const button = screen.getByRole('button', { name: 'Open the message' });
  const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, pointerType = 'touch') =>
    fireEvent[type](button, { pointerId: 1, pointerType, isPrimary: true, clientX: x, clientY: 30 });
  // From 300 px to the left or right by `distance`, in steps, without letting go.
  const drag = (distance: number, from = 300) => {
    finger('pointerDown', from);
    for (let step = 1; step <= 5; step++) finger('pointerMove', from + distance * step / 5);
  };
  const band = () => document.querySelector('[aria-hidden="true"]');
  return { ...calls, button, finger, drag, band };
}

it('does nothing short of a third of the row, and acts once when let go past it; the band says so by its colour', () => {
  const row = mount();
  row.drag(-90);
  expect(row.band()).toHaveTextContent('Read');
  expect(row.band()).toHaveClass('bg-muted');
  expect(row.button.style.transform).toBe('translateX(-90px)');
  row.finger('pointerUp', 210);
  act(() => { vi.runAllTimers(); });
  expect(row.read).not.toHaveBeenCalled();
  expect(row.armed).not.toHaveBeenCalled();
  expect(row.band()).toBeNull();
  expect(row.button.style.transform).toBe('');

  row.drag(-120);
  expect(row.band()).toHaveClass('bg-accent');
  // Slid back under the threshold and out again: it counts again, with a second tick.
  row.finger('pointerMove', 250);
  expect(row.band()).toHaveClass('bg-muted');
  row.finger('pointerMove', 170);
  expect(row.armed).toHaveBeenCalledTimes(2);
  row.finger('pointerUp', 170);
  expect(row.read).toHaveBeenCalledTimes(1);
  act(() => { vi.runAllTimers(); });
  expect(row.read).toHaveBeenCalledTimes(1);
  expect(row.remove).not.toHaveBeenCalled();
});

it('lets a removed row leave before it acts, and puts the row back without acting when the browser takes the touch for scrolling', () => {
  const row = mount();
  row.drag(150);
  expect(row.band()).toHaveTextContent('Delete');
  expect(row.band()).toHaveClass('bg-destructive');
  row.finger('pointerUp', 450);
  expect(row.remove).not.toHaveBeenCalled();
  expect(row.button.style.transform).toBe('translateX(300px)');
  act(() => { vi.advanceTimersByTime(150); });
  expect(row.remove).toHaveBeenCalledTimes(1);

  row.drag(150);
  row.finger('pointerCancel', 450);
  act(() => { vi.runAllTimers(); });
  expect(row.remove).toHaveBeenCalledTimes(1);
  expect(row.band()).toBeNull();
});

it('is not a tap: the release after a swipe clicks nothing and a hold opens no menu, while a tap still does both', () => {
  const row = mount();
  row.drag(-60);
  fireEvent.contextMenu(row.button);
  row.finger('pointerUp', 240);
  fireEvent.click(row.button, { detail: 1 });
  expect(row.open).not.toHaveBeenCalled();
  expect(row.menu).not.toHaveBeenCalled();

  row.finger('pointerDown', 300);
  row.finger('pointerMove', 304);
  row.finger('pointerUp', 304);
  fireEvent.click(row.button);
  fireEvent.contextMenu(row.button);
  expect(row.open).toHaveBeenCalledTimes(1);
  expect(row.menu).toHaveBeenCalledTimes(1);
});

it('ignores a touch that starts at a screen edge, a mouse, a side without an action, and everything while it is off', () => {
  const oneSided = mount({ oneSided: true });
  oneSided.drag(200);
  expect(oneSided.band()).toBeNull();
  expect(oneSided.button.style.transform).toBe('translateX(0px)');
  oneSided.finger('pointerUp', 500);
  expect(oneSided.remove).not.toHaveBeenCalled();
  cleanup();

  const edge = mount();
  // The system's back gesture starts within 24 px of either edge.
  edge.drag(200, 10);
  edge.finger('pointerUp', 210);
  edge.drag(-200, 1010);
  edge.finger('pointerUp', 810);
  edge.finger('pointerDown', 300, 'mouse');
  edge.finger('pointerMove', 100, 'mouse');
  edge.finger('pointerUp', 100, 'mouse');
  expect(edge.band()).toBeNull();
  expect(edge.read).not.toHaveBeenCalled();
  expect(edge.remove).not.toHaveBeenCalled();
  cleanup();

  const off = mount({ disabled: true });
  off.drag(-200);
  off.finger('pointerUp', 100);
  expect(off.read).not.toHaveBeenCalled();
});

it('counts where the finger lifts when the last movements arrive only with the lift', () => {
  const row = mount();
  row.drag(-90);
  row.finger('pointerUp', 170);
  expect(row.read).toHaveBeenCalledTimes(1);
});
