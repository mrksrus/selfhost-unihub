---
id: admin-updates
section: admin
title-admin: Versions, updates and the health address
search: which version, version number, about, new release, update available, changelog, release notes, auto-update, pull image, sideload, Play Store, monitoring, uptime, healthcheck, liveness probe, status page
---

## user

An administrator updates UniHub. When **UniHub update ready** appears, save your work and press **Refresh now**.

## admin

Update UniHub by pulling the new image and recreating the container. docs/UPGRADING.md holds what each version requires. The database upgrade runs at the first start; going back needs a database backup.

### How it works

- No web page shows the running server version. `GET /api/version` (public) returns it as `server`, beside `minApp`, `android` and `ios`. Admin › Backups names the version of each backup file.
- "UniHub update ready", in the bell and the Settings strip, tells a person that the server now serves a newer page. It does not announce a new UniHub release. **Refresh now** loads the page.
- The Android app is built into the image and served at `/downloads/unihub.apk` (public). People get it under Settings › Offline reading › **Install**: [Installing: the web app and the Android app](help:start-install).
- The app's version follows the server's. In the app, "Android app update" offers the newer file with **Download**; Settings › Offline reading › **App** offers it as **Update to <version>**. The app updates only to an APK signed with the installed app's key.
- The iPhone app is not served by the server. Each build is on the project's GitHub releases and is installed from a computer with Sideloadly. It works fully only with a server that announces `ios`, from 0.44 on; with an older server it works as a browser. See [The iPhone app and the server](help:apps-iphone).
- Each server supports a window of app versions; `minApp` is the oldest.
- `GET /health` (public) answers 200 `{ "health": "ok", "database": "ok" }`.
- It answers 200 `{ "health": "degraded", "database": "busy" }` while the database pool is full but answered in the last 10 minutes.
- It answers 503 with `"database": "not_initialized"` or `"unavailable"` otherwise. The probe must answer within 1.5 seconds; Nginx gives it 2.

### When it fails

- "This app is too old for this server. Install the current app from <server>." in the Android app: the app is older than the server's `minApp`.
- Settings › Offline reading › Install offers only the web app, and `/api/version` says `"android": null`: the image was built with `--build-arg UNIHUB_ANDROID=0`, or `unihub.apk` or `unihub-android.json` is missing or invalid in `/app/downloads` (`UNIHUB_DOWNLOADS_DIR`).
