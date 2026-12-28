---
id: account-ai-access
section: account
title-user: Connect an AI app to your UniHub
title-admin: AI access: rules, sign-in and the reverse proxy
search: assistant, AI assistant, Model Context Protocol, Claude, ChatGPT, Copilot, Gemini, agent, chatbot, LLM, artificial intelligence, integration, automation, plug-in, extension, let AI read my email, summarise my inbox, GDPR, AI Act
---

## user

This needs two-factor authentication on your UniHub account.

1. Open **Settings** and choose **AI access**.
2. Under **Connect an AI app**, press **Copy**.
3. In the AI app's settings, look for "connectors"; some apps say "custom connector" or "MCP server". Add a new one and paste the address as its URL.
4. The AI app opens UniHub's page **Connect an AI app**. Sign in if UniHub asks. Check the app's name and address, and go on only if you started this yourself.

**What you allow**

With **Read**, the app passes what it reads to the company behind it. For **Mail**, that includes the attachments. With **Read and write**, it also changes entries in your name. It sends email in your name too, unless your administrator allows drafts only. Hidden instructions in an email can make it do this unasked. Allow as little as it needs, for a short time. Chat stays closed to it.

5. Under **What it may do**, choose **Off**, **Read** or **Read and write** for each kind of data.

![What it may do on the page Connect an AI app: Off, Read or Read and write for Mail, Contacts, Calendar and ToDo, and Recordings.](img:account-ai-access-levels)

6. Under **How long**, choose when the connection ends.
7. Enter your **Password** and an **Authentication code** you have not used yet, tick **I understand.** and press **Connect**.

UniHub sends you back to the AI app and lists it under **Connections**.

### If it does not work

- No **AI access** in **Settings**: your administrator has not allowed it for you.
- After you sign in, UniHub shows its start page: signing in took more than ten minutes, or you did it in another tab. Start again in the AI app.
- The AI app does not see a picture that is shown inside an email's text: it gets only the files listed as attachments.

Related: [Change what an AI app may do, or end its connection](help:account-ai-access-connections) · [Set up two-factor authentication](help:account-two-factor)

## admin

Admin › Policies › **AI access**.

### The rules

- **AI access**: on or off, installation only. Needs the Activity log on. Turning it on asks for the address AI apps reach UniHub at, from `ALLOWED_ORIGINS`. Turning it off revokes nothing; calls are refused while it is off.
- **Most a connection may do**: Read (default) or Read and write. The four rows below it can only lower it.
- **Mail for AI**, **Contacts for AI**, **Calendar and ToDo for AI**, **Recordings for AI**: Read and write (default), Read or Off. Mail includes the attachments, also for connections made before 0.50.0. Recordings include the audio.
- **May AI assistants send mail and invitations?**: drafts only, with UniHub's notice (default), or without notice. The notice is the first line "An AI assistant sent this message on behalf of <name>."
- **Administrator AI access**: off by default, installation only.
- **Longest connection**: 7, 30, 90 (default) or 180 days.
- **Connections per person**: 1, 2, 3 (default), 5 or 10. Lowering it revokes the least recently used at once.

A group can make **Most a connection may do** and the four data rows stricter, and the strictest applies: a group with the four data rows Off keeps its members out. The other rules are for everyone only. A change reaches live connections at their next call.

### How it works

- A person connects with their password and a fresh two-factor code. Chat is never reachable.
- The Connect page works in a browser that lacks the app lock you require. UniHub itself still asks that browser for the lock.
- UniHub is its own OAuth 2.1 server: dynamic client registration, PKCE S256, access tokens of 1 hour, rotating refresh tokens.
- MCP is `POST /api/mcp` only, without streams or sessions. Session cookies never count there.
- The reverse proxy must pass `/.well-known/oauth-*` and `/api/mcp`. While **AI access** is off, `/.well-known/oauth-*` answers 404 and `/api/mcp` answers 401.

### When it fails

- "AI access is not available": the rule **AI access** is off, or the person's groups and modules leave nothing to connect. With the rule off, Settings › AI access is listed only while a connection is left to revoke.
- "You have no free AI connection": the person is at **Connections per person**.
- The person signs in and lands on the start page: the sign-in took more than ten minutes or happened in another tab. They start again in the AI app.
- An AI app never reaches the Connect page: check the two paths at the reverse proxy.

More: [AI access: the administration connection, prompt injection and the logs](help:account-ai-access-connections)
