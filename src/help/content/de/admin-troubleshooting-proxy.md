---
id: admin-troubleshooting-proxy
section: admin
title-admin: Fehlersuche: der Reverse-Proxy und der Start des Servers
search: Upload schlägt fehl, Datei zu groß, Request Entity Too Large, CORS, Cross-Origin, Bad Gateway, 502, leere Seite, weiße Seite, Download stoppt, Backup-Download schlägt fehl, Benachrichtigungen verspätet, verzögerte Benachrichtigungen, SSE, Server-Sent Events, NPM, Traefik, Caddy, startet nicht, Absturzschleife, Container beendet sich
---

## user

Schlagen Uploads, Downloads oder Anrufe bei allen fehl, sage deiner Administration Bescheid.

## admin

Meldungen und Anzeichen, die vom Reverse-Proxy vor UniHub oder vom Start des Containers kommen.

**In jedem Browser**

- „Die Anfrage ist zu groß für den Server oder Proxy (413).“: die Größenbegrenzung des äußeren Proxys. Chat-Uploads brauchen mindestens 101 MB unter `/api/chat/conversations/<id>/attachments`. Im Tab Advanced von Nginx Proxy Manager zum Beispiel `client_max_body_size 110m;` und `proxy_request_buffering off;`.
- „Der Server hat mit ungültigem JSON geantwortet. Prüfe die API-Protokolle oder die Proxy-Konfiguration.“: Ein Proxy oder eine Fehlerseite steht vor der API.
- `403 Origin not allowed`: `ALLOWED_ORIGINS` enthält nicht die genaue Adresse. Ändere den Wert und erstelle den Container neu.
- „… Öffne UniHub über HTTPS unter einer seiner erlaubten Adressen (ALLOWED_ORIGINS) …“ auf den Seiten Microsoft 365, Google und E-Mail-Versand: Die Seite wurde nicht unter einer erlaubten HTTPS-Adresse geöffnet.
- Ein Anruf endet mit „Der Anruf konnte nicht über UniHub laufen: Der Reverse-Proxy davor lässt keine WebSockets durch. …“: siehe [Anrufe: was Server und Reverse-Proxy brauchen](help:admin-calls).

**Ohne Meldung**

Für Pufferung zeigt UniHub keine eigene Meldung.

- Ein langer Download (ein Backup, ein Export) bricht ab. Downloads laufen über `/api/files/tickets/`. Füge in Nginx Proxy Manager einen Block `location ^~ /api/files/tickets/` mit `proxy_buffering off;`, `proxy_read_timeout 1h;` und `proxy_send_timeout 1h;` hinzu.
- Live-Aktualisierungen oder die Benachrichtigungen der Android-App werden zurückgehalten. `/api/events` und `/api/notifications/android/stream` dürfen nicht gepuffert werden. UniHub sendet `X-Accel-Buffering: no`; ein Nginx-basierter Proxy wie Nginx Proxy Manager beachtet das.

**Beim Start des Containers**

- Der Start bricht mit „Configuration refused:“ und einer Liste ab: Ein Wert der Umgebung ist ungültig.
- Ein geänderter Wert der Umgebung wirkt nicht: Ein bloßer Neustart des Containers übernimmt ihn nicht. Erstelle den Container neu (`docker compose up -d`).
- `/health` antwortet mit 503 und `"database": "unavailable"`: die Datenbank. Siehe [Versionen, Updates und die Health-Adresse](help:admin-updates).
- Der Server antwortet auf jede Anfrage außer `/health` und `/api/version` mit 503 `RESTORE_IN_PROGRESS`: Eine Wiederherstellung läuft. Siehe [Ein Backup wiederherstellen oder auf einen neuen Server umziehen](help:admin-restore).

Was die Seiten der Verwaltung selbst melden: [Fehlersuche: was die Seiten der Verwaltung melden](help:admin-troubleshooting).
