import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deleteLockRecords } from '@/lib/app-lock/db';
import { noteActive, noteHidden, writeTimelineConfig } from '@/lib/app-lock/timeline';
import type { AppLockArea } from '../../api/src/contracts/devices';

// The app lock hides no notification text in the service worker: the
// server rendered the person's level. This runs the worker's real source
// against the page's real lock writes.

let source = '';
beforeAll(() => {
  const file = path.resolve(__dirname, '../../workers/sw-custom.ts');
  source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
});
afterEach(async () => { await deleteLockRecords(); });

type Shown = { title: string; options: { body: string; data: { url: string } } };
async function worker(userId = 'alex') {
  const shown: Shown[] = [];
  const self = {
    location: { origin: 'https://unihub.test' },
    addEventListener() {},
    registration: { async showNotification(title: string, options: Shown['options']) { shown.push({ title, options }); }, async getNotifications() { return []; } },
    clients: { async matchAll() { return []; } },
  };
  const context = vm.createContext({ self, indexedDB, URL, console, Promise, setTimeout, clearTimeout, Date, caches: { delete: async () => true } });
  vm.runInContext(source, context);
  await context.setUser(userId);
  return { shown, context, self: self as typeof self & { unihubWithBoundUser: <T>(userId: string, task: (bound: boolean) => Promise<T>) => Promise<T>; unihubSignedOut: () => Promise<boolean> } };
}

let count = 0;
const push = (fields: Record<string, unknown>) => ({ version: 1, userId: 'alex', dedupeKey: `key-${++count}`, url: '/mail', ...fields });
const mail = () => push({ kind: 'mail', title: 'New Email', body: 'Dana Example: Quarterly figures' });
const reminder = () => push({ kind: 'reminder', title: 'Dentist at 10', body: 'Event is starting now', url: '/calendar' });

async function lock(scope: AppLockArea[], { hiddenAgoMs }: { hiddenAgoMs: number | null }) {
  await writeTimelineConfig('alex', { scope, relockAfterMs: 60_000, onDeviceLock: false, method: 'pin' });
  if (hiddenAgoMs === null) await noteActive('alex', Date.now());
  else await noteHidden('alex', Date.now() - hiddenAgoMs);
}

describe('notifications while the app lock is on', () => {
  it('a locked module’s notification and a recording upload notice keep their text', async () => {
    await lock(['app'], { hiddenAgoMs: 5 * 60_000 });
    const { shown, context, self } = await worker();
    expect(await context.deliverNotification(mail())).toBe(true);
    expect(await context.deliverNotification(reminder())).toBe(true);
    expect(shown.map(({ title, options }) => [title, options.body])).toEqual([['New Email', 'Dana Example: Quarterly figures'], ['Dentist at 10', 'Event is starting now']]);
    expect(await self.unihubWithBoundUser('alex', async bound => bound)).toBe(true);
    expect(await self.unihubWithBoundUser('blair', async bound => bound)).toBe(false);
  });

  it('the worker counts the browser as signed out once the page unbound its person, whatever the server’s session says', async () => {
    const { context, self } = await worker();
    expect(await self.unihubSignedOut()).toBe(false);
    // Whom a share belongs to while the server gives no answer (no network here): unknown, unless the person signed out.
    expect(await context.signedInUserId()).toBeNull();
    await context.setUser(null);
    expect(await self.unihubSignedOut()).toBe(true);
    expect(await context.signedInUserId()).toBe(false);
  });
});
