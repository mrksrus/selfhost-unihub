---
id: account-app-lock
section: account
title-user: UniHub auf diesem Gerät sperren
title-admin: App-Sperre
search: Passcode, PIN-Code, Zahlencode, Gesichtserkennung, Face ID, Touch ID, biometrisch, Biometrie, Privatsphäre, E-Mails verbergen, Chat sperren, Screenshot, falsche PIN, PIN zurücksetzen, ausgesperrt, automatisch sperren, Zeitlimit, gemeinsamer Computer, geliehenes Handy, Sichtschutz, Sperrfrist
---

## user

**PIN vergessen?**

Tippe auf dem Sperrbildschirm auf **PIN vergessen? Abmelden** und dann auf **Abmelden**. Das entfernt die PIN und deine Offline-Kopie von diesem Gerät. Melde dich mit deinem Passwort an und lege eine neue PIN fest.

**Die Sperre einschalten**

1. Öffne **Einstellungen** und wähle **App-Sperre**.
2. Wähle unter **Sperre** entweder **Ganze App** oder **Gewählte Module**; hake dort an, was gesperrt sein soll.

![Unter „Sperre“ ist „Gewählte Module“ ausgewählt, „E-Mail“ und „Kontakte“ sind angehakt.](img:account-app-lock-modules)

3. Im Browser fragt UniHub nach einer PIN: Gib zweimal dieselben 6 bis 12 Ziffern ein und tippe auf **PIN festlegen**. In der Android-App bestätigst du mit Fingerabdruck, Gesicht oder der PIN des Telefons. In der iPhone-App bestätigst du mit Face ID, Touch ID oder dem iPhone-Code.
4. Wähle unter **Erneut anfordern**, wann sich UniHub wieder sperrt.

UniHub verlangt jetzt das Entsperren, bevor es zeigt, was gesperrt ist. Richte die Sperre auf jedem deiner Geräte ein.

Benachrichtigungen zeigen weiter, was du für sie gewählt hast, auch wenn UniHub gesperrt ist.

### Wenn es nicht klappt

- **Das ist nicht die PIN.**: Ab dem sechsten falschen Versuch musst du vor dem nächsten warten. Der zehnte meldet dieses Gerät ab.
- **Richte in den Android-Einstellungen eine Bildschirmsperre ein, oder verwende stattdessen eine UniHub-PIN.**: Dein Telefon hat noch keine Bildschirmsperre.
- Eine Auswahl ist grau, oder dort steht **Erforderlich**: Deine Administration verlangt die Sperre.

Verwandt: [Benachrichtigungen auf diesem Gerät bekommen](help:start-notifications) · [Ohne Verbindung lesen](help:start-offline)

## admin

Verwaltung › Richtlinien › App-Sperre hat drei Regeln: die Sperre für die ganze App oder für gewählte Module verlangen; die Zeit im Hintergrund begrenzen, nach der UniHub wieder sperrt (15, 5 oder 1 Minute, oder bei jedem Öffnen); Screenshots in der Android- und der iPhone-App blockieren (**Screenshots in den Apps**). Im Rahmen dieser Regeln legt jede Person die Sperre pro Gerät unter Einstellungen › App-Sperre fest.

### So funktioniert es

- Pro Gerät: Ein Browserprofil, eine installierte Web-App und jede Installation der Android- oder der iPhone-App haben ihre eigene Sperre. Die Wahl wird mit dem Gerät auf dem Server gespeichert, damit der Server eine Vorgabe durchsetzen kann. PIN und Fingerabdruck verlassen das Gerät nie.
- Ein Browser nutzt eine UniHub-PIN mit 6 bis 12 Ziffern. Die Android-App nutzt Fingerabdruck, Gesicht oder die PIN des Telefons. Die iPhone-App nutzt Face ID, Touch ID oder den iPhone-Code; ein iPhone ohne Code nutzt eine UniHub-PIN.
- Die Sperre gilt für die Seite eines gesperrten Moduls, seine Abschnitte auf Heute, seine Suchergebnisse, seine Zähler in der Navigation und die Abschnitte der Einstellungen, die auf seine Daten zugreifen (Meine Daten exportieren, Daten löschen, Papierkorb). Wer einmal entsperrt, gibt all das auf dem Gerät frei.
- Falsche PINs: keine Wartezeit nach den Versuchen 1 bis 5. Auf die Versuche 6 bis 9 folgen Wartezeiten von 30 Sekunden, 1 Minute, 2 Minuten und 4 Minuten. Ab dem 7. Versuch nennt der Bildschirm die verbleibenden Versuche. Der 10. meldet das Gerät ab.
- Fehlt einem Gerät eine verlangte Sperre, zeigt es statt der gesperrten Bereiche „Deine Administration verlangt die App-Sperre“ mit **App-Sperre einschalten** und **Abmelden**. Der Server verweigert diesem Gerät die Bereiche (`APP_LOCK_REQUIRED`), und seine Benachrichtigungen tragen für dieses Modul nur den allgemeinen Text.
- Wer die Sperre abschwächt, muss zuerst entsperren: bei Aus, bei weniger Modulen, bei einer längeren Zeit und beim Ausschalten von **Auch wenn das Telefon gesperrt ist** (diese Wahl bietet die iPhone-App nicht). Das Ausschalten der Sperre entfernt die PIN des Browsers.
- Die Android-App verbirgt ihre Vorschau in der Übersicht der letzten Apps, solange die Sperre eingeschaltet ist, und blockiert Screenshots immer, während Chat geöffnet ist. Die iPhone-App verbirgt ihre Vorschau im App-Umschalter, solange die Sperre eingeschaltet ist. Gilt die Screenshot-Regel, und in Chat immer, verbirgt sie die Vorschau auch ohne Sperre, und ein Screenshot zeigt eine schwarze Seite: [Die iPhone-App: Sperre, Kontakte, Benachrichtigungen und Grenzen](help:apps-iphone-use).

### Grenzen

- Auf einem entsperrten Gerät hält die Sperre andere je nach Auswahl aus der ganzen App oder nur aus den gewählten Modulen heraus. Sie schützt nicht den Server, nicht die Daten auf dem Übertragungsweg und nicht den Speicher des Geräts vor jemandem, der ihn kopieren kann.
- Nicht erfasst: Benachrichtigungen (ihr Inhalt richtet sich nach der Benachrichtigungsauswahl der Person), Kontakte, die mit der Kontakte-App des Telefons abgeglichen sind, und Screenshots im Browser. Ein Anruf klingelt über die Sperre hinweg; das Annehmen entsperrt nicht.
- Eine PIN kann niemand zurücksetzen. **PIN vergessen? Abmelden** entfernt die Offline-Kopie und die PIN; die Person meldet sich mit dem Passwort an und legt eine neue fest. Noch nicht hochgeladene Aufnahmen bleiben.

### Wenn es fehlschlägt

- „Die in diesem Browser gespeicherte PIN ist weg. Melde dich ab und dann erneut an, um eine neue festzulegen.“ (in einer App: „auf diesem Telefon“ oder „auf diesem iPhone“): Die Person tippt auf **PIN vergessen? Abmelden** und dann auf **Abmelden**.
- „Das Telefon hat das Entsperren mit Fingerabdruck und Gesicht nach zu vielen Versuchen gesperrt. Versuche es später erneut oder verwende die PIN des Telefons.“: Das ist Androids eigene Grenze, nicht die von UniHub.
- „Aktualisiere die UniHub-App, um mit deinem Fingerabdruck zu entsperren.“ oder „Aktualisiere die UniHub-App, um Chat zu sperren.“: Die installierte Android-App ist zu alt.
