---
id: admin-calls
section: admin
title-admin: Anrufe: was Server und Reverse-Proxy brauchen
search: Websocket-Unterstützung, NPM, STUN, Firewall, NAT, Anrufe blockiert, Bandbreite, WebRTC, SIP, Upgrade-Header, Portweiterleitung, Portfreigabe
---

## user

Für Anrufe musst du nichts einstellen. Kommt ein Anruf nicht zustande, lies [Herausfinden, warum ein Anruf nicht zustande kommt oder nicht klingelt](help:calls-not-connecting).

## admin

Für Anrufe ist in UniHub nichts zu konfigurieren, kein Port zu öffnen und kein TURN-Server nötig. Eines ist erforderlich: Der Reverse-Proxy leitet WebSockets für `/api/` weiter. Prüfe das unter Verwaltung › Servereinstellungen › **Anrufe**.

### Der Reverse-Proxy

- Nginx Proxy Manager: Schalte am Proxy-Host von UniHub **Websockets Support** ein.
- Nginx: `proxy_http_version 1.1;`, `proxy_set_header Upgrade $http_upgrade;`, `proxy_set_header Connection "upgrade";`.
- Caddy, Traefik und Cloudflare: nichts einzustellen.
- Der Server sendet alle 25 s einen Ping; ein Leerlauf-Timeout von einer Minute oder mehr genügt also.

### Die Prüfung

Verwaltung › Servereinstellungen › Anrufe zeigt „Anrufe zwischen Netzwerken:“ mit „funktionieren“, „wird geprüft…“, „vom Reverse-Proxy blockiert“ oder „Prüfung nicht möglich“, dazu den Link **Was der Reverse-Proxy braucht**. Die Prüfung läuft in deinem eigenen Browser, über denselben Proxy.

- Blockiert: Anrufe zwischen zwei Personen verbinden sich nur direkt, und Gruppenanrufe kommen gar nicht zustande. Deine Einstellungen zeigen außerdem den Streifen „Anrufe zwischen Netzwerken werden vom Reverse-Proxy blockiert“ mit **Öffnen**.
- Prüfung nicht möglich: Lade die Seite neu. Bleibt es dabei, prüfe, ob Chat für dich eingeschaltet ist.

### So funktioniert es

- Ein Anruf zwischen zwei Personen verbindet sich direkt (gleiches Netzwerk, VPN). Gelingt das nicht, läuft er über UniHub, über einen WebSocket: `GET /api/chat/calls/<id>/media`. Jeder Gruppenanruf läuft so.
- Der Ton wird auf den Geräten verschlüsselt, und der Server speichert keinen. Er sieht, wer wen wann wie lange angerufen hat, und Netzwerkadressen.
- Über UniHub: etwa 70 kbit/s je Gerät und Richtung. Ein Anruf mit 8 Personen braucht etwa 4 Mbit/s vom Upload des Servers.
- Grenze des Servers: 200 Sockets und 400 Streams gleichzeitig, etwa 7 volle Gruppenanrufe. Darüber sehen Anrufende „UniHub überträgt gerade zu viele Anrufe.“
- Das Relay (coturn) wurde in 0.36.0 entfernt. `TURN_`-Variablen bewirken nichts; schließe die Ports 3478 und 49160 bis 49200. Solange eine noch gesetzt ist, zeigt die Seite „Relay für Anrufe: entfernt“.

### Was du festlegen kannst

Verwaltung › Richtlinien › Chat › **Anrufe**. Der Text der Richtlinie nennt nur Anrufe zwischen zwei Personen. Die Richtlinie gilt aber auch, wenn jemand einen Gruppenanruf beginnt oder ihm beitritt. Schaltest du Anrufe aus, gilt das nur für neue Anrufe. Laufende Anrufe gehen weiter.

### Grenzen

- Ein einziger API-Prozess verwaltet die Sockets. Mehrere API-Replikate werden nicht unterstützt.
- Firefox auf Android und Safari vor 26 rufen nur direkt an und nehmen an Gruppenanrufen nicht teil.
