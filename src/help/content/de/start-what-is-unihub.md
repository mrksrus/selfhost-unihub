---
id: start-what-is-unihub
section: start
title-user: Herausfinden, was UniHub ist
title-admin: Was UniHub ist und was wo läuft
search: über UniHub, Einführung, erklärt, was ist das, Groupware, Arbeitsumgebung, Office-Paket, selbst gehostet, eigene Cloud, private Cloud, Alternative zu Google Workspace, Alternative zu Microsoft 365, wer betreibt das, wo liegen meine Daten, Architektur, Komponenten, Docker, Datenbank
---

## user

UniHub ist ein Ort für deine E-Mails, Kalender, Aufgaben, Kontakte, Chats, Anrufe und Aufnahmen. Du meldest dich einmal an und findest alles auf jedem Gerät, das du nutzt.

- Deine Organisation betreibt UniHub selbst. Wer sich darum kümmert, ist deine Administration.
- Deine E-Mail-Adressen behältst du. Du fügst deine Konten hinzu, zum Beispiel Gmail, und liest deine E-Mails in UniHub.
- Du öffnest UniHub im Browser oder als App auf einem Android-Telefon oder einem iPhone.

Verwandt: [Sehen, was du mit UniHub machen kannst](help:start-what-can-i-do) · [In UniHub zurechtfinden](help:start-pages) · [UniHub auf dein Telefon oder deinen Computer holen](help:start-install)

## admin

Eine Installation dient einer Organisation: E-Mail, Kontakte, Kalender, Aufgaben, Chat, Anrufe und Aufnahmen, mit einer Anmeldung pro Person.

### Was wo läuft

- Der Server: ein App-Container und ein MariaDB-Container (10.11 oder neuer). Nginx liefert die Seiten aus und reicht `/api/*` an die API weiter. Dateien und Backups liegen unter `/app/uploads`. Siehe [Servereinstellungen, Speicher und die Umgebung](help:admin-server-settings).
- Ein API-Prozess. Die Arbeit für E-Mail und Backups wird innerhalb dieses Prozesses koordiniert; ein zweites Replikat ist deshalb nicht sicher.
- Die Webseite: Jede Ansicht ist eine Seite dieses Servers, im Browser oder als installierte Web-App. Siehe [Installation: Web-App und Android-App](help:start-install).
- Die Android-App: eine dünne Hülle um dieselben Seiten, im Image des Servers enthalten und vom Server heruntergeladen. Siehe [Die Android-App: Download, Signatur und Updates](help:apps-android).
- Die iPhone-App: eine Hülle derselben Art. Sie ist nicht im App Store, und der Server liefert sie nicht aus; jeder Build steht in den GitHub-Releases des Projekts. Siehe [Die iPhone-App und der Server](help:apps-iphone).
- Ausgehende Verbindungen: die E-Mail-Dienste (IMAP, SMTP) und Kalenderdienste (CalDAV, Microsoft Graph, Exchange EWS, Kalenderabonnements) der einzelnen Personen; Google und Microsoft für die Anmeldung und für Einladungen zu Meetings; der SMTP-Server des E-Mail-Versands; die Push-Dienste der Browser (Web Push). Öffnet jemand eine E-Mail, lädt der Server außerdem deren externe Bilder, sofern die Person sie nicht blockiert hat.
- Chat ist Ende-zu-Ende-verschlüsselt: Der Server speichert ihn und kann ihn nicht lesen. Siehe [Chat: Aufbewahrung und was die Administration nicht lesen kann](help:admin-chat).

### Wie es weitergeht

[Was die Administration tun kann](help:start-what-can-i-do) · [Die Verwaltung, die Administration und der Inhaber](help:admin-overview) · [Backups und Wiederherstellung](help:admin-backups) · [Versionen, Updates und die Health-Adresse](help:admin-updates)
