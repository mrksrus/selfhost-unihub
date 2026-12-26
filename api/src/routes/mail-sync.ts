import type { RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, ApiError } from '../types';
import { db } from '../state';
import { log } from '../log';
import {
  scheduleMailAccountSync,
  getMailSyncState,
  cancelMailAccountSync,
} from '../services/mail';
import { routeError } from './mail-route-helpers';
import { tr } from '../i18n';
import { currentLanguage } from '../i18n/language';

type Request = RouteRequest & { url: string; params: Record<string, string> };
interface Input { account_id?: string }

export = {
  'GET /api/mail/sync/status': async (req: Request, userId: string | null) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    const accountId = new URL(req.url, 'http://localhost').searchParams.get('account_id');
    const [accounts] = await db.execute<RowDataPacket[]>(`SELECT id, sync_status FROM mail_accounts WHERE user_id = ?
      ${accountId ? 'AND id = ?' : ''} ORDER BY created_at`, accountId ? [userId, accountId] : [userId]);
    if (accountId && !accounts.length) return { error: 'Account not found', status: 404 };
    return { accounts: await Promise.all(accounts.map(async account => await getMailSyncState(account.id) || {
      account_id: account.id,
      state: account.sync_status === 'error' ? 'error' : account.sync_status === 'cancelled' ? 'cancelled' : 'idle',
      phase: null, processed: 0, total: null, started_at: null, updated_at: null,
      error: account.sync_status === 'error' ? 'The last sync failed; retry to see a detailed error.' : null,
    })) };
  },

  'POST /api/mail/sync': async (req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };

    try {
      if (!body?.account_id) return { error: 'Account ID required', status: 400 };

      // Verify account belongs to user before scheduling any provider work.
      const [accounts] = await db.execute<RowDataPacket[]>(
        'SELECT id, is_active FROM mail_accounts WHERE id = ? AND user_id = ?',
        [body.account_id, userId]
      );
      if (accounts.length === 0) return { error: 'Account not found', status: 404 };
      if (!accounts[0].is_active) return { error: 'Mail account is inactive', status: 409 };
      // The stored spelling: the scheduler's keys and the jobs' rows match it exactly.
      const account_id = String(accounts[0].id);

      const job = await scheduleMailAccountSync(account_id);
      job.promise.then(result => {
        if (result?.success === false) log.error('SYNC', 'Account sync failed', 'error' in result ? result.error : undefined, { account_id, provider: 'imap' });
      });
      return { success: true, started: job.started, alreadyRunning: job.alreadyRunning,
        account_id, message: tr(await currentLanguage(), job.started ? 'Sync queued; check status for progress.' : 'This account is already queued or syncing.'),
        status: job.started ? 202 : 200 };
    } catch (error) {
      console.error('[SYNC] Sync error:', error);
      return routeError(error, 'Failed to sync mail');
    }
  },

  'POST /api/mail/sync/cancel': async (_req: Request, userId: string | null, body: Input) => {
    if (!userId) return { error: 'Unauthorized', status: 401 };
    const accountId = body?.account_id;
    if (typeof accountId !== 'string' || !accountId.trim()) return { error: 'Account ID required', status: 400 };
    try {
      const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM mail_accounts WHERE id = ? AND user_id = ?', [accountId, userId]);
      if (!accounts.length) return { error: 'Account not found', status: 404 };
      const requested = await cancelMailAccountSync(String(accounts[0].id));
      // A running IMAP command stops cooperatively. The status endpoint, not
      // this acknowledgement, establishes when its cleanup has completed.
      return { success: true, account_id: String(accounts[0].id), cancellationRequested: requested,
        message: requested ? 'Cancellation requested; check sync status.' : 'No active sync for this account.',
        status: requested ? 202 : 200 };
    } catch (error) {
      console.error('[SYNC] Cancellation request failed:', (error as ApiError).message);
      return routeError(error, 'Could not request mail sync cancellation');
    }
  },
};
