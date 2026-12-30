/**
 * Fetches the code this page asked for so far again and puts it in place of
 * the copies on this device, the service worker's and the browser's own. Code
 * files never change under their name, so neither asks for one again by
 * itself: a damaged copy would break its page at every start.
 */
export async function replaceCodeCopies(timeoutMs = 20_000) {
  const asked = [
    ...performance.getEntriesByType('resource').map(entry => entry.name),
    // A failed file may be missing above; the page's files are preloaded by name.
    ...[...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"], link[rel="stylesheet"]')].map(link => link.href),
  ];
  const files = new Set(asked.filter(url => url.startsWith(`${location.origin}/assets/`) && /\.(js|css)$/.test(url)));
  const stores = 'caches' in window ? await Promise.all((await caches.keys()).map(name => caches.open(name))) : [];
  const signal = AbortSignal.timeout(timeoutMs);
  await Promise.all([...files].map(async url => {
    const copies: { store: Cache; copy: Response }[] = [];
    for (const store of stores) {
      const copy = await store.match(url);
      if (copy) copies.push({ store, copy });
      // Without its copy the service worker asks the network too, past the browser's own copy.
      await store.delete(url);
    }
    const fresh = await fetch(url, { cache: 'reload', signal }).catch(() => null);
    const kept = fresh?.ok ? fresh.clone() : null;
    const text = await (kept ? fresh!.text().catch(() => null) : null);
    for (const { store, copy } of copies) {
      // Offline or an older version's file: what was there goes back.
      await store.put(url, text === null ? copy : kept!.clone());
      if (text !== null && await copy.text().catch(() => null) !== text) console.error(`The copy of ${new URL(url).pathname} on this device was damaged and is replaced`);
    }
  }));
}
