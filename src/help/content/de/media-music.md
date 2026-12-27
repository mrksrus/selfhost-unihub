---
id: media-music
section: media
title-user: Die Akkorde deiner Lieder notieren
title-admin: Die Seite Musik
search: Songs, Liederbuch, Songbook, Gitarre, Klavier, Tabs, Noten, Lied hochladen, Musik hinzufügen, MP3-Player, Hintergrundmusik, Band, Probe, Wiedergabeliste
---

## user

Musik zeigt deine Aufnahmen mit der Kategorie **Musik** und bewahrt ihre Akkorde auf.

1. Öffne **Aufnahmen** und nimm das Lied auf oder importiere seine Datei: Lies [Etwas aufnehmen oder eine Audiodatei importieren](help:media-recordings).
2. Setze die **Kategorie** auf **Musik**. Bei einer Aufnahme, die du schon hast, tippst du auf **⋯**, wählst **Bearbeiten** und setzt sie dort.
3. Öffne **Musik** und wähle **Akkorde fehlen**.
4. Gib die Akkorde in das Feld unter dem Lied ein und tippe auf **Akkorde speichern**.

![Unter „Akkorde fehlen“ stehen im Feld unter „Harbour song“ zwei Zeilen mit Akkorden, darunter „Akkorde speichern“.](img:media-music-chords)

Der Hinweis **Akkorde gespeichert** erscheint, und das Lied steht jetzt unter **Mit Akkorden**. Um die Akkorde später zu ändern, tippe auf den Stift daneben.

Es gibt nur ein Feld. Den Liedtext schreibst du mit in dieses Feld.

Tippe auf den runden Knopf, um ein Lied abzuspielen. Es spielt immer nur ein Lied, und es endet, wenn du die Seite verlässt.

Playlists, Alben, Interpreten und Zufallswiedergabe hat Musik nicht.

### Wenn es nicht klappt

- **Noch keine Musik**: Keine Aufnahme hat die Kategorie **Musik**. Tippe auf **Aufnahmen öffnen** und setze sie.
- **Akkorde konnten nicht gespeichert werden**: Die Zeile darunter nennt den Grund. Akkorde können bis zu 10.000 Zeichen lang sein.
- **Dieser Browser konnte die Originalaufnahme nicht abspielen.**: Tippe auf **MP3-Wiedergabe versuchen**.

Verwandt: [Etwas aufnehmen oder eine Audiodatei importieren](help:media-recordings) · [Eine Kopie deiner Daten herunterladen](help:account-export)

## admin

Musik hat keine eigenen Daten und keine eigene Route: Die Seite zeigt die Aufnahmen mit der Kategorie Musik. Ein Lied wird unter Aufnahmen hinzugefügt.

### So funktioniert es

- Das Modul heißt **Aufnahmen und Musik** und wird je Person oder Gruppe geschaltet. Verwaltung › Richtlinien › **Seite Musik** (`pages.music`) blendet nur die Seite aus; Aufnahmen funktionieren weiter.
- Es gelten die Grenzen von Aufnahmen: 500 MB je Datei, Akkorde 10.000 Zeichen.
- Ein Feld, **Akkorde**. Für den Liedtext gibt es kein eigenes Feld.
- Die Wiedergabe ist das Audio-Element der Seite. Sie endet, wenn die Person die Seite verlässt oder die Ansicht wechselt.
- **Meine Daten exportieren** schreibt Musik-Aufnahmen unter `Music/`.

### Was Personen fragen

- „Wo lade ich Musik hoch?“ Unter Aufnahmen: aufnehmen oder **Audiodatei importieren**, dann **Kategorie** auf **Musik** setzen.
- „Kann ich eine Playlist anlegen?“ Nein. Es gibt keine Playlists, Alben, Interpreten oder Zufallswiedergabe.
