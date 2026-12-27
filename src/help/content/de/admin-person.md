---
id: admin-person
section: admin
title-admin: Eine Person abmelden, deaktivieren oder löschen
search: Offboarding, Austritt, ausgeschieden, Mitarbeiter geht, ehemalige Mitarbeiter, sperren, Konto sperren, aussperren, blockieren, Benutzer löschen, Benutzer entfernen, überall ausloggen, Handy verloren, Laptop gestohlen, reaktivieren, entsperren, DSGVO-Löschung, Recht auf Vergessenwerden
---

## user

Das Konto einer anderen Person deaktiviert oder löscht nur die Administration. Wie du dein eigenes löschst, steht in [Deine Daten oder dein Konto löschen](help:account-delete).

## admin

Verwaltung › Personen › Name der Person. E-Mail-Konten, Papierkorb und gespeicherte Daten der Person: [Konten und Daten einer Person](help:admin-person-data).

**Abmelden**

Anmeldung und Geräte › **Alle abmelden** meldet die Person überall ab, **Abmelden** neben einem Gerät nur dieses. Beides fragt nach deinem Passwort. Ihre Daten bleiben; die Person meldet sich wieder an und gibt auf jedem abgemeldeten Gerät ihre Chat-Passphrase ein.

**Deaktivieren**

1. Öffne **Deaktivieren oder löschen** und wähle **Deaktivieren**.
2. Wähle unter **Kalender, die die Person teilt** für jeden Kalender: **So lassen, wie er ist** (Standard), **Zu einem Kalender der Organisation machen**, **Übergeben an** oder **In den Papierkorb der Person löschen**.

![In der offenen Liste für „Support rota“ kannst du den Kalender unverändert lassen, zum Organisationskalender machen, an Ada Example oder Grace Example übergeben oder in den Papierkorb der Person verschieben.](img:admin-person-deactivate)

3. Gib **Dein Passwort** ein und wähle **Deaktivieren**.

Die Person ist überall abgemeldet und kann sich nicht anmelden. Ihre Daten, ihre Gruppen und ihre Rollen als Leitung bleiben. **Aktivieren** fragt nach keinem Passwort; ein Kalender, den du übergeben, zu einem Kalender der Organisation gemacht oder in ihren Papierkorb gelöscht hast, bleibt so.

**Löschen**

Das Löschen entfernt das Konto mit allen Daten endgültig. Nur ein Backup des Servers bringt es zurück. Sollen die Daten bleiben, deaktiviere die Person stattdessen.

1. Öffne **Deaktivieren oder löschen** und wähle **Person löschen**.
2. Wähle unter **Kalender, die die Person teilt** den Eintrag **Zu einem Kalender der Organisation machen** (Standard), **Übergeben an** oder **Mit der Person löschen**. Ein mit der Person gelöschter Kalender ist für alle, mit denen er geteilt ist, endgültig weg.
3. Gib **Dein Passwort** ein und wähle **Person löschen**.

### So funktioniert es

- Das Deaktivieren zieht außerdem offene Kalenderangebote an die Person und von ihr zurück und blendet ihren Eintrag im Firmenverzeichnis aus. Ihre geplanten E-Mails werden nicht gesendet. In Chats kann sie nicht lesen, was in ihrer Abwesenheit geschrieben wird.
- Das Löschen entfernt auch die Freigaben der Person, die Freigaben ihrer Kalender und ihre Dateien.
- Ihre Chat-Nachrichten und Chat-Dateien bleiben für die anderen, mit leerem Absender. Geteilte Adressbücher, die sie erstellt hat, bleiben; die Administration verwaltet sie weiter.
- Beides steht im Sicherheitsprotokoll (Verwaltung › Sicherheit › Ereignisse, **Verwaltung**); eine Löschung als `admin.user_deleted`.

### Wenn es fehlschlägt

- „Die letzte aktive Person mit Administratorrechten kann nicht deaktiviert werden“ oder „… nicht gelöscht werden“: Füge zuerst jemand anderen zur Administration hinzu.
- Graue Schaltflächen: Die Person ist der Inhaber, oder sie hat Administratorrechte und du bist nicht der Inhaber.
- „Geteilte Kalender und Adressbücher konnten nicht geladen werden“: Tippe auf **Erneut versuchen**. Die Schaltfläche bleibt grau, bis die Liste da ist, damit kein geteilter Kalender übersehen wird.
- Ein Kalender, der vor einer Ablehnung übergeben wurde, bleibt übergeben. Der Dialog führt auf, was noch offen ist.
