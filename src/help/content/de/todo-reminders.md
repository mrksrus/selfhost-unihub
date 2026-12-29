---
id: todo-reminders
section: todo
title-user: An eine Aufgabe erinnert werden
title-admin: Erinnerungen und Benachrichtigungen zu Aufgaben
search: Alarm, Wecker, Hinweis, Fälligkeit, Frist, Warnung vor Termin, Aufgabe zugewiesen, jemand hat meine Aufgabe erledigt, keine Erinnerung, Erinnerung kommt nicht, schlummern, Push
---

## user

Erinnerungen hat nur eine Aufgabe mit Datum. Eine Aufgabe unter **Ohne Datum** hat keine.

1. Öffne **Aufgaben**, tippe am Ende der Zeile der Aufgabe auf **⋯** und wähle **Bearbeiten**.
2. Tippe unter **Erinnerungen (bis zu 3)** auf **Erinnerung hinzufügen**. Das fügt eine Erinnerung **15 Minuten vorher** hinzu.

![Die neue Erinnerung „15 Minuten vorher“ steht zwischen „Zum Terminbeginn“ und „Erinnerung hinzufügen“.](img:todo-reminders-edit)

3. Tippe auf **Änderungen speichern**.

Bei einer neuen Aufgabe mit Datum ist eine Erinnerung voreingestellt: **Zum Terminbeginn**. Bei einer Aufgabe aus einer E-Mail mit Tag, aber ohne Uhrzeit bedeutet **Erinnere mich am Morgen**: um 9:00 Uhr.

Die Erinnerung zeigt den Titel der Aufgabe und wann sie beginnt, zum Beispiel **Termin beginnt in 15 Minuten**, **Termin beginnt morgen um 09:00** oder **Termin beginnt jetzt**. Dort steht „Termin“ auch bei einer Aufgabe. Sie kommt nicht, wenn die Aufgabe bis dahin erledigt ist.

Tag und Uhrzeit nennt sie nur, wenn unter **Einstellungen** › **Profil** eine Zeitzone gespeichert ist. Sonst nennt sie die Stunden, zum Beispiel **Termin beginnt in 24 Stunden**.

Für heute fällige oder überfällige Aufgaben gibt es keine zusätzliche Benachrichtigung. Das Fälligkeitsdatum einer Unteraufgabe löst keine Erinnerung aus. Sieh auf der Seite **Heute** nach oder in Aufgaben in der Ansicht **Überfällig**.

**Was Aufgaben dir sonst melden**

- **Aufgabe für dich**: Jemand hat dir eine Aufgabe oder Unteraufgabe zugewiesen.
- **Aufgabe erledigt**: Jemand hat eine Aufgabe erledigt, die du zugewiesen hast.
- **Aufgabe zurückgegeben**: Jemand hat dir eine solche Aufgabe zurückgegeben.

**Ein- oder ausschalten**

Öffne **Einstellungen** › **Benachrichtigungen**. Unter **Erinnerungen** hat jede Liste einen Schalter. Er gilt für die Erinnerungen der Liste und für die drei Benachrichtigungen oben.

### Wenn es nicht klappt

- Es kommt gar nichts an: Lies [Benachrichtigungen auf diesem Gerät bekommen](help:start-notifications).
- Es kommen keine Erinnerungen mehr: Öffne **Einstellungen** › **Seiten und Module** und schalte bei **Kalender und Aufgaben** die **Arbeit im Hintergrund** ein.
- Dort steht nur **Terminerinnerung** oder **Aufgabenerinnerung**: Wähle unter **Was eine Erinnerung zeigt** den Eintrag **Titel und Zeit**.

Verwandt: [Eine Aufgabe anlegen und abhaken](help:todo-add-task) · [Eine Aufgabe auf heute, auf eine andere Zeit oder in eine andere Liste verschieben](help:todo-move-date) · [Jemandem eine Aufgabe geben](help:todo-give-task)

## admin

