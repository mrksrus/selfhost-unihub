// The PDF viewer in a browser whose scrollbars take width, as on a desktop.
import { launchOptions } from '../support/browser.mts';
import { expect, test, VIEWPORTS } from '../support/test.ts';

// Headless Chromium hides scrollbars unless told not to; a new worker, so a file of its own.
test.use({ ...VIEWPORTS.wide, launchOptions: { ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] } });

/** A one-page PDF of the given size in points, with nothing drawn on it. */
function blankPdf(width: number, height: number) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] >>`];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => { const at = pdf.length; pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}

test('the PDF viewer keeps one zoom when fitting a page brings a scrollbar', async ({ page, open }) => {
  let pdf = blankPdf(1000, 1000);
  await page.route('**/api/mail/attachments/att-1', route => route.fulfill({ contentType: 'application/pdf', body: pdf }));
  await open('/mail');
  await page.getByRole('button', { name: /^Grace Hopper/ }).click();
  const attachment = page.getByRole('region', { name: 'Attachments' }).getByRole('button', { name: /^planning-notes\.pdf/ });
  const viewer = page.getByRole('dialog', { name: /planning-notes\.pdf/ });
  const fit = viewer.getByRole('button', { name: /^Fit to width/ });
  await attachment.click();
  await expect(fit).toBeVisible();
  const scroller = viewer.locator('[data-page]').locator('xpath=ancestor::div[contains(@class, "overflow-auto")][1]');
  const { width, height } = await scroller.evaluate((element: HTMLElement) => ({ width: element.offsetWidth, height: element.offsetHeight }));
  await page.keyboard.press('Escape');
  // Fitted to the whole width the page overflows by a few pixels; fitted beside a 15 px scrollbar it fits.
  pdf = blankPdf(1000, ((height - 48) * 1000) / (width - 55.5));
  await attachment.click();
  await expect(viewer.locator('[data-page]')).toHaveCount(1);
  await page.waitForTimeout(500);
  const zooms = new Set<string | null>();
  for (let sample = 0; sample < 10; sample++) { zooms.add(await fit.textContent()); await page.waitForTimeout(100); }
  expect([...zooms], 'the zoom stays put').toHaveLength(1);
});
