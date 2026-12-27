import { describe, expect, it } from 'vitest';
import { composePath, parseMailto } from '@/lib/mailto';

describe('email links', () => {
  it('reads to, cc, bcc, subject and body; ignores other headers; keeps "+" and broken escapes as written', () => {
    expect(parseMailto('MAILTO:a+b@example.org,%20c@example.org?CC=d@example.org&bcc=e@example.org&to=f@example.org&subject=1+1%20is%202&subject=second&body=50%&attach=/etc/passwd#x'))
      .toEqual({ to: ['a+b@example.org', 'c@example.org', 'f@example.org'], cc: ['d@example.org'], bcc: ['e@example.org'], subject: '1+1 is 2', body: '50%' });
    expect(parseMailto('https://example.org')).toBeNull();
  });

  it('a link with half of a surrogate pair still gives a composer page', () => {
    expect(composePath(parseMailto('mailto:\ud800a@example.org?subject=Hi')!)).toBe('/mail?action=compose&to=%EF%BF%BDa%40example.org&subject=Hi');
  });

  it('opens the composer page with every value on one line except the body, cut to fit the address', () => {
    const path = composePath({ to: ['a@example.org'], cc: [], bcc: [], subject: 'Hi\r\nthere', body: `${'😀'.repeat(3000)}` }, '/chat?c=1');
    const params = new URLSearchParams(path.split('?')[1]);
    expect(path.startsWith('/mail?action=compose&returnTo=%2Fchat%3Fc%3D1&to=a%40example.org&subject=Hi%20there&body=')).toBe(true);
    expect(path.length).toBeLessThanOrEqual(6000);
    // Cut between characters, never inside one.
    expect(params.get('body')).toMatch(/^(?:😀)+$/u);
  });
});
