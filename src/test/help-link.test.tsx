import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelpLink } from '@/help/HelpLink';

const APP = 'Mozilla/5.0 (Linux; Android 16; wv) Chrome/140.0 Mobile UniHubAndroid/0.36.1 (36001) UniHubBridge/6';
const link = () => {
  render(<MemoryRouter><HelpLink article="chat-passphrase" label="Help: the chat passphrase" newTab /></MemoryRouter>);
  return screen.getByRole('link', { name: 'Help: the chat passphrase' });
};

afterEach(() => { vi.restoreAllMocks(); delete window.UniHubAndroid; });

describe('a "?" in a dialog', () => {
  it('opens the article in the phone\'s browser from the app, which has one window, so the dialog stays', () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(APP);
    const postMessage = vi.fn();
    window.UniHubAndroid = { postMessage };
    expect(fireEvent.click(link())).toBe(false);
    expect(postMessage.mock.calls.map(([message]) => JSON.parse(message as string))).toEqual([{ type: 'openExternal', url: `${window.location.origin}/help/chat-passphrase` }]);
  });

  it('is a link to a new tab in a browser', () => {
    const shown = link();
    expect(shown).toHaveAttribute('target', '_blank');
    expect(fireEvent.click(shown)).toBe(true);
  });
});
