---
id: calendar-connect-account
section: calendar
title-user: Einen Kalender von Google, Microsoft oder einem anderen Dienst verbinden
title-admin: Kalenderkonten und Abgleich
search: Nextcloud, Office 365, Apple, Kalender verknüpfen, Kalender einbinden, externer Kalender, Arbeitskalender, synchronisieren, Synchronisierung, gleicht nicht ab, aktualisiert nicht, wie oft, aktualisieren, Kalender einer anderen Person
---

## user

**Der Kalender eines E-Mail-Kontos, das du in UniHub hast**

1. Öffne **E-Mail** und tippe auf den Stift neben dem Konto.
2. Tippe unter **Kalender** auf **Kalender verbinden**.

![In den Einstellungen des E-Mail-Kontos der Abschnitt Kalender mit der Schaltfläche Kalender verbinden.](img:calendar-connect-account-mail)

Für Microsoft 365 und Exchange ist das der einzige Weg. Bei Google muss es ein E-Mail-Konto sein, bei dem du dich mit Google angemeldet hast.

**Ein anderer Kalenderdienst, zum Beispiel iCloud oder Fastmail**

1. Öffne **Kalender** und tippe auf **Kalenderkonto hinzufügen**. Auf dem Telefon tippst du zuerst auf **Alle Kalender** oder die Kalenderanzahl unter dem Seitentitel.
2. Wähle unter **Typ** den Eintrag **CalDAV-Server**.

![Im Fenster „Kalenderkonto hinzufügen“ ist in der geöffneten Liste „Typ“ der Eintrag „CalDAV-Server“ ausgewählt.](img:calendar-connect-account-type)

3. Gib **E-Mail** und **Passwort** ein. iCloud, Fastmail und Yahoo verlangen ein App-Passwort statt deines gewohnten.
4. Tippe auf **Verbinden**.

Der Hinweis **Kalender verbunden** erscheint, und die Termine folgen kurz darauf.

Was du in UniHub änderst, ändert sich auch beim Dienst, und umgekehrt. UniHub sieht alle 15 Minuten nach. Soll es sofort nachsehen, tippe neben dem Konto auf **⋯** und wähle **Jetzt abgleichen**.

### Wenn es nicht klappt

- UniHub findet den Kalender nicht: Gib unter **Serveradresse (optional)** die Adresse ein, die dein Dienst dir nennt. In den Einstellungen eines E-Mail-Kontos heißt das Feld **Adresse des Kalenderservers (optional)**.
- Outlook.com oder Gmail mit App-Passwort: Diese lassen sich nicht verbinden. [Abonniere stattdessen einen Kalenderlink](help:calendar-subscribe-import).
- **Kalenderkonto hinzufügen** oder **Kalender verbinden** ist grau: Deine Administration erlaubt es nicht.

Verwandt: [Ein E-Mail-Konto hinzufügen](help:mail-add-account) · [Kalender eines verbundenen Kontos ausschalten oder das Konto entfernen](help:calendar-remove-account) · [Einen Kalender hinzufügen, färben, ausblenden oder löschen](help:calendar-your-calendars)

## admin

Kalender › **Kalenderkonto hinzufügen** (Auf diesem Server, CalDAV-Server, Abonnement) oder E-Mail › Stift des Kontos › E-Mail-Konto bearbeiten › Kalender › **Kalender verbinden** (CalDAV, Google, Microsoft 365, Exchange).

### So funktioniert es

- Arten: lokal; CalDAV, in beide Richtungen (ein Google-Postfach mit Google-Anmeldung nutzt CalDAV mit dem Token von Google); Microsoft 365 (Graph) und Exchange auf eigenem Server (EWS), beide in beide Richtungen und experimentell; ICS-Abonnement, schreibgeschützt.
- Kalender von Microsoft 365 und Exchange werden nur in den Einstellungen des E-Mail-Kontos eingeschaltet und nutzen die Anmeldung des Postfachs.
- Zeitplan: alle 15 Minuten; 30 Minuten nach einem Fehler; 6 Stunden nach einer abgelehnten Anmeldung. **Jetzt abgleichen**, Speichern und Verbinden gleichen sofort ab.
- Zeitraum: 365 Tage zurück, 730 voraus. Ein Serientermin vom Server wird in höchstens 1.000 Termine aufgelöst.
- Ein Objekt wird nur entfernt, wenn der Server mit 404 oder 410 antwortet. Ein fehlgeschlagener Abgleich entfernt nichts. Ein Feed, der plötzlich leer ist, gilt als Fehler (`ICS_FEED_EMPTY`) und behält die Termine.
- Schreibgeschützt: Abonnements, Kalender, die der Server als schreibgeschützt kennzeichnet, Meetings, die anderswo organisiert wurden, archivierte Kalender.
- Ein Konto zu entfernen oder einen Kalender auszuschalten löscht UniHubs Kopien samt dem, was UniHub hinzugefügt hat (Aufgabenstatus, Unteraufgaben). Auf dem Server wird nichts gelöscht.

### Was du festlegen kannst

- Verwaltung › Richtlinien: **E-Mail- und Kalenderkonten hinzufügen** auf Nicht erlaubt macht **Kalenderkonto hinzufügen** und **Kalender verbinden** grau. **Konten entfernen** auf Nicht erlaubt macht **Konto entfernen**, die Kalenderschalter und **Ausschalten** grau.
- Ein selbst betriebener CalDAV-Server braucht HTTPS mit gültigem Zertifikat. Eine private Adresse braucht `TRUSTED_MAIL_HOSTS`.

### Grenzen

- iCloud, Fastmail und Yahoo brauchen ein App-Passwort. Outlook.com hat kein CalDAV: Nimm den veröffentlichten ICS-Link. Gmail mit App-Passwort hat kein CalDAV: Nimm die geheime iCal-Adresse.
- Google: „Kalender, die andere mit dir teilen, erscheinen, sobald du sie unter calendar.google.com/calendar/syncselect anhakst.“

### Wenn es fehlschlägt

- „Abgleich konnte nicht fortgesetzt werden“ / „Ein Microsoft-365-Kalender wird mit der Anmeldung seines Postfachs abgeglichen. Verbinde das Postfach unter E-Mail erneut und schalte dort seinen Kalender ein.“ Exchange: „Gib das Passwort des Postfachs in seinem E-Mail-Konto ein.“
- „Das E-Mail-Konto ist getrennt“: Ein getrenntes E-Mail-Konto pausiert seinen Kalender.
- Eine abgelehnte Anmeldung verlangt ein neues Passwort; ein roher 401 oder 403 wird nie angezeigt.
