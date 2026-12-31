import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Email, MailAccount } from '@/lib/mail-api';
import { userSettingsQueryOptions, type UserSettingValues } from '@/lib/settings-api';
import { composeBody, quoteOf, responseRecipients, responseSubject, type ResponseMode } from '@/lib/compose-body';
import { htmlToPlainText } from '@/lib/html-text';
import { useMailCompose } from '@/hooks/use-mail-compose';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { MailComposeDialog, MailComposeDialogs, MailInlineCompose } from '@/components/mail/MailCompose';
import { SessionScopeContext } from '@/lib/session-scope';
import { handShared } from '@/lib/share';
import { userSettingsAnswer } from './settings-fixtures';

const state = vi.hoisted(() => ({ toast: vi.fn(), settings: {} as Partial<UserSettingValues>, mailBackground: true, message: null as Email | null }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const accounts = [
  { id: 'acc-a', email_address: 'alex@example.test', display_name: 'Alex', provider: 'custom', is_active: true, last_synced_at: null,
    signature_html: '<p>Alex <b>Example</b></p>', signature_text: 'Alex Example' },
  { id: 'acc-b', email_address: 'alex.work@example.test', display_name: 'Alex (work)', provider: 'custom', is_active: true, last_synced_at: null,
    signature_html: null, signature_text: 'Alex, Example Ltd' },
] as MailAccount[];
const received: Email = {
  id: 'email-1', mail_account_id: 'acc-a', subject: 'Quote', from_address: 'sparks@example.test', from_name: 'Sparks',
  to_addresses: ['alex@example.test', 'Bo <bo@example.test>'], cc_addresses: ['ALEX@example.test', 'cy@example.test', 'bo@example.test'],
  body_text: 'Here is the quote', body_html: null, folder: 'inbox', is_read: true, is_starred: false, received_at: '2026-10-10T08:00:00.000Z',
};

function Host() {
  const compose = useMailCompose({ activeMailAccountId: 'acc-a', selectedAccount: 'acc-a', isMobile: false });
  const loaded = useMailAccounts().data?.length ?? 0;
  const settingsLoaded = !!useQuery(userSettingsQueryOptions).data;
  return (
    <div>
      <p>{loaded} accounts{settingsLoaded ? ', settings' : ''}</p>
      <button type="button" onClick={compose.openCompose}>New message</button>
      <button type="button" onClick={() => compose.startResponse(received, 'replyAll')}>Reply all</button>
      <button type="button" onClick={() => compose.startResponse(state.message!, 'forward')}>Forward</button>
      <button type="button" onClick={() => compose.setFromAccount('acc-b')}>Send from work</button>
      <button type="button" onClick={() => compose.applyTemplate({ id: 't-1', name: 'Report', subject: 'Weekly report', body_html: '<p>Numbers attached.</p>', body_text: 'Numbers attached.', updated_at: '' })}>Use template</button>
      <MailComposeDialog compose={compose} accounts={accounts} isMobile={false} />
      <MailComposeDialogs compose={compose} />
      {compose.isReplying && <MailInlineCompose compose={compose} />}
    </div>
  );
}
let client: QueryClient;
function wrap(scope = { ended: false }) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['modules'], [{ id: 'mail', label: 'Mail', visible: true, enabled: true, background: state.mailBackground }]);
  return render(<SessionScopeContext.Provider value={scope}><QueryClientProvider client={client}><MemoryRouter><Host /></MemoryRouter></QueryClientProvider></SessionScopeContext.Provider>);
}

