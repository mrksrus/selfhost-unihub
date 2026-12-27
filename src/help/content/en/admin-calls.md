---
id: admin-calls
section: admin
title-admin: Calls: what the server and the reverse proxy need
search: NPM, STUN, firewall, NAT, calls blocked, bandwidth, WebRTC, SIP, upgrade header, port forwarding
---

## user

Calls need no setting from you. If a call does not connect, see [Find out why a call does not connect or does not ring](help:calls-not-connecting).

## admin

Calls need nothing configured in UniHub, no open port and no TURN server. One thing is required: the reverse proxy passes WebSockets for `/api/`. Check it under Admin › Server settings › **Calls**.

### The reverse proxy

- Nginx Proxy Manager: switch on **Websockets Support** on UniHub's proxy host.
- Nginx: `proxy_http_version 1.1;`, `proxy_set_header Upgrade $http_upgrade;`, `proxy_set_header Connection "upgrade";`.
- Caddy, Traefik and Cloudflare: nothing to set.
- The server pings every 25 s, so an idle timeout of a minute or more is enough.

### The check

Admin › Server settings › Calls shows "Calls between networks:" with "working", "checking…", "blocked by the reverse proxy" or "could not be checked", and the link **What the reverse proxy needs**. The check runs in your own browser, through the same proxy.

- Blocked: calls between two people connect only directly, and group calls do not connect at all. Your Settings also shows the strip "Calls between networks are blocked by the reverse proxy" with **Open**.
- Could not be checked: load the page again. If it stays so, check that Chat is on for you.

### How it works

- A call between two people connects directly (same network, VPN). Failing that, it goes through UniHub over a WebSocket: `GET /api/chat/calls/<id>/media`. Every group call goes that way.
- Sound is encrypted on the devices and the server keeps none. It sees who called whom, when, how long, and network addresses.
- Through UniHub: about 70 kbit/s per device and direction. An 8-person call takes about 4 Mbit/s of the server's upload.
- Server limit: 200 sockets and 400 streams at once, about 7 full group calls. Past it, callers see "UniHub is carrying too many calls right now."
- The relay (coturn) was removed in 0.36.0. `TURN_` variables do nothing; close ports 3478 and 49160 to 49200. While one is still set, the page shows "Relay for calls: removed".

### What you can set

Admin › Policies › Chat › **Calls**. The rule's text names calls between two people, but the rule also covers starting and joining group calls. Turning calls off blocks new calls. Calls already in progress continue.

### Limits

- One API process carries the sockets; several API replicas are not supported.
- Firefox on Android and Safari before 26 call directly only and take no part in group calls.
