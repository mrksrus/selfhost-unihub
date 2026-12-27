---
id: contacts-directory
section: contacts
title-user: Personen deiner Organisation nachschlagen und deinen eigenen Eintrag ausfüllen
title-admin: Das Firmenverzeichnis
search: Kollegen, Kolleginnen, Mitarbeiterliste, Mitarbeitende, Teamliste, Telefonliste, wer arbeitet hier, Durchwahl, meine Nummer, mich ausblenden, nicht angezeigt werden, sichtbar für andere, globales Adressbuch, GAL, Organigramm, Autovervollständigung
---

## user

1. Öffne **Kontakte**.
2. Wähle unter **Geteilt** den Eintrag **Company**. Auf dem Telefon tippst du zuerst auf **Alle Kontakte** oder den Namen der Liste unter dem Seitentitel.
3. Wähle eine Person.

Du siehst Name, E-Mail-Adresse, Telefonnummer, Position, Abteilung und Gruppen der Person. Ändern oder löschen kannst du hier keinen Eintrag. Jede Person füllt ihren eigenen aus.

**Dein eigener Eintrag**

1. Öffne **Einstellungen** und wähle **Profil**.
2. Fülle unter **Firmenverzeichnis** die Felder **Telefon**, **Position** und **Abteilung** aus.
3. Tippe auf **Verzeichniseintrag speichern**.

Der Hinweis **Verzeichniseintrag gespeichert** erscheint. Dein Name und deine E-Mail-Adresse kommen aus deinem Konto. Den Namen änderst du weiter oben auf derselben Seite, unter **Name**.

In der Liste stehen alle, die ein aktives Konto haben. Herausnehmen kannst du dich nicht.

### Wenn es nicht klappt

- **Die Personen deiner Gruppen, wie von der Administration festgelegt.**: Du siehst nur Personen, mit denen du eine Gruppe teilst.
- Eine Telefonnummer ist falsch oder fehlt: Sage es der Person, oder frage deine Administration, ob sie den Eintrag korrigiert.
- **Nachricht** oder **Anrufen** fehlt bei einer Person: Für beides muss Chat eingeschaltet sein.

Verwandt: [Einen Kontakt finden, anrufen oder anschreiben](help:contacts-find-call) · [Deine UniHub-Kontakte auf dem Android-Telefon sehen](help:contacts-phone) · [Deinen Namen, deine Zeitzone und deine Seiten ändern](help:account-pages)

## admin

Kontakte › Geteilt › **Company**. Jede Person pflegt ihren Eintrag unter Einstellungen › Profil › Firmenverzeichnis. Einen Eintrag korrigierst du unter Verwaltung › Personen › die Person › Firmenverzeichnis; der Hinweis lautet „Verzeichniseintrag von <Name> korrigiert“.

### So funktioniert es

- Das Verzeichnis wird bei jedem Abruf aus den aktiven Konten berechnet. Es ist nicht als Kontakte gespeichert. Wer den Einrichtungslink noch nicht benutzt hat, steht schon darin; eine deaktivierte Person verschwindet sofort.
- Ein Eintrag zeigt Name und E-Mail-Adresse des Kontos, die Gruppen der Person und drei gespeicherte Felder (Tabelle `directory_entries`): Telefon (64 Zeichen), Position (255), Abteilung (255).
- Über das Adressbuch ändert niemand einen Eintrag: „Das Firmenverzeichnis ist schreibgeschützt; jede Person pflegt ihren eigenen Eintrag unter Einstellungen › Profil.“
- Deine Korrektur am Eintrag einer anderen Person steht im Sicherheitsprotokoll.
- Das Verzeichnis speist auch die Empfängervorschläge in E-Mail, die Suche, „Auch in“ am eigenen Kontakt einer Person, die Offline-Kopie und die Kontakte des Telefons.

### Was du festlegen kannst

Verwaltung › Richtlinien › Kontakte › **Firmenverzeichnis zeigt**: **Ganze Organisation** (Standard) oder **Eigene Gruppen**.

- Mit **Eigene Gruppen** sieht eine Person nur, mit wem sie eine Gruppe der Organisation teilt, und sich selbst. Wer in keiner Gruppe ist, sieht nur sich selbst. Die Administration sieht alle.
- Die Regel gilt für Kontakte › Company, die Suche, die Empfängervorschläge und die Kontakte des Telefons.
- Bei einer Änderung meldet UniHub: „Personen sehen nur, mit wem sie eine Gruppe teilen; die Administration sieht alle. Telefone entfernen die anderen beim nächsten Abgleich. Es wird nichts gelöscht.“

### Was Personen fragen

- „Wer kann meinen Eintrag lesen?“ Unter Einstellungen › Profil steht „Alle mit einem Konto auf diesem Server können es lesen.“ Mit **Eigene Gruppen** lesen ihn nur die Administration und die Personen, die eine Gruppe mit der Person teilen.
- „Kann ich mich austragen lassen?“ Nein. Jedes aktive Konto steht im Verzeichnis.
- „Die Nummer einer anderen Person stimmt nicht.“ Sie ändert sie unter Einstellungen › Profil, oder du korrigierst sie.
