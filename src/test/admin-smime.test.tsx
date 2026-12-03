import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import AdminSmime from '@/pages/AdminSmime';
import { api } from '@/lib/api';

// Server › S/MIME certificates: the selection is state only the client has.
// What an import, a confirmation or a removal does is proven by the API's own tests and the e2e flow.

const state = vi.hoisted(() => ({ userId: 'admin-1' }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/useAuth', () => ({ useAuth: () => ({ user: { id: state.userId, role: 'owner', permissions: ['users.manage', 'server.settings'] } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const certificate = (id: string, name: string, fields: object) => ({
  id, mail_account_id: `account-${id}`, user_id: `user-${id}`, full_name: name, username: `${id}@example.test`, email_address: `${id}@example.test`, imap_host: 'mail.example.test',
  fingerprint256: id, addresses: [`${id}@example.test`], subject: name, issuer: 'Example Test CA', not_before: '2026-01-01T00:00:00.000Z', not_after: '2028-01-01T00:00:00.000Z',
  expiry: 'valid', can_sign: true, can_encrypt: true, source: 'admin', issuer_trusted: true, created_at: '2026-01-01T00:00:00.000Z', replaced: false, ...fields,
});
const answer = { available: true, version: 'OpenSSL 3.5.9', mail_servers: ['mail.example.test'], issuers: [], unknown_issuers: [],
  certificates: [certificate('old', 'Old Example', { expiry: 'expired' }), certificate('earlier', 'Earlier Example', { replaced: true }), certificate('current', 'Current Example', {})] };

it('keeps the chosen certificates across a filter change and forgets them when another person signs in', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: answer });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => <QueryClientProvider client={client}><MemoryRouter><AdminSmime /></MemoryRouter></QueryClientProvider>;
  const { rerender } = render(page());
  const installed = within(await screen.findByRole('region', { name: 'Installed certificates' }, { timeout: 10_000 }));
  fireEvent.click(installed.getByRole('checkbox', { name: /^Old Example, old@example\.test, Expired on / }));
  expect(installed.getByRole('status')).toHaveTextContent('1 of 3 selected');

  // "Select all" is for the rows the filter shows; the row chosen before stays chosen, and is counted.
  fireEvent.click(installed.getByRole('button', { name: 'Replaced (1)' }));
  expect(installed.getByRole('status')).toHaveTextContent('0 of 1 selected, and 1 more that this filter does not show');
  fireEvent.click(installed.getByRole('checkbox', { name: 'Select all' }));
  fireEvent.click(installed.getByRole('button', { name: 'Replaced (1)' }));
  expect(installed.getByRole('status')).toHaveTextContent('2 of 3 selected');
  expect(installed.getByRole('checkbox', { name: 'Select all' })).toHaveAttribute('aria-checked', 'mixed');
  expect(installed.getByRole('checkbox', { name: /^Current Example, current@example\.test, Valid until / })).not.toBeChecked();

  state.userId = 'admin-2';
  rerender(page());
  const after = within(await screen.findByRole('region', { name: 'Installed certificates' }));
  expect(after.getByRole('status')).toHaveTextContent('0 of 3 selected');

  // Once removed, the selection is empty and its button disabled: focus goes to the count, not to the page's top.
  // One of the two went meanwhile (another administrator): the summary says so.
  vi.mocked(api.delete).mockResolvedValue({ data: { results: [{ id: 'old', outcome: 'removed' }, { id: 'earlier', outcome: 'not_found' }], accounts: [] } });
  fireEvent.click(after.getByRole('checkbox', { name: /^Old Example/ }));
  fireEvent.click(after.getByRole('checkbox', { name: /^Earlier Example/ }));
  fireEvent.click(after.getByRole('button', { name: 'Remove selected…' }));
  fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'admin password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove certificates' }));
  await waitFor(() => expect(after.getByText('0 of 3 selected')).toHaveFocus());
  expect(after.getByText('Removed 1 of 2 certificates; 1 was already gone.')).toBeVisible();
});
