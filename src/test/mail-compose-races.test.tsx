import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useMailCompose } from '@/hooks/use-mail-compose';
import type { Email, MailAccount } from '@/lib/mail-api';
import { userSettingsAnswer } from './settings-fixtures';

// A message closed or replaced while its draft is saved or its attachments
// are read: the late result belongs to that message only.
const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), getBlob: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const account = { id: 'account-a', email_address: 'alex@example.test', display_name: 'Alex', provider: 'custom', is_active: true, last_synced_at: null } as MailAccount;
const draft = { id: 'draft-a', mail_account_id: account.id, folder: 'drafts', is_draft: true, subject: 'A', from_address: account.email_address,
  to_addresses: ['someone@example.test'], body_html: '<p>A</p>', received_at: '2026-10-10T08:00:00Z', is_read: true, is_starred: false } as Email;

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return renderHook(() => useMailCompose({ activeMailAccountId: account.id, selectedAccount: account.id, isMobile: false }),
    { wrapper: ({ children }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider> });
}
const send = (hook: ReturnType<typeof mount>) => act(() => { void hook.result.current.send(); });
/** The draft as the server holds it: what its last save answered. */
const lastStored = (id: string) => [api.post, api.put].flatMap(write => vi.mocked(write).mock.settledResults.map(({ value }) => (value as { data?: { draft?: Email } })?.data?.draft))
  .filter(saved => saved?.id === id).at(-1) ?? { ...draft, id };
/** Attachment reads that finish when the test says. */
function pendingReads() {
  const reads: (() => void)[] = [];
  vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader) {
    reads.push(() => { Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,SGVsbG8=' }); this.onload?.(new ProgressEvent('load') as ProgressEvent<FileReader>); });
  });
  return reads;
}

beforeEach(() => {
  vi.mocked(api.getBlob).mockResolvedValue({ blob: new Blob(['A']) });
  vi.mocked(api.get).mockImplementation(async path => ({ data: path.startsWith('/mail/emails/') ? { email: lastStored(path.split('/')[3]) } : path.startsWith('/mail/accounts') ? { accounts: [account] } : path === '/settings/values' ? userSettingsAnswer().data : { contacts: [] } }));
  vi.mocked(api.post).mockResolvedValue({ data: { message: 'sent' } });
  vi.mocked(api.put).mockResolvedValue({ data: { draft } });
  vi.mocked(api.delete).mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

describe('a send or save that ends after its message was closed', () => {
  it('a late draft save neither sends nor gives the next message its draft or drops its attachment', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(save.promise);
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    send(hook);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/mail/drafts/draft-a', expect.anything()));
    // The stored draft is unchanged, so Cancel closes it while the save runs; B is started.
    act(() => hook.result.current.closeComposeFlow());
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'b@example.test', subject: 'Unsaved B', body: '<p>B</p>' }));
    act(() => hook.result.current.addComposeFiles([new File(['B'], 'b.txt', { type: 'text/plain' })]));

    await act(async () => save.resolve({ data: { draft } }));
    expect(api.post).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Not sent' }));
    const current = hook.result.current;
    expect({ subject: current.composeForm.subject, draftId: current.activeDraftId, attachments: current.composeAttachments.map(item => item.file.name), dirty: current.isDirty })
      .toEqual({ subject: 'Unsaved B', draftId: null, attachments: ['b.txt'], dirty: true });
  });

  it('Discard stops the send of a draft opened from Drafts, and the draft stays', async () => {
    const reads = pendingReads();
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.addComposeFiles([new File(['A'], 'a.txt', { type: 'text/plain' })]));
    send(hook);
    expect(reads).toHaveLength(1);
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await act(async () => { reads[0](); await discarding; });
    expect(vi.mocked(api.post).mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(0);
    expect(api.put).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('a Discard that fails leaves the message usable once its autosave ends', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(save.promise).mockResolvedValueOnce({ error: 'Temporary outage', status: 503 });
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'A edited' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled(), { timeout: 2500 });
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await act(async () => { save.resolve({ data: { draft } }); await discarding; });
    expect(api.put).toHaveBeenCalledTimes(2);
    expect(hook.result.current.isComposeOpen).toBe(true);
    expect(hook.result.current.isDraftSaving).toBe(false);
  });

  it('a Discard at work on the draft cannot be taken back by Keep editing or Save draft, and is not asked for twice', async () => {
    const deletion = deferred<Awaited<ReturnType<typeof api.delete>>>();
    vi.mocked(api.delete).mockReturnValueOnce(deletion.promise);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { draft: { ...draft, id: 'draft-new' }, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'A' }));
    await act(async () => { await hook.result.current.saveCurrentDraft(); });
    act(() => hook.result.current.updateComposeForm({ subject: 'A edited' }));
    act(() => hook.result.current.closeComposeFlow());
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await waitFor(() => expect(api.delete).toHaveBeenCalled());
    expect(hook.result.current.discardPhase).toBe('working');
    act(() => hook.result.current.saveAndClose());
    act(() => hook.result.current.setComposeClosePromptOpen(false));
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(hook.result.current.composeClosePromptOpen).toBe(true);
    await act(async () => { deletion.resolve({ data: {} }); await discarding; });
    expect(hook.result.current).toMatchObject({ isComposeOpen: false, composeClosePromptOpen: false, discardPhase: null });
    expect([vi.mocked(api.delete).mock.calls.length, vi.mocked(api.put).mock.calls.length]).toEqual([1, 0]);
    expect(state.toast).toHaveBeenCalledTimes(1); // Draft saved
  });

  it('Discard of a new message whose draft is gone already closes it without an error', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { draft: { ...draft, id: 'draft-new' }, uploaded: [] } });
    vi.mocked(api.delete).mockResolvedValueOnce({ error: 'Draft not found', status: 404 });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'A' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(hook.result.current.isComposeOpen).toBe(false);
    expect(state.toast).not.toHaveBeenCalled();
  });
});

