---
id: admin-troubleshooting
section: admin
title-admin: Troubleshooting: what the Admin pages report
search: not working, problem, broken, yellow banner, alert, diagnose, fix, mail sync stuck, sync stuck for everyone, push notifications not working, VAPID, time wrong, NTP, disk full, no space left
---

## user

If UniHub shows an error you cannot clear, tell your administrator its exact words.

## admin

The yellow strip at the top of the Admin list and the bell name what waits.

- "Backups are off: …" (bell, strip, Admin › Backups): the sentence names the cause, a volume or a folder. For "the server refused its backup settings. Its log says why.", read Admin › Logs › App log with **Section** on **Backup**. See [Backups and restore](help:admin-backups).
- "No backup for more than two days" (bell, strip): the daily backup failed or did not run. **Last run** on Admin › Backups names the reason; the entry goes with the next backup that succeeds. It does not show while the daily backup is switched off.
- "Save the backup key" (bell, strip): the generated key was never shown. Admin › Backups › **Show the key…**.
- "Security: <n> items to review" (bell, strip): [Security: review, events, networks and checks](help:admin-security).
- "Check the reverse proxy" or "Every sign-in comes from one address" (Security › Review): the outer proxy is not trusted, so UniHub sees its address for everyone. See [Trusted proxies: the visitor's real address](help:admin-trusted-proxies).
- "Microsoft 365 sign-in" (bell, strip, Microsoft 365 page): the client secret expires or is refused. See [Microsoft 365: client secret, test and removal](help:admin-microsoft-365-secret).
- "Calls between networks are blocked by the reverse proxy" (strip; Server settings › Calls): the reverse proxy does not pass WebSockets. Switch WebSocket support on there: [Calls: what the server and the reverse proxy need](help:admin-calls). The strip shows it only after Server settings was opened in this browser.
- "Relay for calls: removed" (Server settings › Calls): a `TURN_` variable is still set. Remove it and close ports 3478 and 49160 to 49200.
- "The last mail was not sent. <reason>" (Server settings, Server mail page): [Server mail: the mail UniHub itself sends](help:admin-server-mail).
- "<name>: too short" (Server settings): [Server settings, storage and the environment](help:admin-server-settings).

**What the Admin pages do not report**

- A person's mail or calendar sync failure. It shows in that person's bell, for example "Mail sync failed for <address>". There is no server-wide view: open the person's page › Accounts and data, and the App log with **Section** on **Mail** and **Level** on **Errors and warnings**.
- Push. Web Push needs no set-up. A person whose browser blocks notifications sees "Notifications are blocked on this device".
- The server's clock. UniHub has no check of it and no message about it.
- A full disk. Only a failed backup run names it: "The destination ran out of space." on Admin › Backups.

Messages from the reverse proxy or the container: [Troubleshooting: the reverse proxy and the server's start](help:admin-troubleshooting-proxy).
