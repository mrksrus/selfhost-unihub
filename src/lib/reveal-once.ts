import { api } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { t } from '@/i18n';

// A secret the server shows once: an export's password, the backup key. The
// reveal clears it in the same transaction that answers, so the outcome is
// classified for the person:
// - answered: the secret;
// - refused: the server's own JSON refusal before showing it (a wrong
//   password, not ready);
// - already shown (410, or the key's 409 INSTANCE_BACKUP_KEY_SHOWN): nothing
//   shows it again;
// - uncertain: the server may have shown it while the answer never arrived
//   (deadline, transport failure, a bad or undecodable answer, a server error
//   after the request was sent). Only a retry tells.

/** How long the page waits for the reveal before it lets go of the request. */
export const REVEAL_WAIT_MS = 20_000;

/** The reveal was not answered in time, or its answer was lost: the secret may already count as shown. */
export class RevealUncertain extends Error {
  constructor(readonly unanswered: boolean, detail?: string) {
    super(unanswered ? t('The server did not answer in time.') : detail ? t('The answer was lost: {detail}', { detail }) : t('The answer was lost.'));
    this.name = 'RevealUncertain';
  }
}

/** The server showed the secret before and shows it no more. */
export class RevealAlreadyShown extends Error {
  constructor(message = t('It was already shown.')) { super(message); this.name = 'RevealAlreadyShown'; }
}

/**
 * POSTs `body` to `path` and reads the secret from the answer with `read`.
 * The deadline wins on its own: the request is told to stop, and whether or
 * not it does, the wait ends here.
 */
export async function revealOnce<T>(path: string, body: unknown, read: (data: Record<string, unknown>) => T | undefined, waitMs = REVEAL_WAIT_MS): Promise<T> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), waitMs);
  const unanswered = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new RevealUncertain(true)), { once: true }));
  try {
    const response = await Promise.race([api.post<Record<string, unknown>>(path, body, { signal: controller.signal }), unanswered]);
    if (!response.error) {
      const secret = response.data ? read(response.data) : undefined;
      if (secret !== undefined) return secret;
      throw new RevealUncertain(false, t('the answer held nothing'));
    }
    // Only the API's own JSON refusal is a refusal; the rest is uncertain by the answer's shape:
    // no status, an answer the client could not read, a 2xx without the secret, or 5xx and 408.
    if (response.status === undefined || response.undecodable || response.status < 400 || response.status >= 500 || response.status === 408) throw new RevealUncertain(false, response.error);
    if (response.status === 410 || response.code === 'INSTANCE_BACKUP_KEY_SHOWN') throw new RevealAlreadyShown(response.error);
    throw new ApiError(response);
  } catch (error) {
    if (controller.signal.aborted) throw new RevealUncertain(true);
    if (error instanceof RevealUncertain || error instanceof RevealAlreadyShown || error instanceof ApiError) throw error;
    throw new RevealUncertain(false, error instanceof Error ? error.message : undefined);
  } finally {
    clearTimeout(deadline);
  }
}