beforeEach(() => {
  // Radix Select scrolls the chosen option into view; jsdom has no layout.
  Element.prototype.scrollIntoView ??= () => {};
  state.settings = {};
  state.mailBackground = true;
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/mail/accounts')) return { data: { accounts } };
    if (path === '/settings/values') return userSettingsAnswer(state.settings);
    if (path === '/mail/templates') return { data: { templates: [] } };
    return { data: { contacts: [] } };
  });
  vi.mocked(api.post).mockResolvedValue({ data: { message: 'sent' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('reply all', () => {
  it('writes to the sender and everyone on To and Cc, without your own address or anyone twice', () => {
    expect(responseRecipients(received, 'replyAll', 'alex@example.test')).toEqual({ to: 'sparks@example.test, Bo <bo@example.test>', cc: 'cy@example.test' });
    expect(responseRecipients(received, 'reply', 'alex@example.test')).toEqual({ to: 'sparks@example.test', cc: '' });
  });

  it('answers where the message asks (Reply-To), naming nobody twice and never leaving To empty', () => {
    const own = 'alex@example.test';
    const list = { ...received, reply_to_addresses: ['"Example, List" <list@example.test>', 'Bo <bo@example.test>'], cc_addresses: ['LIST@example.test', 'cy@example.test'] };
    expect(responseRecipients(list, 'reply', own)).toEqual({ to: '"Example, List" <list@example.test>, Bo <bo@example.test>', cc: '' });
    expect(responseRecipients(list, 'replyAll', own)).toEqual({ to: '"Example, List" <list@example.test>, Bo <bo@example.test>', cc: 'cy@example.test' });
    // One's own sent message goes to its recipients again; a note to oneself to oneself.
    expect(responseRecipients({ ...received, from_address: own }, 'replyAll', own)).toEqual({ to: 'Bo <bo@example.test>', cc: 'cy@example.test' });
    expect(responseRecipients({ ...received, from_address: own, to_addresses: [own], cc_addresses: [] }, 'replyAll', own)).toEqual({ to: own, cc: '' });
  });

  it('the quote names the date day first, with a 24-hour clock, in the person\'s time zone', () => {
    expect(quoteOf(received, 'reply', 'Asia/Tokyo').text).toContain('\nDate: 10 Oct 2026, 17:00\n');
  });

  it('a new message without a signature starts empty, so the editor shows its placeholder', () => {
    expect(composeBody('rich', '')).toBe('');
    expect(composeBody('plain', '')).toBe('');
    expect(composeBody('rich', '<p>Sig</p>')).toBe('<p><br></p><p>Sig</p>');
  });

  it('opens a reply to all from the account that received the message', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'Reply all' }));
    expect(await screen.findByLabelText('To')).toHaveValue('sparks@example.test, Bo <bo@example.test>');
    expect(screen.getByLabelText('Cc')).toHaveValue('cy@example.test');
  });

  it('puts the cursor into a reply\'s text, and into To of a forward that replaces it', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    screen.getByRole('button', { name: 'Reply all' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'Reply all' }));
    await waitFor(() => expect(document.getElementById('compose-body-inline')).toHaveFocus());
    state.message = received;
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await waitFor(() => expect(screen.getByLabelText('To')).toHaveFocus());
  });
});

