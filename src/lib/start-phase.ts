import { createContext, useContext, useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';

/** "After the start": what is not the open page waits for it, so the page's own requests go first. */
export interface StartPhase { done: boolean; ready: Promise<void> }

const QUIET_LIMIT_MS = 4_000;
// Signed out, or a view rendered on its own: nothing waits.
export const OPEN_PHASE: StartPhase = { done: true, ready: Promise.resolve() };
export const StartPhaseContext = createContext<StartPhase>(OPEN_PHASE);

/**
 * Opens once the session's queries have gone quiet after a first answer, or
 * 4 s after the session began, whichever is first; then, once the page has
 * painted, in an idle moment.
 */
export function watchStart(client: QueryClient): StartPhase & { stop: () => void } {
  let open = () => {};
  const phase = { done: false, ready: new Promise<void>(resolve => { open = resolve; }), stop: () => {} };
  let answered = false;
  let quieted = false;
  const quiet = () => {
    if (quieted) return;
    quieted = true;
    phase.stop();
    performance.mark?.('unihub:first-screen');
    const go = () => { phase.done = true; open(); };
    // WebKit has no idle callback.
    const later = () => window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 2_000 }) : window.setTimeout(go, 200);
    let painted = false;
    const afterPaint = () => { if (!painted) { painted = true; later(); } };
    // Two frames first, so the page's answers are painted before the rest asks; a page hidden meanwhile paints none.
    if (document.hidden) afterPaint();
    else { window.requestAnimationFrame(() => window.requestAnimationFrame(afterPaint)); window.setTimeout(afterPaint, 500); }
  };
  const timer = window.setTimeout(quiet, QUIET_LIMIT_MS);
  const unsubscribe = client.getQueryCache().subscribe(event => {
    if (event.type === 'updated' && event.action.type === 'success' && !event.action.manual) answered = true;
    if (answered && client.isFetching() === 0) quiet();
  });
  phase.stop = () => { window.clearTimeout(timer); unsubscribe(); };
  return phase;
}

const START_PATH_KEY = 'unihub:start-path';
/** Where the last start went from `/`, so that page's code can be fetched before the session check answers. */
export function lastStartPath() {
  try { return localStorage.getItem(START_PATH_KEY); } catch { return null; }
}
export function rememberStartPath(path: string) {
  try { localStorage.setItem(START_PATH_KEY, path); } catch { /* Storage may be disabled. */ }
}

/** Whether the start is over; a component asks for its background data only then. */
export function useAfterStart() {
  const phase = useContext(StartPhaseContext);
  const [done, setDone] = useState(phase.done);
  useEffect(() => {
    let live = true;
    void phase.ready.then(() => { if (live) setDone(true); });
    return () => { live = false; };
  }, [phase]);
  return done || phase.done;
}
