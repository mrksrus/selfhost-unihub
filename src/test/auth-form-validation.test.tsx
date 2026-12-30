import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Auth from '@/pages/Auth';
import { Toaster } from '@/components/ui/toaster';

const signIn = vi.fn(async () => ({ error: null as Error | null }));
let user: { id: string } | null = null;

vi.mock('@/contexts/useAuth', () => ({
  useAuth: () => ({ user, loading: false, signIn, signUp: vi.fn(), verifyTwoFactorLogin: vi.fn() }),
}));
vi.mock('@/lib/auth-api', () => ({ fetchPublicSignupMode: vi.fn(async () => ({ mode: 'disabled', dataRules: [], rulesRevision: null, passwordReset: true })) }));

beforeEach(() => { signIn.mockClear(); user = null; sessionStorage.clear(); });

// The form checks the address and the password length in the browser before
// anything is sent (src/pages/Auth.tsx, zod).
describe('the sign-in form', () => {
  const fill = (email: string, password: string) => {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
    // Submits past the inputs' own browser checks, so only the page's validation decides.
    fireEvent.submit(screen.getByRole('button', { name: 'Sign in' }).closest('form')!);
  };

  it('names a wrong address and a short password and sends nothing', async () => {
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fill('not-an-address', 'short');
    expect(await screen.findByText('Please enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 12 characters')).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('signs in with a valid address and a long enough password', async () => {
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fill('person@example.com', 'a-long-enough-password');
    await waitFor(() => expect(signIn).toHaveBeenCalledWith('person@example.com', 'a-long-enough-password'));
    expect(screen.queryByText('Please enter a valid email address')).not.toBeInTheDocument();
  });

  it('Back to sign in from the reset form puts focus in the first field', async () => {
    render(<MemoryRouter><Auth /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });
  // Changing the password signs this device out, and every notice of the session goes with it.
  it('says on the sign-in page that the password was changed, until the next sign-in', async () => {
    sessionStorage.setItem('unihub:password-changed', '1');
    const page = render(<MemoryRouter><Auth /></MemoryRouter>);
    expect(await screen.findByRole('status')).toHaveTextContent('Password changedAll devices were signed out. Sign in again with your new password.');
    user = { id: 'user-1' };
    page.rerender(<MemoryRouter><Auth /></MemoryRouter>);
    await waitFor(() => expect(sessionStorage.getItem('unihub:password-changed')).toBeNull());
  });
  // The sign-in with a recovery code can reload the page into the person's language; the notice waits in the tab.
  it('says that a recovery code was used after the sign-in reloaded the page, once', async () => {
    sessionStorage.setItem('unihub:recovery-codes-left', '1');
    user = { id: 'user-1' };
    render(<MemoryRouter><Auth /><Toaster /></MemoryRouter>);
    expect(await screen.findByText('Recovery code used')).toBeInTheDocument();
    expect(screen.getByText('1 recovery code remains. Generate new ones from Settings soon.')).toBeInTheDocument();
    expect(sessionStorage.getItem('unihub:recovery-codes-left')).toBeNull();
  });
});
