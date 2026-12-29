---
id: admin-backups
section: admin
title-admin: Backups und Wiederherstellung
search: Backup, Sicherung, Datensicherung, wiederherstellen, Restore, einspielen, zurückspielen, Notfall, Disaster Recovery, Snapshot, nächtlich, extern lagern, Backup-Schlüssel, Schlüssel verloren, Schlüsselwechsel, Umzug auf neuen Server, migrieren, uhib, Zeitplan, Aufbewahrung
---

## user

Frage deine Administration nach den Backups von UniHub. Für eine Kopie deiner eigenen Daten siehe [Deine Daten exportieren](help:account-export).

## admin

Verwaltung › Backups. Standard ist ein Backup am Tag um 03:30 UTC; die neuesten 14 bleiben. Prüfe unter **Status**, ob Backups eingeschaltet sind und was bei **Letzter Lauf** steht, oder wähle **Jetzt sichern**. Nach einem fehlgeschlagenen Lauf nennt **Letzter Erfolg** den letzten gelungenen.

![Unter „Status“ steht bei „Letzter Lauf“, wann das Backup gelungen ist; oben rechts steht „Jetzt sichern“.](img:admin-backups-status)

**Zuerst den Schlüssel speichern**

1. Wähle **Schlüssel anzeigen…** und gib dein Passwort ein.
2. Wähle **Kopieren** oder **Als Datei speichern** und bewahre den Schlüssel getrennt vom Server auf.
3. Hake **Ich habe den Schlüssel gespeichert.** an.

Ein Schlüssel aus der Serverumgebung wird hier nicht angezeigt; bewahre von ihm eine Kopie auf. Jedes Backup braucht den Schlüssel, mit dem es erstellt wurde. Ohne ihn kann niemand die Datei wiederherstellen.

**Wiederherstellen**

1. Bereite eine neue, leere Installation vor, mit derselben oder einer neueren Version von UniHub und von MariaDB.
2. Kopiere die `.uhib`-Datei in ihren Backup-Ordner.
3. Melde dich mit ihrem ersten Administratorkonto an und wähle **Aus einem Backup wiederherstellen**.
4. Wähle die Datei und gib den **Backup-Schlüssel** und dein Passwort ein. UniHub prüft die ganze Datei, stellt sie wieder her und startet neu.

### So funktioniert es

- Ein Lauf schreibt die Datenbank und die gespeicherten Dateien verschlüsselt nach `/app/uploads/instance-backups` oder nach `INSTANCE_BACKUP_DIR`.
- Im Backup: Personen, Gruppen, Regeln, Einstellungen, Kalender und Aufgaben, Kontakte, Aufnahmen, Chats (weiterhin verschlüsselt), S/MIME-Zertifikate, die Protokolle, E-Mails im Download-Modus und der `ENCRYPTION_KEY` des Servers. Ein Backup ab 0.42 lässt sich deshalb ohne den alten `ENCRYPTION_KEY` wiederherstellen; ein Backup von 0.28 bis 0.41 braucht den alten `ENCRYPTION_KEY` in der neuen Installation, bevor du es wiederherstellst.
- Nicht im Backup: E-Mails im Abgleich-Modus, die noch beim Anbieter liegen, außer **Abgeglichene E-Mails einschließen** ist eingeschaltet; `JWT_SECRET`; der Backup-Schlüssel selbst; die Exporte der Personen; alte persönliche Backups; das App-Protokoll.
- Nach dem ersten Start der Installation erzeugt UniHub einen Schlüssel aus 32 Zufallsbytes und speichert ihn mit `ENCRYPTION_KEY` verschlüsselt. Ist `INSTANCE_BACKUP_KEY` oder `INSTANCE_BACKUP_KEY_FILE` gesetzt, gibt es weder **Schlüssel anzeigen…** noch **Schlüssel ersetzen…**.
- Nach **Schlüssel ersetzen…** tragen frühere Dateien den Vermerk „Braucht den früheren Schlüssel“.
- Ein tägliches Backup, das fehlschlägt oder unterbrochen wird, versucht UniHub nach einer Stunde erneut, bis zu dreimal vor dem Lauf des nächsten Tages. Auch nach Mitternacht zählt ein solcher Lauf noch für den Tag davor.
- **Herunterladen…** fragt nach deinem Passwort und wird im Sicherheitsprotokoll festgehalten. Ein unterbrochener Download lässt sich eine Stunde lang fortsetzen.
- **Zeitplan ändern…** schaltet das tägliche Backup ein oder aus und legt Uhrzeit (UTC) und Anzahl (1 bis 1000) fest. `INSTANCE_BACKUP_TIME` und `INSTANCE_BACKUP_KEEP` ersetzen die Standardwerte nur, bis auf der Seite Werte gespeichert sind.

### Grenzen

- Backup und Wiederherstellung sind experimentell. Bewahre eine unabhängige Kopie auf.
- **Meine Daten exportieren** ist kein Backup: die E-Mails, Kontakte, Kalender und Aufnahmen einer Person in einer passwortgeschützten ZIP-Datei, ohne Chats, ohne das, was andere mit ihr teilen, und ohne Einstellungen. UniHub löscht die Datei nach 7 Tagen und kann sie nicht wieder einlesen.

### Wenn es fehlschlägt

- „Backups sind aus: /app/uploads ist kein eingehängtes Volume, ein Backup ginge also mit dem Container verloren.“: Hänge unter `/app/uploads` ein Volume ein.
- Der Ordner ist nicht beschreibbar: Weise ihn der UID 10001 zu.
- „Backups beginnen, sobald der erste Start dieser Installation abgeschlossen ist; dann wird der Schlüssel erstellt.“: Schließe die Einrichtung beim ersten Start ab.
