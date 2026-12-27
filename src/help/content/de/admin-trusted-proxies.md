---
id: admin-trusted-proxies
section: admin
title-admin: Vertrauenswürdige Proxys: die echte Adresse der Besucher
search: X-Forwarded-For, X-Real-IP, echte IP, Client-IP, Forwarded-Header, falsche IP, gleiche IP für alle, Nginx Proxy Manager, Traefik, Caddy, Cloudflare, Load Balancer, Subnetz, Docker-Gateway
---

## user

Diese Einstellung ist für die Administration. Frage dort nach.

## admin

Verwaltung › Sicherheit › Prüfungen › **Vertrauenswürdige Proxys**. Ein Reverse-Proxy vor UniHub reicht die Adresse der Besucher weiter. UniHub glaubt das nur den Proxys, denen hier vertraut wird; bei allen anderen könnten Besucher ihre Adresse selbst wählen.

1. Lies die Zeile „UniHub sieht dich als <Adresse>“. Darunter steht, wie die Anfrage ankam: „Anfragen erreichen UniHub von <Proxy>; von dort wurde <Adresse> als Besucher weitergegeben.“ oder „Die Verbindung kam von <Adresse> und hat keine andere Adresse weitergegeben.“
2. Ist <Proxy> dein eigener Reverse-Proxy, wähle **<Proxy> vertrauen**. Für andere Werte wähle **Ändern…** und trage **Adressen und Bereiche** ein, je einen Eintrag pro Zeile.

![Unter „Vertrauenswürdige Proxys“ steht rechts neben der Erklärung zum Weg der Anfrage die Schaltfläche „172.20.0.8 vertrauen“.](img:admin-trusted-proxies-trust)

3. Prüfe die Vorschau: „UniHub würde dich dann als <Adresse> sehen.“
4. Gib **Dein Passwort** ein und wähle **Speichern**.

Der Hinweis lautet „Vertrauenswürdige Proxys gespeichert“ mit „UniHub sieht dich als <Adresse>.“

### So funktioniert es

- Die Änderung gilt sofort, ohne Neustart. Niemand wird dadurch ausgesperrt.
- **Aus der Installation** zeigt `TRUSTED_PROXY_CIDRS` aus Compose oder dem TrueNAS-Formular. Ein Wert unter **Hier gespeichert** tritt sofort an seine Stelle.
- Nach dem Speichern bewirkt ein geändertes `TRUSTED_PROXY_CIDRS` nichts, bis du **Wert der Installation verwenden** wählst.
- Auch mit einem gespeicherten Wert bleibt der Nginx des Images, auf Loopback, vertrauenswürdig.
- Solange dem äußeren Proxy nicht vertraut wird, ist jede Adresse in den Listen unter Sicherheit die des Proxys, und die Netzwerkprüfungen sagen nichts aus.

### Grenzen

- Jede Zeile ist eine Adresse oder ein Bereich, bei IPv4 höchstens /8 breit, bei IPv6 höchstens /32.
- Vertraue nur deinen eigenen Reverse-Proxys.

### Wenn es fehlschlägt

- „Reverse-Proxy prüfen“ unter Sicherheit › Prüfen oder die Auffälligkeit „Jede Anmeldung kommt von einer Adresse“: Noch wird keinem Proxy vertraut. Folge den Schritten oben.
