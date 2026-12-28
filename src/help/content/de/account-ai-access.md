---
id: account-ai-access
section: account
title-user: Eine KI-App mit deinem UniHub verbinden
title-admin: KI-Zugriff: Regeln, Anmeldung und Reverse-Proxy
search: KI-Assistent, Assistent verbinden, Model Context Protocol, Claude, ChatGPT, Copilot, Gemini, Agent, Chatbot, LLM, künstliche Intelligenz, Integration, Automatisierung, Plug-in, Erweiterung, KI meine E-Mails lesen lassen, Posteingang zusammenfassen, DSGVO, KI-Verordnung
---

## user

Dafür brauchst du die Zwei-Faktor-Authentifizierung für dein UniHub-Konto.

1. Öffne **Einstellungen** und wähle **KI-Zugriff**.
2. Tippe unter **KI-App verbinden** auf **Kopieren**.
3. Suche in den Einstellungen der KI-App die „Konnektoren“; manche Apps sagen „Connectors“, „Custom Connector“ oder „MCP-Server“. Füge einen neuen hinzu und trage die Adresse als URL ein.
4. Die KI-App öffnet die UniHub-Seite **KI-App verbinden**. Melde dich an, wenn UniHub danach fragt. Prüfe den Namen und die Adresse der App und mache nur weiter, wenn du das selbst begonnen hast.

**Was du erlaubst**

Mit **Lesen** gibt die App das, was sie liest, an das Unternehmen hinter ihr weiter. Bei **E-Mail** gehören die Anhänge dazu. Mit **Lesen und schreiben** ändert sie außerdem Einträge in deinem Namen. Sie sendet auch E-Mails in deinem Namen, außer deine Administration erlaubt nur Entwürfe. Versteckte Anweisungen in einer E-Mail können sie dazu bringen, ohne dass du es willst. Erlaube so wenig, wie sie braucht, und nur für kurze Zeit. Chat bleibt für sie geschlossen.

5. Wähle unter **Was sie darf** für jede Art von Daten **Aus**, **Lesen** oder **Lesen und schreiben**.

![„Was sie darf“ auf der Seite „KI-App verbinden“: „Aus“, „Lesen“ oder „Lesen und schreiben“ für E-Mail, Kontakte, Kalender und Aufgaben sowie Aufnahmen.](img:account-ai-access-levels)

6. Wähle unter **Wie lange**, wann die Verbindung endet.
7. Gib dein **Passwort** und einen **Authentifizierungscode** ein, den du noch nicht verwendet hast. Hake **Ich habe verstanden.** an und tippe auf **Verbinden**.

UniHub schickt dich zurück zur KI-App und führt sie jetzt unter **Verbindungen** auf.

### Wenn es nicht klappt

- Kein Eintrag **KI-Zugriff** in den **Einstellungen**: Deine Administration hat ihn dir nicht erlaubt.
- Nach der Anmeldung zeigt UniHub seine Startseite: Das Anmelden hat länger als zehn Minuten gedauert, oder du hast dich in einem anderen Tab angemeldet. Beginne in der KI-App neu.
- Die KI-App sieht ein Bild nicht, das im Text einer E-Mail steht: Sie bekommt nur die Dateien, die als Anhänge aufgeführt sind.

Verwandt: [Ändern, was eine KI-App darf, oder ihre Verbindung beenden](help:account-ai-access-connections) · [Die Zwei-Faktor-Authentifizierung einrichten](help:account-two-factor)

## admin

Verwaltung › Richtlinien › **KI-Zugriff**.

### Die Regeln

- **KI-Zugriff**: ein oder aus, nur für die ganze Installation. Braucht das eingeschaltete Aktivitätsprotokoll. Beim Einschalten fragt UniHub nach der Adresse, unter der KI-Apps UniHub erreichen, aus `ALLOWED_ORIGINS`. Ausschalten widerruft nichts; Aufrufe werden abgelehnt, solange er aus ist.
- **Was eine Verbindung höchstens darf**: Lesen (Standard) oder Lesen und schreiben. Die vier Zeilen darunter können das nur senken.
- **E-Mail für KI**, **Kontakte für KI**, **Kalender und Aufgaben für KI**, **Aufnahmen für KI**: Lesen und schreiben (Standard), Lesen oder Aus. Zu E-Mail gehören die Anhänge, auch bei Verbindungen von vor 0.50.0. Zu den Aufnahmen gehört der Ton.
- **Dürfen KI-Assistenten E-Mails und Einladungen senden?**: nur Entwürfe, mit dem Hinweis von UniHub (Standard) oder ohne Hinweis. Der Hinweis ist die erste Zeile „Ein KI-Assistent hat diese Nachricht im Auftrag von <Name> gesendet.“
- **KI-Zugriff für die Administration**: standardmäßig aus, nur für die ganze Installation.
- **Längste Verbindung**: 7, 30, 90 (Standard) oder 180 Tage.
- **Verbindungen pro Person**: 1, 2, 3 (Standard), 5 oder 10. Ein kleinerer Wert widerruft sofort die am längsten nicht verwendeten.

Eine Gruppe kann **Was eine Verbindung höchstens darf** und die vier Datenzeilen strenger machen, und es gilt die strengste Regel: Eine Gruppe, in der die vier Datenzeilen auf Aus stehen, hält ihre Mitglieder draußen. Die übrigen Regeln gelten nur für alle. Eine Änderung erreicht bestehende Verbindungen bei ihrem nächsten Aufruf.

### So funktioniert es

- Eine Person verbindet eine App mit ihrem Passwort und einem frischen Zwei-Faktor-Code. Chat ist nie erreichbar.
- Die Seite zum Verbinden funktioniert auch in einem Browser, dem die von dir verlangte App-Sperre fehlt. UniHub selbst verlangt die Sperre in diesem Browser weiterhin.
- UniHub ist sein eigener OAuth-2.1-Server: Dynamic Client Registration, PKCE S256, Access-Token für 1 Stunde, rotierende Refresh-Token.
- MCP ist nur `POST /api/mcp`, ohne Streams und ohne Sitzungen. Sitzungs-Cookies zählen dort nie.
- Der Reverse-Proxy muss `/.well-known/oauth-*` und `/api/mcp` durchlassen. Solange **KI-Zugriff** aus ist, antwortet `/.well-known/oauth-*` mit 404 und `/api/mcp` mit 401.

### Wenn es fehlschlägt

- „KI-Zugriff ist nicht verfügbar“: Die Regel **KI-Zugriff** ist aus, oder die Gruppen und Module der Person lassen nichts zum Verbinden übrig. Ist die Regel aus, erscheint Einstellungen › KI-Zugriff nur, solange noch eine Verbindung zum Widerrufen da ist.
- „Du hast keine freie KI-Verbindung“: Die Person hat so viele Verbindungen, wie **Verbindungen pro Person** erlaubt.
- Die Person meldet sich an und landet auf der Startseite: Die Anmeldung hat länger als zehn Minuten gedauert oder fand in einem anderen Tab statt. Sie beginnt in der KI-App neu.
- Eine KI-App erreicht die Seite zum Verbinden nie: Prüfe die beiden Pfade am Reverse-Proxy.

Mehr: [KI-Zugriff: Verwaltungsverbindung, Prompt Injection und Protokolle](help:account-ai-access-connections)
