import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { receiveShared, SHARE_CACHE } from '@/lib/platform';
import { handShared, takeShared } from '@/lib/share';

// Cache Storage as the service worker leaves it (workers/sw-custom.ts stashShare).
const stores = new Map<string, Map<string, Response>>();
const fakeCaches = {
  has: async (name: string) => stores.has(name),
  open: async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return { match: async (url: string) => store.get(url)?.clone(), put: async (url: string, response: Response) => { store.set(url, response); } };
  },
  delete: async (name: string) => stores.delete(name),
};

function stash(owner: string | null, at = Date.now()) {
  stores.set(SHARE_CACHE, new Map([
    ['/share/items', new Response(JSON.stringify({ at, owner, title: 'Team dinner', text: 'See you there', url: 'https://example.org/dinner',
      files: [{ name: 'dinner.ics', type: 'text/calendar' }], refused: ['huge.mov'] }))],
    ['/share/file/0', new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')],
  ]));
}

beforeEach(() => { stores.clear(); vi.stubGlobal('caches', fakeCaches); });
afterEach(() => vi.unstubAllGlobals());

describe('what the browser kept from a share', () => {
  it('is offered once, to the account signed in when it was shared, or to whoever signs in when the server could not say', async () => {
    stash('user-a');
    expect(await receiveShared('user-b')).toBeNull();
    // Dropped, not kept for its owner either: another account's page has seen that it exists.
    expect(stores.has(SHARE_CACHE)).toBe(false);
    expect(await receiveShared('user-a')).toBeNull();

    stash('user-a');
    const items = await receiveShared('user-a');
    expect(items).toMatchObject({ title: 'Team dinner', text: 'See you there\nhttps://example.org/dinner', refused: ['huge.mov'] });
    expect(items?.files.map(file => [file.name, file.type])).toEqual([['dinner.ics', 'text/calendar']]);
    expect(await receiveShared('user-a')).toBeNull();

    stash(null);
    expect((await receiveShared('user-b'))?.title).toBe('Team dinner');

    stash('user-a', Date.now() - 11 * 60_000);
    expect(await receiveShared('user-a')).toBeNull();
  });

  it('is dropped with what the page still holds when the signed-in session ends', async () => {
    stash('user-a');
    handShared({ title: 'Kept in the page', text: '', files: [], refused: [] });
    const { unmount } = render(<SessionQueryProvider privateSession>page</SessionQueryProvider>);
    unmount();
    await waitFor(() => expect(stores.has(SHARE_CACHE)).toBe(false));
    expect(takeShared()).toBeNull();
  });
});
