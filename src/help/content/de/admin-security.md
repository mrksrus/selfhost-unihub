---
id: admin-security
section: admin
title-admin: Sicherheit: Prüfen, Ereignisse, Netzwerke und Prüfungen
search: Einbruch, Angriff, Brute Force, Passwort erraten, verdächtige Anmeldung, gehackt, kompromittiertes Konto, IP-Adresse, Allowlist, Whitelist, Blocklist, Blacklist, sperren, Adresse blockieren, fail2ban, VPN, Büronetz, Audit, Ereignisse exportieren, Alarm, Warnung
---

## user

**Neue Anmeldung bei deinem Konto** heißt: Ein Browser oder eine App hat sich zum ersten Mal als du angemeldet. Warst du das nicht, lies [Prüfen, wo du angemeldet bist](help:account-devices).

## admin

Verwaltung › Sicherheit, mit den Tabs **Prüfen**, **Ereignisse**, **Netzwerke** und **Prüfungen**. Anmeldungen aus einem Netzwerk blockierst du am Reverse-Proxy. Die Bezeichnung eines Netzwerks auf dieser Seite blockiert keine Anmeldung.

**Eine Auffälligkeit prüfen**

1. Öffne **Prüfen** und lies die Auffälligkeit unter **Zu prüfen**.
2. Wähle **In Ordnung**, wenn du die Anmeldung kennst. Damit ist das Netzwerk für diese Person bekannt.
3. Wähle sonst **Beenden**, das nur erscheint, wo ein Gerät genannt ist, und bestätige mit deinem Passwort. Das Gerät wird sofort abgemeldet. **Dieses Konto auch deaktivieren** verhindert jede weitere Anmeldung bei dem Konto.

![Das Fenster Diese Anmeldung beenden? mit dem Kästchen Dieses Konto auch deaktivieren und dem Feld Dein Passwort.](img:admin-security-end)

**Deine Netzwerke benennen**

Netzwerke › **Bezeichnung hinzufügen**: Fülle **Name** aus, wähle unter **Anmeldungen aus diesen Netzwerken** entweder **Erlaubt** oder **Auffällig** und trage **Adressen und Bereiche** ein, je einen Eintrag pro Zeile oder als CSV-Datei mit höchstens 2 MB und 20.000 Bereichen. Wähle **Bezeichnung speichern**. Eine Anmeldung aus einem erlaubten Netzwerk wird nie als auffällig markiert, eine aus einem auffälligen immer.

### So funktioniert es

- **Sicherheitsprüfungen** unter **Prüfungen** schaltet alle vier Prüfungen. Standardmäßig sind alle eingeschaltet.
- **Fehlgeschlagene Anmeldungen**: 10 Fehlversuche aus einem Netzwerk in 15 Minuten, 5 bei einem Konto aus 3 oder mehr Netzwerken in einer Stunde, oder eine Anmeldung auf einem neuen Gerät gleich nach mehreren Fehlversuchen.
- **Neues Gerät**: ein Browser oder eine App, die für diese Person noch nie gesehen wurde. Die Person erfährt davon und kann mit „Das war ich nicht“ antworten.
- **Änderungen an Administratorkonten**: Zwei-Faktor-Authentifizierung ausgeschaltet, neue Wiederherstellungscodes, jemand zur Administration hinzugefügt.
- **Massenänderungen**: Eine Person verschiebt 500 oder mehr Einträge in 10 Minuten, löscht sie oder legt sie in den Papierkorb. Die Prüfung braucht das Aktivitätsprotokoll: [Protokolle: Aktivitätsprotokoll und App-Protokoll](help:admin-logs).
- Die Administration bekommt „Sicherheit: …“ für jede Auffälligkeit außer dem neuen Gerät eines Mitglieds.
- **Ereignisse** bewahrt Anmeldungen, abgelehnte Anfragen und Änderungen an Konten und Servereinstellungen ein Jahr auf. Einen Export gibt es nicht.
- **Adressen und Gerätedetails löschen nach**: 30, 90 (Standard), 180 oder 365 Tage. Die Einträge selbst bleiben.
- Ein Netzwerk ist ein /24 bei IPv4 oder ein /64 bei IPv6.

### Wenn es fehlschlägt

- „Reverse-Proxy prüfen“ oder die Auffälligkeit „Jede Anmeldung kommt von einer Adresse“: UniHub sieht deinen Reverse-Proxy anstelle der Besucher. Siehe [Vertrauenswürdige Proxys: die echte Adresse der Besucher](help:admin-trusted-proxies).
