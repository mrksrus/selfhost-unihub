---
id: calendar-share
section: calendar
title-user: Einen Kalender teilen
title-admin: Kalender teilen
search: freigeben, Freigabe, Kalenderfreigabe, Terminkalender teilen, Berechtigung, Zugriff, Zugriff geben, Sichtbarkeit, einladen, delegieren, Stellvertretung, frei/gebucht, Verfügbarkeit, belegt, nur lesen, Teilen beenden, Freigabe aufheben, entziehen, Teamkalender, jemand soll meinen Kalender sehen
---

## user

1. Öffne **Kalender**.
2. Tippe auf die zwei Schieberegler neben deinem Kalender. Mit der Maus fährst du dazu über den Kalender. Auf dem Telefon tippst du zuerst auf **Alle Kalender** oder die Kalenderanzahl unter dem Seitentitel.

![Wenn du mit der Maus auf „Personal“ zeigst, erscheinen rechts die beiden Schieberegler.](img:calendar-share-sliders)

3. Tippe unter **Freigabe** auf **Teilen**.
4. Gib unter **Personen oder Gruppen hinzufügen** einen Namen ein.
5. Wähle in der Liste neben dem Namensfeld eine Stufe:

- **Sieht belegte Zeiten**: nur, wann du beschäftigt bist.
- **Zeiten und Titel**: auch, wie jeder Eintrag heißt.
- **Darf lesen**: alle Einzelheiten.
- **Darf Unteraufgaben hinzufügen**: kann auch Unteraufgaben anlegen und eigene ändern.
- **Darf bearbeiten**: kann Einträge anlegen, ändern und löschen.
- **Darf verwalten**: kann den Kalender auch teilen.

![In der geöffneten Berechtigungsliste neben „Blair“ ist „Darf verwalten“ ausgewählt.](img:calendar-share-levels)

6. Tippe neben dem Namen auf **Hinzufügen**.
7. Tippe auf **Fertig**.

Sage der Person selbst Bescheid; UniHub benachrichtigt niemanden. Der Kalender erscheint bei ihr unter **Kalender** › **Mit mir geteilt**.

Zum Beenden: Öffne **Teilen** und tippe neben dem Namen auf **Entfernen**. Über eine Gruppe bleibt der Zugriff möglicherweise bestehen.

### Wenn es nicht klappt

- **Beim Anbieter geteilt** statt **Teilen**: Teile den Kalender bei diesem Dienst, zum Beispiel bei Google.
- Ein Name fehlt: Frage deine Administration, wenn die Person in keiner deiner Gruppen ist.
- Jemand sieht weniger als die Gruppe: Ändere oder entferne unter **Teilen** die persönliche Stufe.

Verwandt: [Deinen Kalender an jemand anderen übergeben](help:calendar-hand-over) · [Eine Aufgabe aus der Liste deiner Gruppe übernehmen](help:groups-take-task)

## admin

Eigener Kalender einer Person: Kalender › Einstellungen des Kalenders › Freigabe › **Teilen**. Kalender einer Gruppe oder der Organisation: Seite der Gruppe oder Verwaltung › Kalender › Menü des Kalenders › **Teilen**.

### So funktioniert es

- Eine Freigabe ist eine Berechtigung am Kalender für eine Person, eine Gruppe oder Alle, auf einer von sechs Stufen: Sieht belegte Zeiten, Zeiten und Titel, Darf lesen, Darf Unteraufgaben hinzufügen, Darf bearbeiten, Darf verwalten.
- Von allen Freigaben für Gruppen und **Alle** gilt die höchste Stufe. Eine persönliche Freigabe ersetzt sie, auch mit einer niedrigeren Stufe. Entfernst du die persönliche Freigabe, gilt wieder die höchste Stufe aus den Gruppen. Ältere Freigaben mit dem Vermerk **Kommt zu dem hinzu, was die Gruppen der Person geben** gelten zusätzlich. Inhaber und Personen, die den Kalender verwalten, behalten ihre Rechte.
- Ohne jede Freigabe: Inhaber verwalten ihre eigenen Kalender, die Leitung einer Gruppe deren Kalender, die Administration die Kalender der Gruppen und der Organisation. Auf den Kalender einer Person, der nicht mit ihr geteilt ist, hat auch die Administration keinen Zugriff.
- Mitglieder teilen mit ihren Gruppen und deren Mitgliedern. Wählst du unter **Mit wem Mitglieder Kalender und Aufgabenlisten teilen dürfen** den Wert **Alle in der Organisation**, können Mitglieder künftig mit jeder aktiven Person teilen. Mit der Gruppe **Alle** kann nur die Administration teilen.
- Bei **Sieht belegte Zeiten** und **Zeiten und Titel** filtert der Server die Einzelheiten bei jedem Abruf, auch für Offline-Kopie, Widgets, Benachrichtigungen und Suche.
- Änderungen gelten sofort. UniHub benachrichtigt die Betroffenen nicht.
- Ein Kalender der Organisation ist zunächst nicht geteilt. Die Administration verwaltet ihn; alle anderen brauchen eine Freigabe, um ihn zu sehen.

### Grenzen

- Hier werden nur UniHubs eigene Kalender geteilt. Bei einem Kalender aus CalDAV, Google, Microsoft 365 oder Exchange steht „Beim Anbieter geteilt“, bei einem Abonnement „Schreibgeschützt, von seiner Adresse“ (400 `CALENDAR_NOT_SHAREABLE`).
- Den Hauptkalender eines Google- oder Microsoft-365-Kontos teilst du von UniHub aus beim Anbieter: **Meinen Hauptkalender bei <Anbieter> teilen**, **Empfänger** und Zugriff festlegen, dann **Zugriff bei <Anbieter> gewähren**.
- Ein archivierter Kalender ist für alle schreibgeschützt.
- Ein Termin lässt sich nur zwischen Kalendern desselben Inhabers verschieben.
