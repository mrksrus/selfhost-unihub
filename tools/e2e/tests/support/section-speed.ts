import type { Page, Request } from 'playwright-core';

// How long a section takes to show its content, as a person feels it: from the app's start, or from
// the tap on a navigation entry, to the first frame in which a known line of the section is visible.
// Plain Playwright only (no e2e framework, no stack), so a script can measure any server with it:
//   await shape(page); console.log(await measureStart(page, `${base}/`, 'A subject in the inbox'));
//   console.log(await measureClick(page, { name: 'calendar', href: '/calendar', marker: 'An event today' }));

/** `last`, when given, is a second line (the end of a long list) whose time is reported as `lastMs`. */
export interface Section { name: string; href: string; marker: string; last?: string }
export interface Measurement {
  /** Milliseconds from the start or the tap until the marker was visible. */
  ms: number;
  /** Milliseconds until the section's `last` line was visible, or null when it names none. */
  lastMs: number | null;
  /** The label of the first loading state (a spinner with role=status) seen before the content, or null. */
  loading: string | null;
  /** Requests started before the content showed, and in the 2 s after it. */
  beforeContent: number;
  requests: number;
  /** The three slowest of those requests: "<ms> <path>", "pending" for one still open 15 s later. */
  slowest: string[];
}

/** A 50 Mbit/s down, 10 Mbit/s up, 60 ms round-trip network and a CPU four times slower, for this page. */
export async function shape(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 50e6 / 8, uploadThroughput: 10e6 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

// In the page: notes when the marker (and the last line, if any) first shows, from the document's start
// or from the next click, and the first loading state before the marker. Checks once per frame after a change; textContent and
// checkVisibility only, since reading innerText blocks a slowed page.
function watch({ marker, last, afterClick }: { marker: string; last: string | null; afterClick: boolean }) {
  const state = { from: afterClick ? null as number | null : 0, shown: null as number | null, lastShown: null as number | null, loading: null as string | null };
  (window as unknown as { sectionSpeed: typeof state }).sectionSpeed = state;
  const visible = (text: string) => {
    const found = document.evaluate(`//*[text()[contains(., "${text}")]]`, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < found.snapshotLength; i++) if ((found.snapshotItem(i) as Element).checkVisibility()) return true;
    return false;
  };
  const check = () => {
    if (state.from === null) return;
    if (state.shown === null && visible(marker)) state.shown = performance.now();
    if (last !== null && state.lastShown === null && visible(last)) state.lastShown = performance.now();
    if (state.shown !== null && (last === null || state.lastShown !== null)) {
      observer.disconnect();
      return;
    }
    if (state.shown === null && state.loading === null) {
      const spinner = [...document.querySelectorAll('[role=status]')].find((element) => element.querySelector('[class*=animate-spin]') && element.checkVisibility());
      if (spinner) state.loading = spinner.textContent?.trim() || 'a spinner';
    }
  };
  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; check(); });
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  if (afterClick) document.addEventListener('click', (event) => { state.from = event.timeStamp; requestAnimationFrame(check); }, { capture: true, once: true });
}

// The live stream stays open for the whole visit; it is not part of a section's start.
const counted = (request: Request) => new URL(request.url()).pathname !== '/api/events';

function recordRequests(page: Page) {
  const started: { request: Request; at: number }[] = [];
  const finished = new Set<Request>();
  const onRequest = (request: Request) => { if (counted(request)) started.push({ request, at: Date.now() }); };
  const onDone = (request: Request) => { finished.add(request); };
  page.on('request', onRequest);
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);
  return async (shownAt: number) => {
    page.off('request', onRequest);
    const until = Date.now() + 15_000;
    while (started.some(({ request }) => !finished.has(request)) && Date.now() < until) await page.waitForTimeout(250);
    page.off('requestfinished', onDone);
    page.off('requestfailed', onDone);
    const timed = started.map(({ request }) => {
      const end = request.timing().responseEnd;
      const ms = finished.has(request) && end >= 0 ? Math.round(end) : Infinity;
      return { ms, line: `${ms === Infinity ? 'pending' : ms} ${new URL(request.url()).pathname}` };
    }).sort((a, b) => b.ms - a.ms);
    const sentAt = ({ request, at }: { request: Request; at: number }) => request.timing().startTime > 0 ? request.timing().startTime : at;
    return { beforeContent: started.filter((entry) => sentAt(entry) < shownAt).length, requests: started.length, slowest: timed.slice(0, 3).map((entry) => entry.line) };
  };
}

async function finish(page: Page, report: ReturnType<typeof recordRequests>, what: string, last?: string): Promise<Measurement> {
  const until = Date.now() + 90_000;
  for (;;) {
    const state = await page.evaluate(() => {
      const speed = (window as unknown as { sectionSpeed?: { from: number | null; shown: number | null; lastShown: number | null; loading: string | null } }).sectionSpeed;
      return speed && { ...speed, origin: performance.timeOrigin };
    }).catch(() => undefined);
    if (state && state.from !== null && state.shown !== null && (!last || state.lastShown !== null)) {
      // Requests a section starts once its content shows (a refetch behind a cached list) count too.
      await page.waitForTimeout(2_000);
      const lastMs = state.lastShown === null ? null : Math.round(state.lastShown - state.from);
      return { ms: Math.round(state.shown - state.from), lastMs, loading: state.loading, ...await report(state.origin + state.shown) };
    }
    if (Date.now() > until) throw new Error(`${what}: the marker did not show within 90 s`);
    await page.waitForTimeout(100);
  }
}

/** Opens the app at `url` in this page and measures until `marker` shows, counted from the document's start. */
export async function measureStart(page: Page, url: string, marker: string): Promise<Measurement> {
  await page.addInitScript(watch, { marker, last: null, afterClick: false });
  const report = recordRequests(page);
  await page.goto(url, { waitUntil: 'commit' });
  return finish(page, report, `start at ${url}`);
}

/**
 * Taps the section's navigation entry (on a phone through More when the bar has no room for it)
 * and measures from the tap until its marker (and its `last` line) shows.
 */
export async function measureClick(page: Page, section: Section): Promise<Measurement> {
  let link = page.locator(`nav[aria-label="Main"] a[href="${section.href}"]`).filter({ visible: true }).first();
  if (!await link.count()) {
    await page.locator('nav[aria-label="Main"] a[href="/more"]').filter({ visible: true }).first().click();
    link = page.locator(`nav[aria-label="More pages"] a[href="${section.href}"]`).first();
    await link.waitFor({ state: 'visible', timeout: 30_000 });
  }
  await page.evaluate(watch, { marker: section.marker, last: section.last ?? null, afterClick: true });
  const report = recordRequests(page);
  await link.click();
  return finish(page, report, section.name, section.last);
}
