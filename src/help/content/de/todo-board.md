---
id: todo-board
section: todo
title-user: Deine Aufgaben auf einem Board sehen
title-admin: Das Board
search: Kanban, Spalten, Karten, Swimlanes, Trello, Aufgabe ziehen, Karte verschieben, Karte hängt, Karte lässt sich nicht verschieben, Ziehen geht nicht, Team-Board, Aufgabenboard, wer macht was, Arbeitslast, Statusansicht, Übersicht
---

## user

1. Öffne **Aufgaben** und wähle unter **Ansicht** das **Board**.
2. Wähle, wie das Board sortiert ist:

- **Nach Projekt**: eine Karte für jede Aufgabe mit Unteraufgaben und **Einzelne Aufgaben** für den Rest.
- **Nach Status**: **Offen**, **In Arbeit** und **Erledigt**.
- **Nach Person**: **Frei zum Übernehmen**, **Du** und eine Karte für jede andere Person.

![Bei der Gruppierung „Nach Person“ zeigt das Board die Karten „Frei zum Übernehmen“ und „Du“.](img:todo-board-person)

3. Um eine Zeile zu verschieben, tippe auf ihren Kreis: einmal für **In Arbeit**, noch einmal für **Erledigt**. Oder ziehe die Zeile auf einen anderen Status. Auf einem Touchscreen hältst du sie zuerst einen Moment.

Unter **Nach Person** weist du eine Zeile zu, indem du sie auf die Karte einer Person ziehst. Ihr Status bleibt.

Das Board zeigt die Liste, die unter **Liste** gewählt ist. In ein anderes Projekt lässt sich eine Zeile nicht ziehen.

Ein Klick auf den Titel einer Zeile benennt sie um. Um die Aufgabe zu öffnen, tippe an der Zeile auf **⋯** und wähle **Aufgabe öffnen**. Mit der Maus fährst du über die Zeile, um **⋯** zu sehen.

### Wenn es nicht klappt

- Eine Zeile lässt sich nicht verschieben: Tippe an ihr auf **⋯**. Der graue Eintrag oben im Menü nennt den Grund, zum Beispiel, dass jemand anderes die Aufgabe hat.
- **Diese Aufgabe ist erledigt. Öffne sie wieder, um ihre Unteraufgaben zu ändern.**: Tippe auf den Kreis der Aufgabe, um sie wieder zu öffnen.
- **Inzwischen geändert**: Jemand anderes hat die Zeile vor dir übernommen oder verschoben. Es wurde nichts geändert.

Verwandt: [Eine Aufgabe auf mehrere Personen aufteilen](help:todo-projects) · [Eine Aufgabe aus der Liste deiner Gruppe übernehmen](help:groups-take-task) · [Jemandem eine Aufgabe geben](help:todo-give-task)

## admin

Aufgaben › **Board**, dann **Nach Projekt** (Standard), **Nach Status** oder **Nach Person**. Das Board zeigt, was die Seite Aufgaben lädt. Es speichert selbst nichts. Eine Änderung erscheint auf jedem offenen Board ohne Neuladen.

### Wer was verschieben darf

- Status einer Aufgabe: **Darf bearbeiten** für die Liste, oder die Aufgabe ist der Person zugewiesen.
- Status einer Unteraufgabe: **Darf bearbeiten**, oder **Darf Unteraufgaben hinzufügen** bei einer selbst hinzugefügten Unteraufgabe, oder sie ist der Person zugewiesen.
- Einen Eintrag zuweisen: **Darf bearbeiten**; bei einer selbst hinzugefügten Unteraufgabe genügt **Darf Unteraufgaben hinzufügen**. Nur in UniHubs eigenen Listen, die in Aufgaben angezeigt werden.
- Unteraufgaben eines Projekts umsortieren: nur **Darf bearbeiten**. Die Reihenfolge einzelner Aufgaben legt jede Person für sich fest.
- In der Aufgabenliste einer Gruppe übernimmt ein Mitglied einen freien offenen Eintrag, indem es ihn beginnt, und gibt den eigenen frei, indem es ihn von In Arbeit zurück nach Offen verschiebt. Derselbe Schreibvorgang ändert die Zuweisung.

### So funktioniert es

- Wer eine Unteraufgabe beginnt, beginnt im selben Schreibvorgang ihre Aufgabe, außer die Aufgabe ist erledigt oder gestrichen. Sind alle Unteraufgaben erledigt, ist die Aufgabe damit nicht erledigt: Nach Status führt das Projekt dann als eigene Zeile unter In Arbeit.
- Ziehst du einen Eintrag auf einen anderen Status, wirkt das wie ein Klick auf den Kreis. In der Ansicht Nach Person weist du den Eintrag der Person zu, auf deren Karte du ihn ziehst; der Status ändert sich dabei nie. Ziehst du ihn auf **Frei zum Übernehmen**, nimmst du ihn der Person weg, die ihn hat. In ein anderes Projekt lässt sich nichts ziehen.

### Wenn es fehlschlägt

Eine Zeile, die sich nicht verschieben lässt, nennt den Grund als ausgegrauten ersten Eintrag ihres Menüs und im Tooltip des Kreises.

- „<Name> hat das übernommen. Nur <Name> oder jemand, der die Liste bearbeiten darf, kann es verschieben.“
- „Diese Aufgabe ist erledigt. Öffne sie wieder, um ihre Unteraufgaben zu ändern.“
- „Verschieben braucht eine Verbindung.“: offline oder noch beim Laden; das ganze Board ist schreibgeschützt.
- „Inzwischen geändert“ mit „Diese Aufgabe wurde übernommen oder geschlossen. Aktualisiere das Board.“: Der Server hat ein Übernehmen, ein Freigeben oder das Zuweisen eines freien Eintrags abgelehnt.
- „Aufgabe konnte nicht aktualisiert werden“ mit „Du kannst diesen Kalender nicht ändern.“: Die Stufe der Person für die Liste deckt die Änderung nicht.
