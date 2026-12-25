import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import fixture from '../../ios/Tests/Fixtures/bridge-messages.json';
import { emitAppEvent } from '@/lib/app-events';
import { useAppChatNotices } from '@/hooks/use-app-chat-notices';
import {
  androidApp, appBridgeLevel, appContacts, appFileActions, appHandsOverFiles, appInstall, appLacksNativeLock, appNeedsUpdateForCalls,
  appNeedsUpdateForNotifications, appNotifications, appNotify, appWithoutBridge, callSupport, canInstallAndroidApp, changeAppServer,
  describeUserAgent, deviceLock, handCallToApp, hapticTick, iosApp, iosBridgeLevel, onAppOpen, placeCallInApp, saveFile, showThemeInApp,
} from '@/lib/platform';

const settings = vi.hoisted(() => ({ detail: 'full' }));
vi.mock('@/hooks/use-settings', () => ({ useUserSettings: () => ({ values: { chat_notification_detail: settings.detail } }) }));

// The page in the iPhone app (ios/App/Web/Bridge.swift): its own bridge, by
// name, and none of the Android app's paths.
const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 UniHubIOS/0.44.0 (12) UniHubBridge/1';

function userAgent(value: string) {
  Object.defineProperty(window.navigator, 'userAgent', { configurable: true, get: () => value });
}

/** How the app reads a posted message (Bridge.parse): its type, and the id an answer needs. */
function appReads(raw: string) {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { type: null, id: null }; }
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof (value as { type?: unknown }).type !== 'string') return { type: null, id: null };
  const { type, id } = value as { type: string; id?: unknown };
  return { type, id: typeof id === 'string' && id.length >= 1 && id.length <= 64 ? id : null };
}

/** The app's bridge: answers every question with `answer(message)`, as BridgeHandler does. */
function bridge(answer: (message: Record<string, unknown>) => Record<string, unknown> = () => ({})) {
  const sent: Record<string, unknown>[] = [];
  const raws: string[] = [];
  const listeners = new Set<(event: { data: string }) => void>();
  window.UniHubIOS = {
    postMessage(raw: string) {
      raws.push(raw);
      const message = JSON.parse(raw);
      sent.push(message);
      if (message.id) queueMicrotask(() => listeners.forEach(listener => listener({ data: JSON.stringify({ ok: true, ...answer(message), id: message.id }) })));
    },
    addEventListener(_type, callback) { listeners.add(callback); },
    removeEventListener(_type, callback) { listeners.delete(callback); },
  };
  return Object.assign(sent, { raws });
}

afterEach(() => {
  delete window.UniHubIOS;
  delete window.UniHubAndroid;
  userAgent(BROWSER);
  window.history.replaceState(null, '', '/');
});

