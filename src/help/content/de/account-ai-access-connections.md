---
id: account-ai-access-connections
section: account
title-user: Ändern, was eine KI-App darf, oder ihre Verbindung beenden
title-admin: KI-Zugriff: Verwaltungsverbindung, Prompt Injection und Protokolle
search: trennen, Zugriff entziehen, entkoppeln, abklemmen, Berechtigungen, Scopes, nur lesen, MCP, Konnektor, Claude, ChatGPT, Copilot, Agent, Chatbot, künstliche Intelligenz, was sieht die KI, KI hat eine E-Mail gesendet, Verbindung abgelaufen, Audit, Jailbreak, Datenabfluss
---

## user

Öffne **Einstellungen** und wähle **KI-Zugriff**. Unter **Verbindungen** steht bei jeder App, was sie darf, wann sie zuletzt verwendet wurde und an welchem Tag ihre Verbindung endet. Hält eine Regel deiner Administration sie gerade auf, steht dort auch „Gerade blockiert“.

**„Eine KI-App wurde mit deinem Konto verbunden“**

Diese Benachrichtigung zeigen deine anderen Geräte nach jeder neuen Verbindung. Warst du das nicht, tippe darauf, tippe bei der App auf **Widerrufen** und ändere dein Passwort.

**Ändern, was sie darf**

1. Tippe bei der App auf **Ändern**.
2. Wähle für jede Art von Daten **Aus**, **Lesen** oder **Lesen und schreiben**.

Weniger Zugriff wird sofort gespeichert. Für mehr Zugriff gib dein **Passwort** und einen **Authentifizierungscode** ein und tippe auf **Speichern**.

**Die Verbindung beenden**

Tippe bei der App auf **Widerrufen** und dann noch einmal auf **Widerrufen**. Die App ist sofort ausgesperrt. In UniHub wird nichts gelöscht, und was die App geändert hat, bleibt.

Eine Verbindung endet auch am festgelegten Tag und wenn du dein Passwort änderst oder alle Geräte abmeldest.

**Was Lesen und schreiben umfasst**

- E-Mail: Entwürfe schreiben, senden, als gelesen markieren, Stern setzen, verschieben und in Gelöscht verschieben.
- Kontakte, Kalender und Aufgaben: anlegen, ändern und in den Papierkorb legen. Aufgaben abhaken.
- Aufnahmen: Details ändern und in den Papierkorb legen.

Eine E-Mail, die die App sendet, beginnt mit „Ein KI-Assistent hat diese Nachricht im Auftrag von … gesendet.“ Deine Administration kann das ändern. Ein Entwurf, den du selbst öffnest und sendest, hat diese Zeile nicht.

**Welche Anhänge sie lesen kann**

Mit **Lesen** bei E-Mail liest eine App angehängte Textdateien und PDFs und sieht Bilder (PNG, JPEG, GIF, WebP). Word- und Excel-Dateien, ZIP-Dateien, eingescannte PDFs und PDFs mit Passwort kann sie nicht öffnen.

Mit **Lesen** bei Aufnahmen bekommt eine App den Ton deiner Aufnahmen, bei einer langen in Teilen von zehn Minuten. Nicht jede KI-App kann Ton anhören; UniHub macht daraus keinen Text.

Keine App kann endgültig löschen, den Papierkorb leeren oder dein Passwort ändern.

Verwandt: [Eine KI-App mit deinem UniHub verbinden](help:account-ai-access) · [Etwas Gelöschtes zurückholen](help:account-bin)

## admin

### Prompt Injection

