---
id: mail-not-sending
section: mail
title-user: Herausfinden, warum eine E-Mail nicht gesendet wird
title-admin: Fehler beim Senden
search: ausgehend, hängt, bleibt hängen, unzustellbar, zurückgekommen, kann nicht senden, geht nicht raus, doppelt gesendet, SMTP AUTH, Relay, Warteschlange, Versand
---

## user

UniHub hat keinen Postausgang. Eine E-Mail geht hinaus, wenn du auf **Senden** tippst, oder nach der **Sendeverzögerung**, wenn du eine eingestellt hast. Ein Hinweis meldet, wenn das nicht geklappt hat.

- **E-Mail konnte nicht gesendet werden**: Die E-Mail ist nicht hinausgegangen und bleibt geöffnet.
- **Die E-Mail wurde vielleicht gesendet**: Sieh unter **Gesendet** nach oder frage einen Empfänger. Sende sie nur erneut, wenn sie nicht angekommen ist. Sonst kann sie zweimal hinausgehen.
- **Wird noch gesendet**: Warte einen Moment und sieh dann unter **Gesendet** nach.
- **Noch keine Antwort von UniHub**: Die Verbindung ist abgebrochen. Tippe noch einmal auf **Senden**, wenn sie wieder da ist. Die E-Mail geht nur einmal hinaus.
- **Diese Nachricht ist nicht mehr in den Entwürfen**: Sie wurde inzwischen gesendet oder gelöscht, zum Beispiel auf einem anderen Gerät. Sieh zuerst unter **Gesendet** nach. Was du geschrieben hast, ist noch offen, als neue Nachricht: Tippe nur dann erneut auf **Senden**, wenn die E-Mail nicht hinausgegangen ist.

**Die Zeile unter „E-Mail konnte nicht gesendet werden“**

- **Das E-Mail-Konto ist inaktiv oder getrennt** oder **Für dieses Konto ist kein Passwort hinterlegt**: Öffne **E-Mail** und tippe auf den Stift des Kontos. Gib das Passwort ein und tippe auf **Änderungen speichern**, oder tippe auf **Erneut anmelden**, wenn es dort steht.
- Sie wiederholt nur **E-Mail konnte nicht gesendet werden**: Dein E-Mail-Dienst hat die E-Mail abgelehnt oder nicht geantwortet. Prüfe die Adressen und versuche es noch einmal. Lies [Herausfinden, warum keine E-Mails ankommen](help:mail-not-arriving).
- Sie beginnt mit **Microsoft hat das Senden** oder **Google hat das Senden**: Bei Microsoft oder Google muss etwas eingeschaltet werden. Zeige die ganze Meldung der Person, die diese Konten betreut.

**Eine E-Mail, die du für später geplant hast**

Sie wartet bis zum gewählten Zeitpunkt in den **Entwürfen**. Steht dort **Nicht gesendet**, findest du den Grund darunter. Was dann und bei **Vielleicht gesendet: Sieh unter Gesendet nach** zu tun ist, steht in [Eine E-Mail später senden](help:mail-send-later).

### Wenn es nicht klappt

- **Nicht gesendet: lässt sich nicht für alle verschlüsseln**: Lies [Eine E-Mail signieren oder auf dem Weg zum Empfänger schützen](help:mail-smime).
- Gesendet, aber deine anderen E-Mail-Programme zeigen sie nicht: Lies [Eine E-Mail schreiben und senden](help:mail-write).

Verwandt: [Eine E-Mail nach dem Senden noch stoppen](help:mail-stop-sending) · [Herausfinden, warum keine E-Mails ankommen](help:mail-not-arriving)

## admin

Jedes Senden ist eine einzige Anfrage an den Server. Einen Postausgang gibt es nicht; nur eine geplante oder verzögerte Nachricht wartet. Siehe [Später senden und Sendeverzögerung](help:mail-send-later).

### So funktioniert es

