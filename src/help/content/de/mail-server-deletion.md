---
id: mail-server-deletion
section: mail
title-user: E-Mails bei deinem E-Mail-Dienst löschen, sobald UniHub sie hat
title-admin: Löschen auf dem Server nach dem Download
search: Platz schaffen, Postfach voll, Kontingent, Speicher voll, vom Server entfernen, nur in UniHub behalten, auf dem Server lassen, POP3, lokal archivieren, Postfach leeren, einzige Kopie, überfüllt
---

## user

Zehn Minuten nach dem Einschalten beginnt UniHub, E-Mails bei deinem E-Mail-Dienst (zum Beispiel Gmail) zu löschen. Es löscht jede E-Mail, die es schon kopiert hat, nicht nur neue. Jede neue E-Mail folgt, sobald UniHub sie kopiert hat.

Die Kopie in UniHub kann danach die einzige sein, die du hast. Die App nennt das experimentell und sagt, dass Download kein Backup ist. Es geht nur bei einem Konto mit **Download**.

1. Öffne **E-Mail** und tippe auf den Stift neben dem Konto.
2. Prüfe unter **Wie soll UniHub mit diesem Konto umgehen?**, ob **Download** gewählt ist.
3. Hake **E-Mails nach dem Download auf dem Server löschen** an.

![„E-Mails nach dem Download auf dem Server löschen“ ist angehakt, darunter der Hinweis „Experimentell“.](img:mail-server-deletion-tick)

4. Tippe auf **Änderungen speichern**. Jetzt beginnen die zehn Minuten.

Unter dem Namen des Kontos steht **Löschen auf dem Server eingereiht bis** und die Zeit, zu der das Löschen beginnt.

Um das zu beenden, entferne den Haken und tippe auf **Änderungen speichern**. Vor Ablauf der zehn Minuten wird nichts gelöscht. Auch der Wechsel zu **Abgleich** und das Trennen des Kontos schalten das Löschen aus.

### Wenn es nicht klappt

- Statt des Kästchens steht dort **Speichere zuerst den Download-Modus.**: Tippe auf **Änderungen speichern** und öffne das Konto erneut.
- Das Kästchen ist grau und hat ein Schloss: Deine Administration hat das festgelegt.
- Es wird nichts gelöscht: Öffne **Einstellungen** › **Seiten und Module** und prüfe, ob bei **E-Mail** die **Arbeit im Hintergrund** eingeschaltet ist. Gmail archiviert eine E-Mail manchmal, statt sie zu löschen.

Verwandt: [Download oder Abgleich wählen](help:mail-download-or-sync) · [Ein E-Mail-Konto entfernen](help:mail-remove-account)

## admin

Stift › **E-Mail-Konto bearbeiten** › **E-Mails nach dem Download auf dem Server löschen**. Nur im Download-Modus, standardmäßig aus.

### So funktioniert es

- Das Speichern mit gesetztem Haken startet eine Frist von 10 Minuten für das Konto und reiht jede vollständig importierte Nachricht ein, zu der ein rohes `.eml`-Archiv gespeichert ist. Nach der Frist werden die eingereihten Nachrichten auf dem Server gelöscht. Jede später importierte Nachricht wird beim Eintreffen eingereiht; eine Frist je Nachricht gibt es nicht.
- Jede Nachricht wird über ihre IMAP-UID in ihrem Quellordner gelöscht. Ohne UID-gebundenes Expunge löscht UniHub nicht.
- Die Einstellung des Kontos wird vor jeder Nachricht erneut geprüft.
- Das Löschen wartet, solange ein Abgleich läuft und solange die **Arbeit im Hintergrund** von E-Mail aus ist.
- Ein Moduswechsel schaltet es aus. Das Trennen schaltet es aus und markiert jede ausstehende Löschung als „übersprungen“.
- Bei einem Konto, das gerade vom Abgleich zum Download wechselt, steht statt des Kästchens: „Speichere zuerst den Download-Modus. Das Löschen auf dem Server bleibt aus; du kannst es danach in diesen Einstellungen einschalten.“
- Der Dialog warnt: „Die lokale Kopie kann deine einzige verbleibende E-Mail werden. Backups enthalten dann immer die E-Mails dieses Kontos.“
- Zustand unter dem Namen des Kontos: „Löschen auf dem Server eingeschaltet“, „Löschen auf dem Server eingereiht bis <Zeit>“, „Löschen auf dem Server läuft“, „Löschen auf dem Server ausstehend: <n>“, „Löschen auf dem Server fehlgeschlagen: <n>“.

### Was du festlegen kannst

Verwaltung › Richtlinien › E-Mail-Konten:

- **Heruntergeladene E-Mails beim Anbieter löschen**: **Eigene Wahl**, **Nicht erlaubt** oder **Für neue Konten erforderlich**. Nicht erlaubt: Konten, die beim Anbieter löschen, löschen dort nicht mehr. Erforderlich: Das Kästchen ist angehakt und gesperrt, nur bei einem neuen Konto im Download-Modus.
- **Neue Konten verwenden** › **Herunterladen und beim Anbieter löschen** hakt es ebenso an und sperrt es.

### Grenzen

- Gmail archiviert manchmal, statt zu löschen.
- Der Download-Modus ist experimentell: „Kein Backup, und UniHub hat noch keinen verlässlichen Export. Verwende es nur für E-Mails, deren Verlust du verkraften kannst.“

### Wenn es fehlschlägt

- „Das automatische Löschen auf dem Server gibt es im Abgleich-Modus nicht.“: Das Konto ist im Abgleich-Modus.
- „Speichere zuerst den Download-Modus und schalte danach, wenn gewünscht, das Löschen auf dem Server ausdrücklich ein.“: Speichere den Modus und hake dann das Kästchen an.
- Bei einem gesperrten Kästchen steht „Deine Administration erlaubt nicht, E-Mails beim Anbieter zu löschen.“ oder „Neue E-Mail-Konten löschen heruntergeladene E-Mails beim Anbieter, wie von der Administration verlangt.“
