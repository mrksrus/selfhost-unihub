---
id: admin-overview
section: admin
title-admin: Die Verwaltung, die Administration und der Inhaber
search: Adminbereich, Admin-Bereich, Admin-Panel, Administrationsoberfläche, Kontrollzentrum, Backend, Berechtigungen, Privilegien, Zugriffsrechte, Rollen, Superuser, zweiter Admin, Co-Admin, befördern, Eigentümer, Besitzer wechseln, Eigentümerwechsel, Verwaltung fehlt, kein Zugriff, Zugriff verweigert
---

## user

**Verwaltung** sieht nur die Administration. Frage dort nach, wenn dort etwas geändert werden soll.

## admin

**Verwaltung** in der Seitenleiste, auf dem Telefon Mehr › **Verwaltung**. Es öffnet sich die Seite Personen.

Die Seiten: Personen ([eine Person hinzufügen](help:admin-add-person); [abmelden, deaktivieren oder löschen](help:admin-person)), [Gruppen](help:admin-groups), [Richtlinien](help:admin-rules), [Geteilte Adressbücher](help:contacts-shared-books), [Kalender](help:admin-calendars), [Servereinstellungen](help:admin-server-settings), [Backups](help:admin-backups), [Sicherheit](help:admin-security) und [Protokolle](help:admin-logs).

In einem schmalen Fenster oder auf dem Telefon ist die Liste der Seiten eingeklappt: Tippe auf die graue Schaltfläche unter dem Namen der Seite. Der gelbe Streifen oben in der Liste nennt, was auf dich wartet, jeweils mit einer Schaltfläche: **Öffnen**, bei Auffälligkeiten **Prüfen**. Die Glocke zeigt dieselben Einträge, außer der Warnung zu Anrufen.

![Auf dem Telefon öffnet die graue Schaltfläche „Personen“ unter „Verwaltung“ die Seitenliste.](img:admin-overview-phone)

**Jemanden zur Administration hinzufügen (nur der Inhaber)**

Verwaltung › Personen › Name der Person › Anmeldung und Geräte › **Zur Administration hinzufügen**, mit deinem Passwort bestätigt. **Administratorrechte entziehen** macht es rückgängig.

**Die Inhaberschaft übergeben (nur der Inhaber)**

Danach hast du Administratorrechte und kannst die Inhaberschaft nicht selbst zurückholen.

1. Öffne unter Verwaltung › Personen deine eigene Seite und wähle **Anmeldung und Geräte**.
2. Wähle **Inhaberschaft übergeben…**.
3. Wähle unter **Neuer Inhaber** eine aktive Person mit Administratorrechten.
4. Gib **Dein Passwort** ein und wähle **Inhaberschaft übergeben**.

### So funktioniert es

- Rechte hängen allein an der Rolle; einzelne Verwaltungsrechte lassen sich nicht vergeben. Der Inhaber und alle mit Administratorrechten sehen dieselben neun Seiten. Ein Mitglied hat keinen Eintrag **Verwaltung**.
- Nur der Inhaber vergibt und entzieht Administratorrechte und übergibt die Inhaberschaft.
- Nur der Inhaber ändert das Konto des Inhabers oder einer anderen Person mit Administratorrechten: deaktivieren, aktivieren, löschen, Passwort, Zwei-Faktor-Authentifizierung, Einrichtungslink, Daten. Die Geräte einer Person mit Administratorrechten kann jede andere mit Administratorrechten abmelden.
- Nur der Inhaber speichert oder entfernt den E-Mail-Versand und nutzt **Jetzt anwenden…** für eine kürzere Aufbewahrung im Chat.
- Wer Administratorrechte hat, sieht die Bedienelemente des Inhabers grau, mit dem Grund.
- Es gibt genau einen Inhaber. Er kann nicht deaktiviert oder gelöscht werden. Der letzten aktiven Person mit Administratorrechten lassen sich die Rechte nicht entziehen, und sie kann nicht deaktiviert oder gelöscht werden.
- Eine Gruppe zu leiten ist keine Rolle: Ein Mitglied, das eine leitet, bekommt **Deine Gruppen** in den Einstellungen, nicht **Verwaltung**.

### Wenn es fehlschlägt

- „Nur die Administration kann diese Seite sehen.“: Ein Mitglied hat eine Adresse der Verwaltung geöffnet. Der Server antwortet mit 403 und schreibt den Sicherheitseintrag `request.admin_refused`.
- „Keine andere aktive Person mit Administratorrechten“ unter **Neuer Inhaber**: Füge zuerst jemanden zur Administration hinzu.
