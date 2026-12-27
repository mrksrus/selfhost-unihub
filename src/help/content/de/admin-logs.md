---
id: admin-logs
section: admin
title-admin: Protokolle: Aktivitätsprotokoll und App-Protokoll
search: Audit-Trail, Audit-Log, Verlauf, wer hat gelöscht, wer hat verschoben, wer hat geändert, Nachverfolgung, Überwachung, Mitarbeiterüberwachung, Betriebsrat, DSGVO, Datenschutz, Logdatei, Fehlerprotokoll, Serverprotokoll, ausführlich, Syslog, Protokolle exportieren, aufzeichnen, Aufzeichnung
---

## user

**Deine Administration zeichnet deine Aktionen auf.** heißt: UniHub hält fest, was du änderst, nie, was du schreibst. Deine eigenen Einträge stehen unter **Einstellungen** › **Sicherheit und Geräte** › **Deine Aktivität**.

## admin

Verwaltung › Protokolle, mit den Tabs **Aktivität** und **App-Protokoll**. Das Sicherheitsprotokoll steht unter Verwaltung › Sicherheit › Ereignisse.

**Das Aktivitätsprotokoll einschalten**

1. Schalte unter **Aktivität** den Schalter **Festhalten, was Personen ändern** ein.
2. Gib **Dein Passwort** ein und wähle **Einschalten**.
3. Wähle unter **Einträge aufbewahren für** 30, 90 (Standard), 180 oder 365 Tage.

Alle bekommen beim nächsten Start einen Hinweis: „Deine Administration zeichnet deine Aktionen auf.“ Er steht auch im Registrierungsformular und in den Einstellungen aller.

**Das App-Protokoll lesen**

Grenze unter **App-Protokoll** die Zeilen ein: mit den Schaltflächen von **Fehler** bis **Alles**, den Listen **Jeder Bereich**, **Jeder Anbieter** und **Alle**, mit **Von** und **Bis** oder **Text in einer Zeile**. **Einen Tag herunterladen** liefert die ganze Datei des Tages. Für mehr Details stelle die **Stufe** des Protokolls selbst auf **Debug**: Dann kommen 24 Stunden lang jede Anfrage und jeder Schritt dazu, danach gilt wieder **Normal**.

![Im App-Protokoll ist die Stufe bis Dienstag um 08:40 Uhr auf „Debug“ gesetzt, darunter steht „Einen Tag herunterladen“.](img:admin-logs-level)

### So funktioniert es

- Das Aktivitätsprotokoll hält fest, was erstellt, verschoben, in den Papierkorb gelegt, gelöscht, gesendet oder geteilt wird und welche Einstellungen sich ändern: von wem, wann und von wo. Es enthält Eintragsnummern und Ordnernamen, nie Betreffzeilen, Nachrichtentexte oder E-Mail-Adressen.
- Kein Protokoll enthält Inhalte, Passwörter, Codes oder Schlüssel. Nicht protokolliert werden das Lesen, Gelesen-Markierungen, Sterne, das automatische Speichern von Entwürfen und eingehende E-Mails.
- Was die Administration an Personen, Gruppen, Richtlinien und Einstellungen und an den Konten und Daten einer Person ändert, sind Sicherheitseinträge, keine Einträge im Aktivitätsprotokoll.
- Das Aktivitätsprotokoll gilt für den ganzen Server und lässt sich nicht je Gruppe einstellen. Schaltest du es aus, bleiben vorhandene Einträge, bis sie das unter **Einträge aufbewahren für** gewählte Alter erreichen.
- Die Administration sieht alle Einträge samt den IP-Adressen, von denen die Anfragen kamen. Jede Person sieht ihre eigenen Einträge unter **Deine Aktivität**. Wer einen geteilten Kalender oder ein geteiltes Adressbuch verwaltet, sieht dessen **Änderungen** ohne IP-Adressen.
- Das App-Protokoll ist, was der Server selbst meldet, samt dem eigenen Fehlertext eines E-Mail- oder Kalenderservers: IDs, Zahlen und Codes. Dateien: `/app/uploads/logs/unihub-YYYY-MM-DD.log` (UTC), 14 Tage aufbewahrt, in keinem Backup.
- `LOG_LEVEL=debug` in der Umgebung (`UNIHUB_LOG_LEVEL` in der `.env` von Compose) startet 24 Stunden lang in Debug.

### Grenzen

- Sicherheits- und Aktivitätseinträge haben keinen Export; das Backup des Servers enthält sie. Der Download eines Tages des App-Protokolls ist ein Sicherheitseintrag.
- **Massenänderungen** unter Verwaltung › Sicherheit › Prüfungen bewirkt nichts, solange das Aktivitätsprotokoll aus ist.
