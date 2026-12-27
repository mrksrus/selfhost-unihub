// Asks for the start answer (GET /api/start) while the app's code still loads;
// the session check takes it (src/contexts/AuthContext.tsx). A separate file
// because the production CSP allows only 'self'. In the page's language, by
// the rule of resolveLanguage in src/i18n/index.ts.
(() => {
  // A sign-out the server has not confirmed yet (src/lib/sign-out.ts): nobody is signed in here, so nothing is asked for.
  try { if (localStorage.getItem('unihub:sign-out-pending') !== null) return; } catch { /* Storage may be disabled. */ }
  const stored = key => { try { const value = localStorage.getItem(key); return value === 'en' || value === 'de' ? value : null; } catch { return null; } };
  const device = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language])
    .map(tag => String(tag).split('-')[0].toLowerCase()).find(tag => tag === 'en' || tag === 'de');
  const language = stored('unihub-language') || device || stored('unihub-language-default') || 'en';
  window.__unihubStart = fetch('/api/start', { credentials: 'include', headers: { 'Accept-Language': language } }).catch(() => null);
})();
