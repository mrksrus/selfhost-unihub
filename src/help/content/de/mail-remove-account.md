---
id: mail-remove-account
section: mail
title-user: Ein E-Mail-Konto entfernen
title-admin: E-Mail-Konten trennen und entfernen
search: Postfach löschen, Verknüpfung aufheben, aus Postfach abmelden, abmelden, nichts mehr empfangen, loswerden, alte Adresse, Postfach auflösen, erneut verbinden, lokale Daten, bereinigen
---

## user

In beiden Fällen bleiben deine E-Mails bei deinem E-Mail-Dienst (zum Beispiel Gmail). Du entscheidest, was mit der Kopie in UniHub geschieht:

- **Trennen und E-Mails behalten**: UniHub holt und sendet für dieses Konto nichts mehr und vergisst sein Passwort. Die E-Mails, die Anhänge und der verknüpfte Kalender bleiben in UniHub.
- **Konto mit seinen E-Mails entfernen**: UniHub löscht seine Kopie der E-Mails, der Anhänge und des verknüpften Kalenders. Das lässt sich nicht rückgängig machen, und nichts kommt in den Papierkorb.

1. Öffne **E-Mail**. Auf dem Telefon tippst du auf den Namen unter dem Seitentitel.
2. Tippe auf das **X** neben dem Konto. Mit der Maus erscheint es, wenn du auf das Konto zeigst.

![Zeigst du auf „Work“, erscheint rechts neben dem Stift das umrandete X.](img:mail-remove-account-x)

3. Wähle **Trennen und E-Mails behalten** oder **Konto mit seinen E-Mails entfernen**.

![Das Fenster „E-Mail-Konto trennen?“ mit „Trennen und E-Mails behalten“ und „Konto mit seinen E-Mails entfernen“.](img:mail-remove-account-choice)

4. Zum Entfernen gibst du die Adresse des Kontos ein und tippst auf **Konto und E-Mails entfernen**.

Ein getrenntes Konto bleibt in der Liste, mit **Getrennt · lokale E-Mails behalten**. Tippe auf seinen Stift, um es wieder zu nutzen. Tippe auf das Mülleimer-Symbol daneben, um seine E-Mails später aus UniHub zu löschen.

### Wenn es nicht klappt

- Eine Auswahl ist grau: Deine Administration erlaubt das nicht.
- **Entfernen blockiert:** oder **Löschen blockiert:**, weil Kalender aus ist: Öffne **Einstellungen** › **Seiten und Module** und schalte **Kalender und Aufgaben** ein. Versuche es dann erneut.
- Blockiert wegen eines ungeklärten Ausgangs: Dein E-Mail-Dienst hat eine Änderung noch nicht bestätigt. Verbinde das Konto erneut und lies dann [Eine Änderung klären, die auf deinen E-Mail-Dienst wartet](help:mail-pending-changes).

Verwandt: [Ein E-Mail-Konto hinzufügen](help:mail-add-account) · [Mehrere E-Mail-Konten nutzen](help:mail-accounts) · [Deine Daten oder dein Konto löschen](help:account-delete)

## admin

E-Mail › **X** neben dem Konto › **E-Mail-Konto trennen?**. Bei einem getrennten Konto ist das X ein Mülleimer-Symbol, das sofort die Bestätigung öffnet.

Konto einer Person: Verwaltung › Personen › die Person › **E-Mail-Konten** › **⋯** › **Trennen, E-Mails behalten** oder **Mit seinen E-Mails entfernen**; bei einem getrennten Konto **Kopie der E-Mails in UniHub löschen**. Dein Passwort ersetzt die eingegebene Adresse, und die Regeln unten gelten dort nicht. Audit: `admin.mail_account_removed`, `admin.mail_account_reset`.

### So funktioniert es

- **Trennen und E-Mails behalten** setzt das Konto auf inaktiv, löscht das gespeicherte Passwort, bricht den Abgleich ab, schaltet das Löschen auf dem Server aus und markiert jede ausstehende Löschung dort als „übersprungen“. E-Mails, Anhänge, S/MIME-Zertifikate und der Verlauf der Vorgänge bleiben. Sicherheitsprotokoll: `mail.account_disconnected`.
- Ein verknüpfter Kalender, der die E-Mail-Anmeldung nutzt (CalDAV, Microsoft, Exchange), hält mit an. Ein Kalender-Abonnement läuft weiter.
- **Konto mit seinen E-Mails entfernen** trennt und entfernt dann endgültig. Eine Datenbank-Transaktion löscht das Konto, seine E-Mail-Zeilen, das verknüpfte Kalenderkonto mit Kalendern und Terminen und die S/MIME-Zertifikate. Anhänge und rohe `.eml`-Dateien werden danach gelöscht; kopiert gerade ein Backup Dateien, wartet das. Das Sicherheitsprotokoll hält die Zahlen fest.
- Beim Anbieter wird in keinem Fall etwas gelöscht. E-Mails kommen nicht nach Einstellungen › Papierkorb.
- Die Bestätigung zählt auf, was wegfällt, und verlangt die Adresse des Kontos. Groß- und Kleinschreibung zählt nicht.

### Was du festlegen kannst

Verwaltung › Richtlinien › Konten. Eine geänderte Regel löscht nichts.

- **Konten entfernen**: **Nicht erlaubt** graut das X und **Trennen und E-Mails behalten** aus.
- **Die Kopie der E-Mails eines Kontos in UniHub löschen**: **Nicht erlaubt** graut das Mülleimer-Symbol und die Schaltfläche der Bestätigung aus.
- **Konto mit seinen E-Mails entfernen** ist grau, sobald eine der beiden Regeln auf **Nicht erlaubt** steht.

### Wenn es fehlschlägt

Die Vorschau meldet „Entfernen blockiert:“ oder „Löschen blockiert:“ und einen dieser Gründe:

- „Dieses Konto hat einen verknüpften Kalender, und Kalender ist ausgeschaltet. Schalte Kalender ein, um ihn mit dem Konto zu löschen.“: Die Person schaltet unter Einstellungen › Seiten und Module **Kalender und Aufgaben** ein.
- „Dieses Konto ist die Quelle von E-Mails, die in einem anderen Konto behalten werden.“
- „Änderungen beim Anbieter haben einen ungeklärten Ausgang. Verbinde das Konto erneut und gleiche sie ab, bevor du endgültig entfernst.“: Die Person verbindet das Konto erneut und klärt dann die Zeilen unter **Änderungen nicht übernommen** im Fenster **E-Mail-Abgleich**. Siehe [Änderungen, die auf den E-Mail-Server warten](help:mail-pending-changes).

Nach der Auswahl:

- „Das Konto wurde getrennt und seine lokalen E-Mails wurden behalten: …“: Das Trennen hat geklappt, das endgültige Entfernen wurde abgelehnt; der Grund folgt.
- „Vorschau des Entfernens konnte nicht geprüft werden.“: Die Vorschau ließ sich nicht lesen.
