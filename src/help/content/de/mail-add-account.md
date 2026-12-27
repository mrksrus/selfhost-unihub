---
id: mail-add-account
section: mail
title-user: Ein E-Mail-Konto hinzufügen
title-admin: E-Mail-Konten: Hinzufügen, Modi und Anmeldung
search: Postfach, E-Mail verbinden, E-Mail einrichten, Kontoeinrichtung, Gmail, GMX, Web.de, T-Online, IONOS, Strato, Freenet, Posteo, mailbox.org, Outlook, Outlook.com, Hotmail, Office 365, Yahoo, iCloud, Exchange, IMAP, SMTP, POP3, App-Passwort, zweites Konto, weitere Adresse, mehrere Konten, Mailkonto, Postfach einbinden, Google Workspace, Passwort falsch, Anmeldung fehlgeschlagen, Login, einloggen, Sammelpostfach, Sammelposteingang, synchronisieren, Synchronisierung
---

## user

1. Öffne **E-Mail**.
2. Tippe neben **Konten** auf **+** oder auf **E-Mail-Konto hinzufügen**. Auf dem Telefon tippst du zuerst auf den Namen unter dem Seitentitel.

![Das umrandete Pluszeichen steht rechts neben „Konten“ über „Alle Konten“.](img:mail-add-account-plus)

3. Öffne **E-Mail-Anbieter**.

![Im Fenster „E-Mail-Konto hinzufügen“ ist die Liste „E-Mail-Anbieter“ geöffnet.](img:mail-add-account-services)

**Bei Google oder Microsoft anmelden**

4. Wähle **Gmail (mit Google anmelden)** oder **Microsoft 365 (mit Microsoft anmelden)**.
5. Wähle **Abgleich**, damit deine anderen E-Mail-Programme dieselben Änderungen zeigen. Löschst du hier eine E-Mail, ist sie dann auch dort gelöscht.

![Im Fenster zum Hinzufügen eines E-Mail-Kontos ist unter der Frage, wie UniHub das Konto behandeln soll, „Abgleich“ ausgewählt, daneben steht „Download“.](img:mail-add-account-mode)

6. Tippe auf **Mit Google anmelden** oder **Mit Microsoft anmelden**.
7. Melde dich auf der Seite an, die sich öffnet. Lasse bei Google das Häkchen für E-Mails stehen. In der Android-App schließt du die Anmeldung im Browser deines Telefons ab und kehrst dann zu UniHub zurück.

**Mit Passwort verbinden**

4. Wähle deinen E-Mail-Dienst. Steht er nicht in der Liste, wähle **Andere (eigenes IMAP/SMTP)**.
5. Gib **E-Mail-Adresse**, **Benutzername** (meist deine E-Mail-Adresse) und **Passwort** ein. Ist **IMAP-Server** oder **SMTP-Server** leer, frage deinen E-Mail-Dienst, was dort hingehört.
6. Wähle **Abgleich**, damit deine anderen E-Mail-Programme dieselben Änderungen zeigen. Löschst du hier eine E-Mail, ist sie dann auch dort gelöscht.
7. Tippe auf **Konto hinzufügen**.

Dein Konto steht jetzt unter **Konten**. Es kann etwas dauern, bis die ersten E-Mails erscheinen. Wiederhole die Schritte für ein weiteres Konto. **Alle Konten** zeigt alle deine E-Mails zusammen.

### Wenn es nicht klappt

- **Die Google-Anmeldung ist auf diesem Server nicht eingerichtet**: Frage deine Administration. Oder wähle **Gmail (App-Passwort)**.
- Passwort abgelehnt: Gmail verlangt ein App-Passwort, Yahoo manchmal auch. Du erstellst es in deinem Google- oder Yahoo-Konto.
- **+** oder **Abgleich** ist grau: Deine Administration erlaubt das nicht. Frage dort nach.

