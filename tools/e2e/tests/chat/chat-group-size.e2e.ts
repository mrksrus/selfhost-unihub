import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { stack } from '../support/env.ts';
import { onlyOn } from '../support/ui.ts';

// How long making and joining a group of 150 devices (50 people with three
// each) takes in the browser's MLS module, and the Welcome's size, for the
// classical suite and the post-quantum one (82). The numbers go to the log;
// they are not a pass or fail.
test('a group of 150 devices is made and joined in the browser, in both suites', { timeout: 600_000 }, async ({ browser }) => {
  await onlyOn(browser, 'desktop');
  await browser.goto(`${stack.url}/#chat-test`);
  await expect.poll(() => browser.evaluate(() => 'chatTest' in window, null), { timeout: 30_000 }).toBe(true);
  for (const suite of [1, 82]) {
    const result = JSON.parse(await browser.evaluate(([count, suite]) =>
      (window as unknown as { chatTest: { measureGroup(count: number, suite: number): Promise<string> } }).chatTest.measureGroup(count, suite), [150, suite])) as
      { joined: string; create_ms: number; join_ms: number; welcome_bytes: number };
    console.log(`[chat group of 150 devices, suite ${suite}] create ${result.create_ms} ms, join ${result.join_ms} ms, Welcome ${result.welcome_bytes} bytes`);
    expect(result.joined).toBe('measure-group');
  }
});
