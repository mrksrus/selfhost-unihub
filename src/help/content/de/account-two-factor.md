---
id: account-two-factor
section: account
title-user: Die Zwei-Faktor-Authentifizierung einrichten
title-admin: Zwei-Faktor-Authentifizierung
search: 2FA, MFA, zweistufig, Bestätigung in zwei Schritten, zweiter Faktor, Zwei-Faktor-Anmeldung, Mehrfaktor, Passkey, Sicherheitsschlüssel, YubiKey, Google Authenticator, Microsoft Authenticator, Aegis, Authy, OTP, TOTP, Einmalcode, Einmalpasswort, sechs Ziffern, QR-Code, Backup-Codes, Notfallcodes, Sicherheitscode, SMS-Code, Bestätigungscode, sicherer anmelden, Konto schützen
---

## user

Mit der **Zwei-Faktor-Authentifizierung** brauchst du zum Anmelden dein Passwort und einen Code aus einer App auf deinem Telefon.

1. Installiere eine Authenticator-App auf deinem Telefon.
2. Öffne **Einstellungen** und wähle **Sicherheit und Geräte**.
3. Tippe neben **Zwei-Faktor-Authentifizierung** auf **Einrichten**.
4. Scanne den Code mit der Authenticator-App. Auf dem Telefon selbst tippst du stattdessen auf **In Authenticator-App öffnen**.

![Im Einrichtungsfenster steht links der QR-Code und rechts daneben „In Authenticator-App öffnen“.](img:account-two-factor-scan)

5. Gib dein **Aktuelles Passwort** und den 6-stelligen **Authenticator-Code** aus der App ein.
6. Tippe auf **Einschalten**.
7. Bewahre die zehn Wiederherstellungscodes sicher auf und tippe dann auf **Fertig**. UniHub zeigt sie nicht noch einmal.

Deine anderen Geräte sind abgemeldet. Ab jetzt verlangt UniHub nach dem Passwort einen **Authentifizierungscode**.

Ein Wiederherstellungscode meldet dich einmal an, wenn du dein Telefon nicht hast. **Neue Wiederherstellungscodes** verlangt einen Code aus der App und ersetzt die alten.

Um die **Zwei-Faktor-Authentifizierung** wieder abzuschalten, tippe auf **Ausschalten**. Gib dein Passwort und einen Code ein und tippe noch einmal auf **Ausschalten**.

### Wenn es nicht klappt

- **Ungültiger Authentifizierungscode**: Warte auf den nächsten Code der App. Jeder Code gilt einmal.
- **Ausschalten** ist grau: Deine Administration verlangt die **Zwei-Faktor-Authentifizierung**.
- **Richte die Zwei-Faktor-Authentifizierung ein, um fortzufahren**: Die Zeit, die deine Administration gegeben hat, ist um. Installiere eine Authenticator-App. Tippe dann in UniHub auf **Zwei-Faktor-Authentifizierung einrichten** und mach bei Schritt 4 weiter.

Verwandt: [Ohne deine Authenticator-App anmelden](help:account-two-factor-lost-phone) · [Prüfen, wo du angemeldet bist](help:account-devices)

## admin

Verwaltung › Richtlinien › Anmeldung: Stelle **Zwei-Faktor-Authentifizierung** auf **Erforderlich**, für Alle oder für eine Gruppe. Ist jemand ausgesperrt, siehe [Die Zwei-Faktor-Authentifizierung einer Person zurücksetzen](help:account-two-factor-lost-phone).

### So funktioniert es

- TOTP: 6-stellige Codes aus einer beliebigen Authenticator-App. Das Geheimnis ist mit `ENCRYPTION_KEY` verschlüsselt gespeichert; der QR-Code wird im Browser gezeichnet. Ein Code gilt einmal.
- Zehn Wiederherstellungscodes pro Satz, als Hashes gespeichert. Jeder gilt für eine Anmeldung, im selben Feld wie der Code. **Neue Wiederherstellungscodes** verlangt einen Authenticator-Code und macht die unbenutzten alten ungültig.
- Das Ein- oder Ausschalten meldet jedes andere Gerät der Person ab.
- Wer sie nicht hat, sieht in den Einstellungen den Streifen „Zwei-Faktor-Authentifizierung ist aus“ mit **Einrichten**.
- Unter der Regel hat eine Person 7 Tage Zeit, gerechnet ab dem Tag, an dem die Regel zum ersten Mal für sie gilt; ein Zurücksetzen gibt 7 neue Tage, ein Wechsel aus der Gruppe und zurück nicht. Bis die Frist endet, steht in einer Leiste „Deine Administration verlangt die Zwei-Faktor-Authentifizierung.“ mit **Jetzt einrichten**.
- Nach den 7 Tagen lässt der Server nur noch Einrichtung, Abmelden, Einstellungen und Arbeit im Hintergrund zu (sonst 403 `TWO_FACTOR_REQUIRED`), auch für die Administration. Die App zeigt „Richte die Zwei-Faktor-Authentifizierung ein, um fortzufahren“ mit **Abmelden**.
- Solange die Regel gilt, ist **Ausschalten** ausgegraut, und der Server lehnt es ab, auch mit einem Wiederherstellungscode. Wer das Telefon verloren hat, braucht dann **2FA zurücksetzen**.
- Ein Zurücksetzen des Passworts per E-Mail lässt die Zwei-Faktor-Authentifizierung unberührt.

### Grenzen

- 10 Prüfungen des zweiten Faktors pro Konto in 10 Minuten.

### Wenn es fehlschlägt

- „Ungültiger Authentifizierungscode“: ein falscher Code, oder dieselben 6 Ziffern ein zweites Mal.
- „Authenticator-Codes lassen sich nicht prüfen, weil sich der Verschlüsselungsschlüssel des Servers geändert hat. Schalte die Zwei-Faktor-Authentifizierung mit einem Wiederherstellungscode aus und richte sie neu ein.“: `ENCRYPTION_KEY` wurde ohne den alten Schlüssel geändert. **Neue Wiederherstellungscodes** wird dann nicht angeboten.
