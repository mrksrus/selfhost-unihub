import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { AuthContext, type AuthContextType } from '@/contexts/auth-context';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { useAfterStart } from '@/lib/start-phase';
import { api } from '@/lib/api';

// The page's own requests go first; what is not the open page waits for the
// start to be over, and never longer than the limit.
const acquire = vi.hoisted(() => vi.fn(() => ({ engine: {}, release: () => {} })));
vi.mock('@/lib/chat/engine', () => ({ acquireChatEngine: acquire }));
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ isEnabled: () => true }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks(); window.history.replaceState(null, '', '/'); });

function Page({ answer }: { answer: Promise<string> }) {
  const page = useQuery({ queryKey: ['page'], queryFn: () => answer });
  const afterStart = useAfterStart();
  const tray = useQuery({ queryKey: ['tray'], queryFn: () => api.get('/tray'), enabled: afterStart });
  useChatEngine();
  return <p>{`${page.data ?? 'loading'} ${tray.isFetched ? 'tray' : 'no tray'}`}</p>;
}

function mount(answer: Promise<string>) {
  const auth = { user: { id: 'alex', email: 'alex@example.com' } } as AuthContextType;
  return render(<AuthContext.Provider value={auth}><SessionQueryProvider privateSession><Page answer={answer} /></SessionQueryProvider></AuthContext.Provider>);
}

describe('after the start', () => {
  it('nothing behind the gate is asked before the page’s own answers are in', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    let answer!: (value: string) => void;
    mount(new Promise(resolve => { answer = resolve; }));
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(api.get).not.toHaveBeenCalled();
    expect(acquire).not.toHaveBeenCalled();
    act(() => answer('list'));
    await waitFor(() => expect(screen.getByText('list tray')).toBeInTheDocument());
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  it('opens at the limit when the page’s requests never go quiet', async () => {
    vi.useFakeTimers();
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    mount(new Promise(() => {}));
    await act(async () => { await vi.advanceTimersByTimeAsync(3_900); });
    expect(api.get).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    expect(api.get).toHaveBeenCalledWith('/tray');
  });

  it('opens when the page is hidden before it painted', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0);
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    mount(Promise.resolve('list'));
    await waitFor(() => expect(screen.getByText('list tray')).toBeInTheDocument(), { timeout: 3_000 });
  });

  it('Chat starts at once on its own page', async () => {
    window.history.replaceState(null, '', '/chat');
    mount(new Promise(() => {}));
    await waitFor(() => expect(acquire).toHaveBeenCalledTimes(1));
    expect(api.get).not.toHaveBeenCalled();
  });
});
