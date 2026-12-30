import { fireEvent, render as renderBase, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeEmailContent } from '@/components/mail/SafeEmailContent';

// Only the ticket request of remote images reaches the network.
vi.mock('@/lib/mail-api', () => ({
  mailQueryKeys: { remoteImages: (id: string) => ['mail-remote-images', id] },
  fetchRemoteImageTicket: async (id: string) => ({ ticket: `ticket-${id}`, expires_at: '2026-01-01T00:00:00.000Z' }),
}));
let client = new QueryClient();
beforeEach(() => { client = new QueryClient(); });
const Providers = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const render = (ui: React.ReactElement) => renderBase(ui, { wrapper: Providers });

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'dark' }) }));

describe('Dark email reading', () => {
  it('shows readable text without executing or requesting HTML content', () => {
    render(<SafeEmailContent emailId="a" bodyHtml={'<style>body{color:red}</style><script>alert(1)</script><p>Hello</p><img src="https://tracker.example/x" />'} bodyText={null} />);
    expect(screen.getByText('Hello')).toBeInTheDocument();
    expect(screen.queryByTitle('email-a')).not.toBeInTheDocument();
    expect(screen.queryByText('alert(1)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Original email appearance' }));
    expect(screen.getByTitle('email-a')).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).toContain("/api/mail/attachments/ data:");
    fireEvent.click(screen.getByRole('button', { name: 'Dark reading view' }));
    expect(screen.queryByTitle('email-a')).not.toBeInTheDocument();
  });

  it('reads the HTML part when the text part holds HTML too; a text-only message stays literal', () => {
    const tagged = '<div><b>Your order</b> has shipped.</div>';
    const view = render(<SafeEmailContent emailId="a" bodyHtml={tagged} bodyText={tagged} />);
    expect(screen.getByText('Your order has shipped.')).toBeInTheDocument();
    expect(screen.queryByText(/<b>/)).not.toBeInTheDocument();
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={null} bodyText="Use <b> for bold." />);
    expect(screen.getByText('Use <b> for bold.')).toBeInTheDocument();
  });

  it('keeps table cells, a quotation and text beside a block apart', () => {
    const { container } = render(<SafeEmailContent emailId="a" bodyText={null} bodyHtml={`Nights 12<table>
      <tr><td>Nights</td><td>Price</td></tr>
      <tr> <td>3</td> <td></td> <td>
        240 €
      </td> </tr><tr><td><a href="https://shop.example/"><img src="cid:logo"></a></td><td><p>4</p></td><td><p><b>310</b> €</p></td></tr></table><blockquote>Older message</blockquote>Kind regards<div>Sam</div>`} />);
    expect(container.querySelector('.whitespace-pre-wrap')!.textContent).toBe('Nights 12\nNights | Price\n3 | 240 €\n(https://shop.example/) | 4 | 310 €\nOlder message\nKind regards\nSam');
  });

  it('shows the words of a message with very many elements inside each other in both views', () => {
    const page = (html: string) => <SafeEmailContent emailId="a" bodyText={null} bodyHtml={html} />;
    const { container, rerender } = render(page(`<style>p{}</style>${'<div>'.repeat(600)}Dear Ada,</div><div><a href="https://example.com/a">3 &lt; 4</a><br>Sam`));
    expect(container.querySelector('.whitespace-pre-wrap')!.textContent!.trim().split(/\s*\n\s*/)).toEqual(['Dear Ada,', '3 < 4', 'Sam']);
    fireEvent.click(screen.getByRole('button', { name: 'Original email appearance' }));
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).toMatch(/Dear Ada,(<br>)+ 3 &lt; 4 <br>Sam<\/body>/);
    fireEvent.click(screen.getByRole('button', { name: 'Dark reading view' }));
    // Many elements one after another are an ordinary message, also when their sender never closed them.
    rerender(page(`${'<p>Line<br><b>x</b>'.repeat(600)}<a href="https://example.com/a">Offer</a>`));
    expect(screen.getByRole('link', { name: 'Offer (https://example.com/a)' })).toBeInTheDocument();
  });

  it('keeps a link\'s address in the reading view', () => {
    render(<SafeEmailContent emailId="a" bodyHtml={'<p><a href="https://example.com/reset">Reset password</a></p>'} bodyText="Reset: https://example.com/reset" />);
    expect(screen.getByRole('link', { name: 'Reset password (https://example.com/reset)' })).toHaveAttribute('href', 'https://example.com/reset');
  });

  it('keeps web and email links working in the reading view, and nothing else of the HTML', () => {
    const compose = (link: string) => `/mail?action=compose&link=${encodeURIComponent(link)}`;
    const body = `<p>Write to <a href="mailto:ada@example.test?subject=Hi" onclick="alert(1)">Ada</a> or <a href=" mailto:bo@example.test">bo@example.test</a>, call <a href="tel:+15550100">us</a>.</p>
      <p><a href="javascript:alert(1)">Run</a> <a href="/admin">Here</a></p>`;
    const view = render(<SafeEmailContent emailId="a" bodyHtml={body} bodyText={null} composeLink={compose} />);
    const links = () => screen.getAllByRole('link').map(link => [link.textContent, link.getAttribute('href')]);
    const phone = ['us (+15550100)', 'tel:+15550100'];
    expect(links()).toEqual([['Ada (ada@example.test)', `${window.location.origin}${compose('mailto:ada@example.test?subject=Hi')}`],
      ['bo@example.test', `${window.location.origin}${compose('mailto:bo@example.test')}`], phone]);
    for (const link of screen.getAllByRole('link')) expect(link.getAttributeNames().sort()).toEqual(['class', 'href', 'rel', 'target']);
    expect(screen.getByText(/Run Here/)).toHaveTextContent('Write to Ada (ada@example.test) or bo@example.test, call us (+15550100). Run Here');
    // Without a composer to write in, the link is the device's.
    view.rerender(<SafeEmailContent emailId="a" bodyHtml={body} bodyText={null} composeLink={null} />);
    expect(links()[0]).toEqual(['Ada (ada@example.test)', 'mailto:ada@example.test?subject=Hi']);
  });

  it('keeps original appearance and remote content choices scoped to one message', () => {
    const body = '<img src="https://tracker.example/image" />';
    const view = render(<SafeEmailContent emailId="a" bodyHtml={body} bodyText="Mail A" />);
    fireEvent.click(screen.getByRole('button', { name: 'Original email appearance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load remote images' }));
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={body} bodyText="Mail B" />);
    expect(screen.getByText('Mail B')).toBeInTheDocument();
    expect(screen.queryByTitle('email-b')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Original email appearance' }));
    expect(screen.getByTitle('email-b').getAttribute('srcdoc')).not.toContain("/api/mail/attachments/ data: http: https:");
    view.rerender(<SafeEmailContent emailId="a" bodyHtml={body} bodyText="Mail A" />);
    expect(screen.queryByTitle('email-a')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Original email appearance' }));
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).not.toContain("/api/mail/attachments/ data: http: https:");
  });
});

