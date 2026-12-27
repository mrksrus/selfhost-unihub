---
id: chat-files-voice
section: chat
title-user: Dateien, Bilder und Sprachnachrichten im Chat senden
title-admin: Chat-Dateien: Grenzen und Aufbewahrung
search: Anhang, Foto, Screenshot, Dokument, Audionachricht, Sprachmemo, Sprachnotiz, Datei zu groß, Größenlimit, Datei speichern, Drag and drop, Kamera, Datei teilen, hochladen, herunterladen
---

## user

**Eine Datei oder ein Bild**

1. Tippe im Chat auf die Büroklammer neben dem Feld und wähle die Dateien. Oder ziehe sie auf den Chat, oder füge ein Bild in das Feld ein.
2. Prüfe sie über dem Feld. Das X neben einer Datei nimmt sie wieder heraus.

![Über dem Nachrichtenfeld stehen zwei Anhänge mit je einem X rechts zum Entfernen.](img:chat-files-voice-clip)

3. Tippe auf den Pfeil, um zu senden.

Eine Nachricht fasst bis zu 10 Dateien.

**Eine Sprachnachricht**

1. Tippe auf das Mikrofon neben dem Feld und sprich.
2. Tippe auf den Pfeil, um sie sofort zu senden, oder auf das Papierkorb-Symbol, um sie zu verwerfen.

![Die Aufnahmeleiste zeigt links den Papierkorb, daneben die Aufnahmezeit und die Höchstdauer von zehn Minuten und rechts den Sendepfeil.](img:chat-files-voice-recorder)

Eine Sprachnachricht kann 10 Minuten lang sein. Bei 10 Minuten endet die Aufnahme und wartet über dem Feld, bis du sie sendest.

**Was du bekommst**

Tippe zum Öffnen auf ein Bild oder eine PDF-Datei. Andere Dateien haben neben ihrem Namen einen Pfeil nach unten zum Speichern.

UniHub holt eine Datei bei jedem Öffnen neu; du brauchst also eine Verbindung. Eine Datei bleibt so lange wie ihre Nachricht. Wer später zu einem Gruppenchat dazukommt, kann ältere Dateien nicht öffnen.

### Wenn es nicht klappt

- **Dateien in einem Chat dürfen höchstens 50 MB groß sein.**: Die Zahl legt deine Administration fest. Deine Grenze steht unter **Einstellungen** › **Chat** › **Nachrichten und Dateien**.
- **Sprachnachrichten können in diesem Browser nicht aufgenommen werden**: Nimm einen anderen Browser.
- Eine große Datei lässt sich trotz erlaubter Größe nicht senden: Sage deiner Administration Bescheid.

Verwandt: [Jemandem im Chat schreiben](help:chat-start) · [Einen Gruppenchat beginnen](help:chat-group) · [Etwas aufnehmen oder eine Audiodatei importieren](help:media-recordings)

## admin

Verwaltung › Richtlinien: **Größte Datei in einem Chat** (10, 25, 50 oder 100 MB; Standard 50) und **Chat-Nachrichten löschen nach** (Standard **Nie**; 30, 90, 180 oder 365 Tage).

### So funktioniert es

- Dateien werden auf dem Gerät verschlüsselt; der Server kann sie nicht öffnen. Ein Gerät behält nur Bildvorschauen und holt eine Datei bei jedem Öffnen neu.
- Eine Datei lebt so lange wie ihre Nachricht. Sie verschwindet, wenn der Absender die Nachricht löscht oder wenn **Chat-Nachrichten löschen nach** sie entfernt. Die Frist zählt ab dem Senden; nach einem Wechsel auf eine kürzere Frist beginnt das Löschen 24 Stunden später.
- Ein Upload, der nie gesendet wird, wird nach einem Tag gelöscht. Eine Datei bleibt, wenn das Konto der Person gelöscht wird, die sie hochgeladen hat.
- Wer später zu einem Chat dazukommt, kann ältere Dateien nicht öffnen.
- Verwaltung › Servereinstellungen › Speicher zählt sie unter „Chat-Dateien“. Ein Kontingent gibt es nicht.
- Android-App: **Speichern** legt die Datei unter Downloads ab. **Öffnen mit…** und **Teilen** übergeben eine Kopie, die nach sechs Stunden und beim Abmelden gelöscht wird.

### Grenzen

- Höchstens 10 Dateien je Nachricht; Sprachnachrichten höchstens 10 Minuten.
- Vor dem Hochladen prüft UniHub die Größe der Originaldatei. Der Server prüft die etwas größere verschlüsselte Datei. Je Upload sind höchstens 101 MiB erlaubt.
- Eine Person liest ihre Grenze unter Einstellungen › Chat › Nachrichten und Dateien: „Dateien bis <n> MB“.

### Der Reverse-Proxy

Er muss auf `/api/chat/conversations/<id>/attachments` Anfragen mit mindestens 101 MB annehmen. Nginx Proxy Manager, Reiter „Advanced“:

- `client_max_body_size 110m;`
- `proxy_request_buffering off;`

### Wenn es fehlschlägt

- „Dateien in einem Chat dürfen höchstens 50 MB groß sein.“ (die Zahl der Richtlinie): UniHub hängt die Datei nicht an. Auch der Server lehnt eine zu große Datei mit derselben Meldung ab.
- Das Hochladen großer Dateien scheitert trotz erlaubter Größe: Der Reverse-Proxy lehnt die Anfrage ab.
- „Aufnahme konnte nicht gestartet werden“ mit „UniHub darf das Mikrofon nicht verwenden. …“ oder „Auf diesem Gerät wurde kein Mikrofon gefunden.“
- „Sprachnachrichten können in diesem Browser nicht aufgenommen werden“.
- „Diese Datei konnte nicht geöffnet werden“ mit dem Grund und **Erneut versuchen**.
