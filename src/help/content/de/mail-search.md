---
id: mail-search
section: mail
title-user: Eine E-Mail finden
title-admin: E-Mail-Suche: was sie findet
search: Suchleiste, Filter, verlorene E-Mail, E-Mail nicht auffindbar, Nachricht fehlt, alte E-Mail, nach Absender suchen, nach Betreff suchen, from:, Stichwort, Volltext, in Anhängen suchen, Empfänger suchen, in allen Ordnern suchen, Suchoperatoren, erweiterte Suche, Anführungszeichen, Platzhalter
---

## user

1. Öffne **E-Mail** und den Ordner, in dem du suchen willst. **Alle E-Mails** sucht in jedem Ordner.
2. Gib über der Liste etwas in **E-Mails durchsuchen** ein.
3. Öffne eine E-Mail aus der Liste.

Die Liste ändert sich, während du tippst, und zeigt die neueste E-Mail zuerst. Tippe auf das Kreuz im Feld, um wieder den ganzen Ordner zu sehen.

UniHub durchsucht den Betreff, den Namen und die Adresse des Absenders und den Text jeder E-Mail. Ein Teil eines Wortes genügt, und Groß- und Kleinschreibung spielt keine Rolle. Zwei Wörter findet UniHub nur, wo sie genau so zusammenstehen, wie du sie eingibst. Mit einem einzelnen Wort findest du deshalb mehr.

UniHub sucht weder nach Empfängern noch in Anhängen. Suche unter **Gesendet** nach einem Wort aus dem Betreff oder dem Text.

**Nur ungelesene** neben dem Feld lässt nur ungelesene E-Mails in der Liste.

**Du kennst den Ordner oder das Konto nicht?**

Wähle **Alle Konten** und **Alle E-Mails** und suche dann. Oder nimm die **Suche** für ganz UniHub. Sie durchsucht alle Ordner und Konten zugleich und zeigt bis zu sechs E-Mails.

### Wenn es nicht klappt

- **Keine Suchergebnisse**: Gib weniger ein, oder suche in **Alle E-Mails**. Prüfe, ob **Nur ungelesene** aus ist.
- Kein Feld **E-Mails durchsuchen**: Es sind E-Mails angehakt. Entferne die Haken.
- Ohne Verbindung durchsucht UniHub nur die E-Mails, die auf diesem Gerät gespeichert sind.

Verwandt: [Alles in UniHub finden](help:start-search) · [E-Mail-Ordner erstellen, umbenennen und löschen](help:mail-folders) · [Ohne Verbindung lesen](help:start-offline)

## admin

Das Feld **E-Mails durchsuchen** im Kopf der Seite E-Mail filtert die geöffnete Liste. Nichts einzustellen.

### So funktioniert es

- Gesucht wird eine Zeichenfolge, ohne Rücksicht auf Groß- und Kleinschreibung, in vier Feldern: Betreff, Name des Absenders, Adresse des Absenders und Nur-Text-Teil der Nachricht.
- Die ganze Eingabe ist eine Zeichenfolge. Es gibt keine Operatoren, und zwei Wörter treffen nur, wo sie zusammenstehen.
- Der Bereich ist die geöffnete Ansicht: der Ordner (oder **Alle E-Mails**), das Konto (oder **Alle Konten**) und **Nur ungelesene**.
- Eine Suche listet auch zurückgestellte Nachrichten, die die Ordner sonst bis zu ihrer Rückkehr verbergen.
- In der Ansicht mit Unterhaltungen steht eine Unterhaltung in der Liste, wenn eine ihrer Nachrichten passt.
- Ergebnisse: neueste zuerst, 50 je Seite, ohne Anzahl. Die Anfrage geht 0,25 s nach dem letzten Tastendruck an den Server.
- Offline werden dieselben vier Felder in der Offline-Kopie des Geräts durchsucht.

### Grenzen

- Nicht durchsucht: Empfänger (An, Cc, Bcc), Namen und Inhalte von Anhängen.
- Die Suche für alles deckt dieselben vier Felder in allen Ordnern und Konten ab, zeigt aber höchstens 6 E-Mails: [Suche: was sie abdeckt](help:start-search).
