---
id: mail-move-delete
section: mail
title-user: Eine E-Mail verschieben, archivieren oder löschen
title-admin: E-Mails verschieben und löschen
search: ablegen, einsortieren, wegräumen, entfernen, Mülleimer, Posteingang aufräumen, Tastatur, Rechtsklick
---

## user

1. Hake die E-Mail in der Liste an: Tippe auf das Kästchen links davon. Hake weitere an, um mehrere auf einmal zu ändern.
2. Tippe auf **Verschieben** und wähle einen Ordner, oder tippe auf **Löschen**. Auf dem Telefon zeigen die Schaltflächen nur Symbole.

Ein Hinweis wie **In Gelöscht verschoben** erscheint. Tippe darin innerhalb von 8 Sekunden auf **Rückgängig**, um die E-Mail an ihren alten Platz zurückzulegen.

- Zum Archivieren verschiebst du die E-Mail ins **Archiv**. Eine eigene Schaltfläche gibt es dafür nicht.
- Eine geöffnete E-Mail hat keine Schaltflächen zum Verschieben oder Löschen. Gehe zurück zur Liste.
- Mit der Maus kannst du auch mit der rechten Taste auf eine E-Mail klicken oder sie auf einen Ordner ziehen.
- Auf dem Telefon kannst du auch wischen: Lies [E-Mails als gelesen oder ungelesen markieren oder mit Stern versehen](help:mail-read-star-swipe).

Eine gelöschte E-Mail liegt in **Gelöscht**, nicht unter **Einstellungen** › **Papierkorb**. Wie du sie zurückholst, steht unter [Eine gelöschte E-Mail zurückholen oder endgültig löschen](help:mail-trash).

### Wenn es nicht klappt

- Im Hinweis steht **Wartet auf den Server**: Dein E-Mail-Dienst hat die Änderung noch nicht bestätigt.
- Unter **Alle Konten** fehlt bei **Verschieben** ein Ordner: Tippe zuerst auf das Konto des Ordners und verschiebe die E-Mail dann.
- Es bleibt dabei: Lies [Eine Änderung klären, die auf deinen E-Mail-Dienst wartet](help:mail-pending-changes).

Verwandt: [E-Mail-Ordner erstellen, umbenennen und löschen](help:mail-folders) · [E-Mails eines Absenders in einen Ordner sortieren](help:mail-sender-rules)

## admin

Für angehakte Zeilen zeigt die Leiste **Gelesen**, **Ungelesen**, **Stern setzen**, **Verschieben** und **Löschen**, in Gelöscht außerdem **Endgültig löschen**. Die geöffnete Nachricht hat keine Schaltfläche zum Löschen, Verschieben oder Archivieren.

### So funktioniert es

- Löschen ist in beiden Modi ein Verschieben nach Gelöscht; bei einem Konto im Abgleich-Modus ist das der Ordner Gelöscht des Servers.
- Eine Nachricht, die in einen Ordner verschoben wird, wird bei einem Konto im Abgleich-Modus auf dem Server verschoben, wenn es den Ordner dort gibt. Bei einem Konto im Download-Modus, einer lokalen Kopie und Legacy-E-Mails bleibt das Verschieben in UniHub.
- Ein Verschieben ändert die Liste sofort; die Annahme durch UniHub und die Bestätigung des Servers folgen. Verschieben braucht natives IMAP MOVE; einen Ersatz durch Kopieren und Löschen gibt es nicht.
- **Rückgängig** wird 8 s lang angeboten und legt jede Nachricht dorthin zurück, wo sie war. Eine Nachricht, die aus Gelöscht heraus verschoben wurde, hat kein Rückgängig.
- Gelöscht eines Kontos im Download-Modus: bleibt bis **Endgültig löschen**. Nichts leert den Ordner von selbst.
- Gelöscht eines Kontos im Abgleich-Modus: Nachrichten in Gelöscht und Spam des Servers, deren Empfangsdatum älter ist als **Gelöscht und Spam: behalten aus den letzten** (Standard 1 Monat), verlassen UniHub und bleiben auf dem Server. Den Ordner Gelöscht des Servers zu leeren ist Sache des Anbieters; UniHub kann eine Nachricht im Abgleich-Modus nicht endgültig löschen.
- **Endgültig löschen** erscheint nur, wenn jede angehakte Nachricht zu einem Konto im Download-Modus gehört und die Regel es erlaubt. Gelöscht wird die Kopie in UniHub; die Kopie auf dem E-Mail-Server bleibt unverändert.
- E-Mails kommen nie nach Einstellungen › Papierkorb.
- Ein Vorgang umfasst 1 bis 500 Nachrichten.

### Was du festlegen kannst

Verwaltung › Richtlinien › Papierkorb und Daten › **Personen dürfen den Papierkorb leeren oder endgültig löschen**. Solange das auf **Nicht erlaubt** steht, können Personen nichts aus Gelöscht eines Kontos im Download-Modus löschen. Der Server setzt das durch.

### Wenn es fehlschlägt

- „Verschieben fehlgeschlagen“ oder „Verschieben in Gelöscht fehlgeschlagen“, mit dem Grund. „Noch keine Antwort von UniHub“: Die Antwort ging verloren.
- „Endgültiges Löschen fehlgeschlagen“ mit „Einige der ausgewählten E-Mails sind nicht verfügbar“, „Nur Nachrichten in Gelöscht eines Kontos im Download-Modus können endgültig gelöscht werden.“ oder „UniHub lädt diesen Ordner noch vom Server herunter. Lösche die Nachricht in ein paar Minuten endgültig.“
- Ein Verschieben, das der Server eines Kontos im Abgleich-Modus nicht bestätigt hat, steht im Fenster **E-Mail-Abgleich**. Siehe [Änderungen, die auf den E-Mail-Server warten](help:mail-pending-changes).
