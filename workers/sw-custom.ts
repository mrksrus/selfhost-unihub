// The browser supports renotify; the WebWorker declarations omit this option.
interface NotificationOptions { renotify?: boolean }
interface Payload { version?: unknown; userId?: unknown; dedupeKey?: unknown; title?: unknown; body?: unknown; url?: unknown; eventId?: unknown; emailId?: unknown; tag?: unknown; kind?: unknown; module?: unknown }
interface WorkerMessage { type?: string; userId?: unknown; payload?: Payload | null }
interface NotificationWorkerEvents { activate: ExtendableEvent; push: PushEvent; message: ExtendableMessageEvent & { data: WorkerMessage }; sync: ExtendableEvent & { tag: string }; periodicsync: ExtendableEvent; notificationclick: NotificationEvent }
interface NotificationWorkerScope extends Pick<ServiceWorkerGlobalScope, 'registration' | 'location' | 'clients'> { unihubWithBoundUser: <T>(userId: string, task: (bound: boolean) => Promise<T>) => Promise<T>; unihubSignedOut: () => Promise<boolean>; addEventListener<K extends keyof NotificationWorkerEvents>(type: K, listener: (event: NotificationWorkerEvents[K]) => void): void }
const notificationScope = self as unknown as NotificationWorkerScope;

// Delivery is driven by server Web Push. Periodic sync is not an alarm clock.
const NOTIFICATION_DB = 'unihub-notifications-v2';
const MAX_DELIVERED = 1000;
let deliveryQueue: Promise<unknown> = Promise.resolve();
let databasePromise: Promise<IDBDatabase> | null | undefined;

