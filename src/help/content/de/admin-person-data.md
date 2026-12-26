---
id: admin-person-data
section: admin
title-admin: Konten und Daten einer Person
search: im Namen von, stellvertretend, als Benutzer anmelden, Benutzer imitieren, E-Mail für jemanden einrichten, fremdes Postfach, aufräumen, bereinigen, Speicher freigeben, Postfach ehemaliger Mitarbeiter, Papierkorb einer Person leeren, Verzeichniseintrag korrigieren, falsche Telefonnummer
---

## user

Die Administration kann deine Konten für dich einrichten oder entfernen. Frage dort nach. Was sie sehen kann, steht in [Herausfinden, was deine Administration sehen und tun kann](help:account-what-admin-sees).

## admin

Verwaltung › Personen › Name der Person › **Konten und Daten**. Was du auf diesem Tab tust, geschieht für die Person, als hätte sie es selbst getan, jedes Mal mit deinem Passwort. Eine Regel, die ihr eine Aktion verbietet, gilt hier nicht für dich.

- **E-Mail-Konten**: **E-Mail-Konto hinzufügen**. Das Menü eines Kontos hat **Einstellungen oder Passwort ändern**, **Trennen, E-Mails behalten** und **Mit seinen E-Mails entfernen** (bei einem getrennten Konto **Kopie der E-Mails in UniHub löschen**).
- **Kalenderkonten**: **Kalenderkonto hinzufügen**. Das Menü eines Kontos hat **Einstellungen oder Passwort ändern** und **Konto entfernen**; das lokale Konto hat keines von beiden.
- **Exporte**: **Löschen** entfernt ein Archiv vom Server.
- **Papierkorb**: jeder Eintrag mit seinem Titel und dem Tag, an dem er endgültig gelöscht wird; **Papierkorb leeren**, **Leeren** für ein Modul, **Endgültig löschen** für einen Eintrag.
- **Daten löschen**: **Alles löschen** für **Kontakte**, **Kalender und Aufgaben**, **E-Mail-Konten** oder **Aufnahmen**. Nur ein Backup bringt die Daten zurück.

Der Eintrag der Person im Firmenverzeichnis steht unter **Übersicht** › **Firmenverzeichnis**: Ändere die Felder und wähle **Korrektur speichern**. Das fragt nach keinem Passwort.

### So funktioniert es

- **Trennen, E-Mails behalten** beendet den Abgleich und entfernt das gespeicherte Passwort. Die E-Mails bleiben in UniHub.
- Wird ein Konto mit seinen E-Mails entfernt, löscht UniHub seine Kopie des Kontos, der E-Mails, der Anhänge und des verknüpften Kalenders. Die E-Mails beim Anbieter bleiben unberührt.
- **Konto entfernen** nimmt die Kalender und Termine eines Kalenderkontos aus UniHub. Auf dem Kalenderserver wird nichts gelöscht.
- Im Papierkorb darfst du löschen, was auch immer die Papierkorb-Regel für die Person sagt.
- **Daten löschen** tut dasselbe wie Einstellungen › Daten löschen der Person: [Deine Daten oder dein Konto löschen](help:account-delete).
- Laut dem Tab werden die Aktionen „im Aktivitätsprotokoll festgehalten“. Sie sind Sicherheitseinträge, unter Verwaltung › Sicherheit › Ereignisse, **Verwaltung**, auch solange das Aktivitätsprotokoll aus ist.

### Grenzen

- Auf diesem Tab kannst du weder die E-Mails der Person lesen noch ihren Export herunterladen. Den lädt nur die Person selbst herunter.
- **Löschen** ist bei einem Export grau, solange er läuft.
- Schlägt der Abgleich einer Person fehl, erfährst du es nicht; es steht in der Glocke der Person. Auf diesem Tab zeigt die Zeile jedes Kontos seinen Zustand, zum Beispiel „Herunterladen · pausiert · abgeglichen: <Zeit>“ oder „getrennt, E-Mails behalten“.
