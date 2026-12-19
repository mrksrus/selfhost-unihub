import { useEffect, useRef } from 'react';
import { onSystemBack } from '@/lib/platform';

/** While `close` is set, the Android app's system Back runs it, as the screen's own back arrow does. */
export function useSystemBack(close: (() => void) | null | false | undefined) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => onSystemBack(() => {
    const step = latest.current;
    if (!step) return false;
    step();
    return true;
  }), []);
}
