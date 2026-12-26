---
id: admin-chat
section: admin
title-admin: Chat: Aufbewahrung und was die Administration nicht lesen kann
search: alte Nachrichten löschen, automatisch löschen, selbstlöschende Nachrichten, Nachrichtenverlauf, Chat-Archiv, Compliance, E-Discovery, Legal Hold, Chats mitlesen, Chat überwachen, Moderation, Datenschutz, E2EE, Ende-zu-Ende, Upload-Limit
---

## user

Deine Chats kann deine Administration weder auf ihren Seiten noch in einem Backup lesen. Sie entscheidet, wie lange Chat-Nachrichten aufbewahrt werden. Was sie sonst kann: [Herausfinden, was deine Administration sehen und tun kann](help:account-what-admin-sees).

## admin

Verwaltung › Richtlinien › **Chat**. Neben der Aufbewahrung enthält der Bereich **Online-Status**, **Lesebestätigungen**, **Größte Datei in einem Chat** (10, 25, 50 oder 100 MB), **Wen Mitglieder zu einem Gruppenchat hinzufügen dürfen** und **Anrufe** ([Anrufe: was Server und Reverse-Proxy brauchen](help:admin-calls)). Wie sich die Werte ergeben: [Regeln für alle und für Gruppen](help:admin-rules).

**Die Aufbewahrung von Nachrichten verkürzen**

Eine kürzere Zeit löscht ältere Nachrichten und ihre Dateien für alle im Chat, auch dort, wo Personen nicht endgültig löschen dürfen. Nur ein vorher erstelltes Backup des Servers enthält sie noch, verschlüsselt, solange es aufbewahrt wird.

1. Wähle unter **Chat-Nachrichten löschen nach** 365, 180, 90 oder 30 Tage anstelle von **Nie** (Standard).
2. Lies, wie viele Nachrichten und Dateien älter sind.
3. Trage DELETE in das Feld **Gib DELETE ein, um zu bestätigen** ein.
4. Wähle **Änderungen speichern…** und bestätige mit deinem Passwort.

Das Löschen beginnt 24 Stunden nach dem Speichern. Bis dahin hält **Rückgängig** auf dieser Seite es auf. Nur der Inhaber kann die Wartezeit mit **Jetzt anwenden…** überspringen; alte Nachrichten werden dann innerhalb einer Stunde gelöscht.

### So funktioniert es

- Für einen Chat gilt die kürzeste Zeit unter seinen aktiven Mitgliedern. Gelöscht wird stündlich. Ein ausgeschaltetes Gerät löscht seine Kopien, sobald es das nächste Mal geöffnet wird.
- Die Administration kann nicht lesen: Nachrichtentext, Zitate, Namen, Typen und Inhalte von Dateien, Vorschauen, Sprachnachrichten, den Chat-Verlauf oder den Ton von Anrufen; keine Rolle, keine Richtlinie, kein Backup und keine Wiederherstellung ändert das. Einen Weg gibt es: Wer mit Administratorrechten das Passwort einer Person setzt (und ihre 2FA zurücksetzt), kann sich mit deren Konto anmelden und **Neuen Schlüssel beginnen** wählen. Das löscht die Kopien des Chat-Verlaufs dieser Person; die Administration liest, was von da an gesendet wird. Frühere Nachrichten bleiben für die Administration unlesbar und sind für die Person verloren: Der Server lehnt einen neuen Schlüssel ab, solange ein anderes Chat-Gerät der Person angemeldet ist, und jedes Gerät löscht seinen Chat-Speicher, sobald seine Sitzung beendet ist. Die Person ist überall abgemeldet; das Sicherheitsprotokoll enthält `admin.password_reset` und `chat.new_key`.
- Der Server sieht, wer in welchem Chat ist, den Namen eines Gruppenchats, wann und von wem jede Nachricht gesendet wurde und wie groß sie ist, die Größe von Dateien, Erwähnungen, den Online-Status und wer wen wann und wie lange angerufen hat.
- Chats sind in keinem Export.

### Wenn es fehlschlägt

- „Es ließ sich nicht zählen, was das löscht.“: Wähle **Erneut zählen**.
- Eine große Chat-Datei schlägt fehl: Der Reverse-Proxy begrenzt Anfragen auf weniger als 101 MB. Siehe [Fehlersuche: der Reverse-Proxy und der Start des Servers](help:admin-troubleshooting-proxy).
