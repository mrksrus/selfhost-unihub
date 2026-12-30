---
id: account-password
section: account
title-user: Dein Passwort ändern oder ein vergessenes ersetzen
title-admin: Passwörter und Zurücksetzen
search: Passwort zurücksetzen, Passwort verloren, Kennwort, Kennwort vergessen, Passwort wiederherstellen, Konto wiederherstellen, ausgesperrt, komme nicht rein, Anmeldung geht nicht, Passwortregeln, Passwortlänge, Mindestlänge, zu kurz, Login vergessen, keine E-Mail zum Zurücksetzen, Link abgelaufen, überall abmelden
---

## user

**Du hast dein Passwort vergessen**

1. Tippe auf der Anmeldeseite auf **Passwort vergessen?**.
2. Gib deine **E-Mail** ein und tippe auf **Link zum Zurücksetzen senden**.
3. Öffne den Link in der E-Mail, die du bekommst. Er gilt einmal, 60 Minuten lang.
4. Gib unter **Neues Passwort** und **Neues Passwort wiederholen** dasselbe Passwort ein.
5. Tippe auf **Passwort ändern**.

Melde dich mit dem neuen Passwort an. Alle Geräte, die angemeldet waren, sind abgemeldet. Danach fragt Chat nach deiner Chat-Passphrase.

Hat die Anmeldeseite kein **Passwort vergessen?**, frage deine Administration: Sie kann ein neues Passwort für dich setzen.

**Du kennst dein Passwort**

1. Öffne **Einstellungen** und wähle **Sicherheit und Geräte**.
2. Tippe auf **Passwort ändern**.
3. Gib dein **Aktuelles Passwort** ein. Gib dann unter **Neues Passwort** und **Neues Passwort wiederholen** dasselbe neue Passwort ein.
4. Tippe auf **Passwort ändern**.

Alle Geräte sind abgemeldet, auch dieses. Die Anmeldeseite öffnet sich und meldet **Passwort geändert**. Melde dich mit dem neuen Passwort wieder an. Danach fragt Chat nach deiner Chat-Passphrase.

### Wenn es nicht klappt

- Es kommt keine E-Mail: Prüfe, ob du die Adresse eingegeben hast, mit der du dich anmeldest. Frage sonst deine Administration.
- **Dieser Link zum Zurücksetzen funktioniert nicht**: Er wurde bereits verwendet, durch einen neueren ersetzt oder ist abgelaufen. Tippe noch einmal auf **Passwort vergessen?**.
- **Passwort konnte nicht geändert werden**: Lies den Grund, der dabeisteht, zum Beispiel ein falsches aktuelles Passwort.

Verwandt: [Anmelden und abmelden](help:start-sign-in) · [Prüfen, wo du angemeldet bist](help:account-devices)

## admin

Eine Person kann sich nicht anmelden und hat kein **Passwort vergessen?**: Verwaltung › Personen › die Person › **Neues Passwort setzen** (**Passwort setzen** bei einer Person, die noch nicht eingerichtet ist). Gib das Passwort und dein eigenes ein und wähle **Passwort setzen**. Die Person ist überall abgemeldet und meldet sich mit dem Passwort an, das du ihr mitteilst. Danach fragt Chat sie nach ihrer Chat-Passphrase.

### So funktioniert es

- **Passwort vergessen?** steht nur dann auf der Anmeldeseite, wenn der E-Mail-Versand des Servers eingerichtet ist und die Regel **Vergessenes Passwort per E-Mail zurücksetzen** (Verwaltung › Richtlinien › Anmeldung) es für Alle erlaubt. Standardmäßig verbietet die Regel es. Die Regel einer Gruppe kann es ihren Mitgliedern wieder verbieten: Sie bekommen dann keine E-Mail, aber dieselbe Antwort wie alle.
- Die Seite antwortet bei jeder Adresse gleich und verrät so niemandem, wer ein Konto hat.
- Der Link trägt 32 Zufallsbytes im Fragment; der Server speichert nur einen Hash. Er endet nach 60 Minuten, nach der ersten Verwendung, wenn ein neuerer angefordert wird oder wenn das Passwort auf anderem Weg geändert wird. Wird das Zurücksetzen wieder verboten, funktionieren schon verschickte Links nicht mehr.
- Ein Zurücksetzen beendet jede Sitzung der Person und verschickt eine E-Mail „Passwort geändert“. Es meldet niemanden an. Die Zwei-Faktor-Authentifizierung, die Geräte, die Chat-Passphrase, die PIN der App-Sperre und die Passwörter von E-Mail- und Kalenderkonten bleiben unberührt.
- **Passwort ändern** unter Einstellungen › Sicherheit und Geräte meldet jedes Gerät ab, auch das aktuelle.
- Jede Sitzung, die endet, leert den Chat-Speicher auf ihrem Gerät. Nach einem Zurücksetzen, einem geänderten oder einem von dir gesetzten Passwort zeigt Chat frühere Nachrichten erst, wenn die Person ihre Chat-Passphrase eingegeben hat.
- Die Regel **Kürzestes Passwort** (12, 14, 16 oder 20 Zeichen) gilt für Passwörter, die ab jetzt festgelegt werden. Bestehende funktionieren weiter.

### Grenzen

- 10 Anfragen zum Zurücksetzen pro Stunde und Adresse; 3 E-Mails zum Zurücksetzen pro Person und Stunde.
- Eine Person, deren einziges Postfach in UniHub gelesen wird, kann die E-Mail zum Zurücksetzen nicht lesen, solange sie ausgesperrt ist.
- Bei einer Person, die noch nicht eingerichtet ist, geht auch **Neuer Einrichtungslink**.

### Wenn es fehlschlägt

- „Dieser Link zum Zurücksetzen funktioniert nicht“: Der Link wurde verwendet, durch einen neueren ersetzt oder ist abgelaufen. Die Person fordert einen neuen an. Verbietet die Regel das Zurücksetzen wieder, hilft kein neuer Link: Erlaube es, oder nimm **Neues Passwort setzen**.
- „Passwörter brauchen mindestens <n> Zeichen, wie von der Administration festgelegt.“: Das neue Passwort ist kürzer, als **Kürzestes Passwort** verlangt.
