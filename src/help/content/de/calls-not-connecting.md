---
id: calls-not-connecting
section: chat
title-user: Herausfinden, warum ein Anruf nicht zustande kommt oder nicht klingelt
search: Anruf fehlgeschlagen, Anruf bricht ab, abgebrochen, getrennt, kein Ton, höre nichts, stumm, klingelt nie, hängt bei Wird angerufen, Verbindung wird wiederhergestellt, ausgegraut, Firewall, VPN, WLAN, mobile Daten, WebSocket, Mikrofon blockiert, Echo, schlechter Ton, Ton weg
---

## user

Wenn ein Anruf endet, nennt der Anrufbildschirm den Grund. Suche den Satz hier.

**Er kam nicht zustande**

- **Der Anruf konnte nicht über UniHub laufen: Der Reverse-Proxy …**: Zeige deiner Administration die Meldung. Bis dahin kommt ein Anruf mit einer einzelnen Person nur zustande, wenn beide Geräte im selben Netzwerk sind. Gruppenanrufe kommen gar nicht zustande.
- **Dieser Browser kann keine Anrufe zwischen Netzwerken übertragen.**: Das ist Firefox auf Android oder Safari vor Version 26. Nimm die UniHub-App oder einen anderen Browser. Geht es in der Meldung um den Browser der anderen Person, sage ihr, dass sie wechseln soll.
- **Die Verbindung ging verloren und kam nicht zurück.**: Rufe noch einmal an.

**Es hat nicht geklingelt, oder niemand hat angenommen**

- In einem Browser klingelt ein Anruf nur, solange UniHub dort geöffnet ist. Ist es geschlossen, bekommst du danach einen verpassten Anruf. Ein Android-Telefon kann auch klingeln, wenn die App geschlossen ist: Lies [Anrufe auf deinem Android-Telefon bekommen](help:calls-android).
- **… hat nicht angenommen.**: Es hat 45 Sekunden lang geklingelt. Die Person sieht im Chat **Verpasster Anruf** und bekommt eine Benachrichtigung.

**Der Telefonhörer ist grau**

Tippe darauf. Ein kleines Feld nennt den Grund, zum Beispiel **Deine Administration hat Anrufe ausgeschaltet.** oder **Entsperre Chat, um anzurufen.**

![Unter dem grauen Telefonhörer ein kleines Feld mit Schloss: Deine Administration hat Anrufe ausgeschaltet.](img:calls-not-connecting-grey)

### Wenn es nicht klappt

- **Für Ton tippen** auf dem Anrufbildschirm: Dein Browser hat den Ton blockiert. Tippe darauf.
- **UniHub überträgt gerade zu viele Anrufe.** kommt immer wieder: Sage es deiner Administration.

Verwandt: [Jemanden anrufen](help:calls-call) · [Anrufe auf deinem Android-Telefon bekommen](help:calls-android) · [Einen Gruppenanruf beginnen oder ihm beitreten](help:calls-group)
