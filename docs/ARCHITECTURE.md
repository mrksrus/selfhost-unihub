# Architecture Technical Documentation


## Runtime Topology

The standard deployment uses two Docker containers:

| Container | Role |
| --- | --- |
| `unihub` | Nginx static frontend plus Node.js API |
| `unihub-db` | MariaDB 13.1 database (`mariadb:13.1`) |

Inside the app container:

```text
Nginx :80
  /assets, /icons, SPA fallback -> /usr/share/nginx/html
  /api/events (unbuffered SSE)  -> Node.js API :4000
  /api/*, /health              -> Node.js API :4000

Node.js API
  api/server.ts -> api/src/app.ts -> api/src/request-handler.ts -> api/src/routes/*
```

A call's set-up goes through the API like any request; its sound goes from
device to device, or through the API's call media sockets when the two
cannot reach each other and always in a group call ([Chat](CHAT.md#calls)).

The entrypoint waits up to 300 seconds for an authenticated MariaDB connection,
continuing immediately when it succeeds. It then starts a small Node.js service
supervisor as the container's main process. The supervisor starts the API and
nginx, forwards shutdown signals, and exits with failure if either service stops.
The existing Docker restart policy can then recover the whole app. A `TURN_`
variable of the removed relay for calls only earns a note in the log
([Upgrading](UPGRADING.md#0360-group-calls)). The default 360-second health
startup grace remains unchanged.

Nginx uses long `/api/` proxy timeouts because mail sync and large backup uploads
can take time. Backup validation and restore themselves run as durable
background jobs and do not depend on the proxy connection after job creation.

Nginx sends the security headers from `docker/nginx/security-headers.conf`
(`X-Frame-Options`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 0`,
`Referrer-Policy`, `Content-Security-Policy`, `Permissions-Policy`) with every
response, and `Strict-Transport-Security` when the request arrived over HTTPS
(here or, by `X-Forwarded-Proto`, at the reverse proxy; the `$unihub_hsts` map
in `docker/nginx/nginx.conf`). nginx inherits `add_header` all or nothing, so the file is included at
the `http` level and again inside each location that sets its own `add_header`
(`/assets/`, `/sw.js`, the manifest, `/icons/`); the SSE locations set none and
inherit it. The policy allows scripts from this origin only, which is why the
pre-paint theme script is the file `public/theme-init.js` rather than inline
markup. `img-src` also admits `http:` and `https:` because the mail reader's
`srcdoc` frame inherits the page policy on top of its own per-message policy
(`src/lib/email-privacy.ts`), and that inner policy alone decides whether remote
images load; the page never renders sender HTML outside that frame. The
service worker and the pdf.js worker run under the policy of their own script
response, so `/sw.js` and `/assets/` must carry it. Since 0.33.0
`script-src` also allows `'wasm-unsafe-eval'`, which lets the page compile
WebAssembly (Chat's encryption module, [Chat](CHAT.md#mls-and-the-library));
`eval` and scripts from elsewhere stay refused. Before that the policy allowed
no WebAssembly, and pdf.js was fitted to it: the viewer still loads pdf.js's
JavaScript image decoders (JPEG 2000, JBIG2) from `/pdfjs/wasm/` instead of
its `.wasm` files (`src/lib/pdf.ts`), so a PDF opens the same way where
WebAssembly is switched off, and uses pdf.js's legacy build, which brings
fallbacks for JavaScript features older Android WebViews lack. `scripts/container-smoke.sh`
asserts the headers on `/`, `/sw.js`, `/theme-init.js`, an asset, the manifest
and an icon, and that the page loads no inline script. `Permissions-Policy` allows
the microphone and, since 0.35.0, `autoplay` for this origin only, so a call
can ring and be heard.

## Backend Structure

| Path | Purpose |
| --- | --- |
| `api/server.ts` | Starts the API |
| `api/src/service-supervisor.ts` | Supervises API/nginx and essential-service failure |
| `api/src/app.ts` | Initializes DB, resumes backup workers, starts HTTP server and the background work |
| `api/src/services/background-work.ts`, `timers.ts` | The periodic jobs of the API process behind one start/stop (see Scheduled Jobs) |
| `api/src/services/realtime.ts` | Front for the live channels (browser event stream, Android notification stream); the mail, calendar and chat event producers and chat presence |
| `api/src/modules/chat.ts`, `services/chat.ts`, `services/chat-devices.ts` | Chat's manifest; conversations, groups, messages, marks, the archive and presence; chat accounts, devices and key packages. The server handles ciphertext only ([Chat](CHAT.md)) |
| `api/src/request-handler.ts` | CORS, auth, CSRF, module/restore gates, body parsing, route dispatch; every gate reads the matched route's spec |
| `api/src/http/route.ts` | `RouteSpec`, `defineRoutes`, `mergeRouteTables` and the route-table invariants (see Request Handling) |
| `api/src/routes/` | Route handlers grouped by feature; `routes/mail.ts` combines `mail-folders`, `mail-accounts`, `mail-drafts` (and send), `mail-messages`, `mail-operations` and `mail-sync`. Every mail route answers a caught error through `routeError` in `mail-route-helpers.ts`: a status-bearing error passes its message, anything else gets the route's fallback with 500. Account fields are parsed by `services/mail-account-input.ts` before anything is tested or stored |
| `api/src/services/` | Database, mail, calendar, backup creation/encryption/restore workers, recordings, 2FA logic |
| `api/src/routes/settings.ts`, `api/src/services/settings.ts`, `settings-registry.ts` | The settings registry (F1): every user, mail-account and calendar setting is one typed entry in `settings-registry.ts` (scope, value kind, default, privacy strictness); `settings.ts` resolves user → installation policy → default as `{ value, source, locked, floor }`, validates and stores them (`user_settings`, `mail_account_settings`, `calendar_settings`, `setting_policies`) and owns the sign-up mode. It also resolves the data-safety policies (F13, `policy.<key>` in `setting_policies`): `resolvePolicy`/`resolvePolicies` give `{ value, source, allowed, reason }`, and `assertAllowed` refuses with `POLICY_FORBIDS`; the request boundary calls it for the policies a route declares. Services and workers call it for the rules that depend on a request body or run in the background (a mail account's mode and provider deletion in `mail-account-mode.ts`, provider deletion in `mail-server-delete.ts`, provider writes under `final-step.ts`). A lint fence keeps the tables to this service. A setting that names another record is typed as a reference and remapped on restore. See [Auth](AUTH_ADMIN_SETTINGS.md) |
| `api/src/services/mail.ts` | Facade re-exporting `mail-host-policy` (host checks, IMAP config), `mail-folders` (folders, sender rules), `mail-durable-jobs` (job executor, scheduler), `mail-sync-control` (sync admission, cancel/stop), `mail-server-delete` and `mail-send` |
| `api/src/services/backup.ts` | Facade re-exporting `backup-common`, `backup-export`, `backup-validate`, `backup-restore-mapping`, `backup-zip-reader` and `backup-import` |
| `api/src/services/mail-attachments.ts` | Attachment validation, staging and inline references |
| `api/src/services/mail-drafts.ts` | Atomic draft replacements, loading and sending a stored draft (shared by the send route and scheduled send) |
| `api/src/services/mail-snooze.ts`, `mail-scheduled-send.ts`, `mail-signature.ts`, `mail-templates.ts` | The 0.24 mail essentials ([mail sync](MAIL_SYNC.md#snooze)) |
| `api/src/services/mail-import.ts` | Complete-message transactions and durable queue insertion |
| `api/src/services/mail-threading.ts`, `mail-thread-backfill.ts`, `mail-list.ts` | Conversations: threading headers and the thread_key rule, the background threading of older mail, and the message/conversation list view shared by `GET /api/mail/emails` and `GET /api/mail/threads` ([mail sync](MAIL_SYNC.md#conversations)) |
| `api/src/services/mail-idle.ts` | IMAP IDLE supervisor: one read-only INBOX session per eligible account; changes become ordinary durable jobs |
| `api/src/services/offline.ts` | Owner-scoped, size-bounded offline snapshots |
| `api/src/services/caldav.ts`, `calendar-sync.ts`, `calendar-ical.ts`, `calendar-accounts.ts` | CalDAV discovery and requests, the sync engine and writeback, iCalendar parsing and recurrence expansion, calendars of mail accounts |
| `api/src/services/oauth-providers.ts`, `oauth-flow.ts` | The sign-in at a provider that connects a mailbox, shared by every provider: the registration, the token requests and memory, the pending sign-ins; each provider is a description and gets its own instance |
| `api/src/services/microsoft-oauth.ts`, `microsoft-flow.ts`, `calendar-graph.ts`, `calendar-source.ts`; `routes/microsoft.ts` | Microsoft 365: the app registration, the sign-in (its public callback is `/api/oauth/microsoft/*`) and the tokens; Microsoft Graph as the second two-way calendar source beside CalDAV ([Microsoft 365](MICROSOFT_365.md)) |
| `api/src/services/calendar-ews.ts`, `windows-zones.ts`; `security/ews-transport.ts`, `ntlm.ts` | Exchange on-premises: Exchange Web Services as the third calendar source behind `calendar-source.ts`, with Microsoft's event mapping; the EWS transport beside the CalDAV one, which sends the mail account's login only to the typed Exchange address (Basic or NTLMv2, no redirect); the Windows names of time zones ([Exchange on-premises](EXCHANGE.md)) |
| `api/src/services/google-oauth.ts`; `routes/google.ts` | Google: the OAuth client, the sign-in (its public callback is `/api/oauth/google/*`) and the token, which goes only to Gmail's IMAP and SMTP and to Google's CalDAV (`https://apidata.googleusercontent.com`) ([Google](GOOGLE.md)) |
| `api/src/services/server-mail.ts`, `password-reset.ts`; `routes/server-mail.ts`, `routes/password-reset.ts` | Server mail: the mail server UniHub itself sends from, every mail through one `deliver()`; mailed setup links and the password reset by mail, whose links share `invites` with setup links ([Server mail](SERVER_MAIL.md)) |
| `api/src/services/notifications.ts`, `notification-transports.ts`, `android-push.ts` | Durable notification events, delivery state and reminder worker; delivery transports keyed by the subscription's transport (`webpush`, which owns the VAPID identity, and `android`, the app's own connection) |
| `api/src/services/access-policy.ts` | `canRunModule` (module enabled, background allowed, no restore of its section) and the per-user blocked-module map used by workers |
| `api/src/services/module-lifecycle.ts` | `applyModuleChange`: what a saved module choice means for running work (the mail hook stops, cancels or resumes accounts and the IDLE session) and for open event streams |
| `api/src/security/encryption.ts` | AES-256-GCM helpers |
| `api/src/security/openssl.ts`; `services/smime-*.ts`, `routes/smime.ts` | S/MIME: the image's `openssl` command (keys only through a pipe, four calls at once), certificates and the administrator's import, trust, checking received signatures, signing sent mail ([S/MIME](SMIME.md)) |
| `api/src/security/client-ip.ts`, `login-limits.ts` | Explicit proxy trust and separate IP/account attempt budgets |
| `api/src/services/audit.ts`, `security-events.ts`, `security-rules.ts`, `security-findings.ts`, `security-settings.ts`, `network-labels.ts`, `activity.ts`, `app-log.ts`; `routes/security.ts`, `routes/activity.ts`, `routes/logs.ts` | The security log and its checks, findings, labels and trusted proxies saved in Admin; the Activity log; the app log's settings and files ([Security and logs](SECURITY_AND_LOGS.md)) |
| `api/src/security/outbound-network.ts`, `caldav-transport.ts` | Checked-address connections (mail, CalDAV, subscriptions and the Exchange server) and same-origin CalDAV credentials |
| `api/tests/` | Backend `node:test` coverage |

Authored API source compiles to `api/dist/` for local use. The Docker builder
copies that tree into `/app/api/`, retaining the supervisor, readiness and
server entrypoint paths. Browser workers compile from `workers/` into classic
scripts at their existing URLs. See [development](DEVELOPMENT.md) for commands.

The API is a vanilla Node.js HTTP server. There is no Express router; routes are
mapped by keys such as `GET /api/contacts` or `PUT /api/contacts/:id/favorite`.
`http/route-matcher.ts` compiles every key of the route table once at startup:
an exact key wins, then the parameterized keys of the same method are tried by
whole path segment, the one with the most literal segments first (ties go to
the pattern whose literal comes first), so a new parameterized route needs no
change in `request-handler.ts`. A `:param` is one non-empty, percent-decoded
segment, available to the handler as `req.params`; malformed encoding is a 400.
Paths with an empty or trailing segment match nothing.

### Layering

`npm run lint` enforces the direction of imports:

- `api/src/security/` and `api/src/http/` are leaf layers: they import neither
  services nor routes.
- Routes reach the database through services, not `db` from `state.ts`, and
  read path parameters from `req.params` rather than splitting `req.url`.
- Frontend views and hooks call the API through a feature module in `src/lib/`
  (`calendar-api.ts`, `mail-api.ts`, ...); only `src/lib/`, `AuthContext.tsx`
  and `utils/service-worker.ts` use the raw client in `src/lib/api.ts`.
- There is no static import cycle in the API or the frontend
  (`scripts/import-graph.mts`). A cycle is broken on purpose with a lazy
  `require()`; the check lists the lazy edges from routes into the mail engine.

Files that predate a rule are listed in `eslint.boundaries.js`. The lists only
shrink: the check fails when a listed file no longer needs its entry or a list
grows past its ceiling.

## Frontend Structure

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | Main router |
| `src/pages/` | One file per page; it composes the page's lists, header and body |
| `src/components/layout/` | App shell: `AppSidebar` (wide windows), `BottomNav` (phones), `PageShell` with `PageHeader`, `PageBody`, the lists' parts and `FloatingAction`, and the attention list |
| `src/components/<feature>/` | Feature views (mail, calendar, todo, contacts, recordings, settings) |
| `src/contexts/AuthContext.tsx` | Session validation, cross-tab account changes, CSRF, and offline viewing identity |
| `src/components/SessionQueryProvider.tsx` | Private query cache lifetime tied to the signed-in account |
| `src/lib/api.ts` | Cookie-based API client, request cancellation, and network-failure-only offline reads |
| `src/lib/<feature>-api.ts` | A feature's types, query keys, requests and `invalidate…` helper (mail, calendar, contacts, recordings, settings, mail rules) |
| `src/hooks/use-<feature>-actions.ts` | A feature's changes as mutations with their feedback (tasks, events, contacts) |
| `src/hooks/use-mail-reader.ts` | Cancelled/stale reader requests and online read-state updates |
| `src/hooks/use-attention.ts` | Things that need the user (mail changes to review, failed syncs, app update) for the attention list |
| `src/hooks/use-audio-capture.ts` | Microphone recording as WAV, written to the device while recording |
| `src/lib/platform.ts` | Device boundary: saving files, downloads, clipboard and connectivity |
| `src/lib/app-events.ts` | Typed in-app events between parts of the app that do not share React state |
| `src/components/settings/BackupSettings.tsx` | Lazy backup and restore section and active-job polling |
| `src/lib/offline.ts` | Device snapshot storage, account/epoch isolation, and read-only response resolution |
| `src/lib/start-phase.ts`, `src/lib/kept-view.ts` | The start: what waits until the open page has shown, and the last view kept on the device ([How a start runs](#how-a-start-runs)) |
| `src/lib/pwa-update.ts`, `src/hooks/use-app-update.ts` | Service-worker activation with separate refresh consent for each tab; the waiting update is an attention item |
| `src/test/` | Vitest frontend tests |

Main routes:

- `/dashboard` (Today: agenda, tasks and unread mail)
- `/contacts`
- `/calendar`
- `/todo`
- `/mail`
- `/recordings`
- `/more`
- `/music`
- `/settings` (sections chosen with `?section=`)
- `/admin/users`
- `/admin/settings`

Pages use one layout. On wide windows one sidebar navigates, and a page's
lists (folders, lists, calendars) stand in it under the last page:
`PageShell` draws the `panel` a page hands it into the sidebar through a
portal. Settings and Admin keep their sections in a column of their own beside
the sidebar (`panelBeside`). The sidebar folds to icons for every page at once
(remembered in the browser) and is always folded below 1024 px; the lists then
open as a sheet from the scope pill in the page header, and on phones the
header is the top bar. A page's view, filters and open item live in the address
(`?view=`, `?section=`, `?contact=`), so links from Today, notifications and
the command palette open the same state. Links ending in `?action=new` open
the page's form for a new item.

Routes load in separate chunks; the open page's chunk is asked for as soon as
the main script runs ([How a start runs](#how-a-start-runs)). Account
changes unmount the previous private query cache and cancel its requests before
rendering the next account. Mail search is debounced, and a reader request that
finishes after selection changes cannot replace the selected message. The backup
and restore section polls only active backup/restore jobs while it is shown;
terminal jobs and password-waiting jobs do not keep a polling loop running.

## How a start runs

A start is two links: the start answer, then the open page's own requests.
Everything else waits until the page has shown.

1. **The start request goes out before the app's code runs.**
   `public/start-init.js`, a classic script in `index.html` (a file, not
   inline markup, for the same CSP reason as `theme-init.js`) and precached
   with it, sends `GET /api/start`. The session check (`AuthContext.tsx`)
   takes that answer once, and only a 200 or a 401; otherwise, and on every
   later check, it asks itself. A 404, from a server older than the page,
   falls back to `/api/auth/me`.
2. **`GET /api/start`** (`api/src/routes/start.ts`, `contracts/start.ts`)
   answers what `/api/auth/me`, `/api/modules`, `/api/policies/effective`,
   `/api/settings/values` and `/api/devices/current` answer for the session's
   person, in one request and one session check, plus the device's `keyed`
   and `reported` and the `view_key` of the kept view. It is `auth: 'user'`,
   `module: null` and exempt from the app lock and two-factor gates, like the
   routes it composes, since the page needs it to show those prompts. The
   five routes stay ([Auth](AUTH_ADMIN_SETTINGS.md#auth-and-profile-endpoints)).
3. **Seeds.** The answer fills the new person's query client before its first
   render (`SessionQueryProvider`): modules and pages, the effective rules,
   the person's settings. The app lock controller takes the device from it,
   adopts the device key only when it is not `keyed` and sends its lock
   report only when it differs from `reported`. A late answer of an earlier
   session seeds nothing: the provider is keyed by the person.
4. **The open page's code and requests.** `App.tsx` maps the pages' lazy
   imports by path and calls the one for the address when the main script
   runs; for `/`, the page the last start went to (its path in
   `localStorage`). The page's requests go out together: Mail asks for the
   list of the last account view with the accounts, folders and counts, and
   switches to all accounts if that account is gone.
5. **The kept view.** After the app lock is open, the lists the last session
   showed are opened from the device and put into the cache as stale, so
   they show at once and refresh behind ([Offline reading](OFFLINE.md#the-last-view-on-the-device)).
   The start screen waits at most 150 ms for them.
6. **After the start** (`src/lib/start-phase.ts`, `useAfterStart()`): opens
   once the session's queries went quiet after a first answer, or 4 s after
   the session began, then after two painted frames (or 500 ms, for a page
   hidden meanwhile) in an idle moment. Behind it wait the attention tray,
   calendar reminders (one due in the first seconds fires a moment late),
   push registration, the lock's "open" report, Contacts' duplicates, merges
   and bin, the offline copy's refresh, and Chat
   except on `/chat` and `/call`, so Chat's unread count and its approval
   prompt come a moment after the first screen. `/api/chat/calls/current` is
   not behind it: a call rings at once. Chat keeps the chat list as the
   server last gave it in its store and shows it at the next start
   ([Chat](CHAT.md#messages)). Its encryption module and device state start in
   a module worker of their own, so opening messages does not hold the page.

On the server, `/api/mail/accounts`, `/api/mail/folders` and
`/api/mail/unread-counts` read their numbers from one grouped pass over the
person's folder view (`mail-folder-view.ts`): per account and folder the
total and unread, and per account its unread messages counted once however
many folders show them. Callers of the same person and snooze setting share
a pass that started within the last 200 ms, so one start's three requests
run it once; there is no cache, and a count read right after a write can be
at most 200 ms older than it. The mail list runs its count and its first
page together.

The page sets three marks (`performance.mark`): `unihub:start-answered`,
`unihub:first-screen` and `unihub:chat-ready`. The e2e job's
[start budget](../tools/e2e/README.md#start-budget) holds a start to its
number of requests, bytes and blocked time.

## Request Handling

Every route is declared with a spec (`api/src/http/route.ts`): the key
(`METHOD /path`, with `:param` segments) and the policy the boundary applies.
`request-handler.ts` reads only the spec; no other table decides a request's
treatment.

| Field | Meaning |
| --- | --- |
| `auth` | `'public'`, `'user'` or `'admin'`. The handler of a `'user'` or `'admin'` route receives a signed-in user id; the boundary has already answered 401 (no session) or 403 (`'admin'` without the route's `permission`). |
| `module` | A module id gates the route behind that module's switch (403 `MODULE_DISABLED`); `null` is a core route. Required under `/api/<module>/`; a route elsewhere that touches a module (`POST /api/settings/clear-mail-accounts`) declares it too. |
| `restoreSection` | The recovery section whose running restore makes the route read-only (409 `RESTORE_IN_PROGRESS`); `'*'` refuses during any restore. Required on `POST`/`PUT`/`DELETE` outside `/api/backup/` and `/api/auth/`; an explicit `null` states that the route writes nothing a restore replaces. Every section with tables must have at least one write route. |
| `body` | `limit` in bytes (default 16 KiB, `DEFAULT_BODY_LIMIT`) and `kind`: `'json'` (default), `'backup-upload'` (spooled to a file when the content type is an archive), `'upload'` (the raw body of any type, spooled to a private file under `UPLOAD_SPOOL_ROOT`, default `/app/uploads/spool`; the handler receives `{ path, size, contentType, mediaType }`, an empty body is refused with `UPLOAD_EMPTY`, and the file is removed when the handler returns, throws or the client disconnects) or `'none'` (not read). |
| `permission` | Required on an `'admin'` route, refused elsewhere: what the caller's role must grant (`security/permissions.ts`). Administration is checked per permission, never by role name; which role has which permission is in [Admin Endpoints](AUTH_ADMIN_SETTINGS.md#admin-endpoints). |
| `csrf` | `'token'` (default: cookie/header pair), `'background-header'` (the service worker's `X-Background-Sync: 1` also passes) or `'none'` (public routes only; the list is under [CSRF protection](AUTH_ADMIN_SETTINGS.md#csrf-protection)). The bearer-without-cookie rule is global. |
| `response` | `'json'` (default), `'stream'`: the handler writes and owns the response and returns nothing; a refusal before that is an ordinary JSON error. `GET /api/events` and `GET /api/notifications/android/stream`. Or `'upgrade'`, GET only: the only routes a WebSocket handshake reaches ([Call media sockets](#call-media-sockets)). |
| `destructive` | F13: the data-safety policies (the `policy` entries of `settings-registry.ts`) of what the route removes or resets, each for every request or only when named query parameters have given values (`routePolicies()` resolves them for a request). Removing a mail account names `accounts.remove`, plus `accounts.reset` with `purge=true`; a calendar account `accounts.remove`; Settings → Delete data `data.clear` (clearing calendar or mail also `accounts.remove`, mail also `accounts.reset`); deleting one's own account `account.delete`; deleting backups `backup.delete`; deleting a mail folder at the provider as well (`server=1` or `true`, the values the route reads, from one constant) `mail.provider_delete`; deleting contacts, a contact's photo, events, tasks, a local calendar or a recording for good, and messages in a Download account's Trash (`permanent=true`), `bin.delete`. Only on `POST`/`PUT`/`DELETE` of `'user'` routes: an administrator acts on a person's data through the admin path, which a person's policy never stops. |
| `gates` | The exemptions from the compliance gates, the app lock and required two-factor authentication. `'exempt'` keeps a signed-in route open to a device that falls short of the app lock the person's policies require and to a person whose two-factor grace has ended; `'background-sync'` does so only for requests with `X-Background-Sync: 1` (the Android app's contacts sync). Every other signed-in route is refused with 403 `APP_LOCK_REQUIRED` while the device is short (a module's route while its module or the whole app is required, a route of no module while anything is) and with 403 `TWO_FACTOR_REQUIRED` after the grace. The exempt routes are pinned with their reasons in `routes-policy.test.cts` ([App lock](APP_LOCK.md#required-by-the-administrator)). |
| `appLockModules` | Further modules whose data the route shows or changes, locked like its own (`GET`/`PUT /api/mail/accounts/:id/calendar` count as Calendar). |
| `requires` | F13: the policies of the other actions a policy can forbid, declared the same way: adding a mail or calendar account (`accounts.add`), creating a backup (`backup.create`), importing or restoring one (`backup.restore`). A rule that depends on the body (a mail mode, the provider-delete switch of a new or changed mail account, turning a linked calendar on or off) cannot be declared on the spec; its service checks it with the same function. |

`routes/index.ts` merges the files with `mergeRouteTables()` (a duplicate key
throws) and runs `assertRouteTable()` at startup and in `routes-policy.test.cts`:
every `/api/admin/` key is `'admin'`, every module key names its module, every
mutating key states its restore section, every section has a write route, and
every declared policy can refuse an action, and every key resolves through the
matcher. `routes-policy.test.cts` also walks the production table through the
real boundary: 401 for every non-public route without a session, 403 for every
admin route as a plain user; and it keeps every route that removes data either
declared `destructive` or on a short list with the reason it is not (a move to
Trash or the bin, ordinary editing, the admin path).
`policies-mysql-integration.test.cts` walks every declared policy with that
policy forbidden for the installation: 403 `POLICY_FORBIDS` for the owner,
another user and an administrator, and no table changed.

Route files not yet declared with specs (`calendar`, `recordings`, and the
six mail files `routes/mail.ts` combines: `mail-folders`, `mail-accounts`,
`mail-drafts`, `mail-messages`, `mail-operations`, `mail-sync`) export plain handlers that `routes/legacy-spec.ts`
wraps with the derived policy (public keys, body limits, `getModuleForPath`,
a restore-section prefix table, the background-header keys, and the
data-safety policies in `POLICIES_BY_ROUTE`). To add a route, declare it in its
feature file with `defineRoutes()`; the invariants refuse a missing module,
restore section or admin level at startup.

Every request passes through `handleRequest`, in this order:

1. Resolve the method and path to a route key and `req.params` through the
   compiled route matcher.
2. Apply CORS using `ALLOWED_ORIGINS`; if unset, only same-host origins are
   accepted. Handle `OPTIONS` preflight, refuse a foreign origin (403), then
   answer 404 when no route matched.
3. Verify auth from the session cookie or bearer token; the accepted credential
   is recorded on the request. 401 unless the spec is `'public'`.
4. Validate CSRF for authenticated state-changing requests according to
   `spec.csrf` (see [Auth](AUTH_ADMIN_SETTINGS.md#csrf-protection)).
5. Refuse an `'admin'` route to a caller whose role lacks its `permission` (403).
6. Module gate (`spec.module`, 403), then the backup kill switch
   (`DISABLED_BACKUP_ROUTES`, 503), then the restore gate (`spec.restoreSection`,
   409), then the data-safety policies the route declares (`destructive` and
   `requires`, resolved by `services/settings.ts`; 403 `POLICY_FORBIDS` with
   `details: { policy, reason }` and the plain reason as `error`), then the
   app lock gate (`spec.gates`, `spec.appLockModules`; 403
   `APP_LOCK_REQUIRED` with `details: { required, max_background, reason }`,
   administrators included), then the two-factor gate (`spec.gates`; 403
   `TWO_FACTOR_REQUIRED` once the person's grace has ended). A disabled
   module, a forbidding policy, a device short of the required lock or a
   missing required second factor therefore answers before a body is
   looked at.
7. Enforce `spec.body.limit` (413) and parse: chunked JSON with a UTF-8
   decoder (malformed JSON is 400), a backup upload spooled to a file, or no
   body for `kind: 'none'`.
8. Dispatch to the handler.
9. Serialize JSON, raw downloads, stream downloads, redirects or HTML; a
   `'stream'` route that has written its head is left alone.
   A JSON result with `__etag` is sent with that `ETag` and without the
   field, or answered 304 without a body when `If-None-Match` matches; only
   the offline snapshot uses it ([Offline reading](OFFLINE.md#save-this-device-for-offline-use)).

JSON API responses use `Cache-Control: no-store`. Authenticated mail attachments,
recordings and backup archives reuse the file-stream response contract, including
byte ranges. Client disconnects destroy the corresponding stream.
Request URL parsing is inside the outer error boundary. Malformed Host headers
or request targets return HTTP 400 without terminating the API.

### Error contract

An error response is `{ error, code?, status }`: `error` is the text a client
may show, `code` (when present) is the stable value a client branches on, and
`status` repeats the HTTP status. `api/src/http/errors.ts` defines `ApiError`
(`status`, `code`, optional `details`) with the constructors `badRequest`,
`unauthorized`, `forbidden`, `notFound` and `conflict`, and `clientError(error,
fallback)`, the one mapping rule: an error carrying a 4xx status (an `ApiError`
or a plain `Error` with a `status`) answers with that status, its message and
its code; anything else answers 500 with the fallback text. The boundary applies
the rule to every error a route lets through (fallback `Internal Server Error`,
logged with the method and route key but never the request body), and route
catch blocks apply it with their own fallback (`Failed to update event`), so a
database driver's or file system's message never reaches the browser.

Every response carries `X-Request-Id`, and a 5xx body adds `requestId`. The id
is on every line `api/src/log.ts` writes while that request runs (an
`AsyncLocalStorage` context set in `handleRequest`), so a reported failure can
be found in the log. `log.debug/info/warn/error(area, message, …)` writes
`[AREA] message key=value` text, or one JSON object per line with
`LOG_FORMAT=json`. `no-console` keeps new API code on the logger; the files that
still call `console` are listed in `eslint.boundaries.js` and only shrink.
The same context carries the request's origin once `admit` knows the
session: the person, the resolved address, the session's device, the user
agent and the source (`web`, or `android` for the app's user agent).
`recordAudit` and `recordActivity` read it, so a security or Activity entry
names where its change came from without the route passing it; work that
names its own source (sync, a job) takes nothing from it, as a job started
inside a request inherits the request's context.

The server process (`startFileLog`, from `server.ts` only) also writes every
line as JSON to a file a day in `/app/uploads/logs/` (`LOG_DIR`), with the
line's `section` and `provider` derived from its area and the request's
person; console warnings and errors of older code are copied in as area
`CONSOLE`. Writes are synchronous and a failing write turns the file off,
never a request. `log.debug` writes only while Debug is on, until a time
`app-log.ts` sets from the `logs` installation setting or `LOG_LEVEL=debug`
at start. The files are kept 14 days, are outside every backup root, and are
read and filtered by `app-log.ts` for Admin › Logs ([Security and
logs](SECURITY_AND_LOGS.md#the-app-log)).
`api/src/http/server-timing.ts` adds `Server-Timing: db;dur=…, dbn;desc=…,
total;dur=…` (time up to the response head) to signed-in responses and logs
`[TIMING]` lines for slow requests and a delayed event loop.

## Live Status Events

`GET /api/events` is a Server-Sent Events stream (`text/event-stream`) that
replaces most status polling in the browser. It passes the normal request
boundary: the session must be valid (401 otherwise), a foreign `Origin` is
refused (403), and as a GET it needs no CSRF token. The stream belongs to one
user and one session.

- **Bus.** `api/src/services/server-events.ts` holds an in-process bus; the
  Android notification stream (`android-push.ts`) is a second bus of the same
  kind. Producers publish and session changes close streams through
  `api/src/services/realtime.ts`, which fronts both: signing out, a password or
  two-factor change and deactivation end the user's streams on both channels.
  UniHub runs exactly one API process, so every event published by the mail
  workers reaches every stream. A second API replica would not share events (or the
  existing in-process mail and backup locks); see Operational Notes.
- **Owner scoping.** Events are published for a user id taken from the row that
  changed (`mail_engine_jobs.user_id`, `mail_writebacks.user_id`) and are written
  only to that user's streams. Events of a disabled module are withheld per
  stream; the module set is read at connect, on `PUT /api/modules` and at every
  heartbeat.
- **Content.** Events carry ids, states and counters only: never message
  content, subjects, addresses, folder names or provider error text. The
  browser refetches the real data through the ordinary owner-scoped routes.
- **Event types.** `ready` (`{v}`), `mail.job` (`{accountId, jobId, kind, state,
  phase, processed, total}`; states `queued`, `running`, `idle`, `error`,
  `cancelled`, `paused`), `mail.operation` (`{accountId, operationIds, state}`;
  writeback states such as `accepted`, `queued`, `confirmed`, `needs_attention`,
  or `null` for a coalesced mix), `mail.changed` (`{accountId, reason}`; reasons
  `import`, `flags`, `folders`, `content` (fetched bodies, and Sync policy
  removals/merges by the local `prune` job), `operation`, `local`) and `end`
  (`{reason}`: `signed_out`, `session_ended` or `shutdown`). `accountId` may be
  `null` when a change spans accounts. Calendar adds `calendar.changed`
  (`{accountId, reason}`; reasons `sync`, `status`, `local`) and
  `calendar.shares` (`{}`: a calendar shared with the person changed), Contacts
  `contacts.books` (`{}`: a shared address book changed). Chat adds `chat.changed`
  (`{conversation_id}`), `chat.presence` (`{user_id, online}`), `chat.call`
  (`{call_id}`) and `chat.device` (`{chat_device_id}`)
  ([Chat](CHAT.md#live-hints)).
- **No WebSocket for hints.** Everything the server pushes is a hint on this
  stream; everything a client sends, chat messages and a call's signals
  included, is an ordinary request (the one WebSocket carries a call's sound,
  below): a device posts a signal and the other end fetches it
  after the hint `chat.call`. Chat's presence is the browser stream itself: a
  person is online while a page of theirs on a device that joined Chat holds
  one (`realtime.isPresent`); the Android app's notification stream does not
  count.
- **Rate.** Each event type is throttled to one per second per account; the last
  event of a burst is always delivered when the interval ends.
- **Lifetime.** The stream starts with a `retry:` hint and a `ready` event and
  sends a `: ping` comment every 25 seconds. Each heartbeat re-checks the session
  with the same lookup as `verifyToken`, so a revoked, expired or deactivated
  session ends at the latest one heartbeat later. Sign-out, password changes,
  2FA disable (other sessions), and admin password reset, deactivation or
  deletion end the affected streams at once. A stream is closed when the client
  disconnects or stops reading (more than 256 KiB buffered).
- **Limits.** At most 5 streams per user and 200 in total; further requests get
  429 or 503 with `Retry-After: 60`.
- **Shutdown.** On SIGTERM/SIGINT (the supervisor's stop path, including the
  IPC disconnect of the unprivileged API) the API sends `end` with reason
  `shutdown`, closes every stream and stops accepting connections, then drains
  (`api/src/services/shutdown.ts`, at most 8 s): requests in flight and running
  mail jobs may finish (the scheduler claims nothing more and aborts nothing),
  the process's remaining mail leases end so the next start recovers those jobs
  at once rather than after 30 s, and the database pool closes. Then the signal
  ends the process. Compose allows 15 s (`stop_grace_period`).
- **Proxy.** Nginx proxies `location = /api/events` (and the Android app's
  `/api/notifications/android/stream`) with `proxy_buffering off`, no gzip and a
  one-hour read timeout. The API sends `X-Accel-Buffering: no`, and Nginx passes
  it on (`proxy_pass_header`; it drops `X-Accel-*` headers otherwise) so that an
  Nginx-based reverse proxy in front, such as Nginx Proxy Manager, does not
  buffer the stream either. Without it, such a proxy held back an HTTP/1.1
  stream over TLS (the Android app's connection) until its buffer filled.
  The service worker has no route for `/api/events`, so the browser reads the
  stream from the network directly and nothing is cached.

In the browser, `ServerEventsProvider` (inside `SessionQueryProvider`, so it ends
with the session) opens the stream for an authenticated online session only,
never for an offline profile. It turns events into coalesced TanStack Query
invalidations and defers them while the tab is hidden; a `mail.job` event for
the running job the list already shows patches its phase and counts in the
cache instead. Chat events go to the chat engine, which fetches by itself. See
[Mail sync](MAIL_SYNC.md#status-updates) for the polling fallback.

### Call media sockets

A call's sound through UniHub, when its two devices cannot connect directly
and in every group call, is one WebSocket per end, `GET /api/chat/calls/:id/media`
([Chat](CHAT.md#calls)); `GET /api/chat/calls/check` is the Server page's
probe of the same handshake.

- **Through the request boundary.** The server takes only `Upgrade:
  websocket` as an upgrade (`shouldUpgradeCallback`; any other stays an
  ordinary request). Its `upgrade` event (`handleUpgrade`) builds a
  `ServerResponse` on the socket and runs the same `handleRequest`: route
  matching, origin, session, module `chat`, the app lock gate and, for the
  media route, the joined-device guard. A refusal is an ordinary JSON answer on
  the socket, which then closes; a handshake to a route whose `response` is
  not `'upgrade'` answers 400. Only after its own checks (an end of the
  call, capacity) does the handler answer `101`, with the
  boundary's headers, the renewed session cookie included. The same route
  reached without the upgrade answers `426 CHAT_CALL_MEDIA_UPGRADE`, which is
  how a page tells that a reverse proxy dropped it.
- **Frames.** `api/src/http/websocket.ts` is a small RFC 6455 subset:
  masked, unfragmented binary messages of at most 1,024 bytes, ping, pong
  and close; a declared length over the limit is refused before any payload
  is buffered.
- **Passing on.** `api/src/services/call-media.ts` keeps each call's sockets
  per chat device in this process and sends every message from one end to
  every other end unchanged, never storing or logging it; it reads only a
  group call's sender byte and drops a message that does not carry the
  member's own number. It drops above 60 messages a second (bursts of 120)
  and while more than 8 KiB for each other end wait for a receiver, and
  closes a socket that sent nothing for 60 seconds or did not read for 15.
  At most 200 sockets and 400 forwarded streams, a call of n ends counting
  n × (n − 1) (`503 CHAT_CALL_MEDIA_BUSY`).
- **Lifetime.** Every 25 seconds a ping and a check of the session and the
  call. `realtime.ts` closes a session's sockets with its streams (sign-out,
  a revoked session, deactivation); a member's leave closes theirs and the
  call's end all of them after the transaction; shutdown closes all with 1001.
- **Proxy.** UniHub's Nginx passes `Upgrade` and `Connection` on `/api/`;
  the reverse proxy in front must pass them too
  ([Upgrading](UPGRADING.md#0351-calls-between-networks)).

## Authentication and CSRF

Sessions use:

- `auth-token` HttpOnly cookie containing a JWT
- database-backed `sessions` row for every active token
- `csrf-token` HttpOnly cookie and `X-CSRF-Token` header comparison for writes
- Sliding 21-day sessions (renewed on use, at most daily)

`/api/auth/me` and `/api/start` return the browser's existing CSRF token and issue one only
when it is missing or malformed, so another tab's token stays valid
([Auth](AUTH_ADMIN_SETTINGS.md#csrf-protection)).

Auth and CSRF cookies are marked `Secure` when `NODE_ENV=production`
(`COOKIE_SECURE` in `api/src/config.ts`, the only place that reads it). The
image sets `NODE_ENV=production`, so a deployment gets secure cookies however
the container is started; serve UniHub through HTTPS. Local HTTP development
runs the API without it.

### Download tickets

Whatever fetches a file outside the page (the Android app's Open with, Save
and Share, and Android's download manager for backup archives) gets a download
ticket instead of the session cookie (F9;
`api/src/services/file-tickets.ts`, contract `api/src/contracts/files.ts`).
Chat files are the exception: the server has only their ciphertext, so the
page fetches a chat file with its own session, decrypts it and hands the
plain file to the Android app through the bridge; nothing outside the page
fetches it and no ticket exists for it ([Chat](CHAT.md#files-and-voice-messages)).
Tickets work like this:

- `POST /api/files/tickets` `{ kind, id }` (signed in, CSRF token) answers
  `{ url, expires_at, filename, content_type, size }`. The kind names its
  module and recovery section (`mail-attachment`: Mail; `backup-archive`:
  none); the module must be on, no restore of the section running and the
  record the caller's own. At most 20 unused tickets per session.
- `GET /api/files/tickets/<token>` needs no cookie; its first use must come
  within 60 seconds of issue. Each request checks again that the session is live, the
  user active, the module on, no restore running, the device of the session
  not short of the app lock the person's policies require, and the file the
  user's, then streams it as `attachment` with `nosniff`, a sandbox CSP and
  `no-store`.
- A `mail-attachment` ticket answers once: the row is deleted before the file
  is sent, so a second request, even during the first, gets 410, and no byte
  ranges are served (a resumed request would be a second use).
- A `backup-archive` ticket's first use opens a download grant instead: for
  an hour the same URL fetches that one archive again, with byte ranges, so
  the download manager can resume it. The archive is useless without its
  recovery password, which never travels with the URL.
- A ticket is bound to its user and the session that asked for it (foreign
  key with cascade): signing out or ending the session elsewhere removes its
  tickets and ends a grant.
- The table keeps an HMAC-SHA-256 of each token under a key derived (HKDF)
  from `JWT_SECRET`, never the token. It is installation data, never exported
  or restored; expired rows are deleted when tickets are issued.

## Database Initialization

`initDatabase` accepts either:

- `DATABASE_URL`, or
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`

Before launching the API, `docker/start.sh` runs an authenticated `SELECT 1`
through mysql2 using that same configuration. It retries for up to 300 seconds
by default and continues immediately when the database is ready.
`MYSQL_STARTUP_MAX_WAIT_SECONDS` and `MYSQL_STARTUP_CHECK_INTERVAL_SECONDS`
override the budget and retry interval. Application image and Compose health
checks allow 360 seconds for startup, including slow database recovery.

Startup behavior:

1. Refuse missing or placeholder `JWT_SECRET`, `ENCRYPTION_KEY`, and DB password,
   and a `JWT_SECRET` shorter than 32 characters.
2. Create a MariaDB pool with UTC datetime behavior.
3. Retry DB connection while MariaDB starts.
3a. Refuse any server that is not MariaDB 10.11 or later (`database-version.ts`),
    before any schema change. UniHub 0.16.0 and later do not run on MySQL.
3b. Refuse an `ENCRYPTION_KEY` or `BACKUP_MASTER_KEY` shorter than 32 characters
    on a database no start has set up yet; on one set up before, log a warning
    and show it in Server settings, because changing these keys can make
    stored passwords or old backups unreadable.
4. Apply missing ordered upgrades through `schema_migrations`, verifying each before recording completion.
   An empty database is first set up from the 0.16.0 baseline, which also
   creates the first admin from the bootstrap env vars and its default local
   calendar.
5. Check the declared field inventory against the actual schema, then generate
   the Web Push identity if `notification_config` is still empty.

A refusal in steps 1 to 3b is thrown from `initDatabase`; `api/server.ts`
logs it and exits 1, so the container restarts instead of serving nothing.
`database.ts` exports the migration list as `MIGRATIONS` and
`LATEST_MIGRATION_ID`; startup refuses non-increasing ids and an inventory
`introducedIn` beyond the applied schema.

The numbered upgrades in `database.ts` are the only schema path: since 0.19.2
step 15 also owns the notification tables and the mail list indexes, which
earlier releases created outside the upgrade history (at every start and
after listen). No container configuration change is needed for these
application migrations.

A new database is created from the 0.16.0 baseline, which stands for upgrade steps 1 to 11. Later upgrades have ordered IDs and completion records; completed repairs do not repeat. Required migration errors stop startup. A declared field inventory is checked against the actual schema. See [Recovery contracts](DATA_RECOVERY.md).

## Persistent Storage

| Path/table | Contents |
| --- | --- |
| MariaDB | Application metadata and most user data |
| `/app/uploads/attachments` | Email attachments |
| `/app/uploads/mail-raw` | Raw imported email source |
| `/app/uploads/recordings` | Recording audio files and upload temp files |
| `/app/uploads/backups/<userId>` | Generated backups: encrypted `.zip` (0.28 on), `.unihub-backup` (0.27) or unencrypted `.zip` (before) |
| `/app/uploads/backups/restores/<userId>` | Retained restore uploads |
| `/app/uploads/backups/restores/work/<jobId>` | Temporary decrypted ZIP used by an active encrypted restore job |

The Docker Compose file mounts `/app/uploads` as `uploads_data`. The two mail
roots are defined once in `api/src/services/mail-storage.ts`, which also owns
the "path is inside this root or owner directory" checks; the environment
variables `MAIL_ATTACHMENT_UPLOAD_ROOT` and `MAIL_RAW_STORAGE_ROOT` override
them, mainly for tests.

Multi-statement database writes run through `withTransaction` in
`api/src/services/transactions.ts` (also exported from `services/database.ts`
and `mail-engine/repository.ts`): one pooled connection between BEGIN and
COMMIT, rollback and release on a throw, and a bounded retry when InnoDB picks
the transaction as a deadlock victim. The callback receives an `SqlExecutor`
and its return value is the result, so a service can run on a passed-in
connection or open its own. Callbacks only touch the database; provider
commands and file writes stay outside.

Database connections come from three pools on the same database. The main
pool (50, `services/database.ts`) serves requests and background work. A
task holding one of its connections, in a transaction or after
`getConnection()`, passes that connection to every helper it waits for and
never asks the main pool for a second one: mysql2 queues such a request
without a limit, so as many of them as the pool has connections would wait
for each other for ever (the tests refuse it, see docs/DEVELOPMENT.md). Two
small pools are derived from the main one (`services/side-pools.ts`) and
never compete with it. The named-lock pool (18, `services/named-locks.ts`,
see docs/CALENDAR.md) holds GET_LOCK sessions and refuses a lock when it is
full. The control pool (4) serves the work that must reach the database
while its own transaction holds rows that requests may be waiting for with
every main connection: a restore's progress writes and cancellation checks,
an export's cancellation checks during its snapshot read, the shared VAPID
key read, and the worker owner's lock session. Its users run one at a time
each per process, so four connections never make one of them wait. At
shutdown the side pools end with the main pool, after the worker owner has
released its lock.

## Scheduled Jobs

`api/src/services/background-work.ts` holds the periodic work of the API
process. `app.ts` starts it once after the server listens and stops it on
shutdown, before the event streams close. Each timer skips a tick while its
previous run is still going (`services/timers.ts`). These twenty-one run:

| Interval | Job |
| --- | --- |
| 1 second | Re-enqueue due mail writebacks (per-operation backoff) and nudge the durable mail scheduler |
| 5 seconds | End calls nobody ended (`chat-calls.ts`): ringing past 45 seconds (missed), active without a sign of life for 90 seconds (failed); at a start every such call, as failed |
| 15 seconds | Thread mail stored before 0.24 (`mail-thread-backfill.ts`): up to 600 messages or 5 seconds a tick; pauses 5 minutes once nothing is left |
| 15 seconds | Send the scheduled drafts that are due, each at most once (`mail-scheduled-send.ts`); a send claimed 10 minutes ago (2 for a send by hand) without an outcome is settled from its send-once receipt |
| 30 seconds | Bring back snoozed messages whose time has come, each with its notification (`mail-snooze.ts`) |
| 30 seconds | Reconcile due reminders and process durable notification deliveries |
| 30 seconds | The security checks over the last two minutes of security entries (`security-rules.ts`; [Security and logs](SECURITY_AND_LOGS.md#the-security-checks)) |
| 30 seconds | Mail INBOX follow-up per active account (every 5 minutes while its IMAP IDLE session is healthy); folder discovery at most every 5 minutes |
| 1 minute | Calendar accounts whose `next_sync_at` is due |
| 1 minute | Process eligible mail-server deletion queue rows |
| 1 minute | Database pool counts, logged every 15 minutes and every minute while busy |
| 1 minute | The instance backup when its daily time (set by the administrator, else `INSTANCE_BACKUP_TIME`, UTC) has passed without a scheduled run (`instance-backup.ts`); only while it is configured |
| 1 hour | Delete expired sessions, devices unused for 30 days that no session holds, removed chat devices no current group names, ended sign-in attempt budgets, audit entries older than a year and mail request receipts older than 30 days; check the Microsoft 365 secret's expiry |
| 1 hour | Delete superseded finished mail engine jobs (also one minute after start; [Mail sync](MAIL_SYNC.md#one-job-runner)) |
| 1 hour | Delete expired recording upload temp files |
| 1 hour | Erase addresses and device details past the administrator's period, delete networks not seen for that long, findings older than a year, Activity entries past their period and app log files older than 14 days (`security-settings.ts`, `activity.ts`, `app-log.ts`) |
| 1 hour | Delete uploaded restore archives seven days after their upload, except while a restore validates or runs from one (`backup-restore-jobs.ts`) |
| 1 hour | Delete bin items past the person's retention (a merged contact waits at least its 30-day undo window, and nothing goes below the administrator's minimum) and merge records past that window (`bin.ts`); skips a module that is off or being restored |
| 1 hour | Delete contact imports past their 24 hours and their staged files (`contacts-import.ts`); skips people with a running contacts restore or the Contacts module off |
| 1 hour | Chat retention and its 24-hour wait, Welcomes of groups replaced 30 days ago, chat uploads never sent and chats nobody is in (`chat-retention.ts`) |
| 1 day | Delete contact photo files older than an hour that no contact, bin item or merge undo refers to (`contact-photos.ts`), also 10 minutes after a start; skips the same people |

The bin purge and the contact photo sweep above skip their turn while an instance backup copies
files; other file removals queue at its gate until the copy has ended
(`file-removal-gate.ts`, docs/DATA_RECOVERY.md "Instance backup").

It also starts the mail IDLE supervisor (`mail-idle.ts`) after the first mail
pass; the supervisor runs its own 60-second eligibility pass that opens and
closes one read-only INBOX IDLE session per eligible account.

At startup:

- queued/interrupted backup creation jobs are resumed
- interrupted validation jobs return to validation
- interrupted restore jobs return to the restore queue
- incomplete job work directories are removed
- completed uploaded restores finish archive/key cleanup if the process stopped
  after the database commit

Backup creation and restore processing are serialized by in-process workers.
Restore status and options are durable in MariaDB, so browser closure and proxy
timeouts do not terminate work.

## Mail Persistence

Default folders are inserted in one batch without overwriting user display names
or positions. A sync/backfill routing context loads rule precedence and target
folder membership once for that operation.

An imported message stages its raw source and attachments before opening a short
metadata transaction. The transaction marks the message complete, inserts the
attachment and server-deletion rows and releases the "New Email" notification
that the discovery scan held for a new arrival, all together. A failed import
leaves the message queued for a later body job or sets it aside; the folder
coverage discovery committed is not rewound. Existing local read/star/folder changes
survive content repair. Draft replacements follow the same stage/commit/cleanup
ordering. See [Mail Sync](MAIL_SYNC.md) for upgrade and recovery behavior.

## Offline Snapshot Endpoint

`GET /api/offline/snapshot` requires a current authenticated session. One
repeatable-read transaction collects all of that user's contacts, calendar
entries/todos, subtasks, attendees, calendar/account display data, and the latest
100 non-draft email bodies. Deleted rows disappear on the next complete snapshot.

Explicit column projections exclude credentials, provider configuration, sync
tokens, raw-message paths and attachment storage paths. Attachment metadata marks
files unavailable offline. SQL size preflights reject oversized selected sections
before transferring their contents to Node; the final serialized snapshot must
fit 32 MiB. The operation returns a complete snapshot or an error and never writes
a partial server-side snapshot. The client is responsible for atomically
replacing its previous device copy.

The ordinary contacts API returns stable pages with `offset` and `has_more`, using
an ID tie-breaker after favorite/name ordering. The offline snapshot bypasses
that page limit so users with more than 2,000 contacts receive their entire list.

## Backup Architecture (ALPHA)

**ALPHA: account backup, import and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

The canonical backup data remains an uncompressed, stored-entry ZIP built by
`api/src/services/export-jobs.ts` from data assembled in
`api/src/services/backup-export.ts` (through the `backup.ts` facade), with
readable names for mail, recordings and the derived vCard and iCalendar
copies (`backup-readable.ts`).

Since 0.28 that ZIP is wrapped in a standard AES-encrypted ZIP
(`api/src/services/backup-envelope.ts`, WinZip AE-2 with node:crypto) that
other programs open with the recovery password:

- a plain `README.txt` and one encrypted entry, `unihub-backup.zip`
- the recovery password wrapped with the server key in `backup_archive_keys`,
  for automatic unlock on the source server
- the portable mail/calendar credential bundle encrypted with a key derived
  from the recovery password

`api/src/services/backup-container.ts` still reads the `UNIHUBBK1` container
of 0.27 (4 MiB AES-256-GCM chunks, a password- and server-wrapped data key).

Durable state is split across:

| Table | Purpose |
| --- | --- |
| `data_export_jobs` | Backup creation, progress, cancellation, archive metadata |
| `backup_restore_jobs` | Upload, validation, restore, progress, options, results, retention |
| `backup_archive_keys` | Server automatic-unlock key and temporary one-time password ciphertext |

Restore writes files into job-specific directories and restores database rows
inside one transaction. The job is marked completed in that same transaction.
Cancellation before commit rolls back rows and removes files created by the job.

An active restore makes only its selected sections read-only for that user.
Mail restore additionally pauses new mail sync/server-deletion work and waits for
already-running mail operations to finish.

See [Backup and Restore Guide](BACKUP_RESTORE.md).

## Service Worker and PWA

The frontend uses vite-plugin-pwa for an installable shell and a prompted update
flow: a waiting update appears in the attention list (the sidebar and More) with a
Reload action, not as a separate banner. The client overrides the plugin's automatic reload callback: worker
activation is shared, but each tab must explicitly request its own refresh.
Native worker activation/controller events complete the requesting tab's update,
with a bounded timeout and retry if activation fails. Routes load
lazily; Workbox still precaches the offline-capable chunks, so startup savings do
not imply smaller total installation downloads.

The service worker does not handle API requests at all: no route matches `/api/`, so the browser sends them straight to the network and an open request cannot delay a worker update (see `vite.config.ts`).
The custom worker removes obsolete API caches on activation and owns Web Push
display, persistent per-user deduplication and same-origin click navigation.
Mail, calendar and to-do notification links open the referenced item after
owner-scoped loading. The API persists encrypted VAPID identity, session-bound
subscriptions, a transactional notification outbox and indexed reminder
schedules in MariaDB. One job loop processes notifications every 30 seconds:
`notifications.ts` selects due deliveries, revalidates their source and records
outcomes; the transport map in `notification-transports.ts` does the sending
and classifies failures. `webpush` sends to a browser's push service. `android`
(`android-push.ts`, upgrade step 17) makes UniHub the Android app's own push
server: the phone registers RFC 8291 keys as a push subscription with
`transport = 'android'`, holds a Server-Sent Events stream to the API (its own
bus, 45-second heartbeat, session and device checked at every heartbeat), and
acknowledges each encrypted notification; the delivery stays pending until
then and is sent again after two minutes, or as soon as an offline phone
connects. See [Android](ANDROID.md#notifications).

Opt-in offline reading uses a separate versioned IndexedDB snapshot with explicit account/epoch ownership. It contains the latest 100 full emails, all contacts and events, bounded to 32 MiB; it is not an authentication-response cache. Account changes and explicit clearing invalidate pending saves across tabs. See [PWA](PWA.md) and [Offline reading](OFFLINE.md).

## Chat encryption

Chat is end-to-end encrypted with MLS ([Chat](CHAT.md) holds the contract).
As built:

- **The server orders messages per conversation** (a sequence number per
  chat) and checks that a message goes to a group of exactly the valid
  devices of the chat's people. It does not order MLS commits, because a
  group never changes after it is made, and it does not deliver per device:
  every device fetches the conversation's entries after its own cursor.
- **One module everywhere.** OpenMLS is compiled to WebAssembly from a small
  crate (`crypto/chat-mls`) and runs in a worker of the page
  (`src/lib/chat/device.worker.ts`) that also stores the device's state; the
  Android WebView runs the same module. There are no native bindings, and no native code takes part in Chat's encryption.
- **Keys.** MLS state and keys, and the history key, are bytes in the
  module's memory and in the device's IndexedDB store.
- **Files** are encrypted in the page (RFC 8188 `aes128gcm`, a random key
  per file, the key inside the message) and uploaded as one request each;
  the server stores the ciphertext under `chat/` of the uploads volume.
- **Metadata.** The server sees who is in which chat, a group chat's name
  (plain text), who was mentioned in a message (for the notification),
  files' sizes and uploaders, and when; the full list is in
  [Chat](CHAT.md#what-the-server-sees).
- **Calls** between two people are WebRTC between the two devices; UniHub
  encrypts every sound frame itself with keys agreed over X-Wing, inside the
  browser's DTLS-SRTP. The server stores a call's row (and a group
  call's people in `chat_call_members`) and, while it goes on, the signals
  the ends exchange, deleted when it ends. Without a direct connection, and
  always in a group chat's call of up to 8, the page sends the sound,
  encrypted the same way (AES-128-GCM, WebCodecs Opus in a Worker), over the
  call's media socket, which passes each device's
  sound to every other one ([Call media sockets](#call-media-sockets)). In the Android app the page's WebRTC runs in the
  WebView, and Android's call handling (Core-Telecom) rings and holds the
  call ([Android](ANDROID.md#calls)).
- **What it protects** is the same for every client: the Android app loads
  its page from the server, so it protects as the web does, against a read
  of the database, backups, disks and logs, not against a changed server.

## Security Boundaries

Important boundaries in the current code:

- every private feature row is owned by one user: it has a `user_id`, or every path to
  it goes through a parent row that has one (`mail_folder_remote_boxes`,
  `mail_folder_rule_overrides`; `ownership: 'owned_parents'` in
  `backup-catalog.ts`). Routes and services scope queries by the current user
  on the row or on that parent
- resources others can reach (groups, shared address books, calendars and
  their tasks, chat conversations) are decided by the access service
  (`services/access.ts`) through grants and group membership; an organisation's
  or a group's calendar has no owning person
- admin routes require the permission they declare; the role only decides
  which permissions a person has (`security/permissions.ts`)
- delete/deactivate/demote operations protect the last active admin
- mail and CalDAV connections use DNS-checked IPs, block private/special addresses
  unless administrator-allowlisted, and preserve TLS hostname verification
- CalDAV credentials remain on the configured HTTPS origin through discovery
  and redirects
- restore writes are owner-scoped, new IDs are generated and parent links checked
- email HTML is rendered in a sandboxed iframe
- file download/stream routes validate paths stay under expected upload roots
- backup uploads are streamed to owner-only files instead of buffered in memory
- encrypted backups authenticate the ciphertext of their one encrypted entry
  (WinZip AE-2); the plain README and the ZIP comment are not authenticated
- recovery passwords are never stored as plaintext and can be revealed only once
- `JWT_SECRET` is not used for backup encryption
- chat messages, files, archive copies and key backups reach the
  server only as ciphertext; every conversation route asks the access service for the
  conversation and answers 404 to anyone not in it

## Operational Notes

- This is a single-container app design. Do not run multiple app containers
  against the same database without reviewing in-memory locks and rate limits.
  As a safeguard, one API process per database runs the background work (the
  timers, mail IDLE sessions and the durable mail scheduler): it holds the
  MariaDB named lock `unihub:background-work` on a connection it keeps
  (`api/src/services/worker-owner.ts`). Another process logs that it serves
  requests only; mail work it accepts stays queued for the owner. Every process
  checks the lock every 5 s, and each database step of a check ends within
  4 s. An owner that finds the lock no longer its own, or gets no answer,
  stops its background work at once: its timers do nothing more, a start-up
  still running registers nothing more, and running calendar syncs are
  aborted before their next commit (an entry and its events are written in
  one transaction) while the scheduled calendar pass starts no further
  account. A start-up that fails lets the lock go at the next check and
  takes it again like any new owner. A process that gets the lock waits 15 s (three
  checks) and checks again before it starts, so the two never run background
  work at the same time; a fresh start, and an owner taking its lock back
  after a database restart, also begin after those 15 s. Durable mail jobs
  are claimed only by the owner (`isWorkerOwner`). Backup jobs, rate limits and
  live events remain per process.
- Mail and backup workers use in-process execution locks and are not designed
  for multiple app containers. Backup/restore job state itself is durable.
- Live status events (`/api/events`) use an in-process bus: one API process
  serves every stream. Behind several API processes, browsers would miss events
  and fall back to slow polling. A call's two media sockets must reach the
  same process too.
- Use external backups for MariaDB and the uploads volume.
- Download important application backups off-server. A generated backup retained
  in the uploads volume is not protection against loss of that volume.
- Place a TLS-terminating reverse proxy in front of the app for real use.

## Mail modes and display privacy

`mail-account-mode.ts` validates switches and provider identity. The per-account
queue in `mail-account-lock.ts` serializes settings with sync/deletion workers.
The durable engine in `mail-engine/` scans each mapped provider mailbox in bounded
UID windows, reconciles verified current locations and retains absent copies. Original provider identity remains
separate from current bindings and local filing. Its job kinds (`mail-engine/job-kinds.ts`)
and operation states (`mail-engine/operation-states.ts`) are declared once; the
SQL `IN (...)` lists, the "due" predicate and the retry/cancel predicates are
built from those arrays. This assumes the standard single
API process; multiple API replicas require distributed worker coordination.

Migration 3 and the recovery catalog declare mode/current-location fields. Restore
resets operational progress, disables deletion and rejects conflicting mailbox
identities. Offline snapshots include mode and the retained-copy marker, excluding
provider UIDs and credentials. See [mail modes](MAIL_MODES.md).

`email-privacy.ts` builds a display-only sanitized document from inert HTML.
`SafeEmailContent` owns transient consent and a restricted iframe. A stored
draft's HTML passes through the same sanitizer (`sanitizeComposeHtml`) before
it enters the compose editor, the one place where server-supplied HTML becomes
live DOM in the application origin; SVG attachments are drawn from `data:` URLs
so that no sender content is reachable through a same-origin `blob:` URL. A synthetic
Chromium request check is available through
`node scripts/email-privacy-browser-check.mts` when Chromium is installed. It
intercepts image responses and uses no provider account.


## Built-in module boundaries

`module-catalog.ts` lists built-in modules and their corresponding recovery sections.
`module-settings.ts` owns per-user visibility/access/background preferences. The
request handler checks module access before reading a body or serving an attachment;
search, statistics, offline reads and provider workers apply their own relevant
checks. Settings/auth/recovery remain core functions. This is an internal catalog,
not a dynamic plugin or microservice system.

Each user's module order is a separate `module_order` setting. The API returns
modules in that order, and the sidebar, mobile bar and More page follow it. See
[Modules](MODULES.md).
