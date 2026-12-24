import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.tsx";
// Served with the app: the Content-Security-Policy allows no font host, and the
// interface keeps its fonts offline. The weights are the ones the styles use.
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./index.css";
import { initServiceWorker } from "./utils/service-worker";
import { createPwaUpdateManager } from "./lib/pwa-update";
import { emitAppEvent, onAppEvent } from "./lib/app-events";
import { trackVisibleArea } from "./lib/visible-area";

// The iPhone app's web view has no service worker (WebKit gives one only to domains fixed in the app); the page starts without one.
const updates = navigator.serviceWorker ? createPwaUpdateManager({
  serviceWorker: navigator.serviceWorker,
  reload: () => window.location.reload(),
  onAvailable: () => {
    window.__unihubUpdateAvailable = true;
    emitAppEvent('unihub:update-available');
  },
  onFailure: () => emitAppEvent('unihub:update-failed'),
}) : undefined;

// Register service worker
if (navigator.serviceWorker) registerSW({
  immediate: true,
  onRegisteredSW(swUrl, registration) {
    console.log('[SW] Service Worker registered:', swUrl);
    // Initialize our service worker utilities
    if (registration) {
      updates?.setRegistration(registration);
      initServiceWorker();
    }
  },
  onNeedRefresh() {
    updates?.notifyAvailable();
  },
  // Workbox otherwise reloads every prompted tab, including tabs with unsaved edits.
  // Native activation/controller events above reload only the tab that gave consent.
  onNeedReload() {},
  onOfflineReady() {
    console.log('[SW] Application shell cached');
  },
});

onAppEvent('unihub:apply-update', () => {
  if (updates) void updates.apply();
  else emitAppEvent('unihub:update-failed');
});

// The area above the on-screen keyboard, for full-screen views on phones.
trackVisibleArea();

// The tests' hook into Chat's device store (a hash: the service worker answers an unknown query with this page anyway).
if (location.hash === '#chat-test') void import('./lib/chat/test-hook');

createRoot(document.getElementById("root")!).render(<App />);
