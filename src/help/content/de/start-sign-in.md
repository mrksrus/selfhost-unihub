---
id: start-sign-in
section: start
title-user: Anmelden und abmelden
title-admin: Anmeldung, Sitzungen und Registrierung
search: einloggen, Login, ausloggen, Logout, Log-in, Sitzung, angemeldet bleiben, automatisch abgemeldet, ständig abgemeldet, rausgeflogen, abgelaufen, registrieren, Selbstregistrierung, neues Konto, Konto anlegen, Google-Login, mit Google anmelden, Single Sign-on, SSO, überall abmelden, alle Geräte abmelden, gesperrt, ausgesperrt, komme nicht rein, Anmeldung geht nicht
---

## user

1. Öffne UniHub. Die Anmeldeseite erscheint.
2. Gib deine **E-Mail** und dein **Passwort** ein.
3. Tippe auf **Anmelden**.
4. Fragt UniHub nach einem **Authentifizierungscode**, gib den 6-stelligen Code aus deiner Authenticator-App ein. Tippe dann auf **Prüfen und anmelden**.

UniHub öffnet sich. Ein Browser, in dem du UniHub 3 Wochen lang nicht öffnest, wird abgemeldet. Deine Administration kann eine kürzere Zeit festlegen.

**Abmelden**

Am Computer klickst du unten links auf deinen Namen und wählst **Abmelden**. Auf dem Telefon öffnest du **Mehr** und tippst ganz unten auf **Abmelden**.

![Im Kontomenü neben deinem Namen unten links steht „Abmelden“.](img:start-sign-in-menu)

Das meldet nur dieses Gerät ab. Alle Geräte auf einmal meldest du nur ab, indem du dein Passwort änderst.

Das Abmelden leert auch Chat auf diesem Gerät. Nach der nächsten Anmeldung fragt Chat nach deiner Chat-Passphrase oder einer Bestätigung.

Mit einem Google-Konto kannst du dich bei UniHub nicht anmelden. Du meldest dich mit E-Mail-Adresse und Passwort an.

### Wenn es nicht klappt

- **E-Mail-Adresse oder Passwort ist falsch. Versuche es erneut.**: Prüfe beides. Hat dir deine Administration einen Einrichtungslink geschickt, öffne zuerst diesen Link.
- **Dein Konto ist nicht aktiv. Frage deine Administration.**: Dein neues Konto ist noch nicht aktiviert, oder es wurde deaktiviert. Deine Administration kann es aktivieren.
- **Zu viele Versuche. Versuche es in … Sekunden erneut.**: Warte so lange und melde dich dann noch einmal an.

Verwandt: [Dein Passwort ändern oder ein vergessenes ersetzen](help:account-password) · [Mit einem Einrichtungslink oder Anfangspasswort beginnen](help:start-first-sign-in) · [Prüfen, wo du angemeldet bist](help:account-devices)

## admin

Angemeldet wird mit E-Mail-Adresse und Passwort, dazu mit einem TOTP-Code oder einem unbenutzten Wiederherstellungscode, wenn die Zwei-Faktor-Authentifizierung eingeschaltet ist. Alle Sitzungen einer Person beenden: Verwaltung › Personen › die Person › **Alle abmelden**.

### So funktioniert es

- Eine Anmeldung ist eine Sitzung in der Datenbank. Sie gilt 21 Tage ab der letzten Nutzung und wird höchstens einmal am Tag verlängert. Die Benachrichtigungsverbindung und der Kontaktabgleich der Android-App zählen als Nutzung; solange eines davon eingeschaltet ist, bleibt die App angemeldet.
- Die Regel **Längste Zeit angemeldet** (Keine Grenze, 30 Tage, 14 Tage, 7 Tage oder 1 Tag) zählt ab der Anmeldung und gilt zusätzlich zu den 21 Tagen. Eine bestehende Sitzung, die schon über der Grenze liegt, endet bei ihrer nächsten Anfrage. Die Person liest dann zum Beispiel „Du meldest dich mindestens alle 30 Tage neu an, wie von der Administration festgelegt.“
- Cookies sind HttpOnly. Der Browser speichert kein Passwort.
- **Abmelden** beendet nur die Sitzung dieses Geräts. Aus dem Browser entfernt es die Offline-Kopie, die PIN der App-Sperre, die Nachrichten und den Verlaufsschlüssel des Chats und die Benachrichtigungen des Geräts. Noch nicht hochgeladene Aufnahmen bleiben. Endet eine Sitzung auf andere Weise, wird Chat dort ebenfalls geleert; nach der nächsten Anmeldung fragt Chat nach der Passphrase oder einer Bestätigung.
- Auch ohne Verbindung funktioniert **Abmelden**: Der Browser bleibt abgemeldet, auch nach dem Neuladen, und beendet die Sitzung auf dem Server, sobald UniHub dort mit Verbindung geöffnet ist. In den Apps hören auch Kontakte, Benachrichtigungen und Widgets sofort auf. Bis dahin steht die Sitzung noch unter Geräte.
- „Überall abmelden“ gibt es für eine Person nicht als Schaltfläche. **Passwort ändern** und das Zurücksetzen per E-Mail beenden jede Sitzung, auch die aktuelle. Das Ein- oder Ausschalten der Zwei-Faktor-Authentifizierung beendet alle anderen. Ein einzelnes anderes Gerät: Einstellungen › Sicherheit und Geräte › Geräte › **Abmelden**.
- Zwei Tage bevor eine ungenutzte Sitzung endet, bekommt ein Gerät mit Benachrichtigungen „Benachrichtigungen hören bald auf“. In einem Browser mit eingeschalteten Benachrichtigungen zeigt Einstellungen › Benachrichtigungen „Hier angemeldet bis <Datum, Uhrzeit>. Das Öffnen von UniHub verlängert das.“
- Wer ein Konto erstellen darf: [Registrierungen und Freigabe](help:admin-sign-ups).

### Grenzen

- Kein Single Sign-on und kein „Mit Google anmelden“ für UniHub selbst. Diese Schaltfläche gibt es nur unter E-Mail, um ein Gmail-Postfach zu verbinden.
- 10 Passwortprüfungen pro Konto in 10 Minuten; 60 öffentliche Anfragen pro Minute und Adresse.

### Wenn es fehlschlägt

Der Hinweis lautet „Anmeldung fehlgeschlagen“ (nach dem Passwort) oder „Prüfung fehlgeschlagen“ (nach dem Code), dazu einer dieser Texte:

- „E-Mail-Adresse oder Passwort ist falsch. Versuche es erneut.“: falsche E-Mail-Adresse oder falsches Passwort. Die API antwortet mit dem Code `INVALID_CREDENTIALS`. Denselben Text bekommt eine Person, die mit einem Einrichtungslink hinzugefügt wurde und noch kein Passwort festgelegt hat.
- „Dein Konto ist nicht aktiv. Frage deine Administration.“: Das Konto wartet auf die Freigabe, oder es ist deaktiviert.
- „Zu viele Versuche. Versuche es in <n> Sekunden erneut.“: das Limit oben.
- „Fehler bei der Datenbankverbindung. Versuche es erneut.“: Die API hat die Datenbank nicht erreicht.
- „Ungültiger Authentifizierungscode“: ein falscher Zwei-Faktor-Code, oder dieselben 6 Ziffern ein zweites Mal.
- „UniHub kann deine Anmeldung gerade nicht prüfen. Versuche es gleich noch einmal.“ (503 `SESSION_CHECK_FAILED`), auch während einer Sitzung: Die Sitzungsprüfung hat die Datenbank nicht erreicht. Niemand wird dadurch abgemeldet.
