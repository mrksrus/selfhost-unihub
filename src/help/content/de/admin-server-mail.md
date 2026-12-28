---
id: admin-server-mail
section: admin
title-admin: E-Mail-Versand: die E-Mails, die UniHub selbst sendet
search: SMTP, SMTP-Server, Postausgangsserver, ausgehende E-Mails, System-E-Mails, Mailrelay, Smarthost, Von-Adresse, no-reply, Einladungsmail, Willkommensmail, Passwort-Reset-Mail, Benachrichtigungsmail, E-Mail-Alarm, Mail kommt nicht an, selbstsigniertes Zertifikat, Port 25
---

## user

Die E-Mails, die UniHub selbst sendet, zum Beispiel einen Einrichtungslink, richtet die Administration ein. Frage dort nach, wenn eine nicht ankommt.

## admin

Verwaltung › Servereinstellungen › E-Mails von UniHub › E-Mail-Versand › **Einrichten** (später **Öffnen**). Nur der Inhaber speichert und entfernt; die Test-E-Mail kann jede Person mit Administratorrechten senden.

1. Öffne UniHub über HTTPS unter einer Adresse aus `ALLOWED_ORIGINS`.
2. Gib unter **E-Mail-Server** den **Host** ein und wähle die **Sicherheit**: TLS (meist Port 465) oder STARTTLS (meist Port 587).
3. Gib **Benutzername** und **Passwort** ein. Lasse beide leer bei einem Relay, das E-Mails ohne Anmeldung annimmt.
4. Gib unter **Was in den E-Mails steht** die **Absenderadresse** ein, eine Adresse, von der dieser E-Mail-Server senden darf, und unter **Name der Organisation** deren Namen (höchstens 80 Zeichen).
5. Gibt es mehrere Adressen, wähle die **Adresse von UniHub in den Links**.
6. Wähle **Speichern…**, gib **Dein Passwort** ein und wähle **E-Mail-Versand speichern**.
7. Wähle unter **Status** die Schaltfläche **Test-E-Mail senden**. Die E-Mail geht an deine eigene Adresse.

### So funktioniert es

- UniHub sendet reinen Text, nur an eine gespeicherte Anmeldeadresse: die Einladung mit einem Einrichtungslink, den Link zum Zurücksetzen des Passworts (gilt einmal, 60 Minuten lang), „Dein UniHub-Passwort wurde geändert“ und die Test-E-Mail. Jede wird in der Sprache der Person verschickt: ihre eigene Wahl; bei **Wie dieses Gerät** die Sprache, die eines ihrer Geräte zuletzt verwendet hat; solange noch kein Gerät gesehen wurde, die Standardsprache.
- Warnungen sendet es nicht. Auffälligkeiten und ein ablaufender oder abgelehnter Clientschlüssel erreichen die Administration in der Glocke und als Benachrichtigung; „Seit mehr als zwei Tagen kein Backup“ steht in der Glocke, ein einzelner fehlgeschlagener Lauf nur unter Verwaltung › Backups.
- Ein Link zum Zurücksetzen braucht außerdem die Regel **Vergessenes Passwort per E-Mail zurücksetzen** (Verwaltung › Richtlinien › Anmeldung); standardmäßig ist sie aus.
- Ohne E-Mail-Versand ist **Link zusätzlich per E-Mail senden** grau, die Anmeldeseite hat kein **Passwort vergessen?**, und nur die Administration setzt ein Passwort zurück.
- UniHub verbindet sich verschlüsselt oder gar nicht. An eine Adresse gehen höchstens 6 E-Mails pro Stunde.
- Das Passwort wird verschlüsselt gespeichert und nie wieder angezeigt; lasse das Feld leer, um es zu behalten.

### Wenn es fehlschlägt

In der Zeile E-Mail-Versand steht „Die letzte E-Mail wurde nicht gesendet. <Grund>“, bis die nächste E-Mail rausgeht.

- „Der E-Mail-Server ist nicht erlaubt.“: Ein Server unter einer privaten Adresse braucht seinen Namen in `TRUSTED_MAIL_HOSTS`, gesetzt in der YAML-Datei von Compose (nicht in der `.env`).
- „Das Zertifikat des E-Mail-Servers ließ sich nicht prüfen.“: Vergleiche den SHA-256-Fingerabdruck unter **Status** mit dem deines E-Mail-Servers und wähle dann **Diesem Zertifikat vertrauen…** (nur der Inhaber). UniHub sendet nicht mehr, sobald der Server ein anderes Zertifikat zeigt, das sich nicht prüfen lässt.
- „Der E-Mail-Server war nicht erreichbar.“: keine Antwort innerhalb von 15 Sekunden.
