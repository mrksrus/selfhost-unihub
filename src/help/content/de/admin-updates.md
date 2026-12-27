---
id: admin-updates
section: admin
title-admin: Versionen, Updates und die Health-Adresse
search: welche Version, Versionsnummer, Über, neues Release, Update verfügbar, Changelog, Release Notes, Auto-Update, Image aktualisieren, Aktualisierung, Sideload, Play Store, Monitoring, Überwachung, Uptime, Healthcheck, Liveness Probe, Statusseite
---

## user

Die Administration aktualisiert UniHub. Erscheint **UniHub-Update bereit**, speichere deine Arbeit und tippe auf **Jetzt aktualisieren**.

## admin

Aktualisiere UniHub, indem du das neue Image ziehst und den Container neu erstellst. Was jede Version verlangt, steht in docs/UPGRADING.md. Das Upgrade der Datenbank läuft beim ersten Start; für den Weg zurück brauchst du ein Backup der Datenbank.

### So funktioniert es

- Keine Webseite zeigt die laufende Serverversion. `GET /api/version` (öffentlich) liefert sie als `server`, neben `minApp`, `android` und `ios`. Verwaltung › Backups nennt die Version jeder Backup-Datei.
- „UniHub-Update bereit“, in der Glocke und im Streifen der Einstellungen, sagt einer Person, dass der Server jetzt eine neuere Seite ausliefert. Ein neues UniHub-Release kündigt es nicht an. **Jetzt aktualisieren** lädt die Seite.
- Die Android-App ist im Image enthalten und wird unter `/downloads/unihub.apk` ausgeliefert (öffentlich). Personen bekommen sie unter Einstellungen › Offline lesen › **Installieren**: [Installation: Web-App und Android-App](help:start-install).
- Die Version der App folgt der des Servers. In der App bietet „Update der Android-App“ die neuere Datei mit **Herunterladen** an; Einstellungen › Offline lesen › **App** bietet sie als **Auf <Version> aktualisieren** an. Die App aktualisiert sich nur auf eine APK, die mit dem Schlüssel der installierten App signiert ist.
- Die iPhone-App liefert der Server nicht aus. Jeder Build steht in den GitHub-Releases des Projekts und wird von einem Computer aus mit Sideloadly installiert. Sie funktioniert nur mit einem Server vollständig, der `ios` meldet, also ab 0.44; mit einem älteren Server arbeitet sie wie ein Browser. Siehe [Die iPhone-App und der Server](help:apps-iphone).
- Jeder Server unterstützt ein Fenster von App-Versionen; `minApp` ist die älteste.
- `GET /health` (öffentlich) antwortet mit 200 `{ "health": "ok", "database": "ok" }`.
- Es antwortet mit 200 `{ "health": "degraded", "database": "busy" }`, solange der Datenbank-Pool voll ist, aber in den letzten 10 Minuten geantwortet hat.
- Sonst antwortet es mit 503 und `"database": "not_initialized"` oder `"unavailable"`. Die Prüfung muss innerhalb von 1,5 Sekunden antworten; Nginx gibt ihr 2.

### Wenn es fehlschlägt

- „Diese App ist zu alt für diesen Server. Installiere die aktuelle App von <Server>.“ in der Android-App: Die App ist älter als `minApp` des Servers.
- Einstellungen › Offline lesen › Installieren bietet nur die Web-App an, und `/api/version` meldet `"android": null`: Das Image wurde mit `--build-arg UNIHUB_ANDROID=0` gebaut, oder `unihub.apk` oder `unihub-android.json` fehlt in `/app/downloads` (`UNIHUB_DOWNLOADS_DIR`) oder ist ungültig.
