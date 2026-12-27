---
id: admin-troubleshooting-proxy
section: admin
title-admin: Troubleshooting: the reverse proxy and the server's start
search: upload fails, file too large, Request Entity Too Large, CORS, cross-origin, bad gateway, 502, blank page, white page, download breaks off, backup download fails, notifications late, delayed notifications, SSE, server-sent events, NPM, Traefik, Caddy, will not start, crash loop, container exits
---

## user

If uploads, downloads or calls fail for everyone, tell your administrator.

## admin

Messages and symptoms that come from the reverse proxy in front of UniHub, or from the container's start.

**In any browser**

- "The request is too large for the server or proxy (413).": the outer proxy's body limit. Chat uploads need at least 101 MB on `/api/chat/conversations/<id>/attachments`. In Nginx Proxy Manager's Advanced tab, for example `client_max_body_size 110m;` and `proxy_request_buffering off;`.
- "The server responded with invalid JSON. Check the API logs or proxy configuration.": a proxy or an error page stands in front of the API.
- `403 Origin not allowed`: `ALLOWED_ORIGINS` does not hold the exact address. Change it and recreate the container.
- "… Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS) …" on the Microsoft 365, Google and Server mail pages: the page was not opened at an allowed HTTPS address.
- A call ends with "The call could not go through UniHub: the reverse proxy in front of it does not pass WebSockets. …": see [Calls: what the server and the reverse proxy need](help:admin-calls).

**Without a message**

UniHub shows no message of its own for buffering.

- A long download (a backup, an export) stops. Downloads go through `/api/files/tickets/`. In Nginx Proxy Manager, add a `location ^~ /api/files/tickets/` block with `proxy_buffering off;`, `proxy_read_timeout 1h;` and `proxy_send_timeout 1h;`.
- Live updates or the Android app's notifications are held back. `/api/events` and `/api/notifications/android/stream` must not be buffered. UniHub sends `X-Accel-Buffering: no`, which an Nginx-based proxy such as Nginx Proxy Manager honours.

**At the container's start**

- The start stops with "Configuration refused:" and a list: an environment value is invalid.
- An edited environment value has no effect: a plain container restart does not apply it. Recreate the container (`docker compose up -d`).
- `/health` answers 503 with `"database": "unavailable"`: the database. See [Versions, updates and the health address](help:admin-updates).
- 503 `RESTORE_IN_PROGRESS` on every request except `/health` and `/api/version`: a restore is running. See [Restore a backup, or move to a new server](help:admin-restore).

What the Admin pages themselves report: [Troubleshooting: what the Admin pages report](help:admin-troubleshooting).
