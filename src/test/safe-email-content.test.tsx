import { fireEvent, render as renderBase, screen, waitFor } from '@testing-library/react';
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
const srcdoc = (title: string) => screen.getByTitle(title).getAttribute('srcdoc') || '';

describe('SafeEmailContent', () => {
  it('renders HTML content in a sandboxed iframe', () => {
    render(
      <SafeEmailContent
        emailId="email-1"
        bodyHtml="<h1>Hello</h1>"
        bodyText={null}
      />
    );

    const iframe = screen.getByTitle('email-email-1');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    expect(iframe.getAttribute('srcdoc')).toContain("/api/mail/attachments/ data:");
    expect(iframe.getAttribute('srcdoc')).toContain('<body><h1>Hello</h1></body>');
  });

  it('blocks remote content by default until the user loads it', async () => {
    render(
      <SafeEmailContent
        emailId="email-remote"
        bodyHtml='<p>Hello</p><img src="https://images.example/photo.png" />'
        bodyText={null}
      />
    );

    const iframe = screen.getByTitle('email-email-remote');
    expect(screen.getByText(/Remote images are blocked for this email/)).toBeInTheDocument();
    expect(iframe.getAttribute('srcdoc')).toContain("/api/mail/attachments/ data:");
    expect(iframe.getAttribute('srcdoc')).not.toContain("/api/mail/attachments/ data: http: https:");

    fireEvent.click(screen.getByRole('button', { name: /load remote images/i }));

    expect(screen.queryByText(/Remote images are blocked for this email/)).not.toBeInTheDocument();
    // Through UniHub with the message's ticket; the frame may load nothing from the sender's server.
    await waitFor(() => expect(srcdoc('email-email-remote')).toContain(`/api/mail/remote-image?ticket=ticket-email-remote&amp;url=${encodeURIComponent('https://images.example/photo.png')}`));
    expect(srcdoc('email-email-remote')).toContain('/api/mail/attachments/ http://localhost:3000/api/mail/remote-image data:');
    expect(srcdoc('email-email-remote')).not.toMatch(/src="https:\/\/images|http: https:/);
  });

  it('starts as the setting says: all but suspected trackers, all, or none', async () => {
    const body = '<img src="https://images.example/photo.png"><img src="https://images.example/pixel.gif">';
    const view = render(<SafeEmailContent emailId="a" bodyHtml={body} bodyText={null} remoteImages="except_trackers" />);
    await waitFor(() => expect(srcdoc('email-a')).toContain('photo.png'));
    expect(srcdoc('email-a')).not.toContain('pixel.gif');
    expect(screen.getByText(/Remote images are loaded through UniHub/)).toBeInTheDocument();
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={body} bodyText={null} remoteImages="allowed" />);
    await waitFor(() => expect(srcdoc('email-b')).toContain('pixel.gif'));
    view.rerender(<SafeEmailContent emailId="c" bodyHtml={body} bodyText={null} remoteImages="blocked" />);
    expect(srcdoc('email-c')).not.toContain('photo.png');
    expect(screen.getByRole('button', { name: 'Load remote images' })).toBeInTheDocument();
  });

  it('never offers remote images for a decrypted message without a signature inside', () => {
    render(<SafeEmailContent emailId="sealed" bodyHtml='<p>Secret</p><img src="https://images.example/secret-in-the-address.png" />' bodyText={null} couldBeChanged="unsigned" />);
    expect(screen.getByText(/Remote images stay blocked/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remote images/i })).toBeNull();
    expect(screen.getByTitle('email-sealed').getAttribute('srcdoc')).not.toContain('http: https:');
  });

  it('can re-block images and resets consent and filtering after navigating back', async () => {
    const body = '<img src="https://images.example/photo.png"><img src="https://images.example/pixel.gif">';
    const view = render(<SafeEmailContent emailId="a" bodyHtml={body} bodyText={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Load remote images' }));
    await waitFor(() => expect(srcdoc('email-a')).toContain('photo.png'));
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).not.toContain('pixel.gif');
    fireEvent.click(screen.getByRole('checkbox', { name: /Block suspected tracking images/ }));
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).toContain('pixel.gif');
    fireEvent.click(screen.getByRole('button', { name: 'Block remote images again' }));
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).not.toContain('photo.png');
    fireEvent.click(screen.getByRole('button', { name: 'Load remote images' }));
    view.rerender(<SafeEmailContent emailId="b" bodyHtml={body} bodyText={null} />);
    view.rerender(<SafeEmailContent emailId="a" bodyHtml={body} bodyText={null} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByTitle('email-a').getAttribute('srcdoc')).not.toContain('photo.png');
    expect(screen.getByRole('button', { name: 'Load remote images' })).toBeInTheDocument();
  });

  it('falls back to plain text when HTML is unavailable', () => {
    render(
      <SafeEmailContent
        emailId="email-2"
        bodyHtml={null}
        bodyText="Plain body"
      />
    );

    expect(screen.getByText('Plain body')).toBeInTheDocument();
  });
});
