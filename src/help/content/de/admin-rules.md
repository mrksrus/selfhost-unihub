---
id: admin-rules
section: admin
title-admin: Regeln für alle und für Gruppen
search: Richtlinie, Richtlinien, Policy, Policies, Einschränkungen, Vorgaben, erzwingen, Einstellung sperren, gesperrt, Compliance, Zwei-Faktor verlangen, Passwortlänge, Aufbewahrung, Gruppenrichtlinie, verbieten, erlauben, ausgegraut, Berechtigungen, Von der Administration festgelegt
---

## user

Die Regeln legt die Administration fest. Welche für dich gelten, steht unter **Einstellungen** › **Profil** › **Regeln auf diesem Server**.

## admin

Verwaltung › Richtlinien. Wähle unter **Regeln für** eine Gruppe oder **Alle** und ändere die Werte. Wähle dann **Änderungen speichern…** und bestätige mit deinem Passwort. Die Regeln einer Gruppe stehen auch auf der Seite der Gruppe unter **Regeln**.

![In der geöffneten Liste „Regeln für“ ist „Alle“ ausgewählt, darunter stehen die Gruppen.](img:admin-rules-for)

### So funktioniert es

- Jede Regel hat einen Standardwert. Der Wert für Alle ersetzt ihn.
- Eine Gruppe kann Regeln nur verschärfen. Wählst du den Wert für **Alle**, entfällt die eigene Regel der Gruppe.
- Gehört jemand mehreren Gruppen an, gilt bei Werten mit Rangfolge der strengste. Ohne Rangfolge hat ein Verbot Vorrang. Verbietet keine Gruppe die Aktion, gilt der gemeinsame Wert der Gruppen. Sind die Werte verschieden, gilt der Wert für **Alle**.
- Regeln binden auch die Administration bei ihren eigenen Daten.
- Der Server setzt eine Regel durch: Eine verbotene Aktion lehnt er mit 403 `POLICY_FORBIDS` und dem Grund ab, bevor sich etwas ändert. Die Oberfläche zeigt das Bedienelement grau und nennt den Grund, standardmäßig „Deine Administration erlaubt das nicht.“
- Manche Regeln setzen ein Mindestmaß für die eigene Einstellung einer Person: die Aufbewahrungsdauer im Papierkorb, die App-Sperre, wie viel eine Benachrichtigung zeigt. Die Person kann strenger wählen, nicht lockerer.
- Beim ersten Start sieht eine Person „Regeln auf diesem Server“. Änderst du später die Regeln für diese Person, sieht sie beim nächsten Start „Deine Administration hat die Datenregeln geändert“. Nachlesen kann sie die Regeln unter Einstellungen › Profil › **Regeln auf diesem Server**.
- Das Sicherheitsprotokoll hält jedes Speichern mit deinem Namen fest, auch wenn das Aktivitätsprotokoll aus ist.

Bereiche: Anmeldung, Module und Seiten, Benachrichtigungen, Chat, Kalender und Aufgaben, Kontakte, Telefon und offline, E-Mail-Konten, Konten, Papierkorb und Daten, App-Sperre und, nur für alle, KI-Zugriff.

### Grenzen

- Eine Änderung löscht nichts. Die Ausnahme ist ein kürzerer Wert bei **Chat-Nachrichten löschen nach**; davor wird gewarnt.
- **Gelöschte Einträge bleiben mindestens** gilt nur, solange **Personen dürfen den Papierkorb leeren oder endgültig löschen** auf **Nicht erlaubt** steht.
- Die Seite hat keine Sperre für eine einzelne Regel.

### Wenn es fehlschlägt

- 400 `POLICY_CONFLICT`: Regeln, die nicht zusammenpassen, verhindern das Speichern oder die Aufnahme einer Person in eine Gruppe. Vergleiche die betroffenen Gruppen unter **Regeln für**.
- „Strenger in <Gruppe> (<Wert>).“ auf der Seite für Alle ist kein Fehler: Der Hinweis nennt eine Gruppe, die den Wert für ihre Mitglieder verschärft.
