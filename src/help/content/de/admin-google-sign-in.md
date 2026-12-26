---
id: admin-google-sign-in
section: admin
title-admin: Google-Anmeldung für Postfächer
search: OAuth, Google-Login, Gmail-Login, Zugangsdaten, Client-ID, Clientschlüssel, Client Secret, Redirect-URI, Rücksprungadresse, Callback-URL, Google Cloud Console, Zustimmungsbildschirm, nicht verifizierte App, Workspace, G Suite, Gmail, redirect_uri_mismatch, org_internal, access_denied, Scopes, App veröffentlichen
---

## user

Ist **Gmail (mit Google anmelden)** noch nicht eingerichtet, frage deine Administration.

## admin

Personen verbinden ein Gmail- oder Google-Workspace-Postfach samt Kalendern, indem sie sich bei Google anmelden. Dafür braucht UniHub einen eigenen OAuth-Client bei Google.

**Zuerst in UniHub**

1. Öffne UniHub unter der HTTPS-Adresse, die alle verwenden, einem Domainnamen aus `ALLOWED_ORIGINS`.
2. Verwaltung › Servereinstellungen › E-Mail-Anbieter › Google › **Einrichten** (später **Öffnen**). Werden mehrere Adressen angeboten, wähle eine unter **Adresse von UniHub**.
3. Wähle unter **Weiterleitungsadresse** die Schaltfläche **Kopieren**.

**Bei Google**

1. Lege ein Projekt und darin eine App auf der Google Auth Platform an. Wähle **Intern**, wenn alle Konten zu deiner Workspace-Organisation gehören, sonst **Extern**. Bei Extern, in Produktion, können sich höchstens 100 Personen verbinden, und jede sieht einmal „Google hat diese App nicht überprüft“.
2. Erstelle einen Client vom Typ **Webanwendung** und trage die kopierte Adresse als autorisierten Weiterleitungs-URI ein. Sichere den Clientschlüssel jetzt: Google zeigt ihn nur einmal.
3. Aktiviere die **CalDAV API** und die **Google Calendar API**.
4. Wähle bei **Extern** die Option **App veröffentlichen** (In Produktion). Im Test beendet Google jede Anmeldung nach 7 Tagen. Reiche die App nicht zur Verifizierung ein.

**Zurück in UniHub**

1. Vergleiche die Zielgruppe bei Google mit **Wer sich verbinden kann**. Der Abschnitt erklärt nur; dort gibt es nichts auszuwählen. **Persönlich** lässt nur das Konto zu, das den Client angelegt hat.

![Auf der Google-Seite von UniHub erklärt der Abschnitt „Wer sich verbinden kann“ die vier Arten von Apps: Intern, Extern in Produktion, Persönlich und Extern im Test.](img:admin-google-sign-in-who)

2. Gib **Client-ID** (sie endet auf `.apps.googleusercontent.com`) und **Clientschlüssel** ein.
3. Wähle **Speichern…**, gib **Dein Passwort** ein und wähle **Registrierung speichern**.
4. Teste mit einem eigenen Postfach: E-Mail › E-Mail-Konto hinzufügen › **Gmail (mit Google anmelden)**. Für Google gibt es keine Test-Schaltfläche.

### So funktioniert es

- Scopes: `openid`, `email`, `https://mail.google.com/`, `https://www.googleapis.com/auth/calendar`, mit Offline-Zugriff. Ein Refresh-Token je Postfach dient IMAP, SMTP, CalDAV und der Calendar API. Es geht an keinen anderen Host.
- Google ruft UniHub nie auf; das tut nur der Browser der Person. Ein Server, der nur im eigenen Netz erreichbar ist, funktioniert, solange er unter einem HTTPS-Domainnamen geöffnet wird.
- UniHub speichert den Clientschlüssel verschlüsselt und zeigt ihn nie wieder an. Lasse das Feld leer, um ihn zu behalten.
- **Entfernen…** pausiert die verbundenen Postfächer; ihre E-Mails bleiben erhalten. Trägst du dieselbe Client-ID wieder ein, laufen sie weiter. Bei einer anderen Client-ID müssen sich alle für ihr Postfach erneut anmelden.
- Eine gespeicherte Registrierung ändern: **Öffnen**, bearbeiten, **Änderungen speichern…** und mit deinem Passwort bestätigen.

### Grenzen

- Öffne UniHub über HTTPS unter einem Domainnamen, der einen Punkt enthält. Unter einer IP-Adresse lässt sich die Registrierung nicht speichern. HTTP ist nur auf localhost zulässig.
- Google löscht einen Client, der sechs Monate unbenutzt ist. Ein verbundenes Postfach nutzt ihn stündlich.

### Wenn es fehlschlägt

- `redirect_uri_mismatch` auf Googles Seite: Der URI bei Google ist nicht genau die **Weiterleitungsadresse**.
- `org_internal` auf Googles Seite: Die Zielgruppe ist „Intern“, und die Person gehört nicht zur Organisation.
- `access_denied` auf Googles Seite: Die App ist „Extern“ und im Test.
- „Google lehnt die Client-ID oder den Clientschlüssel ab. Gib beides erneut ein; verbundene Postfächer warten und laufen von selbst weiter.“: Gib beides neu ein und speichere mit deinem Passwort.
- „Die Google-Administration deiner Organisation muss UniHub zuerst erlauben.“: Die Workspace-Administration muss den Client erlauben.
- „Google hat IMAP für dieses Postfach abgelehnt. In einer Organisation muss IMAP dafür erlaubt sein.“: Prüfe in Workspace den IMAP-Zugriff des Postfachs.
- „Die Anmeldung kam nicht in dem Browser zurück, in dem sie gestartet wurde.“: Beginne neu und schließe sie im selben Browser ab.
- „Die gespeicherte Adresse, <origin>, gehört nicht mehr zu diesem Server.“: Prüfe `ALLOWED_ORIGINS`. Speichere die neue Adresse in UniHub und ändere den Weiterleitungs-URI bei Google.
