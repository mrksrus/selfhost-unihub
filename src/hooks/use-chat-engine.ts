import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/useAuth';
import { useModules } from '@/hooks/use-modules';
import type { ChatEngine } from '@/lib/chat/types';
import { useChatSnapshot } from '@/components/chat/chat-state';
import { useAfterStart } from '@/lib/start-phase';

/**
 * The signed-in person's chat engine, shared by every caller on the page; null
 * while signed out, while Chat is off for the person (their switch or a
 * policy) and until the engine's code has loaded. Nothing of Chat is fetched
 * for a person without it. It starts after the page's start, except on the
 * Chat and call pages (calls ring through their own requests).
 */
export function useChatEngine(): ChatEngine | null {
  const { user } = useAuth();
  const { isEnabled } = useModules();
  const now = useAfterStart() || /^\/(chat|call)\b/.test(window.location.pathname);
  const id = user && isEnabled('chat') && now ? user.id : null;
  const name = user ? user.full_name || user.email : '';
  const [held, setHeld] = useState<{ id: string; engine: ChatEngine } | null>(null);

  useEffect(() => {
    if (!id) return;
    let release: (() => void) | undefined;
    let cancelled = false;
    void import('@/lib/chat/engine').then(({ acquireChatEngine }) => {
      if (cancelled) return;
      const acquired = acquireChatEngine({ id, name });
      release = acquired.release;
      setHeld({ id, engine: acquired.engine });
    });
    return () => {
      cancelled = true;
      release?.();
      setHeld(null);
    };
  }, [id, name]);

  // Never the previous person's engine, not even for the render before the effect.
  return held && held.id === id ? held.engine : null;
}

/** Whether this device is in Chat, so that the server answers it; false until the engine knows. */
export const useJoinedChat = () => !!useChatSnapshot(useChatEngine())?.joined;
