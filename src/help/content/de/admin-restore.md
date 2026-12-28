---
id: admin-restore
section: admin
title-admin: Ein Backup wiederherstellen oder auf einen neuen Server umziehen
search: Notfallwiederherstellung, Disaster Recovery, Restore, zurückspielen, einspielen, neu aufsetzen, neu installieren, migrieren, Migration, neue Hardware, Serverwechsel, Server abgestürzt, Server verloren, Rollback, Downgrade, Update rückgängig, Wiederherstellung fehlgeschlagen, alle abgemeldet, E-Mail pausiert, Chat leer
---

## user

Hat deine Administration UniHub aus einem Backup wiederhergestellt, melde dich neu an und gib deine Chat-Passphrase ein. Verbinde jedes E-Mail-Konto erneut; bei einem Postfach von Microsoft oder Google wählst du **Erneut anmelden**. Chat-Nachrichten, die nach dem Backup geschrieben wurden, sind weg.

## admin

Wiederhergestellt wird in eine neue, leere Installation mit eigenen Volumes; eine laufende Installation lässt sich nicht überschreiben. Ein Umzug auf einen neuen Server ist genau diese Wiederherstellung.

Chat-Nachrichten, die neuer sind als das Backup, gehen verloren, auch auf den Geräten, die sie hatten.

Eine Backup-Datei bringt ihr eigenes Inhaberkonto, ihre Personen und ihre Regeln mit. Stelle nur eine Datei wieder her, der du vertraust.

Die Schritte auf der Seite, mit der `.uhib`-Datei und ihrem Backup-Schlüssel, stehen in [Backups und Wiederherstellung](help:admin-backups).

**Per Befehl**

1. `docker compose up -d unihub-db`
2. `docker compose run --rm --no-deps unihub node /app/api/src/instance-restore.js --file /app/uploads/instance-backups/<file>.uhib --key-file <key file>`
3. `docker compose up -d`

`<key file>` ist die Datei aus **Als Datei speichern** oder eine, in der nur der Schlüssel steht. Der Befehl läuft nur mit `ENCRYPTION_KEY` in seiner Umgebung. Er lehnt eine Datenbank mit Tabellen und einen Speicher mit Dateien ab. `--verify-only` prüft ein Backup mit dem Schlüssel und stellt nichts wieder her.

### So funktioniert es

- Unverändert zurück: Personen, Rollen und der Inhaber, Daten, Gruppen, Freigaben, Chats (weiterhin verschlüsselt), Richtlinien, das Sicherheits- und das Aktivitätsprotokoll, der E-Mail-Versand, die Bezeichnungen der Netzwerke.
- Sitzungen und Geräte werden gelöscht. Alle melden sich neu an, und jeder Browser und jede App tritt dem Chat neu bei, mit der Chat-Passphrase oder einer Bestätigung.
- Jedes E-Mail-Konto ist pausiert, das Löschen auf dem Server ausgeschaltet. Die Person, der es gehört, verbindet es erneut; ein Postfach von Microsoft oder Google nur mit **Erneut anmelden**. Ein erneut verbundenes Konto im Abgleich-Modus lädt die E-Mails herunter, die das Backup ausgelassen hat.
- Geplante Sendungen sind abgebrochen, ihre Entwürfe kommen ohne Planung zurück. Eingereihte Verschiebungen und Änderungen an Markierungen brauchen Aufmerksamkeit. Eingereihte Löschungen beim Anbieter entfallen.
- Einrichtungslinks, Links zum Zurücksetzen und Exporte werden gelöscht. Erstelle einen neuen Einrichtungslink für alle, die noch nicht eingerichtet sind.
- Die Prüfung auf neue Geräte bleibt 7 Tage still.
- Die neue Installation hat ihren eigenen `ENCRYPTION_KEY` und ihr eigenes `JWT_SECRET`. Ein Backup ab 0.42 enthält den alten `ENCRYPTION_KEY`, nicht das alte `JWT_SECRET`. Bei einem Backup von 0.28 bis 0.41 setze vor der Wiederherstellung den alten `ENCRYPTION_KEY` in der neuen Installation.

### Wenn es fehlschlägt

- „Von einem neueren UniHub erstellt; aktualisiere zuerst.“: Die neue Installation braucht dieselbe oder eine neuere Version von UniHub. Das gilt auch für MariaDB: Ein Backup aus MariaDB 13 lässt sich nicht in 11.8 laden.
- „Die Wiederherstellung von <Datei> wurde nicht abgeschlossen: <Grund>. Diese Installation ist wieder leer.“: Beginne neu.
- 503 `RESTORE_IN_PROGRESS` bei jeder Anfrage außer `/health` und `/api/version`: Eine Wiederherstellung läuft.
- Der Container bleibt nach der Wiederherstellung gestoppt: Er hat keine Restart-Policy. Starte ihn.
