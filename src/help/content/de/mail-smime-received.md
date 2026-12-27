---
id: mail-smime-received
section: mail
title-user: Prüfen, ob eine E-Mail signiert ist
search: echt, echter Absender, gefälscht, Fälschung, Spoofing, Phishing, verifiziert, vertrauen, grün, lässt sich nicht öffnen, unlesbar, S/MIME, smime.p7s, digitale Signatur, Verschlüsselung, manipuliert
---

## user

Öffne die E-Mail und sieh unter Absender und Datum nach:

- **Signiert**: Die E-Mail wurde nach dem Signieren nicht geändert, und das Zertifikat gehört zur Adresse des Absenders. Der Betreff ist davon nicht erfasst.
- **Signiert, Absender nicht bestätigt**: UniHub konnte nicht bestätigen, wer sie gesendet hat. Tippe auf die Worte, um den Grund zu lesen.
- **Signatur ungültig**: Die E-Mail wurde nach dem Signieren geändert, oder die Signatur ist beschädigt.
- **Signatur nicht geprüft**: UniHub konnte die Signatur nicht prüfen.
- **Nicht signiert. Frühere E-Mails von dieser Adresse waren signiert.**: „Früher“ meint die letzten 90 Tage.
- Ein Schloss und **Verschlüsselt**: Unterwegs konnten nur die Empfänger die E-Mail lesen.

Tippe auf **Signiert**, um **Signiert von**, **Ausgestellt von** und **Gültig bis** zu sehen.

![Unter „Signiert“ sind die Angaben „Signiert von“, „Ausgestellt von“ und „Gültig bis“ aufgeklappt.](img:mail-smime-received-details)

### Wenn es nicht klappt

- **Verschlüsselt für ein Zertifikat, das in diesem Konto nicht installiert ist.**: Füge es unter **Zertifikate in den Einstellungen** hinzu. Lies [Eine E-Mail signieren oder auf dem Weg zum Empfänger schützen](help:mail-smime).
- **Dieser Server kennt den Aussteller nicht**: Frage deine Administration, ob sie den Aussteller als vertrauenswürdig eintragen kann.

Verwandt: [Eine E-Mail signieren oder auf dem Weg zum Empfänger schützen](help:mail-smime) · [Die Bilder einer E-Mail anzeigen](help:mail-pictures-links)
