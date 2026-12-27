---
id: account-delete
section: account
title-user: Deine Daten oder dein Konto löschen
title-admin: Daten löschen und Konto löschen
search: Konto schließen, Konto entfernen, Konto kündigen, Account löschen, austreten, verlassen, aufhören, alles entfernen, zurücksetzen, von vorn anfangen, alle Kontakte löschen, alle E-Mails löschen, Recht auf Vergessenwerden, DSGVO, dauerhaft, unwiderruflich, Löschen rückgängig machen, Mitgliedschaft beenden, Konto auflösen
---

## user

Was du hier löschst, ist endgültig weg. Es kommt nicht in den Papierkorb, und du kannst es nicht zurückholen. Für eine Kopie vorab siehe [Eine Kopie deiner Daten herunterladen](help:account-export).

**Alles von einer Art**

1. Öffne **Einstellungen** und wähle **Daten löschen**.
2. Tippe neben **Kontakte**, **Kalender und Aufgaben**, **E-Mail-Konten** oder **Aufnahmen** auf **Alles löschen**.

- **Kalender und Aufgaben** löscht auch deine Kalender und Kalenderkonten.
- **E-Mail-Konten** entfernt die Konten und ihre E-Mails aus UniHub. Die E-Mails bei deinem E-Mail-Dienst bleiben.

3. Lies im Fenster, was gelöscht wird. Tippe nur dann auf **Alles löschen**, wenn all das gelöscht werden soll.

Ein Hinweis wie **Alle Kontakte gelöscht** erscheint.

**Dein Konto**

Das löscht dein Konto mit allen E-Mail-Kopien, Kontakten, Kalendern, Aufgaben und Aufnahmen. UniHub-Kalender und Listen, die du mit anderen teilst, bleiben ihnen erhalten. Kalender von Google, Microsoft 365 oder einem anderen Server werden nur aus UniHub entfernt.

1. Öffne **Einstellungen** und wähle **Daten löschen**.
2. Tippe unter **Konto** auf **Konto löschen**.
3. Das Fenster zeigt, welche Kalender und Listen du teilst. Gib dein Passwort ein und tippe auf **Konto löschen**.

UniHub zeigt danach die Anmeldeseite.

### Wenn es nicht klappt

- **Alles löschen** oder **Konto löschen** ist grau: Deine Administration erlaubt das nicht. Frage dort nach.
- **Das ist nicht dein Passwort**: Es wurde nichts gelöscht. Prüfe das Passwort und versuche es erneut.
- Früher Gelöschtes liegt noch unter **Einstellungen** › **Papierkorb**. Für einen einzelnen Eintrag tippst du daneben auf **⋯**, wählst **Endgültig löschen** und tippst dann noch einmal auf **Endgültig löschen**. **Papierkorb leeren** löscht alles, was im Papierkorb liegt.

Verwandt: [Etwas Gelöschtes zurückholen](help:account-bin)

## admin

Personen löschen ihre eigenen Daten unter Einstellungen › Daten löschen: **Alles löschen** pro Modul und **Konto löschen**. Verwaltung › Richtlinien kann beides verbieten: **Einstellungen › Daten löschen** (Papierkorb und Daten) und **Das eigene UniHub-Konto löschen** (Konten). Das Konto einer Person kannst du unter Verwaltung › Personen weiterhin löschen.

### So funktioniert es

- Die vier Aktionen **Alles löschen** nutzen denselben Dienst wie der Weg der Administration. Was sie löschen, kommt nicht in den Papierkorb; was vorher im Papierkorb lag, bleibt dort.
- **Alles löschen** bei Kalender und Aufgaben löscht Termine und Aufgaben samt den Kalendern und Kalenderkonten der Person und hinterlässt einen neuen, leeren UniHub-Kalender.
- **Alles löschen** bei E-Mail-Konten entfernt jedes E-Mail-Konto und die Kopie seiner E-Mails in UniHub. Die E-Mails auf den Servern der Anbieter bleiben unberührt.
- **Konto löschen** verlangt das Passwort. Es löscht den Datensatz der Person und mit ihm ihre Datensätze in allen anderen Tabellen; danach die Dateien: E-Mail-Anhänge, E-Mails im Originalformat, Aufnahmen und Exporte.
- Löscht eine Person ihr eigenes Konto, wird jeder UniHub-Kalender und jede Liste, die sie teilt, zu einem Kalender der Organisation; die Freigaben bleiben, und du findest ihn unter Verwaltung › Kalender. Ihr Dialog zählt sie vorher auf. Löschst du eine Person, fragt der Dialog für jeden geteilten Kalender: jemandem übergeben, zu einem Kalender der Organisation machen oder löschen.
- Geteilte Adressbücher, die die Person verwaltet hat, bleiben; sie gehören der Organisation.
- Ist irgendeine App-Sperre eingeschaltet, verlangt der Abschnitt zuerst das Entsperren.

### Grenzen

- Nichts davon lässt sich rückgängig machen. Nur das Backup des Servers enthält die Daten noch.
- Ist das Löschen von Daten verboten, ist jedes **Alles löschen** ausgegraut, mit „Deine Administration erlaubt nicht, Daten zu löschen.“ Dasselbe gilt, wenn das endgültige Löschen aus dem Papierkorb verboten ist. Für Kalender und E-Mail muss außerdem **Konten entfernen** erlaubt sein; für E-Mail auch **Die Kopie der E-Mails eines Kontos in UniHub löschen**.
- Ist das Löschen des Kontos verboten, ist **Konto löschen** ausgegraut, mit „Deine Administration erlaubt nicht, dein UniHub-Konto zu löschen.“

### Wenn es fehlschlägt

- „Der Inhaber kann nicht gelöscht werden. Übergib die Inhaberschaft zuerst einer anderen Person mit Administratorrechten.“
- „Die letzte aktive Person mit Administratorrechten kann nicht gelöscht werden“: Es muss zuerst eine weitere aktive Person mit Administratorrechten geben.
- „Noch nichts gelöscht“ bei E-Mail: Eine Änderung beim Anbieter ist noch nicht abgeschlossen. Der Hinweis nennt den Grund des Servers.
- „Zu viele Versuche“: Das Passwort war zu oft falsch. Es wurde nichts gelöscht.