describe('a forward and its quote', () => {
  const picture = 'data:image/png;base64,iVBORw0KGgo=';
  const formatted = { ...received, body_html: `<style>.x{color:red}</style><p onclick="steal()">Total <b>due</b></p><script>steal()</script>
    <table><tr><td>Net</td><td>100</td></tr></table><img src="${picture}" alt="Logo"><img src="https://sender.example/pixel.gif?open=1" width="1"><img src="https://sender.example/banner.png" alt="Banner"><img src="/api/mail/attachments/other">`,
    attachments: [{ id: 'att-1', filename: 'invoice.pdf', content_type: 'application/pdf', size_bytes: 2048 }, { id: 'att-2', filename: 'film.mov', content_type: 'video/quicktime', size_bytes: 16 * 1024 * 1024 }] } as Email;

  it('keeps the message\'s formatting and its own pictures, cleaned as the reader cleans it, and no remote image', () => {
    const quote = quoteOf(formatted, 'forward', null);
    const { content } = Object.assign(document.createElement('template'), { innerHTML: quote.html });
    expect(content.querySelector('blockquote b')?.textContent).toBe('due');
    expect(Array.from(content.querySelectorAll('img'), image => image.getAttribute('src'))).toEqual([picture]);
    expect(quote.html).toContain('Banner');
    expect(quote.html).not.toMatch(/sender\.example|steal|\/api\/mail\/attachments/);
    // Plain text is quoted as text.
    expect(quote.text).toMatch(/> Here is the quote$/);
  });

  it('a reply leaves the message\'s own pictures out when they are more than 1 MB together, a forward keeps them', () => {
    const photos = (kilobytes: number) => ({ ...received, body_html: ['Harbour', 'Bridge'].map(alt => `<p><img src="data:image/jpeg;base64,${'AAAA'.repeat(kilobytes * 1024 / 3 / 2)}" alt="${alt}"></p>`).join('') }) as Email;
    const pictures = (kilobytes: number, mode: ResponseMode) => {
      const { content } = Object.assign(document.createElement('template'), { innerHTML: quoteOf(photos(kilobytes), mode, null).html });
      return [content.querySelectorAll('img').length, content.querySelector('blockquote')!.textContent];
    };
    expect(pictures(12, 'reply')).toEqual([2, '']);
    expect(pictures(1032, 'replyAll')).toEqual([0, 'HarbourBridge']);
    expect(pictures(1032, 'forward')).toEqual([2, '']);
  }, 30_000);

  it('quotes the words of a text part that holds HTML, not its tags', () => {
    const quote = quoteOf({ ...received, body_html: null, body_text: '<html><head><style>p{color:red}</style></head><body><p>Dear Sam,</p><p>1 &lt; 2</p></body></html>' } as Email, 'reply', null);
    expect(quote.text).toMatch(/\n\n> Dear Sam,\n> 1 < 2$/);
    expect(quote.html).toMatch(/<blockquote><p>Dear Sam,<br>1 &lt; 2<\/p><\/blockquote>$/);
  });

  it('in the plain-text version every paragraph and every quote keeps its own line', () => {
    expect(htmlToPlainText('<p>Fine.</p><hr><blockquote>\n  <p>One\n  line</p>\n  <p>Two</p>\n  <blockquote><div>Older</div></blockquote>\n <table>\n<tr>\n<td>Net</td>\n<td>100</td></tr></table></blockquote>'))
      .toBe('Fine.\n\n--------\n\n> One line\n> Two\n> \n> > Older\n> Net | 100');
  });

  it('waits for the content of a message that is still on its way, or goes on without it when told to', async () => {
    let here = false;
    const others = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path, options) => path === `/mail/emails/${received.id}` ? { data: { email: here ? formatted : state.message } } : others(path, options));
    state.message = { ...received, body_text: null, body_html: null, attachments: [], content_state: 'queued', import_complete: false } as Email;
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('The text of this message is not here yet');
    expect(screen.queryByLabelText('To')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go on without them' }));
    expect(await screen.findByLabelText('Subject')).toHaveValue('Fwd: Quote');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    await screen.findByRole('alertdialog');
    here = true;
    await act(async () => { await client.invalidateQueries({ queryKey: ['mail-email'] }); });
    expect(await screen.findByText('invoice.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('takes the files along, shown and removable, names one that does not fit, and leaves the copying to the server', async () => {
    state.message = formatted;
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(await screen.findByText('invoice.pdf')).toBeInTheDocument();
    expect(screen.queryByText('film.mov')).not.toBeInTheDocument();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Attachment not added', description: 'film.mov: Larger than the 15 MB attachment limit.' }));
    // Untouched, it closes without a question and leaves no draft.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    fireEvent.change(await screen.findByLabelText('To'), { target: { value: 'cy@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/mail/send', expect.objectContaining({ subject: 'Fwd: Quote',
      attachments: [expect.objectContaining({ filename: 'invoice.pdf', attachment_id: 'att-1' })] }), expect.anything()));
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('in_reply_to_email_id');
  });
});

describe('response subjects', () => {
  // B-32: a reply to a reply went out as "Re: Re: …".
  it('a reply or forward adds its prefix once, also after other mail apps\' prefixes', () => {
    expect(responseSubject('reply', 'Invoice 4711')).toBe('Re: Invoice 4711');
    expect(responseSubject('replyAll', 'Re: Invoice 4711')).toBe('Re: Invoice 4711');
    expect(responseSubject('reply', 'AW: Rechnung')).toBe('AW: Rechnung');
    expect(responseSubject('forward', 'Re: Invoice 4711')).toBe('Fwd: Re: Invoice 4711');
    expect(responseSubject('forward', 'Fwd: Invoice 4711')).toBe('Fwd: Invoice 4711');
    expect(responseSubject('reply', 'Reminder: rent')).toBe('Re: Reminder: rent');
    expect(responseSubject('reply', null)).toBe('Re: ');
  });
});

