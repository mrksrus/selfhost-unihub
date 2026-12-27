---
id: admin-microsoft-365
section: admin
title-admin: Microsoft-365-Anmeldung für Postfächer
search: O365, Azure, Azure AD, Entra ID, OAuth, moderne Authentifizierung, Microsoft-Login, Callback-URL, Antwort-URL, API-Berechtigungen, Scopes, SMTP AUTH deaktiviert, Hotmail, Weiterleitung stimmt nicht
---

## user

Ist **Microsoft 365 (mit Microsoft anmelden)** noch nicht eingerichtet, frage deine Administration.

## admin

Personen verbinden ein Microsoft-365-Postfach samt Kalender, indem sie sich bei Microsoft anmelden. Dafür braucht UniHub eine App-Registrierung im Microsoft Entra Admin Center deiner Organisation.

**Zuerst in UniHub**

1. Öffne UniHub unter der HTTPS-Adresse, die alle verwenden, einer Adresse aus `ALLOWED_ORIGINS`.
2. Verwaltung › Servereinstellungen › E-Mail-Anbieter › Microsoft 365 › **Einrichten** (später **Öffnen**). Werden mehrere Adressen angeboten, wähle eine unter **Adresse von UniHub**.
3. Wähle unter **Weiterleitungsadresse** die Schaltfläche **Kopieren**.

**Bei Microsoft**

1. Melde dich im Entra Admin Center als Cloudanwendungsadministrator, Anwendungsadministrator oder Globaler Administrator an.
2. Erstelle unter App-Registrierungen eine neue Registrierung. Füge die Plattform **Web** mit der kopierten Adresse als Umleitungs-URI hinzu.
3. Erstelle einen geheimen Clientschlüssel (höchstens 24 Monate) und kopiere sofort seinen **Wert**: Microsoft zeigt ihn nur einmal.
4. Füge die delegierten Berechtigungen hinzu. Microsoft Graph: `offline_access`, `openid`, `profile`, `Calendars.ReadWrite`, `Calendars.ReadWrite.Shared`. Office 365 Exchange Online: `IMAP.AccessAsUser.All`, `SMTP.Send`. Erteile dann die Administratorzustimmung.
5. Hake im Microsoft 365 Admin Center für jedes Postfach **IMAP** und **Authentifiziertes SMTP** an. Die Sicherheitsstandards können SMTP AUTH blockieren.

**Zurück in UniHub**

1. Fülle **Anwendungs-ID (Client)** und **Verzeichnis-ID (Mandant)** aus, beide aus der Übersicht der Registrierung, dazu **Geheimer Clientschlüssel** und sein Datum unter **Schlüssel läuft ab am**.
2. Stelle **Wer sich anmelden darf** so ein wie „Unterstützte Kontotypen“ der Registrierung.

![Wer sich anmelden darf mit offener Liste: Nur diese Organisation, Jede Organisation sowie Jede Organisation und private Microsoft-Konten.](img:admin-microsoft-365-who)

3. Wähle **Speichern…**, gib **Dein Passwort** ein und wähle **Registrierung speichern**.
4. Wähle **Test**. Er belegt Client-ID, Clientschlüssel und Mandanten-ID. Die Weiterleitungsadresse belegt erst die erste Anmeldung.

Spätere Änderungen: [Microsoft 365: Clientschlüssel, Test und Entfernen](help:admin-microsoft-365-secret).

### Grenzen

- Auf der Seite steht: „Experimentell: Diese Verbindung wurde noch nicht mit einer echten Microsoft-Organisation getestet.“
- Nicht unterstützt: private outlook.com-Konten (die Wahl **Jede Organisation und private Microsoft-Konten** unter **Wer sich anmelden darf** lässt sie zu, ungetestet), freigegebene Postfächer, nationale Clouds, ein Zertifikat anstelle eines Clientschlüssels.

### Wenn es fehlschlägt

- „Microsoft schickt Personen nur an eine HTTPS-Adresse zurück. …“: UniHub wurde nicht wie im ersten Schritt geöffnet. Bis dahin lässt sich nichts speichern.
- `AADSTS50011` bei Microsoft: Der Umleitungs-URI bei Microsoft ist nicht genau die **Weiterleitungsadresse**.
- `AADSTS50194`, `AADSTS50020`, `AADSTS700016` oder „Need admin approval“ bei Microsoft: siehe „Messages and what they mean“ in docs/MICROSOFT_365_SETUP.md. Die Seite verlinkt das Dokument als **Die Schritte bei Microsoft**.