- UniHub sendet über den SMTP-Server des Kontos, mit denselben Host- und TLS-Prüfungen wie beim Konto. Der Name im Feld Von ist der Anzeigename des Kontos.
- Die Zustellung per SMTP und das Speichern der Kopie unter Gesendet sind getrennt. Eine fehlgeschlagene Kopie führt nie zu einem zweiten Senden.
- UniHub führt seine eigene Kopie unter Gesendet und schreibt nie in die Ordner Gesendet oder Entwürfe des Anbieters. Ein Anbieter, der gesendete E-Mails selbst ablegt (Gmail, Microsoft 365), hat seine eigene Kopie. Die Ordner Gesendet anderer Anbieter bekommen keine E-Mails, die aus UniHub gesendet wurden.
- Senden funktioniert weiter, solange die **Arbeit im Hintergrund** von E-Mail aus ist.

### Wenn es fehlschlägt

- „E-Mail konnte nicht gesendet werden“ (8 s) mit „Das E-Mail-Konto ist inaktiv oder getrennt“ oder „Für dieses Konto ist kein Passwort hinterlegt“: Die Person verbindet das Konto in seinem Bearbeiten-Dialog erneut.
- „E-Mail konnte nicht gesendet werden“ mit demselben Text darunter: Der E-Mail-Server hat die Nachricht abgelehnt oder war nicht erreichbar. Seine Antwort wird nicht gezeigt, weil sie Empfänger nennen kann.
- „E-Mail konnte nicht gesendet werden“ mit „Microsoft hat das Senden aus diesem Postfach abgelehnt. ‚Authentifiziertes SMTP‘ muss dafür bei Microsoft eingeschaltet werden (Microsoft 365 Admin Center, E-Mail, E-Mail-Apps verwalten).“
- „E-Mail konnte nicht gesendet werden“ mit „Google hat das Senden aus diesem Postfach abgelehnt. In einer Organisation müssen IMAP und SMTP dafür erlaubt sein.“
- „Die E-Mail wurde vielleicht gesendet“ (20 s, mit **Erneut senden**) und „Die Verbindung zum E-Mail-Server ging verloren, nachdem die Nachricht übergeben war; sie wurde also vielleicht gesendet. Sieh unter Gesendet nach oder frag einen Empfänger, bevor du sie erneut sendest.“
- Derselbe Hinweis mit „Diese Nachricht wurde bereits mit anderem Inhalt gesendet, oder vielleicht gesendet. Sieh unter Gesendet nach, bevor du sie erneut sendest.“
- „Wird noch gesendet“ mit „Diese Nachricht wird noch gesendet. Warte einen Moment und sieh dann unter Gesendet nach.“
- „Nicht gesendet“ mit „Die Nachricht wurde geschlossen, bevor sie gesendet war.“
- „Noch keine Antwort von UniHub“ (20 s): Die Antwort auf **Senden** oder **Später senden** ging unterwegs verloren. Die App fragt den Server erneut, wenn die Verbindung zurückkommt oder die Person auf **Senden** tippt, und sagt dann, was aus der Nachricht wurde: gesendet, geplant oder noch ein Entwurf.
- „Diese Nachricht ist nicht mehr in den Entwürfen“: Sie wurde inzwischen anderswo gesendet, gelöscht oder ersetzt. Der Text bleibt offen und geht als neue Nachricht weiter; Dateien, die nur beim alten Entwurf lagen, sind weg und werden genannt.
- „Der Entwurf wurde woanders geändert“: Ein anderes Fenster oder Gerät hat ihn inzwischen gespeichert. Nichts wurde gesendet oder überschrieben; der Text geht neben jenem Entwurf als neue Nachricht weiter.
- Vor dem Senden: „Wähle ein Konto“, „Füge mindestens einen Empfänger hinzu“, „Gib eine Nachricht ein oder füge einen Anhang hinzu“.
- Die Zustellung hat geklappt, aber die Kopie unter Gesendet nicht: Der Server antwortet „Nachricht gesendet, aber die lokale Kopie unter Gesendet ist fehlgeschlagen. Sende die Nachricht nicht erneut.“ Die App zeigt nur „✓ E-Mail gesendet“.
- Signierte oder verschlüsselte E-Mails: Siehe [S/MIME: Signieren und Verschlüsseln](help:mail-smime).
