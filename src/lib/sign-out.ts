// A sign-out the server has not confirmed yet. The session cookie is HttpOnly,
// so only the server can end the session: until it did, this mark keeps every
// start, reload and tab of this browser signed out (contexts/AuthContext.tsx).
// public/start-init.js reads the same key.
import { api, type ApiResponse } from '@/lib/api';

export const SIGN_OUT_KEY = 'unihub:sign-out-pending';
// Set by a password change, which signs this device out: the sign-in page says that it worked, also after a reload.
export const PASSWORD_CHANGED_KEY = 'unihub:password-changed';
// For a browser without storage, where only this page can know.
let pendingHere = false;

export function signOutPending() {
  try { return pendingHere || localStorage.getItem(SIGN_OUT_KEY) !== null; } catch { return pendingHere; }
}
export function noteSignOut() {
  try { localStorage.setItem(SIGN_OUT_KEY, '1'); } catch { pendingHere = true; }
}
/** The server ended the session, or someone signed in anew. */
export function signOutDone() {
  pendingHere = false;
  try { localStorage.removeItem(SIGN_OUT_KEY); } catch { /* Kept in this page only. */ }
}

// A proxy's own 401 page is not the server's word.
const ended = (answer: ApiResponse<unknown>) => answer.status === 401 && !answer.undecodable;

/**
 * Asks the server to end the session this browser still holds, with a CSRF
 * token read just before. Answers whether the server confirmed that it is
 * over; false also when the mark went meanwhile, because another tab ended
 * the session or signed in anew.
 */
export async function finishSignOut(signal?: AbortSignal): Promise<boolean> {
  try {
    const session = await api.get<{ csrfToken?: string }>('/auth/me', { signal });
    if (!ended(session)) {
      if (!session.data?.csrfToken || !signOutPending()) return false;
      const answer = await api.post('/auth/signout', undefined, { headers: { 'X-CSRF-Token': session.data.csrfToken }, signal });
      if (answer.error && !ended(answer)) return false;
    }
    signOutDone();
    return true;
  } catch { return false; }
}