// Send with a delay and Send later schedule the stored draft; Discard then keeps the draft as it was opened, so nothing may go out.
describe('Discard after the opened draft was scheduled here', () => {
  const at = new Date('2027-01-05T09:00:00.000Z'), before = '2027-01-04T07:30:00.000Z';
  const lost = { error: 'Could not reach the UniHub API.' };
  /** Every write as "METHOD path", in order. */
  const writes = () => (['post', 'put', 'delete'] as const).flatMap(method => vi.mocked(api[method]).mock.calls.map(([path], index) =>
    ({ entry: `${method.toUpperCase()} ${path}`, order: vi.mocked(api[method]).mock.invocationCallOrder[index] }))).sort((a, b) => a.order - b.order).map(({ entry }) => entry);
  const schedule = 'POST /mail/drafts/draft-a/schedule', cancel = 'DELETE /mail/drafts/draft-a/schedule', save = 'PUT /mail/drafts/draft-a';
  const scheduled = (opened: Email) => {
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(opened));
    act(() => hook.result.current.updateComposeForm({ subject: 'A edited' }));
    return hook;
  };

  it('takes the schedule back first when its answer was lost, and sets the one the draft came with again', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(lost);
    const hook = scheduled(draft);
    await act(async () => { await hook.result.current.scheduleSend(at); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(writes()).toEqual([save, schedule, cancel, save]);
    expect(hook.result.current.isComposeOpen).toBe(false);

    vi.mocked(api.post).mockClear().mockResolvedValueOnce(lost);
    vi.mocked(api.put).mockClear();
    vi.mocked(api.delete).mockClear();
    act(() => hook.result.current.openDraftForCompose({ ...draft, scheduled_send_status: 'scheduled', scheduled_send_at: before }));
    act(() => hook.result.current.updateComposeForm({ subject: 'A edited' }));
    await act(async () => { await hook.result.current.scheduleSend(at); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(writes()).toEqual([save, schedule, cancel, save, schedule]);
    expect(vi.mocked(api.post).mock.calls[1][1]).toEqual({ send_at: before });
  });

  it('fails and stays open while the schedule cannot be taken back; a schedule the person cancelled stays off', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(lost);
    vi.mocked(api.delete).mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce(lost);
    const hook = scheduled({ ...draft, scheduled_send_status: 'scheduled', scheduled_send_at: before });
    await act(async () => { await hook.result.current.cancelScheduledSend(); });
    await act(async () => { await hook.result.current.scheduleSend(at); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(writes()).toEqual([cancel, save, schedule, cancel]);
    expect(hook.result.current.isComposeOpen).toBe(true);
    expect(state.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Failed to discard draft', description: 'The message may still be sent. Could not reach the UniHub API.' }));
    // Pressed again with the connection back: the schedule was gone already.
    vi.mocked(api.delete).mockResolvedValueOnce({ error: 'This message is not scheduled', status: 404, code: 'SCHEDULE_NOT_FOUND' });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(writes().slice(4)).toEqual([cancel, save]);
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('waits for a send still on its way: the message is out, and the draft is not written again', async () => {
    const answer = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(answer.promise);
    const hook = scheduled(draft);
    send(hook);
    await waitFor(() => expect(writes()).toEqual([save, 'POST /mail/drafts/draft-a/send']));
    // Written on and closed: the question is open when the send ends.
    act(() => hook.result.current.updateComposeForm({ subject: 'A written on' }));
    act(() => hook.result.current.closeComposeFlow());
    expect(hook.result.current.composeClosePromptOpen).toBe(true);
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await act(async () => { answer.resolve({ data: { message: 'sent' } }); await discarding; });
    expect(writes()).toHaveLength(2);
    expect(state.toast.mock.calls).toEqual([[{ title: '✓ Email sent successfully' }]]);
    expect(hook.result.current.isComposeOpen).toBe(false);
    expect(hook.result.current.composeClosePromptOpen).toBe(false);
  });

  it.each(['Keep editing', 'Save draft'])('%s takes back a Discard that waits for a send: nothing is restored or deleted, and what is written since is saved', async choice => {
    const answer = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(answer.promise);
    const hook = scheduled(draft);
    send(hook);
    await waitFor(() => expect(writes()).toEqual([save, 'POST /mail/drafts/draft-a/send']));
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    if (choice === 'Save draft') {
      // The server refuses a save while it sends the draft.
      vi.mocked(api.put).mockResolvedValueOnce({ error: 'This message is being sent now.', status: 409, code: 'SCHEDULED_SEND_IN_PROGRESS' });
      await act(async () => hook.result.current.saveAndClose());
    } else act(() => hook.result.current.setComposeClosePromptOpen(false));
    act(() => hook.result.current.updateComposeForm({ subject: 'A written on' }));
    await act(async () => { answer.resolve(lost); await discarding; });
    expect(writes()).toEqual([save, 'POST /mail/drafts/draft-a/send', ...(choice === 'Save draft' ? [save] : [])]);
    expect(hook.result.current.isComposeOpen).toBe(true);
    await waitFor(() => expect(vi.mocked(api.put).mock.lastCall?.[1]).toEqual(expect.objectContaining({ subject: 'A written on' })), { timeout: 2500 });
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('waits visibly for the send; taken back, Send again in its notice still belongs to the open message', async () => {
    const answer = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(answer.promise);
    const hook = scheduled(draft);
    send(hook);
    await waitFor(() => expect(writes()).toHaveLength(2));
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    expect(hook.result.current.discardPhase).toBe('waiting');
    act(() => hook.result.current.setComposeClosePromptOpen(false));
    expect(hook.result.current.discardPhase).toBeNull();
    await act(async () => { answer.resolve({ error: 'It may have been sent.', status: 409, code: 'SEND_OUTCOME_UNKNOWN' }); await discarding; });
    const [notice] = state.toast.mock.lastCall!;
    await act(async () => { notice.action.props.onClick(); });
    await waitFor(() => expect(writes().filter(entry => entry.endsWith('/send'))).toHaveLength(2));
  });

  it('waits for a schedule still on its way, and says nothing of sending', async () => {
    const answer = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(answer.promise);
    const hook = scheduled(draft);
    act(() => { void hook.result.current.scheduleSend(at); });
    await waitFor(() => expect(writes()).toEqual([save, schedule]));
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await act(async () => { answer.resolve({ data: { schedule: { email_id: 'draft-a', send_at: at.toISOString(), status: 'scheduled', last_error: null } } }); await discarding; });
    expect(writes()).toEqual([save, schedule, cancel, save]);
    expect(state.toast).not.toHaveBeenCalled();
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('taken back while the schedule is on its way, the Discard leaves the schedule and the notice with its Undo', async () => {
    const answer = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(answer.promise);
    const hook = scheduled(draft);
    act(() => { void hook.result.current.scheduleSend(at); });
    await waitFor(() => expect(writes()).toEqual([save, schedule]));
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    act(() => hook.result.current.setComposeClosePromptOpen(false));
    await act(async () => { answer.resolve({ data: { schedule: { email_id: 'draft-a', send_at: at.toISOString(), status: 'scheduled', last_error: null } } }); await discarding; });
    expect(writes()).toEqual([save, schedule]);
    expect(state.toast.mock.calls).toEqual([[expect.objectContaining({ description: 'The message waits in Drafts until then.' })]]);
    expect(hook.result.current.isComposeOpen).toBe(true);
  });
});

describe('a send or schedule whose answer was lost or a refusal', () => {
  const lost = { error: 'Could not reach the UniHub API.' }, gone = { error: 'Email not found', status: 404 };
  const at = new Date('2027-01-05T09:00:00.000Z');
  /** What the server says of the draft when it is asked. */
  const server = (...answers: Awaited<ReturnType<typeof api.get>>[]) => {
    const others = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path, options) => path === '/mail/emails/draft-a' ? answers.length > 1 ? answers.shift()! : answers[0] : others(path, options));
  };
  const stored = (status: Email['scheduled_send_status'] = null) => ({ data: { email: { ...draft, scheduled_send_status: status, scheduled_send_at: status && at.toISOString() } } });
  const opened = (email = draft) => { const hook = mount(); act(() => hook.result.current.openDraftForCompose(email)); return hook; };
  const titles = () => state.toast.mock.calls.map(([notice]) => notice.title);
  const sends = () => vi.mocked(api.post).mock.calls.filter(([path]) => path === '/mail/drafts/draft-a/send').map(([, , options]) => (options as { headers: Record<string, string> }).headers['Idempotency-Key']);

  it('does not say "failed"; pressed again after the message went out, Send says so, closes and repeats nothing under a new key', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(lost);
    server(lost, gone);
    const hook = opened();
    await act(async () => { await hook.result.current.send(); });
    expect(titles()).toEqual(['No answer from UniHub yet']);
    expect(hook.result.current.isComposeOpen).toBe(true);
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'Draft not found', status: 404 });
    await act(async () => { await hook.result.current.send(); });
    expect(titles().slice(1)).toEqual(['✓ Email sent successfully']);
    expect(hook.result.current.isComposeOpen).toBe(false);
    expect(sends()).toEqual([sends()[0], sends()[0]]);
  });

  it('is looked up when the connection returns; what was typed since stays open as a new message', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(lost);
    server(lost, gone);
    const hook = opened();
    await act(async () => { await hook.result.current.send(); });
    act(() => hook.result.current.updateComposeForm({ subject: 'Typed since' }));
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(titles()).toContain('✓ Email sent successfully'));
    expect(hook.result.current).toMatchObject({ isComposeOpen: true, activeDraftId: null, isDirty: true, composeForm: { subject: 'Typed since' } });
  });

  it('a draft that is gone without a send of this composer is not said to be sent', async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'Draft not found', status: 404 });
    server(gone);
    const hook = opened();
    await act(async () => { await hook.result.current.send(); });
    expect(titles()).toEqual(['This message is no longer in Drafts']);
    expect(hook.result.current.isComposeOpen).toBe(true);
    expect(sends()).toEqual([]);
  });

  it('a schedule is not said to have failed, and the composer shows it once the connection is back', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(lost);
    server(lost, stored('scheduled'));
    const hook = opened();
    await act(async () => { await hook.result.current.scheduleSend(at); });
    expect(titles()).toEqual(['No answer from UniHub yet']);
    expect(hook.result.current.scheduledAt).toBeNull();
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(hook.result.current.scheduledAt).toBe(at.toISOString()));
    expect(hook.result.current.isComposeOpen).toBe(true);
    // Asked once: the next connection changes nothing.
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(titles()).toHaveLength(2);
  });

  it.each([['scheduled', at.toISOString()], [null, null]] as const)('after a refused Send now the composer shows the schedule the server has: %s', async (status, shown) => {
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Failed to send draft', status: 500 });
    server(stored(status));
    const hook = opened({ ...draft, scheduled_send_status: 'scheduled', scheduled_send_at: at.toISOString() });
    await act(async () => { await hook.result.current.send(); });
    expect(titles()).toEqual(['Failed to send email']);
    expect(hook.result.current.scheduledAt).toBe(shown);
  });
});

