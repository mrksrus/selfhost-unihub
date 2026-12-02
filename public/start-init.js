// Asks for the start answer (GET /api/start) while the app's code still loads;
// the session check takes it (src/contexts/AuthContext.tsx). A separate file
// because the production CSP allows only 'self'.
window.__unihubStart = fetch('/api/start', { credentials: 'include' }).catch(() => null);
