---
id: chat-new-device
section: chat
title-user: Chat auf einem neuen Telefon oder in einem neuen Browser nutzen
title-admin: Chat-Geräte und die Chat-Passphrase
search: Passphrase, Chat-Passwort, neues Gerät, neues Handy, neues Smartphone, neuer Laptop, neuer Computer, Gerätewechsel, Handy gewechselt, Chatverlauf übertragen, Chats wiederherstellen, Handy verloren, Gerät bestätigen, koppeln, Code, Sicherheitscode, neun Ziffern, Verschlüsselung, Ende-zu-Ende, alte Nachrichten fehlen, Verlauf fehlt, Chat leer, WhatsApp-Backup, Wiederherstellungsschlüssel, PIN
---

## user

1. Öffne auf dem neuen Gerät **Chat**. Dort steht **Dieses Gerät ist noch nicht im Chat**.

![Die Chat-Seite eines neuen Geräts mit dem Feld für die Chat-Passphrase und der Schaltfläche, um eine Bestätigung anzufordern](img:chat-new-device-ways)

**Mit deiner Chat-Passphrase**

2. Gib deine **Chat-Passphrase** ein. Sie ist nicht dein Passwort für die Anmeldung.
3. Tippe auf **Dieses Gerät zulassen**.

**Mit einem anderen Gerät, das deine früheren Nachrichten zeigt**

2. Tippe auf dem neuen Gerät auf **Bestätigung anfordern**. Es zeigt einen neunstelligen Code.
3. Sieh auf das andere Gerät. Dort steht in einem Fenster **Ein Gerät möchte deinen Chats beitreten**.

![Das Fenster, in dem ein Gerät um Beitritt zu deinen Chats bittet, mit dem neunstelligen Code und den Schaltflächen zum Ablehnen und Bestätigen](img:chat-new-device-approve)

4. Tippe dort nur dann auf **Bestätigen**, wenn du das selbst angefordert hast und beide Geräte denselben Code zeigen.

Deine Chats und früheren Nachrichten erscheinen jetzt auf dem neuen Gerät.

### Wenn es nicht klappt

- Kein Fenster auf dem anderen Gerät: Öffne dort UniHub und entsperre **Chat**, falls er gesperrt ist. Tippe nach zehn Minuten auf dem neuen Gerät auf **Erneut anfordern**.
- Du hast nichts angefordert, oder die Codes sind verschieden: Tippe auf **Das war ich nicht**. Kennst du das Gerät nicht, wähle **Das Gerät abmelden**.
- Es kommen nur neue Nachrichten an: Tippe auf **Passphrase eingeben**, gib deine Chat-Passphrase ein und tippe auf **Frühere Nachrichten abrufen**.

Verwandt: [Ich habe meine Chat-Passphrase vergessen](help:chat-forgot-passphrase)

## admin

Nur die Person selbst kann ein Gerät zulassen oder die Chat-Passphrase ändern. Die Administration kann beides nicht und kann auch niemandes Nachrichten wiederherstellen.

### So funktioniert es

- Chat ist mit MLS Ende-zu-Ende-verschlüsselt. Jedes Gerät hat eigene Schlüssel im Speicher des Browsers oder der App.
- Ein angemeldetes Gerät wartet oder ist beigetreten. Ein wartendes Gerät bekommt keine Nachrichten, keine Hinweise und keine Benachrichtigungen; der Server beantwortet seine Chat-Anfragen mit 403 `CHAT_DEVICE_WAITING`.
- Auf dem Server liegt der Verlauf mit dem Verlaufsschlüssel der Person verschlüsselt. Den privaten Teil dieses Schlüssels speichert der Server nur in einem Backup, das die Chat-Passphrase schützt. Die Passphrase hat mindestens 12 Zeichen und verlässt die Geräte nie.
- Mit der Passphrase erhält das neue Gerät den Verlaufsschlüssel und beantwortet damit eine verschlüsselte Prüfanfrage. Zum Bestätigen braucht die Person ein zweites Gerät mit Verlauf und entsperrtem Chat; der neunstellige Code stammt vom öffentlichen Einmalschlüssel des neuen Geräts, und die Anfrage verfällt nach 10 Minuten.
- Ein beigetretenes Gerät ohne Verlauf empfängt schon neue Nachrichten. **Passphrase eingeben** › **Frühere Nachrichten abrufen** holt den Rest.

### Wenn die Passphrase verloren ist

- Zeigt ein Gerät der Person noch den Verlauf: dort Einstellungen › Chat › **Neue Passphrase festlegen…**. Nötig ist das Kontopasswort, nicht die alte Passphrase. Es geht nichts verloren.
- Andernfalls: **Neuen Schlüssel beginnen…**. Frühere Nachrichten, die auf keinem Gerät der Person mehr liegen, sind danach endgültig unlesbar; die anderen behalten ihre Kopien. UniHub verlangt das Kontopasswort und eine neue Passphrase und protokolliert den Vorgang im Sicherheitsprotokoll als `chat.new_key`.
- „Ein neuer Schlüssel kann nicht begonnen werden, solange ein Gerät von dir im Chat ist: <Namen>. Ist eines davon verloren, melde es zuerst ab.“ im Chat, oder „Ein anderes deiner Geräte ist noch im Chat. Gib dort deine Passphrase ein oder bestätige dieses Gerät von dort aus, oder melde es zuerst ab.“ aus Einstellungen › Chat (409 `CHAT_DEVICE_SIGNED_IN`): Ein anderes beigetretenes Gerät ist noch angemeldet. Die Person nimmt dieses Gerät oder meldet es unter Einstellungen › Sicherheit und Geräte ab.

### Was Personen fragen

- „Kannst du meine Chat-Passphrase zurücksetzen?“ Nein. Die Person nimmt einen der beiden Wege oben.
- „Chat ist gesperrt.“ Das ist die App-Sperre (PIN oder Fingerabdruck), nicht die Passphrase.
- Regeln betreffen die Aufbewahrungsdauer von Nachrichten, die Dateigröße und Anrufe, nicht die Passphrase.
