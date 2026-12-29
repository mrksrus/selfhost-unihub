---
id: contacts-shared-books
section: contacts
title-user: Kontakte in einem Adressbuch teilen
title-admin: Geteilte Adressbücher
search: Teamkontakte, Kundenliste, Lieferantenliste, gemeinsame Kontakte, gemeinsames Adressbuch, Familienkontakte, Zugriff geben, nur lesen, Teilen beenden, Kontakt verschieben, freigeben, Freigabe, Adressbuch freigeben
---

## user

1. Öffne **Kontakte**.
2. Tippe unter **Geteilt** auf **Neues Adressbuch**. Auf dem Telefon tippst du zuerst auf **Alle Kontakte** oder den Namen der Liste unter dem Seitentitel.
3. Gib unter **Name** einen Namen ein und tippe auf **Adressbuch erstellen**.
4. Tippe auf **Neuer Kontakt**, um einen Kontakt in das Adressbuch aufzunehmen.
5. Tippe auf **Teilen**.
6. Gib unter **Personen oder Gruppen hinzufügen** einen Namen ein und wähle **Darf lesen** oder **Darf bearbeiten**.

![Die geöffnete Liste neben „Blair“ bietet „Darf lesen“ und „Darf bearbeiten“ an, ausgewählt ist „Darf bearbeiten“.](img:contacts-shared-books-levels)

7. Tippe neben der Person auf **Hinzufügen** und dann auf **Fertig**.

Die anderen finden das Adressbuch unter **Kontakte** bei **Geteilt**.

**Eigene Kontakte hineinlegen**

Öffne einen deiner Kontakte, tippe auf **⋯** und wähle **Nach … kopieren** mit dem Namen des Adressbuchs. Dein eigener Kontakt bleibt. Die Kopie ist eigenständig: Eine Änderung an ihr ändert deinen Kontakt nicht, und umgekehrt.

![Das Menü „⋯“ eines deiner Kontakte mit „Nach Suppliers kopieren“ für das Adressbuch „Suppliers“.](img:contacts-add-menu)

**Löschen**

Löschst du einen Kontakt im Adressbuch, kommt er in dessen eigenen Papierkorb. Wer das Adressbuch bearbeiten darf, kann ihn unter **Gelöscht** wiederherstellen. Dort findest du ihn mit **Kontakte durchsuchen** über den Namen. **Papierkorb leeren** leert immer den ganzen Papierkorb, nicht nur, was eine Suche gefunden hat.

**Adressbuch löschen** im Menü **⋯** des Adressbuchs nimmt allen das Adressbuch und seine Kontakte weg. Nur die Administration kann es zurückholen, mindestens 30 Tage lang.

### Wenn es nicht klappt

- **Teilen**, **Umbenennen** oder **Adressbuch löschen** fehlt: Das hat nur, wer das Adressbuch angelegt hat, und die Administration.
- Unter **Personen oder Gruppen hinzufügen** fehlt ein Name: Du kannst mit deinen Gruppen und deren Mitgliedern teilen. Die Administration kann mit allen teilen.
- Du suchst Favoriten oder einen Export: Beides gibt es in einem geteilten Adressbuch nicht.

Verwandt: [Kontakte aus einer Datei importieren oder exportieren](help:contacts-import-export) · [Deine UniHub-Kontakte auf dem Android-Telefon sehen](help:contacts-phone) · [Personen deiner Organisation nachschlagen und deinen eigenen Eintrag ausfüllen](help:contacts-directory)

## admin

Jede angemeldete Person: Kontakte › Geteilt › **Neues Adressbuch**. Alle Adressbücher, auch gelöschte: Verwaltung › Geteilte Adressbücher.

### So funktioniert es

- Ein Adressbuch gehört der Organisation (Tabelle `address_books`) und bleibt, wenn die Person geht, die es erstellt hat.
- Drei Stufen, jede schließt die vorige ein: lesen, bearbeiten, verwalten. Es gilt die höchste Stufe, die eine Person direkt, über ihre Gruppen oder über „Alle“ erhält.
- Wer lesen darf, sieht das Adressbuch. Wer bearbeiten darf, fügt Kontakte hinzu, ändert, löscht, kopiert hinein, importiert und sieht den Papierkorb des Adressbuchs. Wer verwaltet, benennt um, beschreibt, teilt und löscht.
- Verwaltet wird ein Adressbuch von der Person, die es erstellt hat: „Wer das Adressbuch erstellt hat, verwaltet es; das bleibt, wie es ist.“ Der Dialog zum Teilen vergibt **Darf lesen** oder **Darf bearbeiten**. Die Administration verwaltet jedes Adressbuch.
- Reichweite: Ein Mitglied kann nur mit seinen Gruppen und deren aktiven Mitgliedern teilen, nie mit „Alle“ (403 `SHARE_OUT_OF_REACH`). Die Leitung einer Gruppe hat an Adressbüchern keine zusätzlichen Rechte.
- Eine Kopie aus den eigenen Kontakten einer Person bekommt eine neue ID und UID und ist nicht mit dem Original verknüpft. Höchstens 1.000 Kontakte je Kopiervorgang.
- Der Import in ein Adressbuch führt nie zusammen: „Als neu hinzufügen“ oder „Überspringen“.
- Der Papierkorb des Adressbuchs (**Ansicht** › **Gelöscht**, nur mit Bearbeitungsrecht) behält Kontakte 30 Tage. Verbietet eine Papierkorb-Regel das endgültige Löschen, gilt die strengste Mindestfrist dieser Regeln.
- Ein gelöschtes Adressbuch verschwindet bei allen, mit denen es geteilt ist, und beim nächsten Abgleich von ihren Telefonen. Du kannst es mindestens 30 Tage lang unter Verwaltung › Geteilte Adressbücher wiederherstellen. Danach wird es samt Kontakten und Freigaben endgültig entfernt.

### Grenzen

- Name bis 100 Zeichen, Beschreibung bis 500.
- Nicht vorgesehen: einen Kontakt zwischen einer Person und einem Adressbuch verschieben, ein Adressbuch exportieren, Favoriten, Duplikate und Zusammenführungen im Adressbuch.
- Deine eigene Seite Kontakte zeigt nur Adressbücher, die mit dir geteilt sind oder die du erstellt hast. Die übrigen stehen unter Verwaltung › Geteilte Adressbücher.

### Wenn es fehlschlägt

- „Dieses Adressbuch gibt es nicht“ / „Es wurde gelöscht oder ist nicht mehr mit dir geteilt.“: Sieh unter Verwaltung › Geteilte Adressbücher nach einem gelöschten Adressbuch.
- „Du kannst dieses Adressbuch lesen. Wer es verwaltet, oder die Administration, entscheidet, wer es ändern darf.“: Die Person hat **Darf lesen**. Wer das Adressbuch verwaltet, stellt unter **Teilen** auf **Darf bearbeiten** um.