Erinnerungen einer Aufgabe: Zeilenmenü › **Bearbeiten** › **Erinnerungen (bis zu 3)**. Schalter jeder Person: Einstellungen › Benachrichtigungen › **Erinnerungen**, einer je Kalender (jede Aufgabenliste ist ein Kalender), und **Was eine Erinnerung zeigt**. Einen eigenen Schalter für Aufgaben, für „Aufgabe für dich“ oder für Erinnerungen getrennt von neuen Einträgen gibt es nicht.

### So funktioniert es

- Nur eine Aufgabe mit Datum hat Erinnerungen; eine neue bekommt „Zum Terminbeginn“. Eine Aufgabe ohne Datum hat keine, und das Fälligkeitsdatum einer Unteraufgabe löst keine aus.
- Erinnerungen gelten je Person: Der Inhaber des Kalenders setzt seine, und alle anderen mit **Darf lesen** oder mehr setzen ihre eigenen.
- Der Server prüft Erinnerungen alle 30 Sekunden. Eine Erinnerung entfällt, wenn die Aufgabe bis dahin erledigt oder gestrichen ist. Kommt sie später, zum Beispiel nach dem Wiederherstellen aus dem Papierkorb, nennt sie die Zeit, die noch bleibt; eine nach ihrem Beginn wiederhergestellte Aufgabe schickt keine.
- Text der Erinnerung: der Titel der Aufgabe, mit „Termin beginnt jetzt“, „Termin beginnt in <n> Minuten“ (oder Stunden), „Termin beginnt morgen um <Uhrzeit>“ oder „Termin beginnt am <Datum> um <Uhrzeit>“, auch bei Aufgaben; ganztägig heißt es „Heute ganztägig“, „Morgen ganztägig“ oder „Am <Datum> ganztägig“. Tag und Uhrzeit gelten in der gespeicherten Zeitzone der Person. Ohne eine bleibt es bei Stunden oder Minuten, und ganztägig gilt der Tag in der Zone des Termins oder, wenn auch die nicht bekannt ist, nur „Ganztägig“. Bei der Auswahl **Nichts, nur „Terminerinnerung“**: „Aufgabenerinnerung“ für eine Aufgabe ohne Zeit im Kalender, sonst „Terminerinnerung“.
- „Aufgabe für dich“: „<Person>: <Titel>“, bei einer Unteraufgabe „<Unteraufgabe> in <Aufgabe>“.
- „Aufgabe erledigt“: „<Person> hat <Titel> erledigt“, an die zuweisende Person, wenn jemand anderes die Aufgabe erledigt.
- „Aufgabe zurückgegeben“: „<Person> hat <Titel> zurückgegeben“, an die zuweisende Person, wenn die zugewiesene Person **Aufgabe zurückgeben** wählt oder ihren eigenen Eintrag einer Gruppenliste von In Arbeit zurück nach Offen verschiebt.
- Diese drei sind eine Art (`task-assigned`). Sie gehen nur an die betroffene Person, nie an die handelnde, höchstens eine je Eintrag und Person in 10 Minuten. Zugestellt werden sie nur, solange die Person die Liste noch lesen darf und ihr, bei „Aufgabe für dich“, der Eintrag noch zugewiesen ist. Sie folgen dem Schalter des Kalenders und der Auswahl für Erinnerungen und verfallen nach 7 Tagen. **Bei Änderungen anderer benachrichtigen** gilt für sie nicht.
- „Neue Aufgabe“: für einen Eintrag, der von einem abgeglichenen Kalenderserver kommt.

### Grenzen

- Keine Benachrichtigung „heute fällig“ und keine „überfällig“; nur die Erinnerungen.
- Ist die **Arbeit im Hintergrund** von Kalender und Aufgaben aus (Einstellungen › Seiten und Module, ein eigener Schalter jeder Person), kommen keine Erinnerungen.
- Verwaltung › Richtlinien › Benachrichtigungen › **Benachrichtigungen zeigen höchstens** (`notifications.detail`) begrenzt die Angaben. Eine Erinnerung behält Titel und Zeit, außer die Richtlinie erlaubt keine Angaben.
