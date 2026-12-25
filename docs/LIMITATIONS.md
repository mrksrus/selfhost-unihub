# UniHub limitations

[Back to UniHub](../README.md) · [Features](FEATURES.md) · [Encryption and privacy](ENCRYPTION.md) · [Road to 1.0](ROADMAP.md)

> [!CAUTION]
> **Backup and restore are ALPHA and need substantially more testing.** Keep an independent, consistent backup of your database, uploads, deployment configuration and secrets as well. See [Backups and data recovery](DATA_RECOVERY.md).

> [!WARNING]
> **Download mode is experimental and may be removed in a future release.** It is not a backup or dependable export. Keep the provider copy of mail you need. See [Mail modes](MAIL_MODES.md#download).

- **Google sign-in is experimental.** Mail and calendars of a mailbox signed
  in at Google were built to Google's documentation and have not been tested
  against a real Google account yet ([Google](GOOGLE.md)).
- **Microsoft 365 is experimental.** Mail and calendars of a Microsoft 365
  mailbox were built to Microsoft's documentation and have not been tested
  against a real Microsoft organisation yet
  ([Microsoft 365](MICROSOFT_365.md)).
- **S/MIME is experimental.** Signing, encrypting and opening encrypted mail
  were built to the S/MIME standards on OpenSSL and have not been tested
  against Outlook, Thunderbird or a real organisation's certificates yet
  ([S/MIME](SMIME.md)).
- **Exchange on-premises calendars are experimental.** They were built from
  Microsoft's documentation and have never been tested against a real
  Exchange server ([Exchange on-premises](EXCHANGE.md)).
- **Sign-in at the provider for Google and Microsoft 365 only.** Other mail
  and calendar servers take a password, usually an app password (iCloud,
  Fastmail, Yahoo). Google needs an OAuth client the administrator creates
  at Google ([setup](GOOGLE_SETUP.md)); with private Google accounts it
  serves up to 100 people, each of whom confirms Google's "unverified app"
  page once. Microsoft 365 needs an app registration at Microsoft
  ([setup](MICROSOFT_365_SETUP.md)).
  **Outlook.com mail cannot be connected:** Microsoft accepts only its own
  sign-in for IMAP there since September 2024, and private Microsoft
  accounts are not supported. The mail of an Exchange server an
  organisation runs itself may work if it allows IMAP and SMTP with a
  password; this has not been tested.
- **Calendars** sync two ways over CalDAV (Google's too, for a mailbox
  signed in at Google; shared Google calendars once ticked at Google) and,
  for Microsoft 365, Microsoft Graph, and for an organisation's own Exchange,
  Exchange Web Services with the mailbox's name and password (not behind a
  sign-in page, multi-factor or a client certificate). Outlook.com calendars
  are read-only subscriptions, tasks do not sync with CalDAV, and invitations are neither synced nor sent; meetings
  in synced calendars are shown and not changed. [Calendar limits](CALENDAR.md#limitations)
- **Contacts** do not sync with any provider (no CardDAV, Google or Exchange).
  They move by vCard or CSV import and export, and the Android app syncs them
  with the phone's contacts both ways.
- **Inside the organisation, no outside sync is needed:** local calendars and
  task lists, shared with people and groups, the company directory, shared
  address books and groups work within UniHub.
- **The iPhone app shows notifications and rings calls only while it is
  open**, and it is installed with Sideloadly, not from the App Store. The web
  app added to the Home Screen from Safari gets notifications while closed
  through Apple's push service (encrypted for the device). See
  [iPhone app](IOS.md#limits).
- **One application container.** Several API replicas are not supported.
  Sign-up has no email verification, two-factor authentication is TOTP with
  recovery codes (no passkeys), and browser notifications are not guaranteed
  on every browser and OS. The feature guides list further limits.

- **Calls are between UniHub users.** Ordinary phone calls, SMS and chat between different UniHub servers are not supported. See [Chat and calls](CHAT.md).
