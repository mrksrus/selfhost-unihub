---
id: admin-groups
section: admin
title-admin: Gruppen: Mitglieder, Leitung und Löschen
search: Team, Abteilung, Bereich, Teamleitung, Teamleiter, Vorgesetzte, Organisationseinheit, Sicherheitsgruppe, Verteiler, Verteilerliste, Team anlegen, Gruppe anlegen, Gruppenadmin, auflösen, Gruppenkalender weg, Kalender verschwunden
---

## user

Gruppen erstellt und löscht nur die Administration. Frage dort nach. Leitest du eine Gruppe, findest du sie unter **Einstellungen** › **Deine Gruppen**.

## admin

Verwaltung › Gruppen › **Neue Gruppe**. Gib **Name** (höchstens 100 Zeichen) und **Beschreibung** (höchstens 500) ein und wähle **Gruppe erstellen**.

Auf der Seite der Gruppe:

- **Hinzufügen** über den Mitgliedern: Hake die Personen an und wähle noch einmal **Hinzufügen** (bei mehreren **2 Personen hinzufügen** und so weiter). Die Regeln der Gruppe gelten für sie sofort.
- **Leitung**, der Schalter in der Zeile eines Mitglieds: Die Leitung nimmt Mitglieder auf, entfernt sie und benennt die Gruppe um.
- **Entfernen** in der Zeile eines Mitglieds: Die Regeln der Gruppe gelten für die Person sofort nicht mehr.
- **Regeln**: [Regeln für alle und für Gruppen](help:admin-rules).
- **Kalender oder Liste erstellen** (sichtbar, solange bei dir Kalender und Aufgaben eingeschaltet ist) und **Neuer Gruppenchat** (solange bei dir Chat eingeschaltet ist): [Gruppenkalender und Aufgabenlisten der Gruppe](help:groups-take-task).

**Eine Gruppe löschen**

Das Löschen lässt sich nicht rückgängig machen. Mit der Gruppe verschwinden:

- ihre Regeln und Mitgliedschaften. Für die Mitglieder gelten nur noch die Regeln für alle und die ihrer anderen Gruppen; das kann lockerer sein.
- jede Freigabe an die Gruppe. Die früheren Mitglieder verlieren die Kalender und Aufgabenlisten der Gruppe und jeden Kalender und jedes Adressbuch, das mit der Gruppe geteilt war. Darin wird nichts gelöscht: Ein Gruppenkalender oder eine Aufgabenliste der Gruppe wird zu einem Kalender der Organisation mit allen Terminen. Du findest ihn unter Verwaltung › Kalender und kannst ihn dort neu teilen. Das Fenster sagt das, bevor du bestätigst; die Mitglieder erfahren es nicht.
- die Verbindung zu einem Gruppenchat. Alle bleiben als einfache Mitglieder im Chat.

1. Wähle auf der Seite der Gruppe in der Zeile **Diese Gruppe löschen** die Schaltfläche **Gruppe löschen**.

![In der Zeile „Diese Gruppe löschen“ steht rechts die Schaltfläche „Gruppe löschen“.](img:admin-groups-delete)

2. Gib **Dein Passwort** ein und wähle **Gruppe löschen**.

### So funktioniert es

- Der Inhaber und die Administration erstellen und löschen Gruppen und legen die Leitung fest. Nur das Löschen fragt nach dem Passwort.
- Ein Mitglied bekommt die Stufe eines Gruppenkalenders, sobald es der Gruppe beitritt, und verliert sie, wenn es die Gruppe verlässt.
- Ein Chat folgt der Gruppe, wenn er auf der Seite der Gruppe mit **Neuer Gruppenchat** oder im Chat mit **Die Mitglieder einer Gruppe** erstellt wurde. Wer in die Gruppe aufgenommen wird, tritt dem Chat bei; wer aus der Gruppe entfernt wird, verlässt ihn.
- Gruppen haben kein eigenes Adressbuch; ein geteiltes Adressbuch wird mit einer Gruppe geteilt wie mit einer Person.

### Wenn es fehlschlägt

- „Nur die Administration kann eine Leitung aus einer Gruppe entfernen.“: Eine Leitung ohne Administratorrechte hat es versucht.
- Das Hinzufügen einer Person wird mit einem Text abgelehnt, der die Gruppe oder Person nennt: Die Regeln ihrer Gruppen passen nicht zusammen (400 `POLICY_CONFLICT`).