describe('a draft that was changed or deleted elsewhere while it is open here', () => {
  const mine = { ...draft, draft_version: 'v1', attachments: [{ id: 'att-stored', filename: 'kept.txt', size_bytes: 1, content_type: 'text/plain' }] } as Email;
  const changed = { error: 'Changed', status: 409, code: 'DRAFT_CHANGED' }, gone = { error: 'Draft not found', status: 404, code: 'DRAFT_NOT_FOUND' };
  const posts = (path: string) => vi.mocked(api.post).mock.calls.filter(([asked]) => asked === path);
  const key = (call: unknown[]) => (call[2] as { headers: Record<string, string> }).headers['Idempotency-Key'];
  /** The server: draft-a answers `mine`, or 404 once it is gone; a new draft is stored as draft-new. */
  const serve = (draftGone: boolean) => {
    const others = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path, options) => path === '/mail/emails/draft-a' ? draftGone ? { error: 'Email not found', status: 404 } : { data: { email: mine } } : others(path, options));
    vi.mocked(api.post).mockImplementation(async (path, body) => path !== '/mail/drafts' ? { data: { message: 'sent' } }
      : { data: { draft: { ...draft, id: 'draft-new', draft_version: 'n1' }, uploaded: ((body as { attachments?: { client_id: string }[] }).attachments ?? []).map(({ client_id }) => ({ client_id, id: `new-${client_id}` })) } });
  };
  const opened = () => { const hook = mount(); act(() => hook.result.current.openDraftForCompose(mine)); return hook; };

  it.each([['changed', changed, 'The draft was changed elsewhere'], ['deleted', gone, 'This message is no longer in Drafts']] as const)(
    '%s: the autosave says so, and what was typed goes on as a new draft with its files', async (which, refusal, title) => {
      serve(which === 'deleted');
      vi.mocked(api.put).mockResolvedValueOnce(refusal);
      // The deleted draft took its stored file with it: it is named, not dropped without a word.
      if (which === 'deleted') vi.mocked(api.getBlob).mockRejectedValue(Object.assign(new Error('Attachment not found'), { status: 404 }));
      const hook = opened();
      act(() => hook.result.current.addComposeFiles([new File(['new'], 'added.txt', { type: 'text/plain' })]));
      act(() => hook.result.current.updateComposeForm({ subject: 'Typed here' }));
      await waitFor(() => expect(posts('/mail/drafts')).toHaveLength(1), { timeout: 5000 });
      expect(vi.mocked(api.put).mock.calls).toEqual([['/mail/drafts/draft-a', expect.objectContaining({ subject: 'Typed here', draft_version: 'v1' })]]);
      const files = (posts('/mail/drafts')[0][1] as { attachments: { filename: string; dataBase64: string }[] }).attachments.map(({ filename }) => filename);
      expect(posts('/mail/drafts')[0][1]).toEqual(expect.objectContaining({ subject: 'Typed here', existing_attachment_ids: [] }));
      expect(files).toEqual(which === 'deleted' ? ['added.txt'] : ['kept.txt', 'added.txt']);
      const notices = state.toast.mock.calls.map(([notice]) => notice);
      expect(notices.map(notice => notice.title)).toEqual([title]);
      expect(notices[0].description.includes('kept.txt')).toBe(which === 'deleted');
      await waitFor(() => expect(hook.result.current).toMatchObject({ isComposeOpen: true, activeDraftId: 'draft-new', isDirty: false, composeForm: { subject: 'Typed here' } }));
    });

  it.each([['changed', changed], ['deleted', gone]] as const)('%s: Send sends nothing and says so; pressed again it sends the new message once', async (which, refusal) => {
    serve(which === 'deleted');
    vi.mocked(api.put).mockResolvedValueOnce(refusal);
    const hook = opened();
    await act(async () => { await hook.result.current.send(); });
    expect(api.post).not.toHaveBeenCalled();
    expect([hook.result.current.isComposeOpen, state.toast.mock.calls.length]).toEqual([true, 1]);
    await act(async () => { await hook.result.current.send(); });
    await waitFor(() => expect(hook.result.current.isComposeOpen).toBe(false));
    expect(vi.mocked(api.post).mock.calls.map(([path]) => path)).toEqual(['/mail/send']);
  });

  it('a save without an answer is repeated before the next one, so it is not taken for another window\'s change', async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'Could not reach the UniHub API.' }).mockResolvedValueOnce({ data: { draft: { ...mine, draft_version: 'v2' } } })
      .mockResolvedValueOnce({ data: { draft: { ...mine, draft_version: 'v3' } } });
    const hook = opened();
    const save = async (subject: string) => {
      act(() => hook.result.current.updateComposeForm({ subject }));
      await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    };
    await save('One');
    await save('Two');
    expect(vi.mocked(api.put).mock.calls.map(([, body]) => body)).toEqual([['One', 'v1'], ['One', 'v1'], ['Two', 'v2']]
      .map(([subject, draft_version]) => expect.objectContaining({ subject, draft_version })));
  });

  it('a draft that the other window changed and scheduled is not said to stay in Drafts', async () => {
    serve(false);
    vi.mocked(api.get).mockImplementation(async () => ({ data: { email: { ...mine, draft_version: 'v9', scheduled_send_status: 'scheduled', scheduled_send_at: '2099-01-01T12:00:00.000Z' } } }));
    vi.mocked(api.put).mockResolvedValueOnce(changed);
    const hook = opened();
    await act(async () => { await hook.result.current.send(); });
    expect(state.toast.mock.calls.map(([notice]) => notice.description)).toEqual([expect.stringContaining('that message is sent at 1 Jan 2099')]);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('an autosave refused for want of a connection does not make the next one forget the save without an answer', async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'Could not reach the UniHub API.' }).mockResolvedValueOnce({ error: 'Offline', code: 'OFFLINE_WRITE' })
      .mockResolvedValueOnce({ data: { draft: { ...mine, draft_version: 'v2' } } }).mockResolvedValueOnce({ data: { draft: { ...mine, draft_version: 'v3' } } });
    const hook = opened();
    for (const subject of ['One', 'Two', 'Three']) {
      act(() => hook.result.current.updateComposeForm({ subject }));
      await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    }
    expect(vi.mocked(api.put).mock.calls.map(([, body]) => body)).toEqual([['One', 'v1'], ['One', 'v1'], ['One', 'v1'], ['Three', 'v2']]
      .map(([subject, draft_version]) => expect.objectContaining({ subject, draft_version })));
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('a new email whose first save was stored, then changed elsewhere, is saved again without another letter', async () => {
    serve(false);
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Could not reach the UniHub API.' }).mockResolvedValueOnce(changed);
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'New', body: '<p>Hi</p>' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    act(() => hook.result.current.updateComposeForm({ subject: 'New, more' }));
    await waitFor(() => expect(posts('/mail/drafts')).toHaveLength(3), { timeout: 8000 });
    const [first, second, third] = posts('/mail/drafts').map(key);
    expect([second === first, third === first]).toEqual([true, false]);
    await waitFor(() => expect(hook.result.current).toMatchObject({ activeDraftId: 'draft-new', isDirty: false }));
  }, 15_000);

  it('a first save without an answer is repeated under its key, and Send then sends that draft', async () => {
    serve(false);
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Could not reach the UniHub API.' });
    vi.mocked(api.put).mockResolvedValue({ data: { draft: { ...draft, id: 'draft-new', draft_version: 'n2' } } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'New', body: '<p>Hi</p>' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    await act(async () => { await hook.result.current.send(); });
    const saves = posts('/mail/drafts');
    expect([saves.length, key(saves[0])]).toEqual([2, key(saves[1])]);
    expect(posts('/mail/drafts/draft-new/send')).toHaveLength(1);
    expect(posts('/mail/send')).toHaveLength(0);
  });
});

describe('sending a saved draft (B-28)', () => {
  it('is pending until the draft is sent, and a second Send waits for the first', async () => {
    const sent = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockReturnValueOnce(sent.promise);
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    send(hook);
    expect(hook.result.current.isSending).toBe(true);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts/draft-a/send', undefined, expect.anything()));
    // The draft is saved; its send has not answered yet.
    expect(hook.result.current.isDraftSaving).toBe(false);
    expect(hook.result.current.isSending).toBe(true);
    send(hook);
    await act(async () => { await Promise.resolve(); });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(state.toast).not.toHaveBeenCalled();

    await act(async () => sent.resolve({ data: { message: 'sent' } }));
    expect(hook.result.current.isSending).toBe(false);
    expect(state.toast).toHaveBeenCalledWith({ title: '✓ Email sent successfully' });
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('sends a reopened draft that holds only a file', async () => {
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose({ ...draft, body_html: null, attachments: [{ id: 'att-1', filename: 'kept.txt', size_bytes: 1, content_type: 'text/plain' }] } as Email));
    send(hook);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts/draft-a/send', undefined, expect.anything()));
    expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('a draft its schedule is sending right now is reported as still sending, not as an attachment error', async () => {
    vi.mocked(api.put).mockResolvedValueOnce({ error: 'This message is being sent now.', status: 409, code: 'SCHEDULED_SEND_IN_PROGRESS' });
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    send(hook);
    await waitFor(() => expect(hook.result.current.isSending).toBe(false));
    expect(state.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Still sending', description: 'This message is being sent now.' }));
    expect(state.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Attachment error' }));
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('edits made while a draft is saved', () => {
  it('stay unsaved, and the next autosave stores them', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(save.promise);
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'first edit' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    act(() => hook.result.current.updateComposeForm({ subject: 'second edit' }));
    await act(async () => save.resolve({ data: { draft } }));
    expect(vi.mocked(api.put).mock.calls[0][1]).toEqual(expect.objectContaining({ subject: 'first edit' }));
    expect(hook.result.current.isDirty).toBe(true);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(vi.mocked(api.put).mock.calls[1][1]).toEqual(expect.objectContaining({ subject: 'second edit' }));
  });

  it('Save draft in the close prompt does not close a message edited again meanwhile', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(save.promise);
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'first edit' }));
    act(() => hook.result.current.closeComposeFlow());
    act(() => hook.result.current.saveAndClose());
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    // Keep editing, while the save runs.
    act(() => hook.result.current.setComposeClosePromptOpen(false));
    act(() => hook.result.current.updateComposeForm({ subject: 'newest text' }));
    await act(async () => save.resolve({ data: { draft } }));
    expect(hook.result.current.isComposeOpen).toBe(true);
    expect(hook.result.current.composeForm.subject).toBe('newest text');
    expect(hook.result.current.isDirty).toBe(true);
  });
});

describe('attachments and saves of one draft (B-12)', () => {
  const stored = { id: 'att-stored', filename: 'kept.txt', size_bytes: 1, content_type: 'text/plain' };
  const file = (name: string, lastModified = 1) => new File([name], name, { type: 'text/plain', lastModified });
  const putBody = (call: number) => vi.mocked(api.put).mock.calls[call][1] as Record<string, unknown>;
  const answer = (uploaded: Array<{ client_id: string; id: string }> = []) => ({ data: { draft, uploaded } });

  it('an attachment removed while a text autosave runs stays removed', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    const withAttachment = { ...draft, attachments: [stored] } as Email;
    vi.mocked(api.put).mockReturnValueOnce(save.promise).mockResolvedValue({ data: { draft: withAttachment } });
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(withAttachment));
    act(() => hook.result.current.updateComposeForm({ subject: 'edited' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    act(() => hook.result.current.removeExistingDraftAttachment('att-stored'));
    await act(async () => save.resolve({ data: { draft: withAttachment } }));
    expect(hook.result.current.existingDraftAttachments).toEqual([]);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(putBody(1)).toHaveProperty('existing_attachment_ids', []);
  });

  it('a file taken out without a connection is in the draft again after Discard, whether a save dropped it or not', async () => {
    const withAttachment = { ...draft, attachments: [stored] } as Email;
    vi.mocked(api.put).mockResolvedValue({ data: { draft: withAttachment } });
    vi.mocked(api.getBlob).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(withAttachment));
    act(() => hook.result.current.removeExistingDraftAttachment('att-stored'));
    const save = () => act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    // Still not readable: the draft is not saved without it.
    await save();
    expect(api.put).not.toHaveBeenCalled();
    await save();
    expect(putBody(0)).toHaveProperty('existing_attachment_ids', []);
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(putBody(1)).toEqual(expect.objectContaining({ existing_attachment_ids: [], attachments: [expect.objectContaining({ filename: 'kept.txt', dataBase64: 'QQ==' })] }));
    expect(hook.result.current.isComposeOpen).toBe(false);

    // A text save only, and the content is not here: the stored file stays.
    act(() => hook.result.current.openDraftForCompose(withAttachment));
    act(() => hook.result.current.updateComposeForm({ subject: 'edited' }));
    await save();
    vi.mocked(api.getBlob).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => hook.result.current.removeExistingDraftAttachment('att-stored'));
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(putBody(3)).toEqual(expect.objectContaining({ existing_attachment_ids: ['att-stored'], attachments: [] }));
    expect(hook.result.current.isComposeOpen).toBe(false);
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('a file the server does not hand out is named when it stops a send', async () => {
    vi.mocked(api.getBlob).mockRejectedValue(new TypeError('Failed to fetch'));
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose({ ...draft, attachments: [stored] } as Email));
    act(() => hook.result.current.removeExistingDraftAttachment('att-stored'));
    await act(async () => { await hook.result.current.send(); });
    expect(state.toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: 'Failed to read kept.txt' }));
  });

  it.each(['the reopened draft', 'a new message'])('Discard leaves %s alone when another window changed it since, and says so', async which => {
    const mine = { ...draft, attachments: [stored], draft_version: 'mine' } as Email;
    vi.mocked(api.put).mockResolvedValue({ data: { draft: mine } });
    vi.mocked(api.post).mockResolvedValue({ data: { draft: mine, uploaded: [] } });
    const hook = mount();
    if (which === 'a new message') act(() => hook.result.current.openCompose());
    else act(() => hook.result.current.openDraftForCompose(mine));
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'edited' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    vi.mocked(api.put).mockClear();
    const others = vi.mocked(api.get).getMockImplementation()!, theirs = { ...mine, draft_version: 'theirs' };
    vi.mocked(api.get).mockImplementation(async (path, options) => path === '/mail/emails/draft-a' ? { data: { email: theirs } } : others(path, options));
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(hook.result.current.isComposeOpen).toBe(false);
    expect(api.put).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
    expect(state.toast.mock.calls.map(([notice]) => notice.title)).toEqual(['The draft stays in Drafts']);
  });

  it('Discard of a new message waits for its own autosave, and does not take that for another window\'s change', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { draft, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'a@example.test', subject: 'first' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    // The server has the second autosave already; its answer is still on its way.
    const newer = { ...draft, subject: 'second' }, answer = deferred<Awaited<ReturnType<typeof api.put>>>();
    const others = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path, options) => path === '/mail/emails/draft-a' ? { data: { email: newer } } : others(path, options));
    vi.mocked(api.put).mockReturnValueOnce(answer.promise);
    act(() => hook.result.current.updateComposeForm({ subject: 'second' }));
    act(() => { void hook.result.current.saveCurrentDraft({ quiet: true }); });
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    let discarded!: Promise<void>;
    act(() => { discarded = hook.result.current.discardCurrentCompose(); });
    await act(async () => { answer.resolve({ data: { draft: newer } }); await discarded; });
    expect(api.delete).toHaveBeenCalledWith('/mail/drafts/draft-a');
    expect(state.toast).not.toHaveBeenCalled();
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('Discard says what it cannot bring back, a file or the whole draft, and closes', async () => {
    vi.mocked(api.getBlob).mockRejectedValueOnce(Object.assign(new Error('Attachment not found'), { status: 404 }));
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose({ ...draft, attachments: [stored] } as Email));
    act(() => hook.result.current.removeExistingDraftAttachment('att-stored'));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(state.toast.mock.calls).toEqual([[expect.objectContaining({ title: 'Not every file is back in the draft', description: 'kept.txt' })]]);
    expect(hook.result.current.isComposeOpen).toBe(false);

    vi.mocked(api.put).mockResolvedValueOnce({ data: { draft } }).mockResolvedValueOnce({ error: 'Draft not found', status: 404 });
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'edited' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect(state.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'There was no draft to restore' }));
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('another mail program\'s draft becomes an own one with the first save, and Discard puts back what it held', async () => {
    const theirs = { ...draft, id: 'theirs', is_draft: false, bcc_addresses: ['boss@example.test'], attachments: [stored] } as Email;
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(theirs));
    const [file] = hook.result.current.composeAttachments;
    expect(file.file.name).toBe('kept.txt');
    act(() => hook.result.current.updateComposeForm({ subject: 'edited' }));
    vi.mocked(api.put).mockResolvedValue({ data: { draft: { ...draft, id: 'own' }, uploaded: [{ client_id: file.id, id: 'own-file' }] } });
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }); });
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    const files = { existing_attachment_ids: [], attachments: [expect.objectContaining({ attachment_id: 'att-stored', filename: 'kept.txt' })] };
    expect(vi.mocked(api.put).mock.calls).toEqual([['/mail/drafts/theirs', expect.objectContaining({ subject: 'edited', ...files })],
      ['/mail/drafts/own', expect.objectContaining({ subject: 'A', bcc: 'boss@example.test', ...files })]]);
    expect(hook.result.current.isComposeOpen).toBe(false);

    // One UniHub refuses to take over is as it was: Discard closes it.
    vi.mocked(api.get).mockResolvedValue({ data: { email: theirs } });
    vi.mocked(api.put).mockResolvedValue({ error: 'Too many attachments (max 20)', status: 400 });
    act(() => hook.result.current.openDraftForCompose(theirs));
    act(() => hook.result.current.updateComposeForm({ subject: 'edited' }));
    await act(async () => { await hook.result.current.saveCurrentDraft({ quiet: true }).catch(() => {}); });
    state.toast.mockClear();
    await act(async () => { await hook.result.current.discardCurrentCompose(); });
    expect([hook.result.current.isComposeOpen, state.toast.mock.calls]).toEqual([false, []]);
  });

  it('a file removed while it is being uploaded stays removed, and the draft drops it', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(save.promise).mockResolvedValue(answer());
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.addComposeFiles([file('private.txt')]));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [sent] = putBody(0).attachments as Array<{ client_id: string }>;
    act(() => hook.result.current.removeComposeAttachment(sent.client_id));
    // The stored draft has the file now; its answer must not bring it back.
    await act(async () => save.resolve({ data: { draft: { ...draft, attachments: [{ ...stored, id: 'att-private', filename: 'private.txt' }] },
      uploaded: [{ client_id: sent.client_id, id: 'att-private' }] } }));
    expect(hook.result.current.composeAttachments).toEqual([]);
    expect(hook.result.current.existingDraftAttachments).toEqual([]);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(putBody(1)).toEqual(expect.objectContaining({ existing_attachment_ids: [], attachments: [] }));
  });

  it('a save asked for while another runs waits for it, and uploads nothing twice', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(first.promise).mockResolvedValue(answer());
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.addComposeFiles([file('report.txt')]));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [sent] = putBody(0).attachments as Array<{ client_id: string }>;
    act(() => hook.result.current.updateComposeForm({ subject: 'while uploading' }));
    let second!: Promise<Email | null>;
    act(() => { second = hook.result.current.saveCurrentDraft({ includeAttachments: true }); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(api.put).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(answer([{ client_id: sent.client_id, id: 'att-report' }])); await second; });
    expect(api.put).toHaveBeenCalledTimes(2);
    expect(putBody(1)).toEqual(expect.objectContaining({ subject: 'while uploading', existing_attachment_ids: ['att-report'], attachments: [] }));
  });

  // The phone composer's file chips show this: uploading, saved, or failed.
  it('each added file says whether the draft holds it, and a failed upload is tried again', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_path, body) => answer(((body as { attachments?: Array<{ client_id: string }> }).attachments ?? [])
        .map(attachment => ({ client_id: attachment.client_id, id: 'att-later' }))));
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.addComposeFiles([file('report.txt')]));
    const [report] = hook.result.current.composeAttachments;
    expect(hook.result.current.attachmentUploads[report.id]).toBeUndefined();
    await waitFor(() => expect(hook.result.current.attachmentUploads[report.id]).toBe('uploading'), { timeout: 2500 });
    await act(async () => first.resolve(answer([{ client_id: report.id, id: 'att-report' }])));
    expect(hook.result.current.attachmentUploads[report.id]).toBe('saved');

    act(() => hook.result.current.addComposeFiles([file('plan.txt')]));
    const plan = hook.result.current.composeAttachments[1];
    await act(async () => { await hook.result.current.saveCurrentDraft({ includeAttachments: true, quiet: true }).catch(() => {}); });
    expect(hook.result.current.attachmentUploads).toEqual({ [report.id]: 'saved', [plan.id]: 'failed' });
    await act(async () => { await hook.result.current.saveCurrentDraft({ includeAttachments: true, quiet: true }); });
    expect(hook.result.current.attachmentUploads[plan.id]).toBe('saved');
    // Only the failed file is uploaded again.
    expect(putBody(2)).toEqual(expect.objectContaining({ existing_attachment_ids: ['att-report'] }));
    expect((putBody(2).attachments as Array<{ client_id: string }>).map(({ client_id }) => client_id)).toEqual([plan.id]);

    // Another message starts with no marks.
    act(() => hook.result.current.openDraftForCompose(draft));
    expect(hook.result.current.attachmentUploads).toEqual({});
  });

  it('of two files with the same name and size, the one removed is the one dropped', async () => {
    vi.mocked(api.put).mockImplementation(async (_path, body) => answer(((body as { attachments?: Array<{ client_id: string }> }).attachments ?? [])
      .map((attachment, index) => ({ client_id: attachment.client_id, id: `att-${index}` }))));
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.addComposeFiles([file('notes.txt', 1), file('notes.txt', 2)]));
    await act(async () => { await hook.result.current.saveCurrentDraft({ includeAttachments: true }); });
    act(() => hook.result.current.removeComposeAttachment(hook.result.current.composeAttachments[1].id));
    await act(async () => { await hook.result.current.saveCurrentDraft({ includeAttachments: true }); });
    expect(putBody(1)).toEqual(expect.objectContaining({ existing_attachment_ids: ['att-0'], attachments: [] }));
  });

  it('Send while the first autosave is still creating the draft sends that draft and leaves no copy', async () => {
    const created = deferred<Awaited<ReturnType<typeof api.post>>>();
    const fresh = { ...draft, id: 'draft-new' } as Email;
    vi.mocked(api.post).mockImplementation(async path => path === '/mail/drafts' ? created.promise : { data: { message: 'sent' } });
    vi.mocked(api.put).mockResolvedValue({ data: { draft: fresh, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'reader@example.test', subject: 'New', body: '<p>Hi</p>' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts', expect.anything(), expect.anything()), { timeout: 2500 });
    send(hook);
    await act(async () => created.resolve({ data: { draft: fresh, uploaded: [] } }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts/draft-new/send', undefined, expect.anything()));
    expect(vi.mocked(api.post).mock.calls.map(([path]) => path)).not.toContain('/mail/send');
  });

  it('Send before the first autosave: the autosave due while the message is sent saves no copy', async () => {
    const sent = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockImplementation(async path => path === '/mail/send' ? sent.promise : { data: { draft, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'reader@example.test', subject: 'New', body: '<p>Hi</p>' }));
    send(hook);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/send', expect.anything(), expect.anything()));
    await act(() => new Promise(resolve => setTimeout(resolve, 2000)));
    await act(async () => sent.resolve({ data: { message: 'sent' } }));
    expect(vi.mocked(api.post).mock.calls.map(([path]) => path)).not.toContain('/mail/drafts');
  });

  it('Discard while the first autosave is still creating the draft deletes that draft', async () => {
    const created = deferred<Awaited<ReturnType<typeof api.post>>>();
    vi.mocked(api.post).mockImplementation(async path => path === '/mail/drafts' ? created.promise : { data: {} });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'reader@example.test', subject: 'Never mind' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts', expect.anything(), expect.anything()), { timeout: 2500 });
    let discarding!: Promise<void>;
    act(() => { discarding = hook.result.current.discardCurrentCompose(); });
    await act(async () => { created.resolve({ data: { draft: { ...draft, id: 'draft-new' }, uploaded: [] } }); await discarding; });
    expect(api.delete).toHaveBeenCalledWith('/mail/drafts/draft-new');
    expect(hook.result.current.isComposeOpen).toBe(false);
  });

  it('Cancel after emptying a new message deletes the draft its autosave made', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { draft: { ...draft, id: 'draft-new' }, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'Bootstr' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/drafts', expect.anything(), expect.anything()), { timeout: 2500 });
    act(() => hook.result.current.updateComposeForm({ to: '' }));
    act(() => hook.result.current.closeComposeFlow());
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/mail/drafts/draft-new'));
    await waitFor(() => expect(hook.result.current.isComposeOpen).toBe(false));
  });
});

describe('a save queued behind a slow one', () => {
  it('belongs to its message: after Discard it does not save the message opened next', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(first.promise);
    vi.mocked(api.post).mockResolvedValue({ data: { draft: { ...draft, id: 'draft-b' }, uploaded: [] } });
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'A first edit' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    // A second edit queues another autosave behind the slow one.
    act(() => hook.result.current.updateComposeForm({ subject: 'A second edit' }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1650)); });
    expect(api.put).toHaveBeenCalledTimes(1);
    // The draft is put back as it was opened once the slow save has ended; the queued one saves nothing.
    await act(async () => { const discarding = hook.result.current.discardCurrentCompose(); first.resolve({ data: { draft, uploaded: [] } }); await discarding; });
    expect(vi.mocked(api.put).mock.calls.map(([path, body]) => [path, (body as { subject: string }).subject]))
      .toEqual([['/mail/drafts/draft-a', 'A first edit'], ['/mail/drafts/draft-a', 'A']]);
    act(() => hook.result.current.openCompose());
    act(() => hook.result.current.updateComposeForm({ to: 'b@example.test', subject: 'B unsaved', body: '<p>B</p>' }));
    expect(api.post).not.toHaveBeenCalled();
    expect({ draftId: hook.result.current.activeDraftId, dirty: hook.result.current.isDirty }).toEqual({ draftId: null, dirty: true });
  });

  it('after a Discard that failed, still saves its own message', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.put>>>();
    vi.mocked(api.put).mockReturnValueOnce(first.promise).mockResolvedValueOnce({ error: 'Temporary outage', status: 503 });
    const hook = mount();
    act(() => hook.result.current.openDraftForCompose(draft));
    act(() => hook.result.current.updateComposeForm({ subject: 'A first edit' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1), { timeout: 2500 });
    act(() => hook.result.current.updateComposeForm({ subject: 'A second edit' }));
    await act(async () => { const discarding = hook.result.current.discardCurrentCompose(); first.resolve({ data: { draft, uploaded: [] } }); await discarding; });
    expect(hook.result.current.isComposeOpen).toBe(true);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3), { timeout: 2500 });
    expect(vi.mocked(api.put).mock.calls[2]).toEqual(['/mail/drafts/draft-a', expect.objectContaining({ subject: 'A second edit' })]);
  });
});