describe('Reading format (Settings, Mail)', () => {
  const designed = '<table><tr><td>Logo</td><td>Offer</td></tr></table><p>Newsletter</p>';
  const written = '<div>Hi Ana,</div><div>see you at ten.</div>';

  it('opens each message in the chosen appearance; a switch by hand stays with that message', () => {
    const view = render(<SafeEmailContent emailId="a" bodyHtml={written} bodyText="Hi Ana" readingFormat="original" />);
    expect(screen.getByTitle('email-a')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dark reading view' }));
    expect(screen.queryByTitle('email-a')).not.toBeInTheDocument();
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={written} bodyText="Hi Ana" readingFormat="original" />);
    expect(screen.getByTitle('email-b')).toBeInTheDocument();
  });

  it('auto shows designed mail in its original appearance and written mail simplified', () => {
    const view = render(<SafeEmailContent emailId="a" bodyHtml={designed} bodyText={null} readingFormat="auto" />);
    expect(screen.getByTitle('email-a')).toBeInTheDocument();
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={written} bodyText="Hi Ana, see you at ten." readingFormat="auto" />);
    expect(screen.queryByTitle('email-b')).not.toBeInTheDocument();
    expect(screen.getByText('Hi Ana, see you at ten.')).toBeInTheDocument();
  });

  it('remote images stay blocked when a message opens in its original appearance', () => {
    render(<SafeEmailContent emailId="a" bodyHtml={'<p>Hi</p><img src="https://tracker.example/x">'} bodyText={null} readingFormat="original" />);
    expect(screen.getByText(/Remote images are blocked/)).toBeInTheDocument();
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).not.toContain('https://tracker.example/x');
  });
});
