import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ServerEventsProvider } from '@/components/ServerEventsProvider';
import { clearToasts } from '@/hooks/use-toast';
import { endSharedSession } from '@/lib/share';
import { SessionScopeContext, type SessionScope } from '@/lib/session-scope';
import { OPEN_PHASE, StartPhaseContext, watchStart } from '@/lib/start-phase';
import { seedModules } from '@/hooks/use-modules';
import { deleteOwnOfflineCopy, isOfflineMode } from '@/lib/offline';
import { onAppEvent } from '@/lib/app-events';
import { isOnline } from '@/lib/platform';
import { keptModule } from '@/lib/kept-view';
import { policiesQueryKey, resolvePolicies } from '@/lib/policies-api';
import { DEFAULT_USER_SETTINGS, defaultsResolved, userSettingsQueryKey } from '@/lib/settings-api';
import { securityQueryKeys } from '@/lib/security-api';
import type { StartResponse } from '../../api/src/contracts/start';

/** The start answer fills the session's first queries as their own requests would. */
function seed(client: QueryClient, start: StartResponse) {
  // The same lists GET /api/modules answers; its ids are the server's strings.
  seedModules(client, start as Parameters<typeof seedModules>[1]);
  const policies = resolvePolicies(start.policies);
  client.setQueryData(policiesQueryKey, policies);
  if (policies.policies['offline.copies'].allowed === false) void deleteOwnOfflineCopy().catch(() => false);
  client.setQueryData(userSettingsQueryKey, { ...defaultsResolved(DEFAULT_USER_SETTINGS), ...start.settings });
  // A server from before the security log has none.
  if (start.security) client.setQueryData(securityQueryKeys.start, start.security);
}

/**
 * Mount with the session identity as its key: private data never crosses sessions.
 * liveUpdates opens the live status stream; pass it only for an authenticated
 * online session, never for a cached offline profile. privateSession (a signed-in
 * user) makes the end of the session also remove the notices shown in it, which
 * can name that account's data; the sign-in page's own notices stay.
 * `start` (the same person's start answer) seeds the new client.
 */
export function SessionQueryProvider({ children, liveUpdates = false, privateSession = false, start = null }: { children: ReactNode; liveUpdates?: boolean; privateSession?: boolean; start?: StartResponse | null }) {
  const [client] = useState(() => {
    // Offline mode is read-only: a change fails at once with that reason (lib/api.ts). The default would hold it and run it when the connection returns.
    const created = new QueryClient({ defaultOptions: {
      mutations: { networkMode: 'always' },
      queries: { retry: failures => isOnline() && !isOfflineMode() && failures < 3 },
    } });
    // A first-screen list (the kept view's) stays for the whole session, so a return shows it at once; the rest goes 5 minutes after its page.
    const defaults = created.defaultQueryOptions.bind(created);
    created.defaultQueryOptions = (options => {
      const resolved = defaults(options);
      if (resolved.gcTime === undefined && keptModule(resolved.queryKey)) resolved.gcTime = Infinity;
      // Without a connection a list with nothing to show asks all the same: lib/api.ts answers from the offline copy or says why it
      // cannot. The default would hold the request, and the page would look empty. A list already shown waits for the connection.
      if (resolved.networkMode === undefined && created.getQueryCache().get(resolved.queryHash)?.state.data === undefined) {
        resolved.networkMode = 'always';
        resolved.refetchOnReconnect = true;
      }
      return resolved;
    }) as QueryClient['defaultQueryOptions'];
    if (start) seed(created, start);
    return created;
  });
  const [phase] = useState(() => privateSession ? watchStart(client) : null);
  const [scope] = useState<SessionScope>(() => ({ ended: false }));
  // Fixed for the provider's life: it is keyed by the user, so signing in or out mounts a new one.
  const [endsPrivate] = useState(privateSession);

  useEffect(() => {
    let since = 0;
    return onAppEvent('unihub:offline-mode', () => {
      if (isOfflineMode()) { since = Date.now(); return; }
      // Connected again: what the offline copy answered, or could not, is asked for anew.
      void client.invalidateQueries({ predicate: ({ state }) => Math.max(state.dataUpdatedAt, state.errorUpdatedAt) >= since });
    });
  }, [client]);

  // The server answers again: what failed on the open page is asked anew, also what neither retries nor refetches by itself.
  // At most every five seconds: a request that never gets an answer beside one that always fails would go round without a pause.
  useEffect(() => {
    let last = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onAppEvent('unihub:server-back', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        last = Date.now();
        void client.refetchQueries({ type: 'active', predicate: ({ state }) => state.status === 'error' }, { cancelRefetch: false });
      }, Math.max(0, last + 5000 - Date.now()));
    });
    return () => { stop(); clearTimeout(timer); };
  }, [client]);

  useEffect(() => () => {
    // Late answers of this session check the scope (src/lib/session-scope.ts).
    scope.ended = true;
    phase?.stop();
    if (endsPrivate) {
      clearToasts();
      // What another app shared for this session never reaches the next one.
      endSharedSession();
    }
    // clear() destroys query observers and cancels pending query results, even for
    // older endpoints that do not consume an AbortSignal yet.
    client.clear();
  }, [client, scope, endsPrivate, phase]);

  return (
    <SessionScopeContext.Provider value={scope}>
      <QueryClientProvider client={client}>
        <StartPhaseContext.Provider value={phase ?? OPEN_PHASE}>
          <ServerEventsProvider enabled={liveUpdates}>{children}</ServerEventsProvider>
        </StartPhaseContext.Provider>
      </QueryClientProvider>
    </SessionScopeContext.Provider>
  );
}
