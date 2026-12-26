---
id: groups-manage
section: groups
title-user: Personen in deine Gruppe aufnehmen oder entfernen
title-admin: Die Leitung einer Gruppe
search: Teamleitung, Gruppenleiter, Gruppenadmin, neues Mitglied, in Gruppe einladen, rauswerfen, herausnehmen, Gruppenname, Teamkalender, Teamliste, Teamchat, Gruppe anlegen, Gruppe löschen, zweite Leitung, Stellvertretung
---

## user

Das kann nur die Leitung einer Gruppe.

1. Öffne **Einstellungen** und wähle **Deine Gruppen**. Auf dem Telefon stehen die **Einstellungen** unter **Mehr**.
2. Wähle die Gruppe.
3. Tippe unter **Mitglieder** auf **Personen hinzufügen** und wähle sie aus.

Die neuen Mitglieder bekommen sofort die Kalender, die Listen und den Chat der Gruppe. UniHub sagt ihnen nicht Bescheid; sage es ihnen also selbst.

Um jemanden herauszunehmen, tippe neben dem Namen auf **Entfernen**. Die Person verliert, was die Gruppe ihr gegeben hat; gelöscht wird nichts. Den Namen der Gruppe änderst du mit **Umbenennen**.

**Der Gruppe einen Kalender, eine Aufgabenliste oder einen Chat geben**

- Tippe unter **Kalender** auf **Neuer Kalender**. Wähle **Gruppenkalender** für Termine, die alle kennen sollen. Wähle **Aufgabenliste der Gruppe** für Aufgaben, die die Mitglieder verteilen und übernehmen.
- Tippe unter **Chat** auf **Neuer Gruppenchat** und gib ihm einen Namen. Er hat immer genau die Mitglieder der Gruppe.

### Wenn es nicht klappt

- Jemanden aus der Leitung kannst du nicht entfernen: **Nur die Administration entfernt jemanden aus der Leitung.**
- Auf der Seite der Gruppe fehlt **Kalender** oder **Chat**: Diese Seite von UniHub ist für dich ausgeschaltet. Schalte sie unter **Einstellungen** › **Seiten und Module** ein.
- Du möchtest eine neue Gruppe, eine weitere Leitung oder andere Regeln für die Gruppe: Frage deine Administration.

Verwandt: [Deine Gruppen ansehen](help:groups-your-groups) · [Eine Aufgabe aus der Liste deiner Gruppe übernehmen](help:groups-take-task) · [Einen Gruppenchat beginnen](help:chat-group)

## admin

Die Seite einer Gruppe für ihre Leitung: Einstellungen › **Deine Gruppen** › die Gruppe, mit **Mitglieder** (**Personen hinzufügen**, **Entfernen**, **Umbenennen**), **Kalender** (**Neuer Kalender**) und **Chat** (**Neuer Gruppenchat**).

### So funktioniert es

- Gruppen sind flach. Eine Mitgliedschaft ist Mitglied oder Leitung; die Leitung ist keine Rolle. „Alle“ ist die eingebaute Gruppe aller aktiven Personen.
- Die Leitung nimmt Mitglieder auf und entfernt sie, benennt die Gruppe um und legt ihre Kalender, ihre Aufgabenlisten und ihren Chat an.
- Die Leitung kann keine Gruppe erstellen oder löschen, niemanden zur Leitung machen, niemanden aus der Leitung entfernen und die Regeln der Gruppe nicht ändern. Das erledigt die Administration unter Verwaltung › **Gruppen**.
- Die Seite eines Mitglieds zeigt die Leitung und ob die Gruppe eigene Regeln hat. Die Mitgliederliste und die Regeln der Gruppe liefert der Server nur an die, die die Gruppe leiten.
- Eine Änderung der Mitgliedschaft nimmt die Regelsperre und wird auf Richtlinienkonflikte geprüft (400 `POLICY_CONFLICT`). Sie wirkt sofort auf die Module, Adressbücher und Kalender der Person.
- Kalender, Adressbücher und Chats erreichen die Mitglieder über Freigaben an die Gruppe. Wer dazukommt, hat sofort die Stufe der Gruppe; wer geht, verliert sie. Gelöscht wird dabei nichts.
- Ein Gruppenchat, der der Gruppe folgt, hat genau ihre Mitglieder: Wer hinzugefügt wird, kommt in den Chat, wer entfernt wird, verlässt ihn.
- Niemand erfährt, dass er aufgenommen wurde. Ändern die Regeln der Gruppe die Regeln einer Person, öffnet sich bei ihrem nächsten Start das Fenster „Deine Administration hat die Datenregeln geändert“.

### Grenzen

- **Kalender** erscheint nur, solange Kalender für die Leitung eingeschaltet ist, **Chat** nur, solange Chat eingeschaltet ist.
- Eine Gruppe ohne Leitung sagt ihren Mitgliedern: „Diese Gruppe hat keine Leitung. Die Administration kümmert sich um sie.“
- Was Mitglieder in einem Gruppenkalender und in einer Aufgabenliste der Gruppe dürfen: siehe [Eine Aufgabe aus der Liste deiner Gruppe übernehmen](help:groups-take-task).

### Was Personen fragen

- „Wie komme ich in eine Gruppe?“ Die Leitung der Gruppe oder die Administration nimmt die Person auf.
- „Ich wurde entfernt. Ist meine Arbeit weg?“ Nein. Der Zugriff endet; gelöscht wird nichts.
- „Keine solche Gruppe“ / „Sie wurde gelöscht, oder du bist nicht mehr darin.“: Die Person hat eine Gruppe geöffnet, die gelöscht wurde oder die sie verlassen hat.
