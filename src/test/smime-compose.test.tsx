import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Email, MailAccount } from '@/lib/mail-api';
import { DEFAULT_MAIL_ACCOUNT_SETTINGS, defaultsResolved } from '@/lib/settings-api';
import { useMailCompose } from '@/hooks/use-mail-compose';
import { MailComposeDialog, MailComposeDialogs } from '@/components/mail/MailCompose';
import { userSettingsAnswer } from './settings-fixtures';

// The composer's Security button: state only the client has. What the server
// does with a request to sign is proven by the API's own tests.

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const account = (id: string, address: string, canSign: boolean) => ({ id, email_address: address, display_name: address, provider: 'custom', is_active: true, last_synced_at: null,
  smime: canSign ? { can_sign: true, can_encrypt: true, expires_at: '2027-06-01T00:00:00.000Z' } : null }) as MailAccount;
const accounts = [account('signs', 'signs@example.test', true), account('asks', 'asks@example.test', true), account('plain', 'plain@example.test', false),
  { ...account('signonly', 'signonly@example.test', true), smime: { can_sign: true, can_encrypt: false, expires_at: '2027-06-01T00:00:00.000Z' } } as MailAccount];
const signByDefault = { signs: true, asks: false };
const draft: Email = {
  id: 'draft-1', mail_account_id: 'signs', subject: 'Plan', from_address: 'signs@example.test', from_name: null, to_addresses: ['sparks@example.test'],
  body_text: 'Draft', body_html: '<p>Draft</p>', folder: 'drafts', is_draft: true, is_read: true, is_starred: false, received_at: '2026-10-10T08:00:00.000Z', smime_signature: null,
};

function Host() {
  const compose = useMailCompose({ activeMailAccountId: 'signs', selectedAccount: 'signs', isMobile: false });
  return (
    <div>
      <button type="button" onClick={compose.openCompose}>New message</button>
      <button type="button" onClick={() => compose.openDraftForCompose(draft)}>Open draft</button>
      {accounts.map(entry => <button key={entry.id} type="button" onClick={() => compose.setFromAccount(entry.id)}>From {entry.id}</button>)}
      <MailComposeDialog compose={compose} accounts={accounts} isMobile={false} />
      <MailComposeDialogs compose={compose} />
    </div>
  );
}
const open = (button = 'New message') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><Host /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: button }));
};
const security = () => screen.queryByRole('button', { name: /^Security:/ });
const signed = () => screen.findByRole('button', { name: 'Security: this message is signed' });
const unsigned = () => screen.findByRole('button', { name: 'Security: this message is not signed' });
const from = (id: string) => fireEvent.click(screen.getByRole('button', { name: `From ${id}`, hidden: true }));
const send = async () => {
  fireEvent.change(await screen.findByLabelText('To'), { target: { value: 'sparks@example.test' } });
  const editor = document.getElementById('compose-body')!;
  editor.innerHTML = '<p>Hello</p>';
  fireEvent.input(editor);
  fireEvent.click(screen.getByRole('button', { name: /^Send/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/send', expect.anything(), expect.anything()));
  return vi.mocked(api.post).mock.calls.find(([path]) => path === '/mail/send')![1] as { account_id: string; smime?: unknown };
};

let answerDefaults: () => void = () => {};
beforeEach(() => {
  answerDefaults = () => {};
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/mail/accounts')) return { data: { accounts } };
    if (path === '/settings/values') return userSettingsAnswer();
    if (path === '/settings/values/mail-accounts') return { data: { accounts: Object.fromEntries(Object.entries(signByDefault).map(([id, smime_sign]) => [id, defaultsResolved({ ...DEFAULT_MAIL_ACCOUNT_SETTINGS, smime_sign })])) } };
    return { data: { contacts: [] } };
  });
  vi.mocked(api.post).mockResolvedValue({ data: { message: 'sent' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('starts signed where the account signs by default, and the send asks for the signature', async () => {
  open();
  await signed();
  expect(await send()).toMatchObject({ account_id: 'signs', smime: { sign: true } });
});

it('follows a change of From: the new account\'s default, and no button and a reason without a certificate', async () => {
  open();
  await signed();
  from('asks');
  await unsigned();
  from('signs');
  await signed();
  from('plain');
  await waitFor(() => expect(security()).toBeNull());
  expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'This message will not be signed', description: 'plain@example.test has no certificate to sign with.' }));
  expect(await send()).not.toHaveProperty('smime');
});

it('keeps the person\'s own choice when the account\'s default answers late', async () => {
  const settings = vi.mocked(api.get).getMockImplementation()!;
  vi.mocked(api.get).mockImplementation(async (path: string, ...rest: unknown[]) => {
    if (path === '/settings/values/mail-accounts') await new Promise<void>(resolve => { answerDefaults = resolve; });
    return (settings as (...args: unknown[]) => Promise<never>)(path, ...rest);
  });
  open();
  // Before the default is known the message is not signed; the person signs and changes their mind.
  fireEvent.click(await unsigned());
  fireEvent.click(await screen.findByRole('switch', { name: 'Sign this message' }));
  await signed();
  fireEvent.click(screen.getByRole('switch', { name: 'Sign this message' }));
  await unsigned();
  answerDefaults();
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(security()).toHaveAccessibleName('Security: this message is not signed');
});

it('opens a draft with the choice it was saved with, whatever the account\'s default', async () => {
  open('Open draft');
  await unsigned();
  // Settled: the default (signed) has answered and did not replace the draft's choice.
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/settings/values/mail-accounts', expect.anything()));
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(security()).toHaveAccessibleName('Security: this message is not signed');
});

const encryptSwitch = () => screen.findByRole('switch', { name: 'Encrypt this message' }, { timeout: 5000 });
const to = async (value: string) => fireEvent.change(await screen.findByLabelText('To'), { target: { value } });

it('encryption follows a change of From: off with a reason where the account cannot encrypt, and not back on by itself', async () => {
  open();
  fireEvent.click(await signed());
  fireEvent.click(await encryptSwitch());
  await screen.findByRole('button', { name: 'Security: this message is signed and encrypted' }, { timeout: 5000 });
  // Encrypted mail is always signed: the switch says so and cannot be turned off alone.
  expect(screen.getByRole('switch', { name: 'Sign this message' })).toBeDisabled();
  from('signonly');
  await unsigned();
  expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'This message will not be encrypted', description: 'signonly@example.test has no certificate to encrypt with.' }));
  from('signs');
  await signed();
  expect(await send()).toMatchObject({ account_id: 'signs', smime: { sign: true, encrypt: false } });
}, 20_000);

