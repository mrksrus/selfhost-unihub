---
id: mail-smime-certificates
section: mail
title-admin: S/MIME-Zertifikate und vertrauenswürdige Aussteller
search: Massenimport, ausrollen, verteilen, Stammzertifikat, Firmenzertifikat, PKI, Aussteller unbekannt, digitale Signatur, Verschlüsselung
---

## user

Nur die Administration installiert Zertifikate für andere Personen und entscheidet, welche Aussteller gelten. Frage dort nach. Zu deinem eigenen Zertifikat lies [Eine E-Mail signieren oder auf dem Weg zum Empfänger schützen](help:mail-smime).

## admin

Verwaltung › Servereinstellungen › E-Mail-Sicherheit › **S/MIME-Zertifikate** › **Öffnen**. Nötig ist die Berechtigung `users.manage`; die E-Mail-Server und die Aussteller verlangen außerdem `server.settings`. Jede Änderung fragt nach deinem Passwort und schreibt einen Eintrag ins Sicherheitsprotokoll.

1. Trage unter **E-Mail-Server der Organisation** die Hostnamen ein, einen pro Zeile (höchstens 50), und wähle **Speichern…**.
2. Wähle unter **Zertifikate installieren** den Eintrag **Dateien wählen…** und nimm bis zu 50 .p12- oder .pfx-Dateien.
3. Gib das **Passwort für alle Dateien** ein.
4. Entscheide über **Neue Nachrichten auf diesen Konten standardmäßig signieren** (standardmäßig ein).
5. Hake **Auch abgelaufene Zertifikate installieren** an, um ältere verschlüsselte E-Mails zu öffnen. Sie signieren nie.
6. Wähle **Installieren…**. **Ergebnis** führt jede Datei auf; **Erneut versuchen…** nimmt eine Datei mit einem anderen Passwort.

### So funktioniert es

- Eine Datei wird nur dann von selbst installiert, wenn alle drei Bedingungen gelten: Das Zertifikat nennt den Anmeldenamen des Kontos, das Konto hat sich seit dem Hinzufügen oder Wiederherstellen an seinem Server angemeldet, und sein IMAP-Host steht in der Liste der Organisation.
- Jeder andere Treffer wartet unter **Adresse nicht bestätigt** auf **Für Ausgewählte installieren…**.
- **Installierte Zertifikate** führt sie auf; **Ausgewählte entfernen…** entfernt sie. Eine Person kann ein Zertifikat, das die Administration installiert hat, nicht entfernen.
- **Vertrauenswürdige Aussteller**: Eine Signatur gilt als bestätigt, wenn ein vertrauenswürdiger Aussteller für das Zertifikat des Absenders bürgt. Die öffentlichen Zertifizierungsstellen, die der Server schon kennt, brauchen keinen Eintrag. Füge die deiner Organisation oder eines Partners hinzu, höchstens 50 CA-Zertifikate.
- Ein unbekannter Aussteller installierter Zertifikate wird mit **Diesem Aussteller vertrauen…** angeboten.
- Der Server übernimmt die Zertifikate anderer Personen aus signierten E-Mails, wenn er dem Aussteller des Zertifikats vertraut. Damit verschlüsselt er E-Mails an diese Personen.

### Grenzen

- S/MIME ist experimentell: noch nicht mit Outlook, Thunderbird oder den Zertifikaten einer echten Organisation getestet.
- Ein Widerruf wird nicht geprüft.

### Wenn es fehlschlägt

- Eine Person sieht „Signiert, Absender nicht bestätigt“ mit „Dieser Server kennt den Aussteller nicht: <Aussteller>. Die Administration kann ihm unter Servereinstellungen, S/MIME-Zertifikate vertrauen.“: Füge das CA-Zertifikat des Ausstellers unter **Vertrauenswürdige Aussteller** hinzu.
- Eine Datei bleibt unter **Adresse nicht bestätigt**: Eine der drei Bedingungen oben gilt nicht.
