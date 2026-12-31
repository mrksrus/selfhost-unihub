---
id: mail-not-arriving
section: mail
title-user: Herausfinden, warum keine E-Mails ankommen
title-admin: E-Mail-Abgleich: Zustände, Auslöser und Arbeit im Hintergrund
search: empfange nichts, fehlt, Posteingang leer, aktualisiert nicht, hängt, aktualisieren, abrufen, E-Mails holen, nach unten ziehen, Abgleichfehler, Synchronisierung, synchronisiert nicht, Push, Token abgelaufen, Google getrennt, Microsoft getrennt, Passwort geändert, verspätet, verzögert
---

## user

1. Öffne **E-Mail** und tippe oben rechts auf den Kreispfeil. UniHub holt sofort neue E-Mails. Öffnet sich stattdessen **E-Mail-Abgleich**, mache bei Schritt 3 weiter.
2. Kommt nichts, tippe auf den kleinen Pfeil daneben (**Abgleichdetails**).

![Der Kreispfeil und der kleine Pfeil oben rechts, darunter das offene Fenster „E-Mail-Abgleich“: eine Zeile unter jedem Konto und „Abgleich im Hintergrund“.](img:mail-not-arriving-details)

3. Lies im Fenster **E-Mail-Abgleich** die Zeile unter jedem Konto.

- **Nicht verbunden**: Den Grund nennt die Kontenliste, unter dem Namen des Kontos.
- Dort steht **Erneut anmelden · Konto bearbeiten**: Tippe auf den Stift des Kontos und dann auf **Erneut anmelden**. Deine E-Mails bleiben erhalten.
- Dort steht **Pausiert · Konto bearbeiten, um erneut zu verbinden**: Tippe auf den Stift des Kontos und dann auf **Änderungen speichern**.
- Dort steht **Getrennt · lokale E-Mails behalten**: Tippe auf den Stift des Kontos. Tippe auf **Erneut anmelden**, wenn das Fenster es zeigt; sonst gib das Passwort ein und tippe auf **Änderungen speichern**.
- **Abgleich fehlgeschlagen** oder **Wartet**: Die Zeile nennt den Grund. Prüfe die Einstellungen des Kontos hinter seinem Stift und tippe dann auf **Jetzt abgleichen**.
- **Abgleich im Hintergrund** ist aus: Schalte ihn ein. Solange er aus ist, kommen neue E-Mails nur, wenn du auf den Kreispfeil tippst.

Auch zwei kleine Striche am Kreispfeil bedeuten, dass **Abgleich im Hintergrund** aus ist.

### Wenn es nicht klappt

- Neue E-Mails kommen, aber alte fehlen: Lies [Download oder Abgleich wählen](help:mail-download-or-sync).
- Eine E-Mail, die du geschrieben hast, geht nicht hinaus: Lies [Herausfinden, warum eine E-Mail nicht gesendet wird](help:mail-not-sending).
- Eine Meldung sagt, die Anmeldung sei **auf diesem Server nicht eingerichtet**: Frage deine Administration.

Verwandt: [Eine Änderung klären, die auf deinen E-Mail-Dienst wartet](help:mail-pending-changes) · [Benachrichtigungen auf diesem Gerät bekommen](help:start-notifications) · [Ein E-Mail-Konto hinzufügen](help:mail-add-account)

## admin

Kopfzeile von E-Mail, rechts außen: Der Kreispfeil gleicht im Ruhezustand alle Konten der Ansicht ab und öffnet sonst das Fenster. Der Pfeil daneben (**Abgleichdetails**) öffnet das Fenster **E-Mail-Abgleich**.

### So funktioniert es

- IMAP IDLE auf dem Posteingang bringt neue E-Mails binnen Sekunden; ein Server ohne IDLE wird alle 30 s geprüft. Ordner werden höchstens alle 5 Minuten ermittelt. **Jetzt abgleichen** läuft sofort und vollständig. Bis zu drei Konten gleichen gleichzeitig ab.
- **Abgleich im Hintergrund** im Fenster ist derselbe Schalter wie Einstellungen › Seiten und Module › E-Mail › **Arbeit im Hintergrund**. Aus hält an: die Prüfungen und IDLE (keine neuen E-Mails, keine Benachrichtigung „Neue E-Mail“), geplante Sendungen, die Rückkehr zurückgestellter Nachrichten und das Löschen auf dem Server. **Jetzt abgleichen**, Lesen, Sterne, Verschieben und Senden funktionieren weiter.
- Ein Google- oder Microsoft-Postfach, dessen Zugriff der Anbieter beendet hat, wird inaktiv und hat kein Passwort, bis die Person sich erneut anmeldet. Änderungen aus der Zwischenzeit warten. Die Person bekommt die Benachrichtigung „Melde dich erneut bei <Adresse> an“.
- Nach einer Wiederherstellung steht ein Konto mit Passwort auf „Pausiert · Konto bearbeiten, um erneut zu verbinden“, bis die Person es speichert.

### Was Schaltfläche und Fenster zeigen

- Tooltip: „E-Mails abgleichen“, „Abgleich läuft“ oder „E-Mail-Abgleich wird angefordert“, danach, was zutrifft: „<n> Änderungen warten“, „<n> Änderungen brauchen Aufmerksamkeit“, „Abgleich fehlgeschlagen“, „Stand nicht verfügbar“, „Abgleich im Hintergrund pausiert“.
- Der Kreispfeil sieht während eines Abgleichs gleich aus; das Fenster zeigt, was der Abgleich tut.
- Zahl: die wartenden Änderungen. Gelber Punkt: Aufmerksamkeit, Fehler oder unbekannter Stand. Zwei kleine Striche: Abgleich im Hintergrund pausiert.
- Läuft: „Eingereiht · <Phase> · <x von y>“, „Abgleich läuft · <Phase> · <x von y>“, nach **Abbrechen** mit „Abbruch am nächsten sicheren Punkt“.
- Steht: „Wartet · <Grund>“ (Standard „Anbieter oder Zugangsdaten nötig“), „Abgleich fehlgeschlagen · <Fehler>“ (Standard „Konto prüfen und erneut versuchen“), „Ordner nicht verschoben · <Grund>“, „Abgleich abgebrochen · letzter Abgleich <vor …>“.
- In Ruhe: „Aktuell · <vor …>“, „Kein Abgleich · letzter Abgleich <vor …>“, „Noch nicht abgeglichen“, „Nicht verbunden“ (inaktives Konto).
- Abgleichsstand: „Posteingang aktuell“, „Ältere E-Mails nicht vollständig abgeglichen“, „Inhalte werden noch geladen“, „Markierungen noch nicht abgeglichen“.

### Wenn es fehlschlägt

- „Der Stand des E-Mail-Abgleichs ist nicht verfügbar. Ein angenommener Abgleich läuft vielleicht noch.“
- „Du bist offline. Abgleichsstand und Aktionen kommen zurück, sobald du wieder verbunden bist.“
- Unter „Braucht deine Aufmerksamkeit“: „Bei <Adresse> erneut anmelden“ (**Anmelden**), „E-Mail-Abgleich für <Adresse> fehlgeschlagen“ (**Abgleichdetails öffnen**).
- „Die Anmeldung mit <Google/Microsoft> ist auf diesem Server nicht eingerichtet.“: Siehe [Google-Anmeldung für Postfächer](help:admin-google-sign-in).
- Eine Zeile „Lokale Kopie · beim Anbieter nicht geprüft“: beim letzten vollständigen Abgleich nicht auf dem Server gefunden.
