---
id: calendar-time-zone
section: calendar
title-user: Die Zeitzone deines Kalenders einstellen
title-admin: Zeitzonen
search: falsche Uhrzeit, eine Stunde daneben, Stunde zu früh, Stunde zu spät, Sommerzeit, Winterzeit, verreisen, Jetlag, GMT, MEZ, anderer Tag, jemand in einem anderen Land
---

## user

1. Öffne **Einstellungen** und wähle **Profil**.
2. Wähle unter **Zeitzone** die Zone, in der du lebst.
3. Tippe auf **Profil speichern**.

Der Hinweis **Profil gespeichert** erscheint. Kalender und Aufgaben zeigen jetzt jede Uhrzeit in dieser Zone, auf allen deinen Geräten.

Mit **Zeitzone dieses Geräts verwenden** richtet sich jedes Gerät nach seiner eigenen Uhr. Zwei Geräte in verschiedenen Zonen zeigen dann für denselben Termin verschiedene Uhrzeiten.

Auf Reisen behält dein Kalender die Uhrzeiten der gespeicherten Zone. Um die Ortszeit zu sehen, wähle die Zone des Ortes, an dem du bist.

**Personen in anderen Zeitzonen**

Ein Termin hat keine eigene Zeitzone. Alle sehen ihn im selben Augenblick, jede Person in ihrer eigenen Zeit: 09:00 in Berlin ist 03:00 in New York.

Ein ganztägiger Termin kann für jemanden westlich von dir am Tag davor stehen. Bei einem Serientermin oder einem Termin von Google oder einem anderen Dienst reicht schon eine Stunde Unterschied. Kommt es auf den Tag an, gib dem Termin Uhrzeiten statt **Ganztägig**.

### Wenn es nicht klappt

- Ein Serientermin verschiebt sich für jemanden im Ausland um eine Stunde: Er behält seine Uhrzeit dort, wo er angelegt wurde, auch über die Zeitumstellung hinweg.
- Auf einer Reise nach Westen stehen ganztägige Termine einen Tag zu früh: Wähle unter **Zeitzone** die Zone, in der du lebst.
- Die Woche beginnt am falschen Tag: Ändere **Woche beginnt am** unter **Einstellungen** › **Kalender und Aufgaben**.

Verwandt: [Deinen Kalender nach Tag, Woche oder Monat ansehen](help:calendar-views) · [Deinen Namen, deine Zeitzone und deine Seiten ändern](help:account-pages) · [Einen Termin hinzufügen, ändern oder löschen](help:calendar-add-event)

## admin

Jede Person: Einstellungen › Profil › **Zeitzone** › **Profil speichern**. Ein Termin hat kein Feld für die Zeitzone.

### So funktioniert es

- Zeiten werden als Zeitpunkte (UTC) gespeichert. Jede Person sieht einen Zeitpunkt in ihrer eigenen Zone.
- Ist eine Zone gespeichert, zeigen Kalender und Aufgaben die Zeiten auf jedem Gerät in dieser Zone und nehmen Eingaben darin an. Heute, die Tage in Monat, Woche und Tag sowie der abgerufene Zeitraum folgen dieser Zone, nicht der des Geräts.
- **Zeitzone dieses Geräts verwenden** speichert nichts (`null`). Jedes Gerät nimmt dann die Zone seiner Uhr.
- Die Liste enthält jede Zone, die der Browser kennt.
- Eine UniHub-Serie behält die Zone der Person, die sie angelegt hat: 09:00 bleibt dort 09:00, auch über die Zeitumstellung hinweg.
- Ein ganztägiger Termin besteht aus zwei Zeitpunkten und einem Kennzeichen. Ein einzelner UniHub-Termin behält die Uhrzeiten aus dem Dialog (09:00 bis 10:00, sofern nicht geändert; sie bleiben in den Feldern, wenn **Ganztägig** eingeschaltet ist). Die Termine einer UniHub-Serie laufen von Mitternacht bis Mitternacht in der Zone der Serie.
- Abgeglichene, abonnierte und importierte ganztägige Termine laufen ab Mitternacht in der Zone des Kontos, die auch für Zeiten ohne Zone gilt. Das ist die Zone des Browsers beim Verbinden des Kalenders oder beim Import der Datei.
- Jede Ansicht setzt einen Termin auf den Tag, auf den sein Beginn in der Zone der betrachtenden Person fällt. Ein Beginn um Mitternacht steht deshalb für alle westlich dieser Zone am Tag davor, und die Woche mit Stunden zeigt ihn an beiden Tagen.
- **Woche beginnt am** ist eine eigene Einstellung unter Einstellungen › Kalender und Aufgaben.

### Wenn es fehlschlägt

- „Profil konnte nicht gespeichert werden“ mit dem Text des Servers.
- „Wähle eine gültige Zeitzone.“: Eine Serie wurde mit einer Zone gesendet, die der Server nicht kennt.

### Was Personen fragen

- „Mein Telefon und mein Laptop zeigen verschiedene Zeiten.“ Es ist keine Zone gespeichert; die Uhren der Geräte stehen auf verschiedenen Zonen.
- „Mein ganztägiger Termin liegt für jemanden im Ausland einen Tag daneben.“ Ein Serientermin oder abgeglichener Termin beginnt um Mitternacht in seiner Zone; wer in einer Zone westlich davon ist, sieht ihn einen Tag früher, nach einem Zonenwechsel auch die Person, die ihn angelegt hat. Mit Uhrzeiten passiert das nicht.
- „Die Serie hat sich bei mir um eine Stunde verschoben.“ Sie behält die Zone der Person, die sie angelegt hat; in der Zone der betrachtenden Person wurden die Uhren an einem anderen Tag umgestellt.
