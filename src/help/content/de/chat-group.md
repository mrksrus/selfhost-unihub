---
id: chat-group
section: chat
title-user: Einen Gruppenchat beginnen
title-admin: Gruppenchats
search: Teamchat, Kanal, Raum, Gruppenunterhaltung, Abteilungschat, jemanden zum Chat hinzufügen, rauswerfen, Gruppe verlassen, Chat umbenennen, erwähnen, At-Zeichen, anpingen, markieren, Gruppenadmin, Rundnachricht
---

## user

1. Öffne **Chat** und tippe auf **Neue Gruppe**.
2. Gib unter **Name** einen Namen ein.
3. Suche unter **Name oder E-Mail-Adresse** die Personen und hake sie an.
4. Tippe auf **Chat erstellen**.

Alle lesen, was ab ihrem Beitritt geschrieben wird, nicht was vorher geschrieben wurde.

Um jemanden auf etwas aufmerksam zu machen, tippe **@** und wähle die Person.

**Personen hinzufügen oder entfernen, oder den Chat verlassen**

Tippe oben im Chat auf das Symbol mit den Personen.

- **Umbenennen**, **Personen hinzufügen** und **Entfernen** sind für die Leitung des Chats. Das ist, wer den Chat erstellt hat.
- **Entfernen**: Die Person liest nichts, was von jetzt an geschrieben wird, und der Chat verschwindet von ihren Geräten.
- **Chat verlassen**: Der Chat mit seinen Nachrichten verschwindet von deinen Geräten. Nur die Leitung kann dich wieder aufnehmen, und du liest dann nur, was danach geschrieben wird.

**Ein Chat für eine ganze Gruppe**

Die Leitung einer Gruppe kann unter **Wer dabei ist** den Eintrag **Die Mitglieder einer Gruppe** wählen. Der Chat hat dann immer genau die Mitglieder der Gruppe. Niemand wird von Hand hinzugefügt oder entfernt, und niemand kann ihn verlassen.

### Wenn es nicht klappt

- **Du kannst nur Personen hinzufügen, mit denen du eine Gruppe teilst.**: Deine Administration legt fest, wen du hinzufügen darfst.
- **Personen hinzufügen**, **Entfernen** oder **Chat verlassen** fehlt: Der Chat folgt einer Gruppe. Seine Personen ändern sich mit der Gruppe.
- **Ein Chat kann höchstens 100 Personen haben.**: Entferne zuerst jemanden, oder beginne einen anderen Chat.

Verwandt: [Jemandem im Chat schreiben](help:chat-start) · [Einen Gruppenanruf beginnen oder ihm beitreten](help:calls-group) · [Deine Gruppen ansehen](help:groups-your-groups)

## admin

Chat › **Neue Gruppe**. Für die Leitung einer Gruppe außerdem: Seite der Gruppe › Chat › **Neuer Gruppenchat**; dort ist nur der Name anzugeben.

### So funktioniert es

- Chat mit ausgewählten Personen (**Personen, die ich auswähle**): Wer ihn erstellt hat, leitet ihn, fügt Personen hinzu, entfernt sie und benennt ihn um. Alle können ihn verlassen.
- Chat, der einer Gruppe folgt (**Die Mitglieder einer Gruppe**; für die Administration auch **Alle auf diesem Server**): Seine Personen sind die Mitglieder der Gruppe. Niemand wird von Hand hinzugefügt oder entfernt, und niemand verlässt ihn. Erstellen können ihn nur die Leitung der Gruppe und die Administration; geleitet wird er von der Leitung der Gruppe und von der Administration, soweit sie im Chat ist.
- **Nicht mehr folgen** behält die Personen, die der Chat hat, und macht ihn zu einem Chat mit ausgewählten Personen. Dasselbe geschieht, wenn die Gruppe der Organisation gelöscht wird.
- Eine Leitung lässt sich nicht ernennen. Ist niemand aus der Leitung mehr da oder aktiv, leitet das aktive Mitglied, das am längsten dabei ist.
- Höchstens 100 Personen, geprüft beim Erstellen und beim Hinzufügen. Wächst eine Gruppe über 100, behält sie ihren Chat. Ein Name hat 1 bis 80 Zeichen.
- Neue Mitglieder lesen nie ältere Nachrichten oder Dateien. Wer noch kein Gerät im Chat hat, liest ab der ersten Nachricht, nachdem eines seiner Geräte beigetreten ist.
- Der Server sieht den Namen eines Chats und wer darin ist, nicht was geschrieben wird.
- Ein Chat lässt sich nicht für alle löschen. Der stündliche Job löscht einen Chat, in dem niemand mehr ist.
- Erstellt jemand aus der Administration einen folgenden Chat für eine Gruppe, in der die Person selbst nicht ist, sieht sie ihn nicht.

### Was du festlegen kannst

- Verwaltung › Richtlinien › **Wen Mitglieder zu einem Gruppenchat hinzufügen dürfen** (`chat.reach`): Personen, mit denen das Mitglied eine Gruppe der Organisation teilt (Standard), oder **Alle in der Organisation**. Die Administration fügt jede Person hinzu.
- **Chat-Nachrichten löschen nach**: Kommt jemand mit einer kürzeren Frist dazu, löscht der Chat ältere Nachrichten für alle, beginnend 24 Stunden nach dem Hinzufügen.

### Wenn es fehlschlägt

- „Du kannst nur Personen hinzufügen, mit denen du eine Gruppe teilst.“: `chat.reach` steht auf den eigenen Gruppen des Mitglieds.
- „Dieser Chat folgt einer Gruppe: Seine Personen ändern sich mit der Gruppe.“: Ändere die Mitglieder der Gruppe, oder wähle **Nicht mehr folgen**.
