import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SafeEmailContent } from '@/components/mail/SafeEmailContent';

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

  it('keeps a link\'s address in the reading view', () => {
    render(<SafeEmailContent emailId="a" bodyHtml={'<p><a href="https://example.com/reset">Reset password</a></p>'} bodyText="Reset: https://example.com/reset" />);
    expect(screen.getByText('Reset password (https://example.com/reset)')).toBeInTheDocument();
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