describe('the page in the iPhone app', () => {
  it('reads the bridge messages of the shared fixture as the app does', () => {
    expect(fixture.messages.length).toBeGreaterThan(0);
    for (const test of fixture.messages) expect(appReads(test.raw), test.name).toEqual({ type: test.type, id: test.id });
  });

  it('knows the app and its bridge level from the user agent, and the Android app is not there', () => {
    userAgent(IPHONE);
    expect(iosApp()).toEqual({ version: '0.44.0', build: 12 });
    expect(iosBridgeLevel()).toBe(1);
    expect(iosBridgeLevel(IPHONE.replace(' UniHubBridge/1', ''))).toBe(0);
    expect(iosApp(BROWSER)).toBeNull();
    expect(describeUserAgent(IPHONE)).toBe('UniHub app on iPhone');
    expect([androidApp(), appBridgeLevel(), canInstallAndroidApp()]).toEqual([null, 0, false]);
  });

  it('sends files, the lock, notifications, contacts and the install through its bridge, each message one the app answers', async () => {
    userAgent(IPHONE);
    const sent = bridge(message => {
      if (message.type === 'install') return { channel: 'sideload', expires: '2026-12-31T10:00:00Z', widgets: false };
      if (message.type === 'contacts') return { state: { enabled: message.action === 'enable', access: 'full', count: 3, lastSync: null, problem: null, message: null } };
      if (message.type === 'notifications') return { state: { enabled: true, endpoint: null, permission: 'granted', background: 'allowed', connected: true, delivery: 'open' } };
      if (message.type === 'appLock' && message.action === 'state') return { due: true, hiddenForMs: 5000, freshProcess: false, deviceLockedSinceHidden: false, authenticatedAt: null };
      return {};
    });
    // iOS cannot tell a hidden app that the phone locked: so before the app's first answer too.
    const lock = deviceLock();
    expect(lock.capabilities.deviceLockSignal).toBe(false);
    expect((await lock.state()).due).toBe(true);
    expect(await appInstall()).toEqual({ channel: 'sideload', expires: '2026-12-31T10:00:00Z', widgets: false });
    expect((await appContacts()!.enable()).enabled).toBe(true);
    expect((await appNotifications()!.status()).enabled).toBe(true);
    await appFileActions()!.run('share', { url: '/api/file-tickets/t1', name: 'a.pdf', type: 'application/pdf' });
    expect(appHandsOverFiles()).toBe(true);
    await saveFile(new Blob(['hello']), 'note.txt');
    appNotify({ title: 'Alex Example', body: 'New message', url: '/chat?c=c1', thread: 'chat:c1' });
    hapticTick();
    showThemeInApp(true, '#000000');
    changeAppServer();

    expect(sent.map(({ type, action }) => action ? `${type}:${action}` : type)).toEqual([
      'appLock:state', 'install:info', 'contacts:enable', 'notifications:status', 'fileAction:share',
      'saveFileStart', 'saveFileChunk', 'saveFileEnd', 'notify', 'haptic', 'theme', 'changeServer',
    ]);
    expect(sent.find(message => message.type === 'notify')).toMatchObject({ title: 'Alex Example', body: 'New message', url: `${window.location.origin}/chat?c=c1`, thread: 'chat:c1' });
    expect(sent.find(message => message.type === 'fileAction')).toMatchObject({ url: `${window.location.origin}/api/file-tickets/t1`, name: 'a.pdf' });
    // A question carries an id the app keeps; news needs none.
    for (const raw of sent.raws) {
      const read = appReads(raw);
      expect(read.type).not.toBeNull();
      if (['install', 'contacts', 'notifications', 'appLock', 'fileAction', 'saveFileStart', 'saveFileChunk', 'saveFileEnd'].includes(read.type!)) expect(read.id, raw).not.toBeNull();
    }
  });

  it('runs no Android-only path', () => {
    userAgent(IPHONE);
    const sent = bridge();
    expect([appNeedsUpdateForCalls(), appNeedsUpdateForNotifications(), appWithoutBridge(), appLacksNativeLock()]).toEqual([false, false, false, false]);
    handCallToApp('call-1', 'ring', 'Alex');
    placeCallInApp({ user_id: 'alex' }, 'Alex');
    // Calls run in the page, as in Safari.
    expect(callSupport()).not.toBe('app');
    expect([...sent]).toEqual([]);
  });

  it('is a browser while the app shows it as one (no bridge): the page uses its own lock and downloads', async () => {
    userAgent(IPHONE);
    expect([appFileActions(), appNotifications(), appContacts(), appHandsOverFiles(), await appInstall()]).toEqual([null, null, null, false, null]);
    // The page's own lock decides from its timeline.
    expect((await deviceLock().state()).due).toBeNull();
  });

  it('lets a tapped notification open its page through the router, only on this server', () => {
    const go = vi.fn();
    const stop = onAppOpen(go);
    expect(window.UniHubOpen!('/calendar?event=e1#top')).toBe(true);
    expect(window.UniHubOpen!('//other.example/x')).toBe(false);
    expect(window.UniHubOpen!('javascript:alert(1)')).toBe(false);
    expect(go.mock.calls).toEqual([['/calendar?event=e1#top']]);
    // A page guarding unsaved work (a running recording) asks here: staying is an answer too, so the app never reloads the page and ends a call.
    const guard = (event: Event) => { event.preventDefault(); };
    window.addEventListener('beforeunload', guard);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(window.UniHubOpen!('/chat')).toBe(true);
    expect(go).toHaveBeenCalledTimes(1);
    ask.mockReturnValue(true);
    expect(window.UniHubOpen!('/chat')).toBe(true);
    expect(go).toHaveBeenLastCalledWith('/chat');
    window.removeEventListener('beforeunload', guard);
    expect(ask).toHaveBeenCalledTimes(2);
    stop();
    expect(window.UniHubOpen).toBeUndefined();
  });

  it('shows a new chat message as a notification with the server\'s words, never for the chat on screen', () => {
    userAgent(IPHONE);
    const sent = bridge();
    const { rerender } = renderHook(() => useAppChatNotices());
    const now = new Date().toISOString();
    const news = (fields: Partial<{ chat: string | null; mentioned: boolean; notify: 'all' | 'mentions' | 'none'; created_at: string; conversation_id: string }>) =>
      act(() => emitAppEvent('unihub:chat-message', { conversation_id: 'c1', sender: 'Alex Example', chat: null, mentioned: false, notify: 'all', created_at: now, ...fields }));
    news({});
    news({ chat: 'Team', mentioned: true });
    news({ notify: 'mentions' });
    news({ notify: 'none', mentioned: true });
    news({ created_at: new Date(Date.now() - 3_600_000).toISOString() });
    window.history.replaceState(null, '', '/chat?c=c1');
    news({});
    news({ conversation_id: 'c2', chat: 'Team' });
    settings.detail = 'none';
    rerender();
    news({ conversation_id: 'c2', chat: 'Team' });
    settings.detail = 'full';
    expect(sent.map(({ title, body, url, thread }) => [title, body, new URL(String(url)).pathname + new URL(String(url)).search, thread])).toEqual([
      ['Alex Example', 'New message', '/chat?c=c1', 'chat:c1'],
      ['Alex Example mentioned you in Team', 'New message', '/chat?c=c1', 'chat:c1'],
      ['Alex Example in Team', 'New message', '/chat?c=c2', 'chat:c2'],
      ['New message', '', '/chat?c=c2', 'chat:c2'],
    ]);
  });
});
