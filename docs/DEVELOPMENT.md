# Development

For installation of the published image, use the [installation guide](INSTALLATION.md).

## Runtime layout


UniHub runs as two containers in the included Docker Compose setup:

| Container | Image | Purpose |
| --- | --- | --- |
| `unihub` | `ghcr.io/mrksrus/selfhost-unihub:latest` | React frontend served by Nginx plus Node.js API on port 4000 inside the container |
| `unihub-db` | `mariadb:13.1` | MariaDB database (10.11 or later required) |

Request flow:

```text
Browser -> Nginx :80 -> Node.js API :4000 -> MariaDB
                                  -> IMAP/SMTP providers
                                  -> CalDAV servers and ICS feeds (calendar sync)
                                  -> Browser push services
                                  -> /app/uploads volume
```

The API auto-creates and migrates tables on startup. Uploaded files, generated
backups, and retained restore uploads are stored below `/app/uploads`, which is mounted as the `uploads_data`
Docker volume by default.

## Local development

Use Node.js 26 (26.12.1 or later), the container and CI runtime: the Dockerfile pins
the exact release and CI uses the same one. Package manifests require Node 26 or newer.

Install frontend dependencies:

```bash
npm ci
npm run dev
```

The Vite dev server listens on port `8080`. The frontend API base defaults to
`/api`; for separate local frontend/backend development, set `VITE_API_URL` to
the complete API base, such as `http://localhost:4000/api`, and configure
`ALLOWED_ORIGINS` for the frontend origin on the backend.

