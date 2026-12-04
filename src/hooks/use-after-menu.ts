import { useRef } from 'react';

/**
 * Opens a picker or a small form from a menu entry once the menu has closed.
 * A closing menu hands focus back to its button a moment later; something
 * that opened meanwhile would lose it, or take it back with its text
 * selected. `then(open)` goes on the entry, `onCloseAutoFocus` on the menu's
 * content: what opens gets the focus, and returns it to the button itself.
 */
export function useAfterMenu() {
  const pending = useRef<(() => void) | null>(null);
  return {
    then: (open: () => void) => () => { pending.current = open; },
    onCloseAutoFocus: (event: Event) => {
      const open = pending.current;
      pending.current = null;
      if (open) { event.preventDefault(); open(); }
    },
  };
}
