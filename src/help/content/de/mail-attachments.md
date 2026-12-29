---
id: mail-attachments
section: mail
title-user: Anhänge senden und öffnen
title-admin: Anhänge: Grenzen und Anzeige
search: Anlage, Dokument mitschicken, Foto senden, PDF senden, ziehen und ablegen, Größenbegrenzung, maximale Größe, wie viele Dateien, Vorschau, Datei speichern, Datei teilen, Zoom, lässt sich nicht öffnen, gesperrter Dateityp
---

## user

**Eine Datei an eine E-Mail anhängen**

1. Schreibe deine E-Mail.
2. Tippe unter der Nachricht auf **Anhänge hinzufügen** oder ziehe Dateien auf das Feld. Auf dem Telefon tippst du auf die Büroklammer.
3. Wähle eine oder mehrere Dateien.

Jede Datei steht dann unter der Nachricht, auf dem Telefon als kleines Quadrat mit ihrem Dateityp. Tippe auf das **X** daneben, um sie wieder herauszunehmen. Auf dem Telefon tippst du auf das Quadrat und wählst **Anhang entfernen**.

Eine E-Mail fasst bis zu 20 Dateien, jede bis 15 MB und alle zusammen bis 25 MB. Eine Datei, die nicht passt, wird weggelassen und genannt; die anderen werden angehängt.

**Eine Datei öffnen, die du bekommen hast**

1. Öffne die E-Mail und suche **Anhänge**.
2. Tippe auf eine Datei, um sie anzusehen.
3. Tippe auf **Herunterladen**, um sie zu behalten. In der Android-App tippst du auf **Speichern**, oder auf **Öffnen mit…** für eine andere App.

Auf dem Telefon zeigen diese Schaltflächen nur Symbole. Eine Datei, die UniHub nicht anzeigen kann, wird beim Antippen heruntergeladen. In der Liste zeigt eine Büroklammer, dass eine E-Mail Dateien hat. Bilder im Text zählen nicht. Eine ältere E-Mail, die nur solche Bilder hat, verliert ihre Büroklammer, sobald du sie öffnest.

### Wenn es nicht klappt

- **Konnte nicht mit dem Entwurf gespeichert werden**: Tippe auf die Datei und dann auf **Erneut versuchen**.
- **Dieses Bild konnte nicht angezeigt werden**: Tippe auf **Herunterladen** und öffne die Datei in einer anderen App.

Verwandt: [Eine E-Mail schreiben und senden](help:mail-write) · [Die Bilder einer E-Mail anzeigen](help:mail-pictures-links)

## admin

App und Server prüfen dieselben Grenzen.

### So funktioniert es

- Je Nachricht: höchstens 20 Dateien, 15 MB je Datei, 25 MB zusammen.
- Kein Dateityp ist gesperrt, weder beim Senden noch beim Empfangen.
- Der Server speichert eine Datei zusammen mit dem Entwurf, sobald dieser gespeichert wird. Schlägt das fehl, lässt es sich am Chip der Datei erneut versuchen.
- Wird dieselbe Datei zweimal gewählt (gleicher Name, gleiche Größe, gleiches Datum), kommt sie einmal hinzu, ohne Meldung.
- Empfangene Anhänge werden beim Import gespeichert. Bilder, die die Nachricht in ihrem Text zeigt, und `smime.p7s` stehen nicht in der Liste. Jede andere Datei steht dort, auch ein SVG-Bild, das im Text fehlt.
- Die Anzeige zeigt Bilder und PDF (eigene Anzeige, 50 % bis 300 %). Audio und Video spielt der Player des Browsers ab. Text, CSV, JSON, XML, ICS, VCF und Markdown erscheinen als reiner Text. HTML wird inaktiv gezeigt: „Angezeigt ohne Skripte, externe Bilder und funktionierende Links.“
- **In neuem Tab öffnen** gibt es nur für PDF, Text und Bilder der Formate PNG, JPEG, GIF, WebP, AVIF und BMP.
- Die Android-App hat stattdessen **Öffnen mit…**, **Speichern** (in Downloads) und **Teilen**.

### Grenzen

- TIFF- und HEIC-Bilder werden nicht gezeigt: „Dieses Bild konnte nicht angezeigt werden“.
- Text oder HTML über 2 MB wird nicht gezeigt: „Diese Datei ist zu groß, um sie hier anzuzeigen“.
- **Weiterleiten** hängt die Dateien der ursprünglichen Nachricht an. Der Server kopiert sie; sie gehen nicht durch den Browser. Die Bilder im Text zählen zu den 25 MB.
- Ein Entwurf fasst etwa 12 MB an Bildern in seinem Text: „Der Text mit seinen Bildern ist zu groß für einen Entwurf. Nimm einige Bilder heraus.“
- Verschlüsseln vergrößert eine Nachricht: Aus 25 MB Anhängen werden etwa 47 MB.
- Eine verschlüsselte Nachricht, die sich nicht öffnen ließ, bietet keine Anhänge an.

### Wenn es fehlschlägt

- „Anhang nicht hinzugefügt“ mit dem Namen der Datei und „Du kannst höchstens 20 Dateien anhängen.“, „Größer als die Anhangsgrenze von 15 MB.“, „Die Anhänge überschreiten die Gesamtgrenze von 25 MB.“ oder „Die Datei ist leer.“ Der Server sagt zu diesen Grenzen: „Zu viele Anhänge (höchstens 20)“, „Der Anhang ‚<Name>‘ überschreitet die Grenze von 15 MB“, „Die Gesamtgröße der Anhänge überschreitet die Grenze von 25 MB“.
- „Die Datei ‚<Name>‘ ist nicht mehr in UniHub. Entferne sie aus der Nachricht, um weiterzumachen.“: Die weitergeleitete E-Mail wurde inzwischen endgültig gelöscht.
- „Fehler beim Anhang“ / „Anhänge konnten nicht vorbereitet werden“: Eine Datei ließ sich nicht lesen.
- „Dieser Anhang konnte nicht geladen werden“ mit der Ursache: „Sitzung abgelaufen. Melde dich erneut an und versuche es noch einmal.“, „Anhang nicht gefunden (vielleicht liegt er nicht mehr auf dem Datenträger).“, „Serverfehler beim Laden des Anhangs.“ oder „Prüfe deine Verbindung und versuche es erneut.“
- „Dieses PDF konnte nicht angezeigt werden“: beschädigt, oder es nutzt Funktionen, die die Anzeige nicht unterstützt.
- Android-App: „Datei konnte nicht gespeichert werden“, „Datei konnte nicht übergeben werden“.
