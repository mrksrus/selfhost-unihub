# Install and configure UniHub

**ALPHA: backup and restore are experimental. Do not rely on them as your only copy of important data. Keep an independent, consistent backup of the database, uploads, deployment configuration and secrets, especially before deleting mail from your email provider.**

[Back to the main page](../README.md) · [Existing installation? Read the upgrade guide](UPGRADING.md)

This guide describes the [supplied Docker Compose deployment](../docker-compose.yml). For the catalog build, use the [TrueNAS guide](TRUENAS_INSTALLER.md).

It separates
settings that stop startup from settings needed for browser access. Examples are
illustrations, not working passwords or addresses. Never replace existing keys or
volumes by following the fresh-install steps on an existing installation.

## 1. Prepare your server and browser address

You need Docker with the Compose plugin, Git, and persistent disk space for mail,
recordings, backups and the database. UniHub 0.16.0 and later use
**MariaDB 13.1** from 0.40.9, as the TrueNAS catalog app does (MariaDB 10.11
or later is required; releases are tested on 13.1 and 11.8). MySQL is no longer
supported; an existing MySQL installation needs the steps in the
[upgrade guide](UPGRADING.md#0160-mariadb). With your own database server, give
UniHub an empty database of its own.

Choose a browser address such as `https://hub.example.com`, with DNS pointing to
your HTTPS reverse proxy and a certificate your devices trust. A LAN-only service
can use private DNS and HTTPS; public Internet exposure is not required.

The proxy forwards to the server's published port **3000**, which reaches port 80
inside UniHub. The API's port 4000 and MariaDB's port 3306 stay internal. If the proxy
is itself a container, `localhost` refers to that container, not your NAS.
It must accept request bodies of at least **101 MB** on the chat upload path
(`/api/chat/conversations/<id>/attachments`), or larger chat files fail: a
file sent in a chat is one upload of up to 100 MB, encrypted. It should also
pass the body on as it arrives instead of storing it first, so that the
sender's progress bar shows what reached UniHub. In Nginx Proxy Manager, add these two lines
under the proxy host's Advanced tab; other proxies have similar settings:

    client_max_body_size 110m;
    proxy_request_buffering off;

UniHub's own Nginx allows 110 MB on that path and 40 MB elsewhere.

Large downloads (a backup of several GB, an export) go through a ticket under
`/api/files/tickets/`. The proxy must pass that path on unbuffered and keep
the connection open while it streams, or a long download stops. In Nginx Proxy
Manager, add this block in the same Advanced tab:

    location ^~ /api/files/tickets/ {
        include conf.d/include/proxy.conf;
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }

A proxy with a sign-in of its own (an access list, basic authentication, a
login portal) must not answer `/api/start` with its own 401 while the
person's UniHub session is valid: UniHub takes that 401 as an ended session
and deletes that browser's chat messages and keys.

Production login cookies require HTTPS. Opening `http://NAS-IP:3000` may show the
page but is not a supported normal login setup. Some browsers treat localhost
specially; do not rely on that exception for deployment. Do not switch production
into development mode to work around HTTPS. The image runs in production mode
by itself (`NODE_ENV=production` is set in the image), so the login cookies are
`Secure` however the container is started; a `NODE_ENV` entry in your Compose
file or installer form is no longer needed and stays harmless.

The proxy must send `X-Forwarded-Proto: https` (most do by default; in Nginx
Proxy Manager and Traefik it is automatic). UniHub then answers with
`Strict-Transport-Security: max-age=31536000`, so browsers that once reached it
over HTTPS refuse to downgrade to plain HTTP for a year. Plain-HTTP requests
never get the header. If your proxy also adds HSTS, browsers use the first
header they receive.

The proxy should offer the hybrid key exchange **`X25519MLKEM768`** (TLS
1.3; a proxy built on OpenSSL 3.5 or later offers it unless a setting such
as `ssl_ecdh_curve` limits the groups to classical ones). Current browsers
ask for it, so the connection between a device and your server is then
protected against a quantum computer too; this part of the encryption is
the proxy's, not UniHub's. Check with OpenSSL 3.5:

    openssl s_client -groups X25519MLKEM768 -connect hub.example.com:443 </dev/null

With a proxy that offers it the handshake completes and the output names
`X25519MLKEM768` as the negotiated group; with one that does not, the
handshake fails. Chrome's developer tools show the key exchange of the open
page in their security panel.

## 2. Get the deployment files

`docker-compose.yml` is the only file you need. It pulls the published UniHub
and MariaDB images and carries all database settings itself; there are no
configuration files to download or mount. Create a folder with that file and a
private `.env` next to it:

```bash
mkdir unihub && cd unihub
curl -fsSLO https://raw.githubusercontent.com/mrksrus/selfhost-unihub/main/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/mrksrus/selfhost-unihub/main/.env.example
chmod 600 .env
```

Cloning the repository works too (`git clone https://github.com/mrksrus/selfhost-unihub.git`,
then `cp .env.example .env`). Tools that take a Compose file in a web form, such
as Portainer stacks or Dockge, can use the contents of `docker-compose.yml` with
the values below entered as environment variables instead of a `.env` file. The
app image already contains the application: no build, Node.js installation or
Dockerfile editing is required.

For a TrueNAS app, read [UniHub as a TrueNAS app](TRUENAS_INSTALLER.md)
instead of assuming these shell steps create a catalog app.

## 3. Enter the startup values in .env

Edit `.env` beside `docker-compose.yml`. Values on the left are the exact names
used by the supplied Compose file. Compose passes them into the containers using
the runtime names shown below. Do not paste actual secrets into public issues.

| .env field | Container runtime field | Required? | What to enter |
| --- | --- | --- | --- |
| `UNIHUB_DB_PASSWORD` | `MYSQL_PASSWORD` in UniHub, `MARIADB_PASSWORD` in MariaDB | Yes | A generated database-user password. Compose passes the same value to both containers. This is not the web login. |
| `UNIHUB_DB_ROOT_PASSWORD` | `MARIADB_ROOT_PASSWORD` in MariaDB only | Yes | A different generated password for database administration. UniHub does not log into MariaDB as root. |
| `UNIHUB_JWT_SECRET` | `JWT_SECRET` | Yes | An independent random secret used to sign login sessions, at least 32 characters. |
| `UNIHUB_ENCRYPTION_KEY` | `ENCRYPTION_KEY` | Yes | Another independent random secret protecting saved account credentials, 2FA secrets and the push private key, at least 32 characters. Preserve it across upgrades. |
| `UNIHUB_BOOTSTRAP_ADMIN_EMAIL` | `BOOTSTRAP_ADMIN_EMAIL` | Yes in supplied Compose | The email address you will use as the first UniHub administrator login. You do not need to connect its mailbox to create the account. |
| `UNIHUB_BOOTSTRAP_ADMIN_PASSWORD` | `BOOTSTRAP_ADMIN_PASSWORD` | Yes in supplied Compose | Your initial web-login password, at least 12 characters. Use a password manager. |
| `UNIHUB_ENCRYPTION_KEY_PREVIOUS` | `ENCRYPTION_KEY_PREVIOUS` | Only after a key change | The encryption key before the last change; values stored with it stay readable. See [Changing the encryption key](#changing-the-encryption-key). |
| `UNIHUB_INSTANCE_BACKUP_DIR` | `INSTANCE_BACKUP_DIR` | Optional | Blank: backups go to `/app/uploads/instance-backups`. Set it to keep them on a disk or share of their own mounted inside the container, for example `/backup` (see [section 5](#5-keep-storage-and-startup-defaults)). |
| `UNIHUB_INSTANCE_BACKUP_KEY` | `INSTANCE_BACKUP_KEY` | Optional | Blank: the server makes the backup key and Admin › Backups shows it once to save. Set it to use your own: at least 32 random bytes (`openssl rand -base64 48`), never one of the keys above. |
| `UNIHUB_INSTANCE_BACKUP_TIME`, `UNIHUB_INSTANCE_BACKUP_KEEP` | `INSTANCE_BACKUP_TIME`, `INSTANCE_BACKUP_KEEP` | Optional | The daily time (`HH:MM`, UTC) and how many backups are kept, until an administrator sets them in Admin › Backups; blank keeps 03:30 and 14. |

Generate each database password/key separately. This produces a single-line value
without shell interpolation characters such as `$`:

```bash
openssl rand -hex 32
```

Paste each generated value after its field's `=`. Do not reuse one secret for all
fields. For a password containing `$` or `#`, use a single-quoted value in Compose
`.env`, for example `UNIHUB_BOOTSTRAP_ADMIN_PASSWORD='your chosen password'`.
The example text is not a suggested password. Avoid embedded quotes/newlines when
using this simple format. `.env` is ignored by Git but still needs private storage.

**Secrets as files.** Every secret can be given as a file instead: the
container variable with `_FILE` appended names the file, for example
`JWT_SECRET_FILE=/run/secrets/unihub_jwt_secret`. This works for
`JWT_SECRET`, `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS`,
`MYSQL_PASSWORD`, `DATABASE_URL`, `BOOTSTRAP_ADMIN_PASSWORD` and
`INSTANCE_BACKUP_KEY`; MariaDB's image reads `MARIADB_PASSWORD_FILE` and
`MARIADB_ROOT_PASSWORD_FILE` the same way. `docker-compose.yml` shows the
`secrets:` form, which keeps the values out of `docker inspect` and the
environment. A file holds the value alone; one trailing line break is ignored.
It must be readable by uid 10001, which runs the API unless you set `user:` (`chown 10001` and
`chmod 400` on the host). Keep secret files outside `/app/uploads`: a secret
file inside the stored files stops the start, since backups copy them. When a variable and its file are both set and differ,
or the file is missing, empty or unreadable, UniHub does not start and its log
names the setting, never the value.

**What startup checks actually enforce:** Compose refuses empty required values.
The API also rejects empty/known placeholder JWT, encryption and database secrets,
a `JWT_SECRET` shorter than 32 characters (after trimming), and an initial admin
password shorter than 12 characters. A new installation also refuses an
`ENCRYPTION_KEY` shorter than 32 characters; an existing one starts with a
warning, since changing the key needs the steps in [Changing the encryption
key](#changing-the-encryption-key). It does not measure secret randomness.

**First startup versus later restarts:** bootstrap credentials create the first
admin during initial schema setup when the users table is empty. They do not reset
an existing administrator. The supplied Compose file still requires both values
on every invocation, even after setup. Keep them populated; change an existing
user's password through the app, not by editing these fields.

Database image initialization variables also do not reset passwords in an existing
MariaDB data volume. Changing only `.env` can break the app's database connection.

## 4. Configure browser access and proxy trust

These settings have different purposes. None is a visitor-IP firewall.

| Setting | Where you currently edit it | What it means |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | `services.unihub.environment` in `docker-compose.yml` | The exact browser addresses allowed to call the API. Include scheme and any nonstandard port, with no path or trailing slash. Signing in at Microsoft runs on one of them over HTTPS ([Microsoft 365 setup](MICROSOFT_365_SETUP.md)); nothing else is configured for it. Signing in at Google needs one under a real domain name, not an IP address ([Google setup](GOOGLE_SETUP.md#before-you-start)). |
| `UNIHUB_TRUSTED_PROXY_CIDRS` | `.env` | Addresses of proxies you control that may report the visitor's IP. Compose passes this as `TRUSTED_PROXY_CIDRS`. |
| `TRUST_PROXY_HEADERS` | App environment in Compose | Keep `"true"` for the bundled Nginx proxy and configured outer proxy. |
| `TRUSTED_MAIL_HOSTS` | App environment in Compose | Optional exceptions allowing outgoing mail/CalDAV connections to private addresses. Not an inbound access list. |

Replace the placeholder origins in the app's Compose environment. For example:

```yaml
ALLOWED_ORIGINS: "https://hub.example.com"
TRUSTED_MAIL_HOSTS: ""
```

If you really use two browser addresses, list both separated by commas. An IP-based
origin also needs its scheme, for example `https://192.168.1.20:8443`, and a trusted
certificate appropriate to that address. Do not use `*`, `/api`, or a whole subnet
as an origin. A wrong origin can leave the page visible while API requests fail
with `403 Origin not allowed`.

**Adding `ALLOWED_ORIGINS` or `TRUSTED_MAIL_HOSTS` to `.env` alone does nothing in the
current Compose file.** Those two values are written directly in its YAML. The
Dockerfile is not the place to configure them either.

Retain the bundled loopback proxies and add the outer proxy's actual connecting
address, as seen by UniHub's Nginx. Example, only if your proxy connects from
`172.20.0.8`:

```dotenv
UNIHUB_TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128,172.20.0.8/32
```

`/32` means one IPv4 address; `/128` means one IPv6 address. Do not enter your own
phone/laptop IP, a domain name, all private networks, or `0.0.0.0/0`. A Docker
network can change the proxy address seen by the app; verify it rather than
copying this example. The outer proxy must preserve the browser Host and set or
append `X-Forwarded-For` using the actual client connection. Without the correct
trusted outer address, multiple visitors can share the proxy's IP rate limit.
Malformed proxy addresses prevent startup. See [proxy details](AUTH_ADMIN_SETTINGS.md#trusted-proxies).
An administrator can instead save the trusted proxies in Admin › Security ›
Checks. That value takes the place of `UNIHUB_TRUSTED_PROXY_CIDRS` at once,
without a restart, and a changed `.env` value has no effect until "Use the
installation's value" removes it ([Trusted proxies](SECURITY_AND_LOGS.md#trusted-proxies)).
For calls between networks the outer proxy must also pass WebSockets for
`/api/` ([Calls between networks](#calls-between-networks)).

Restrict the published app port to the intended proxy/network with your host
firewall or network configuration. `ALLOWED_ORIGINS` does not block non-browser
clients and proxy trust does not grant/restrict login access. This app has no
installation field implementing a general visitor-IP allowlist.

Leave `TRUSTED_MAIL_HOSTS` empty for normal public providers. If a mail or CalDAV
server resolves to a private address, list only its intended hostname or literal
IP, without a URL scheme, port or CIDR. A hostname entry also permits its
subdomains, so use the narrowest hostname. This exception does not disable TLS
certificate verification. It is not required to start UniHub.
An organisation's own Exchange server, for its calendars, follows the same
rule; one with a certificate from the organisation's own authority needs
that authority added for the server
([Exchange, for the UniHub administrator](EXCHANGE.md#for-the-unihub-administrator)).

## 5. Keep storage and startup defaults

| Container/mount | Contents | Must persist? |
| --- | --- | --- |
| MariaDB `/var/lib/mysql`, Compose volume `mariadb_data` | Users, mail metadata/bodies, contacts, events/tasks, settings and jobs | Yes |
| UniHub `/app/uploads`, Compose volume `uploads_data` | Mail originals/attachments, recordings, chat files, exports, the app log and the backups (`instance-backups/`) | Yes, a mounted volume: without one backups stay off |
| An instance backup folder of its own, for example `/backup` (optional) | The encrypted backups instead of `instance-backups/` | Yes, on other storage than the two above |

**What the installation itself must provide.** UniHub encrypts saved
passwords and its backups, but the database and uploads volumes hold
everything else in readable form. Encrypting those volumes (an encrypted
disk, dataset or volume driver) is the installation's job; UniHub does not
do it and cannot check it. Keep the backup key in a password manager, apart
from the server: no backup can be read without it. Keep `ENCRYPTION_KEY` and
`JWT_SECRET` there too; a backup carries `ENCRYPTION_KEY` inside, but the
running installation needs both.

**The backup** copies the database and the stored files, encrypted, every
night to `/app/uploads/instance-backups` and on "Back up now" in Admin ›
Backups. It is on without any setting once the first run is over; the page
asks an administrator to save the key the server made. Mail a provider still
holds for a Sync account is left out and downloads again after a restore.
A backup on the uploads volume is lost with that volume: download one now and
then from Admin › Backups, or snapshot the volume to other storage. To keep
the backups on a disk or share of their own that nothing else writes to,
writable by uid 10001 (or your `user:`), set `UNIHUB_INSTANCE_BACKUP_DIR` to
where it is mounted in the container:

```yaml
    volumes:
      - uploads_data:/app/uploads
      - /srv/backups/unihub:/backup
```

```bash
sudo install -d -o 10001 -g 10001 -m 700 /srv/backups/unihub
```

What a backup holds, the key, the schedule and the download:
[Backups and data recovery](DATA_RECOVERY.md#instance-backup).

**Restoring on a new installation.** Install UniHub as above, with new keys
and empty volumes, and keep Compose's `restart: unless-stopped`: the restore
ends the server process and the restart policy starts the restored
installation. Copy the `.uhib` file into the new installation's backup
folder (`instance-backups/` in the uploads volume, readable by uid 10001),
sign in with the bootstrap administrator and choose **Restore from a backup**
on the "Set up this installation" page, with the backup key. Without a restart
policy the container stays stopped after the restore: start it again. The
restore by command and what a restore resets:
[Restore on a new installation](DATA_RECOVERY.md#restore-on-a-new-installation).

The MariaDB settings (character set, memory and log sizes, connection limit) are
command-line options of the `unihub-db` service in `docker-compose.yml`. There is
no separate configuration file to keep.

**Another user or port.** The Compose file starts the container as root: the
API then runs as uid 10001, Nginx keeps a root master process, and the
`cap_add` list is what that needs. To run everything as one unprivileged user
instead, give the `unihub` service `user: "<uid>:<gid>"` and remove `cap_add`.
The container then cannot change ownership itself: `/app/uploads`, a
backup folder of its own and secret files must already be usable by that user.
`UNIHUB_HTTP_PORT` sets the port Nginx listens on inside the container (80
unless set). A user other than root is not allowed to open port 80
everywhere, so set a port above 1023 together with `user:` and map the
published port to it, for example `"3000:8080"`. Any port works: given 4000,
the API's own port inside the container, the API moves to 4001.

Use writable storage suitable for each container's actual user/permissions. Do
not mount a new empty dataset over existing data during an upgrade. Keep the same
Compose project/directory or explicit project name, since changing it can select
new named volumes and make the installation appear empty. Do not use
`docker compose down -v` to troubleshoot startup: it deletes named volumes.

The provided deployment sets database host `unihub-db`, port `3306`, database
`unihub` and user `unihub`. Leave these internal defaults unchanged for this guide.
The administrator does not need to create database tables manually.

Keep the 300-second authenticated MariaDB readiness budget, five-second polling,
two-second Nginx launch delay after starting the API and 360-second health-check grace period. The readiness
wait ends on the first successful connection. If its budget expires, the API still
makes bounded connection retries; five minutes is not a guaranteed total startup
time or a mandatory pause. Do not repeatedly restart a database that is initializing.

For controlled updates, change the app image in your deployment copy from `latest`
to `ghcr.io/mrksrus/selfhost-unihub:0.18.2`. Use release tags, not a mutable `latest`
image, when you need a reproducible version. Keep the MariaDB version your
installation runs (`mariadb:13.1` for a new one; an older one may keep
`mariadb:11.8`) during an ordinary app update; MariaDB cannot move a data
directory back to an older version. Moving 11.8 to 13.1 is in the
[upgrade guide](UPGRADING.md#0409-mariadb-131).

## 6. Start and check the installation

From the same deployment directory:

```bash
docker compose config --quiet
docker compose up -d
docker compose ps
docker compose logs --tail=100 unihub unihub-db
```

The quiet configuration check catches missing substitutions/YAML errors; it does
not verify password correctness, HTTPS or whether storage permissions work. Avoid
sharing ordinary `docker compose config` output: it expands secrets.

Wait for a database connection, schema readiness and a healthy app. Open your
configured **HTTPS** address and sign in with the bootstrap credentials. Check
Settings/Admin before enabling signups; new installations default to disabled
signup. Then add mail accounts using their separate IMAP/SMTP credentials inside
the app. Mail-provider credentials are not installation secrets.

Choose Download or server-following Sync deliberately; read [mail modes](MAIL_MODES.md).
Save the backup key when Admin › Backups asks, and restore a backup on a
spare installation before relying on it. Keep a separate consistent copy of
database, uploads and secrets as well.
Configure notifications and offline reading separately on each device. Push keys
are generated by the app; you do not need to supply VAPID keys at installation.
`VITE_API_URL` is a frontend build setting; changing it in `.env` does not rebuild
the published image. That image already uses its bundled `/api` proxy.

The API's log lines read `[AREA] message key=value …`. A line written while a
request was handled ends with its `request_id`; a request that failed with a
server error returns the same id in its response (`requestId`, and the
`X-Request-Id` header on every response), so `docker compose logs unihub | grep
<id>` finds what happened. `UNIHUB_LOG_FORMAT=json` in `.env` writes one JSON
object per line instead, for a log collector.

The server also writes its log to `logs/` in the uploads volume: a file a
day, at most 60 MB, kept 14 days and in no backup ([App log](SECURITY_AND_LOGS.md#the-app-log)).
`UNIHUB_LOG_LEVEL=debug` in `.env` (Compose passes it as `LOG_LEVEL`) starts
in Debug for 24 hours from each start; Admin › Logs sets the level without a
restart.

## Calls between networks

Two devices on the same network, an office or a VPN, call each other
directly. When two devices cannot connect directly, a phone on mobile data
and a computer at home for example, the call's sound goes through UniHub's
own web connection, encrypted on the two devices: no port to forward and
nothing to configure in UniHub, but **the reverse proxy in front of UniHub
must pass WebSockets** for `/api/`. What each proxy needs is in
[Upgrading](UPGRADING.md#0351-calls-between-networks); Server settings ›
Calls says "Calls between networks: working" once it does. A group chat's
call always goes that way, also on one network. Browsers without WebCodecs
audio (Firefox on Android, Safari before 26) call directly only and take no
part in group calls ([Chat](CHAT.md#calls)).

The relay for calls (coturn) was removed in 0.36.0. The `TURN_` variables
do nothing now: remove them, and close ports 3478 and 49160 to 49200; the
log and Server settings › Calls say so while one is still set
([Upgrading](UPGRADING.md#0360-group-calls)).

**What it costs.** Calls between two people go through UniHub only without
a direct path; group calls always do. The sound passes through the server,
encrypted end to end so it cannot hear it: each device sends about
70 kbit/s (24 kbit/s of sound plus the frames' and the connection's
overhead) and receives that from everyone else in the call, and the server
sends each person's sound to every other one. A call of 8 people takes up
to about 4 Mbit/s of the server's upload, so a home line with 10 Mbit/s up
carries two, and a phone needs about half a megabit down to hear seven
others. UniHub carries up to 400 streams at once, a call of n people
counting n × (n − 1), and up to 200 sockets, one per device in a call: 7
full group calls, or 100 calls between two people (the socket limit; the
streams alone would allow 200).

## Common problems

| Symptom | Check |
| --- | --- |
| Compose says a variable is required | All six required `.env` fields are populated and `.env` is beside the Compose file. |
| `UniHub needs MariaDB … but the database server reports …` | The app was pointed at a MySQL database. Since 0.16.0 UniHub needs MariaDB; see the [upgrade guide](UPGRADING.md#0160-mariadb). |
| Repeated database connection failures | Matching DB password, correct existing volume, MariaDB logs and startup time. Editing initialization variables does not change an existing database password. |
| `The database has tables or data but no upgrade history` | The database is not empty and either was not set up by UniHub or has lost its `schema_migrations` table (restore it from a backup of that database). Otherwise use an empty database. |
| Missing/placeholder secret or short bootstrap password | Supply real generated keys and a bootstrap password of at least 12 characters. |
| Invalid `TRUSTED_PROXY_CIDRS` | Use IPs/CIDRs only, not hostnames or URLs. Keep the loopback entries. |
| Page loads but API returns `Origin not allowed` | Exact HTTPS scheme, hostname and port in Compose's `ALLOWED_ORIGINS`; restart/recreate the app after changing its environment. |
| Sign-in seems successful but session disappears | Use HTTPS with a trusted certificate; production cookies are secure. |
| Private mail server is blocked | Check its intended DNS/IP, then configure a narrow `TRUSTED_MAIL_HOSTS` exception. |
| Existing installation looks empty | Stop and inspect project name and volume mappings. Do not delete volumes or reinitialize data. |
| Uploads fail | Check `/app/uploads` permissions/free space and outer proxy request limits. The outer proxy must allow the payload sizes/timeouts you intend to use. |

For ordinary configuration edits to an existing deployment, keep keys/data and use
`docker compose up -d` to apply changed container settings. A plain container
restart does not apply edited environment definitions. For version changes, follow
the [upgrade guide](UPGRADING.md).

## Changing the encryption key

Saved mail and calendar passwords, authenticator keys, subscription addresses
and the push private key are encrypted with `ENCRYPTION_KEY`. To replace the key
(for example after it was exposed):

1. Run "Back up now" in Admin › Backups.
2. Set `UNIHUB_ENCRYPTION_KEY_PREVIOUS` to the current key and
   `UNIHUB_ENCRYPTION_KEY` to a new random value, then restart UniHub.

Stored values are read with the new key and then with the previous one, so
nothing has to be entered again; everything saved from then on uses the new
key. Values are not rewritten in bulk yet: keep the previous key set as long as
any value stored before the change remains.
The backup key the server made, and the keys a restore brought, are sealed
again with the new key at the start; backups keep their key. A backup made
from then on carries both keys.

