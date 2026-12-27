---
id: calendar-invite
section: calendar
title-user: Gäste zu einem Meeting einladen oder eine Einladung beantworten
title-admin: Einladungen zu Meetings über Microsoft 365 und Google
search: Zusage, Absage, Besprechungsanfrage, Teilnehmer, Videoanruf, Videokonferenz, Online-Meeting, Zoom, Konferenzlink, Kalendereinladung, ics-Einladung, Termin annehmen, mit Vorbehalt, neue Zeit vorschlagen, Terminanfrage, Outlook-Besprechung, Meet-Link fehlt
---

## user

Um Gäste einzuladen, verbinde deinen Microsoft-365- oder Google-Kalender in UniHub über dein E-Mail-Konto.

1. Öffne **Kalender** und tippe auf **Neuer Termin**. Auf dem Telefon oder in einem schmalen Fenster ist es das **+** oben.
2. Wähle unter **Kalender** deinen eigenen Microsoft-365-Kalender oder den Hauptkalender deines Google-Kontos. Andere Kalender können keine Einladungen senden.
3. Gib **Titel**, **Beginn** und **Ende** ein. Das Meeting braucht Uhrzeiten und darf sich nicht wiederholen.
4. Gib unter **Gäste mit … einladen** die E-Mail-Adressen ein, durch Kommas getrennt.
5. Schalte für ein Videomeeting **Microsoft Teams hinzufügen** oder **Google Meet hinzufügen** ein.
6. Prüfe die Zeile **Senden von … an …** und tippe auf **Einladungen senden (…)**.

![„Microsoft Teams hinzufügen“ ist eingeschaltet, und über „Einladungen senden (2)“ stehen in der Zeile „Senden von“ die beiden Gäste.](img:calendar-invite-guests)

Microsoft oder Google sendet die Einladungen von deiner Adresse. Ändere das Meeting später in Outlook oder Google Kalender, nicht in UniHub.

In den eigenen Kalendern von UniHub bleiben die Adressen unter **Teilnehmende** in UniHub, und niemand wird eingeladen.

**Eine Einladung beantworten**

1. Öffne das Meeting im **Kalender**.
2. Tippe auf **Einladung in … prüfen**.
3. Tippe auf **Annehmen**, **Vielleicht** oder **Ablehnen**.

Ein Microsoft-365-Kalender bietet vielleicht auch **Andere Zeit vorschlagen** an.

### Wenn es nicht klappt

- Kein Feld **Gäste mit … einladen**: Der Kalender gehört zu keinem Microsoft-365- oder Google-Konto, oder den Termin gibt es schon.
- **Wähle deinen eigenen Microsoft-365-Kalender oder deinen Google-Hauptkalender.**: Wähle diesen Kalender unter **Kalender**. Ist er schon gewählt, [verbinde ihn über dein E-Mail-Konto](help:calendar-connect-account). Sende dann noch einmal.
- **Wähle ein Meeting mit Uhrzeit, einen verbundenen Arbeitskalender und gültige Adressen der Gäste.**: Der Termin ist ganztägig oder wiederholt sich, oder eine Adresse ist vertippt oder deine eigene.

Verwandt: [Einen Kalender von Google, Microsoft oder einem anderen Dienst verbinden](help:calendar-connect-account) · [Einen Termin hinzufügen, ändern oder löschen](help:calendar-add-event)

## admin

Nichts einzuschalten. Eine Person lädt aus ihrem eigenen Microsoft-365-Kalender oder aus dem Hauptkalender ihres Google-Kontos ein, und nur, wenn dieses Kalenderkonto mit einem Postfach verbunden ist, das beim Anbieter angemeldet ist: [Kalenderkonten und Abgleich](help:calendar-connect-account), [Microsoft-365-Anmeldung für Postfächer](help:admin-microsoft-365), [Google-Anmeldung für Postfächer](help:admin-google-sign-in).

### So funktioniert es

- Das Feld **Gäste mit Outlook einladen** oder **Gäste mit Google Calendar einladen** erscheint bei einem neuen Termin in jedem Kalender eines Microsoft-365- oder Google-Kontos, auch dort, wo das Senden abgelehnt wird.
- Steht eine Adresse im Feld, kommen **Microsoft Teams hinzufügen** oder **Google Meet hinzufügen** und die Zeile „Senden von <Postfach> an <Gäste>. Gäste sehen die Details der Besprechung und möglicherweise die Adressen der anderen.“ dazu.
- UniHub sendet selbst keine Einladung. Der Anbieter legt das Meeting an und schreibt den Gästen aus dem Postfach der Person.
- Danach wird das Meeting beim Anbieter geändert. In UniHub bleiben Bearbeiten und Löschen gesperrt: „Besprechungen werden in Outlook geändert. Nutze den ursprünglichen Kalender für Änderungen an den Details der Besprechung.“
- Mit **Einladung in … prüfen** ruft die eingeladene Person das Meeting beim Anbieter ab. Danach wählt sie **Annehmen**, **Vielleicht** oder **Ablehnen**. Die Antwort geht über den Anbieter an die einladende Person. **Andere Zeit vorschlagen**: nur Microsoft 365, und nur, wenn die einladende Person es erlaubt.

### Grenzen

- Einzelne Meetings mit Uhrzeit: nicht ganztägig, keine Serie. Serien und Antworten in Vertretung bleiben beim Anbieter.
- 1 bis 200 Gäste, nie die eigene Adresse der Person. Titel bis 255 Zeichen. Höchstens 3 Erinnerungen; bei Microsoft 365 eine.
- Schlägt die Antwort über den Anbieter fehl, weicht UniHub nicht auf eine lokale Antwort aus.
- Das Feld **Teilnehmende** erscheint nur in den eigenen Kalendern von UniHub, nicht in Gruppenkalendern, und sendet nichts.
- Eine KI-Verbindung sendet keine Einladungen, solange **Dürfen KI-Assistenten E-Mails und Einladungen senden?** auf „nur Entwürfe“ steht: [KI-Zugriff: Regeln, Anmeldung und Reverse-Proxy](help:account-ai-access).

### Wenn es fehlschlägt

- „Wähle ein Meeting mit Uhrzeit, einen verbundenen Arbeitskalender und gültige Adressen der Gäste.“: eine Grenze oben oder eine ungültige Adresse.
- „Wähle deinen eigenen Microsoft-365-Kalender oder deinen Google-Hauptkalender.“: ein anderer Kalender des Kontos oder ein Kalenderkonto ohne verbundenes Postfach.
- „Teams-Meetings gibt es in diesem Kalender nicht.“: ohne **Microsoft Teams hinzufügen** senden.
- „Das Senden des Meetings ist nicht bestätigt. Sieh im Kalender der einladenden Person nach, bevor du es erneut versuchst.“: Der Anbieter hat nicht bestätigt. Vor einem zweiten Versuch aktualisieren.
