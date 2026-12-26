# UniHub

UniHub is a self-hosted web, Android and iPhone app for mail, calendars, tasks, contacts, recordings, team chat and voice calls. Connect the mailboxes and calendars you already use, and run UniHub's own shared calendars, task lists, address books and chat on your server. UniHub is a client for your existing mail service, not a mail server.

**[See UniHub in action](https://rus.family/unihub/)** · **[Install on TrueNAS](https://apps.truenas.com/catalog/unihub_community/)** · **[Install with Docker Compose](docs/INSTALLATION.md)**

The product page is the best place to get a feel for the app. It may show an earlier build; see the [changelog](CHANGELOG.md) for what has shipped.

<a id="who-is-this-for"></a>
<a id="what-you-can-do"></a>

## What you get

- Mail and calendars from accounts you already have, alongside shared tools that run inside UniHub.
- End-to-end encrypted UniHub chat and voice calls. **Ordinary mail, calendar and other server data are not end-to-end encrypted.** See [what is protected](docs/ENCRYPTION.md).
- A browser app for desktop and mobile, an [Android app](docs/ANDROID.md) that can receive notifications directly from your UniHub server, and an [iPhone app](docs/IOS.md) (iOS 26 or later; not in the App Store yet, see the [install guide](docs/IOS.md#install-with-sideloadly)).
- In English or German, as each person chooses or their device says ([Languages](docs/LOCALISATION.md)).

[Complete feature reference](docs/FEATURES.md) · [Limitations](docs/LIMITATIONS.md) · [Road to 1.0](docs/ROADMAP.md)

## How it compares

| If you use… | What changes with UniHub |
| --- | --- |
| Outlook, Gmail or Thunderbird | Keep your existing mailbox. UniHub is a web client you host alongside its shared tools, not a replacement for the provider. |
| Signal or WhatsApp | UniHub provides encrypted chat and calls between users on the same UniHub server. You run that server; it does not connect to Signal, WhatsApp or phone numbers. |
| Slack or Teams | UniHub combines team chat and calls with mail, calendars and tasks you manage on your own server. It is not a drop-in replacement for their integrations. |

<a id="install-start-here"></a>

## Install

- **TrueNAS SCALE:** Find **UniHub** in the [Community catalog](https://apps.truenas.com/catalog/unihub_community/) and follow the [TrueNAS guide](docs/TRUENAS_INSTALLER.md).
- **Docker Compose:** Start with the [installation guide](docs/INSTALLATION.md) and the [supplied Compose file](docker-compose.yml). It runs UniHub and MariaDB; plan for persistent storage and an HTTPS reverse proxy. The UniHub image is `ghcr.io/mrksrus/selfhost-unihub`.
- **Already running UniHub?** Read the [upgrade guide](docs/UPGRADING.md) before updating. For 0.15.x or older, follow the [MySQL-to-MariaDB migration notes](docs/UPGRADING.md#0160-mariadb) before pulling a newer image.

<a id="keep-your-data-recoverable"></a>

> [!CAUTION]
> **Backup and restore are ALPHA.** They need substantially more testing. Do not rely on UniHub's backup as your only copy. Keep independent, consistent backups of the database, uploads, deployment configuration and secrets. See [Backups and data recovery](docs/DATA_RECOVERY.md).

> [!WARNING]
> **Download mode is experimental and may be removed in a future release.** It is not a backup or dependable export. Leave provider deletion off for mail you need to keep; deleting the provider copy can leave UniHub with the only copy. See [Download vs. Sync](docs/MAIL_MODES.md).

<a id="encryption-honestly"></a>
<a id="limitations"></a>
<a id="help-and-documentation"></a>

## Documentation, licence and support

[Features](docs/FEATURES.md) · [Limitations](docs/LIMITATIONS.md) · [Encryption and privacy](docs/ENCRYPTION.md) · [Administration](docs/AUTH_ADMIN_SETTINGS.md) · [Development](docs/DEVELOPMENT.md)

UniHub is pre-1.0 and AI-written. It has not had an independent professional security audit. For bugs, [open an issue](https://github.com/mrksrus/selfhost-unihub/issues) with your version and steps to reproduce; remove personal data and secrets. Report security issues [privately](https://github.com/mrksrus/selfhost-unihub/security/advisories/new); see the [security policy](.github/SECURITY.md).

<a id="project"></a>

Project-owned code is **source-available**, not open source: [PolyForm Noncommercial 1.0.0](LICENSE) from v0.10.1. Private noncommercial use and the purposes expressly permitted by the licence are allowed. Business use outside those terms requires a separate licence. [Licensing details](licenses/LICENSING.md).
