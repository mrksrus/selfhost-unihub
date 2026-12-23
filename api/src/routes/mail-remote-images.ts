import type { ServerResponse } from 'node:http';
import type { RouteRequest, ApiError } from '../types';
import type { RemoteImageTicketResponse } from '../contracts/mail';
import { clientError, unauthorized } from '../http/errors';
import { log } from '../log';
import { defineRoutes } from '../http/route';
import { getAuthTokenFromRequest } from '../auth';
import { liveSessionId } from '../services/sessions';
import { fetchRemoteImage, remoteImageTicket } from '../services/mail-remote-images';

// Remote images of a message, through UniHub (services/mail-remote-images.ts).
// Reads only, so a running mail restore does not stop them.
type Request = RouteRequest & { url: string; params: Record<string, string> };

function failed(error: unknown, fallback: string) {
  if (!(error as ApiError).status) log.error('mail', fallback, error);
  return clientError(error, fallback);
}

export = defineRoutes({
  'GET /api/mail/emails/:id/remote-images': { auth: 'user', module: 'mail', body: { kind: 'none' },
    handler: async (req: Request, userId: string) => {
      try {
        const sessionId = await liveSessionId(userId, getAuthTokenFromRequest(req));
        if (!sessionId) throw unauthorized('SESSION_REQUIRED', 'Unauthorized');
        return { ...await remoteImageTicket(userId, sessionId, req.params.id) } satisfies RemoteImageTicketResponse;
      } catch (error) { return failed(error, 'Failed to prepare the images'); }
    } },

  // Public: the message's frame sends no cookie, so the ticket is the credential. A GET changes nothing, so the CSRF check lets it pass.
  'GET /api/mail/remote-image': { auth: 'public', module: 'mail', body: { kind: 'none' }, csrf: 'token',
    handler: async (req: Request, _userId: string | null, _body: unknown, res: ServerResponse) => {
      // A request that did carry the session must not renew its cookie from an image answer.
      res.removeHeader('Set-Cookie');
      const stopped = new AbortController();
      res.once('close', () => stopped.abort());
      try {
        const query = new URL(req.url, 'http://unihub.invalid').searchParams;
        const image = await fetchRemoteImage(query.get('ticket'), query.get('url'), stopped.signal);
        return {
          __raw: image.bytes,
          __contentType: image.contentType,
          __filename: 'image',
          __disposition: 'inline',
          __headers: { 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer' },
        };
      } catch (error) { return failed(error, 'Failed to load the image'); }
    } },
});
