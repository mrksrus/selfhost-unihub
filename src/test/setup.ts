import "@testing-library/jest-dom/vitest";
import { IDBKeyRange } from "fake-indexeddb";

// jsdom has no IndexedDB; tests stub a database, and the key ranges the offline store deletes by come from here.
globalThis.IDBKeyRange ??= IDBKeyRange;

// Files that run in the node environment (`@vitest-environment node`) have no window.
if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
