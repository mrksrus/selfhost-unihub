---
id: account-export
section: account
title-user: Eine Kopie deiner Daten herunterladen
title-admin: Meine Daten exportieren
search: Takeout, Datenexport, Daten sichern, meine Daten sichern, Sicherung, Archiv, DSGVO, Datenübertragbarkeit, Datenauskunft, UniHub verlassen, zu anderer App wechseln, umziehen, eml, vcf, ics, vCard, iCalendar, ZIP lässt sich nicht öffnen, Export-Passwort verloren, E-Mails herunterladen, Kontakte herunterladen, Datenmitnahme, Anbieterwechsel
---

## user

1. Öffne **Einstellungen** und wähle **Meine Daten exportieren**.
2. Wähle unter **Was exportiert wird**, was die Kopie enthalten soll.
3. Enthält die Kopie E-Mails oder Kalender, schalte **Auch E-Mails und Kalendereinträge einschließen, die meine Anbieter ebenfalls haben** ein. Sonst können E-Mails und Kalender fehlen, die auch bei Gmail oder einem anderen Dienst liegen.
4. Tippe auf **Export erstellen**. Der Export erscheint unter **Exporte auf diesem Server**.
5. Ist er bereit, tippe auf **Herunterladen** und dann auf **Passwort anzeigen**.
6. Tippe auf **Als Datei speichern**, oder auf **Kopieren** und füge das Passwort an einem sicheren Ort ein. UniHub zeigt es nur einmal.

![Im Fenster „Export-Passwort“ steht ein Beispielpasswort über „Kopieren“ und „Als Datei speichern“.](img:account-export-password)

7. Tippe auf **Export herunterladen**.

Du bekommst eine ZIP-Datei. Öffne sie mit 7-Zip, Keka, Ark oder WinRAR und dem Passwort.

Chats, das, was andere mit dir teilen, deine Einstellungen und der Papierkorb sind nicht darin. In UniHub zurückladen lässt sich die Datei nicht. Lade sie innerhalb von 7 Tagen herunter.

### Wenn es nicht klappt

- Du siehst nur README.txt: Nimm eines der vier Programme oben statt des Windows-Explorers oder des Archivierungsprogramms von macOS.
- **Das Passwort wurde bereits angezeigt und lässt sich nicht noch einmal anzeigen.**: Tippe auf **Schließen**. Hast du das Passwort nicht mehr, tippe beim Export auf **Löschen** und erstelle einen neuen.
- **Export erstellen** ist grau, und dabei steht, dass deine Administration es nicht erlaubt: Frage dort nach.
- **Export erstellen** ist grau, und kein Grund steht dabei: Wähle etwas unter **Was exportiert wird**.

Verwandt: [Deine Daten oder dein Konto löschen](help:account-delete) · [Etwas Gelöschtes zurückholen](help:account-bin)

## admin

Jede Person: Einstellungen › Meine Daten exportieren › **Export erstellen**. Eine Regel unter Verwaltung › Richtlinien kann das verbieten. Unter Verwaltung › Personen › die Person siehst du ihre Exporte (Anzahl, Größe, Datum) und kannst einen löschen; das Passwort und die Datei siehst du nie.

### So funktioniert es

- Ein Export ist eine Datei, `unihub-export-<Datum>.zip`: eine AES-verschlüsselte ZIP-Datei, die eine gewöhnliche ZIP-Datei enthält. Darin: `Mail/<Konto>/<Ordner>/… .eml`, `Contacts/Contacts.vcf` (vCard 4.0, mit Fotos), `Calendars/<Kalender>.ics` (Termine, Wiederholungen, Aufgaben als VTODO, Unteraufgaben), `Recordings/` und `Music/` (die Dateien wie hochgeladen) und `README.txt`.
- Ist **E-Mail** gewählt, sind E-Mails von Konten im Download-Modus in jedem Fall enthalten. **Auch E-Mails und Kalendereinträge einschließen, die meine Anbieter ebenfalls haben** nimmt die E-Mails der Konten im Abgleich-Modus und die Kalender der Kalenderserver dazu.
- Das Passwort hat 256 Zufallsbits. Es bleibt versiegelt, bis es einmal angezeigt wird, und wird dann vergessen.
- Die Dateien liegen unter `/app/uploads/exports/<Person>/` oder unter `DATA_EXPORT_ROOT`, nie in einem Backup, und werden 7 Tage, nachdem sie bereit sind, entfernt.
- Pro Person kann immer nur ein Export laufen. Die Installation erstellt Exporte nacheinander; die übrigen zeigen „Wartet“.
- Der Download ist ein Ticket, das an die Person und die Sitzung gebunden ist. Ein abgebrochener Download lässt sich fortsetzen.
- Ist irgendeine App-Sperre eingeschaltet, verlangt der Abschnitt zuerst das Entsperren.

### Grenzen

- Nie im Export: Chats, was andere mit der Person teilen (ein geteiltes Adressbuch, ein Kalender einer Gruppe oder der Organisation), Einstellungen, der Papierkorb, das Sicherheitsprotokoll und das Aktivitätsprotokoll.
- Der Export ist kein Backup und lässt sich nicht wieder in UniHub laden.
- Der Windows-Explorer und das Archivierungsprogramm von macOS können die AES-verschlüsselte Datei nicht öffnen; sie zeigen nur README.txt.
- Für große Exporte muss der Reverse Proxy `/api/files/tickets/` ungepuffert durchreichen.

### Wenn es fehlschlägt

- **Export erstellen** ist ausgegraut, mit „Deine Administration erlaubt nicht, deine Daten zu exportieren.“: die Regel. Früher erstellte Exporte lassen sich weiter herunterladen und löschen.
- „Ein Export wird bereits erstellt. Warte, bis er fertig ist, oder brich ihn ab, bevor du einen neuen startest.“: **Stoppen** beendet den laufenden.
- „Das Passwort wurde bereits angezeigt und lässt sich nicht noch einmal anzeigen.“: Ohne das Passwort lässt sich der Export nicht öffnen. Die Person löscht ihn und erstellt einen neuen.
