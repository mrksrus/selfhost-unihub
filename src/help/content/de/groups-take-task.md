---
id: groups-take-task
section: groups
title-user: Eine Aufgabe aus der Liste deiner Gruppe übernehmen
title-admin: Gruppenkalender und Aufgabenlisten der Gruppe
search: nehmen, schnappen, melden, selbst zuweisen, mir zuweisen, mir selbst zuweisen, selbst übernehmen, freie Aufgabe, nicht zugewiesen, Pool, Aufgabenpool, Backlog, Team-Board, Kanban, zurückgeben, freigeben, Teamkalender, Dienstplan, Ankündigung, nur zur Information
---

## user

1. Öffne **Aufgaben**.
2. Wähle die Liste deiner Gruppe. Aufgaben zum Übernehmen stehen nur dort, nicht im Gruppenkalender.
3. Suche eine Aufgabe ohne Initialen. Die hat noch niemand.
4. Tippe am Ende ihrer Zeile auf **⋯** und wähle **Aufgabe übernehmen**.

![Im geöffneten Menü „⋯“ neben der freien Aufgabe steht „Aufgabe übernehmen“ ganz oben.](img:groups-take-task-menu)

Der Hinweis **In Arbeit und bei dir** erscheint, und die Aufgabe zeigt deine Initialen.

Um zu sehen, wer was hat, wähle **Board** und dann **Nach Person**. Aufgaben, die niemand hat, stehen unter **Frei zum Übernehmen**.

Schaffst du die Aufgabe doch nicht, tippe in ihrer Zeile auf **⋯** und wähle **Aufgabe zurückgeben**. Sie ist dann wieder frei.

### Wenn es nicht klappt

- **Diese Aufgabe wurde übernommen oder geschlossen**: Jemand hat sie vor dir übernommen oder erledigt. Aktualisiere die Seite und wähle eine andere freie Aufgabe.
- Im Menü fehlt **Aufgabe übernehmen**: Jemand hat die Aufgabe schon, oder du bist nicht in dieser Gruppe.

Verwandt: [Jemandem eine Aufgabe geben](help:todo-give-task) · [Deine Gruppen ansehen](help:groups-your-groups)

## admin

Als Leitung der Gruppe: Seite der Gruppe › Kalender und Aufgabenlisten › **Kalender oder Liste erstellen**. Als Administration: Verwaltung › Kalender › **Neuer Kalender**, mit der Gruppe unter **Für**. Wähle unter **Erstellen** entweder **Gruppenkalender** oder **Aufgabenliste der Gruppe** (der Titel des Fensters folgt deiner Wahl), lege **Name** und **Farbe** fest und wähle **Kalender erstellen** oder **Liste erstellen**.

### So funktioniert es

- Beide gehören der Gruppe, nicht einer Person. Die Leitung der Gruppe und die Administration verwalten sie.
- Im Gruppenkalender bekommen Mitglieder **Darf Unteraufgaben hinzufügen**. Sie lesen die Termine, setzen eigene Erinnerungen und fügen Unteraufgaben hinzu. Seine Termine erscheinen nicht in Aufgaben.
- In der Aufgabenliste der Gruppe bekommen Mitglieder **Darf bearbeiten**. Sie fügen Aufgaben hinzu, weisen sie einander zu und verschieben sie.
- **Aufgabe übernehmen** oder ein Klick auf den Kreis startet eine freie Aufgabe und weist sie dem Mitglied zu. Der Server sperrt die Zeile, während er Mitgliedschaft und Zuweisung prüft. So können nicht zwei Personen dieselbe Aufgabe übernehmen.
- Ein Mitglied gibt nur die eigene Aufgabe in Arbeit frei: mit **Aufgabe zurückgeben** oder **Zurück zu Offen**.
- Wer die Liste bearbeitet, kann eine Aufgabe beginnen, ohne sie zu übernehmen: **Nach In Arbeit verschieben, frei lassen**.
- Die Option **Für aktuelle Mitglieder sind Benachrichtigungen über Änderungen zunächst eingeschaltet** gilt nur für die Mitglieder beim Anlegen. Wer später dazukommt, schaltet **Bei Änderungen anderer benachrichtigen** in den Einstellungen des Kalenders selbst ein.
- Neue Mitglieder erhalten sofort die Rechte der Gruppe. Beim Austritt verlieren sie diese Rechte. UniHub löscht dabei keine Daten.

### Mitgliedern erlauben, Termine im Gruppenkalender zu ändern

Seite der Gruppe › Kalender und Aufgabenlisten, oder Verwaltung › Kalender › Menü des Kalenders (**Aktionen für <Name>**) › **Teilen** › **Was <Gruppe> darf** › **Darf bearbeiten**. Das gilt für den ganzen Kalender: Mitglieder können dann jeden Termin darin ändern und löschen.

### Grenzen

- Ein Gruppenkalender, der vor 0.42.1 angelegt wurde, hat Aufgaben eingeschaltet und zählt als Liste.
- Eine archivierte Liste nimmt keine Aufgaben an.
- Übernimmt jemand die Aufgabe einer anderen Person, bekommt diese Person keinen Hinweis.
