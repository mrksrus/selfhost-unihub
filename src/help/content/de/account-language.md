---
id: account-language
section: account
title-user: Die Sprache von UniHub ändern
title-admin: Sprachen und die Standardsprache
search: Locale, Übersetzung, übersetzen, Lokalisierung, i18n, falsche Sprache, auf Deutsch umstellen, auf Englisch umstellen, Französisch, Spanisch, Italienisch, mehr Sprachen, Datumsformat, 24-Stunden, am pm, Regionaleinstellungen
---

## user

1. Öffne **Einstellungen** und wähle **Profil**.
2. Wähle unter **Sprache** den Eintrag **Wie dieses Gerät**, **English** oder **Deutsch**.

![Die Zeile „Sprache“ im Profil mit offener Liste: „Wie dieses Gerät“, „English“, „Deutsch“.](img:account-language-list)

Die Seite lädt in dieser Sprache neu. Auch Benachrichtigungen und die E-Mails, die UniHub dir selbst sendet, richten sich danach. Mit **Wie dieses Gerät** nehmen sie die Sprache des Geräts, das du zuletzt benutzt hast.

**Wie dieses Gerät** nimmt die erste Sprache deines Telefons oder Browsers, die Englisch oder Deutsch ist. Steht dort keine von beiden, nimmt UniHub die Sprache, die deine Administration gewählt hat, oder Englisch, wenn sie keine gewählt hat. Weitere Sprachen hat UniHub nicht.

Auf deinen anderen Geräten zeigt sich die Änderung, wenn UniHub dort das nächste Mal startet. Die eigenen Bildschirme der Android- und der iPhone-App folgen der Sprache des Telefons.

**Was so bleibt, wie es geschrieben wurde**

- Namen, Betreffzeilen und Nachrichten, die Personen eingegeben haben, und die Namen von Kalendern, Listen und Adressbüchern.
- Ordner und Fehlermeldungen, die von deinem E-Mail-Dienst kommen.
- „Re:“ und „Fwd:“ in einem Betreff.
- Eine Benachrichtigung, die gesendet wurde, bevor du die Sprache geändert hast.

### Wenn es nicht klappt

- Datumsangaben sehen ungewohnt aus: Sie richten sich nach der gewählten Sprache, und UniHub hat dafür keine eigene Einstellung. Auf Englisch zeigt die Datumszeile einer geöffneten E-Mail noch zuerst den Monat und die Uhrzeit im 12-Stunden-Format.

Verwandt: [Deinen Namen, deine Zeitzone und deine Seiten ändern](help:account-pages) · [Das Aussehen von UniHub ändern](help:start-look)

## admin

Verwaltung › Servereinstellungen › **Sprache** › **Standardsprache**: English oder Deutsch. Die Wahl wird sofort gespeichert („Standardsprache geändert“).

### So funktioniert es

- Eine Seite nimmt die Wahl der Person unter Einstellungen › Profil › **Sprache**. Mit **Wie dieses Gerät**: die erste Sprache des Geräts, die Englisch oder Deutsch ist, sonst die Standardsprache, sonst Englisch.
- Eine Benachrichtigung oder eine E-Mail von UniHub nimmt die Wahl der Person. Mit **Wie dieses Gerät**: die Sprache, die eines ihrer Geräte zuletzt verwendet hat; solange noch kein Gerät gesehen wurde, die Standardsprache.
- Die eigenen Bildschirme der Android- und der iPhone-App folgen der Sprache des Telefons.
- Eine Seite liest ihre Sprache einmal, bevor sie aufgebaut wird. Eine Änderung auf einem anderen Gerät zeigt sich beim nächsten Start.
- Das Gerät behält die Sprache; eine deutsche Seite startet deshalb auch offline.
- Meldet sich eine Person an, deren Sprache von der der Seite abweicht, lädt die Seite neu.
- Datum und Uhrzeit folgen der Sprache der Seite. Auf Englisch verwendet die Datumszeile der Leseansicht noch die US-Reihenfolge und eine 12-Stunden-Uhr.

### Grenzen

- Nur Englisch und Deutsch.
- Keine Regel sperrt die Sprache: Jede Person kann ihre eigene wählen.
- Eine bereits gesendete Benachrichtigung behält ihre Sprache.
- Nie übersetzt: was Personen eingegeben oder Anbieter gesendet haben (Namen, Betreffzeilen, Nachrichten, die Namen von Kalendern, Listen und Adressbüchern, die Ordner und Fehlertexte eines Anbieters), „Re:“ und „Fwd:“, die Namen „English“ und „Deutsch“, Protokollzeilen und der App-Name im Manifest.

### Wenn es fehlschlägt

- „Die Standardsprache konnte nicht geändert werden“: Die Wahl wurde nicht gespeichert. Wähle sie erneut.
