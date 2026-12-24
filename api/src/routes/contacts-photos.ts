import type { RouteRequest } from '../types';
import type { UploadBody } from '../http/route';
import type { ContactResponse } from '../contracts/contacts';
import fs from 'node:fs';
import { clientError } from '../http/errors';
import { defineRoutes } from '../http/route';
import { log } from '../log';
import { getContact } from '../services/contacts';
import { CONTACT_PHOTO_MAX_BYTES, contactPhotoFile, removeContactPhoto, setContactPhoto } from '../services/contact-photos';

// Contact photos (D6): GET, PUT and DELETE /api/contacts/:id/photo. A PUT
// takes the picture as the raw body of any type; the server converts it
// (services/contact-photos.ts). Reads stay open during a contacts restore;
// writes are refused. Every route is gated by the Contacts module. Removing
// a photo deletes it for good, so it names the bin.delete policy (F13).
// A PUT replaces the picture, an edit the person makes on purpose.
type Request = RouteRequest & { url: string; params: Record<string, string> };

function failed(error: unknown, fallback: string) {
  const answer = clientError(error, fallback);
  if (answer.status >= 500) log.error('contacts', fallback, error);
  return answer;
}

// The photo is private and may change or be revoked at any moment: the
// browser keeps it (private) but asks every time (no-cache), and the ETag
// (the file's sha256) turns an unchanged photo into a 304. The URL's v=
// parameter only makes a new picture a new address for the page.
const PHOTO_HEADERS = { 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' };

const readRoute = { auth: 'user' as const, module: 'contacts' };
const writeRoute = { ...readRoute };

export = defineRoutes({
  'GET /api/contacts/:id/photo': { ...readRoute, gates: 'background-sync', handler: async (req: Request, userId: string) => {
    try {
      const size = new URL(req.url, 'http://unihub.invalid').searchParams.get('size') || 'full';
      if (size !== 'full' && size !== 'thumb') return { error: 'size must be full or thumb', status: 400, code: 'INVALID_INPUT' };
      const file = await contactPhotoFile(userId, req.params.id, size);
      // The boundary answers a matching If-None-Match with 304 instead.
      return {
        __raw: await fs.promises.readFile(file.path),
        __contentType: 'image/jpeg', __disposition: 'inline', __filename: 'photo.jpg',
        __etag: file.etag, __headers: PHOTO_HEADERS,
      };
    } catch (error) { return failed(error, 'Failed to load contact photo'); }
  } },

  'PUT /api/contacts/:id/photo': { ...writeRoute, gates: 'background-sync', body: { kind: 'upload', limit: CONTACT_PHOTO_MAX_BYTES }, handler: async (req: Request, userId: string, body: unknown) => {
    try {
      // The apps' syncs say ?source=android or ?source=ios; anything else is an upload.
      const named = new URL(req.url, 'http://unihub.invalid').searchParams.get('source');
      const source = named === 'android' || named === 'ios' ? named : 'upload';
      await setContactPhoto(userId, req.params.id, { path: (body as UploadBody).path }, source);
      const answer: ContactResponse = { contact: await getContact(userId, req.params.id) };
      return { ...answer };
    } catch (error) { return failed(error, 'Failed to save contact photo'); }
  } },

  'DELETE /api/contacts/:id/photo': { ...writeRoute, gates: 'background-sync', destructive: ['bin.delete'], handler: async (req: Request, userId: string) => {
    try {
      await removeContactPhoto(userId, req.params.id, userId);
      const answer: ContactResponse = { contact: await getContact(userId, req.params.id) };
      return { ...answer };
    } catch (error) { return failed(error, 'Failed to remove contact photo'); }
  } },
});
