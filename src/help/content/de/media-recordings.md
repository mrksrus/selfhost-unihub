---
id: media-recordings
section: media
title-user: Etwas aufnehmen oder eine Audiodatei importieren
title-admin: Aufnahmen: Grenzen, Hochladen und Speicher
search: Sprachmemo, Diktiergerät, Diktat, Besprechung aufnehmen, Audionotiz, Audio hochladen, anhören, wiedergeben, umbenennen, transkribieren, Sprache zu Text, offline aufnehmen, Aufnahme verloren, Tonaufnahme, Sprachaufnahme, Diktierfunktion
---

## user

1. Öffne **Aufnahmen** und tippe auf **Aufnehmen**. Auf einem kleinen Bildschirm ist es das Mikrofon oben.
2. Erlaube das Mikrofon, wenn dein Browser fragt.
3. Sprich. Tippe für eine Pause auf **Pausieren** und zum Weitermachen auf **Fortsetzen**. Beende die Aufnahme mit **Stoppen**.
4. Gib unter **Aufnahme speichern** bei **Name** einen Namen ein. **Tags** und **Kategorie** sind freiwillig.
5. Tippe auf **Aufnahme speichern**.

Die Aufnahme wird von selbst hochgeladen. Bis das Hochladen abgeschlossen ist, steht sie unter **Auf diesem Gerät**. Du kannst die Seite verlassen. Fordert UniHub dich auf, die App geöffnet zu lassen, warte damit, bis die Aufnahme hochgeladen ist.

**Stattdessen eine Datei importieren**

Öffne **Aufnahmen**. Tippe unter **Aufnahmelisten** auf **Audiodatei importieren** und wähle deine Datei aus. Prüfe den Eintrag bei **Name** und tippe auf **Aufnahme speichern**.

**Abspielen, ändern oder löschen**

Tippe auf den runden Knopf einer Aufnahme, um sie abzuspielen. Hinter **⋯** stehen **Bearbeiten** für den Namen und die anderen Felder, **Herunterladen**, **Als MP3 herunterladen** und **Löschen**. Eine gelöschte Aufnahme kommt in den Papierkorb und lässt sich von dort wiederherstellen.

![Links neben der Aufnahme steht die runde Wiedergabetaste, rechts das Menü „⋯“ mit „Bearbeiten“, „Herunterladen“, „Als MP3 herunterladen“ und „Löschen“.](img:media-recordings-menu)

Aufnahmen gehören nur dir; teilen lassen sie sich nicht. Eine Transkription hat UniHub nicht.

### Wenn es nicht klappt

- Unter **Auf diesem Gerät** steht **Wiederhergestellt, noch nicht gespeichert**: Eine Aufnahme wurde unterbrochen. Tippe auf **Weiter**, prüfe sie und speichere sie.
- **Hochladen abgelehnt** oder **Wartet auf das Hochladen**: Die Zeile nennt den Grund. Tippe auf **Erneut versuchen** oder **Jetzt erneut versuchen**.
- **Dieser Browser konnte die Originalaufnahme nicht abspielen.**: Tippe auf **MP3-Wiedergabe versuchen**.

Verwandt: [Die Akkorde deiner Lieder notieren](help:media-music) · [Etwas Gelöschtes zurückholen](help:account-bin) · [Ohne Verbindung lesen](help:start-offline)

## admin

Aufnahmen und Musik sind ein Modul, **Aufnahmen und Musik**, das je Person oder Gruppe geschaltet wird. Verwaltung › Richtlinien › **Seite Musik** entfernt nur die Seite Musik.

### So funktioniert es

- Eine Aufnahme ist Mono-WAV, etwa 5 bis 6 MB je Minute. Sie wird alle 2 Sekunden auf das Gerät geschrieben; eine geschlossene App oder ein Absturz kostet also höchstens die letzten 2 Sekunden.
- Das Gerät behält eine Aufnahme (IndexedDB), bis der Server sie hat. Uploads laufen einzeln, in Stücken von 512 KiB. Bei geschlossener Seite laufen sie in Chrome, Edge und auf Android weiter (Background Sync), in Safari und Firefox nur kurz.
- Ein Upload, der sich 10 Minuten lang nicht bewegt hat, sendet „Aufnahme noch nicht hochgeladen“ mit dem Prozentwert. Weitere Benachrichtigungen: „Anmelden, um das Hochladen abzuschließen“, „Aufnahme konnte nicht hochgeladen werden“.
- **Herunterladen** liefert die Originaldatei. **Als MP3 herunterladen** wandelt auf dem Server um und speichert das Ergebnis zwischen; das Original bleibt.
- **Löschen** verschiebt die Aufnahme mit ihrer Datei in den Papierkorb.
- Aufnahmen gehören einer Person und werden nie geteilt.

### Grenzen

- 500 MB je Aufnahme. Kein Speicherkontingent.
- 20 Tags mit höchstens 80 Zeichen; Name 255, Beschreibung 5.000 und Akkorde 10.000 Zeichen. Ein längerer Tag, Name oder eine längere Beschreibung wird ohne Hinweis gekürzt; längere Akkorde werden beim Bearbeiten einer Aufnahme abgelehnt.
- Ein unvollständiger Upload verfällt nach 24 Stunden.
- MP3-Umwandlung: eine gleichzeitig je Server, höchstens 15 Minuten.
- Import: MP3, M4A, MP4, WAV, OGG, WEBM, FLAC, AAC, AIFF.
- Keine Transkription.

### Wenn es fehlschlägt

- „Die Aufnahme überschreitet die Grenze von 500 MB“.
- „Hochladen der Aufnahme fehlgeschlagen“ mit dem Grund, oder „Melde dich erneut an und speichere dann die Aufnahme.“
- „Dieser Browser erlaubt nicht, Aufnahmen auf dem Gerät zu speichern. Lass die App geöffnet, bis das Hochladen abgeschlossen ist.“
- „Der Browser lässt die Audiobearbeitung eingeschaltet“: Automatische Lautstärke, Rauschunterdrückung oder Echounterdrückung blieb eingeschaltet; die Lautstärke kann sich während der Aufnahme ändern.
- „Aufnahme wurde unterbrochen“ / „Das System hat die Audioaufnahme pausiert. Die Aufnahme hat möglicherweise eine Lücke.“
- „Dieser Browser konnte die Originalaufnahme nicht abspielen.“ mit **MP3-Wiedergabe versuchen**, danach „MP3-Wiedergabe ist nicht verfügbar. Du kannst weiterhin das Original herunterladen.“
