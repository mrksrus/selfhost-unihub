import { useContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/auth-context';
import { useSessionScope } from '@/lib/session-scope';
import { openExternal } from '@/lib/platform';
import { SIGN_IN_PROVIDERS, fetchSignIn, startSignIn, type SignInProvider, type SignInRequest, type SignInStatus } from '@/lib/sign-in-api';
import { t } from '@/i18n';

// A sign-in at a mail provider (Microsoft, Google), started from the mail
// account dialog. A browser leaves for the provider in this tab and comes back
// to Mail, which asks for the result of the sign-in it remembered; the Android
// app opens the phone's browser and waits here. Each start, cancel, person and
// provider is told apart, so an answer of an earlier sign-in, of the person
// before or of another provider never shows.

const resumeKey = (provider: SignInProvider) => `unihub:${provider}-sign-in`;
const PROVIDERS = Object.keys(SIGN_IN_PROVIDERS) as SignInProvider[];

export type SignInState = { phase: 'idle' } | { phase: 'starting'; provider: SignInProvider }
  | { phase: 'failed'; provider: SignInProvider; error: string; code?: SignInStatus['code'] }
  /** `resumed`: read again after the browser came back; such a sign-in still waiting was left unfinished. */
  | { phase: 'waiting'; provider: SignInProvider; flow: string; calendar: boolean; resumed: boolean };

/** What a finished sign-in tells the page: `calendarAsked` when the person asked for the mailbox's calendar too. */
export type SignInResult = SignInStatus & { provider: SignInProvider; calendarAsked: boolean; resumed: boolean };

export function useProviderSignIn(onResult: (result: SignInResult) => void) {
  // The session where one is mounted; a page rendered on its own may have none.
  const user = useContext(AuthContext)?.user;
  const scope = useSessionScope();
  const [state, setState] = useState<SignInState>({ phase: 'idle' });
  const attempt = useRef(0);
  const report = useRef(onResult);
  report.current = onResult;

  useEffect(() => {
    for (const provider of PROVIDERS) {
      try {
        const kept = JSON.parse(sessionStorage.getItem(resumeKey(provider)) ?? 'null') as { flow?: unknown; user?: unknown; calendar?: unknown } | null;
        sessionStorage.removeItem(resumeKey(provider));
        // Only the person who started it asks for its result, at the provider it was started for.
        if (kept && typeof kept.flow === 'string' && kept.user === user?.id) setState({ phase: 'waiting', provider, flow: kept.flow, calendar: kept.calendar === true, resumed: true });
      } catch { /* nothing kept, or storage is refused */ }
    }
    // The browser's Back from the provider can show this page as it was left.
    const shown = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      try { for (const provider of PROVIDERS) sessionStorage.removeItem(resumeKey(provider)); } catch { /* storage is refused */ }
      setState(now => (now.phase === 'starting' ? { phase: 'idle' } : now));
    };
    window.addEventListener('pageshow', shown);
    return () => { attempt.current += 1; window.removeEventListener('pageshow', shown); };
  }, [user?.id]);

  // Asked under the sign-in's own provider and key: the answer for another sign-in is never this one's.
  const waiting = state.phase === 'waiting' ? state : null;
  const status = useQuery({
    queryKey: ['mail-sign-in', waiting?.provider, waiting?.flow], queryFn: ({ signal }) => fetchSignIn(waiting!.provider, waiting!.flow, signal),
    enabled: !!waiting, refetchInterval: 2000, staleTime: 0, gcTime: 0, retry: false,
  }).data;
  useEffect(() => {
    if (!waiting || !status || (status.state === 'waiting' && !waiting.resumed)) return;
    setState(status.state === 'failed' && !waiting.resumed
      ? { phase: 'failed', provider: waiting.provider, error: status.error || t('{name} refused the sign-in.', { name: SIGN_IN_PROVIDERS[waiting.provider].name }), code: status.code } : { phase: 'idle' });
    if (status.state !== 'waiting') report.current({ ...status, provider: waiting.provider, calendarAsked: waiting.calendar, resumed: waiting.resumed });
  }, [status, waiting]);

  /** `calendar`: turn the mailbox's calendar on once it is connected. */
  const start = async (provider: SignInProvider, request: SignInRequest, calendar = request.try_calendar_sync === true) => {
    const mine = ++attempt.current;
    setState({ phase: 'starting', provider });
    try {
      const { flow, url } = await startSignIn(provider, request);
      if (mine !== attempt.current || scope.ended) return;
      if (openExternal(url)) { setState({ phase: 'waiting', provider, flow, calendar, resumed: false }); return; }
      try { sessionStorage.setItem(resumeKey(provider), JSON.stringify({ flow, calendar, user: user?.id })); } catch { /* the result then shows on the way back from the provider only */ }
      window.location.assign(url);
    } catch (error) {
      if (mine === attempt.current && !scope.ended) setState({ phase: 'failed', provider, error: (error as Error).message });
    }
  };
  const cancel = () => { attempt.current += 1; setState({ phase: 'idle' }); };

  return { state, start, cancel, busy: state.phase === 'starting' || state.phase === 'waiting' };
}

export type ProviderSignIn = ReturnType<typeof useProviderSignIn>;
