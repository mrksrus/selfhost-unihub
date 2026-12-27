---
id: chat-passphrase
section: chat
title-user: Deine Chat-Passphrase festlegen oder ändern
title-admin: Die Chat-Passphrase: was die Administration kann und was nicht
search: Chat-Passwort, Kennwort, Geheimsatz, PIN, verschlüsselt, E2EE, sicherer Chat, Chat einrichten, ersetzen, wechseln, Stärke, aufschreiben, Passwortmanager
---

## user

**Festlegen**

1. Öffne **Chat**. Beim ersten Mal steht dort **Chat-Passphrase wählen**.
2. Gib unter **Chat-Passphrase** mindestens 12 Zeichen ein. Mehrere Wörter ohne Zusammenhang eignen sich gut. Nimm nicht dein Passwort für die Anmeldung.
3. Gib sie unter **Passphrase wiederholen** noch einmal ein.
4. Tippe auf **Passphrase festlegen und Chat öffnen**.

Chat öffnet sich, und andere können dir von jetzt an schreiben.

Bewahre die Passphrase so auf, dass du sie wiederfindest. Du brauchst sie für Chat auf einem neuen Telefon oder in einem neuen Browser. Du brauchst sie auch nach jeder neuen Anmeldung. Ohne sie und ohne ein anderes angemeldetes Gerät sind deine früheren Nachrichten verloren, wenn du ein Gerät verlierst. Niemand kann sie wiederherstellen, auch deine Administration nicht.

**Ändern**

1. Öffne auf einem Gerät, das deine Chats zeigt, die **Einstellungen** und wähle **Chat**.
2. Tippe unter **Chat-Passphrase** auf **Neue Passphrase festlegen…**.

![Einstellungen › Chat, der Abschnitt Chat-Passphrase mit Neue Passphrase festlegen….](img:chat-passphrase-settings)

3. Gib die neue Passphrase zweimal ein. Gib unter **Dein Passwort** das Passwort ein, mit dem du dich anmeldest. Die alte Passphrase brauchst du nicht.
4. Tippe auf **Neue Passphrase festlegen**.

Der Hinweis **Die Chat-Passphrase wurde geändert** erscheint. Die neue gilt auf allen deinen Geräten.

### Wenn es nicht klappt

- **Zu schwach. Mach sie länger oder verwende mehrere Wörter ohne Zusammenhang.**: UniHub nimmt keine schwache neue Passphrase an. Füge Wörter hinzu, bis die Zeile unter dem Feld „Mittel“ oder „Stark“ sagt. Eine früher gewählte öffnet deine Chats weiterhin.
- **Neue Passphrase festlegen…** fehlt: Dieses Gerät hat deine früheren Nachrichten nicht. Nimm ein Gerät, das deine Chats zeigt.
- Du hast die Passphrase vergessen: Lies [Ich habe meine Chat-Passphrase vergessen](help:chat-forgot-passphrase).

Verwandt: [Chat auf einem neuen Telefon oder in einem neuen Browser nutzen](help:chat-new-device) · [Ich habe meine Chat-Passphrase vergessen](help:chat-forgot-passphrase) · [Jemandem im Chat schreiben](help:chat-start)

## admin

Jede Person wählt die Passphrase beim ersten Öffnen von Chat und ändert sie unter Einstellungen › Chat › **Chat-Passphrase**. Die Administration ist an beidem nicht beteiligt.

### So funktioniert es

- Die Passphrase verlässt die Geräte der Person nie. Auf dem Server liegt nur das Backup ihres Verlaufsschlüssels, mit der Passphrase geschützt.
- Mindestens 12 Zeichen nach Unicode-Normalisierung, zweimal eingegeben. Eine schwache neue wird abgelehnt; eine früher gewählte öffnet die Chats weiterhin. Überspringen lässt sich die Passphrase nicht: Vorher ist Chat nicht nutzbar.
- **Neue Passphrase festlegen…** braucht das Kontopasswort und ein Gerät, das den Verlauf hält, nicht die alte Passphrase. Die neue ersetzt die Passphrase auf allen Geräten der Person.
- Wer kein solches Gerät hat, wählt **Neuen Schlüssel beginnen…**. Erhalten bleiben nur die früheren Nachrichten auf dem Gerät, auf dem die Person das wählt: UniHub sichert sie unter dem neuen Schlüssel neu. Alle anderen früheren Nachrichten sind für die Person verloren. Die anderen Personen im Chat behalten ihre Nachrichten. Im Sicherheitsprotokoll steht `chat.new_key`.

### Was du nicht kannst

- Chats anderer lesen, wiederherstellen oder zurückholen.
- Eine Passphrase festlegen oder zurücksetzen.
- Ein Gerät für jemanden bestätigen.
- Einen Wiederherstellungsschlüssel der Organisation nutzen: Es gibt keinen.

### Was du kannst

- Die Geräte einer Person abmelden. Das öffnet keinen Chat.
- Richtlinien für Aufbewahrung, Dateigröße, Online-Status, Lesebestätigungen, Reichweite und Anrufe festlegen. Keine betrifft Passphrasen.

### Backups und Exporte

- Das Wiederherstellen eines Backups der Installation löscht jedes Chat-Gerät: Alle geben ihre Passphrase neu ein (oder bestätigen neu). Nachrichten, die neuer sind als das Backup, sind verloren.
- Chats stehen in keinem Export: **Meine Daten exportieren** enthält keinen Chat.

### Was Personen fragen

- „Kannst du meine Passphrase zurücksetzen?“ Nein. Mit einem Gerät, das ihre Chats zeigt: **Neue Passphrase festlegen…**. Ohne ein solches: **Neuen Schlüssel beginnen…**.
- „Die Chat-Verschlüsselung wird verstärkt“: Die Person gibt ihre Chat-Passphrase einmal ein, auf einem beliebigen ihrer Geräte. Bis dahin sendet Chat nichts.
