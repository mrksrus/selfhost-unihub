import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { chromium, type Browser } from 'playwright-core';
import { stack } from '../support/env.ts';
import { onlyOn, targetOf } from '../support/ui.ts';

// Help: opened from the navigation, searched by another product's word, read
// as User and as Admin and in the other language; and read without signing
// in, in the look the device has.

const TIMEOUT = 60_000;

test('Help opens from the navigation, finds an article, follows a link and switches reader and language', { session: 'admin', timeout: 240_000 }, async ({ app, screen, browser }) => {
  const target = await targetOf(browser);
  if (target === 'desktop') {
    await app.open('/dashboard');
    await screen.getByRole('navigation', 'Main').getByRole('link', 'Help').tap();
  } else {
    await app.open('/more');
    await screen.getByRole('link', 'Help').tap();
  }
  // The first time it is written for User, for an administrator too.
  await expect(screen.getByRole('radiogroup', 'Help is written for').getByRole('radio', 'User')).toBeChecked();

  // "recall" is nowhere in the article's text: its search words find it.
  await screen.getByRole('searchbox', 'Search Help').fill('recall');
  await screen.getByRole('link', /^Stop an email after pressing Send/).tap();
  await expect(screen.getByRole('heading', 'Stop an email after pressing Send')).toBeVisible();
  await expect(browser).toHaveURL(/\/help\/mail-stop-sending/);

  // A link in the text to another article.
  await screen.getByRole('article').getByRole('link', 'Send an email later').tap();
  await expect(screen.getByRole('heading', 'Send an email later')).toBeVisible();

  // The other reader: its own title and text, and the address keeps the choice.
  await screen.getByRole('radio', 'Admin').tap();
  await expect(screen.getByRole('heading', 'Send later and Send delay')).toBeVisible();
  await expect(browser).toHaveURL(/\/help\/mail-send-later\?for=admin/);

  // The articles in German; the app around them stays English.
  await screen.getByRole('radio', 'Deutsch').tap();
  await expect(screen.getByRole('heading', 'Später senden und Sendeverzögerung')).toBeVisible();
  await expect(screen.getByRole('heading', 'Help')).toBeVisible();

  // The device remembers both.
  await app.open('/help');
  await expect(screen.getByRole('radio', 'Admin')).toBeChecked();
  await expect(screen.getByRole('radio', 'Deutsch')).toBeChecked();
  await expect(screen.getByRole('link', 'Später senden und Sendeverzögerung')).toBeVisible();
});

test('Help is read without signing in, in the look the device has', { timeout: 180_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  let device: Browser | undefined;
  try {
    device = await chromium.launch();
    const context = await device.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-GB', timezoneId: 'UTC' });
    // What Settings › Appearance stores on a device: Light, in the Paper look.
    await context.addInitScript(() => { localStorage.setItem('theme', 'light'); localStorage.setItem('unihub:theme:light', 'paper'); });
    const page = await context.newPage();

    // Help by its address, with nobody signed in and no service worker yet: the server answers it.
    await page.goto(`${stack.url}/help?for=admin`);
    await page.getByRole('searchbox', { name: 'Search Help' }).waitFor({ timeout: TIMEOUT });
    expect(new URL(page.url()).pathname).toBe('/help');

    // An article by its address.
    await page.goto(`${stack.url}/help/mail-stop-sending`);
    await page.getByRole('heading', { name: 'Stop an email after pressing Send' }).waitFor({ timeout: TIMEOUT });
    expect(new URL(page.url()).pathname).toBe('/help/mail-stop-sending');

    // The page and the article's pictures have the device's look.
    const look = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.backgroundColor = `hsl(${getComputedStyle(document.documentElement).getPropertyValue('--background')})`;
      const token = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        theme: document.documentElement.dataset.theme, light: document.documentElement.classList.contains('light'), token,
        page: getComputedStyle(document.querySelector('h1')!.closest('.bg-background')!).backgroundColor,
        picture: document.querySelector('article img')?.getAttribute('src'),
      };
    });
    expect(look).toMatchObject({ theme: 'paper', light: true, page: look.token });
    expect(look.token).not.toBe('rgb(0, 0, 0)');
    expect(look.picture).toBe('/help-pictures/en/mail-stop-sending-undo.light-paper.webp');
    const picture = await page.request.get(`${stack.url}${look.picture}`);
    expect(picture.headers()['content-type']).toBe('image/webp');

    // The way to the sign-in page, and back from it.
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: TIMEOUT });
    await page.getByRole('link', { name: 'Help', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search Help' }).waitFor({ timeout: TIMEOUT });
    expect(new URL(page.url()).pathname).toBe('/help');
  } finally {
    await device?.close();
  }
});