Verwandt: [Download oder Abgleich wählen](help:mail-download-or-sync) · [Ein E-Mail-Konto entfernen](help:mail-remove-account)

## admin

Jede Person fügt ihre Konten selbst hinzu: E-Mail › **+** neben **Konten** › **E-Mail-Konto hinzufügen**.

### So funktioniert es

- Die Anbieterauswahl trägt nur Hostnamen und Ports ein; aus der Adresse wird nichts ermittelt. **Exchange (lokal betrieben)** und **Andere (eigenes IMAP/SMTP)** lassen die Hostnamen leer, die Ports sind 993 und 587.
- UniHub testet die Verbindung, bevor es etwas speichert. Lässt sich ein Zertifikat nicht prüfen, erscheint **Echtheit des E-Mail-Servers bestätigen** mit den Fingerabdrücken; ein akzeptierter Fingerabdruck bleibt für dieses Konto gespeichert.
- Passwörter und Token werden verschlüsselt gespeichert. Ein Konto mit Anmeldung bei Google oder Microsoft speichert Token und kein Passwort.
- Die beiden Einträge mit Anmeldung brauchen die OAuth-Registrierung des Anbieters unter Verwaltung › Servereinstellungen › E-Mail-Anbieter. Eine Anmeldung muss innerhalb von zehn Minuten im selben Browser abgeschlossen werden. Die Android-App öffnet dafür den Browser des Telefons.
- Im **Abgleich** übernimmt UniHub den Stand des E-Mail-Servers und überträgt Lesestatus, Sterne, Verschiebungen und Löschungen dorthin; Löschen verschiebt die Nachricht in den Ordner Gelöscht des Postfachs. **Download** legt eine eigene Kopie an und lässt die E-Mails auf dem Server, wie sie sind. Nur mit **E-Mails nach dem Download auf dem Server löschen** löscht UniHub dort, zehn Minuten nach dem Download.
- Ein neues Konto beginnt im Download-Modus, sofern keine Regel den Modus vorgibt. Wer den Modus später ändert, bestätigt das mit der Adresse des Kontos.
- Ein Konto mit Passwort auf imap.gmail.com oder outlook.office365.com lässt sich in seinem Bearbeiten-Dialog auf die Anmeldung umstellen: **Stattdessen mit Google anmelden**, **Stattdessen mit Microsoft anmelden**.
- **Trennen und E-Mails behalten** behält die Kopie in UniHub; **Konto mit seinen E-Mails entfernen** löscht sie. Die E-Mails beim Anbieter bleiben in beiden Fällen.

### Was du festlegen kannst

Verwaltung › Richtlinien: ob Personen Konten hinzufügen, entfernen und zurücksetzen dürfen, welche Modi erlaubt sind, welchen Modus neue Konten bekommen (vorgegeben und für die Person gesperrt) und ob heruntergeladene E-Mails beim Anbieter gelöscht werden müssen. Was eine Regel verbietet, ist grau und zeigt den Grund.

### Grenzen

- **Microsoft 365 (mit Microsoft anmelden)** ist experimentell: noch nicht mit einer echten Microsoft-Organisation getestet. Der Dialog sagt das.
- **Download** ist experimentell und kein Backup.
- Kein POP3. Konten mit Passwort nutzen IMAP und SMTP.

### Wenn es fehlschlägt

- „E-Mail-Konto konnte nicht hinzugefügt werden“: Lies die Meldung, die dabeisteht, und prüfe dann Benutzername, Passwort, Hostnamen und Ports. Gmail mit Passwort braucht ein App-Passwort, Yahoo manchmal auch.
- „Die Google-Anmeldung ist auf diesem Server nicht eingerichtet.“: Trage den OAuth-Client ein. Siehe [Google-Anmeldung für Postfächer](help:admin-google-sign-in).
- In der Zeile des Kontos steht „Erneut anmelden · Konto bearbeiten“: Die Person tippt auf den Stift neben dem Konto und meldet sich erneut an. Die E-Mails bleiben.