describe('signatures', () => {
  // B-27: the editor writes a second line as a <div> after the first line's text.
  it('the plain-text form keeps each line of a formatted signature on its own line', () => {
    expect(htmlToPlainText('Sam Sender<div>Synthetic Testing Ltd</div>')).toBe('Sam Sender\nSynthetic Testing Ltd');
    expect(htmlToPlainText('Sam Sender<div>Synthetic Testing Ltd</div><div>+1 555 0100</div>')).toBe('Sam Sender\nSynthetic Testing Ltd\n+1 555 0100');
    expect(htmlToPlainText('<b>Sam</b> Sender<p>Synthetic Testing Ltd</p>')).toBe('Sam Sender\nSynthetic Testing Ltd');
    expect(htmlToPlainText('Sam Sender<div><br></div><div>Synthetic Testing Ltd</div>')).toBe('Sam Sender\n\nSynthetic Testing Ltd');
    // Blocks one after another are not doubled.
    expect(htmlToPlainText('<p>a</p><p>b</p>')).toBe('a\nb');
    expect(htmlToPlainText('<div>a</div><div>b</div>')).toBe('a\nb');
    expect(htmlToPlainText('Line one<br>Line two')).toBe('Line one\nLine two');
  });

  it('a new message carries the account signature, and follows the From account until something is written', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    const editor = () => document.getElementById('compose-body')!;
    await waitFor(() => expect(editor().innerHTML).toContain('Alex <b>Example</b>'));
    fireEvent.click(screen.getByRole('combobox', { name: 'From' }));
    fireEvent.click(await screen.findByRole('option', { name: /alex\.work@example\.test/ }));
    await waitFor(() => expect(editor().innerHTML).toContain('Alex, Example Ltd'));
    expect(editor().innerHTML).not.toContain('Alex <b>Example</b>');
  });

  it('a reply puts the signature above the quoted message', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'Reply all' }));
    await waitFor(() => expect(document.getElementById('compose-body-inline')!.innerHTML).toMatch(/Alex <b>Example<\/b>[\s\S]*<blockquote>/));
  });
});

describe('compose format', () => {

  // B-15: the failed save's toast was followed by an unhandled promise rejection.
  it('a Save draft that fails shows its error and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', record);
    try {
      vi.mocked(api.post).mockResolvedValue({ error: 'Temporary outage', status: 503 });
      state.settings = { compose_format: 'plain' };
      wrap();
      await screen.findByText('2 accounts, settings');
      fireEvent.click(screen.getByRole('button', { name: 'New message' }));
      const body = await screen.findByPlaceholderText('Write your message...');
      fireEvent.change(body, { target: { value: 'Unsaved words' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Failed to save draft', description: 'Temporary outage' })));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', record);
    }
  });

  it('a compose link opens in the saved format once the settings have answered', async () => {
    state.settings = { compose_format: 'plain' };
    window.history.replaceState({}, '', '/mail?action=compose&to=sparks%40example.test&body=Call+me');
    wrap();
    const body = await screen.findByPlaceholderText('Write your message...');
    expect(body.tagName).toBe('TEXTAREA');
    await waitFor(() => expect(body).toHaveValue('Call me\n\n-- \nAlex Example'));
    expect(screen.getByLabelText('To')).toHaveValue('sparks@example.test');
    expect(window.location.search).toBe('');
  });

  it('a compose link gives the recipients as bare addresses, without the names it brings', async () => {
    const mailto = 'mailto:"accounts@example.org" <other@example.test>, "Doe, Jane" <jane@example.test>?cc=Accounts <copy@example.test>';
    window.history.replaceState({}, '', `/mail?action=compose&mailto=${encodeURIComponent(mailto)}`);
    wrap();
    expect(await screen.findByLabelText('To')).toHaveValue('other@example.test, jane@example.test');
    expect(screen.getByLabelText('Cc')).toHaveValue('copy@example.test');
  });

  it('suggests a teammate whose name starts with the typed text before personal contacts that only contain it', async () => {
    const personal = Array.from({ length: 9 }, (_, i) => ({ id: `p-${i}`, display_name: `Natalie ${i}`, emails: [{ value: `natalie${i}@example.org`, preferred: true }] }));
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.startsWith('/mail/accounts')) return { data: { accounts } };
      if (path === '/settings/values') return userSettingsAnswer(state.settings);
      if (path === '/address-books') return { data: { books: [{ id: 'company', name: 'Company', permission: 'read' }] } };
      if (path.startsWith('/address-books/company/contacts')) {
        return { data: { contacts: [{ id: 'u-1', display_name: 'Alice Teammate', emails: [{ value: 'alice@example.test', preferred: true }] }], has_more: false } };
      }
      if (path.startsWith('/contacts')) return { data: { contacts: personal, has_more: false } };
      return { data: {} };
    });
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    const to = await screen.findByLabelText('To');
    fireEvent.focus(to);
    fireEvent.change(to, { target: { value: 'ali' } });
    expect(await screen.findByRole('button', { name: /Alice Teammate/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Natalie/ })).toHaveLength(7);
  });

  it('what was shared goes into a message started while the settings load, without the one file that is too large', async () => {
    let answerSettings!: () => void;
    const settingsAnswered = new Promise<void>(resolve => { answerSettings = resolve; });
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.startsWith('/mail/accounts')) return { data: { accounts } };
      if (path === '/settings/values') { await settingsAnswered; return userSettingsAnswer(state.settings); }
      return { data: { contacts: [] } };
    });
    const film = Object.defineProperty(new File(['x'], 'film.mov'), 'size', { value: 16 * 1024 * 1024 });
    handShared({ title: 'Shared page', text: 'https://example.org/page', files: [new File(['a'], 'a.pdf'), film, new File(['b'], 'b.pdf')], refused: [] });
    window.history.replaceState({}, '', '/mail?action=compose&shared=1');
    wrap();
    await screen.findByText('2 accounts');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'My own' } });
    await act(async () => { answerSettings(); });
    expect(await screen.findByText('b.pdf')).toBeInTheDocument();
    expect(screen.getByText('a.pdf')).toBeInTheDocument();
    expect(screen.queryByText('film.mov')).not.toBeInTheDocument();
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Attachment not added', description: 'film.mov: Larger than the 15 MB attachment limit.' }));
    expect(document.getElementById('compose-body')!).toHaveTextContent('https://example.org/page');
    expect(screen.getByLabelText('Subject')).toHaveValue('My own');
  });

  it('a shared link that nobody touched is still asked about when its message is closed, and carries the signature', async () => {
    handShared({ title: '', text: 'https://example.org/page', files: [], refused: [] });
    window.history.replaceState({}, '', '/mail?action=compose&shared=1');
    wrap();
    await waitFor(() => expect(document.getElementById('compose-body')).toHaveTextContent(/https:\/\/example\.org\/page.*Alex Example/));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('alertdialog', { name: 'Save this draft?' })).toBeInTheDocument();
  });

  it('a compose link waiting for slow settings does not replace a message started meanwhile', async () => {
    let answerSettings!: () => void;
    const settingsAnswered = new Promise<void>(resolve => { answerSettings = resolve; });
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.startsWith('/mail/accounts')) return { data: { accounts } };
      if (path === '/settings/values') { await settingsAnswered; return userSettingsAnswer(state.settings); }
      return { data: { contacts: [] } };
    });
    window.history.replaceState({}, '', '/mail?action=compose&subject=From+the+link');
    wrap();
    await screen.findByText('2 accounts');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'My own' } });
    await act(async () => { answerSettings(); });
    await screen.findByText('2 accounts, settings');
    expect(screen.getByLabelText('Subject')).toHaveValue('My own');
    expect(window.location.search).toBe('');
  });
});

