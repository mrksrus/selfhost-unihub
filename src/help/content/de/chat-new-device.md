---
id: chat-new-device
section: chat
title-user: Chat auf einem neuen Telefon oder in einem neuen Browser nutzen
title-admin: Chat-Geräte und die Chat-Passphrase
search: Passphrase, Chat-Passwort, neues Gerät, neues Handy, neues Smartphone, neuer Laptop, neuer Computer, Gerätewechsel, Handy gewechselt, Chatverlauf übertragen, Chats wiederherstellen, Handy verloren, Gerät bestätigen, koppeln, Code, Sicherheitscode, neun Ziffern, Verschlüsselung, Ende-zu-Ende, alte Nachrichten fehlen, Verlauf fehlt, Chat leer, WhatsApp-Backup, Wiederherstellungsschlüssel, PIN
---

## user

1. Öffne auf dem neuen Gerät **Chat**. Dort steht **Dieses Gerät ist noch nicht in Chat**.

![Auf dem neuen Gerät zeigt der Chat das Feld „Chat-Passphrase“ und als Alternative die Schaltfläche „Bestätigung anfordern“.](img:chat-new-device-ways)

**Mit deiner Chat-Passphrase**

2. Gib deine **Chat-Passphrase** ein. Sie ist nicht dein Passwort für die Anmeldung.
3. Tippe auf **Dieses Gerät hereinlassen**.

**Mit einem anderen Gerät, das deine früheren Nachrichten zeigt**

2. Tippe auf dem neuen Gerät auf **Bestätigung anfordern**. Es zeigt einen neunstelligen Code.
3. Sieh auf das andere Gerät. Dort steht in einem Fenster **Ein Gerät möchte in deine Chats**.

![Im Fenster „Ein Gerät möchte in deine Chats“ steht ein neunstelliger Code über „Das war ich nicht“ und „Bestätigen“.](img:chat-new-device-approve)

4. Tippe dort nur dann auf **Bestätigen**, wenn du das selbst angefordert hast und beide Geräte denselben Code zeigen.

Deine Chats und früheren Nachrichten erscheinen jetzt auf dem neuen Gerät.

Meldest du dich neu bei UniHub an, auch auf einem schon benutzten Gerät, fragt Chat noch einmal danach.

### Wenn es nicht klappt

- Kein Fenster auf dem anderen Gerät: Öffne dort UniHub und entsperre **Chat**, falls er gesperrt ist. Tippe nach zehn Minuten auf dem neuen Gerät auf **Erneut anfordern**.
- Du hast nichts angefordert, oder die Codes sind verschieden: Tippe auf **Das war ich nicht**. Kennst du das Gerät nicht, wähle **Das andere Gerät abmelden**.
- Es kommen nur neue Nachrichten an: Tippe auf **Passphrase eingeben**, gib deine Chat-Passphrase ein und tippe auf **Meine früheren Nachrichten holen**.

Verwandt: [Ich habe meine Chat-Passphrase vergessen](help:chat-forgot-passphrase)

## admin

Nur die Person selbst kann ein Gerät zulassen oder die Chat-Passphrase ändern. Die Administration kann beides nicht und kann auch niemandes Nachrichten wiederherstellen.

### So funktioniert es

- Chat ist mit MLS Ende-zu-Ende-verschlüsselt. Jedes Gerät hat eigene Schlüssel im Speicher des Browsers oder der App.
- Ein angemeldetes Gerät wartet oder ist beigetreten. Ein wartendes Gerät bekommt keine Nachrichten, keine Hinweise und keine Benachrichtigungen; der Server beantwortet seine Chat-Anfragen mit 403 `CHAT_DEVICE_WAITING`.
- Auf dem Server liegt der Verlauf mit dem Verlaufsschlüssel der Person verschlüsselt. Den privaten Teil dieses Schlüssels speichert der Server nur in einem Backup, das die Chat-Passphrase schützt. Die Passphrase hat mindestens 12 Zeichen und verlässt die Geräte nie.
- Mit der Passphrase erhält das neue Gerät den Verlaufsschlüssel und beantwortet damit eine verschlüsselte Prüfanfrage. Zum Bestätigen braucht die Person ein zweites Gerät mit Verlauf und entsperrtem Chat; der neunstellige Code stammt vom öffentlichen Einmalschlüssel des neuen Geräts, und die Anfrage verfällt nach 10 Minuten.
- Ein beigetretenes Gerät ohne Verlauf empfängt schon neue Nachrichten. **Passphrase eingeben** › **Meine früheren Nachrichten holen** bringt den Rest.
- Der Chat-Speicher eines Geräts wird gelöscht, wenn es abgemeldet wird, wenn seine Sitzung auf andere Weise endet (abgelaufen, geändertes Passwort), und bei jeder Anmeldung. Das Gerät beginnt dann wie ein neues: Passphrase oder Bestätigung, Verlauf vom Server. Nachrichten, die es noch nicht gesendet hatte, sind verloren.

### Wenn die Passphrase verloren ist

- Zeigt ein Gerät der Person noch den Verlauf: dort Einstellungen › Chat › **Neue Passphrase festlegen…**. Nötig ist das Kontopasswort, nicht die alte Passphrase. Es geht nichts verloren.
- Andernfalls: **Neuen Schlüssel beginnen…**, mit dem Kontopasswort und einer neuen Passphrase; im Sicherheitsprotokoll als `chat.new_key` festgehalten. Nur die früheren Nachrichten auf dem Gerät, das den Schlüssel beginnt, bleiben erhalten, unter dem neuen Schlüssel; den Rest kann niemand mehr lesen. Andere Personen behalten ihre Nachrichten.
- „Ein neuer Schlüssel lässt sich nicht beginnen, solange eines deiner Geräte in Chat ist: <Namen>. Ist eines davon verloren, melde es zuerst ab.“ im Chat, oder „Ein anderes deiner Geräte ist noch im Chat. Gib dort deine Passphrase ein oder bestätige dieses Gerät von dort aus, oder melde es zuerst ab.“ aus Einstellungen › Chat (409 `CHAT_DEVICE_SIGNED_IN`): Ein anderes beigetretenes Gerät ist noch angemeldet. Die Person nimmt dieses Gerät oder meldet es unter Einstellungen › Sicherheit und Geräte ab.

### Was Personen fragen

- „Kannst du meine Chat-Passphrase zurücksetzen?“ Nein. Die Person nimmt einen der beiden Wege oben.
- „Chat ist gesperrt.“ Das ist die App-Sperre (PIN oder Fingerabdruck), nicht die Passphrase.
- Regeln betreffen die Aufbewahrungsdauer von Nachrichten, die Dateigröße und Anrufe, nicht die Passphrase.
