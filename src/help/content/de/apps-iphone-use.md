---
id: apps-iphone-use
section: apps
title-user: Herausfinden, was die iPhone-App kann und was nicht
title-admin: Die iPhone-App: Sperre, Kontakte, Benachrichtigungen und Grenzen
search: Widget, Widgets, Push, Mitteilungen fehlen, verpasster Anruf, Telefon klingelt nicht, stumm, Sperrbildschirm, Anrufererkennung, Adressbuch auf dem iPhone, Kontakte synchronisieren, Flugmodus, Standard-Mail-App, Teilen-Menü, Sichtschutz, Biometrie
---

## user

**Was sie zusätzlich kann**

- Eine Sperre mit Face ID, Touch ID oder dem iPhone-Code. Siehe [UniHub auf diesem Gerät sperren](help:account-app-lock).
- Ein Screenshot von **Chat** zeigt normalerweise eine schwarze Seite. Verlasse dich nicht darauf.
- Deine UniHub-Kontakte in den Kontakten des iPhone.

**Deine Kontakte auf das iPhone bringen**

1. Öffne in der App **Einstellungen** und wähle **Offline lesen**.
2. Tippe unter **Kontakte auf diesem iPhone** auf **Einschalten…** und dann auf **Einschalten**.

![Unter „Kontakte auf diesem iPhone“ ist der Abgleich mit diesem iPhone eingeschaltet.](img:apps-iphone-use-contacts)

3. Erlaube den vollen Zugriff, wenn das iPhone fragt.

Die Kontakte stehen in einer Gruppe namens UniHub. Was du dort änderst, wird in UniHub gespeichert. Ein Kontakt, den du dort löschst, kommt zurück.

**Was sie nicht kann**

- Benachrichtigungen erscheinen und Anrufe klingeln nur, solange UniHub geöffnet ist. Es gibt sie für Chat-Nachrichten und Anrufe, nicht für E-Mails, Termine oder Aufgaben.
- Ohne Verbindung startet sie nicht.
- Sie kann nicht die E-Mail-App des iPhone sein, und andere Apps können nichts mit ihr teilen.

**Benachrichtigungen bei geschlossener App**

1. Öffne UniHub in Safari und tippe auf das Teilen-Symbol.
2. Wähle **Zum Home-Bildschirm**.
3. Öffne UniHub vom Home-Bildschirm, melde dich an und schalte die Benachrichtigungen ein.

Das ist ein zweites UniHub auf dem iPhone, mit eigener Anmeldung.

### Wenn es nicht klappt

- Kein **Einschalten…**: Deine Administration erlaubt keine UniHub-Kontakte auf Telefonen.
- UniHub schaltet die Kontakte nicht ein: Das iPhone speichert seine Kontakte in einem Account ohne Gruppen, zum Beispiel Exchange.

Verwandt: [Die UniHub-App auf dein iPhone holen](help:apps-iphone) · [Benachrichtigungen auf diesem Gerät bekommen](help:start-notifications)

## admin

Was die iPhone-App auf dem Telefon selbst tut. Zur Installation und zu dem, was der Server bieten muss: [Die iPhone-App und der Server](help:apps-iphone).

### So funktioniert es

- App-Sperre: Face ID, Touch ID oder der iPhone-Code; ohne Code eine UniHub-PIN. Eine Abdeckung verbirgt die App im App-Umschalter. „Auch wenn das Telefon gesperrt ist“ wird nicht angeboten.
- Screenshots: Solange die Regel **Screenshots in den Apps** sie verbietet, und in Chat immer, zeigt ein Screenshot eine schwarze Seite.
- Kontakte: Einstellungen › Offline lesen › **Kontakte auf diesem iPhone** › **Einschalten…**; iOS fragt dann nach vollem Zugriff. Der Abgleich läuft in beide Richtungen, in eine Gruppe „UniHub“ im Standardaccount des iPhone. Ist das iCloud, bekommen auch die anderen Apple-Geräte der Person die Kontakte.
- Nichts, was auf dem iPhone geschieht, löscht einen Kontakt oder ein Foto in UniHub.
- Das Abmelden entfernt UniHubs Kontakte vom iPhone. Eine Karte, die die Person in der App Kontakte mit einer eigenen zusammengeführt hat, bleibt außerhalb der Gruppe erhalten, solange sie etwas enthält, das UniHub nicht übernommen hat.
- Eine Karte aus einem Adressbuch, das die Person nur lesen darf, oder aus Firma steht nach dem nächsten Abgleich wieder so da, wie UniHub sie hat. Hatte die Person etwas ergänzt, etwa durch Zusammenführen mit einer eigenen Karte, bleibt diese Karte ihre eigene, und die von UniHub kommt daneben. Spätere Änderungen im Adressbuch erreichen nur die Karte von UniHub.
- Die Regel **Kontakte auf dem Telefon** gilt auch für die iPhone-App: Ist sie aus, fehlt **Einschalten…**, und der Abgleich der App im Hintergrund wird abgelehnt.
- Die Seite folgt Einstellungen › Profil › Sprache. Mit **Wie dieses Gerät** nimmt sie die Sprache des iPhone.

### Grenzen

- Benachrichtigungen und Klingeln nur, solange UniHub geöffnet ist, für Chat-Nachrichten und Anrufe. Keine Benachrichtigungen zu E-Mails, Terminen oder Aufgaben, keine Testbenachrichtigung, kein CallKit. Ein laufender Anruf geht weiter, wenn sich das iPhone sperrt.
- Für Benachrichtigungen bei geschlossener App fügen Personen zusätzlich die Web-App aus Safari zum Home-Bildschirm hinzu: eine zweite Installation mit eigener Anmeldung.
- Kein Service Worker in der App; sie startet also nicht offline.
- Kontakte werden nur abgeglichen, solange UniHub geöffnet ist, und nur mit einem Server ab 0.44.
- Ein Account ohne Gruppen, etwa Exchange, wird als Ort für die Kontakte abgelehnt.
- Der schwarze Screenshot beruht auf einem Verhalten, das Apple nicht dokumentiert, und gilt möglicherweise nicht in jeder iOS-Version.
- UniHub kann nicht die E-Mail-App des iPhone sein und nimmt nichts an, was andere Apps teilen.
- Widgets nur mit `UniHub-full.ipa`. Sonst steht unter **Diese Installation** „Diese Installation hat keine Widgets.“