it('never names recipients from a lookup that answers late for an earlier address list or account', async () => {
  const answers: Record<string, (state: string) => void> = {};
  vi.mocked(api.post).mockImplementation(async (path: string, body?: unknown) => {
    if (path !== '/mail/smime/recipients') return { data: { message: 'sent' } };
    const { addresses } = body as { addresses: string[] };
    const state = await new Promise<string>(resolve => { answers[`${addresses.join(' ')} #${Object.keys(answers).length}`] = resolve; });
    return { data: { recipients: addresses.map(address => ({ address, state })) } };
  });
  const asked = (key: string) => waitFor(() => expect(Object.keys(answers)).toContain(key), { timeout: 5000 });
  open();
  fireEvent.click(await signed());
  fireEvent.click(await encryptSwitch());
  await to('first@example.test');
  await asked('first@example.test #0');
  // Another recipient before the first answer; then another account before the second.
  await to('second@example.test');
  await asked('second@example.test #1');
  from('asks');
  await asked('second@example.test #2');
  answers['second@example.test #2']('ok');
  answers['first@example.test #0']('none');
  answers['second@example.test #1']('expired');
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(security()).toHaveAccessibleName('Security: this message is signed and encrypted');
  // An answer for what the fields hold now is shown, with the way out.
  await to('second@example.test, third@example.test');
  await asked('second@example.test third@example.test #3');
  answers['second@example.test third@example.test #3']('none');
  await screen.findByRole('button', { name: 'Security: this message cannot be encrypted for 2 people' }, { timeout: 5000 });
  expect(await screen.findByText('third@example.test', {}, { timeout: 5000 })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Send signed, not encrypted' })).toBeInTheDocument();
}, 20_000);

it('says the recipients could not be checked when the lookup fails, instead of checking for ever', async () => {
  vi.mocked(api.post).mockImplementation(async (path: string) => {
    if (path === '/mail/smime/recipients') throw new Error('offline');
    return { data: { message: 'sent' } };
  });
  open();
  fireEvent.click(await signed());
  fireEvent.click(await encryptSwitch());
  await to('first@example.test');
  expect(await screen.findByText(/certificates could not be checked\. Sending tells you/, {}, { timeout: 5000 })).toBeVisible();
}, 20_000);
