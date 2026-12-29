---
id: account-bin
section: account
title-user: Etwas Gelöschtes zurückholen
title-admin: Der Papierkorb
search: Mülleimer, Müll, Trash, gelöschte Elemente, zuletzt gelöscht, Löschen rückgängig machen, retten, wiederfinden, versehentlich gelöscht, aus Versehen gelöscht, Kontakt weg, Termin weg, Aufgabe verschwunden, dauerhaft löschen, unwiderruflich, Aufbewahrung
---

## user

1. Öffne **Einstellungen** und wähle **Papierkorb**.
2. Suche den Eintrag unter **Im Papierkorb**.
3. Tippe auf **Wiederherstellen**.

Der Hinweis **Wiederhergestellt** erscheint, und der Eintrag ist wieder da.

Im Papierkorb liegen gelöschte Kontakte, Termine, Aufgaben, Aufnahmen und Kalender. Eine gelöschte E-Mail liegt nicht hier: Sieh im Ordner **Gelöscht** ihres E-Mail-Kontos nach. Chat-Nachrichten kommen nicht in den Papierkorb.

Direkt nach dem Löschen holt auch **Rückgängig** im Hinweis **In den Papierkorb verschoben** den Eintrag zurück.

**Wie lange Einträge bleiben**

Wähle unter **Gelöschtes behalten für** entweder **7 Tage**, **30 Tage**, **90 Tage** oder **Bis ich sie lösche**. Nach dieser Zeit ist ein Eintrag endgültig gelöscht. Eine kürzere Zeit gilt auch für das, was schon im Papierkorb liegt.

**Endgültig löschen**

Das lässt sich nicht rückgängig machen. Für einen einzelnen Eintrag tippst du daneben auf **⋯**, wählst **Endgültig löschen** und tippst dann noch einmal auf **Endgültig löschen**. Für alle tippst du auf **Papierkorb leeren** und dann auf **Endgültig löschen**.

![Im Papierkorb steht im geöffneten Menü „⋯“ unter „Wiederherstellen“ der Eintrag „Endgültig löschen“.](img:account-bin-menu)

### Wenn es nicht klappt

- UniHub fragt nach einem anderen Kalender oder einer anderen Liste: Der bisherige Ort ist weg oder lässt sich nicht ändern. Wähle einen, der nicht grau ist, und tippe auf **Dort wiederherstellen**, oder tippe auf **Nicht jetzt**.
- **Endgültig löschen** und **Papierkorb leeren** sind grau: Deine Administration erlaubt nicht, endgültig aus dem Papierkorb zu löschen.
- Der Papierkorb lädt nicht: Er braucht eine Verbindung.

Verwandt: [Deine Daten oder dein Konto löschen](help:account-delete) · [Eine Kopie deiner Daten herunterladen](help:account-export)

## admin

Einstellungen › Papierkorb enthält die gelöschten Einträge einer Person aus allen Modulen; Kontakte, Kalender und Aufnahmen zeigen dieselbe Liste für ihre eigenen Einträge. Verwaltung › Richtlinien › Papierkorb und Daten: Stelle **Personen dürfen den Papierkorb leeren oder endgültig löschen** auf **Nicht erlaubt**; nur dann gilt **Gelöschte Einträge bleiben mindestens** (30 Tage, 90 Tage oder Bis zur Wiederherstellung).

### So funktioniert es

- In den Papierkorb kommen Kontakte (auch die auf dem Telefon gelöschten), Termine, Aufgaben, Aufnahmen, Kalender und die Kontakte eines geteilten Adressbuchs. Der ganze Eintrag bleibt erhalten. E-Mails nutzen ihre Ordner Gelöscht; Chat-Nachrichten haben keinen Papierkorb.
- Jede Person wählt eine Frist von 7, 30 (Standard) oder 90 Tagen, oder unbegrenzt. Eine kürzere Frist gilt auch für das, was schon im Papierkorb liegt.
- Jede Stunde läuft eine Bereinigung. Sie löscht Einträge, deren Frist abgelaufen ist, aber nie, solange das Modul aus ist, und nie, was deine Mindestfrist noch schützt.
- Im Papierkorb eines geteilten Adressbuchs, eines Gruppenkalenders oder eines Kalenders der Organisation bleiben Einträge 30 Tage oder so lange, wie deine Mindestfrist verlangt. Alle, die dort bearbeiten dürfen, sehen diesen Papierkorb. Ein Eintrag, der aus dem Kalender einer Person gelöscht wird, liegt auch im Papierkorb des Inhabers, mit dessen Frist.
- Ein wiederhergestellter Termin kommt mit Unteraufgaben, Teilnehmenden und der Reihenfolge des Inhabers zurück, und für alle, die ihn noch sehen können, mit ihren eigenen Erinnerungen. Das Wiederherstellen eines abgeglichenen Kalendereintrags erstellt ihn auf dem Kalenderserver neu. Ist sein Kalender weg oder schreibgeschützt, fragt ein Dialog nach einem anderen Kalender oder einer anderen Liste.
- Unter Aufgaben gibt es keinen eigenen Eintrag für den Papierkorb: Gelöschte Aufgaben liegen im Papierkorb des Kalenders und unter Einstellungen › Papierkorb.
- Der Papierkorb ist im Backup des Servers enthalten, nicht in **Meine Daten exportieren**.

### Grenzen

- Ist das endgültige Löschen verboten, sind **Endgültig löschen** und **Papierkorb leeren** ausgegraut, mit „Deine Administration erlaubt nicht, Einträge endgültig aus dem Papierkorb zu löschen.“ Die kürzeren Zeiten sind ausgegraut, mit „Deine Administration behält Gelöschtes mindestens <n> Tage.“ oder „Deine Administration behält Gelöschtes, bis es wiederhergestellt wird.“
- Solange das endgültige Löschen nicht erlaubt ist, kann auch niemand aus dem Ordner Gelöscht eines E-Mail-Kontos im Download-Modus löschen.
- **Alles löschen** unter Einstellungen › Daten löschen geht nicht über den Papierkorb.
- Im Papierkorb des Kalenders einer anderen Person muss auch die Regel des Inhabers das endgültige Löschen erlauben: „Die Regeln für den Inhaber dieses Kalenders erlauben nicht, seine Einträge endgültig zu löschen.“
- Der Papierkorb eines gesperrten Moduls verlangt das Entsperren. Der Papierkorb braucht eine Verbindung.

### Wenn es fehlschlägt

- „Leeren angehalten“ / „<n> Einträge wurden gelöscht, bevor deine Administration das Löschen aus dem Papierkorb gestoppt hat. Der Rest bleibt im Papierkorb.“: Die Regel hat sich geändert, während der Papierkorb geleert wurde.
- „Nichts wiederhergestellt“: Der Hinweis nennt den Grund.
