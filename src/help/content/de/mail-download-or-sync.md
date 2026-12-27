---
id: mail-download-or-sync
section: mail
title-user: Download oder Abgleich wählen
title-admin: Download- und Abgleich-Modus
search: spiegeln, in beide Richtungen, lokale Kopie, Kopie behalten, wie Outlook, wie Thunderbird, auf allen Geräten gleich, überall gelöscht, Aufbewahrung, ältere E-Mails fehlen, E-Mails verschwunden, E-Mails weg, Gmail-Labels, Modus wechseln, synchronisieren, Synchronisierung
---

## user

- **Abgleich** verhält sich wie deine anderen E-Mail-Programme. Was du hier liest, mit Stern versiehst, verschiebst oder löschst, ändert sich auch bei deinem E-Mail-Dienst, und umgekehrt.
- **Download** behält eine eigene Kopie. Was du hier liest, mit Stern versiehst, verschiebst oder löschst, bleibt in UniHub, und eine anderswo gelöschte E-Mail bleibt hier. Ein Ordner, den du erstellst, umbenennst, verschiebst oder löschst, ändert sich auch bei deinem E-Mail-Dienst. Die App nennt **Download** experimentell und sagt, dass es kein Backup ist.

Der Wechsel zu **Abgleich** entfernt aus UniHub jede E-Mail, die dein E-Mail-Dienst nicht mehr hat, auch solche, die du dort mit einem anderen Programm gelöscht hast. UniHub kann sie nicht zurückholen. Standardmäßig verschwinden auch E-Mails in Gelöscht und Spam, die älter als einen Monat sind. Exportiere sie vorher, wenn du sie brauchst.

1. Öffne **E-Mail** und tippe auf den Stift neben dem Konto.
2. Wähle unter **Wie soll UniHub mit diesem Konto umgehen?** entweder **Abgleich** oder **Download**.
3. Lies **Vor dem Speichern**. Dort steht, wie viele E-Mails aus UniHub entfernt werden. Mit einem anderen Programm gelöschte E-Mails sind nicht in der Zahl: UniHub kann sie vorher nicht zählen.

![Unter „Vor dem Speichern“ steht, dass 42 E-Mails aus UniHub entfernt werden, darunter die Schaltfläche „Zuerst meine E-Mails exportieren“.](img:mail-download-or-sync-before)

4. Tippe auf **Zuerst meine E-Mails exportieren**, um eine Kopie davon zu behalten.
5. Gib die Adresse des Kontos in das Feld ein, wenn UniHub danach fragt.
6. Tippe auf **Änderungen speichern**.

Bei **Abgleich** legt **E-Mails behalten aus den letzten** fest, wie weit zurück UniHub E-Mails zeigt. Ältere E-Mails bleiben bei deinem E-Mail-Dienst.

### Wenn es nicht klappt

- Eine Auswahl ist grau und hat ein Schloss: Deine Administration hat das festgelegt.
- In einem Konto mit **Abgleich** fehlen ältere E-Mails: Wähle unter **E-Mails behalten aus den letzten** den Eintrag **Alle E-Mails**.
- **Änderungen speichern** bleibt grau: Warte auf die Zahl unter **Vor dem Speichern** und gib dann die Adresse des Kontos ein.

Verwandt: [Ein E-Mail-Konto hinzufügen](help:mail-add-account) · [Eine gelöschte E-Mail zurückholen oder endgültig löschen](help:mail-trash) · [E-Mails bei deinem E-Mail-Dienst löschen, sobald UniHub sie hat](help:mail-server-deletion)

## admin

Je Konto: Stift › **E-Mail-Konto bearbeiten** › **Wie soll UniHub mit diesem Konto umgehen?**. Regeln: Verwaltung › Richtlinien › E-Mail-Konten.

### So funktioniert es

- **Download** importiert und behält. Lesestatus, Sterne, Verschieben und Löschen bleiben in UniHub; Lesestatus und Stern kommen einmal vom Server, beim Import. Auf dem Server gelöschte E-Mails bleiben.
- **Abgleich** überträgt Lesestatus, Sterne, Verschieben und Löschen auf den Server (Löschen verschiebt in dessen Ordner Gelöscht) und übernimmt Änderungen von anderswo. E-Mails, die nachweislich in keinem Serverordner mehr liegen, werden lokal samt Dateien entfernt, im Hintergrund in Stapeln von höchstens 200.
- Der Abgleich hat zwei Zeiträume: **E-Mails behalten aus den letzten** (2 Wochen bis 1 Jahr oder Alle E-Mails; Standard Alle E-Mails) und **Gelöscht und Spam: behalten aus den letzten** (Standard 1 Monat). E-Mails außerhalb eines Zeitraums werden nur lokal entfernt. Ihr Alter ist das Empfangsdatum des Servers (INTERNALDATE).
- Einen Ordner zu erstellen, umzubenennen, zu verschieben oder zu löschen ändert den Server in beiden Modi, ebenso das [Löschen auf dem Server](help:mail-server-deletion).
- **Vor dem Speichern** zählt, was eine Änderung entfernt. E-Mails, die ein anderes Programm auf dem Server gelöscht hat, fehlen in der Zahl, weil ein Konto mit Download nie prüft, welche Nachrichten der Server noch hat; der Abgleich entfernt auch sie. Die Adresse ist nötig beim Wechsel zum Abgleich, wenn etwas entfernt würde, wenn das Zählen fehlschlug oder wenn der Server sie verlangt.
- Der Wechsel vom Abgleich zum Download löscht nichts und verwirft die Bestätigung des Abgleichs; der Wechsel zurück fragt erneut.
- Ein älteres Konto im Abgleich-Modus, das noch nicht bestätigt ist, zeigt „Verhalten wie ein E-Mail-Programm für <Adresse> einschalten:“ mit **Zuerst exportieren** und **Bestätigen…**. Unter „Braucht deine Aufmerksamkeit“ zählt es als „<n> E-Mail-Konten brauchen eine Entscheidung“. Bis dahin bleiben auf dem Server gelöschte E-Mails in UniHub.

### Was du festlegen kannst

- **Neue Konten verwenden**: Eigene Wahl, Download, Herunterladen und beim Anbieter löschen, Abgleich. Im Kontodialog vorausgewählt und gesperrt.
- **Download-Modus**, **Abgleich-Modus**: **Nicht erlaubt** lehnt es ab, ein solches Konto hinzuzufügen oder dorthin zu wechseln. Bestehende Konten funktionieren weiter.

### Wenn es fehlschlägt

- „Es ließ sich nicht prüfen, wie viele E-Mails entfernt würden: <Grund>“: **Erneut versuchen**, oder nach Eingabe der Adresse speichern.
- Gmail, wenn „Alle Nachrichten“ für IMAP ausgeblendet ist: UniHub kann archivierte E-Mails nicht von gelöschten unterscheiden und behält sie. Der Kontodialog und das Fenster **E-Mail-Abgleich** zeigen „In Gmail: Einstellungen → Labels → Alle Nachrichten → In IMAP anzeigen.“
