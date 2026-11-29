import { useEffect, useState } from 'react';
import { callSetup, type CallSetupCheck } from '@/lib/platform';

/** What the Android app needs for calls on this phone (null elsewhere), asked again when the page shows: Android's question or setting may have changed an answer. */
export function useCallSetup() {
  const [setup, setSetup] = useState<CallSetupCheck[] | null>(null);
  useEffect(() => {
    let stopped = false;
    const ask = () => { if (document.visibilityState === 'visible') void callSetup().then(checks => { if (!stopped) setSetup(checks); }); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { stopped = true; document.removeEventListener('visibilitychange', ask); };
  }, []);
  return setup;
}
