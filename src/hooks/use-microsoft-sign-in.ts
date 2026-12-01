import { useContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/auth-context';
import { useSessionScope } from '@/lib/session-scope';
import { openExternal } from '@/lib/platform';
import { fetchMicrosoftSignIn, startMicrosoftSignIn, type MicrosoftSignInStatus } from '@/lib/microsoft-api';
import type { MicrosoftSignInRequest } from '../../api/src/contracts/microsoft';

// A sign-in at Microsoft, started from the mail account dialog. A browser
// leaves for Microsoft in this tab and comes back to Mail, which asks for the
// result of the sign-in it remembered; the Android app opens the phone's
// browser and waits here. Each start, cancel and person is told apart, so an
// answer of an earlier sign-in or of the person before never shows.

const RESUME_KEY = 'unihub:microsoft-sign-in';

export type MicrosoftSignInState = { phase: 'idle' | 'starting' } | { phase: 'failed'; error: string; code?: MicrosoftSignInStatus['code'] }
  /** `resumed`: read again after the browser came back; such a sign-in still waiting was left unfinished. */
  | { phase: 'waiting'; flow: string; calendar: boolean; resumed: boolean };

/** What a finished sign-in tells the page: `calendar` when the person asked for the mailbox's calendar too. */
export type MicrosoftSignInResult = MicrosoftSignInStatus & { calendar: boolean; resumed: boolean };

export function useMicrosoftSignIn(onResult: (result: MicrosoftSignInResult) => void) {
  // The session where one is mounted; a page rendered on its own may have none.
  const user = useContext(AuthContext)?.user;
  const scope = useSessionScope();
  const [state, setState] = useState<MicrosoftSignInState>({ phase: 'idle' });
  const attempt = useRef(0);
  const report = useRef(onResult);
  report.current = onResult;

  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as { flow?: unknown; user?: unknown; calendar?: unknown } | null;
      sessionStorage.removeItem(RESUME_KEY);
      // Only the person who started it asks for its result.
      if (kept && typeof kept.flow === 'string' && kept.user === user?.id) setState({ phase: 'waiting', flow: kept.flow, calendar: kept.calendar === true, resumed: true });
    } catch { /* nothing kept, or storage is refused */ }
    // The browser's Back from Microsoft can show this page as it was left.
    const shown = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      try { sessionStorage.removeItem(RESUME_KEY); } catch { /* storage is refused */ }
      setState(now => (now.phase === 'starting' ? { phase: 'idle' } : now));
    };
    window.addEventListener('pageshow', shown);
    return () => { attempt.current += 1; window.removeEventListener('pageshow', shown); };
  }, [user?.id]);

  // Asked under the sign-in's own key: the answer for another sign-in is never this one's.
  const waiting = state.phase === 'waiting' ? state : null;
  const status = useQuery({
    queryKey: ['mail-microsoft-sign-in', waiting?.flow], queryFn: ({ signal }) => fetchMicrosoftSignIn(waiting!.flow, signal),
    enabled: !!waiting, refetchInterval: 2000, staleTime: 0, gcTime: 0, retry: false,
  }).data;
  useEffect(() => {
    if (!waiting || !status || (status.state === 'waiting' && !waiting.resumed)) return;
    setState(status.state === 'failed' && !waiting.resumed ? { phase: 'failed', error: status.error || 'Microsoft refused the sign-in.', code: status.code } : { phase: 'idle' });
    if (status.state !== 'waiting') report.current({ ...status, calendar: waiting.calendar, resumed: waiting.resumed });
  }, [status, waiting]);

  const start = async (request: MicrosoftSignInRequest) => {
    const mine = ++attempt.current;
    const calendar = request.try_calendar_sync === true;
    setState({ phase: 'starting' });
    try {
      const { flow, url } = await startMicrosoftSignIn(request);
      if (mine !== attempt.current || scope.ended) return;
      if (openExternal(url)) { setState({ phase: 'waiting', flow, calendar, resumed: false }); return; }
      try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ flow, calendar, user: user?.id })); } catch { /* the result then shows on the way back from Microsoft only */ }
      window.location.assign(url);
    } catch (error) {
      if (mine === attempt.current && !scope.ended) setState({ phase: 'failed', error: (error as Error).message });
    }
  };
  const cancel = () => { attempt.current += 1; setState({ phase: 'idle' }); };

  return { state, start, cancel, busy: state.phase === 'starting' || state.phase === 'waiting' };
}

export type MicrosoftSignIn = ReturnType<typeof useMicrosoftSignIn>;
