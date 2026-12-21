---
name: unihub-verify
description: Choose and run the UniHub checks a change needs before it is accepted, or the full release contract before a UniHub release, and report what ran, what failed and what could not run.
---

# Verify a UniHub change or release

Work from the candidate commit. Read `docs/agents/verification.md`
and, for a release, `docs/RELEASE_CONTRACT.md`. Use synthetic data and
disposable databases only; never point a check at a live server, database or
uploads.

## A change

Pick checks by what the change touches; run every row that applies.

| Change touches | Run |
| --- | --- |
| Any API code | `npm --prefix api run build`, the focused `node --test api/tests/<file>.test.cts` |
| SQL, migrations, stored data, backup/restore, data inventory | `scripts/local-db.sh test api/tests/<file>-mysql-integration.test.cts`, `npm --prefix api run test:recovery` against an empty `_test` database |
| A new table or file kind | the above; declare it in `data-inventory.ts`, and extend the instance backup drill's seed and comparison when it holds data a restore must bring back |
| Database upgrade steps, stored formats, the instance backup, Export my data | the above; `node scripts/instance-backup-drill.mts --local` and `node scripts/export-check.mts --local` (or `UNIHUB_LOCAL_WITHOUT_SANDBOX=1` without `bwrap`; the export check needs 7-Zip); CI's `upgrade` job (`scripts/upgrade-check.mts`, Docker) upgrades the three previous releases with their data |
| The release checks themselves (`scripts/*.mts`, `.github/workflows/`) | `npm run typecheck:scripts`, `node --test scripts/release-checks.test.mts`, `actionlint` when available; the checks themselves run in CI |
| Auth, sessions, CSRF, request boundary | the auth/request/login-limit tests named in `docs/agents/verification.md`, and `node scripts/pwa-update-check.mts --local` (two tabs, one session) |
| Service worker, `vite.config.ts` PWA settings, update notice, offline | `npm run build`, `node scripts/pwa-update-check.mts --local`, and with `--old <each earlier release in android/support-window.json> --new dist` |
| Frontend UI | `npm run typecheck`, `npm run lint`, focused `npm test -- src/test/<file>.test.tsx`, `npm --prefix tools/ui-regression run verify` (setup in `docs/UI_BASELINES.md`), and relevant acceptance scenarios outside its coverage |
| Email rendering | `node scripts/email-privacy-browser-check.mts` and the safe-email tests |
| `android/`, `src/lib/platform.ts`, `api/src/services/app-version.ts` | `node scripts/android-support-window.mts`; on an emulator `android/scripts/launch-test.sh` and `android/scripts/window-test.sh` (see `docs/ANDROID_COMPATIBILITY.md`) |
| Dockerfile, `docker/`, start-up | `npm --prefix api run test:ci` with a disposable database, then CI (`scripts/container-smoke.sh`, `--image` runs) |
| A user-visible flow (any feature or fix a person can see) | add or extend its test in `tools/e2e/tests/<area>/` and run it on the targets it affects (`tools/e2e/stack.sh up`, then `npx e2e run <file> --target <desktop/phone/android-app>` in `tools/e2e`); sharing and policies with the three seeded users |
| The device boundary (file picker, keyboard, downloads, notifications, contacts sync, app lock) | an `android/` test on the emulator (`tools/e2e/android.sh up`, `npm run android`) |
| Documentation only | links, paths and the diff; no application run |

A `--local` run needs `npm --prefix api run build`, the MariaDB tarball
(`UNIHUB_DB_HOME`, default `~/.local/opt/mariadb-11.8`) and `bwrap`. If a
prerequisite is missing, report the check as not run with the reason; do not
substitute a weaker check silently.

## A release

Run or confirm, for the exact content, every row of the release contract.
Prepare the release in the pull request (version, changelog, support window),
so the pull request's green run of `.github/workflows/docker-image.yml` tests
the released content and the merge and tag only publish that tested image
(the `promote` job). If the merged tree differs from the tested one, the
release run builds and tests it instead and must be green.
Also complete the contract's required acceptance beyond CI, especially actual
Android/server pairings and any cross-version data upgrade/import checks.
These are currently manual gates. Missing evidence blocks release even when
CI is green. Before tagging, run real-phone/provider checks relevant to the
change and label their evidence separately.

The full database suite (`test:ci`) and the whole web end-to-end suite (desktop, phone and android-app targets, against the candidate image) run in CI on the candidate's draft pull request (PROJECT-PREFERENCES P-34); their CI results are the evidence. Locally, run focused database tests, the Android emulator flows (`npm run android` in `tools/e2e`) and `npm run test:providers` when real provider accounts are configured, and attach those results to the pull request; they are local gates.

When the version changes, update `android/support-window.json` first (this
version and the three releases before it), or the Android window check fails.

## Report

For each check: command, where it ran (local, CI run link, emulator, phone),
result, and for failures the first failing assertion. List checks that did not
run and why. Keep source review, local tests, CI, browser, emulator and
real-device results apart. Never turn a missing or skipped check into a pass.
