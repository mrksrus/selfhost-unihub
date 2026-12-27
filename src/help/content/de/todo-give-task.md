---
id: todo-give-task
section: todo
title-user: Jemandem eine Aufgabe geben
title-admin: Aufgaben zuweisen
search: zuweisen, Zuweisung, Aufgabenzuweisung, Aufgabenverteilung, delegieren, übertragen, weitergeben, Aufgabe verteilen, abgeben, Zuständigkeit ändern, zuständig, verantwortlich, Teamaufgabe, wer macht was, neu zuweisen, zurücknehmen, meine Aufgaben
---

## user

1. Öffne **Aufgaben** und suche die Aufgabe.
2. Tippe am Ende der Zeile der Aufgabe auf **⋯** und wähle **Zuweisen…**.
3. Wähle die Person unter **Sehen diese Liste**, oder gib ihren Namen ein und wähle sie aus.

![In der geöffneten Personenauswahl ist unter „Sehen diese Liste“ Blair Example angehakt.](img:todo-give-task-picker)

4. Fragt UniHub, ob du die Liste teilen willst, sieht die Person sie noch nicht. Mit **Teilen und zuweisen** kann sie die ganze Liste lesen und Unteraufgaben hinzufügen. Tippe nur darauf, wenn du das willst; sonst auf **Abbrechen**.

An der Aufgabe stehen jetzt die Initialen der Person. Sie findet die Aufgabe unter **Mir zugewiesen**, auch wenn bei ihr keine Benachrichtigung **Aufgabe für dich** ankommt.

Die Person kann die Aufgabe beginnen und abhaken. Sobald sie die Aufgabe erledigt hat, bekommst du eine Benachrichtigung.

Um die Aufgabe neu zuzuweisen, wähle noch einmal **Zuweisen…** und dann jemand anderen oder **Niemand**.

### Wenn es nicht klappt

- **Zuweisen…** ist grau: Die Liste gehört zu einem Kalender außerhalb von UniHub. Verschiebe die Aufgabe zuerst in eine von UniHubs eigenen Listen.
- **Bitte …, die Liste zu teilen**: Nur wer die Liste verwaltet, kann sie für diese Person sichtbar machen. Frage die Person, die dort genannt ist.
- **Niemand mit diesem Namen in deiner Reichweite**: Prüfe die Schreibweise oder frage deine Administration.

Verwandt: [Eine Aufgabe auf mehrere Personen aufteilen](help:todo-projects) · [Eine Aufgabe aus der Liste deiner Gruppe übernehmen](help:groups-take-task)

## admin

Aufgabe: Zeilenmenü (**⋯**) oder Board-Zeile › **Zuweisen…**; in **Neue Aufgabe** und **Aufgabe bearbeiten** heißt das Feld **Zugewiesen an**. Unteraufgabe: ihr eigenes Menü › **Zuweisen…**.

### So funktioniert es

- Zuweisungen sind nur in UniHubs eigenen Listen möglich, die in Aufgaben angezeigt werden (sonst 400 `TASK_NOT_ASSIGNABLE`). Listen aus CalDAV, Google, Microsoft 365 oder Exchange erlauben auch keine Fälligkeitsdaten für Unteraufgaben.
- Zum Zuweisen ist **Darf bearbeiten** für die Liste nötig. Mit **Darf Unteraufgaben hinzufügen** lassen sich die selbst angelegten Unteraufgaben zuweisen. Die zugewiesene Person muss aktiv sein, Kalender eingeschaltet haben und mindestens **Darf lesen** haben.
- Wer die Liste verwaltet, bekommt für eine Person, die sie nicht sieht, **Zum Zuweisen teilen** angeboten; derselbe Schritt gibt dieser Person **Darf Unteraufgaben hinzufügen**.
- Eine Zuweisung gibt ein Recht dazu: den Status zu ändern (Offen, In Arbeit, Erledigt), auch in einer Liste, die die Person nur lesen darf. Sie nimmt kein Recht weg.
- Die Auswahl zeigt die Personen, die die Liste schon sehen. Die Suche findet außerdem die Personen aus den Gruppen der zuweisenden Person, oder jede aktive Person, wenn die Regel **Mit wem Mitglieder Kalender und Aufgabenlisten teilen dürfen** auf **Alle in der Organisation** steht. Die Administration findet alle.
- Benachrichtigungen: „Aufgabe für dich“ an die zugewiesene Person, höchstens eine je Eintrag in 10 Minuten und nur, solange sie die Liste lesen darf. „Aufgabe erledigt“ an die zuweisende Person, wenn jemand anderes die Aufgabe erledigt.
- Ein Projekt ist eine Aufgabe mit Unteraufgaben. Jede Unteraufgabe hat einen eigenen Status und kann eine eigene Zuweisung und ein Fälligkeitsdatum haben. Auch wenn alle Unteraufgaben erledigt sind, muss die Aufgabe selbst noch als erledigt markiert werden.

### Grenzen

- Eine Aufgabe lässt sich nicht in eine abgeglichene Liste verschieben, solange sie zugewiesen ist oder eine Unteraufgabe eine Zuweisung oder ein Fälligkeitsdatum hat (409 `TASK_PLANNED`).
- Verliert die zugewiesene Person den Zugriff (Freigabe entfernt, Gruppe verlassen, Kalender aus, deaktiviert), bleibt ihr die Aufgabe zugewiesen. Bei den Initialen steht dann „<Name> zugewiesen, sieht diese Liste aber nicht mehr“. Wird die Person gelöscht, ist die Aufgabe niemandem zugewiesen.
- Die Liste einer Person hat kein **Aufgabe zurückgeben**. Darf die zugewiesene Person die Liste bearbeiten, wählt sie unter **Zuweisen…** den Eintrag **Niemand**; sonst weist jemand, der die Liste bearbeiten darf, die Aufgabe neu zu. Eine Aufgabenliste der Gruppe hat **Aufgabe zurückgeben**.

### Wenn es fehlschlägt

- „Diese Person kann die Liste nicht sehen. Bitte den Inhaber, sie mit ihr zu teilen.“: Wer die Liste verwaltet, muss sie zuerst teilen.
- „Kalender und Aufgaben sind für diese Person aus.“: Prüfe die Module der Person, bevor du es noch einmal versuchst.
