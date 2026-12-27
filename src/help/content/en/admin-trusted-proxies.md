---
id: admin-trusted-proxies
section: admin
title-admin: Trusted proxies: the visitor's real address
search: X-Forwarded-For, X-Real-IP, real IP, client IP, forwarded header, wrong IP, same IP for everyone, Nginx Proxy Manager, Traefik, Caddy, Cloudflare, load balancer, subnet, Docker gateway
---

## user

This setting is for administrators. Ask yours.

## admin

Admin › Security › Checks › **Trusted proxies**. A reverse proxy in front of UniHub passes the visitor's address on. UniHub believes that only from the proxies trusted here; from anyone else it would let a visitor choose their own address.

1. Read the line "UniHub sees you as <address>". Below it the page says how the request arrived: "Requests reach UniHub from <proxy>, which passed on <address> as the visitor.", or "The connection came from <address> and passed no other address on."
2. If <proxy> is your own reverse proxy, press **Trust <proxy>**. For other values press **Change…** and enter **Addresses and ranges**, one per line.

![Under Trusted proxies, the button Trust 172.20.0.8 is beside the explanation of how the request arrived.](img:admin-trusted-proxies-trust)

3. Check the preview: "UniHub would then see you as <address>."
4. Enter **Your password** and press **Save**.

The notice reads "Trusted proxies saved" with "UniHub sees you as <address>."

### How it works

- The change takes effect at once, without a restart. Nobody is locked out by it.
- **From the installation** shows `TRUSTED_PROXY_CIDRS` from Compose or the TrueNAS form. A value under **Saved here** takes its place at once.
- After a save, a changed `TRUSTED_PROXY_CIDRS` does nothing until you press **Use the installation's value**.
- A saved value always keeps the image's own Nginx, on loopback, trusted.
- Until the outer proxy is trusted, every address in the Security lists is the proxy's, and the network checks say nothing.

### Limits

- Each line is one address or range, at most /8 wide for IPv4 and /32 for IPv6.
- Trust only your own reverse proxies.

### When it fails

- "Check the reverse proxy" on Security › Review, or the finding "Every sign-in comes from one address": no proxy is trusted yet. Follow the steps above.
