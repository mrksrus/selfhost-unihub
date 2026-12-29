# End-to-end tests

A disposable UniHub installation, made-up data and tests that drive it like a
person would: in a browser at desktop and phone sizes, and in the real Android
app in an emulator. Agents use it to prove a feature before the maintainer
sees it (PROJECT-PREFERENCES P-28); CI runs the web tests on the built image
(see [In CI](#in-ci)). It is
development tooling, never shipped. Tests use
[e2e](https://github.com/tester-army/e2e) (Apache-2.0) for the web and
Playwright's Android driver for the app.

## What runs

`./stack.sh up` starts one instance on loopback:

| Part | Address (instance 1) | Notes |
| --- | --- | --- |
| nginx with `docker/nginx/*.conf` | 127.0.0.1:8088 | Alpine's `mime.types`, so headers match the image |
| API (`api/dist/server.js`) | 127.0.0.1:4100 | development cookies (plain HTTP); trusts the test CA |
| MariaDB (`scripts/local-db.sh`) | 127.0.0.1:3311 | database `unihub_dev` with the dev seed |
| GreenMail (IMAP/SMTP) | 127.0.0.1:993 and :465, REST 127.0.0.1:8185 | accepts mail for any address |
| Radicale (CalDAV) | https://127.0.0.1:5232/ | one calendar and one task list per account |
| A made-up Microsoft | https://127.0.0.1/, IMAP :1993, SMTP :587 | [Microsoft 365](#microsoft-365) |
| A made-up Google | https://127.0.0.1/google/, IMAP :2993, SMTP :2587, CalDAV https://127.0.0.1:5233 | [Google](#google) |
| A made-up Exchange | https://127.0.0.1:4443/EWS/Exchange.asmx | [Exchange](#exchange) |

Users (password `local-dev-admin-password`): `admin@example.com` (admin),
`alex@example.com` and `blair@example.com`, enough for owner, grantee and
stranger checks. Each has a connected Sync-mode mail account
`<name>@mail.test` and a CalDAV account with the same login (password
`e2e-provider-password`). Outside correspondents: `sam@example.org`,
`carol@example.org`. The dev seed also gives admin and alex sample contacts,
events, tasks and mail on accounts whose host does not exist.

The providers use a certificate from a local test CA
(`~/.local/state/unihub-e2e-ca`), so connections are verified like real ones.
GreenMail's REST API (`/api/user`, `/api/user/<email>/messages`,
`/api/mail/purge`) shows what was delivered.

`UNIHUB_E2E_INSTANCE=2` (up to 9) runs another instance beside the first, for
example one per agent: ports shift by one, the providers bind 127.0.0.2,
state goes to `~/.local/state/unihub-e2e-2`. `./stack.sh env` prints the
instance's values; the e2e config follows the same variable. Each instance
uses about 1.5 GB of memory.

## Start and stop

```bash
tools/e2e/stack.sh up            # builds the frontend once; --rebuild after frontend changes
tools/e2e/stack.sh status
tools/e2e/stack.sh restart-api   # restart only the API, for restart checks
tools/e2e/stack.sh down          # stop everything when finished
tools/e2e/stack.sh reset         # also delete the database, mail, calendars and uploads
```

The stack needs nginx 1.22 or later, Alpine nginx's `mime.types` (from the
`nginx` package of the Alpine release the image uses), GreenMail standalone
(`com.icegreen:greenmail-standalone` from Maven Central) with Java 17,
Radicale 3.5 (`pip install radicale` in a virtual environment) and the
MariaDB tarball `scripts/local-db.sh` uses. Point to them with
`UNIHUB_E2E_NGINX`, `UNIHUB_E2E_MIME_TYPES`, `UNIHUB_E2E_GREENMAIL_JAR`,
`UNIHUB_E2E_RADICALE` and `JAVA`, in the environment or in
`~/.config/unihub-e2e/tools.env` (sourced by the scripts). Ports 465 and 993
need `net.ipv4.ip_unprivileged_port_start` at or below 465, or root.

## Web tests

```bash
cd tools/e2e && npm ci
npm test                          # every area except real providers (about 22 min here)
npm run test:smoke                # tests tagged smoke, for every change (about 5 min)
npm run test:providers            # real accounts from .private/e2e-providers.env
npx e2e run tests/mail/sending.e2e.ts --target android-app
npx e2e guide                     # the framework's instructions for agents
```

Targets: `desktop` (1440×900), `phone` (412×915, Android Chrome) and
`android-app` (412×915 with the Android shell's user agent, which puts the
page in app mode). Set `PLAYWRIGHT_BROWSERS_PATH` to a Chromium matching the
installed `playwright-core` (for example `../ui-regression/.browsers` after
`npm run browsers` there) and `E2E_TELEMETRY_DISABLED=1`.

Tests sit in `tests/<area>/` and share `tests/support/`: `env.ts` (the
instance's values, the three people, run ids, fixtures, `restartApi`, which
waits for the API to answer again),
`mail.ts` (delivered mail, MIME, sending synthetic mail, IMAP flags and
threading headers), `api.ts` (server-side sessions, settings, drafts),
`caldav.ts` (reading and editing Radicale or a real CalDAV server as another
client), `ui.ts` (compose, sender, folders, attachments) and `providers.ts`.
Tags: `smoke` for the fast subset, `slow` for tests that wait on server
timers, `providers` for real accounts. Signing in counts against the
sign-in limit (10 per account in 10 minutes), so the setup reuses a cached
server session. A test is named after
the behaviour and its tracker row or bug, for example
`[24-12] reply all reaches To and Cc but not the sender`, checks outcomes
(what was delivered, stored or shown) rather than incidental layout, and
creates its own uniquely named data, so tests run in any order on a used
database. No model is configured: tests use locators, not `agent.act`.

## In CI

The `e2e` job of `.github/workflows/docker-image.yml` runs the web tests,
one runner per target (desktop on four: the scheduled-send and snooze files
alone, every other file split in two by turns), against the image under
test: with
`UNIHUB_E2E_IMAGE=<image>`, `stack.sh up` runs that image (its own nginx on
port 80 and its API on 127.0.0.1:4000, production settings and Secure
cookies; `127.0.0.1` is a secure context for the browser) and MariaDB 13.1
with the options of `docker-compose.yml`, both with Docker on the host
network, in place of the local nginx, API and tarball MariaDB. GreenMail,
Radicale, the test CA and both seeds are the same as locally; the API built
from the checkout only seeds the database. `restart-api` restarts the image's
container. This mode runs instance 1 only. Real-provider tests and the
Android app tests below stay local.

Both modes set `TURN_URLS`, a variable of the removed relay for calls, as
an upgraded installation may still have it: Server settings shows the line
that says to remove it.

## Start budget

`tests/display/start-budget.e2e.ts` (phone target) measures a warm start of
Mail, Calendar, ToDo, Contacts and Chat for a person of its own with a mail
account, an event, a task, a contact and a chat. It drives a Playwright
browser with the phone target's settings, since it needs request events and
CDP. Each page is opened until the service worker controls it and its mail
sync is idle, then reloaded with the CPU slowed 4× and watched for ten
seconds. The first screen is the first frame in which the seeded item of the
page's list is visible. The live stream (`/api/events`) is left out, and so are
repeated `/api/mail/sync/status` polls, which only a running sync causes.
The two first-screen counts exclude known background work, such as the
ToDo badge's events request on Calendar, mail writebacks and checks for calls.
These requests still count toward the ten-second request and byte limits.

| Measure | Limit from `start-budget.json` |
| --- | --- |
| Foreground `/api/` requests sent before the first screen | the number +1 |
| Foreground answers that had arrived when the page asked for its list | the number |
| Requests in the first 10 s | the number +2 |
| API bytes (`transferSize`) in the first 10 s | the number +25 % |
| Blocked time (long tasks beyond 50 ms) until the first screen and in 10 s | the number +50 %, at least +50 ms |
| Time to the first screen, and the app's marks (`unihub:start-answered`, `unihub:first-screen`, `unihub:chat-ready`) | printed only |

The report prints the table and every request with its time. The numbers
for the full window and blocked time are the medians of five CI runs. The
foreground counts cover the start and the page's own requests. The answers
before the list take the number of foreground requests sent before it,
and a number is raised where one of the five went past its margin. A change
that makes the start lighter lowers them; one that adds a request to a start
raises its number in the same pull request and says why.

## Section speed

`tests/display/section-speed.e2e.ts` (phone target, its own CI job) measures
what a person waits for: the time until a section shows its content. Its person
has two mail accounts with 3,000 messages (Inbox and five folders, threads, a
few PDFs; appended at GreenMail over IMAP, then synced), 500 contacts in two
books (vCard imports), 800 events of a year with weekly series and 200 tasks in
five lists (API), and three chats of 70 messages (written in Chat), with offline
reading on. The measured page runs on a 50 Mbit/s down, 10 up, 60 ms network
with the CPU slowed 4×.

- **First load** (printed, no limit): the app starts in a new page that holds
  no last view of Calendar, ToDo or Contacts yet, as after signing in; each is
  opened once until it shows, then the page waits 12 s for the last view to be
  written.
- **Cold:** the app starts again in a new page of that browser (its service
  worker, last view, offline copy and chat store kept, nothing in memory) on
  Mail, then each other section is opened from the navigation for the first
  time: the restart of a device that holds the data.
- **Warm return:** after six minutes on More, longer than the app keeps a
  section's data, each section is opened again.

Each measurement is the time from the start or the tap until a known line of
the section (the newest mail, today's event, the first row of ToDo's first
screen, the first contact, the newest chat's last message) is visible, whether
a loading spinner showed before it, the requests started until 2 s after it and
the slowest three. ToDo also reports `lastMs`, the time until its last row
shows. The report prints the three tables and writes `.e2e/section-speed.json`,
which CI keeps as the `unihub-section-speed` artifact. `section-speed.json`
holds the limit in ms per measurement (`todoLast` for ToDo's last row): twice
the CI baseline plus 500 ms, so only a regression fails; a change that makes a
section faster lowers it. A cold start or warm return that misses a limit is
measured once more and the faster times count, since a runner can be slow for a
while. With `warmWithoutLoading` set, the warm return also
fails when Mail, Calendar, ToDo or Contacts showed a loading state before its
content. The limits are for CI runners: the shared development host is several
times slower and passes only with its own.

`tests/support/section-speed.ts` needs only Playwright, so a script can measure
any server with a person's own session:

```js
import { chromium } from 'playwright-core';
import { measureClick, measureStart, shape } from './tests/support/section-speed.ts';
const page = await (await chromium.launchPersistentContext('profile', { viewport: { width: 412, height: 915 } })).newPage();
await shape(page);
console.log(await measureStart(page, 'https://unihub.example.com/', 'A subject in the inbox'));
console.log(await measureClick(page, { name: 'calendar', href: '/calendar', marker: 'An event today' }));
```

`tests/display/kept-view.e2e.ts` (phone) checks the
[last view kept on the device](../../docs/OFFLINE.md#the-last-view-on-the-device):
a reload shows the Mail list while its request is held back, sign-out leaves
no kept record, and the next person signing in sees nothing of the first.

### Server speed

After the phone measurements the same CI job caps the app and MariaDB at
two CPUs each and runs `server-speed.mts` on the same disposable stack.
This runs for release candidates and changes to the API, frontend, schema,
image or checks. The `unihub-section-speed` artifact includes the results
in `server-speed.json`, one set per attempt.

`support/server-speed.sql` adds 50 synthetic people, two mail accounts each,
3,000 messages each for the five busiest, four weeks of hourly mail jobs,
sync state, events, tasks, contacts and chats. Mail accounts are offline:
the loaded run simulates a sync by reading recent flags and updating sync
state across all 100 accounts while ten other signed-in people open lists.
It measures database contention, not IMAP throughput.

The check holds the stack's worker lock across an API restart so periodic
jobs cannot change the seed or add queries. For each section, the median of
five isolated requests gives database calls
from `Server-Timing` and rows examined from MariaDB's statement history.
Samples with a different statement count are discarded, not charged for a
worker's queries. An extra full scan, full join or sort in statements examining
at least 1,000 rows must pass a recheck. For time, 31 rounds per scenario give
the median and p95 of the server's `total` in milliseconds, not network or
browser time. The solo targets are 50–80 ms median and under 200 ms p95.
The initial loaded budgets come from an uncapped local run. Compare them
with the capped CI artifact before tightening them.

Up to 10% over budget passes silently. Above that the job summary flags the
measurement. Above 30%, or for an extra scan or sort, the job repeats once
and fails if the same metric still breaks the limit. To increase a budget,
change that section's number in `tools/e2e/server-speed.json` in the same
PR and explain the extra work with the measured results.

For a local run use a fresh, disposable instance. The check clears MariaDB's
statement history between requests. Outside image mode the local stack has
no CPU caps, so time is report-only. Work still blocks.

```bash
export UNIHUB_E2E_SERVER_SPEED=ON
tools/e2e/stack.sh up
(cd tools/e2e && node server-speed.mts)
tools/e2e/stack.sh down
```

## Android app tests

```bash
tools/e2e/android.sh up           # boot the emulator, build and install the debug app, connect it to the stack
npm run android                   # node --test android/*.test.mjs
tools/e2e/android.sh install      # after Android or web changes
tools/e2e/android.sh down
```

The emulator needs KVM and an AVD (`UNIHUB_E2E_AVD`, default `unihub35`); it
runs on port 5560 (`UNIHUB_E2E_EMULATOR_PORT`) and reaches the stack through
`adb reverse`. A host without `libX11-xcb.so.1` can point
`UNIHUB_E2E_EMULATOR_LIBS` at a folder holding Debian's `libx11-xcb1`.
`support/android.mjs` drives the page inside the app through Playwright's
Android driver (the debug build enables WebView debugging) and Android's own
screens (document picker, permission and system dialogs) through
uiautomator; it answers the "isn't responding" dialogs a slow emulator shows.
`support/people.mjs` sets up the organisation for these tests: the seeded
people's sessions, groups with a manager, a test's own people and rules for
everyone or a group, with a reset before and after each file. The web tests
have the same steps in `tests/organisation/organisation-helpers.ts`.
The stack's nginx also writes `log/nginx-tickets.log`: one line per download
ticket request with the token's first eight characters, the status, Range and
whether a Cookie header came (never its value), so `ticketLog()` can show that
the app fetches tickets without the session.

## iPhone app tests

The `ios-e2e` job of `.github/workflows/ios.yml` runs the flows of
`ios/Tests/UI/E2ETests.swift` in the iPhone simulator against this stack on a
macOS runner; the `screenshots` job (a tag `ios-shots-*`) takes the App
Store's pictures the same way. They need a Mac with Xcode:

- `UNIHUB_E2E_TLS=1`: nginx serves `https://localhost:<port>` with the test
  CA's `web.pem`, valid for less than 825 days, as iOS requires. The simulator
  trusts the CA after `xcrun simctl keychain <udid> add-root-cert <ca.pem>`.
- Homebrew's `nginx` and `mariadb` (`UNIHUB_E2E_NGINX`, `UNIHUB_E2E_MIME_TYPES`
  from Homebrew's nginx, `UNIHUB_DB_HOME=$(brew --prefix mariadb)`), and OpenSSL 3
  first in `PATH`.
- `ios/helper.mjs`, started with the stack's environment, `SIMULATOR_ID` and
  `NODE_EXTRA_CA_CERTS`. It prepares a mailed PDF and a contact for the
  administrator, then does for the tests what the simulator cannot: a Face ID
  match, a look at the App Group folder and at the simulator's contacts
  (`Library/AddressBook/AddressBook.sqlitedb`), the number of pages nginx
  served the app, and Alex writing in Chat from a Chromium of Alex's own.
- Face ID enrolled before the tests (`simctl spawn <udid> notifyutil` with
  `com.apple.BiometricKit.enrollmentChanged`), and contacts access granted
  with `simctl privacy`; notifications cannot be granted, so the test answers
  iOS's question.
- The test runner gets `UNIHUB_E2E_URL` and `UNIHUB_E2E_HELPER` through
  `TEST_RUNNER_`-prefixed variables of `xcodebuild test-without-building`.

## Real providers

`npm run test:providers` connects real accounts (for example Stalwart for
IMAP, SMTP and CalDAV) read from `.private/e2e-providers.env` of this checkout,
or the file `UNIHUB_E2E_PROVIDERS` names (set it for worktrees). The tests skip
when the file or an account block is empty; every value is registered as an
e2e secret, so reports show `<secret:…>`. The stack adds the file's hosts to
`TRUSTED_MAIL_HOSTS`, as an administrator would for a provider that resolves
to a private address. A provider run deletes its screenshots, videos and
trace pages when it ends (a screen of a real account shows its address);
only the report remains. Use test accounts only.

## Microsoft 365

`support/microsoft-fake.mjs` stands in for Microsoft on the providers'
address, with the test CA's certificate: the sign-in page, the token
endpoint and Graph's calendars on port 443, and fronts on IMAP 1993 (TLS) and
SMTP 587 (STARTTLS) that take a token by `XOAUTH2` and log in to GreenMail in
its place. The stack points the API at it with `UNIHUB_MICROSOFT_ENDPOINTS`, a
variable the API reads for tests only. The token endpoint and Graph are the
API tests' fake (`api/tests/helpers/microsoft-fake.cts`): a wrong verifier or
redirect address, a used code and a revoked grant are refused. Anyone who
signs in gets a GreenMail mailbox of that address; one Graph mailbox serves
everyone. Tokens last about two minutes in UniHub's cache, so a revoked
grant shows at the next mail or calendar sync.

`tools/e2e/stack.sh microsoft-check` registers the app as the administrator,
connects a mailbox from a browser without the session (the page that names
the account, the sign-in, the callback), reads a Graph event through the API,
and removes both again. CI runs it in the job "e2e (desktop, snooze)".

`support/microsoft.mjs` has the helpers for tests:

| Helper | Does |
| --- | --- |
| `microsoftApp()` | the client ID and secret to enter on the Server page |
| `routeMicrosoft(browser)` | lets the test browser open the sign-in page (it does not trust the test CA): a field "Email", buttons "Sign in" and "Cancel" |
| `signInAtMicrosoft(authorizeUrl, address, { cancel })` | the same page from Node; returns the callback address |
| `revokeMicrosoft(address)` | ends the person's grant and tokens, as "Sign out everywhere" does |
| `graphCalendar(name, { canEdit })`, `graphEvent(id, start, fields, dates)` | a calendar, an event; a meeting has `attendees` and `isOrganizer: false`, `dates` make a series |
| `graphCalendars()` | every calendar with its events, to see what reached Microsoft |

The registration's redirect address is `http://localhost:<port>`, the only
plain-HTTP origin Microsoft (and UniHub) accept.

## Google

`support/google-fake.mjs` stands in for Google in the made-up Microsoft's
process and at its address: the sign-in page and the token endpoint under
`/google/` on port 443, fronts on IMAP 2993 (TLS) and SMTP 2587 (STARTTLS)
that take a token by `XOAUTH2` (`xoauth2-front.mjs`, as Microsoft's), and
`bearer-front.mjs` on 5233, which takes a token as `Authorization: Bearer`
and passes the request to Radicale as the token's holder. The stack points
the API at them with `UNIHUB_GOOGLE_ENDPOINTS`. The token endpoint is the API
tests' fake (`api/tests/helpers/google-fake.cts`): a wrong verifier or
redirect address, a used code, a revoked grant and a wrong secret are
refused, a renewal brings no new refresh token, and the fronts refuse a
wrong or revoked token. Anyone who signs in gets a GreenMail mailbox and a
Radicale calendar of that address (`collectionUrl(address)` of
`tests/support/caldav.ts` reads it with the provider password). Tokens last
about two minutes in UniHub's cache, as Microsoft's.

`tools/e2e/stack.sh google-check` checks those refusals, then registers the
client as the administrator, connects a mailbox from a browser without the
session, reads a Radicale event through the CalDAV front, and removes both
again. CI runs it in the job "e2e (desktop, snooze)".

`support/google.mjs` has the helpers for tests:

| Helper | Does |
| --- | --- |
| `googleApp()` | the client ID and secret to enter on the Server page |
| `routeGoogle(browser)` | lets the test browser open the sign-in page: a field "Email", buttons "Sign in" and "Cancel" |
| `signInAtGoogle(authorizeUrl, address, { cancel })` | the same page from Node; returns the callback address |
| `revokeGoogle(address)` | ends the person's grant and tokens, as removing UniHub's access in the Google account does |
| `grantGoogleScopes(address, scope)` | the scopes the next consent grants (space-separated), as unticking a permission does; `null` grants all |

## Exchange

`support/ews-fake.mjs` stands in for an Exchange server on the providers'
address, port 4443, with the test CA's certificate and Basic sign-in. The
person types its address; no variable points the API at it. Each mailbox a
test makes is one instance of the API tests' made-up Exchange
(`api/tests/helpers/ews-fake.cts`) behind this front, so it answers and
refuses alike: a write without `SendToNone` (`ErrorInvalidRequest`), an
update with a stale change key (`ErrorIrresolvableConflict`). The front
refuses a wrong password (401 asking for Basic again) and a write to a
colleague's calendar shared to read only (`ErrorAccessDenied`), and answers
500 to an operation or address it does not know. It reads a time without a
zone (an all-day write) only on create and only in UTC, New Zealand Standard
Time and Pacific Standard Time, and fails loudly otherwise. The mailbox's
mail is a GreenMail account of the same address and password, on the
stack's IMAPS and SMTPS.

`tools/e2e/stack.sh exchange-check` checks those refusals, then adds a mail
account on a new mailbox, turns its calendar on with the address and a
colleague's calendar, reads both calendars' events through the API, makes an
event that reaches the made-up Exchange, sees a changed password named at
the next sync, and removes the account. CI runs it in the job "e2e
(desktop, snooze)".

`support/exchange.mjs` has the helpers for tests:

| Helper | Does |
| --- | --- |
| `exchangeAddress` | the EWS address to type |
| `exchangeMailbox(address, password)` | a mailbox at Exchange and on GreenMail; returns the password (a new one unless given) |
| `exchangeEvent(address, start, fields, { folder, dates })` | an event in the own calendar or a shared one (`folder`); `fields` such as `subject`, `allDay`, `meeting`; `dates` make a series |
| `shareExchangeCalendar(address, colleague, { write })` | a colleague's calendar shared with the mailbox, to read only unless `write`; returns its folder (`id`) |
| `changeExchangePassword(address, password)` | the next sign-in with the old password is refused (GreenMail keeps it) |
| `exchangeMailboxState(address)` | the events, those in Deleted Items, and the operations asked, to see what reached Exchange |

## What it cannot prove

- The maintainer's own phone: other keyboards (Samsung, SwiftKey), battery
  and background limits over hours, real notifications through a locked
  phone, biometrics, call audio and headsets.
- Provider quirks beyond the configured real accounts (Gmail, Outlook) and
  the live server's upgrade and data.
- HTTPS-only behaviour such as production cookie flags and HSTS.
- Backup import and restore, whose staging directories are fixed to
  `/app/uploads` (the container smoke test covers them in CI).
