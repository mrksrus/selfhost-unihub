---
id: admin-google-sign-in
section: admin
title-admin: Google sign-in for mailboxes
search: OAuth, Google login, Gmail login, credentials, client ID, client secret, redirect URI, callback URL, Google Cloud console, consent screen, unverified app, Workspace, G Suite, Gmail, redirect_uri_mismatch, org_internal, access_denied, scopes, publish app
---

## user

If **Gmail (sign in with Google)** is not set up, ask your administrator to set it up.

## admin

People connect a Gmail or Google Workspace mailbox and its calendars by signing in at Google. UniHub needs an OAuth client of your own at Google for that.

**In UniHub, first**

1. Open UniHub at the HTTPS address people use, a domain name listed in `ALLOWED_ORIGINS`.
2. Admin › Server settings › Mail providers › Google › **Set up** (later **Open**). If several addresses are offered, choose one under **UniHub's address**.
3. Press **Copy** under **Redirect address**.

**At Google**

1. Create a project and, in it, a Google Auth Platform app. Choose **Internal** if every account is in your Workspace organisation, **External** for accounts outside it. With External, in production, at most 100 people can connect, and each sees "Google hasn't verified this app" once.
2. Create a client of type **Web application** and paste the copied address as **Authorized redirect URI**. Save the client secret now: Google shows it only once.
3. Enable the **CalDAV API** and the **Google Calendar API**.
4. For **External**, choose **Publish app** (In production). In testing, Google ends every sign-in after 7 days. Do not submit the app for verification.

**Back in UniHub**

1. Compare the audience at Google with **Who can connect**. That part only explains; there is nothing to choose in it. **Personal** allows only the account that created the client.

![On UniHub's Google page, Who can connect explains the four kinds of app: Internal, External in production, Personal and External in testing.](img:admin-google-sign-in-who)

2. Enter **Client ID** (it ends in `.apps.googleusercontent.com`) and **Client secret**.
3. Press **Save…**, enter **Your password** and press **Save registration**.
4. Test with a mailbox of your own: Mail › Add mail account › **Gmail (sign in with Google)**. There is no Test button for Google.

### How it works

- Scopes: `openid`, `email`, `https://mail.google.com/`, `https://www.googleapis.com/auth/calendar`, with offline access. One refresh token per mailbox serves IMAP, SMTP, CalDAV and the Calendar API. It goes to no other host.
- Google never calls UniHub; only the person's browser does. A server that is reachable only inside your network works, as long as people open it at an HTTPS domain name.
- UniHub stores the secret encrypted and never shows it again. Leave the field empty to keep it.
- **Remove…** stops the connected mailboxes; their mail is kept. The same Client ID entered again resumes them. With another Client ID, everyone has to sign in to their mailbox again.
- To change a saved registration: **Open**, edit, **Save changes…** and confirm with your password.

### Limits

- Open UniHub over HTTPS at a domain name with a dot in it. At an IP address the registration cannot be saved. HTTP is allowed on localhost only.
- Google deletes a client that is unused for six months. One connected mailbox uses it every hour.

### When it fails

- `redirect_uri_mismatch` on Google's page: the URI at Google is not exactly the **Redirect address**.
- `org_internal` on Google's page: the audience is Internal and the person is outside the organisation.
- `access_denied` on Google's page: the app is External, in testing.
- "Google refuses the client ID or secret. Enter them again; connected mailboxes wait and resume by themselves.": enter both again and save with your password.
- "Your organisation's Google administrator has to allow UniHub first.": the Workspace administrator has to allow the client.
- "Google refused IMAP for this mailbox. In an organisation, IMAP has to be allowed for it.": check IMAP access for the mailbox in Workspace.
- "The sign-in did not come back to the browser it was started in.": start again and finish in the same browser.
- "The saved address, <origin>, is no longer one of this server's.": check `ALLOWED_ORIGINS`. Save the new address in UniHub and change the redirect URI at Google.
