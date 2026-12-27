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
2. Wähle **Änderungen speichern…**.
3. Lies im Fenster, wie viele Nachrichten und Dateien älter sind.
4. Trage DELETE in das Feld **Gib DELETE ein, um zu bestätigen** ein und bestätige mit deinem Passwort.

![Unter dem Löschhinweis steht DELETE im Bestätigungsfeld, das Passwortfeld ist leer.](img:admin-chat-retention)

Das Löschen beginnt 24 Stunden nach dem Speichern. Solange du noch auf der Seite bist, kannst du es dort mit **Rückgängig** verhindern. Später stellst du vor Ablauf der 24 Stunden eine längere Frist oder **Nie** ein: Eine längere Frist behält, was jünger ist, **Nie** behält alles. Nur der Inhaber kann die Wartezeit mit **Jetzt anwenden…** überspringen; alte Nachrichten werden dann innerhalb einer Stunde gelöscht.

### So funktioniert es

- Für einen Chat gilt die kürzeste Zeit unter seinen aktiven Mitgliedern. Gelöscht wird stündlich. Ein ausgeschaltetes Gerät löscht seine Kopien, sobald es das nächste Mal geöffnet wird.
- Weder Rollen noch Richtlinien, Backups oder Wiederherstellungen geben der Administration Zugriff auf Nachrichtentexte, Zitate, Dateinamen, Dateitypen, Dateiinhalte, Vorschauen, Sprachnachrichten, den Chat-Verlauf oder den Ton von Anrufen.
- Einen Weg gibt es: Wer mit Administratorrechten das Passwort einer Person setzt (und ihre 2FA zurücksetzt), kann sich mit ihrem Konto anmelden und **Neuen Schlüssel beginnen** wählen. Lesbar ist von da an, was neu gesendet wird, frühere Nachrichten nie.
- Die Person wird überall abgemeldet und verliert die früheren Nachrichten. **Neuen Schlüssel beginnen** löscht ihre Kopien des Chat-Verlaufs, und jedes Gerät löscht seinen Chat-Speicher, sobald seine Sitzung beendet ist. Solange ein anderes Chat-Gerät der Person angemeldet ist, lehnt der Server einen neuen Schlüssel ab.
- Im Sicherheitsprotokoll stehen `admin.password_reset` und `chat.new_key`.
- Der Server sieht, wer in welchem Chat ist, den Namen eines Gruppenchats, wann und von wem jede Nachricht gesendet wurde und wie groß sie ist, die Größe von Dateien, Erwähnungen, den Online-Status und wer wen wann und wie lange angerufen hat.
- Chats sind in keinem Export.

### Wenn es fehlschlägt

- „Es ließ sich nicht zählen, was das löscht.“: Wähle **Erneut zählen**.
- Das Hochladen einer großen Chat-Datei schlägt fehl: Der Reverse-Proxy begrenzt Anfragen auf weniger als 101 MB. Siehe [Fehlersuche: der Reverse-Proxy und der Start des Servers](help:admin-troubleshooting-proxy).
