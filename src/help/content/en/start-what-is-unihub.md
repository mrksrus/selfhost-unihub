---
id: start-what-is-unihub
section: start
title-user: Find out what UniHub is
title-admin: What UniHub is and what runs where
search: about, introduction, explained, what is this, groupware, workspace, office suite, self-hosted, own cloud, private cloud, alternative to Google Workspace, alternative to Microsoft 365, who runs this, where is my data, architecture, components, Docker, database
---

## user

UniHub is one place for your email, calendar, tasks, contacts, chats, calls and recordings. You sign in once and find them on every device you use.

- Your organisation runs UniHub itself. The person who looks after it is your administrator.
- You keep the email addresses you have. You add your accounts, for example Gmail, and read your email in UniHub.
- You open UniHub in a browser, or as an app on an Android phone or an iPhone.

Related: [See what you can do with UniHub](help:start-what-can-i-do) · [Find your way around](help:start-pages) · [Put UniHub on your phone or computer](help:start-install)

## admin

One installation serves one organisation: mail, contacts, calendars, tasks, chat, calls and recordings, behind one sign-in per person.

### What runs where

- The server: one app container and one MariaDB container (10.11 or later). Nginx serves the pages and passes `/api/*` to the API. Files and backups are under `/app/uploads`. See [Server settings, storage and the environment](help:admin-server-settings).
- One API process. Mail and backup work is coordinated inside it, so a second replica is not safe.
- The web page: every screen is a page of this server, in a browser or as an installed web app. See [Installing: the web app and the Android app](help:start-install).
- The Android app: a thin shell around the same pages, built into the server's image and downloaded from the server. See [The Android app: download, signing and updates](help:apps-android).
- The iPhone app: the same kind of shell. It is not in the App Store and the server does not carry it; each build is on the project's GitHub releases. See [The iPhone app and the server](help:apps-iphone).
- Outbound connections: each person's mail services (IMAP, SMTP) and calendar services (CalDAV, Microsoft Graph, Exchange EWS, calendar subscriptions); Google and Microsoft, for sign-in and meeting invitations; the SMTP server set for server mail; the browsers' push services (Web Push). When someone opens an email, the server also fetches that email's remote images, unless the person has blocked them.
- Chat is end-to-end encrypted: the server stores it and cannot read it. See [Chat: retention and what an administrator cannot read](help:admin-chat).

### Where to go next

[What an administrator can do](help:start-what-can-i-do) · [The Admin area, administrators and the owner](help:admin-overview) · [Backups and restore](help:admin-backups) · [Versions, updates and the health address](help:admin-updates)
