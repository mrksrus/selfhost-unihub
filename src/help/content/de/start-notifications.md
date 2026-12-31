---
id: start-notifications
section: start
title-user: Benachrichtigungen auf diesem Gerät bekommen
title-admin: Benachrichtigungen
search: Push, Mitteilungen, Meldungen, Hinweiston, Pop-up, Banner, keine Benachrichtigung, kommt nichts an, funktioniert nicht, Ton, Klingelton, Zähler, stumm, stummschalten, lautlos, nicht stören, Ruhemodus, nachts, Nachtruhe, Feierabend, Schlafenszeit, Akkuoptimierung, Energiesparmodus, verspätet, zu spät, Vorschau, Absender verbergen, Privatsphäre, Sperrbildschirm, Standby, Benachrichtigungston
---

## user

Füge UniHub auf dem iPhone oder iPad zuerst in Safari zum Home-Bildschirm hinzu und öffne es von dort. Die iPhone-App hat kein **Test senden**: Sie benachrichtigt nur, solange sie geöffnet ist, und nur bei Chat-Nachrichten und Anrufen.

1. Öffne **Einstellungen** und wähle **Benachrichtigungen**.
2. Tippe neben **Dieses Gerät** auf **Einschalten**.
3. Fragt dein Browser oder Telefon nach, erlaube Benachrichtigungen.
4. Tippe auf **Test senden**.

Der Test kommt gleich an. Wiederhole das auf jedem Gerät, das dich benachrichtigen soll.

Weiter unten auf der Seite, für alle deine Geräte:

- **Neue E-Mails**: Schalte für jedes E-Mail-Konto **Benachrichtigungen** ein oder aus. Unter **Ordner** gilt: Bei **Nur diese Ordner** schaltet ein Haken die Benachrichtigungen ein, bei **Alle Ordner außer** aus. Unter **Was sie zeigt** wählst du, wie viel eine Benachrichtigung verrät.
- **Erinnerungen**: Schalte jeden Kalender ein oder aus. Unter **Was eine Erinnerung zeigt** wählst du, ob sie Titel und Zeit zeigt.

Für den Chat steht **Was eine Benachrichtigung zeigt** unter **Einstellungen** › **Chat**.

Für Stunden ohne E-Mail-Benachrichtigungen schaltest du unter **Neue E-Mails** bei einem Konto die **Ruhezeiten** ein und legst den **Zeitraum** fest. Nimm für Chat, Anrufe und Erinnerungen die Nicht-stören-Einstellung deines Geräts. Einen Ton kannst du nicht wählen.

![Die Ruhezeiten sind von 22:00 bis 07:00 Uhr eingeschaltet.](img:start-notifications-quiet)

Ein Browser, in dem du UniHub 3 Wochen lang nicht öffnest, wird abgemeldet und bekommt keine Benachrichtigungen mehr.

### Wenn es nicht klappt

- **Benachrichtigungen sind blockiert.**: Erlaube sie für UniHub in den Einstellungen deines Browsers oder Geräts. Tippe dann hier auf **Einschalten**.
- Auf dem iPhone oder iPad fehlt **Einschalten** oder **Test senden**: Öffne das UniHub, das du zum Home-Bildschirm hinzugefügt hast.
- In der Android-App kommen sie spät oder gar nicht: Steht neben **Im Hintergrund** auch **Im Hintergrund erlauben**, tippe darauf.

Verwandt: [UniHub auf dein Telefon oder deinen Computer holen](help:start-install) · [UniHub auf diesem Gerät sperren](help:account-app-lock) · [Herausfinden, was die iPhone-App kann und was nicht](help:apps-iphone-use)

## admin

Jede Person schaltet Benachrichtigungen pro Gerät ein: Einstellungen › Benachrichtigungen › **Dieses Gerät**. Eine Regel unter Verwaltung › Richtlinien kann begrenzen, was eine Benachrichtigung zeigt; Optionen, die mehr zeigen, sind dann ausgegraut, mit „Von der Administration festgelegt“.

### So funktioniert es