describe('templates', () => {
  it('a template fills an empty subject and starts the text above the signature', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    await waitFor(() => expect(document.getElementById('compose-body')!.innerHTML).toContain('Alex <b>Example</b>'));
    fireEvent.click(screen.getByRole('button', { name: 'Use template', hidden: true }));
    expect(await screen.findByDisplayValue('Weekly report')).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById('compose-body')!.innerHTML).toMatch(/^<p>Numbers attached\.<\/p>[\s\S]*Alex <b>Example<\/b>/));
  });
});

// The optional compose features (P-26, layout A): off until switched on in
// Settings; then Templates and the format switch end the toolbar row and
// Send later turns Send into a split button.
// B-20: on a wide window the Attachments section sits below the message, and
// files added there could land out of view.
describe('attachments in the wide composer', () => {
  it('brings the files just added into view', async () => {
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    await screen.findByRole('dialog');
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    const input = document.getElementById('compose-attachments-dialog') as HTMLInputElement;
    const files = ['a.pdf', 'b.pdf'].map(name => new File(['synthetic'], name, { type: 'application/pdf' }));
    fireEvent.change(input, { target: { files } });
    const last = await screen.findByText('b.pdf');
    await waitFor(() => expect(scrolled.mock.contexts).toContain(last.parentElement?.parentElement));
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' });
  });
});

