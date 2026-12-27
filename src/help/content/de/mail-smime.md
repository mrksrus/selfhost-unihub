---
id: mail-smime
section: mail
title-user: Eine E-Mail signieren oder auf dem Weg zum Empfänger schützen
title-admin: S/MIME: Signieren und Verschlüsseln
search: Verschlüsselung, digitale Signatur, digitale Unterschrift, signierte E-Mail, PKCS12, sichere E-Mail, vertraulich, Schloss, PGP, GPG, Absendernachweis, digitale ID, Zertifikat abgelaufen
---

## user

Für beides brauchst du eine Zertifikatsdatei (.p12 oder .pfx) für deine E-Mail-Adresse. Vielleicht hat deine Administration schon eine für dich installiert.

**Dein Zertifikat hinzufügen**

1. Öffne **Einstellungen** und wähle **E-Mail und Regeln**.
2. Tippe unter **Signieren und Verschlüsseln (S/MIME)** beim Konto auf **Zertifikat hinzufügen**.
3. Wähle die **Zertifikatsdatei (.p12 oder .pfx)** und gib das **Passwort der Datei** ein.
4. Tippe auf **Installieren**.

Der Hinweis **Zertifikat installiert** erscheint. Schalte **Neue Nachrichten standardmäßig signieren** ein, wenn jede neue E-Mail signiert sein soll.

Bewahre die Datei auf. Tippst du später auf **Entfernen…**, lassen sich E-Mails nicht mehr öffnen, die danach eintreffen und dieses Zertifikat brauchen.

**Eine einzelne E-Mail signieren oder schützen**

1. Schreibe deine E-Mail und tippe auf das Schild-Symbol (**Sicherheit**).

![Im Menü unter dem Schild ist „Diese Nachricht signieren“ eingeschaltet und „Diese Nachricht verschlüsseln“ ausgeschaltet.](img:mail-smime-security)

2. Schalte **Diese Nachricht signieren** ein. Die Empfänger können dann prüfen, dass sie von deiner Adresse kommt und dass Text und Anhänge nicht geändert wurden. Den Betreff deckt die Signatur nicht ab.
3. Schalte **Diese Nachricht verschlüsseln** ein. Auf dem Weg zu den Empfängern kann dann niemand die E-Mail lesen. UniHub behält seine eigene Kopie lesbar: Wer UniHub betreibt oder ein Backup und dessen Schlüssel hat, kann sie lesen.

Schritt 3 braucht für jeden Empfänger ein Zertifikat. UniHub übernimmt es aus einer E-Mail dieser Person, bei der **Signiert** steht. Fehlt eines, wähle **Signiert senden, nicht verschlüsselt**: Die E-Mail geht dann ohne den Schutz aus Schritt 3 an alle Empfänger.

### Wenn es nicht klappt

- Das Schild-Symbol fehlt: Das Konto unter **Von** hat kein Zertifikat.
- Die Datei wird abgelehnt: Der rote Text im Fenster nennt den Grund.

Verwandt: [Prüfen, ob eine E-Mail signiert ist](help:mail-smime-received) · [Eine Signatur unter deine E-Mails setzen](help:mail-signature)

## admin

Jede Person: Einstellungen › E-Mail und Regeln › **Signieren und Verschlüsseln (S/MIME)**. Für viele Konten auf einmal und für das Vertrauen siehe [S/MIME-Zertifikate und vertrauenswürdige Aussteller](help:mail-smime-certificates).

### So funktioniert es

- Ein Konto signiert mit einem Zertifikat, das seine Adresse nennt. Dasselbe Zertifikat öffnet E-Mails, die für das Konto verschlüsselt wurden.
- Das Schild-Symbol im Fenster zum Schreiben (Tooltip „Sicherheit: Diese Nachricht ist …“) erscheint nur, solange das Konto unter Von ein Zertifikat hat.
- **Neue Nachrichten standardmäßig signieren** ist ein Schalter je Konto, standardmäßig aus.
- Eine Nachricht, die signiert werden soll, wird nie unsigniert gesendet. Eine verschlüsselte Nachricht ist immer signiert. Eine Antwort auf eine verschlüsselte E-Mail oder ihre Weiterleitung beginnt verschlüsselt.
- Zum Verschlüsseln braucht der Server für jeden Empfänger ein Zertifikat. Er lernt es aus empfangenen E-Mails mit bestätigter Signatur („Signiert“: öffentliche Zertifizierungsstelle oder vertrauenswürdiger Aussteller). Gelernte Zertifikate gelten für die ganze Organisation.
- Empfangene E-Mails werden beim Import geprüft, in beiden Modi. Verschlüsselte E-Mails werden dabei entschlüsselt und lesbar gespeichert, damit Suche und Vorschau funktionieren. Wer die Datenbank oder ein Backup lesen kann, kann sie lesen.
- Schlüssel sind mit dem `ENCRYPTION_KEY` des Servers verschlüsselt gespeichert. Beim Trennen eines Kontos bleiben sie; wird das Konto mit seinen E-Mails entfernt, werden sie gelöscht.
- Eine Person entfernt nur ein Zertifikat, das sie selbst installiert hat. Sein Schlüssel wird sofort gelöscht: Später eintreffende E-Mails, die dafür verschlüsselt sind, lassen sich nicht öffnen.

### Grenzen

- Experimentell: noch nicht mit Outlook, Thunderbird oder den Zertifikaten einer echten Organisation getestet.
- Ein Widerruf wird nicht geprüft. Ein widerrufenes Zertifikat zeigt weiter „Signiert“, bis es abläuft.
- Der Betreff und die anderen Kopfzeilen sind nicht Teil einer Signatur.
- Verschlüsselte E-Mails können keine Bcc-Empfänger haben.

### Wenn es fehlschlägt

- „Nicht gesendet: lässt sich nicht für alle verschlüsseln“ mit „Für <Adressen> gibt es kein Zertifikat zum Verschlüsseln.“: Der Hinweis bietet **Signiert senden, nicht verschlüsselt** an.
- „Dieses Konto hat kein gültiges Zertifikat zum Signieren.“
- „OpenSSL ist auf diesem Server nicht verfügbar, daher wurde die Nachricht weder signiert noch gesendet.“
- „Die Nachricht konnte nicht signiert werden und wurde daher nicht gesendet.“ oder „Die Nachricht konnte nicht verschlüsselt werden und wurde daher nicht gesendet.“
- Beim Installieren einer Datei, in Rot im Dialog: „Das Passwort öffnet diese Datei nicht.“, „Das ist keine .p12- oder .pfx-Datei.“, „Die Datei enthält keinen privaten Schlüssel zu ihrem Zertifikat.“, „Die Datei ist größer als 64 kB.“, „Dieses Zertifikat ist abgelaufen.“, „Das Zertifikat nennt die Adresse dieses Kontos nicht.“, „Dieses Zertifikat ist bereits installiert.“
- „Dieses Zertifikat hat die Administration installiert; nur sie entfernt es.“
