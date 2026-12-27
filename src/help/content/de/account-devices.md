---
id: account-devices
section: account
title-user: Prüfen, wo du angemeldet bist
title-admin: Geräte und Hinweise auf neue Anmeldungen
search: Sitzungen, aktive Sitzungen, angemeldete Geräte, andere Geräte abmelden, aus der Ferne abmelden, Handy verloren, Laptop gestohlen, altes Handy, Handy verkauft, verdächtige Anmeldung, fremde Anmeldung, unbekanntes Gerät, unbekannter Ort, IP-Adresse, gehackt, jemand anderes, warst du das, Anmeldeverlauf, letzter Login, Sicherheitswarnung, Fremdzugriff, Kontoübernahme
---

## user

**Eine Anmeldung stammt nicht von dir**

1. Öffne **Einstellungen** und wähle **Sicherheit und Geräte**.
2. Suche die Anmeldung unter **Letzte Anmeldungen** und tippe auf **Das war ich nicht**.

![Letzte Anmeldungen, mit „Das war ich nicht“ neben der Anmeldung eines anderen Geräts.](img:account-devices-recent)

3. Tippe auf **Abmelden**.
4. Wähle im Fenster, das sich öffnet, ein neues Passwort.

Das Gerät ist sofort abgemeldet, und deine Administration erfährt davon. Das neue Passwort meldet alle Geräte ab; melde dich also wieder an.

**Ein Gerät, das du verloren hast oder nicht mehr nutzt**

1. Öffne **Einstellungen** und wähle **Sicherheit und Geräte**.
2. Tippe unter **Geräte** neben dem Gerät auf **Abmelden**.
3. Bestätige mit **Abmelden**.

Der Hinweis **Gerät abgemeldet** erscheint. Das Gerät bekommt keine Benachrichtigungen mehr. Seine Offline-Kopie wird entfernt, sobald es UniHub das nächste Mal öffnet.

Kennst du ein Gerät nicht, melde es ab und ändere dann dein Passwort.

Das Abmelden leert auch Chat auf dem Gerät. Nach der nächsten Anmeldung dort fragt Chat nach deiner Chat-Passphrase oder einer Bestätigung.

UniHub kann dich mit **Neue Anmeldung bei deinem Konto** warnen. **Ansehen** führt dich auf diese Seite.

### Wenn es nicht klappt

- Neben einer Anmeldung fehlt **Das war ich nicht**: Es ist dieses Gerät, oder das Gerät ist schon abgemeldet.
- **Kein anderes Gerät ist angemeldet.**: Um dich hier abzumelden, wähle unter deinem Namen **Abmelden**, auf dem Telefon unter **Mehr**.

Verwandt: [Dein Passwort ändern oder ein vergessenes ersetzen](help:account-password) · [Die Zwei-Faktor-Authentifizierung einrichten](help:account-two-factor) · [Chat auf einem neuen Telefon oder in einem neuen Browser nutzen](help:chat-new-device)

## admin

Die Geräte einer Person stehen unter Verwaltung › Personen › die Person; **Alle abmelden** beendet jede ihrer Sitzungen. Von einer neuen Anmeldung erfahren Personen nur, solange die Sicherheitsprüfungen eingeschaltet sind (Verwaltung › Sicherheit).

### So funktioniert es

- Ein Gerät ist ein Browserprofil, eine installierte Web-App oder eine Installation der Android- oder der iPhone-App. Jedes hat eigene Sitzungen, einen eigenen Push-Kanal, eine eigene App-Sperre und eine eigene Offline-Kopie.
- Einstellungen › Sicherheit und Geräte › **Geräte** zeigt zu jedem Gerät die letzte Nutzung, den Tag der Anmeldung, die App-Sperre, die Benachrichtigungen und die Kennzeichen „Dieses Gerät“, „Chat“ oder „Wartet auf Chat“. **Abmelden** meldet das Gerät sofort ab. Seine Offline-Kopie und seine App-Sperre werden entfernt, sobald es UniHub das nächste Mal öffnet. Ein Chat-Gerät verlässt außerdem die Chats der Person. Sein Chat-Speicher wird gelöscht, wie bei jeder beendeten Sitzung; nach der nächsten Anmeldung braucht es wieder die Chat-Passphrase oder eine Bestätigung.
- **Letzte Anmeldungen** führt die letzten 20 Anmeldungen und Fehlversuche auf („Fehlgeschlagene Anmeldung: falsches Passwort“, „Fehlgeschlagene Anmeldung: falscher Zwei-Faktor-Code“, „Zu viele Anmeldeversuche“), mit den Kennzeichen „Neues Gerät“ und „Neues Netzwerk“.
- **Das war ich nicht** meldet das Gerät ab, öffnet **Passwort ändern**, benachrichtigt die Administration („Sicherheit: Eine Anmeldung wurde gemeldet“) und erzeugt unter Verwaltung › Sicherheit › Prüfen die Auffälligkeit **Von der Person gemeldet: „Das war ich nicht“**.
- „Neue Anmeldung bei deinem Konto“ setzt ein neues Gerät voraus, in einem Netzwerk, das für die Person weder bekannt noch als **Erlaubt** markiert ist. Zusätzlich muss eine von zwei Prüfungen zutreffen. **Neues Gerät**: Die Prüfung ist eingeschaltet, das Gerät ist nicht das erste der Person, und in den letzten 7 Tagen wurde kein Server-Backup wiederhergestellt. **Fehlgeschlagene Anmeldungen**: Die Prüfung ist eingeschaltet, und in den 30 Minuten davor gab es 5 oder mehr Fehlversuche. Der Hinweis steht in der Glocke, bis die Person Sicherheit und Geräte öffnet. UniHub bewahrt ihn 7 Tage auf.
- Meldet die Administration Geräte einer Person ab, wird das als `admin.device_removed` oder `admin.devices_ended` protokolliert.
- **Deine Aktivität** erscheint nur, solange das Aktivitätsprotokoll eingeschaltet ist oder alte Einträge bleiben.

### Grenzen

- Sind die Sicherheitsprüfungen aus, wird nichts automatisch als auffällig markiert, und niemand erfährt von einer neuen Anmeldung. **Das war ich nicht** erzeugt weiterhin eine Auffälligkeit unter Verwaltung › Sicherheit › Prüfen.
- **Das war ich nicht** gibt es nur bei einer Anmeldung, deren Gerät noch angemeldet und nicht das gerade benutzte ist.
- Ein Gerät ohne Sitzung, das zuletzt vor mehr als 30 Tagen benutzt wurde, entfernt die stündliche Bereinigung.
