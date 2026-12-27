---
id: admin-add-person
section: admin
title-admin: Eine Person hinzufügen
search: Benutzer anlegen, neuer Benutzer, Nutzer, User, einladen, Einladung, Einladungscode, Einladungslink, Onboarding, neue Mitarbeiterin, neuer Mitarbeiter, neues Konto, Mitarbeiterkonto, Zugang erstellen, Einrichtungslink, Anfangspasswort, Rollen, Passwort zurücksetzen, Passwort vergessen, 2FA zurücksetzen, deaktivieren, sperren, Offboarding, Austritt, Benutzer löschen
---

## user

Personen fügt nur die Administration hinzu. Frage dort nach.

## admin

Verwaltung › Personen › **Person hinzufügen**.

1. Gib **E-Mail** und **Name** ein und wähle **Rolle** und **Gruppen**. **Administration** kann nur der Inhaber wählen.
2. Wähle unter **Zugang für die Person** den **Einrichtungslink** (die Person wählt ihr Passwort selbst) oder ein **Anfangspasswort**: Gib es unter **Passwort der Person** ein (mindestens so lang, wie die Regeln verlangen) und teile es ihr mit.

![Unter „Zugang für die Person“ ist „Anfangspasswort“ ausgewählt und das Feld „Passwort der Person“ zu sehen.](img:admin-add-person-how)

3. Beim Einrichtungslink: Hake **Link zusätzlich per E-Mail senden** an, wenn der E-Mail-Versand des Servers eingerichtet ist.
4. Gib **Dein Passwort** ein und wähle **Person hinzufügen**.
5. Hast du **Einrichtungslink** gewählt und UniHub hat ihn nicht per E-Mail verschickt, wähle jetzt **Link kopieren** und sende ihn der Person. UniHub zeigt ihn nicht noch einmal an.

Das Konto besteht sofort; du kannst es also in Gruppen aufnehmen und seine E-Mail-Konten einrichten, bevor die Person kommt.

### So funktioniert es

- Ein Einrichtungslink gilt einmal, 7 Tage lang. Der Server speichert nur einen Hash davon. Ein neuer Link ersetzt den alten, und das Wiederherstellen eines Server-Backups löscht alle Links.
- Die Liste zeigt „Eingeladen“, solange ein Link wartet, und „Nicht eingerichtet“, wenn die Person weder ein Passwort noch einen gültigen Link hat.
- Nur der Inhaber vergibt und entzieht Administratorrechte, übergibt die Inhaberschaft und ändert Anmeldung oder Daten anderer Personen mit Administratorrechten. Mitglieder haben keine Verwaltungsrechte.
- Das Menü in der Zeile einer Person und ihre Seite haben außerdem **Neuer Einrichtungslink**, **Passwort setzen** (später **Neues Passwort setzen**), **2FA zurücksetzen**, **Zur Administration hinzufügen** (nur der Inhaber), **Deaktivieren** und **Person löschen**.
- **Deaktivieren** meldet die Geräte der Person ab. Ihre Daten, ihre Gruppen und ihre Rolle als Leitung einer Gruppe bleiben. **Person löschen** entfernt die Person und ihre Daten.
- Vor dem Deaktivieren oder Löschen entscheidest du für jeden Kalender, den die Person teilt, ob du ihn in einen Kalender der Organisation umwandelst, jemandem übergibst oder löschst; vor dem Deaktivieren kannst du ihn auch unverändert lassen.
- UniHub verschickt pro Stunde höchstens 6 E-Mails mit Einrichtungslink an dieselbe Adresse.

### Wenn es fehlschlägt

- „Der E-Mail-Versand ist nicht eingerichtet (Servereinstellungen › E-Mail-Versand).“: Richte ihn ein, oder kopiere den Link und sende ihn selbst.
- „Die E-Mail konnte nicht gesendet werden.“: Kopiere den Link und sende ihn selbst.
- Die Person sieht „Dieser Einrichtungslink funktioniert nicht“: Der Link wurde benutzt, ersetzt, widerrufen oder ist älter als 7 Tage. Steht bei der Person „Eingeladen“ oder „Nicht eingerichtet“, wähle im Zeilenmenü **Neuer Einrichtungslink** und sende nur den neuen. Hat sie schon ein Passwort, nimm **Neues Passwort setzen**.
