import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';
import { people, signInPassword, stack } from '../support/env.ts';
import { ok, signIn } from '../support/api.ts';
import { onlyOn } from '../support/ui.ts';

// 0.41 security: what the checks flag reaches the administrator's Review
// list and the bell, Fine and End it decide it, and a person finds a sign-in
// of their own under Recent sign-ins and says "That wasn't me".
//
// The stack's own sign-ins come from loopback, which the seed labels as an
// Allowed network. A sign-in or a failure from elsewhere is one that names
// another address in X-Forwarded-For (the stack's nginx is a trusted proxy);
// the addresses are from the range reserved for benchmarks, a new network per run.

const password = credentials.user('admin').password;
const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const part = () => 1 + Math.floor(Math.random() * 250);
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Finding { id: string; rule: string; network: string | null; user: { email: string | null } | null }
interface Findings { open: Finding[] }

/** A sign-in attempt from Node as if it came from `address`; answers the status and, when it worked, the session's own `me` check. */
async function attempt(email: string, pass: string, address: string) {
  const response = await fetch(`${stack.url}/api/auth/signin`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': firefox, 'X-Forwarded-For': address }, body: JSON.stringify({ email, password: pass }),
  });
  await response.text();
  const cookie = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const me = async () => (await fetch(`${stack.url}/api/auth/me`, { headers: { Cookie: cookie, 'User-Agent': firefox } })).status;
  return { status: response.status, me };
}

/** Earlier runs that stopped half-way may have left open items: each is marked Fine, so this run's are the only ones. */
async function settleOpenFindings() {
  const admin = await signIn('admin');
  for (const finding of ok(await admin<Findings>('GET', '/api/admin/security/findings'), 'list findings').open) {
    ok(await admin('POST', `/api/admin/security/findings/${finding.id}/review`, { decision: 'fine' }), 'mark fine');
  }
  return admin;
}

test('[41-S1] failed sign-ins from one network and a sign-in on a new device are flagged; the administrator marks one Fine and ends the other', { session: 'admin', timeout: 360_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop');
  const admin = await settleOpenFindings();
  const attackers = `198.18.${part()}`, visitor = `198.19.${part()}`;

  // Ten failures for addresses that have no account, from one network.
  for (let index = 0; index < 10; index += 1) {
    expect((await attempt(`nobody-${Date.now()}-${index}@example.com`, 'not-the-password', `${attackers}.${10 + index}`)).status, 'a failed sign-in').toBe(401);
  }
  // Blair signs in from a browser and a network UniHub has not seen for them.
  const other = await attempt(people.blair.email, signInPassword, `${visitor}.7`);
  expect(other.status, 'the sign-in from the new browser').toBe(200);
  expect(await other.me()).toBe(200);

  // The checks run every 30 seconds.
  await expect.poll(async () => {
    const { open } = ok(await admin<Findings>('GET', '/api/admin/security/findings'), 'list findings');
    return [open.some((f) => f.rule === 'attack.network' && f.network === `${attackers}.0/24`), open.some((f) => f.rule === 'new-device' && f.network === `${visitor}.0/24`)];
  }, { timeout: 120_000 }).toEqual([true, true]);

  await app.open('/admin/security');
  // The count stands on the page and in what waits for the administrator (the bell's list).
  await expect(screen.getByRole('button', /^Acknowledge all \(\d+\)$/)).toBeVisible();
  await expect(screen.getByText(/^Security: \d+ items? to review$/).first()).toBeVisible();

  const fine = screen.getByRole('button', new RegExp(`^Fine: Many failed sign-ins from one network, ${escaped(attackers)}\\.0/24`));
  await fine.tap();
  await expect(fine).toHaveCount(0);

  const end = screen.getByRole('button', new RegExp(`^End it: New device, ${escaped(people.blair.name)}, Firefox on Linux, ${escaped(visitor)}\\.0/24`));
  await end.tap();
  const dialog = screen.getByRole('dialog', 'End this sign-in?');
  await expect(dialog).toContainText(people.blair.email);
  await dialog.getByLabel('Your password', { exact: true }).fill(password);
  await dialog.getByRole('button', 'End it', { exact: true }).tap();
  await expect(screen.getByText('Signed out', { exact: true }).first()).toBeVisible();
  await expect(end).toHaveCount(0);
  expect(await other.me(), 'that browser is signed out').toBe(401);

  // Both stand under Reviewed, with who decided.
  await expect(screen.getByRole('region', 'Reviewed')).toContainText(`${attackers}.0/24`);
  await expect(screen.getByRole('region', 'Reviewed')).toContainText(`${visitor}.0/24`);
});

test('[41-S2] a person finds a sign-in from a new device under Recent sign-ins, and "That wasn\'t me" signs it out and asks for a new password', { session: 'blair', timeout: 240_000 }, async ({ app, screen, browser }) => {
  await onlyOn(browser, 'desktop', 'phone');
  const address = `198.19.${part()}.9`;
  const other = await attempt(people.blair.email, signInPassword, address);
  expect(other.status, 'the sign-in from another browser').toBe(200);
  try {
    await app.open('/settings?section=security');
    await expect(screen.getByRole('heading', 'Recent sign-ins', { exact: true })).toBeVisible();
    const section = screen.getByRole('region', 'Recent sign-ins');
    await expect(section).toContainText(address);
    // The newest entry of that browser is this run's.
    await section.getByRole('button', /^That wasn't me: Firefox on Linux/).first().tap();
    await screen.getByRole('alertdialog', 'This sign-in was not you?').getByRole('button', 'Sign it out', { exact: true }).tap();
    await expect(screen.getByText('That device is signed out', { exact: true }).first()).toBeVisible();
    // Then the new password: the dialog is open, and closing it changes nothing.
    const change = screen.getByRole('dialog', 'Change password');
    await expect(change).toBeVisible();
    await change.getByRole('button', 'Cancel', { exact: true }).tap();
    expect(await other.me(), 'that browser is signed out').toBe(401);
  } finally {
    // The report stands in the administrators' list: settled, so the next run starts empty.
    await settleOpenFindings();
  }
});
