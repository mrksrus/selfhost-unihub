---
id: admin-modules
section: admin
title-admin: Module für alle und für Gruppen
search: Funktion, Funktionen, Apps, Funktion ausschalten, E-Mail deaktivieren, Chat deaktivieren, abschalten, Seite ausblenden, aus dem Menü entfernen, Seite fehlt, Seite verschwunden, Menüpunkt weg, grauer Schalter, Lizenz
---

## user

Die Administration entscheidet, welche Teile von UniHub deine Organisation nutzt. Fehlt eine Seite wie E-Mail oder Chat, frage dort nach. Deine eigenen Schalter stehen in [Deinen Namen, deine Zeitzone und deine Seiten ändern](help:account-pages).

## admin

Verwaltung › Richtlinien › **Module und Seiten**. Eine eigene Seite für Module gibt es nicht. Wähle unter **Regeln für** eine Gruppe oder **Alle** und stelle eine Zeile auf **Erlaubt** oder **Nicht erlaubt**. Wähle dann **Änderungen speichern…** und bestätige mit deinem Passwort. Eine Gruppe kann ein Modul nur ausschalten.

Zeilen: **E-Mail**, **Kalender und Aufgaben**, **Kontakte**, **Aufnahmen und Musik**, **Chat** und **Seite Musik**. Mit der letzten Zeile blendest du nur die Seite Musik aus. Aufnahmen bleiben eingeschaltet.

### So funktioniert es

- Es wird nichts gelöscht. Die Regel hat Vorrang vor den persönlichen Einstellungen, ändert sie aber nicht. Erlaubst du das Modul wieder, gelten die bisherigen Einstellungen jeder Person.
- Ein ausgeschaltetes Modul verschwindet aus der Navigation, aus Mehr, aus der Wahl der Startseite und aus der Suche. Seine Routen antworten mit 403 `MODULE_DISABLED`.
- Seine Arbeit im Hintergrund endet (Abgleich und Löschen von E-Mails, Kalenderabgleich, Erinnerungen), ebenso seine Benachrichtigungen. Neue Offline-Kopien lassen es aus, und ein Export bietet nur eingeschaltete Module an. Das Backup des Servers enthält weiterhin alles.
- Kalender und Aufgaben lassen sich als Modul nur gemeinsam ausschalten. Dasselbe gilt für Aufnahmen und Musik. Anrufe gehören zum Chat: Ist Chat aus, kann eine Person weder anrufen noch angerufen werden.
- Sind Kontakte aus, verliert die Person auch das Firmenverzeichnis, die geteilten Adressbücher und deren Vorschläge. Telefone entfernen die UniHub-Kontakte beim nächsten Abgleich.
- Eine gespeicherte Änderung gilt sofort, ohne Neustart. Sie leert nur die Offline-Kopie des aktuellen Browsers; andere Geräte verwerfen ihre, sobald sie wieder online sind.
- Jede Person hat eigene Schalter unter Einstellungen › Seiten und Module. Eine Regel zeigt den Schalter grau und nennt den Grund, zum Beispiel „Deine Administration hat E-Mail ausgeschaltet.“
- Verwaltung › Kalender und der Abschnitt Kalender auf der Seite einer Gruppe setzen voraus, dass Kalender und Aufgaben bei dir eingeschaltet ist.

### Wenn es fehlschlägt

- „Das Modul <Name> ist nicht verfügbar“ oder „Die Seite <Name> ist nicht verfügbar“ mit „Die Daten bleiben erhalten.“: Eine Person hat die Seite über ihre Adresse geöffnet.
- „Chat ist für <Name> aus.“: Jemand hat einer Person geschrieben, deren Chat aus ist.
- 403 `POLICY_FORBIDS`: Eine Person wollte ein Modul einschalten, das eine Regel verbietet.
