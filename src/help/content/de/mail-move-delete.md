---
id: mail-move-delete
section: mail
title-user: Eine E-Mail verschieben, archivieren oder löschen
title-admin: E-Mails verschieben und löschen
search: ablegen, einsortieren, wegräumen, entfernen, Mülleimer, Posteingang aufräumen, Tastatur, Rechtsklick, Massenlöschung
---

## user

1. Hake die E-Mail in der Liste an: Tippe auf das Kästchen links davon. Hake weitere an, um mehrere auf einmal zu ändern.
2. Tippe auf **Verschieben** und wähle einen Ordner, oder tippe auf **Löschen**. Auf dem Telefon zeigen die Schaltflächen nur Symbole.

Ein Hinweis wie **In Gelöscht verschoben** erscheint. Tippe darin innerhalb von 8 Sekunden auf **Rückgängig**, um die E-Mail an ihren alten Platz zurückzulegen.

- Zum Archivieren verschiebst du die E-Mail ins **Archiv**. Eine eigene Schaltfläche gibt es dafür nicht.
- Eine geöffnete E-Mail hat keine Schaltflächen zum Verschieben oder Löschen. Gehe zurück zur Liste.
- Mit der Maus kannst du auch mit der rechten Taste auf eine E-Mail klicken oder sie auf einen Ordner ziehen.
- Auf dem Telefon kannst du auch wischen: Lies [Auf dem Telefon über E-Mails wischen](help:mail-swipe).

Eine gelöschte E-Mail liegt in **Gelöscht**, nicht unter **Einstellungen** › **Papierkorb**. Wie du sie zurückholst, steht unter [Eine gelöschte E-Mail zurückholen oder endgültig löschen](help:mail-trash).

### Wenn es nicht klappt

- Im Hinweis steht **Wartet auf den Server**: Dein E-Mail-Dienst hat die Änderung noch nicht bestätigt. Bleibt es dabei, lies [Eine Änderung klären, die auf deinen E-Mail-Dienst wartet](help:mail-pending-changes).
- Unter **Alle Konten** fehlt bei **Verschieben** ein Ordner: Tippe zuerst auf das Konto des Ordners und verschiebe die E-Mail dann.
- Unter **Verschieben** fehlt **Archiv**: Dein E-Mail-Dienst hat keinen solchen Ordner. Lege dort einen mit dem Namen „Archive“ an; nach dem nächsten Abgleich erscheint er hier.

Verwandt: [E-Mail-Ordner erstellen, umbenennen und löschen](help:mail-folders) · [E-Mails eines Absenders in einen Ordner sortieren](help:mail-sender-rules)

## admin

Für angehakte Zeilen zeigt die Leiste **Gelesen**, **Ungelesen**, **Stern setzen**, **Verschieben** und **Löschen**, in Gelöscht außerdem **Endgültig löschen**. Die geöffnete Nachricht hat keine Schaltfläche zum Löschen, Verschieben oder Archivieren.

### So funktioniert es

- Löschen ist in beiden Modi ein Verschieben nach Gelöscht; bei einem Konto im Abgleich-Modus ist das der Ordner Gelöscht des Servers. Kennzeichnet der Server keinen, nimmt UniHub einen Ordner mit einem üblichen Namen, etwa „Papierkorb“ oder „INBOX.Trash“. Gibt es keinen, legt das erste Löschen ihn an (nicht bei Gmail).
- Hat UniHub diesen Ordner schon vorher als gewöhnlichen Ordner gezeigt, bleibt er einer. Gelöschte E-Mails kommen dann dorthin statt nach **Gelöscht**, und Nachrichten darin lassen sich nicht noch einmal löschen.
- Bei einem Konto im Abgleich-Modus verschiebt UniHub eine Nachricht auch auf dem Server, sofern es den Zielordner dort gibt. Bei einem Konto im Download-Modus, einer lokalen Kopie und Legacy-E-Mails bleibt die Änderung in UniHub.
- Ein Verschieben ändert die Liste sofort; die Annahme durch UniHub und die Bestätigung des Servers folgen. Verschieben braucht natives IMAP MOVE; einen Ersatz durch Kopieren und Löschen gibt es nicht.
- **Rückgängig** wird 8 s lang angeboten und legt jede Nachricht dorthin zurück, wo sie war. Eine Nachricht, die aus Gelöscht heraus verschoben wurde, hat kein Rückgängig.
- Gelöscht eines Kontos im Download-Modus: Nachrichten bleiben dort, bis die Person **Endgültig löschen** wählt. Nichts leert den Ordner von selbst.
- Gelöscht eines Kontos im Abgleich-Modus: Für Nachrichten in Gelöscht und Spam des Servers zählt das Empfangsdatum. Ist es älter als **Gelöscht und Spam: behalten aus den letzten** (Standard 1 Monat), entfernt UniHub nur seine Kopie; auf dem Server bleiben sie. Den Ordner Gelöscht des Servers zu leeren ist Sache des Anbieters. UniHub kann eine Nachricht im Abgleich-Modus nicht endgültig löschen.
- **Endgültig löschen** erscheint nur, wenn jede angehakte Nachricht zu einem Konto im Download-Modus gehört und die Regel es erlaubt. Gelöscht wird die Kopie in UniHub; die Kopie auf dem E-Mail-Server bleibt unverändert.
- E-Mails kommen nie nach Einstellungen › Papierkorb.
- Ein Vorgang umfasst 1 bis 500 Nachrichten.

### Was du festlegen kannst

Verwaltung › Richtlinien › Papierkorb und Daten › **Personen dürfen den Papierkorb leeren oder endgültig löschen**. Solange das auf **Nicht erlaubt** steht, können Personen nichts aus Gelöscht eines Kontos im Download-Modus löschen. Der Server setzt das durch.

### Wenn es fehlschlägt

- „Verschieben fehlgeschlagen“ oder „Verschieben in Gelöscht fehlgeschlagen“, mit dem Grund. „Noch keine Antwort von UniHub“: Die Antwort ging verloren.
- „Auf dem E-Mail-Server von … gibt es keinen Ordner „Trash“. Lege ihn dort an, gleiche das Konto ab und versuche es erneut.“: Der Server hat das Anlegen abgelehnt, oder es ist ein Gmail-Konto, das seinen Papierkorb vor IMAP verbirgt.
- „Endgültiges Löschen fehlgeschlagen“ mit „Einige der ausgewählten E-Mails sind nicht verfügbar“, „Nur Nachrichten in Gelöscht eines Kontos im Download-Modus können endgültig gelöscht werden.“ oder „UniHub lädt diesen Ordner noch vom Server herunter. Lösche die Nachricht in ein paar Minuten endgültig.“
- Ein Verschieben, das der Server eines Kontos im Abgleich-Modus nicht bestätigt hat, steht im Fenster **E-Mail-Abgleich**. Siehe [Änderungen, die auf den E-Mail-Server warten](help:mail-pending-changes).
