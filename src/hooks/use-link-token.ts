import { useEffect, useState } from 'react';
import { inviteTokenFromHash, takeInviteToken } from '@/lib/auth-api';

/**
 * The token of a mailed or copied link (`/invite#<token>`,
 * `/reset-password#<token>`). It is in the fragment, so no server or proxy
 * log has it; the page takes it out of the address bar at once and sends no
 * referrer while it is open.
 */
export function useLinkToken() {
  // Read while rendering (a pure read, also when React renders twice); taken out of the address bar after the first paint.
  const [token] = useState(() => inviteTokenFromHash(window.location.hash));
  useEffect(() => {
    takeInviteToken();
    // No address of this page travels with a link the person follows from it.
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  return token;
}
