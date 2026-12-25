import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import InstallSettings from '@/components/pwa/InstallSettings';
import type { AppContactsState } from '@/lib/platform';

// Settings › Offline reading inside the iPhone app: what the page says of this
// install, and what it asks before contacts go to the phone.
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ isEnabled: () => true }) }));
vi.mock('@/hooks/use-policies', () => ({ usePolicy: () => ({ value: 'allowed', lock: undefined }) }));

const IPHONE_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 UniHubIOS/0.44.0 (12) UniHubBridge/1';
const contactsOff: AppContactsState = { enabled: false, access: 'undecided', count: 0, lastSync: null, problem: null, message: null };

/** The app's side: answers `install` and `contacts` at once, and keeps what the page sent. */
function app(install: Record<string, unknown>, contacts: (action: string) => Record<string, unknown> = () => ({ ok: true, state: contactsOff })) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPHONE_APP);
  const sent: { type: string; action: string }[] = [];
  const listeners = new Set<(event: { data: string }) => void>();
  window.UniHubIOS = {
    postMessage(raw: string) {
      const message = JSON.parse(raw);
      sent.push(message);
      const answer = message.type === 'install' ? { ok: true, ...install } : message.type === 'contacts' ? contacts(message.action) : null;
      if (answer) queueMicrotask(() => listeners.forEach(listener => listener({ data: JSON.stringify({ ...answer, id: message.id }) })));
    },
    addEventListener(_type, listener) { listeners.add(listener); },
  };
  return sent;
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><InstallSettings /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); delete window.UniHubIOS; });

describe('Settings in the iPhone app', () => {
  it('says what the Sideloadly install lacks and when it runs out, and the full one that it has widgets', async () => {
    app({ channel: 'sideload', expires: '2026-12-31T09:00:00Z', widgets: false });
    const first = mount();
    expect(await screen.findByText('This install has no widgets.')).toBeInTheDocument();
    expect(screen.getByText(/This install expires on .*2026.*Refresh it with Sideloadly/)).toBeInTheDocument();
    expect(screen.getByText('Notifications appear and calls ring only while UniHub is open.')).toBeInTheDocument();
    first.unmount();
    app({ channel: 'full', expires: null, widgets: true });
    mount();
    expect(await screen.findByText(/widgets can be added/)).toBeInTheDocument();
    expect(screen.getByText(/An install made with a free Apple ID expires after 7 days/)).toBeInTheDocument();
    expect(screen.queryByText('This install has no widgets.')).not.toBeInTheDocument();
  });

  it('shown as a browser, offers nothing the app could not do', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPHONE_APP);
    mount();
    expect(screen.getByText(/shows UniHub as a browser would/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('turns contacts on only after saying where they go, that they may appear twice and that they outlive the app', async () => {
    const on: AppContactsState = { ...contactsOff, enabled: true, access: 'full', count: 12, lastSync: '2026-12-24T10:00:00Z' };
    let state = contactsOff;
    const sent = app({ channel: 'sideload', expires: null, widgets: false }, action => {
      if (action === 'enable') state = on;
      if (action === 'remove') state = contactsOff;
      return { ok: true, state };
    });
    mount();
    expect(await screen.findByText('Off for this iPhone.')).toBeInTheDocument();
    // Nothing to remove yet: no button for it.
    expect(screen.queryByRole('button', { name: 'Remove…' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on…' }));
    const question = screen.getByRole('alertdialog');
    expect(question).toHaveTextContent('a group named UniHub in this iPhone’s default contacts account');
    expect(question).toHaveTextContent('may then appear twice');
    expect(question).toHaveTextContent('If you delete the UniHub app, these contacts stay on the iPhone.');
    expect(sent.filter(message => message.type === 'contacts').map(message => message.action)).toEqual(['status']);
    fireEvent.click(within(question).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText(/On\. 12 contacts on this iPhone/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove…' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove from this iPhone' }));
    expect(await screen.findByText('Off for this iPhone.')).toBeInTheDocument();
    expect(sent.filter(message => message.type === 'contacts').map(message => message.action)).toEqual(['status', 'enable', 'remove']);
  });

  it('shows the app\'s reason when it cannot sync', async () => {
    app({ channel: 'sideload', expires: null, widgets: false }, action => (action === 'enable'
      ? { ok: false, error: 'UniHub can see only some of your contacts, so it does not sync them.', state: { ...contactsOff, access: 'limited' } }
      : { ok: true, state: contactsOff }));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on…' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('UniHub can see only some of your contacts, so it does not sync them.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on…' })).toBeEnabled();
  });
});