`UNIHUB_TEST_REMOTE_IMAGE_HOSTS` is for tests only: a comma-separated list
of hosts whose non-public address a message's remote image may be fetched
from (the e2e stack's made-up sender on the provider address); never set it
on an installation.

`UNIHUB_MICROSOFT_ENDPOINTS` is for tests only: a JSON object (`login`,
`graph`, `imapHost`, `imapPort`, `smtpHost`, `smtpPort`) that points the API's
Microsoft 365 requests at a made-up Microsoft. The e2e stack sets it
([e2e, Microsoft 365](../tools/e2e/README.md#microsoft-365)); never set it on an
installation.
`UNIHUB_GOOGLE_ENDPOINTS` does the same for Google (`authorize`, `token`,
`caldav`, `imapHost`, `imapPort`, `smtpHost`, `smtpPort`;
[e2e, Google](../tools/e2e/README.md#google)).
Exchange needs no such variable: the e2e stack's made-up Exchange is typed
as the Exchange address and trusted through `TRUSTED_MAIL_HOSTS` and the
stack's test certificate authority
([e2e, Exchange](../tools/e2e/README.md#exchange)).

Install backend dependencies separately:

```bash
npm --prefix api ci
npm --prefix api start
```

The API source is TypeScript. `npm --prefix api start` compiles first, then starts
`api/dist/server.js`. `npm --prefix api run build` creates the CommonJS runtime
and `npm --prefix api run typecheck` checks source without emitting code.

`tsc` is TypeScript 7 (`typescript` in `api/`, `@typescript/native` in the root).
TypeScript 7 has no compiler API yet, so the root's `typescript` is the npm alias of
`@typescript/typescript6`: ESLint, and a test and a script that call `ts.transpileModule`, use it.

The notification service worker and audio worklet are authored in `workers/`.
`npm run build:workers` emits classic scripts into ignored `.worker-dist/`.
Vite serves those files during development and includes them in production
under the existing `/sw-custom.js` and `/audio-recorder-worklet.js` URLs.
Rebuild workers after editing their source during a running development session.

### Chat's encryption module (Rust)

Chat's MLS module is Rust (`crypto/chat-mls`) built to WebAssembly
([Chat](CHAT.md#mls-and-the-library)). Building it needs:

- Rust 1.100.0 with the `wasm32-unknown-unknown` target. With `rustup`,
  running `rustup toolchain install` in `crypto/chat-mls/` installs both from
  `rust-toolchain.toml`.
- The `wasm-bindgen` command line tool 0.2.130, the version `Cargo.lock`
  pins (it refuses others). `sh scripts/install-wasm-bindgen.sh <folder>`
  downloads the release binary for Linux on x86_64 or aarch64, checks its
  checksum and puts it in that folder; add the folder to `PATH`.

`npm run build:crypto` then runs `cargo build --locked --release --target
wasm32-unknown-unknown` and `wasm-bindgen --target web` into the ignored
`src/lib/chat/mls-module/`, with the machine's paths remapped so every machine
builds the same file. `cargo test --locked` in `crypto/chat-mls/` runs the
crate's own tests. The module is never committed; the image's
`crypto-builder` stage and CI build it from the same pins.

Without it everything else works: `npm run dev`, the frontend build, type
checks, lint, the API tests and vitest (locally, the tests that need the
built module are skipped or use a stand-in; CI requires the module). Chat itself then does not start;
its page says the module was not built.

API tests import `api/dist/` and worker tests read `.worker-dist/`, so run
`npm --prefix api run build` before a direct `node --test` invocation. Npm API
test commands and `scripts/local-db.sh` build automatically. API-only Docker
build stages compile the API; the frontend stage compiles browser workers.

Those commands also load `api/tests/helpers/pool-guard.cts`: while app code
holds a pooled database connection (a transaction, or one taken with
`getConnection()`), asking the same pool for another fails the test file. As
many such tasks as the pool has connections would wait for each other for
ever. Pass the held connection to helpers instead (`executor` parameters);
work that must not run on it uses the control pool
(`services/side-pools.ts`, see docs/ARCHITECTURE.md). The hold counts from
the moment the connection is handed over, for the task that asked for it and
the work it starts afterwards; a task started beside it (`Promise.all`) does
not hold the connection, and a connection a test takes itself does not count.
When the connection reaches the task some other way (a test's own wrapper, an
async function that returns it, `Promise.all`), the hold counts only from the
connection's first statement, a `commit()` or `rollback()` included; a pool
request before that is not caught. `api/tests/pool-guard.test.cts` checks the
guard itself and pins these limits. Add
`--require ./tests/helpers/pool-guard.cts` to a direct `node --test` run from
`api/` to get the same check.

API modules use ES module syntax and compile to CommonJS. A few conventions
keep the compiled modules testable:

- Tests replace functions with `t.mock.method(module, name)`. A call through a
  named import (`import { fn } from './x'`) looks `fn` up on the module at
  call time, so such a mock reaches it. A facade such as `services/mail.ts`
  exports plain values (`export const fn = impl.fn`), not re-exports, because
  `export { fn } from` compiles to a read-only getter that cannot be mocked.
- A module that must load on first use, to break an import cycle or because
  tests swap it in `require.cache`, is required in place and typed:
  `(require('./x') as typeof import('./x')).fn()`. Keep these where they are.
- Route modules export one table of `'METHOD /path'` route specs, declared
  with `defineRoutes()` and `export =`; `routes/index.ts` merges them with
  `mergeRouteTables()` and wraps the files that still export plain handlers
  with `legacyRoutes()` (`routes/legacy-spec.ts`). A key may contain `:name`
  segments; `request-handler.ts` compiles the whole table into a matcher at
  startup and fills `req.params`, so no routing code changes for a new route
  (`api/tests/route-matcher.test.cts` checks every key against a sample path).
  A body limit other than the 16 KiB default is the spec's `body.limit`
  ([Request handling](ARCHITECTURE.md#request-handling)).

The maintenance scripts in `api/scripts/` (build, recovery gate, schema dump,
dev seed, local SQL) are `.cts` files that Node runs directly by stripping
their types, so they are not compiled. They use only erasable TypeScript: load
modules with `require('x') as typeof import('x')`, and API code from
`../dist/src/` typed against `../src/`. `npm --prefix api run typecheck` also
checks them through `api/tsconfig.scripts.json`.

API tests, test helpers and historical fixture generators also use `.cts` and
run directly on Node.js 26, the same way. API modules they load directly from
`../dist/src/` are typed against `../src/`, and `mysql2/promise` uses its own
types, so `api/tsconfig.tests.json` checks those calls against the current API
signatures. Shared test helpers export through `module.exports`, which tsc does
not type in `.cts` files; modules loaded through a helper such as
`createBackupRuntime` are therefore unchecked.
Give typed query results a row type, for example
`pool.execute<RowDataPacket[]>('SELECT ...')`. Where a test deliberately
passes something outside the declared type (a partial database row, a provider
or database double, a malformed request), mark that value with `FixtureValue`
from `api/tests/helpers/test-types.cts`; it is an intentional `any`, so use it
only there. To read one known outcome of a call that returns a union, narrow
with `With<typeof result, 'property'>` instead; to read a whole route module's
results the way TypeScript reads a union of literals, type it as
`RouteTable<typeof import('../src/routes/mail')>`. Because tsc compiles the API
source in the test check, ESLint rather than tsc rejects TypeScript that Node
cannot strip (enums, namespaces, parameter properties, `import =`, `export =`)
in tests; `api/tsconfig.scripts.json` still enforces it for the scripts. ESLint
also rejects value imports and exports in both. Fixture generators are explicit maintenance
tools; ordinary tests never regenerate the frozen backup archives.

The root tools in `scripts/` and the PostCSS configuration use `.mts`; the
ESLint configuration stays `eslint.config.js`, so editors and a plain
`npx eslint` load it without extra flags. `npm run typecheck` checks frontend
code, browser workers, root configuration, root tools, API source, API scripts
and API tests; CI runs it as part of `npm run build`. `npm run lint` runs ESLint, including the
layering rules, and then `scripts/import-graph.mts` (docs/ARCHITECTURE.md,
Layering). Install dependencies for
both packages first; the root mail smoke tool resolves its provider types from
the API's dependencies. `npm run typecheck:frontend` remains usable in the
separate frontend Docker build stage.

The backend requires MariaDB configuration through either `DATABASE_URL` or
`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and
`MYSQL_PASSWORD`. Supply `JWT_SECRET`, `ENCRYPTION_KEY`, and the bootstrap admin
credentials in the backend process environment as well. The Compose `.env`
variable names are mapped by Compose; the standalone API reads its runtime
names directly. Local HTTP development uses non-production cookie settings.
`API_LISTEN_HOST` (unset in the image) makes the API listen on one address
only, for example `127.0.0.1` for a run on a shared host.

`MAIL_ATTACHMENT_UPLOAD_ROOT` and `MAIL_RAW_STORAGE_ROOT` move the mail
attachment and raw-message roots away from `/app/uploads/attachments` and
`/app/uploads/mail-raw`. Tests point them at a temporary directory; a
deployment normally leaves them unset and mounts `/app/uploads`. Every mail,
admin and backup code path reads the roots through
`api/src/services/mail-storage.ts`, so an override applies to writing,
downloading, deleting and measuring files alike. `RECORDINGS_ROOT`,
`DATA_EXPORT_ROOT` and `BACKUP_ARCHIVES_ROOT` do the same for
`/app/uploads/recordings`, `/app/uploads/exports` (Export my data) and
`/app/uploads/backups` (the files personal backups of releases before 0.42
left, until an administrator removes them), and
`CONTACT_PHOTOS_ROOT` for `/app/uploads/contact-photos` (converted contact
photos, one directory per person); user deletion removes files under all of
these roots. `UPLOAD_SPOOL_ROOT` (default `/app/uploads/spool`) holds raw
uploads only while their request runs.

Useful checks:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm --prefix api test
```

The API tests and S/MIME on a local API need the `openssl` command, OpenSSL
3.0 or later, on `PATH`; the image carries its own. The tests make up their
certificates with it.


## Local MariaDB and sample data

`scripts/local-db.sh` runs an on-demand MariaDB 11.8 as your own user from the
official tarball: no system service, no sudo, nothing starts at boot. Install
the tarball once, checking the SHA-256 sum published on
[mariadb.org/download](https://mariadb.org/download/):

```bash
V=11.8.10; T=mariadb-$V-linux-systemd-x86_64.tar.gz
cd ~/Downloads
curl -LO https://downloads.mariadb.org/rest-api/mariadb/$V/$T
curl -s https://downloads.mariadb.org/rest-api/mariadb/$V/$T/checksum/   # shows sha256sum
sha256sum $T                                                            # must match it
mkdir -p ~/.local/opt && tar -xzf $T -C ~/.local/opt
ln -sfn ~/.local/opt/${T%.tar.gz} ~/.local/opt/mariadb-11.8
```

The script sends SQL through the API's `mysql2` driver, the same driver the app
uses, because the tarball's `mariadb` command-line client needs system libraries
some distributions do not ship. Data lives in `~/.local/share/unihub-mariadb` and
generated local passwords in `.private/local-db.env` (ignored by Git).

```bash
npm run db:start     # scripts/local-db.sh start (first run initializes the data dir)
npm run db:dev       # start, build and seed the unihub_dev database, print the API command
npm run test:db      # database integration suite like CI (stops the server again if it started it)
npm run db:stop      # scripts/local-db.sh stop
scripts/local-db.sh sql -e 'SHOW DATABASES'
scripts/local-db.sh dev --reset          # drop all unihub_dev tables and seed again
scripts/local-db.sh migrate-check d.sql  # run the startup upgrades on a dump, compare with a fresh install
scripts/local-db.sh schema-dump          # regenerate docker/mariadb/schema.sql
```

The server's socket and pid file go to `unihub-mariadb-<uid>-<port>` under
`XDG_RUNTIME_DIR`, else `TMPDIR`, else `/tmp`; `UNIHUB_DB_RUN` chooses another
parent directory. A unix socket path holds about 100 bytes, so the script
refuses a deeper one. The database tests write their temporary files to
`unihub-db-tests-<uid>-<port>` in your `TMPDIR` when it is set, otherwise
inside the run directory, so a small `/tmp` stays untouched when `TMPDIR`
points elsewhere.

A new database test starts with `withTestDatabase(t)` from
`api/tests/helpers/test-database.cts`: it refuses a database that is not an
empty `*_test` one, makes it the app's database, migrates it like a fresh
install and drops every table afterwards. `startTestApi(t)` serves the real
request handler on a loopback port; each `client()` keeps its own cookies and
CSRF token, as a browser does. `golden-path-mysql-integration.test.cts` uses
both for one pass through sign-in, sign-up, CSRF, ownership and sign-out.

The app creates and upgrades its own schema at startup. A new database starts
from the frozen 0.16.0 baseline in `api/src/services/database-baseline.ts`;
every schema change is a new numbered migration in `ensureSchema`
(`api/src/services/database.ts`). `docker/mariadb/schema.sql` is
generated, never edited: `schema-dump` runs the startup schema code
(`api/scripts/dump-schema.cts`) on an empty database and writes a sorted
`SHOW CREATE TABLE` dump whose header records the migration it was generated
through. Commit the regenerated file with the migration;
`database-schema-file-mysql-integration.test.cts` fails in CI when it is stale.
`migrate-check` warns and prints a diff when an upgraded old database ends up
different from a fresh install.

`db:dev` runs `api/scripts/seed-dev.cts`, which refuses any database not ending
in `_dev`, builds the schema with the app's own startup code and inserts
deterministic synthetic data: contacts, calendars with events and todos,
four mail accounts (two Sync, one Download, one disconnected) with a few hundred
messages, and mail sync operations in queued, retry, needs-attention and
confirmed states. Re-running it without `--reset` changes nothing. The sample
mail servers use unresolvable `.test` hosts, so any sync attempt fails quickly
without leaving the machine; queued sample operations therefore move to a retry
state once the API runs. Sign in with `admin@example.com` or `alex@example.com`,
both with the password `local-dev-admin-password`.
