---
id: start-install
section: start
title-user: UniHub auf dein Telefon oder deinen Computer holen
title-admin: Installation: Web-App und Android-App
search: Startbildschirm, zum Startbildschirm hinzufügen, PWA, Desktop-App, Verknüpfung, Symbol, APK, App herunterladen, Play Store, Google Play, App Store, iOS, Handy, Smartphone, Tablet, neue Version, App aktualisieren, Serveradresse, unbekannte Quellen, Chrome, Edge, Windows, macOS, Mac, MacBook, Linux, Taskleiste, Schnellzugriff
---

## user

**Android-Telefon**

1. Öffne UniHub im Browser des Telefons.
2. Öffne **Einstellungen** und wähle **Offline lesen**.
3. Tippe unter **Installieren** auf **App holen**.

![Auf dem Telefon die Zeile „Android-App“ unter „Installieren“ mit ihrer Version und „App holen“.](img:start-install-get-app)

4. Tippe auf **Herunterladen** und öffne die Datei.
5. Fragt das Telefon nach, erlaube deinem Browser, Apps zu installieren.
6. Gehe zurück in den Browser und tippe auf **In App öffnen**.

Die App braucht Android 10 oder neuer. Sie steht in keinem App-Store: Sie kommt von deinem UniHub. Um sie später zu aktualisieren, öffne in der App **Einstellungen** › **Offline lesen** und tippe auf **Auf … aktualisieren**.

**Computer**

1. Öffne **Einstellungen** und wähle **Offline lesen**.
2. Klicke unter **Installieren** neben **Web-App** auf **Installieren**.

UniHub ist jetzt wie eine App auf diesem Gerät.

**iPhone oder iPad**

1. Öffne UniHub in Safari und tippe auf das Teilen-Symbol.
2. Wähle **Zum Home-Bildschirm**.
3. Öffne UniHub vom Home-Bildschirm.

Für das iPhone gibt es außerdem eine App. Du installierst sie von einem Computer aus: siehe [Die UniHub-App auf dein iPhone holen](help:apps-iphone).

Auf einem Android-Telefon oder Computer geht das auch über die Karte **UniHub installieren**, wenn sie erscheint. Mit **Später** kommt sie nach einem Tag wieder. Mit **Nein** erscheint sie in diesem Browser nie mehr.

### Wenn es nicht klappt

- Unter **Installieren** fehlt **Web-App**: Dieser Browser kann UniHub nicht von der Seite aus installieren. Nimm das Menü des Browsers.
- Unter **Installieren** fehlt auf deinem Telefon die **Android-App**: Dein UniHub bietet keine Android-App an. Frage deine Administration.
- Die App fragt nach einer Adresse: Gib die ein, mit der du UniHub im Browser öffnest.

Verwandt: [Benachrichtigungen auf diesem Gerät bekommen](help:start-notifications) · [Ohne Verbindung lesen](help:start-offline)

## admin

Einzurichten ist nichts: Der Server bringt beide Apps mit. Personen installieren über die Karte **UniHub installieren** oder unter Einstellungen › Offline lesen › **Installieren**. Die iPhone-App liegt nicht auf dem Server: siehe [Die iPhone-App und der Server](help:apps-iphone).

### So funktioniert es

- Die Android-App (die APK) ist im Image des Servers enthalten. Der Server bietet sie über `GET /api/version` an; der Download heißt `unihub.apk`. Einen App-Store gibt es nicht.
- Die App zeigt dieselben Seiten wie der Browser. Dazu empfängt sie Benachrichtigungen ohne Googles Push-Dienst, bringt die Kontakte in die Kontakte-App des Telefons, lässt sich per Fingerabdruck entsperren und kann die E-Mail-App des Telefons sein.
- Direkt geöffnet zeigt die App einen Verbindungsbildschirm, der nach der Adresse des Servers fragt (HTTPS). In der App steht unter Einstellungen › Offline lesen › **App** der Eintrag **Server wechseln**. Bringt ein neues Server-Image eine neuere App mit, erscheint dort **Auf <Version> aktualisieren**; die Person tippt darauf, um zu aktualisieren.
- Die Web-App wird nur angeboten, wo der Browser `beforeinstallprompt` auslöst (Chromium-basierte Browser). Sonst bieten weder die Karte noch die Einstellungen **Web-App** an; auf einem Android-Telefon bietet die Karte weiter die **Android-App** an.
- Auf einem iPhone bietet Einstellungen › Offline lesen › **Installieren** die **iPhone-App** an (ihre Schritte, mit **Anleitung** und **In App öffnen**; iOS 26 oder neuer, von einem Computer aus installiert) und die **Web-App auf dem Home-Bildschirm** (die Schritte in Safari). Die Karte bietet dieselben beiden als **iPhone-App** und **Home-Bildschirm** an.
- Tippt eine Person auf **Später** oder beachtet die Karte nicht, kommt die Karte nach einem Tag wieder; **Nein** beendet sie in diesem Browser. Auch das Herunterladen der Android-App oder das Installieren der Web-App beendet sie. Die Wahl liegt im Browser; werden die Websitedaten gelöscht, ist sie zurückgesetzt. In der Android-App und in einer installierten Web-App erscheint die Karte nie.

### Grenzen

- Einem Telefon, das ein Android unter 10 meldet, wird die App nicht angeboten (minSdk 29).
- iPad, Safari auf dem Computer und Firefox: Die App zeigt keine Installationsanleitung; installiert wird über das Menü des Browsers. Der einzige Hinweis steht unter Einstellungen › Benachrichtigungen: „Auf iPhone oder iPad fügst du UniHub zum Home-Bildschirm hinzu und öffnest es dort.“ Für das iPad gibt es keine App.
