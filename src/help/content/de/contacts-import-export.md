---
id: contacts-import-export
section: contacts
title-user: Kontakte aus einer Datei importieren oder exportieren
title-admin: Import und Export von Kontakten
search: Kontakte übertragen, umziehen, mitnehmen, übernehmen, iPhone-Kontakte, iCloud, Gmail-Kontakte, Thunderbird, hochladen, herunterladen, Kontakte sichern, Sicherung, Umlaute, Zeichensalat, falsche Zeichen, Tabelle, Excel, CardDAV
---

## user

**Importieren**

1. Speichere deine Kontakte in der App, in der sie jetzt sind, als vCard-Datei. Eine CSV-Datei aus Google Kontakte oder Outlook geht auch.
2. Öffne **Kontakte** und wähle unter **Dateien** den Eintrag **Kontakte importieren**. Auf dem Telefon tippst du zuerst auf **Alle Kontakte** oder den Namen der Liste unter dem Seitentitel.
3. Tippe auf **Datei wählen** und wähle die Datei. Noch wird nichts geschrieben.
4. Prüfe die Zahlen bei **Neu**, **Bereits vorhanden** und **Wahrscheinliche Duplikate**.
5. Erscheint **Was mit Treffern geschieht**, hat UniHub für jeden Treffer schon gewählt. Um das zu ändern, wähle bei **Für alle:** entweder **Zusammenführen**, **Hinzufügen** oder **Überspringen**.

![Unter „Was mit Treffern geschieht“ stehen die Schaltflächen für alle Treffer über den einzelnen Entscheidungen zum Überspringen oder Zusammenführen.](img:contacts-import-export-matches)

6. Tippe auf **… Kontakte importieren**.

UniHub meldet **Fertig.** und nennt, wie viele Kontakte es hinzugefügt, zusammengeführt und übersprungen hat.

Beim Zusammenführen behält UniHub seine bisherige Angabe, wo sich beide unterscheiden. Jede weitere Nummer und Adresse kommt dazu. Unter **Kürzlich zusammengeführt** kannst du das rückgängig machen.

**Exportieren**

1. Öffne **Kontakte** und wähle unter **Dateien** den Eintrag **Alle Kontakte exportieren**.
2. Wähle **vCard 4.0** oder ein anderes Format, wenn die App, die die Datei lesen soll, es braucht.

![Das Fenster „Alle Kontakte exportieren“ mit gewähltem „vCard 4.0“ und drei anderen Formaten.](img:contacts-import-export-formats)

3. Tippe auf **Exportieren**.

Dein Gerät speichert die Datei contacts.vcf oder contacts.csv.

### Wenn es nicht klappt

- **Diese CSV-Datei hat andere Spalten.**: Speichere die Kontakte in der anderen App als vCard-Datei und importiere diese.
- Du willst nur einige Kontakte exportieren: Wähle sie am Computer aus und tippe auf **Auswahl exportieren**. Auf dem Telefon gibt es diese Schaltfläche nicht.

Verwandt: [Doppelte Kontakte zusammenführen](help:contacts-merge) · [Kontakte in einem Adressbuch teilen](help:contacts-shared-books) · [Eine Kopie deiner Daten herunterladen](help:account-export)

## admin

Kontakte › Dateien › **Kontakte importieren** und **Alle Kontakte exportieren**. Geteiltes Adressbuch: **⋯** des Adressbuchs › **Aus einer Datei importieren…**.

### So funktioniert es

- Der Import liest vCard 4.0, 3.0 und 2.1 (`.vcf`, `.vcard`) sowie CSV-Exporte aus Google Kontakte und Outlook, mit englischen oder deutschen Spaltennamen.
- Grenzen: Datei 64 MiB (die Meldung nennt „64 MB“), 20.000 Kontakte, 500 Eigenschaften je Karte, 1 MiB je Zeile, 20 MiB je Foto.
- Die Vorschau schreibt nichts und bleibt 24 Stunden erhalten. Der Import läuft als dauerhafter Job in Blöcken von 200 Karten; nach einem Abbruch neu gestartet, fügt er nichts doppelt hinzu.
- Vorgaben je Treffer: Eine identische Karte („Bereits vorhanden“) wird übersprungen. Dieselbe UID oder ein Duplikat mit hoher Sicherheit in einer Gruppe von höchstens 10 wird zusammengeführt. Alles andere wird hinzugefügt: neue Karten, Duplikate mit mittlerer und geringer Sicherheit, größere Gruppen.
- Beim Zusammenführen bleiben UniHubs Einzelwerte (gezählt als „Wert aus UniHub behalten“), und jeder Listenwert kommt dazu. Die Zusammenführung steht unter Kürzlich zusammengeführt und lässt sich dort rückgängig machen.
- Zeichensatz: Byte-Order-Mark, dann UTF-8, sonst windows-1252. Google-Labels werden zu Kategorien; „* starred“ wird zum Favoriten.
- Der Import in ein geteiltes Adressbuch führt nie zusammen: „Als neu hinzufügen“ oder „Überspringen“. Eine Karte, deren UID das Adressbuch schon enthält, wird übersprungen.
- Export: vCard 4.0, vCard 3.0, Google CSV, Outlook CSV. Outlook CSV hat drei E-Mail-Adressen, feste Telefontypen und drei Adressen; der Rest steht in den Notizen unter „More from UniHub“. Wird ein vCard-Export wieder importiert, kommt nichts hinzu: Jede Karte wird über ihre UID gefunden.

### Grenzen

- Ein geteiltes Adressbuch lässt sich nicht exportieren. Einstellungen › Meine Daten exportieren enthält nur die eigenen Kontakte der Person, als eine Datei im Format vCard 4.0.
- **Auswahl exportieren** nimmt höchstens 20.000 Kontakte und ist unter 768 px ausgeblendet.

### Wenn es fehlschlägt

- „Datei konnte nicht gelesen werden“ mit „… Diese CSV-Datei hat andere Spalten.“: kein Export aus Google oder Outlook. Nimm vCard.
- „Der Import wurde angehalten“ mit „Das Modul Kontakte wurde ausgeschaltet. Schalte es ein und importiere erneut, um fortzufahren.“ oder „Du kannst dieses Adressbuch nicht mehr ändern.“: Schon geschriebene Kontakte bleiben.
- Eine Warnung nennt eine Karte und eine Eigenschaft, nie einen Wert; der Dialog zeigt höchstens 50.