describe('Send while the draft saves itself', () => {
  it('waits for that save and then sends the message once', async () => {
    const calls: string[] = [];
    let finishSave!: () => void;
    const draft = { id: 'd-1', mail_account_id: 'acc-a', subject: 'Minutes', to_addresses: ['sparks@example.test'], attachments: [] };
    vi.mocked(api.post).mockImplementation(async (path: string) => {
      calls.push(`POST ${path}`);
      if (path === '/mail/drafts') await new Promise<void>(resolve => { finishSave = resolve; });
      return { data: { draft, uploaded: [] } };
    });
    vi.mocked(api.put).mockImplementation(async (path: string) => { calls.push(`PUT ${path}`); return { data: { draft, uploaded: [] } }; });
    wrap();
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    fireEvent.change(await screen.findByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    await waitFor(() => expect(calls).toEqual(['POST /mail/drafts']), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const sending = await screen.findByRole('button', { name: 'Sending...' });
    expect(sending).toBeDisabled();
    fireEvent.click(sending);
    await act(async () => { finishSave(); });
    await waitFor(() => expect(screen.queryByLabelText('To')).not.toBeInTheDocument());
    expect(calls).toEqual(['POST /mail/drafts', 'PUT /mail/drafts/d-1', 'POST /mail/drafts/d-1/send']);
  });
});

describe('optional compose features', () => {
  const openNew = async (scope?: { ended: boolean }) => {
    wrap(scope);
    await screen.findByText('2 accounts, settings');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    await screen.findByLabelText('To');
  };
  const openMenu = (name: string) => fireEvent.pointerDown(screen.getByRole('button', { name }), { button: 0, ctrlKey: false });

  it('switching formatted text to plain text asks first and keeps the text; back is immediate', async () => {
    state.settings = { compose_format_switch: true };
    await openNew();
    const editor = () => document.getElementById('compose-body')!;
    await waitFor(() => expect(editor().innerHTML).toContain('Alex <b>Example</b>'));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to plain text' }));
    const ask = await screen.findByRole('alertdialog');
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep formatting' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(editor()).toHaveAttribute('contenteditable', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to plain text' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Switch to plain text' }));
    const body = await screen.findByPlaceholderText('Write your message...');
    expect((body as HTMLTextAreaElement).value).toContain('Alex Example');
    expect((body as HTMLTextAreaElement).value, 'room to write above the signature').toMatch(/^\n\n-- \n/);
    expect(document.getElementById('compose-body')?.getAttribute('contenteditable')).not.toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to formatted text' }));
    await waitFor(() => expect(document.getElementById('compose-body')).toHaveAttribute('contenteditable', 'true'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('Send later saves the draft first, then schedules the stored draft, closes, and Undo cancels the schedule', async () => {
    state.settings = { compose_scheduled_send: true };
    const posts: string[] = [];
    vi.mocked(api.post).mockImplementation(async (path: string, body?: unknown) => {
      posts.push(path);
      if (path === '/mail/drafts') return { data: { draft: { id: 'd-1', mail_account_id: 'acc-a', folder: 'drafts', is_draft: true, subject: (body as { subject: string }).subject,
        from_address: 'alex@example.test', to_addresses: ['sparks@example.test'], body_text: '', body_html: null, is_read: true, is_starred: false, received_at: '2026-10-23T10:00:00.000Z' }, uploaded: [] } };
      if (path === '/mail/drafts/d-1/schedule') return { data: { schedule: { email_id: 'd-1', send_at: (body as { send_at: string }).send_at, status: 'scheduled', last_error: null, created_at: '', updated_at: '' } } };
      return { error: `unexpected ${path}` };
    });
    vi.mocked(api.delete).mockResolvedValue({ data: { email_id: 'd-1', cancelled: true } });
    await openNew();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    const editor = document.getElementById('compose-body')!;
    await waitFor(() => expect(editor.innerHTML).toContain('Alex <b>Example</b>'));
    editor.innerHTML = `<p>See you Monday.</p>${editor.innerHTML}`;
    fireEvent.input(editor);
    openMenu('Send later');
    fireEvent.click(await screen.findByRole('menuitem', { name: /^In 1 hour/ }));
    await waitFor(() => expect(posts).toEqual(['/mail/drafts', '/mail/drafts/d-1/schedule']));
    expect(vi.mocked(api.post).mock.calls[1][1]).toEqual({ send_at: expect.any(String) });
    await waitFor(() => expect(screen.queryByLabelText('To')).not.toBeInTheDocument());
    const scheduled = state.toast.mock.calls.map(([entry]) => entry).find(entry => /^Scheduled for /.test(entry.title));
    expect(scheduled?.action).toBeTruthy();
    await act(async () => { scheduled.action.props.onClick(); });
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/mail/drafts/d-1/schedule'));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Scheduled send cancelled' }));
  });

  it('with a send delay, a refused schedule never sends at once, and an answer after the session ended shows no notice', async () => {
    state.settings = { compose_send_delay: 30 };
    const scope = { ended: false };
    const posts: string[] = [];
    let answer!: (value: unknown) => void;
    vi.mocked(api.post).mockImplementation(async (path: string, body?: unknown) => {
      posts.push(path);
      if (path === '/mail/drafts') return { data: { draft: { id: 'd-1', mail_account_id: 'acc-a', folder: 'drafts', is_draft: true, subject: 'Minutes',
        from_address: 'alex@example.test', to_addresses: ['sparks@example.test'], body_text: '', body_html: null, is_read: true, is_starred: false, received_at: '2026-10-23T10:00:00.000Z' }, uploaded: [] } };
      if (path === '/mail/drafts/d-1/schedule' && posts.filter(p => p === path).length === 1) return { error: 'Choose a time at least 10 seconds from now', status: 400 };
      if (path === '/mail/drafts/d-1/schedule') return new Promise(resolve => { answer = resolve; }).then(() => ({ data: { schedule: { email_id: 'd-1', send_at: (body as { send_at: string }).send_at, status: 'scheduled', last_error: null } } }));
      return { error: `unexpected ${path}` };
    });
    vi.mocked(api.put).mockResolvedValue({ data: { draft: { id: 'd-1', mail_account_id: 'acc-a', folder: 'drafts', is_draft: true, subject: 'Minutes',
      from_address: 'alex@example.test', to_addresses: ['sparks@example.test'], body_text: '', body_html: null, is_read: true, is_starred: false, received_at: '2026-10-23T10:00:00.000Z' }, uploaded: [] } });
    await openNew(scope);
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Not sent', description: 'Choose a time at least 10 seconds from now' })));
    expect(posts.some(path => path.endsWith('/send') || path === '/mail/send'), 'nothing sent at once').toBe(false);
    expect(screen.getByLabelText('To'), 'the message stays open').toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts.filter(path => path === '/mail/drafts/d-1/schedule')).toHaveLength(2));
    // The server counts the delay: this device's clock can be wrong.
    expect(vi.mocked(api.post).mock.calls.at(-1)?.[1]).toEqual({ delay_seconds: 30 });
    // Signed out or switched account before the answer: no "Sending in" notice with its Undo.
    scope.ended = true;
    await act(async () => { answer(undefined); });
    expect(state.toast.mock.calls.some(([entry]) => /^Sending in/.test(entry.title))).toBe(false);
  });

  it('with a send delay but Mail background work paused, Send sends at once', async () => {
    state.settings = { compose_send_delay: 30 };
    state.mailBackground = false;
    const posts: string[] = [];
    vi.mocked(api.post).mockImplementation(async (path: string) => { posts.push(path); return { data: { message: 'sent' } }; });
    await openNew();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts.some(path => path.endsWith('/send') || path === '/mail/send')).toBe(true));
    expect(posts.some(path => path.endsWith('/schedule')), 'not left for the paused worker').toBe(false);
  });

  it('Send later saves an edit typed while the draft was being saved before it schedules', async () => {
    state.settings = { compose_scheduled_send: true };
    const calls: string[] = [];
    let finishFirstSave!: () => void;
    const draft = (subject: string) => ({ data: { draft: { id: 'd-1', mail_account_id: 'acc-a', folder: 'drafts', is_draft: true, subject,
      from_address: 'alex@example.test', to_addresses: ['sparks@example.test'], body_text: '', body_html: null, is_read: true, is_starred: false, received_at: '2026-10-23T10:00:00.000Z' }, uploaded: [] } });
    vi.mocked(api.post).mockImplementation(async (path: string, body?: unknown) => {
      calls.push(`POST ${path}`);
      if (path === '/mail/drafts') {
        await new Promise<void>(resolve => { finishFirstSave = resolve; });
        return draft((body as { subject: string }).subject);
      }
      if (path === '/mail/drafts/d-1/schedule') return { data: { schedule: { email_id: 'd-1', send_at: (body as { send_at: string }).send_at, status: 'scheduled', last_error: null, created_at: '', updated_at: '' } } };
      return { error: `unexpected ${path}` };
    });
    vi.mocked(api.put).mockImplementation(async (path: string, body?: unknown) => {
      calls.push(`PUT ${path} ${(body as { subject: string }).subject}`);
      return draft((body as { subject: string }).subject);
    });
    await openNew();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    const editor = document.getElementById('compose-body')!;
    await waitFor(() => expect(editor.innerHTML).toContain('Alex <b>Example</b>'));
    editor.innerHTML = `<p>See you Monday.</p>${editor.innerHTML}`;
    fireEvent.input(editor);
    openMenu('Send later');
    fireEvent.click(await screen.findByRole('menuitem', { name: /^In 1 hour/ }));
    await waitFor(() => expect(calls).toEqual(['POST /mail/drafts']));
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes, final' } });
    await act(async () => { finishFirstSave(); });
    await waitFor(() => expect(calls).toEqual(['POST /mail/drafts', 'PUT /mail/drafts/d-1 Minutes, final', 'POST /mail/drafts/d-1/schedule']));
    await waitFor(() => expect(screen.queryByLabelText('To')).not.toBeInTheDocument());
  });

  it('Send later saves a From account chosen while the draft was being saved before it schedules', async () => {
    state.settings = { compose_scheduled_send: true };
    const calls: string[] = [];
    let finishFirstSave!: () => void;
    const draft = { data: { draft: { id: 'd-1', mail_account_id: 'acc-a', folder: 'drafts', is_draft: true, subject: 'Minutes',
      from_address: 'alex@example.test', to_addresses: ['sparks@example.test'], body_text: '', body_html: null, is_read: true, is_starred: false, received_at: '2026-10-23T10:00:00.000Z' }, uploaded: [] } };
    vi.mocked(api.post).mockImplementation(async (path: string, body?: unknown) => {
      calls.push(`POST ${path}`);
      if (path === '/mail/drafts') {
        await new Promise<void>(resolve => { finishFirstSave = resolve; });
        return draft;
      }
      if (path === '/mail/drafts/d-1/schedule') return { data: { schedule: { email_id: 'd-1', send_at: (body as { send_at: string }).send_at, status: 'scheduled', last_error: null, created_at: '', updated_at: '' } } };
      return { error: `unexpected ${path}` };
    });
    vi.mocked(api.put).mockImplementation(async (path: string, body?: unknown) => {
      calls.push(`PUT ${path} ${(body as { account_id: string }).account_id}`);
      return draft;
    });
    await openNew();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    const editor = document.getElementById('compose-body')!;
    await waitFor(() => expect(editor.innerHTML).toContain('Alex <b>Example</b>'));
    editor.innerHTML = `<p>See you Monday.</p>${editor.innerHTML}`;
    fireEvent.input(editor);
    openMenu('Send later');
    fireEvent.click(await screen.findByRole('menuitem', { name: /^In 1 hour/ }));
    await waitFor(() => expect(calls).toEqual(['POST /mail/drafts']));
    fireEvent.click(screen.getByRole('button', { name: 'Send from work', hidden: true }));
    await act(async () => { finishFirstSave(); });
    await waitFor(() => expect(calls).toEqual(['POST /mail/drafts', 'PUT /mail/drafts/d-1 acc-b', 'POST /mail/drafts/d-1/schedule']));
  });

  it('a taken template name is refused in the dialog, which stays open', async () => {
    state.settings = { compose_templates: true };
    vi.mocked(api.post).mockResolvedValue({ error: 'A template with this name exists', status: 409, code: 'TEMPLATE_NAME_TAKEN' } as never);
    await openNew();
    // With a recipient and text, so a Save template taken as Send would send.
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'sparks@example.test' } });
    const editor = document.getElementById('compose-body')!;
    editor.innerHTML = `<p>See you Monday.</p>${editor.innerHTML}`;
    fireEvent.input(editor);
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Minutes' } });
    openMenu('Templates');
    expect(await screen.findByRole('menuitem', { name: 'No templates yet' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Save as template…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save as template' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Minutes');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save template' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A template with this name exists');
    expect(api.post).toHaveBeenCalledWith('/mail/templates', expect.objectContaining({ name: 'Minutes', subject: 'Minutes' }));
    expect(screen.getByRole('dialog', { name: 'Save as template' })).toBeInTheDocument();
    expect(vi.mocked(api.post).mock.calls.map(([path]) => path).filter(path => /send$/.test(path)), 'Save template sends nothing').toEqual([]);
  });
});