- Browser und installierte Web-Apps nutzen Web Push über den Push-Dienst des Browsers (Google, Mozilla, Microsoft, Apple). Die Android-App hält eine eigene Verbindung zum Server, ohne Googles Push-Dienst, und zeigt dafür eine stille Dauerbenachrichtigung.
- Was eine Benachrichtigung zeigt, entscheidet der Server, bevor sie ihn verlässt; das Gerät bekommt nie mehr. E-Mail: „<Absender>: <Betreff>“ oder weniger. Erinnerungen: Titel und Zeit, oder „Terminerinnerung“ / „Aufgabenerinnerung“. Chat: nie der Text, nur „Neue Nachricht“ mit oder ohne Absender.
- Die Auswahl für E-Mails und Erinnerungen ist mit dem Konto gespeichert. Die Registrierung eines Geräts gehört zu seiner Sitzung und endet mit ihr. Meldet sich dieselbe Person wieder an, sind die Benachrichtigungen wieder eingeschaltet, außer sie wurden dort ausgeschaltet.
- Ruhezeiten: ein Schalter je E-Mail-Konto unter **Neue E-Mails**, standardmäßig aus. **Zeitraum** steht zunächst auf 22:00 bis 07:00 und gilt in der Zeitzone der Person (in der des Servers, bis sie unter Einstellungen › Profil eine wählt). Ein Ende vor dem Beginn reicht über Mitternacht. Zurückgehalten werden nur die E-Mail-Benachrichtigungen dieses Kontos; die E-Mails kommen trotzdem an.
- Zeiten: neue E-Mails im Posteingang binnen Sekunden bis etwa 30 s, andere Ordner binnen etwa 5 Minuten, Erinnerungen werden alle 30 s geprüft.
- Android fasst mehrere Benachrichtigungen in einer Zeile zusammen. Tippt man auf die Zeile, öffnet sich UniHub und sie bleiben; aufgeklappt öffnet jede ihre eigene Seite.

### Warum eine nicht ankommt

- **Dieses Gerät** ist aus, oder der Browser oder Android blockiert Benachrichtigungen. Sind sie blockiert, zeigen die Einstellungen den Streifen „Benachrichtigungen sind auf diesem Gerät blockiert“.
- Das Gerät wurde abgemeldet: ein Browser 21 Tage ungenutzt, von einem anderen Gerät aus abgemeldet, Passwort geändert, oder die Regel **Längste Zeit angemeldet**. Die Android-App bleibt angemeldet, solange ihre Benachrichtigungen eingeschaltet sind.
- E-Mail: **Benachrichtigungen** ist für das Konto aus, seine **Ruhezeiten** gelten gerade, der Ordner ist still (standardmäßig Spam, Gesendet, Entwürfe, Gelöscht und Archiv), die Nachricht war schon gelesen, oder sie kam mit einem ersten Import. Ist die **Arbeit im Hintergrund** von E-Mail aus (Einstellungen › Seiten und Module), kommt nichts Neues an.
- Kalender: Der Schalter des Kalenders ist aus, oder die **Arbeit im Hintergrund** von Kalender und Aufgaben ist aus. Ein neuer Eintrag wird nur gemeldet, wenn er von einem abgeglichenen Kalenderserver kommt; Änderungen anderer an einem UniHub-Kalender nur, wenn in dessen Einstellungen **Bei Änderungen anderer benachrichtigen** eingeschaltet ist.
- Android: **Im Hintergrund** ist eingeschränkt, die App wurde zwangsweise beendet, oder der Fokusmodus des Telefons ist an.
- iPhone und iPad: Nur die Web-App auf dem Home-Bildschirm benachrichtigt auch, wenn sie geschlossen ist. Die iPhone-App (Zeile **Dieses iPhone**, ohne **Test senden**) benachrichtigt nur, solange sie geöffnet ist, und nur bei Chat-Nachrichten und Anrufen.
- „Du hast eine neue Benachrichtigung“ ohne Inhalt: Das Konto ist auf diesem Gerät nicht angemeldet, oder der Worker konnte die Benachrichtigung nicht lesen.

### Grenzen

- Keine Tonauswahl, kein getrennter Schalter für Erinnerungen und für neue Einträge.
- Ein Browser braucht HTTPS und muss Benachrichtigungen unterstützen.

### Wenn es fehlschlägt

- „Der Server hat keine Registrierung für dieses Telefon. Schalte Benachrichtigungen aus und wieder ein.“: Die Person wählt auf diesem Telefon unter Einstellungen › Benachrichtigungen › **Dieses Gerät** erst **Ausschalten**, dann **Einschalten**.
