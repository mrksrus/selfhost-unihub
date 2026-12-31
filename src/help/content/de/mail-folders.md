---
id: mail-folders
section: mail
title-user: E-Mail-Ordner erstellen, umbenennen und löschen
title-admin: E-Mail-Ordner
search: verschachtelt, ordnen, aufräumen, Verzeichnis, Favorit, Reihenfolge, anpinnen, fixieren, wird nicht angezeigt, entfernen
---

## user

1. Öffne **E-Mail** und tippe auf das Konto, für das der Ordner gedacht ist.
2. Tippe neben **Ordner** auf das Ordnersymbol mit Zahnrad. Das Fenster **E-Mail-Ordner** öffnet sich.

![Das Ordnersymbol mit Zahnrad neben „Ordner“, über der Ordnerliste.](img:mail-folders-manage-icon)

3. Gib den Namen unter **Neuer Ordner** ein. Soll der Ordner in einem anderen liegen, wähle diesen unter **Innerhalb von**.
4. Tippe auf **Hinzufügen**.

Der Hinweis **Ordner für dieses Konto erstellt** erscheint. Auch dein E-Mail-Dienst bekommt den Ordner; deine anderen E-Mail-Programme zeigen ihn also.

Um einen eigenen Ordner umzubenennen, tippe in **E-Mail-Ordner** auf den Stift daneben. **Verschieben** legt ihn in einen anderen Ordner.

**Einen Ordner oben halten**

Tippe in der Liste auf das Pin-Symbol am Ordner. Er steht dann über **Weitere Ordner**.

**Einen Ordner löschen**

Einen Ordner, den auch dein E-Mail-Dienst hat, löscht UniHub auch dort, samt den E-Mails darin. Das lässt sich nicht rückgängig machen.

1. Tippe in **E-Mail-Ordner** auf das Mülleimer-Symbol neben dem Ordner.
2. Hake **Auch auf dem E-Mail-Server löschen, samt Nachrichten** an.

![Die Frage „Garden club löschen?“ mit angehaktem „Auch auf dem E-Mail-Server löschen, samt Nachrichten“.](img:mail-folders-delete-server)

3. Tippe auf **Auf dem Server und in UniHub löschen**.

Bei einem Ordner, den es nur in UniHub gibt, tippst du auf **Ordner löschen**. Seine E-Mails kommen zurück in den **Posteingang**.

### Wenn es nicht klappt

- **Hinzufügen** ist grau: Du bist in **Alle Konten**. Tippe zuerst auf ein Konto.
- Alles ist grau: Es gibt keine Verbindung. Ordner lassen sich nur online ändern.
- Ein Symbol ist grau: **Posteingang**, **Gesendet** und die anderen Ordner, die UniHub mitbringt, lassen sich nicht umbenennen, verschieben oder löschen.

Verwandt: [Eine E-Mail verschieben, archivieren oder löschen](help:mail-move-delete) · [E-Mails eines Absenders in einen Ordner sortieren](help:mail-sender-rules) · [Mehrere E-Mail-Konten nutzen](help:mail-accounts)

## admin

E-Mail › Ordnersymbol mit Zahnrad neben **Ordner** (zugänglicher Name „Ordner verwalten“, ohne Tooltip) › **E-Mail-Ordner**. Zum Erstellen muss ein Konto ausgewählt sein; in Alle Konten und Legacy ist **Hinzufügen** grau.

### So funktioniert es

- Ein in UniHub erstellter Ordner wird auf dem E-Mail-Server dieses Kontos angelegt, auch im Download-Modus. Auch Umbenennen, Verschieben und Löschen eines Ordners wirken in beiden Modi auf den Server.
- Ordner, die es auf dem Server gibt, werden beim Abgleich verbunden. Gmail-Labels erscheinen als Ordner; Ordner unterhalb von Gmails Ebene „[Gmail]“ lassen sich in UniHub weder verschieben noch umbenennen.
- Die Systemordner (Posteingang, Gesendet, Entwürfe, Archiv, Gelöscht und die übrigen) sind Ansichten von UniHub. Die besonderen Ordner des Servers (Gesendet, Entwürfe, Gelöscht, Spam, Archiv, Alle Nachrichten) werden ihnen über die Kennzeichen des Servers zugeordnet, ohne Kennzeichen über ihre üblichen Namen.
- Wird ein Ordner gelöscht, den es nur in UniHub gibt, kommen seine Nachrichten zurück in den Posteingang, und die Absenderregeln, die dorthin sortieren, zeigen auf den Posteingang.
- Wird ein Ordner auf dem E-Mail-Server gelöscht, gehen die Kopie auf dem Server und ihre Nachrichten mit. Eine Nachricht, die der Server noch an anderer Stelle hat, ein Entwurf oder eine lokale Kopie bleibt und wird neu einsortiert. Unterordner müssen zuerst gelöscht werden.
- Angeheftete Ordner gehören zum E-Mail-Konto, höchstens 100, nicht offline. **Zurücksetzen** löst alle Ordner des Kontos und rührt keinen Ordner und keine Nachricht an.

### Wenn es fehlschlägt

- „Ordner konnte nicht erstellt werden“ mit dem Grund des Servers: „Ein Ordnername darf auf diesem E-Mail-Server kein ‚<Trennzeichen>‘ enthalten.“, „Der Ordnername ist zu lang“ (über 255 Zeichen), „Den Ordner gibt es schon“, „Dieser Ordner des Anbieters ist bereits vorhanden, möglicherweise unter ‚Legacy shared‘. Wähle einen anderen Namen.“ oder „Der E-Mail-Server hat den Ordner nicht erstellt: <Grund>“.
- „Lokal gespeichert. Der E-Mail-Anbieter konnte den Ordner nicht erstellen; der Abgleich mit dem Anbieter besteht noch nicht.“: Den Ordner gibt es nur in UniHub.
- Umbenennen oder Verschieben ist grau, der Tooltip nennt den Grund: „Systemordner lassen sich nicht verschieben oder umbenennen“, „Ein Ordner dieses Kontos wird noch verschoben“, „Benenne diesen Ordner bei deinem E-Mail-Anbieter um oder verschiebe ihn dort“ (Ordner, die der Server als besondere kennzeichnet, etwa Spam), „Nur ein Ordner auf einem E-Mail-Server lässt sich verschieben“.
- „Wartet auf den E-Mail-Server. Bleibt das so, gleiche das Konto ab.“: Der Server hat auf eine Ordneränderung noch nicht geantwortet.
- „<Name> wurde nur auf einigen Servern gelöscht“ oder „<Name> wurde vielleicht nicht gelöscht“: Der Dialog nennt das Ergebnis je Server.
