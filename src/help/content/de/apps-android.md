---
id: apps-android
section: apps
title-user: Die UniHub-App auf dein Android-Telefon holen
title-admin: Die Android-App: Download, Signatur und Updates
search: APK, Play Store, Google Play, F-Droid, Sideloading, unbekannte Quellen, unbekannte Apps installieren, aus dem Browser installieren, native App, neue Version, App-Upgrade, Standard-Mail-App, mailto, als Standard festlegen, öffnen mit, Samsung, Pixel, Tablet, App veraltet, Keystore
---

## user

1. Öffne UniHub im Browser des Telefons.
2. Öffne **Einstellungen** und wähle **Offline lesen**.
3. Tippe unter **Installieren** bei **Android-App** auf **App holen**.

![Auf dem Telefon die Zeile „Android-App“ unter „Installieren“ mit ihrer Version und „App holen“.](img:start-install-get-app)

4. Tippe auf **Herunterladen · …** und öffne die Datei. Fragt Android nach, erlaube deinem Browser, Apps zu installieren.

![Die Zeile „Android-App“ nach „App holen“: die drei Schritte, „Herunterladen“ mit der Dateigröße und „In App öffnen“.](img:apps-android-download)

5. Gehe zurück zum Browser und tippe auf **In App öffnen**.
6. Melde dich an.

Die App braucht Android 10 oder neuer. Sie kommt von deinem UniHub, nicht aus einem App-Store.

**Die App aktualisieren**

Öffne in der App **Einstellungen** › **Offline lesen**. Steht unter **App** der Eintrag **Auf … aktualisieren**, tippe darauf. Android fragt einmal, ob UniHub Apps installieren darf. Dann öffnet sich das Installationsprogramm von Android. Wenn nicht, tippe auf die Benachrichtigung **UniHub-Update heruntergeladen**. UniHub schließt sich, während Android das Update installiert; öffne es danach selbst wieder.

![In der Android-App die Zeile „App“ mit der installierten Version, „Auf 0.47.5 aktualisieren“ und „Server wechseln“.](img:apps-android-update)

**UniHub zu deiner E-Mail-App machen**

Tippe in einer anderen App oder im Browser auf eine E-Mail-Adresse. Fragt Android, welche App es nehmen soll, wähle UniHub und **Immer**. In UniHub öffnet sich eine neue E-Mail. Nichts wird von selbst gesendet.

### Wenn es nicht klappt

- Kein **App holen** bei **Android-App**: Das Android des Telefons ist älter als 10, und die App läuft darauf nicht. Fehlt **Android-App** ganz, bietet dein UniHub keine an.
- Die App erreicht UniHub nicht: Tippe auf **Erneut versuchen**, oder auf **Server wechseln**, um eine andere Adresse einzugeben.
- „Das Zertifikat von … ist nicht gültig“: Die Zeile darunter sagt, warum. In einem WLAN mit eigener Anmeldeseite melde dich zuerst dort an. Sonst sag deinem Administrator Bescheid und tippe danach auf **Erneut versuchen**.
- E-Mail-Adressen öffnen eine andere App: Öffne die Einstellungen von Android › Apps › diese App › Standardmäßig öffnen und lösche dort ihre Standardeinstellung. Wähle dann UniHub mit **Immer**.

Verwandt: [Deine UniHub-Kontakte auf dem Android-Telefon sehen](help:contacts-phone) · [Anrufe auf deinem Android-Telefon bekommen](help:calls-android) · [Etwas aus einer anderen App mit UniHub teilen](help:apps-share-into-unihub)

## admin

Nichts einzurichten: Die App ist im Image des Servers enthalten, und Personen laden sie von ihrem eigenen Server.

### Der Download

- Standardmäßig enthalten (`UNIHUB_ANDROID=1`). `--build-arg UNIHUB_ANDROID=0` baut ein Image ohne die App.
- Öffentlich ausgeliefert unter `/downloads/unihub.apk`.
- `GET /api/version` nennt sie unter `android`: url, versionName, versionCode, size, sha256. Ohne App steht dort `null`, und Einstellungen › Offline lesen › Installieren bietet nur die Web-App an.
- Auf einem Telefon mit Android 10 oder neuer steht in der Zeile **Android-App** „Version <Version>, <Größe>.“ mit **App holen**. Auf einem Computer und auf einem älteren Android steht dort „Für Android-Telefone. Öffne UniHub im Browser des Telefons, um die App dort zu installieren.“ mit **Herunterladen**.
- Unter Android 10 lässt sich die App (minSdk 29) nicht installieren.

### Verbinden

- **In App öffnen** öffnet `unihub://connect?server=…`. Die App fragt nach, bevor sie den Server wechselt.
- Die Adresse muss HTTPS sein und wird gegen `GET /api/version` geprüft.
- Die App hat eine eigene Sitzung: 21 Tage ab der letzten Verwendung.
- Ist der Server nicht erreichbar, bietet die App **Erneut versuchen** und **Server wechseln** an.
- „Das Zertifikat von … ist nicht gültig“: Es ist abgelaufen, noch nicht gültig, für Android nicht vertrauenswürdig oder für eine andere Adresse. Die App verbindet sich dann nie. Erneuere oder ersetze es an deinem Reverse-Proxy.

### Updates

- Die Version der App folgt der des Servers. Hat der Server eine neuere App, zeigt Einstellungen › Offline lesen › App **Auf <Version> aktualisieren**; das lädt `/downloads/unihub.apk` herunter.
- Die App öffnet dann selbst das Installationsprogramm von Android oder bietet es über ihre Benachrichtigung „UniHub-Update heruntergeladen“ an. Android fragt einmal, ob UniHub Apps installieren darf. UniHub schließt sich, während Android das Update installiert, und die Person öffnet es danach wieder.
- Installiert wird nur eine Kopie, die mit dem Schlüssel der installierten App signiert und nicht älter ist. Alles andere wird gelöscht, und die App meldet, dass nichts installiert wurde.
- Ein Image, das mit einem Wegwerfschlüssel gebaut wurde, kann deshalb keine Apps aktualisieren, die aus einem anderen Image stammen.

### E-Mail-Links und Teilen

- Ein E-Mail-Link in einem Browser oder einer anderen App öffnet eine neue E-Mail mit An, Cc, Bcc, Betreff und Text. Nichts wird angehängt, nichts von selbst gesendet.
- Android hat keine Einstellung für eine Standard-E-Mail-App: Der erste Link fragt nach, und **Immer** mit UniHub legt es fest.
- Die Zeile **E-Mail-Links auf anderen Websites** wird in der App nicht angezeigt.
- „UniHub“ steht im Teilen-Menü von Android: [Etwas aus einer anderen App mit UniHub teilen](help:apps-share-into-unihub).

Mehr: [Versionen, Updates und die Health-Adresse](help:admin-updates) · [Kontakte auf dem Telefon (Android-App)](help:contacts-phone)
