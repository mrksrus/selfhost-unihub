import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionQueryProvider } from '@/components/SessionQueryProvider';
import { ChatCallLayer } from '@/components/chat/ChatCallLayer';
import type { CallView, ChatCalls } from '@/lib/chat/call';

// The call's screens over a page, with a fixed call in place of the server's: what the keyboard may and may not do to a call.
const state: { held: { calls: ChatCalls; call: CallView | null } | null } = { held: null };
vi.mock('@/hooks/use-chat-calls', () => ({ useChatCalls: () => state.held, useHandCallsToApp: () => undefined }));
vi.mock('@/hooks/use-chat-engine', () => ({ useJoinedChat: () => true }));

const view = (fields: Partial<CallView>): CallView => ({
  id: 'call-1', conversation_id: 'chat-blair', peer: { user_id: 'user-blair', name: 'Blair Example' }, incoming: false, state: 'active', ended: null, reason: null,
  answered_at: new Date().toISOString(), muted: false, here: true, sound: null, silenced: false, forbidden: false, through_server: false, members: null, ...fields,
});
function show(call: CallView) {
  const calls = { subscribe: () => () => undefined, snapshot: () => call, sync: vi.fn(), start: vi.fn(), answer: vi.fn(), decline: vi.fn(), hangUp: vi.fn(), mute: vi.fn(), play: vi.fn(), dismiss: vi.fn() };
  state.held = { calls: calls as unknown as ChatCalls, call };
  render(<MemoryRouter><SessionQueryProvider privateSession><ChatCallLayer /></SessionQueryProvider></MemoryRouter>);
  return calls;
}
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

afterEach(() => { cleanup(); state.held = null; });

describe('a call over the page', () => {
  it('rings with the focus on no button, and Escape neither answers nor declines', () => {
    const calls = show(view({ incoming: true, state: 'ringing', here: false, answered_at: null }));
    const dialog = screen.getByRole('alertdialog', { name: 'Blair Example is calling' });
    expect(document.activeElement).toBe(dialog);
    escape();
    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(calls.answer).not.toHaveBeenCalled();
    expect(calls.decline).not.toHaveBeenCalled();
    expect(document.title).toBe('Blair Example is calling');
  });

  it('tells the iPhone app of a ringing call once, also when the app lock mounts the layer again', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 UniHubIOS/0.44.0 (12) UniHubBridge/1');
    const postMessage = vi.fn();
    window.UniHubIOS = { postMessage };
    const ringing = view({ id: 'call-ringing', incoming: true, state: 'ringing', answered_at: null });
    show(ringing);
    cleanup();
    show(ringing);
    const notices = postMessage.mock.calls.map(([raw]) => JSON.parse(raw)).filter(message => message.type === 'notify');
    expect(notices).toEqual([expect.objectContaining({ title: 'Blair Example is calling', thread: 'call:call-ringing' })]);
    delete window.UniHubIOS;
    vi.restoreAllMocks();
  });

  it('Escape and "Hide" put a running call aside without hanging up, and the bar brings it back', () => {
    const calls = show(view({}));
    expect(screen.getByRole('timer', { name: 'Call time' })).toBeInTheDocument();
    escape();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the call with Blair Example' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.hangUp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the call with Blair Example' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(calls.hangUp).toHaveBeenCalledTimes(1);
  });

  it('a call that failed before it was answered names the other person, and one through UniHub says why', () => {
    show(view({ state: 'ended', ended: 'failed', answered_at: null }));
    expect(screen.getByRole('dialog')).toHaveTextContent('The call did not connect on Blair Example\'s device.');
    cleanup();
    show(view({ state: 'ended', ended: 'failed' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Could not connect. Check the connection and try again.');
    cleanup();
    show(view({ state: 'ended', ended: 'failed', cause: 'other-browser' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Blair Example is on a browser that cannot carry calls between networks.');
  });

  it('a group call is one from its start, and joining it while in it on another device says so', () => {
    // Before the server answers, the start names the chat and has no people yet.
    show(view({ id: null, conversation_id: 'chat-team', peer: { user_id: null, name: 'Team' }, state: 'calling', answered_at: null }));
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
    cleanup();
    const members = [{ user_id: 'user-me', name: 'Me', state: 'joined' as const, muted: false, speaking: false }];
    show(view({ conversation_id: 'chat-team', peer: { user_id: null, name: 'Team' }, members, state: 'ended', ended: 'answered-elsewhere' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('You are in this call on another device.');
  });

  it('another tab\'s call is a line without controls', () => {
    show(view({ state: 'ended', ended: 'other-tab', here: false }));
    expect(screen.getByRole('status')).toHaveTextContent('On a call in another tab');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
