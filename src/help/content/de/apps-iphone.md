---
id: apps-iphone
section: apps
title-user: Die UniHub-App auf dein iPhone holen
title-admin: Die iPhone-App und der Server
search: TestFlight, Sideloading, IPA, AltStore, iPhone-App herunterladen, native App, nicht vertrauenswürdiger Entwickler, Entwicklermodus, USB, Lightning, PC, Laptop, ohne Computer, Apple Watch
---

## user

Die App ist noch nicht im App Store, deshalb installierst du sie selbst.

**Was du brauchst**

- Ein iPhone mit iOS 26 oder neuer. Für das iPad gibt es keine App.
- Einen Windows-Computer oder einen Mac und das Kabel des iPhone.
- Eine Apple-ID mit Zwei-Faktor-Authentifizierung. Eine kostenlose genügt.
- Zeit für die Anleitung. Sie ist auf Englisch und hat acht Teile.

**Was die 7 Tage bedeuten**

Mit einer kostenlosen Apple-ID läuft die App jeweils 7 Tage. Danach lässt sie sich nicht mehr öffnen, bis du sie vom Computer aus noch einmal installierst. Dabei geht nichts verloren. Siehe [Die iPhone-App nach 7 Tagen weiter nutzen](help:apps-iphone-refresh).

**Die App installieren**

1. Öffne UniHub auf dem iPhone in Safari.
2. Öffne **Einstellungen** und wähle **Offline lesen**.
3. Suche unter **Installieren** die **iPhone-App** und tippe auf **Anleitung**.

![In Safari auf dem iPhone die Zeile „iPhone-App“ unter „Installieren“ mit „Anleitung“ und „In App öffnen“.](img:apps-iphone-install)

4. Folge der Anleitung am Computer. Sie bringt die Datei `UniHub.ipa` mit dem Programm Sideloadly und deiner Apple-ID auf das iPhone.
5. Öffne danach auf dem iPhone dieselbe Seite in Safari und tippe auf **In App öffnen**.
6. Melde dich an.

UniHub öffnet sich jetzt als App.

### Wenn es nicht klappt

- **Dieser Server ist älter als 0.44**: Die App funktioniert vorerst wie ein Browser. Frage deine Administration, ob sie UniHub aktualisiert. Schließe die App danach und öffne sie erneut.
- Safari meldet bei **In App öffnen**, die Adresse sei ungültig: Die App ist noch nicht auf dem iPhone.

Verwandt: [Herausfinden, was die iPhone-App kann und was nicht](help:apps-iphone-use) · [UniHub auf dein Telefon oder deinen Computer holen](help:start-install)

## admin

Nichts einzurichten außer HTTPS: Die App verbindet sich nur mit einer `https://`-Adresse, deren Zertifikat das iPhone vertraut. Der Server liefert die App nicht aus. Jeder Build steht in den GitHub-Releases des Projekts; Personen installieren ihn mit Sideloadly von einem Windows-Computer oder einem Mac aus.

### So funktioniert es

- Eine dünne Hülle um dieselben Seiten, wie die Android-App. Eigene Teile: die Sperre mit Face ID oder Touch ID, schwarze Screenshots, Dateien für andere Apps, Kontakte in den Kontakten des iPhone, zwei Widgets.
- `GET /api/version` meldet ab UniHub 0.44 `ios`; dann funktioniert die App vollständig. Mit einem älteren Server arbeitet sie wie ein Browser: ohne Face ID, ohne schwarzen Screenshot, ohne Kontakte, ohne Widgets. Sie meldet einmal „Dieser Server ist älter als 0.44“ und prüft bei jedem Start erneut.
- `UniHub.ipa` ist die Datei zum Installieren. `UniHub-full.ipa` bringt zusätzlich die Widgets für Kalender und Aufgaben und ist experimentell: Mit einer kostenlosen Apple-ID wird sie möglicherweise ohne Widgets installiert („Keine gemeinsamen Daten“).
- Mit einer kostenlosen Apple-ID läuft eine Installation nach 7 Tagen ab und wird vom Computer aus erneuert: [Die iPhone-App nach 7 Tagen weiter nutzen](help:apps-iphone-refresh). In der App steht unter Einstellungen › Offline lesen › App › **Diese Installation** „Diese Installation läuft am <Datum> ab.“ oder „Eine Installation mit einer kostenlosen Apple-ID läuft nach 7 Tagen ab.“
- Die App ist unter Einstellungen › Sicherheit und Geräte ein Gerät der Art „ios“.

### Grenzen

- iPhone mit iOS 26 oder neuer; keine App für das iPad.
- Die App aus dem App Store kommt später unter einer anderen Identität. Der Wechsel dorthin ist eine neue Installation: anmelden, die Sperre einrichten und das Chat-Gerät erneut bestätigen.
- Was die App auf dem Telefon kann und was nicht: [Die iPhone-App: Sperre, Kontakte, Benachrichtigungen und Grenzen](help:apps-iphone-use).

### Wenn es fehlschlägt

- „UniHub konnte diesen Server nicht erreichen. …“: außer dem, was die Meldung nennt, ein Zertifikat, dem das iPhone nicht vertraut.
- Unter Einstellungen › Offline lesen › App steht „Die App hat sich verbunden, bevor dieser Server aktualisiert wurde, und zeigt UniHub wie ein Browser. …“: Die Person schließt die App und öffnet sie erneut, sobald der Server mit 0.44 oder neuer läuft.
