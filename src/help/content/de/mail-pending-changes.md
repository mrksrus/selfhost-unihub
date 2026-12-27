---
id: mail-pending-changes
section: mail
title-user: Eine Änderung klären, die auf deinen E-Mail-Dienst wartet
title-admin: Änderungen, die auf den E-Mail-Server warten
search: ausstehend, hängt, unbestätigt, hohler Punkt, Zahl am Pfeil, gelber Punkt, noch einmal versuchen, aufgeben, zurückgesprungen, nicht synchron, Konflikt, Abweichung, andere App
---

## user

Du hast eine E-Mail markiert, mit Stern versehen oder verschoben, und dein E-Mail-Dienst hat das noch nicht bestätigt.

1. Öffne **E-Mail** und tippe oben rechts auf den kleinen Pfeil neben dem Kreispfeil (**Abgleichdetails**).
2. Sieh im Fenster **E-Mail-Abgleich** unter der Liste der Konten nach.
3. Steht dort **Änderungen warten auf den Server**, warte. Deine E-Mails zeigen schon, was du verlangt hast.
4. Steht dort **Änderungen nicht übernommen**, wähle in jeder Zeile, was geschehen soll:

- **Erneut versuchen**: UniHub versucht es noch einmal.
- **Ergebnis prüfen** (steht an der Stelle von **Erneut versuchen**): UniHub prüft, ob dein E-Mail-Dienst die E-Mail verschoben hat.
- **Verwerfen**: UniHub verwirft deine Änderung. Die E-Mail zeigt wieder den Stand bei deinem E-Mail-Dienst.
- **Serverstand übernehmen**, dann **Nicht mehr verfolgen und abgleichen**: Die E-Mail bleibt, wo dein E-Mail-Dienst sie hat.

![Im Abschnitt „Änderungen nicht übernommen“ stehen unter der Fehlermeldung zum Verschieben die Schaltflächen „Erneut versuchen“ und „Verwerfen“.](img:mail-pending-changes-failed)

Ist nichts mehr übrig, steht dort **Alle deine Änderungen sind vom Server bestätigt.**

### Wenn es nicht klappt

- In einer Zeile steht **Versuche es nach dem nächsten Abgleich erneut**: Tippe neben dem Konto auf **Jetzt abgleichen**. Tippe danach auf **Erneut versuchen**.
- **Prüfe deine Verbindung und versuche es erneut.**: Tippe wieder auf dieselbe Schaltfläche, sobald die Verbindung wieder da ist.

Verwandt: [Herausfinden, warum keine E-Mails ankommen](help:mail-not-arriving) · [Eine E-Mail verschieben, archivieren oder löschen](help:mail-move-delete)

## admin

Fenster **E-Mail-Abgleich** (**Abgleichdetails**), unter den Konten. Der Abschnitt hat keine sichtbare Überschrift; sein zugänglicher Name ist „Änderungen auf dem Server“. Nur ein Konto im Abgleich-Modus überträgt Lesestatus, Sterne und Verschieben an den E-Mail-Server.

### So funktioniert es

- Eine Änderung erscheint sofort in der Liste. Die Annahme durch UniHub und die Bestätigung des Servers folgen. Das Schreiben einer Markierung ändert nur diese eine Markierung.
- Nach einem Fehlschlag verlängert sich die Wartezeit zwischen den Versuchen auf bis zu eine Stunde. Hat UniHub den Befehl zum Verschieben schon gesendet, sendet es ihn nie auf Verdacht erneut.
- Bis zur Bestätigung zeigen die Zeile und die geöffnete Nachricht einen kleinen hohlen Punkt: „Lesestatus-Änderung wartet auf den Server“, „Stern-Änderung wartet auf den Server“ oder „Lesestatus- und Stern-Änderung warten auf den Server“.
- Unter „Braucht deine Aufmerksamkeit“ steht „<n> E-Mail-Änderungen brauchen deine Aufmerksamkeit“ mit **Prüfen**.
- Eine Schaltfläche erscheint nur, wenn der Server die Aktion erlaubt: **Erneut versuchen**, **Verwerfen**, **Serverstand übernehmen**. Ist der Befehl zum Verschieben schon gesendet, steht **Ergebnis prüfen** an der Stelle von **Erneut versuchen**.
- **Serverstand übernehmen** fragt: „UniHub verfolgt dieses Verschieben nicht mehr und gleicht das Konto erneut ab. Die Nachricht bleibt, wo der Anbieter sie hat; an den Anbieter wird nichts gesendet.“ Die Schaltflächen sind **Nicht mehr verfolgen und abgleichen** und **Weiter verfolgen**.

### Was eine Zeile sagt

Überschriften: „Alle deine Änderungen sind vom Server bestätigt.“, „<n> Änderungen warten auf den Server“ oder „<n> Änderungen brauchen deine Aufmerksamkeit“ über „Änderungen nicht übernommen“. Jede Zeile beginnt mit „Lesestatus-Änderung“, „Stern-Änderung“ oder „Verschieben in Ordner“ und nennt einen Zustand:

- „wartet auf den Server.“, „wird an den Server gesendet.“, „wird mit dem Server bestätigt.“
- „es wird geprüft, was beim Anbieter geschehen ist.“
- „Server ausgelastet; neuer Versuch in <Zeit>.“ oder „neuer Versuch in Kürze.“
- „Anfrage abgelehnt; keine Bestätigung vom Anbieter.“
- „Ergebnis unsicher; sende dieses Verschieben nicht noch einmal.“
- „die Nachricht wurde auf dem Server verschoben, vielleicht von einer anderen App, und UniHub hat sie noch nicht gefunden. Versuche es nach dem nächsten Abgleich erneut oder verwirf die Änderung.“
- „die Nachricht hat sich auf dem Server geändert. Versuche es nach dem nächsten Abgleich erneut oder verwirf die Änderung.“
- „der Server hat diesen Ordner zurückgesetzt. Versuche es nach dem nächsten Abgleich erneut oder verwirf die Änderung.“
- „die Änderung beim Anbieter muss geprüft werden.“

### Wenn es fehlschlägt

- „Die Prüfung des Ergebnisses konnte nicht angefordert werden. Prüfe deine Verbindung und versuche es erneut.“
- „Die Änderung konnte nicht verworfen werden. Prüfe deine Verbindung und versuche es erneut.“
- „Der Serverstand konnte nicht übernommen werden. Prüfe deine Verbindung und versuche es erneut.“
- „Der Stand der Änderungen auf dem Server ist nicht verfügbar. Angenommene Änderungen warten vielleicht noch.“
