# Security and logs

UniHub keeps three records, each for its own question:

| Record | Answers | On | Kept | Read in |
| --- | --- | --- | --- | --- |
| Security log (`audit_log`) | Who signed in, who failed, what an administrator changed | Always | One year | Admin › Security › Events; a person's own sign-ins in Settings › Security and devices |
| Activity log (`activity_log`) | What people, the mail or calendar server and UniHub's own jobs changed in people's data | Off until an administrator turns it on | 30, 90 (default), 180 or 365 days | Admin › Logs › Activity; each person's own in Settings › Security and devices › Your activity |
| App log (files) | What the server itself did: starts, clean-ups, warnings, errors | Always | 14 days | Admin › Logs › App log |

All three hold ids, counts, codes and names of folders, calendars and lists,
never content: no subject, body, preview, title, contact field, chat
message, file name, search word, password, code, token or key. Nothing a
person only reads is recorded; downloading a day of the app log is the one
read that is (a security entry).

The security checks read the security log and the Activity log and flag what
looks wrong for the administrators to review. **Nothing is blocked**:
blocking addresses belongs to the reverse proxy. A review ends at most in a
device being signed out or an account deactivated, by an administrator.

This page holds the contract. Roles, people, devices and the list of every
security entry are in [Auth, admin and settings](AUTH_ADMIN_SETTINGS.md#security-log).

## The security log

Every entry names who acted, the account concerned, the address the request
came from as UniHub resolved it ([trusted proxies](#trusted-proxies)), the
device of the session, the browser's or app's user agent, the source (`web`
or `android`, from the user agent, or `ai` for a request of an
[AI connection](AI_ACCESS.md#logging)) and the request id, which joins it to
the app log. An entry written in a change's transaction commits or rolls back
with it.

Recorded besides what is listed in [Auth, admin and settings](AUTH_ADMIN_SETTINGS.md#security-log):

| Action | When |
| --- | --- |
| `auth.signin` | A session opened by sign-in, sign-up or a setup link, tagged `new_device` (the device was never seen for that person) and `new_network` (nor the network) |
| `auth.signin_failed` | A wrong password, and a sign-in with an address no account has: that address is kept only as a keyed hash, as the typed text may be a password in the wrong field |
| `auth.two_factor_failed` | A wrong second-factor code |
| `auth.limit_hit` | A sign-in, sign-up, second-factor or password-reset budget spent ([rate limiting](AUTH_ADMIN_SETTINGS.md#rate-limiting)), once per budget window |
| `request.csrf_refused`, `request.admin_refused` | A signed-in request refused by the CSRF check, or an administrator's page asked for without the permission, with the route |
| `security.*`, `auth.sign_in_reported`, `logs.*` | The review, the switches, labels and trusted proxies, a person's "That wasn't me", the app log's level, retention and downloads |

An address may cause at most 30 entries in 15 minutes of the kinds anyone
can cause without an account: a sign-in with an address no account has, a
spent budget and a refused request. So a public route cannot fill the table;
the checks need 10. Wrong passwords and codes on an existing account are held
back by the sign-in budgets instead.

Not recorded: a request refused because its session expired, a 404, and the
refusals of a switched-off module, a running restore, a policy, the app lock
or a missing second factor (ordinary use, answered with a reason).

**Administrators' actions** on people, groups, roles, policies and
installation settings are security entries, always on and kept a year, with
source, address and device. They are not written a second time into the
Activity log.

## The security checks

A pass every 30 seconds reads the security entries of the last two minutes
(the counts look back up to an hour) and stores what it finds as a
**finding**. A finding is made once: a later pass only updates its count, so
a restart or a pass that runs twice changes nothing. The thresholds are
fixed:

| Check (switch) | Flags | Not flagged when |
| --- | --- | --- |
| Failed sign-ins (attacks) | 10 failures (wrong password, unknown address, wrong code, spent budget) from one network in 15 minutes | The network has an Allowed label |
| | 5 failures on one account, or on one unknown address, from 3 or more networks in an hour | Failures from Allowed networks are not counted |
| | A sign-in on a new device after 5 failures on that account in the 30 minutes before | The network is known for that person or Allowed |
| New device (new_device) | A sign-in on a browser or app never seen for that person, who already has another device on record | The network is known for that person or Allowed; the person's first device; the 7 days after an instance restore |
| Changes on administrators (admin_changes) | On an owner's or administrator's account: two-factor turned off or reset, new recovery codes, someone made administrator, the owner role handed over | |
| Mass changes (mass_changes) | One person binning, deleting or moving 500 items or more in 10 minutes, by their own hand (web or app) | The Activity log is off: it is what this check reads |
| Flag label | Every sign-in from a network with a Flag label | |

Failed sign-ins make one finding per network, or per account, and hour.
Mass changes make one finding per person while it is open: a burst that goes
on, or another before the review, only raises its count. A new address or
network alone never flags: the lists tag it "New network". A script without a
device key is a new device at every sign-in, and so is a browser that clears
its storage. An Allowed label for the script's address quiets it; for the
browser, a Fine on its first finding makes that network known for the person,
so their later sign-ins from it are not flagged.

**Every sign-in from one address.** When the network check would fire and
every sign-in of the last 7 days, to at least two accounts, came from one
address, UniHub makes no attack finding but one a day saying "Every sign-in
comes from one address": the reverse proxy is probably not trusted, so
UniHub cannot tell visitors apart ([trusted proxies](#trusted-proxies)).
While it is open, Review leads with "Check the reverse proxy".

**Switches.** Admin › Security › Checks: "Security checks" turns every check
off at once (sign-ins are still recorded, nobody is told of a new sign-in);
under it each check has its own switch, all on by default, also on an
upgraded installation. Mass changes does nothing while the Activity log is
off, and says so. Devices that exist at the upgrade count as known, so an
upgrade flags nothing.

### Notices

Two notices with fixed texts, sent through the ordinary notification
pipeline and the bell; neither carries an address, and nobody can switch
them off (the check's switch is the control):

- **To administrators** (every active person who reads the security log):
  "Security: …" with the check's name and the person's name, for every
  finding except a member's new device. It links to Admin › Security; once
  the finding is reviewed it is no longer delivered, and it expires after 7
  days.
- **To the person**: "New sign-in to your account", "Firefox on Linux signed
  in. Was it you?", for a new-device sign-in and one right after failed
  attempts. It links to Settings › Security and devices and is kept 7 days.

The bell (what waits) shows administrators "Security: 3 items to review"
until they acknowledge, and a person a sign-in of the last 7 days on another
device than this one that the checks flagged as a new device or as following
failed attempts, until they open that section. Both come with the app's start
answer, which the app reads again every few minutes.

### Review

Admin › Security › Review lists the open findings, newest first: the check
in words, who, the device in words, the address with its label, the time and
how often. Under it "Reviewed", the last 50 decisions with who made them.

- **Acknowledge all** clears the count for every administrator. The
  findings stay under review.
- **Fine** closes the finding. For one about a person and a network, that
  network becomes known for that person: their next sign-in from it is not
  flagged.
- **End it**, offered where the finding names a device, signs that device
  out at once, as removing a device on the person's page does, after the
  administrator's password. "Also deactivate this account" deactivates the
  person as well; nothing is deleted.

Fine and End it need the permission to manage people; a second
administrator's decision on the same finding is refused as already made.
Findings are kept a year.

### Recent sign-ins and "That wasn't me"

Settings › Security and devices › Recent sign-ins shows the last 20
sign-ins and failed attempts on the person's own account: the device in
words, the address, the time, and "This device", "New device", "New
network". "That wasn't me" stands on a sign-in whose device is still signed
in and is not this one. It signs that device out at once, makes a
"A sign-in was reported" finding for the administrators, and opens Change
password.

## Networks and labels

UniHub groups addresses by network: IPv4 /24, IPv6 /64. Admin › Security ›
Networks lists each network people signed in from, with its label, how many
people, sign-ins, first and last seen, and for how many people it is known.

A **label** names address ranges: an office, a VPN, a provider. An
**Allowed** label is never flagged; a **Flag** label flags every sign-in
from it. Both show their name beside every address in them. A label is
added or replaced from a text or CSV file or pasted text:

- one address or range (CIDR) per line, the first column of a CSV line
  (separated by comma, semicolon or tab, quotes allowed);
- empty lines and lines starting with `#` are skipped;
- at most 20,000 ranges and 2 MB a label; names of 1 to 64 letters, digits,
  spaces or `. _ ( ) -`.

Saving under an existing name replaces its ranges and mode. Lines that hold
no address are listed by number afterwards. An address in both kinds counts
as Flag. Labels are installation settings: the instance backup carries them,
an export does not.

## Trusted proxies

UniHub believes the visitor's address in `X-Forwarded-For` only from the
proxies it trusts ([how the walk works](AUTH_ADMIN_SETTINGS.md#trusted-proxies)).
Admin › Security › Checks › Trusted proxies shows, for the administrator's
own request, where it came from, what each hop passed on and which are
trusted, and the address UniHub resolved. When a hop further left exists it
offers to trust the proxy, with a preview of the address UniHub would then
see.

The installation's value (`TRUSTED_PROXY_CIDRS`) is shown read-only. A value
saved here takes its place at once, without a restart; "Use the
installation's value" removes it. A saved value always keeps the image's own
Nginx on loopback, turns the header walk on, holds 1 to 32 addresses or
ranges no wider than /8 (IPv4) or /32 (IPv6), needs the administrator's
password and is a security entry. A wrong value locks nobody out, but one
that trusts too much lets a visitor choose their own address and so dodge
the per-address sign-in budget; the per-account budgets remain.

## Retention and erasure

Once an hour:

| What | When it goes |
| --- | --- |
| Security entries | After a year |
| Their address, user agent and hashed address; the address and device of Activity entries; the network of findings | After the administrator's period, "Erase addresses and device details after": 30, 90 (default), 180 or 365 days. The entries stay |
| Networks not seen for that period | Deleted |
| Findings | After a year |
| Activity entries | After "Keep entries for" (Admin › Logs › Activity): 30, 90 (default), 180 or 365 days, up to 100,000 an hour |
| App log files | After 14 days |

## The Activity log

**Switch.** Admin › Logs › Activity, "Note what people change", is the
policy `logs.activity`, saved for the whole installation with the
administrator's password (a group cannot set it). Switched off, nothing new
is noted and the entries made so far stay until they reach their age.

**Everyone is told.** While it is on, the rules notice says "Your
administrator keeps a record of your actions." at everyone's next start, on
the sign-up form and in Settings › Profile. In Settings › Security and
devices › Your activity the same sentence has an info button: what is noted
(with an example entry), what never is, who turned it on and when, how long
entries and addresses are kept, where to see your own.

**An entry** names the module, what was done, the kind of item and its id,
how many items, from and to (a mail folder's slug, a calendar's or task
list's id, shown with its current name), who did it, whose data it is, the
source, the address and device, and the request id. A bulk action is one
entry with the count and the first 500 ids.

| Source | Means |
| --- | --- |
| `web`, `android`, `ios` | The person in a browser, the Android app or the iPhone app ("iPhone app", also its contacts sync), or an administrator acting for them |
| `ai` | An AI app the person connected, with the connection ([AI access](AI_ACCESS.md#logging)) |
| `sync` | The mail or calendar server, seen in sync: another mail client moved or deleted mail, a calendar server deleted an event |
| `job` | UniHub itself: the sync window, mail kept as archived, deletion at the mail provider, a scheduled send, a snooze's return, the bin's purge |

`rule` is reserved for mail rules and not written yet.

| Module | Noted |
| --- | --- |
| Mail | Moved (from and to folder), binned, deleted for good, sent; folders and mail rules created, changed, deleted; snoozed and back; moves and deletions by another client or by UniHub's jobs |
| Calendar and ToDo | Events and tasks created, changed, moved between calendars or lists; deleted at the calendar server; shared calendars created and deleted |
| Contacts | Created, changed, merged, imported (one entry); shared address books created and deleted |
| Recordings | Uploaded, changed |
| Every module with a bin | Binned, restored, deleted for good, the bin emptied or purged |
| Chat | A message written (the chat's id, never the text), changed or deleted, a chat or group started, people added or removed, a call started |
| Sharing | A calendar or address book shared, its level changed, unshared, with whom |
| Settings | A save of a person's, mail account's, calendar's or device's settings, the modules, a signature, and the connection settings of mail and calendar accounts: one entry with the keys; from and to only for on/off, choice and number settings, never text, lists, passwords or tokens. The pages name a setting and its value as its settings page does (`src/components/settings/setting-words.ts`); a key they do not know shows as stored |
| Your data | Everything of a module cleared (counts only), a restore from a backup started |

Not noted: reads of any kind, and so read and unread marks and stars
(opening a message marks it read); draft autosaves (a draft becomes an entry
when it is sent); arriving mail; flag changes and arrivals seen in sync and a
first sync; reordering, view choices, reactions, presence; settings kept only
in the browser. Installation settings, policies, people, groups and roles
are security entries (above). Backups and exports are downloads, which are
reads.

**The three views**, newest first, 50 at a time, each with "Item number" to
answer "why did my email move":

- **Admin › Logs › Activity**: everything, with address and device; filters
  by person, module, source and item number.
- **Your activity**: what the person did, and what a job, the sync or an
  administrator did to their data. Address and device only of their own
  actions.
- **Changes**, in the share dialog of a shared calendar, task list or
  address book, for the people who manage it: who changed what in it and
  when, without addresses or devices.

## The app log

**Files.** The server process writes every log line as one JSON object to
`/app/uploads/logs/unihub-YYYY-MM-DD.log` (UTC day; `LOG_DIR` elsewhere),
whatever `LOG_FORMAT` says for the console. Files older than 14 days are
deleted. They are in the uploads volume but in no backup: the instance
backup does not copy them. A day past 50 MB keeps
only warnings and errors, up to 60 MB, and says so in one line. A file that
cannot be written is switched off until the next start, with one line on the
console; no request fails for it.

**Lines.** `time`, `level`, `area`, `msg`, and where known `section` (mail,
calendar, tasks, contacts, chat, calls, recordings, files, auth, admin,
backup, system), `provider` (imap, smtp, caldav, carddav, ics, google,
microsoft, ews, push), `user_id`, `account_id`, `request_id`, and ids,
counts, codes and an error's stack. A mail or calendar server's own error
text stays in the line, never message content. Warnings and errors of older
code that still writes to the console are copied in as area `CONSOLE`.

**Upgrades.** The first start of another version writes one line of area
`STARTUP`, "First start of a new version", with `from`, `to` and
`database_steps`, the upgrade steps it ran. `from` is "not recorded" when the
version before was 0.49.2 or older. A new installation writes none.

**Level.** Admin › Logs › App log › Level: **Normal** writes information,
warnings and errors. **Debug** adds a line per request (the route as
declared, status, milliseconds, person), mail engine jobs, IMAP connections,
the SMTP server's answer code, calendar sync passes and token refreshes. It
ends by itself after 24 hours, also across a restart. `LOG_LEVEL=debug` in
the environment starts in Debug for 24 hours from the start
(`UNIHUB_LOG_LEVEL` in Compose's `.env`).

**Viewer.** Opens on today's errors and warnings, newest first, 200 lines at
a time. Filters: level (Errors, Errors and warnings, Everything but debug,
Everything), section, provider, person, text in a line (up to 100
characters, any case), and a range of the kept days up to 14; a range longer
than 7 days asks first. A request reads at most 4 MB: a short page says how
much was searched and offers Load more. **Download a day** gives the day's
whole file as written, with a one-time link; each download is a security
entry.

**The web server's access log** (Nginx, on the container's console) writes
the path without its query string, and a file link's token as `-`.

## Who sees what

| | Administrators (and the owner) | A person | A manager of a shared calendar or book |
| --- | --- | --- | --- |
| Security events, findings, networks, labels | Read; acknowledge | Their own sign-ins | |
| Fine, End it | With the permission to manage people | "That wasn't me" on their own | |
| Switches, labels, trusted proxies, retention, log level | With the permission to change server settings | | |
| Activity | Everything, with addresses | Their own, addresses of their own actions | That resource's changes, no addresses |
| App log | Read and download | | |

## Backups and restores

An export never holds these records. The instance backup is a copy of
the whole database and so holds the security log, the Activity log, the
findings and the labels; the app log files stay out. An instance restore
deletes the networks along with the devices, so every next sign-in is on a
new device; the new-device check then stays quiet for 7 days.

## Routes

No module switches them off.

| Method | Route | What it does |
| --- | --- | --- |
| GET | `/api/admin/security` | Settings, open and unacknowledged counts, the trusted-proxies view (`?proxies=` previews a value), the one address while that finding is open (`audit.read`) |
| GET | `/api/admin/security/findings` | Open findings and the last 50 reviewed (`audit.read`) |
| POST | `/api/admin/security/findings/acknowledge` | Acknowledge all (`audit.read`) |
| POST | `/api/admin/security/findings/:id/review` | `{ decision: 'fine' }`, or `'end'` with `current_password` (`users.manage`); `409 FINDING_REVIEWED` |
| GET | `/api/admin/security/networks`, `/api/admin/security/labels` | Networks; labels without their ranges (`audit.read`) |
| PUT, DELETE | `/api/admin/security/labels/:name` | `{ mode, text }` adds or replaces a label and answers `skipped_lines` (`server.settings`) |
| PUT | `/api/admin/security/settings` | `checks`, `rules`, `ip_retention_days` (`server.settings`) |
| PUT | `/api/admin/security/trusted-proxies` | `{ proxies, current_password }`; `null` goes back to the installation's value (`server.settings`) |
| GET | `/api/admin/audit` | Security events; `kind` (`signins`, `failed`, `account`, `administration`), `user`, `source`, `before` (`audit.read`) |
| GET | `/api/auth/sign-ins` | The person's last 20 sign-ins and failed attempts |
| POST | `/api/auth/sign-ins/:id/not-me` | "That wasn't me" |
| GET | `/api/admin/activity` | Everything; `user`, `module`, `action`, `source`, `item`, `limit`, `before` (`audit.read`) |
| GET | `/api/activity` | The person's own, with what they are told about the log; `item`, `limit`, `before` |
| GET | `/api/activity/resources/:kind/:id` | A calendar's or address book's changes, for who may manage it |
| GET | `/api/admin/logs` | Retention, level and when Debug ends, whether the Activity log is on, the kept days (`audit.read`) |
| PUT | `/api/admin/logs/settings` | `activity_retention_days`, `level` (`server.settings`) |
| GET | `/api/admin/logs/app` | `from`, `to` (UTC days), `level`, `section`, `provider` (comma sets), `user`, `q`, `before` (the previous page's `next`) (`audit.read`) |

A day's file is downloaded with a file ticket of kind `app-log` and the day
as its id, issued and redeemed only for `audit.read`. The Activity log's
switch is the policy `logs.activity` in `PUT /api/admin/policies`. `GET
/api/start` carries `security`: whether the Activity log is on, the person's
new sign-ins and, for administrators, the unacknowledged count.
