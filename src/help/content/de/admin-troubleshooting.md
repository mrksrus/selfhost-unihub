---
id: admin-troubleshooting
section: admin
title-admin: Fehlersuche: was die Seiten der Verwaltung melden
search: funktioniert nicht, geht nicht, Problem, kaputt, gelbes Banner, Alarm, Diagnose, beheben, Fehlerbehebung, Troubleshooting, E-Mail-Abgleich hängt, Abgleich hängt bei allen, Push-Benachrichtigungen kommen nicht, VAPID, Uhrzeit falsch, NTP, Platte voll, kein Speicherplatz
---

## user

Zeigt UniHub einen Fehler, den du nicht loswirst, nenne deiner Administration den genauen Wortlaut.

## admin

Der gelbe Streifen oben in der Liste der Verwaltung und die Glocke nennen, was wartet.

- „Backups sind aus: …“ (Glocke, Streifen, Verwaltung › Backups): Der Satz nennt die Ursache, ein Volume oder einen Ordner. Bei „Der Server hat seine Backup-Einstellungen abgelehnt. Sein Protokoll nennt den Grund.“ lies Verwaltung › Protokolle › App-Protokoll mit **Bereich** auf **Backup**. Siehe [Backups und Wiederherstellung](help:admin-backups).
- „Seit mehr als zwei Tagen kein Backup“ (Glocke, Streifen): Das tägliche Backup ist fehlgeschlagen oder nicht gelaufen. **Letzter Lauf** unter Verwaltung › Backups nennt den Grund; der Eintrag verschwindet mit dem nächsten gelungenen Backup. Er steht dort nicht, solange das tägliche Backup ausgeschaltet ist.
- „Backup-Schlüssel speichern“ (Glocke, Streifen): Der erzeugte Schlüssel wurde noch nie angezeigt. Verwaltung › Backups › **Schlüssel anzeigen…**.
- „Sicherheit: <n> Einträge zu prüfen“ (Glocke, Streifen): [Sicherheit: Prüfen, Ereignisse, Netzwerke und Prüfungen](help:admin-security).
- „Reverse-Proxy prüfen“ oder „Jede Anmeldung kommt von einer Adresse“ (Sicherheit › Prüfen): Dem äußeren Proxy wird nicht vertraut; UniHub sieht deshalb für alle dessen Adresse. Siehe [Vertrauenswürdige Proxys: die echte Adresse der Besucher](help:admin-trusted-proxies).
- „Microsoft-365-Anmeldung“ (Glocke, Streifen, Seite Microsoft 365): Der Clientschlüssel läuft ab oder wird abgelehnt. Siehe [Microsoft 365: Clientschlüssel, Test und Entfernen](help:admin-microsoft-365-secret).
- „Anrufe zwischen Netzwerken werden vom Reverse-Proxy blockiert“ (Streifen; Servereinstellungen › Anrufe): Der Reverse-Proxy lässt keine WebSockets durch. Schalte dort die WebSocket-Unterstützung ein: [Anrufe: was Server und Reverse-Proxy brauchen](help:admin-calls). Der Streifen zeigt es erst, nachdem die Servereinstellungen in diesem Browser geöffnet wurden.
- „Relay für Anrufe: entfernt“ (Servereinstellungen › Anrufe): Eine `TURN_`-Variable ist noch gesetzt. Entferne sie und schließe die Ports 3478 und 49160 bis 49200.
- „Die letzte E-Mail wurde nicht gesendet. <Grund>“ (Servereinstellungen, Seite E-Mail-Versand): [E-Mail-Versand: die E-Mails, die UniHub selbst sendet](help:admin-server-mail).
- „<Name>: zu kurz“ (Servereinstellungen): [Servereinstellungen, Speicher und die Umgebung](help:admin-server-settings).

**Was die Seiten der Verwaltung nicht melden**

- Einen fehlgeschlagenen E-Mail- oder Kalenderabgleich einer Person. Er steht in der Glocke dieser Person, zum Beispiel „E-Mail-Abgleich für <Adresse> fehlgeschlagen“. Eine Übersicht für den ganzen Server gibt es nicht: Öffne die Seite der Person › Konten und Daten und das App-Protokoll mit **Bereich** auf **E-Mail** und **Stufe** auf **Fehler und Warnungen**.
- Push. Web Push braucht keine Einrichtung. Blockiert der Browser einer Person Benachrichtigungen, sieht sie „Benachrichtigungen sind auf diesem Gerät blockiert“.
- Die Uhr des Servers. UniHub prüft sie nicht und meldet nichts dazu.
- Eine volle Platte. Nur ein fehlgeschlagener Backup-Lauf nennt sie: „Im Ziel ist kein Speicherplatz mehr.“ unter Verwaltung › Backups.

Meldungen vom Reverse-Proxy oder vom Container: [Fehlersuche: der Reverse-Proxy und der Start des Servers](help:admin-troubleshooting-proxy).
