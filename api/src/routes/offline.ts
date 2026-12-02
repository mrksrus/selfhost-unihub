import crypto from 'node:crypto';
import type { ApiError, RouteRequest } from '../types';
import { createOfflineSnapshot } from '../services/offline';
import { defineRoutes } from '../http/route';

export = defineRoutes({
  // Offline copies forbidden (0.30): no new snapshot; each device deletes its own when it reads the policy.
  'GET /api/offline/snapshot': { auth: 'user', module: null, requires: ['offline.copies'], handler: async (_req: RouteRequest, userId: string) => {
    try {
      const snapshot = await createOfflineSnapshot(userId);
      // The page sends the hash of the copy it holds; the same content is answered 304.
      const { savedAt, bytes, ...content } = snapshot;
      return { snapshot, __etag: crypto.createHash('sha256').update(JSON.stringify(content)).digest('base64url') };
    }
    catch (error) {
      console.error('[OFFLINE] Snapshot failed:', (error as ApiError).message);
      return { error: (error as ApiError).status === 413 ? (error as ApiError).message : 'Could not prepare offline data. Your previous snapshot was kept.', status: (error as ApiError).status === 413 ? 413 : 500 };
    }
  } },
});
