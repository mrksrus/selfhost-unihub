---
id: mail-send-later
section: mail
title-user: Eine E-Mail später senden
title-admin: Später senden und Sendeverzögerung
search: planen, geplant, Zeitpunkt, Timer, zeitversetzt, zeitgesteuert, terminiert, Uhrzeit, morgen senden, morgen früh, aufschieben, vorplanen, zeitversetzter Versand, Übermittlung verzögern, verzögert, Postausgang, Warteschlange
---

## user

Deine E-Mail wird zu dem Zeitpunkt gesendet, den du wählst, auch wenn dein Telefon oder Computer dann aus ist.

Einmal einschalten:

1. Öffne **Einstellungen** und wähle **E-Mail und Regeln**.
2. Suche unter **Optionale Funktionen beim Schreiben** den Eintrag **Später senden** und schalte ihn ein.

Danach bei jeder E-Mail:

1. Schreibe deine E-Mail.
2. Tippe auf den Pfeil neben **Senden**.

![Der Pfeil neben „Senden“ öffnet „Später senden“ mit vier Zeitvorschlägen und dem Eintrag „Datum und Uhrzeit wählen…“.](img:mail-send-later-menu)

3. Wähle einen Vorschlag wie **Morgen früh** oder tippe auf **Datum und Uhrzeit wählen…**.
4. Stelle bei einem eigenen Zeitpunkt **Datum und Uhrzeit** ein, mindestens eine Minute im Voraus, und tippe auf **Planen**.

Ein Hinweis zeigt **Geplant für** und den Zeitpunkt. Bis dahin wartet die E-Mail in den **Entwürfen**.

Um den Zeitpunkt zu ändern oder die E-Mail zu stoppen, öffne **Entwürfe**. Tippe bei der E-Mail auf **Zeit ändern** oder **Planung abbrechen**.

![In „Entwürfe“ stehen neben dem geplanten Versandtermin am Dienstag um 08:00 Uhr die Schaltflächen „Planung abbrechen“ und „Zeit ändern“.](img:mail-send-later-drafts)

### Wenn es nicht klappt

- Die E-Mail liegt nach ihrem Zeitpunkt noch in den **Entwürfen**: Öffne **Einstellungen** › **Seiten und Module**. Schalte bei **E-Mail** die **Arbeit im Hintergrund** ein.
- **Nicht gesendet** bei der E-Mail in den **Entwürfen**: Die Zeile darunter nennt den Grund, zum Beispiel ein getrenntes Konto. Behebe ihn und tippe dann auf **Jetzt senden** oder **Neu planen**.
- **Vielleicht gesendet: Sieh unter Gesendet nach**: Prüfe unter **Gesendet**, ob sie schon raus ist, bevor du sie noch einmal sendest.

Verwandt: [Eine E-Mail nach dem Senden noch stoppen](help:mail-stop-sending)

## admin

Einstellungen › E-Mail und Regeln › Optionale Funktionen beim Schreiben: **Später senden** und **Sendeverzögerung** (Aus, 30 Sekunden, 1 Minute, 5 Minuten, 15 Minuten). Beide Einstellungen gelten pro Person und sind standardmäßig ausgeschaltet.

### So funktioniert es

- Der Server speichert je Entwurf einen Sendezeitpunkt. Der Entwurf bleibt in den Entwürfen und lässt sich bearbeiten, bis das Senden beginnt.
- Ein Worker auf dem Server sucht alle 5 Sekunden nach fälligen Nachrichten und sendet sie, auch wenn alle Geräte aus sind. Der Sendezeitpunkt bleibt bei einem Neustart der API erhalten.
- Ein Einmalschlüssel sorgt dafür, dass eine Nachricht höchstens einmal gesendet wird.
- Die Sendeverzögerung nutzt denselben Mechanismus: **Senden** plant den Versand für das Ende der Wartezeit. Der Hinweis bleibt höchstens 60 Sekunden. **Rückgängig** stoppt den Versand und öffnet den Entwurf wieder. Ist schon eine andere Nachricht offen, bleibt er in den Entwürfen. Dort lässt sich der Versand bis zum Sendebeginn mit **Planung abbrechen** stoppen. **Jetzt senden** überspringt die Wartezeit.
- Der Pfeil neben **Senden** heißt „Später senden“, solange Später senden eingeschaltet ist, und „Weitere Sendeoptionen“, wenn nur eine Sendeverzögerung gewählt ist. Mit einer Verzögerung beginnt sein Menü mit **Jetzt senden**. Die Zeiten unter „Später senden“: In 1 Minute, In 15 Minuten, In 1 Stunde, Morgen früh, freitags und samstags auch Montagmorgen.
- Lehnt der E-Mail-Server eine geplante E-Mail bei **Jetzt senden** ab, bleibt ihre Planung, wie sie war.
- Die Zeitauswahl verlangt mindestens eine Minute Vorlauf. Der Server verlangt mindestens 10 Sekunden und erlaubt höchstens ein Jahr.
- Nach dem Wiederherstellen eines Server-Backups ist ein geplanter Entwurf wieder da, aber ohne Sendezeitpunkt.

### Grenzen

- Es gibt keinen Rückruf. Hat der E-Mail-Server eine Nachricht angenommen, kann UniHub sie nicht zurückholen.
- Eine wartende Nachricht, geplant oder verzögert, bleibt liegen, solange E-Mail oder die **Arbeit im Hintergrund** von E-Mail für die Person aus ist (Einstellungen › Seiten und Module), solange die Person deaktiviert ist und solange eine Wiederherstellung läuft.
- Deshalb gilt die Sendeverzögerung nicht, solange die **Arbeit im Hintergrund** aus ist: **Senden** sendet sofort.

### Wenn es fehlschlägt

- In der Zeile in den Entwürfen steht „Nicht gesendet“ und darunter der Grund, dazu kommt die Benachrichtigung „Geplante E-Mail nicht gesendet“: Das Konto ist inaktiv oder getrennt oder hat kein Passwort, oder der E-Mail-Server hat die Nachricht abgelehnt. **Jetzt senden** oder **Neu planen**.
- In der Zeile steht „Vielleicht gesendet: Sieh unter Gesendet nach“, dazu kommt die Benachrichtigung „Geplante E-Mail wurde vielleicht nicht gesendet“: Das Ergebnis ist unbekannt. UniHub versucht es nicht von selbst erneut. Die Person prüft Gesendet, bevor sie noch einmal sendet; **Entfernen** nimmt den Vermerk weg.