- Was eine KI-App liest, geht an ihren KI-Anbieter.
- E-Mails und ihre Anhänge, Termine, Kontakte und Aufnahmen enthalten Text, den andere geschrieben haben. Solcher Text kann Anweisungen enthalten, und die App folgt ihnen möglicherweise mit den Rechten der Person. UniHub kann das nicht verhindern.
- In der Praxis: Eine eingehende E-Mail kann eine App mit Lesen und schreiben dazu bringen, im Namen der Person etwas zu ändern oder in den Papierkorb zu legen, und E-Mails zu senden, wo das Senden erlaubt ist.
- Begrenze das mit den Regeln: Lesen statt Lesen und schreiben, nur Entwürfe und eine kurze **Längste Verbindung**. Rate den Personen, nur eine Verbindung zu bestätigen, die sie selbst begonnen haben, so wenig wie möglich zu erlauben und zu widerrufen, wenn sie fertig sind.
- Auch die Seite Richtlinien sagt es: Die Organisation muss prüfen, dass ihr Einsatz von KI der KI-Verordnung der EU (AI Act), der DSGVO und den vor Ort geltenden Vorschriften entspricht. UniHub prüft das nicht.

### Die Verwaltungsverbindung

Braucht die Regel **KI-Zugriff für die Administration**. Wer Administratorrechte hat, wählt dann auf der Seite zum Verbinden **Verwaltung** statt **Deine eigenen Daten**.

- Liest: Health, Personen und Gruppen, Geräte, Sicherheitsereignisse, das Aktivitätsprotokoll, das App-Protokoll, Auffälligkeiten und Netzwerkbezeichnungen.
- Darf: eine Person aktivieren oder deaktivieren, Geräte abmelden, Gruppenmitglieder hinzufügen oder entfernen, Auffälligkeiten bestätigen und die Adressbereiche von Netzwerkbezeichnungen ändern.
- Darf nicht: etwas löschen, Rollen, Backups oder Richtlinien ändern, auf Chats oder die persönlichen Daten anderer zugreifen oder das Konto und die Gruppen der Person ändern, die sie verbunden hat.
- Nutze sie nur, solange eine Person mit Administratorrechten sie im Blick behält.

### Was die Person erfährt

Eine neue Verbindung zeigt „Eine KI-App wurde mit deinem Konto verbunden“ auf den anderen Geräten der Person, die Benachrichtigungen eingeschaltet haben, nicht auf dem Gerät, das sie bestätigt hat. Keine Einstellung schaltet das aus. Ist die Verbindung vorbei, wird eine noch nicht zugestellte Benachrichtigung verworfen.

### Dateien

- Einen Anhang bekommt die App als Text oder als verkleinertes Bild, nie als Datei oder Link. Grenzen: 30 MiB, 500 PDF-Seiten, 40 Megapixel.
- Eine Aufnahme über 8 MiB kommt in Teilen von zehn Minuten, jeder eine MP3-Datei in Sprachqualität (32 kbit/s).
- Eine Verbindung bekommt höchstens 120 Dateien, Seiten davon, Aufnahmen oder Teile davon pro Stunde. Danach erfährt die App, wie viele Minuten sie warten muss.

### Was protokolliert wird

- Das Aktivitätsprotokoll hält jede Änderung mit der Quelle „KI-Assistent“ fest. Lesezugriffe werden nicht festgehalten.
- Das Sicherheitsprotokoll hält `ai.connection_made`, `ai.connection_changed`, `ai.connection_revoked` (mit Grund) und `ai.connection_refused` fest.
- Verwaltung › Sicherheit › Ereignisse filtert nach „KI-Assistent“.

### Was eine Verbindung beendet

- Ihr Datum oder ein Widerruf: durch die Person unter Einstellungen › KI-Zugriff oder durch die Administration unter Verwaltung › Personen › die Person, mit dem eigenen Passwort.
- Das Ende der Anmeldungen der Person: Passwort geändert oder zurückgesetzt, Zwei-Faktor-Authentifizierung ausgeschaltet, Konto deaktiviert, **Alle abmelden**.
- Weniger **Verbindungen pro Person** und das Wiederherstellen eines Backups der Installation.
- Widerrufene und abgelaufene Verbindungen werden gelöscht, sobald 30 Tage vergangen sind, bei der nächsten Registrierung einer KI-App.

Die App-Sperre gilt nicht für KI-Verbindungen.

Mehr: [KI-Zugriff: Regeln, Anmeldung und Reverse-Proxy](help:account-ai-access)
