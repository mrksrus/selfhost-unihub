---
id: admin-server-settings
section: admin
title-admin: Servereinstellungen, Speicher und die Umgebung
search: Konfiguration, Setup, Optionen, Speicherplatz, Speicherverbrauch, Plattenplatz, wer belegt Speicher, Speicherlimit, Postfachgröße, rebooten, env-Datei, Umgebungsvariablen, Variablen, verwaiste Dateien, übrig gebliebene Dateien, kurzer Schlüssel, schwaches Geheimnis, Post-Quanten, PQ
---

## user

Einstellungen, die für alle gelten, ändert nur die Administration. Frage dort nach.

## admin

Verwaltung › Servereinstellungen. Die Abschnitte der Reihe nach:

- **Registrierungen**: [Registrierungen und Freigabe](help:admin-sign-ups)
- **Sprache**: [Sprachen und die Standardsprache](help:account-language)
- **E-Mail-Anbieter**: [Microsoft-365-Anmeldung für Postfächer](help:admin-microsoft-365), [Google-Anmeldung für Postfächer](help:admin-google-sign-in)
- **E-Mails von UniHub**: [E-Mail-Versand: die E-Mails, die UniHub selbst sendet](help:admin-server-mail)
- **E-Mail-Sicherheit**: [S/MIME-Zertifikate und vertrauenswürdige Aussteller](help:mail-smime-certificates)
- **Anrufe**: [Anrufe: was Server und Reverse-Proxy brauchen](help:admin-calls)
- **Chat-Verschlüsselung** (sobald jemand Chat eingerichtet hat), **Speicher**, **Speicher pro Person** und **Geheimnisse der Installation**: siehe unten

### So funktioniert es

- **Chat-Verschlüsselung** zeigt, wie viele Personen schon auf eine Verschlüsselung umgestiegen sind, die auch Quantencomputern standhält. Einen Schalter gibt es nicht: Jede Person gibt auf einem ihrer Geräte ihre Chat-Passphrase ein, und der Abschnitt führt auf, wer das noch nicht getan hat. Sobald alle fertig sind, erstelle ein neues Backup und entferne die alten.
- **Speicher** zeigt die Gesamtmenge, dann je eine Zeile für E-Mail-Anhänge, das Archiv der Roh-E-Mails, Aufnahmen, erzeugte Exporte und Chat-Dateien. Die Ordner werden bei jedem Öffnen der Seite neu durchsucht. Ein Kontingent gibt es nicht.
- **Speicher pro Person** führt jede Person mit Größe, Anteil und Zahl der Dateien auf. „(inaktiv)“ kennzeichnet eine deaktivierte Person. „(hat kein Konto mehr)“ kennzeichnet Dateien einer gelöschten Person, die sich nicht entfernen ließen; im App-Protokoll steht dann „Files of a deleted user remain on disk“.
- **Geheimnisse der Installation**: UniHub prüft nur, ob `JWT_SECRET` und `ENCRYPTION_KEY` mindestens 32 Zeichen haben. Eine Änderung von `ENCRYPTION_KEY` will geplant sein, denn die gespeicherten Anmeldungen der E-Mail- und Kalenderkonten hängen daran.
- Nichts auf der Seite braucht einen Neustart.
- Was die Umgebung festlegt (Compose-`.env` oder die YAML-Datei, oder das TrueNAS-Formular), kann die Seite nicht ändern: `ALLOWED_ORIGINS`, `TRUSTED_PROXY_CIDRS`, `TRUSTED_MAIL_HOSTS`, `JWT_SECRET`, `ENCRYPTION_KEY`, `INSTANCE_BACKUP_*`, `LOG_LEVEL`, `NODE_EXTRA_CA_CERTS`.
- Ein Wert der Umgebung gilt erst, wenn der Container neu erstellt wird (`docker compose up -d`). Ein bloßer Neustart des Containers übernimmt einen geänderten Wert nicht.

### Wenn es fehlschlägt

- In Rot in einer Zeile von **Speicher**: „Der Speicherordner existiert noch nicht.“
- „Die Speicherübersicht ist nicht verfügbar.“: Der Suchlauf ist fehlgeschlagen.
- „<Name>: zu kurz“: Dieses Geheimnis hat weniger als 32 Zeichen. Eine neue Installation lehnt einen solchen Schlüssel ab. Eine Änderung kann gespeicherte Passwörter oder alte Backups unlesbar machen; lies zuerst die Upgrade-Hinweise zu 0.40.11.
- Der Container bricht beim Start mit „Configuration refused:“ und einer Liste ab: Ein Wert der Umgebung ist ungültig.