function openNotificationDatabase() {
  if (!databasePromise) databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NOTIFICATION_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('meta');
      const delivered = db.createObjectStore('delivered', { keyPath: 'key' });
      delivered.createIndex('shownAt', 'shownAt');
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); databasePromise = null; };
      resolve(request.result);
    };
    request.onerror = () => { databasePromise = null; reject(request.error); };
  });
  return databasePromise;
}
async function readStore(storeName: string, key: IDBValidKey): Promise<unknown> {
  const db = await openNotificationDatabase();
  return new Promise<unknown>((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function setUser(userId: string | null) {
  const db = await openNotificationDatabase();
  const previousUser = await readStore('meta', 'userId');
  if (previousUser === userId) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['meta', 'delivered'], 'readwrite');
    tx.objectStore('meta').put(userId || null, 'userId');
    tx.objectStore('delivered').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const notifications = await notificationScope.registration.getNotifications();
  notifications.forEach(notification => notification.close());
}
async function markDelivered(key: string) {
  const db = await openNotificationDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('delivered', 'readwrite');
    const store = tx.objectStore('delivered');
    store.put({ key, shownAt: Date.now() });
    const count = store.count();
    count.onsuccess = () => {
      let excess = count.result - MAX_DELIVERED;
      const cursor = store.index('shownAt').openCursor();
      cursor.onsuccess = () => {
        if (excess-- > 0 && cursor.result) { cursor.result.delete(); cursor.result.continue(); }
      };
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
function enqueueDelivery<T>(task: () => Promise<T>): Promise<T> {
  const next = deliveryQueue.then(task);
  deliveryQueue = next.catch(() => {});
  return next;
}
// Recording uploads (recording-uploads-sw.js) name a recording in a notice
// only while its account is the one bound here. The check and the notice run
// in this queue, so a sign-out or account switch cannot land between them.
notificationScope.unihubWithBoundUser = <T>(userId: string, task: (bound: boolean) => Promise<T>) => enqueueDelivery(async () =>
  task(await readStore('meta', 'userId') === userId));
// The page unbinds the account at sign-out (null; undefined was never bound). The server may not have
// heard of it yet, so its session alone does not say that someone is signed in here.
notificationScope.unihubSignedOut = () => enqueueDelivery(async () => await readStore('meta', 'userId') === null);
function safeTargetUrl(input: unknown) {
  try {
    const url = new URL(typeof input === 'string' ? input : '/dashboard', notificationScope.location.origin);
    return url.origin === notificationScope.location.origin ? url.toString() : `${notificationScope.location.origin}/dashboard`;
  } catch { return `${notificationScope.location.origin}/dashboard`; }
}
function notificationTargetUrl(data: Payload | null | undefined) {
  const url = new URL(safeTargetUrl(data?.url));
  // Older queued payloads and offline reminders stored the item ID separately.
  const parameter = url.pathname === '/mail' ? 'email' : ['/calendar', '/todo'].includes(url.pathname) ? 'event' : null;
  const id = parameter === 'email' ? data?.emailId : data?.eventId;
  if (parameter && typeof id === 'string' && id.length > 0 && id.length <= 128) url.searchParams.set(parameter, id);
  return url.toString();
}
async function bindAuthenticatedUser(userId: unknown) {
  if (typeof userId !== 'string' || userId.length > 64) return false;
  const currentUser = await readStore('meta', 'userId');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch('/api/auth/me?background=1', { credentials: 'include', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json', 'X-Background-Sync': '1' } });
    if (!response.ok) return false;
    const data = await response.json();
    if (data?.user?.id !== userId) return false;
    await setUser(userId);
    return true;
  } catch {
    // Offline clients may retain the already bound account, but cannot claim a new identity.
    return currentUser === userId;
  } finally { clearTimeout(timeout); }
}
async function deliverNotification(payload: Payload | null | undefined, showRepeat = false) {
  if (!payload || payload.version !== 1 || typeof payload.userId !== 'string' || typeof payload.dedupeKey !== 'string' || payload.dedupeKey.length > 512) return false;
  const activeUser = await readStore('meta', 'userId');
  if (activeUser !== payload.userId) return false;
  const key = `${activeUser}:${payload.dedupeKey}`;
  const repeated = !!await readStore('delivered', key);
  if (repeated && !showRepeat) return false;
  await notificationScope.registration.showNotification(String(payload.title || 'UniHub').slice(0, 120), {
    body: String(payload.body || '').slice(0, 400),
    icon: '/icons/icon-192x192.png', badge: '/icons/icon-72x72.png',
    // A payload tag groups notices that replace each other, such as reminders
    // about one recording upload. Each new chat message in a conversation alerts again.
    tag: typeof payload.tag === 'string' && payload.tag && payload.tag.length <= 128 ? payload.tag : payload.dedupeKey, renotify: !repeated && payload.kind === 'chat',
    data: { url: notificationTargetUrl(payload), userId: activeUser, eventId: payload.eventId, emailId: payload.emailId },
  });
  // Suppression and failures never acknowledge delivery. Shared worker storage deduplicates tabs and transports.
  await markDelivered(key);
  const clients = await notificationScope.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach(client => client.postMessage({ type: 'NOTIFICATION_DATA_CHANGED', userId: activeUser, kind: payload.kind }));
  return true;
}
notificationScope.addEventListener('activate', event => {
  event.waitUntil(Promise.all(['local-api-cache', 'api-cache', 'unihub-notification-state-v1'].map(name => caches.delete(name))));
});
// A push that shows nothing can make the browser show its own message or
// revoke the subscription. When the payload cannot be shown (malformed, or
// for an account not signed in here) show a generic notice without content.
async function deliverGenericNotification() {
  await notificationScope.registration.showNotification('UniHub', {
    // No person's setting applies here (no account on the device matched): the device's language decides.
    body: globalThis.navigator?.language?.toLowerCase().startsWith('de') ? 'Du hast eine neue Benachrichtigung. Öffne UniHub, um sie zu sehen.'
      : 'You have a new notification. Open UniHub to see it.',
    icon: '/icons/icon-192x192.png', badge: '/icons/icon-72x72.png',
    tag: 'unihub-generic', renotify: false, data: { url: '/', generic: true },
  });
  return true;
}
// A push always shows something: a repeated one again, quietly under its tag,
// and one that fails while it is prepared the generic notice.
async function deliverPush(payload: Payload | null | undefined) {
  try {
    if (await deliverNotification(payload, true)) return true;
  } catch (error) { console.error('[SW] Push delivery failed:', (error as Error).name); }
  return deliverGenericNotification();
}
notificationScope.addEventListener('push', event => {
  event.waitUntil(enqueueDelivery(async () => {
    let payload = null;
    try { payload = event.data?.json(); } catch { /* Shown as a generic notice. */ }
    return deliverPush(payload);
  }));
});
notificationScope.addEventListener('message', event => {
  const task = enqueueDelivery(async () => {
    if (event.data?.type === 'SET_NOTIFICATION_USER') {
      return bindAuthenticatedUser(event.data.userId);
    }
    if (event.data?.type === 'RESET_NOTIFICATION_STATE') {
      await setUser(null);
      await caches.delete('unihub-notification-state-v1');
      return true;
    }
    if (event.data?.type === 'DELIVER_LOCAL_NOTIFICATION') return deliverNotification(event.data.payload);
    return false;
  });
  event.waitUntil(task.then(shown => event.ports?.[0]?.postMessage({ ok: true, shown }), () => event.ports?.[0]?.postMessage({ ok: false })));
});
// Web Share Target (the manifest's share_target): another app's text and files
// arrive as a POST to /share. They are kept in Cache Storage for the /share
// page, which takes them once (src/lib/platform.ts receiveShared), with the
// account signed in now, so a later session of another account drops them.
// While nobody is signed in nothing is kept: it would reach whoever signs in next.
const SHARE_CACHE = 'unihub-share';
const SHARE_MAX_FILES = 20;
const SHARE_MAX_BYTES = 64 * 1024 * 1024;
interface ShareFetchEvent { request: Request; respondWith(response: Promise<Response>): void }
/** The account signed in now, false when nobody is, null when the server gave no answer. */
async function signedInUserId(): Promise<string | false | null> {
  try {
    if (await notificationScope.unihubSignedOut()) return false;
    const response = await fetch('/api/auth/me?background=1', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json', 'X-Background-Sync': '1' } });
    if (response.status === 401) return false;
    const id = response.ok ? (await response.json())?.user?.id : null;
    return typeof id === 'string' ? id : null;
  } catch { return null; }
}
async function stashShare(request: Request) {
  // Another website's form. A page can also hide where it comes from ("null"): then /share asks first.
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null' && origin !== notificationScope.location.origin) return Response.redirect('/share', 303);
  try {
    const form = await request.formData();
    const owner = await signedInUserId();
    if (owner === false) return Response.redirect('/share?signed-out', 303);
    const field = (name: string) => { const value = form.get(name); return typeof value === 'string' ? value : ''; };
    await caches.delete(SHARE_CACHE);
    const cache = await caches.open(SHARE_CACHE);
    const kept: File[] = [];
    const refused: string[] = [];
    let total = 0;
    for (const file of form.getAll('files')) {
      if (typeof file === 'string') continue;
      if (kept.length >= SHARE_MAX_FILES || total + file.size > SHARE_MAX_BYTES) { refused.push(file.name); continue; }
      total += file.size;
      await cache.put(`/share/file/${kept.length}`, new Response(file));
      kept.push(file);
    }
    await cache.put('/share/items', new Response(JSON.stringify({ at: Date.now(), owner, ask: origin === 'null', title: field('title'), text: field('text'), url: field('url'),
      files: kept.map(file => ({ name: file.name, type: file.type })), refused })));
  } catch (error) {
    // The page then says that nothing waits.
    console.error('[SW] Share not kept:', (error as Error).name);
    await caches.delete(SHARE_CACHE).catch(() => false);
  }
  return Response.redirect('/share', 303);
}
(self as unknown as { addEventListener(type: 'fetch', listener: (event: ShareFetchEvent) => void): void }).addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === notificationScope.location.origin && url.pathname === '/share') event.respondWith(stashShare(event.request));
});
// Retired installations may have a pending one-shot/periodic registration. Do not poll or consume reminders.
// Recording uploads have their own sync handler in recording-uploads-sw.js.
notificationScope.addEventListener('sync', event => { if (event.tag !== 'recording-uploads') event.waitUntil(Promise.resolve()); });
notificationScope.addEventListener('periodicsync', event => event.waitUntil(Promise.resolve()));
notificationScope.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    // Notices about recordings kept on this device carry no private content
    // and always lead to the Recordings page.
    const generic = event.notification.data?.generic === true || event.notification.data?.recordingUpload === true;
    if (!generic && await readStore('meta', 'userId') !== event.notification.data?.userId) return;
    const targetUrl = event.notification.data?.recordingUpload === true ? new URL('/recordings', notificationScope.location.origin).toString()
      : generic ? new URL('/', notificationScope.location.origin).toString() : notificationTargetUrl(event.notification.data);
    const clients = await notificationScope.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin !== notificationScope.location.origin) continue;
      if (client.url === targetUrl) return client.focus();
      if ('navigate' in client) {
        const navigated = await client.navigate(targetUrl).catch(() => null);
        if (navigated) return navigated.focus();
      }
    }
    return notificationScope.clients.openWindow(targetUrl);
  })());
});
