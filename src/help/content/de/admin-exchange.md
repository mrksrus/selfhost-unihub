---
id: admin-exchange
section: admin
title-admin: Exchange auf eigenem Server
search: On-Premises, on-prem, lokaler Exchange, eigener Exchange, Outlook Web Access, OWA, Exchange Web Services, interner E-Mail-Server, private IP, selbstsigniert, eigene CA, Firmen-CA, Stammzertifikat, Zertifikatsfehler, Active Directory
---

## user

Lässt sich das Exchange-Postfach deiner Organisation nicht verbinden, frage deine Administration.

## admin

Für Exchange auf eigenem Server ist in UniHub nichts einzurichten. Jede Person verbindet ihr Postfach selbst: [E-Mail-Konten: Hinzufügen, Modi und Anmeldung](help:mail-add-account). In zwei Fällen braucht die Umgebung einen Wert, und der Exchange-Server muss EWS anbieten.

**In der Umgebung von UniHub**

- Der Server hat eine private Adresse: Trage seinen Hostnamen in `TRUSTED_MAIL_HOSTS` in der YAML-Datei von Compose ein; in der `.env` allein wirkt er nicht.
- Sein Zertifikat stammt von der eigenen Zertifizierungsstelle deiner Organisation: Hänge eine PEM-Datei in den Container ein und lasse `NODE_EXTRA_CA_CERTS` darauf zeigen.

Erstelle den Container danach neu (`docker compose up -d`). Ein bloßer Neustart des Containers übernimmt einen geänderten Wert nicht.

**Auf dem Exchange-Server**

- EWS unter `/EWS/Exchange.asmx`, über HTTPS.
- Basic- oder Windows-Authentifizierung (NTLM).
- EWS ist für das Postfach erlaubt. Die Anfragen von UniHub tragen den User-Agent `UniHub/<Version>`.

### Grenzen

- Bei Kalendern gibt es kein „Diesem Zertifikat vertrauen“ für ein einzelnes Konto. Nur `NODE_EXTRA_CA_CERTS` lässt ein Zertifikat deiner eigenen Zertifizierungsstelle gelten.
- Microsoft 365 wird anders eingerichtet: [Microsoft-365-Anmeldung für Postfächer](help:admin-microsoft-365).
