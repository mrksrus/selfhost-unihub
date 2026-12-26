---
id: account-two-factor-lost-phone
section: account
title-user: Ohne deine Authenticator-App anmelden
title-admin: Die Zwei-Faktor-Authentifizierung einer Person zurücksetzen
search: Handy verloren, Telefon verloren, Handy gestohlen, Handy kaputt, neues Handy, neues Telefon, Handy gewechselt, Handy zurückgesetzt, App gelöscht, kein Code, Code funktioniert nicht, 2FA, zweistufig, ausgesperrt, komme nicht rein, Backup-Code, Notfallcode, 2FA zurücksetzen, Google Authenticator, Authenticator umziehen, Authenticator übertragen, Handywechsel, TOTP, OTP
---

## user

1. Gib auf der Anmeldeseite deine **E-Mail** und dein **Passwort** ein.
2. Tippe auf **Anmelden**.
3. Gib unter **Authentifizierungscode** einen deiner Wiederherstellungscodes ein.
4. Tippe auf **Prüfen und anmelden**.

Du bist angemeldet. Der Hinweis **Wiederherstellungscode verwendet** nennt, wie viele Codes du noch hast.

**Kein Wiederherstellungscode mehr übrig oder „Ausschalten“ grau?**

Frage deine Administration, ob sie die **Zwei-Faktor-Authentifizierung** für dich zurücksetzt. Nach dem Zurücksetzen meldest du dich nur mit deinem Passwort an.

**Auf dem neuen Telefon einrichten**

1. Öffne **Einstellungen** und wähle **Sicherheit und Geräte**.
2. Ist die **Zwei-Faktor-Authentifizierung** noch eingeschaltet, tippe auf **Ausschalten**. Gib dein Passwort und einen zweiten Wiederherstellungscode ein und tippe noch einmal auf **Ausschalten**.
3. Tippe auf **Einrichten**. Mit einer Authenticator-App auf dem neuen Telefon machst du bei Schritt 4 von [Die Zwei-Faktor-Authentifizierung einrichten](help:account-two-factor) weiter.

### Wenn es nicht klappt

- **Ungültiger Authentifizierungscode**: Prüfe den Wiederherstellungscode oder gib einen anderen ein. Jeder gilt einmal.
- **Richte die Zwei-Faktor-Authentifizierung ein, um fortzufahren** füllt den Bildschirm: Tippe dort auf **Zwei-Faktor-Authentifizierung einrichten** und mach bei Schritt 4 von [Die Zwei-Faktor-Authentifizierung einrichten](help:account-two-factor) weiter.

Verwandt: [Dein Passwort ändern oder ein vergessenes ersetzen](help:account-password)

## admin

Prüfe zuerst, ob die Bitte wirklich von der Person kommt. Dann: Verwaltung › Personen › die Person › **2FA zurücksetzen**, **Dein Passwort** eingeben und noch einmal **2FA zurücksetzen**. Gedacht ist das für eine Person, die die Authenticator-App verloren hat und die Zwei-Faktor-Authentifizierung nicht selbst ausschalten kann: zu wenige Wiederherstellungscodes, oder eine Regel verlangt sie.

### So funktioniert es

- **2FA zurücksetzen** schaltet die Zwei-Faktor-Authentifizierung aus und meldet die Person überall ab. Sie meldet sich mit ihrem Passwort an und kann sie neu einrichten.
- Abgemeldet und ohne die App braucht eine Person zwei unbenutzte Wiederherstellungscodes, um das Telefon selbst zu wechseln: einen im Feld **Authentifizierungscode** zum Anmelden, einen zum Ausschalten der Zwei-Faktor-Authentifizierung. Mit weniger braucht sie **2FA zurücksetzen**.
- Ein Zurücksetzen des Passworts per E-Mail lässt die Zwei-Faktor-Authentifizierung unberührt und hilft hier also nicht.
- Unter der Regel **Zwei-Faktor-Authentifizierung** › **Erforderlich** lehnt der Server das Ausschalten ab, auch mit einem Wiederherstellungscode. Die Person braucht dann **2FA zurücksetzen**, auch wenn sie noch Wiederherstellungscodes hat.
- Nach dem Zurücksetzen hat die Person unter dieser Regel wieder 7 Tage, gerechnet ab ihrer nächsten Anmeldung. Danach kann sie nur einrichten oder sich abmelden.
- Die einer anderen Person mit Administratorrechten setzt nur der Inhaber zurück. Die des Inhabers und die eigene setzt niemand zurück; die eigene schaltet man in den Einstellungen aus.
