---
id: admin-logs
section: admin
title-admin: Logs: the Activity log and the App log
search: audit trail, audit log, history, who deleted, who moved, who changed, tracking, surveillance, monitoring employees, works council, GDPR, privacy, log file, error log, server log, verbose, syslog, export logs
---

## user

**Your administrator keeps a record of your actions.** means UniHub notes what you change, never what you write. Your own entries are under **Settings** › **Security and devices** › **Your activity**.

## admin

Admin › Logs, with the tabs **Activity** and **App log**. The security log is under Admin › Security › Events.

**Turn the Activity log on**

1. On **Activity**, turn on **Note what people change**.
2. Enter **Your password** and press **Turn on**.
3. Under **Keep entries for**, choose 30, 90 (default), 180 or 365 days.

Everyone gets a notice at their next start: "Your administrator keeps a record of your actions." It also stands on the sign-up form and in everyone's Settings.

**Read the App log**

On **App log**, narrow the lines with the chips from **Errors** to **Everything**, the lists **Every section**, **Every provider** and **Everyone**, **From** and **To**, or **Text in a line**. **Download a day** gives the day's whole file. For more detail, set the log's own **Level** to **Debug**: it adds every request and step for 24 hours, then goes back to **Normal**.

![In App log, Level is set to Debug until Tuesday at 08:40, with Download a day below.](img:admin-logs-level)

### How it works

- The Activity log notes what is created, moved, binned, deleted, sent or shared and which settings change: by whom, when and from where. It stores item numbers and folder names, never email subjects, message text or email addresses.
- No log holds content, passwords, codes or keys. Reads, read marks, stars, draft autosaves and arriving mail are not logged.
- Administrators' actions on people, groups, policies and settings, and on a person's accounts and data, are security entries, not Activity entries.
- The Activity log setting applies to the whole server, not to individual groups. If you turn it off, existing entries stay until they reach the age set under **Keep entries for**.
- Administrators see all entries, including the IP addresses the requests came from. Each person sees their own entries under **Your activity**. Managers of a shared calendar or book see its **Changes** without IP addresses.
- The App log is what the server itself reports, with a mail or calendar server's own error text: ids, counts and codes. Files: `/app/uploads/logs/unihub-YYYY-MM-DD.log` (UTC), kept 14 days, in no backup.
- `LOG_LEVEL=debug` in the environment (`UNIHUB_LOG_LEVEL` in Compose's `.env`) starts in Debug for 24 hours.

### Limits

- Security and Activity entries have no export; the server's backup holds them. A download of an App log day is a security entry.
- **Mass changes** under Admin › Security › Checks does nothing while the Activity log is off.
