---
id: admin-microsoft-365-secret
section: admin
title-admin: Microsoft 365: Clientschlüssel, Test und Entfernen
search: Secret abgelaufen, Client Secret, Ablaufwarnung, erneuern, rotieren, neuer Schlüssel, 24 Monate, Microsoft-Postfächer stehen, Outlook-E-Mails kommen nicht, alle Postfächer pausiert, alle neu verbinden, neue App-Registrierung, Mandant wechseln, Azure, Entra, Office 365
---

## user

Die Anmeldung von UniHub bei Microsoft kann nur die Administration verlängern. Frage dort nach, wenn dein Microsoft-365-Postfach stehen geblieben ist.

## admin

Verwaltung › Servereinstellungen › E-Mail-Anbieter › Microsoft 365 › **Öffnen**.

**Einen neuen Clientschlüssel eintragen**

1. Erstelle bei Microsoft in der Registrierung einen neuen geheimen Clientschlüssel und kopiere seinen **Wert**.
2. Trage ihn in UniHub unter **Geheimer Clientschlüssel** ein und sein Datum unter **Schlüssel läuft ab am**.
3. Wähle **Änderungen speichern…**, gib **Dein Passwort** ein und wähle **Registrierung speichern**.
4. Wähle **Test**.

Nach dem Schlüsselwechsel muss sich niemand erneut am Postfach anmelden.

### So funktioniert es

- UniHub kann das Ablaufdatum bei Microsoft nicht lesen; es warnt nach dem Datum, das du einträgst. Alle mit Administratorrechten bekommen die Benachrichtigung „Microsoft-365-Anmeldung“ 30 und 7 Tage vorher, am Tag selbst und höchstens einmal am Tag, solange Microsoft den Clientschlüssel ablehnt.
- Ohne Datum steht auf der Seite „Kein Ablaufdatum eingetragen: UniHub kann nicht vor dem Ablauf warnen.“
- Lehnt Microsoft den Clientschlüssel ab oder ist er abgelaufen, bleiben die Postfächer verbunden, pausieren aber. Sobald du einen neuen Clientschlüssel speicherst, laufen sie weiter.
- **Test** fordert bei Microsoft ein App-Token mit der gespeicherten Client-ID, dem Clientschlüssel und der Mandanten-ID an.
- Bei einer anderen **Anwendungs-ID (Client)** müssen sich alle erneut an ihrem verbundenen Postfach anmelden; die E-Mails bleiben. Beim Speichern erscheint ein gelber Kasten, und du musst bestätigen.
- **Entfernen…**, mit deinem Passwort bestätigt: Niemand kann sich mit Microsoft anmelden, bis wieder eine Registrierung eingetragen ist. Verbundene Postfächer behalten ihre E-Mails, gleichen aber nicht ab und senden nicht, bis eine Registrierung mit derselben Client-ID eingetragen ist.
- Der Clientschlüssel wird verschlüsselt gespeichert und nie wieder angezeigt; lasse das Feld leer, um ihn zu behalten.
- Speichern und Entfernen sind die Sicherheitseinträge `admin.microsoft_registration_changed` und `admin.microsoft_registration_removed`.

### Wenn es fehlschlägt

- Nach **Test** „Microsoft hat den geheimen Clientschlüssel abgelehnt. Kopiere seinen Wert (nicht seine ID) erneut.“: Zeigt Microsoft den Wert nicht mehr an, erstelle einen neuen Clientschlüssel.
- Nach **Test** „Microsoft kennt diese Anwendung in diesem Verzeichnis nicht. Prüfe die Client-ID und die Mandanten-ID.“: Beide stehen bei Microsoft in der Übersicht der Registrierung.
- „Die gespeicherte Adresse, <Adresse>, gehört nicht mehr zu diesem Server. …“: `ALLOWED_ORIGINS` enthält sie nicht mehr. Speichere und ändere den Umleitungs-URI bei Microsoft. Verbundene Postfächer sind nicht betroffen.
