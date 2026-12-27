---
id: admin-sign-ups
section: admin
title-user: Dein neues Konto freigeben lassen
title-admin: Registrierungen und Freigabe
search: registrieren, Selbstregistrierung, offene Registrierung, Anmeldung für neue Benutzer, nur auf Einladung, geschlossen, beitreten, neues Mitglied, wartet auf Aktivierung, freischalten, Freischaltung, nicht freigeschaltet, Benutzer bestätigen, zurückweisen, Spam-Konten, Bots, kein Login nach Registrierung, Benachrichtigung
---

## user

**Dein Konto wartet auf die Freigabe durch die Administration** heißt: Die Administration hat dein Konto noch nicht aktiviert. Sage ihr, dass du wartest. Sobald sie es aktiviert hat, meldest du dich mit E-Mail-Adresse und Passwort an.

Dieselbe Meldung siehst du, wenn die Administration dein Konto deaktiviert hat.

## admin

Verwaltung › Servereinstellungen › Registrierungen › **Wer ein Konto erstellen kann**. Die Auswahl wird sofort gespeichert, ohne Passwort.

- **Niemand** (damit beginnt eine neue Installation): Das Formular **Konto erstellen** auf der Anmeldeseite ist grau.
- **Alle**: Eine Person erstellt ein Konto und ist angemeldet.
- **Alle, mit Freigabe**: Das neue Konto bleibt inaktiv, bis die Administration es aktiviert.

**Eine Registrierung freigeben oder ablehnen**

1. Öffne Verwaltung › Personen und suche die Person. Prüfe, ob es eine neue Registrierung ist: Auch ein deaktiviertes Konto hat den Status „Inaktiv“.
2. Zum Freigeben wähle im Zeilenmenü der Person **Aktivieren**. Dafür brauchst du kein Passwort.

![Drew Example ist als „Inaktiv“ gekennzeichnet, und im geöffneten Menü „⋯“ steht „Aktivieren“ an zweiter Stelle.](img:admin-sign-ups-activate)

Zum Ablehnen wähle stattdessen im selben Menü **Person löschen** und bestätige mit deinem Passwort.

### So funktioniert es

- Die Einstellung gilt sofort, ohne Neustart. Eine Änderung ist der Sicherheitseintrag `admin.signup_mode_changed`.
- Ein wartendes Konto ist inaktiv und hat sein Passwort. Es gehört zu keiner Gruppe; für es gelten also nur die Regeln für alle.
- Nichts meldet der Administration, dass jemand wartet: kein Eintrag in der Glocke, keine E-Mail, kein Push. Sieh unter Personen nach.
- Die Seite Personen unterscheidet eine wartende Registrierung nicht von einer deaktivierten Person. Bei beiden steht „Inaktiv“, und beide lesen beim Anmelden „Dein Konto wartet auf die Freigabe durch die Administration“.
- Das Passwort muss die Regel **Kürzestes Passwort** für alle erfüllen, standardmäßig 12 Zeichen.
- Von einer Netzwerkadresse aus sind höchstens 10 Registrierungen pro Stunde möglich.
- [Eine Person hinzufügen](help:admin-add-person) funktioniert bei jeder Auswahl.

### Wenn es fehlschlägt

- Die Person sieht „Neue Registrierungen sind derzeit ausgeschaltet. Wende dich an die Administration, wenn du Zugang brauchst.“: Gewählt ist **Niemand**.
- „Anmeldung fehlgeschlagen“ / „Dein Konto wartet auf die Freigabe durch die Administration“: Aktiviere das Konto unter Verwaltung › Personen.
- „Konto erstellt“ / „Dein Konto wartet auf die Freigabe durch die Administration. Du kannst dich anmelden, sobald sie dein Konto aktiviert hat.“: kein Fehler. Der Hinweis bleibt 8 Sekunden, und das Formular wird geleert.
