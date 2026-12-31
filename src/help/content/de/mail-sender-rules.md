---
id: mail-sender-rules
section: mail
title-user: E-Mails eines Absenders in einen Ordner sortieren
title-admin: Absenderregeln
search: Filter, filtern, automatisch, von selbst, Newsletter, Posteingang ordnen, Regel funktioniert nicht, Regel läuft nicht, wird nicht angewendet, Absender blockieren, Whitelist, Sieve
---

## user

Eine Regel verschiebt E-Mails nur, wenn du auf **Jetzt sortieren** tippst. Neue E-Mails bleiben im **Posteingang**, bis du wieder auf **Jetzt sortieren** tippst.

1. Öffne **Einstellungen** und wähle **E-Mail und Regeln**.
2. Tippe unter **Regeln** neben **Absenderregeln** auf **Regeln öffnen**.
3. Tippe neben **Deine Regeln** auf **Regel hinzufügen…**.
4. Gib unter **Absender oder Domain** eine Adresse ein, oder eine Domain wie example.org für alle Adressen dort.
5. Wähle den Ordner unter **Verschieben nach** und tippe auf **Speichern**.
6. Tippe neben **Posteingang sortieren** auf **Jetzt sortieren**.

Der Hinweis **Posteingang sortiert** nennt, wie viele E-Mails verschoben wurden.

Schneller geht es bei jemandem, der oft schreibt: Tippe unter **Häufige Absender** oder **Häufige Domains** neben dem Namen auf **Regel hinzufügen**.

**Deine Regeln** zeigt jede Regel, auch pausierte und solche für ein einzelnes Konto. Um eine Regel zu pausieren, tippe auf **Regel bearbeiten** und schalte **Aktiv** aus. **Regel löschen** entfernt sie.

### Wenn es nicht klappt

- **Teil des Posteingangs sortiert**: Tippe auf **Weiter sortieren**, bis der Hinweis **Posteingang sortiert** meldet.
- **Dieser Ordner braucht eine Regel für sein eigenes E-Mail-Konto**: Wähle dieses Konto unter **Für**.
- **Für diesen Absender gibt es schon eine Regel**: Tippe unter **Deine Regeln** daneben auf **Regel bearbeiten**.
- Zwei Regeln passen auf dieselbe E-Mail: Eine Regel für ein einzelnes Konto geht einer Regel für **Alle Konten** vor. Sonst gewinnt die Regel für den Absender vor der Regel für seine Domain, egal was unter **Priorität** steht.

Verwandt: [E-Mail-Ordner erstellen, umbenennen und löschen](help:mail-folders) · [Eine E-Mail verschieben, archivieren oder löschen](help:mail-move-delete)

## admin

Einstellungen › E-Mail und Regeln › Regeln › **Absenderregeln** › **Regeln öffnen** öffnet die Unterseite **E-Mail-Regeln**.

### So funktioniert es

- Regeln wendet nur **Jetzt sortieren** an, auf Nachrichten, die in diesem Moment im Posteingang liegen, höchstens 5000 je Klick. Kein Code wendet eine Regel beim Abrufen von E-Mails an.
- Zwei Arten: Domain (jede Adresse genau dieser Domain, keine Subdomains) und E-Mail (eine Adresse). Die einzige Aktion ist das Verschieben in einen Ordner.
- **Deine Regeln** zeigt jede Regel der Person. **Regel hinzufügen…** nimmt jede Adresse und jede Domain; **Häufige Domains** und **Häufige Absender** schlagen die je 20 häufigsten vor.
- Eine Regel je Absender oder Domain und Konto: Eine zweite wird abgelehnt. Zwei, die es schon vorher gab, bleiben, und jede lässt sich löschen.
- **Für** beschränkt eine Regel auf ein Konto oder lässt sie bei **Alle Konten**. Eine Regel, die nicht **Aktiv** ist, wird ignoriert. Eine Regel, deren Ordner das Konto der Nachricht nicht annimmt, wird übersprungen.
- Bei einem Konto im Abgleich-Modus reiht **Jetzt sortieren** für jeden Treffer ein Verschieben auf dem Server ein. Eine Nachricht, deren Ordner nicht auf dem Server dieses Kontos liegt, bleibt und zählt als übersprungen. Eine Regel nach **Gelöscht** nutzt wie **Löschen** den Ordner, den der Server selbst für gelöschte E-Mails hat.
- Wird ein Ordner gelöscht, zeigen seine Regeln wieder auf den Posteingang.

### Welche Regel gewinnt

Im Dialog steht „Wenn sich Regeln überschneiden, gewinnt die kleinere Zahl.“ Das gilt nur zwischen Regeln mit gleichem Geltungsbereich und gleicher Art. Die Reihenfolge ist:

1. Eine Regel für dieses Konto schlägt eine Regel für **Alle Konten**.
2. Eine E-Mail-Regel schlägt eine Domain-Regel.
3. Die kleinere Zahl bei **Priorität** (Standard 100).
4. Die ältere Regel.

### Wenn es fehlschlägt

- Der Hinweis nach **Jetzt sortieren** zählt: „<verschoben> von <geprüft> E-Mails im Posteingang verschoben.“, „<n> werden auch auf dem E-Mail-Server verschoben.“ und „<n> übersprungen, weil sie sich inzwischen geändert haben oder der Ordner nicht auf diesem Server ist.“
- „Dieser Ordner braucht eine Regel für sein eigenes E-Mail-Konto“: ein Ordner eines Kontos, während **Für** auf **Alle Konten** steht.
- „Noch nichts. Absender erscheinen hier, sobald E-Mails abgeglichen sind.“: Die Listen sind leer, bis E-Mails da sind.
- „Gib eine E-Mail-Adresse oder eine Domain ein.“ und „Für diesen Absender gibt es schon eine Regel.“
- „Regeln konnten nicht geladen werden“, „Regel konnte nicht gespeichert werden“, „Regel konnte nicht gelöscht werden“, „Posteingang konnte nicht sortiert werden“, „Absender konnten nicht geladen werden“.
