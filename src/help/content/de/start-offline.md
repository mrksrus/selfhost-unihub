---
id: start-offline
section: start
title-user: Ohne Verbindung lesen
title-admin: Offline lesen
search: kein Internet, ohne Internet, kein Netz, kein Empfang, kein WLAN, Flugmodus, Flugzeug, Flug, Zug, Tunnel, Offline-Modus, Offline-Kopie, Cache, für offline herunterladen, offline verfügbar, nur lesen, Schnappschuss
---

## user

1. Öffne, solange du eine Verbindung hast, **Einstellungen** und wähle **Offline lesen**.
2. Tippe neben **Dieses Gerät** auf **Einschalten**.

In der Zeile steht jetzt, wie viele E-Mails, Kontakte und Termine gespeichert sind und wann.

Ohne Verbindung öffnet UniHub diese gespeicherte Kopie, auch wenn die Verbindung abbricht, während du es benutzt. Ein Banner zeigt, wann sie gespeichert wurde. Ohne Kopie bleibt auf dem Bildschirm, was du in UniHub offen hattest.

In der Kopie sind deine neuesten 100 E-Mails (keine Entwürfe), alle deine Kontakte und alle deine Termine und Aufgaben. Ältere E-Mails, Dateien an E-Mails, Aufnahmen und der Chat sind nicht dabei.

Du kannst die Kopie lesen. Senden, Bearbeiten, Löschen und Abhaken einer Aufgabe brauchen eine Verbindung. Ist sie wieder da, macht UniHub von selbst weiter.

UniHub aktualisiert die Kopie, solange es geöffnet, auf dem Bildschirm zu sehen und verbunden ist. **Jetzt aktualisieren** macht das sofort, zum Beispiel vor einem Flug. **Entfernen** löscht die Kopie von diesem Gerät, ebenso das Abmelden.

### Wenn es nicht klappt

- **Einschalten** ist grau: Prüfe die Verbindung und lies dann, was in der Zeile steht.
- **Auf diesem Server nicht verfügbar.**: Deine Administration erlaubt keine Offline-Kopien.
- UniHub fragt zuerst nach deiner PIN oder deinem Fingerabdruck: Die App-Sperre ist eingeschaltet.

Verwandt: [UniHub auf dein Telefon oder deinen Computer holen](help:start-install) · [UniHub auf diesem Gerät sperren](help:account-app-lock)

## admin

Jede Person schaltet es pro Gerät ein: Einstellungen › Offline lesen › **Dieses Gerät** › **Einschalten**. Eine Regel unter Verwaltung › Richtlinien kann Offline-Kopien verbieten.

### So funktioniert es

- Die Kopie liegt in der IndexedDB des Browsers, pro Person: die neuesten 100 E-Mails aller Konten (keine Entwürfe) mit vollem Text, alle Kontakte (auch Firma und geteilte Adressbücher, jeder Wert, keine Fotos) und alle Kalendereinträge und Aufgaben mit Unteraufgaben. Bis 32 MiB.
- Sie wird etwa alle 5 Minuten aktualisiert, solange UniHub geöffnet, sichtbar und verbunden ist, und lädt nur, wenn sich etwas geändert hat.
- Offline öffnet UniHub die Kopie schreibgeschützt, mit einem Banner, das die Speicherzeit zeigt, und **Erneut versuchen** für die Verbindung. Änderungen werden abgelehnt und nicht für später aufgehoben; nur eine Chat-Nachricht und eine noch nicht hochgeladene Aufnahme warten. Eine Seite, die nicht in der Kopie ist, sagt, dass sie nicht geladen werden konnte. Eine offline geöffnete Nachricht wird nicht als gelesen markiert.
- Entfernt wird die Kopie durch Abmelden, **Entfernen**, die Anmeldung einer anderen Person, **PIN vergessen? Abmelden** und die Regel.
- Unter der Regel ist die Zeile ausgegraut, mit „Deine Administration erlaubt keine Offline-Kopien.“ Jeder Browser und jede App löscht die eigene Kopie, sobald sie das nächste Mal online ist. Ein Gerät, das nie mehr online geht, behält sie.
- Ist die App-Sperre eingeschaltet, verlangt ein Offline-Start zuerst das Entsperren.
- Unabhängig davon hält jedes Gerät seine letzten Listen versiegelt vor, damit der nächste Start sie sofort zeigt. Dieser Speicher ist weder offline noch nach dem Abmelden lesbar und hat keinen Schalter.

### Grenzen

- Nicht offline: Anhänge, E-Mails im Originalformat, externe Bilder, Aufnahmen, Chat (mit eigenem Speicher), die Seiten der Verwaltung, die Suche auf dem Server und E-Mails, die älter sind als die neuesten 100.
- Eine Kopie, die 32 MiB überschreiten würde, schlägt mit einer Erklärung fehl; es wird nichts stillschweigend weggelassen.
- Speichergrenzen des Browsers oder das Löschen der Websitedaten können die Kopie entfernen. Sie ist eine Komfortkopie, kein Backup.

### Wenn es fehlschlägt

- „Die Offline-Daten waren unvollständig.“ oder „Offline-Abgleich fehlgeschlagen.“: Es wurde keine neue Kopie gespeichert. Versuche es mit **Jetzt aktualisieren** erneut, oder mit **Einschalten**, wenn es noch keine Kopie gab.
- „Offline-Daten konnten nicht entfernt werden.“: Die Kopie liegt noch im Browser.
