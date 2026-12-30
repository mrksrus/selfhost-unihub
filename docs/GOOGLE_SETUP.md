# Setting up Google sign-in

**EXPERIMENTAL: Google sign-in has not been tested against a real Google account yet.** It was built to Google's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without a Google OAuth client is not affected. The steps below follow Google's documentation; a screen or a name may differ from what you see.

This guide is for the administrator who sets UniHub up so that people can
connect their Gmail or Google Workspace mailboxes by signing in at Google.
You create an *OAuth client* for UniHub in the Google Cloud console, enter it
in UniHub once, and every person on the server may then connect a Google
account. What people get from it, and what is not supported, is in
[Google](GOOGLE.md).

It takes about 15 minutes. Keep two browser tabs open: one with UniHub, one
with Google. The steps follow Google's documentation; Google renames its
screens from time to time, so a name may differ from what you see.

## Which kind of app

At Google you choose who may sign in with your client. UniHub cannot widen or
narrow that choice, and nothing in UniHub limits who on the server may
connect. Choose by who will connect:

| Kind at Google | For | Who can connect | What people see |
| --- | --- | --- | --- |
| **Internal** | A Google Workspace organisation | Everyone in the organisation, nobody outside it | Google's ordinary consent page |
| **External, in production** | Private Google accounts (gmail.com), a family, a small team | Anyone with a Google account, up to **100 people** over the project's lifetime | Once per person, Google's page "Google hasn't verified this app" before the consent page |
| **Personal** | A server with one person | Only the Google account that created the client | No warning |
| External, **in testing** | Nobody | Listed test users only | **Do not use it: Google ends every sign-in after 7 days**, and people have to sign in again each week |

**Internal** needs a Google Workspace organisation and an account in it that
may create projects. **External, in production** is the kind for private
accounts. It is not verified by Google, and need not be: Google exempts apps
with fewer than 100 people and asks every person to confirm once that they
trust the app. Verification, which a public app with mail access needs, takes
a yearly security assessment by an assessor Google approves; it is not meant
for a self-hosted server, and UniHub does not need it.

**Personal** is the shortest way for a server only you use. It cannot be
changed later, and nobody else can connect through it.

Server settings › **Google** in UniHub shows the same four kinds under **Who
can connect**.

## Before you start

- **UniHub at a domain name over HTTPS.** Open UniHub at the address people
  use, over HTTPS. That address must be one of the server's `ALLOWED_ORIGINS`
  ([installation](INSTALLATION.md)). Google sends people back only to an
  HTTPS address under a real domain name: not to an IP address, and not to a
  name such as `unihub.lan`, `nas.local` or a single word, whose ending is not
  a public domain ending. UniHub refuses an IP address or a name without a
  dot; Google refuses the rest when you paste the address.
- **A server on a local network works.** Google never calls UniHub; only the
  person's browser does. So a server that is not reachable from the internet
  can use the sign-in, as long as people open it at such a name: a name in a
  domain you own that points at the server's private address (with a
  certificate obtained by DNS validation), or the name a VPN gives under a
  public domain ending.
- **In UniHub**, an administrator account (the owner or an administrator).
- **At Google**, a Google account to create the project with. For
  **Internal**, an account of the organisation; to trust the app or allow
  IMAP there, an administrator of the organisation.

## 1. Copy the redirect address from UniHub

In UniHub, open **Settings**, then under **Server** choose **Server
settings**. Under **Mail providers**, the row **Google** reads "Not set up".
Choose **Set up**.

The section **Redirect address** shows the address Google must send people
back to, for example:

    https://hub.example.com/api/oauth/google/callback

Choose **Copy**. If the server has several allowed addresses, pick the one
people open UniHub at under **UniHub's address** first; the redirect address
follows it.

If the section says "Google only sends people back to an HTTPS address under
a domain name…", UniHub is not open at such an address. Open it at one and
start again; until then nothing can be saved.

## 2. Create the app at Google

**Internal** and **External**:

1. Open the Google Cloud console at <https://console.cloud.google.com>.
   Create a project (the project list in the top bar, **New project**), named
   `UniHub` or what your people know the server as, and select it.
2. Open **Google Auth Platform** (in the menu, or search for it) and choose
   **Get started**.
3. **App information**: the **App name** people see on Google's pages, and a
   **User support email**.
4. **Audience**: **Internal** for a Google Workspace organisation,
   **External** for private Google accounts.
5. **Contact information**: an address Google writes to about the project.
6. Agree to Google's policy and choose **Create**.

**Personal** (a server with one person) instead: open
<https://console.cloud.google.com/auth/overview/personal>, signed in with the
Google account whose mailbox you want in UniHub. Google's pages describe this
page as creating the project and the client in one step: choose the
application type **Web application**, paste the redirect address under
**Authorized redirect URIs**, accept the terms and go on to
[step 4](#4-copy-the-client-id-and-secret). If your console does not offer
it, create an **External, in production** app as above instead.

## 3. Create the client

1. In **Google Auth Platform**, open **Clients** and choose **Create
   client**.
2. **Application type**: **Web application**.
3. **Name**: `UniHub`.
4. Under **Authorized redirect URIs**, choose **Add URI** and paste the
   address from step 1 exactly, with `https://` and without a slash at the
   end. Google compares it letter by letter.
5. Choose **Create**.

Google says that a change to the redirect address can take from five minutes
to a few hours to apply.

## 4. Copy the client ID and secret

Google now shows the **Client ID** (it ends in
`.apps.googleusercontent.com`) and the **Client secret**. Keep Google's
dialog open until step 7, or copy both into your password manager: Google
shows the secret only at this moment. If you missed it, add a new secret to
the client ([Replacing the secret](#replacing-the-secret)).

## 5. Enable the CalDAV API and the Google Calendar API

UniHub reaches the calendars through Google's CalDAV, and creates a calendar
or sets a calendar's colour through the Google Calendar API. Google switches
each on per project.

1. In the console, open **APIs & Services** › **Library**.
2. Search for **CalDAV API**, open it and choose **Enable**.
3. Search for **Google Calendar API**, open it and choose **Enable**.

Without the CalDAV API, mail works and turning on a mailbox's calendar is
refused. Without the Google Calendar API, calendars sync, but creating one
and changing a colour are refused. Neither asks anyone to sign in again.
Google's pages do not say whether IMAP needs the **Gmail API** enabled too.
If the first sign-in is refused with "Google refused IMAP for this mailbox"
although IMAP is allowed, enabling the **Gmail API** the same way is the
thing to try.

## 6. Publish the app (External only)

An **External** app starts in **Testing**, where Google ends every sign-in
after 7 days.

1. In **Google Auth Platform**, open **Audience**.
2. Under **Publishing status**, choose **Publish app** and confirm. The status
   becomes **In production**.
3. Do not submit the app for verification.

Under **Data Access** you may add the scopes UniHub asks for, so the project
lists them: `https://mail.google.com/` and
`https://www.googleapis.com/auth/calendar` (and `openid`, `email`). UniHub
asks for them at each sign-in either way.

## A Google Workspace organisation

For an **Internal** app, an administrator of the organisation checks two
things in the Google Admin console (<https://admin.google.com>):

- **Apps that reach Gmail and Calendar.** Where the organisation restricts
  which apps may use Google's services, mark UniHub trusted under
  **Security** › **API controls** (the client ID from step 4 finds it).
  Otherwise people's sign-ins are refused with "Your organisation's Google
  administrator has to allow UniHub first."
- **IMAP.** The organisation decides whether its people may use IMAP, in
  Gmail's end-user access settings. If UniHub says "Google refused IMAP for
  this mailbox. In an organisation, IMAP has to be allowed for it.", allow it
  there.

Private Google accounts need neither: Gmail has IMAP on for every account.

## 7. Enter the client in UniHub

Back on **Server settings** › **Google** in UniHub, under **OAuth client**:

| Field | What to enter |
| --- | --- |
| **Client ID** | From step 4, ending in `.apps.googleusercontent.com` |
| **Client secret** | From step 4 |

Choose **Save…**, enter your UniHub password and choose **Save
registration**. The secret is stored encrypted and never shown again; the
field reads "Saved", and leaving it empty later keeps it.

UniHub has no Test button for Google: Google cannot check a secret without a
person signing in. The first sign-in is the test.

## The first sign-in

Connect your own mailbox from UniHub in a browser:

1. Open **Mail** and choose **Add mail account** (the **+** beside the
   accounts).
2. **Email Provider**: **Gmail (sign in with Google)**. The address, password
   and server fields go away.
3. Choose the mail mode and the rest as for any account, and tick **Sync the
   calendar too** for the mailbox's calendars.
4. Choose **Sign in with Google**. Google's page opens in the same tab.
   Choose the Google account.
5. **External, in production** only: Google shows "Google hasn't verified
   this app". This is expected for a self-hosted server. Choose
   **Advanced**, then the link that goes on to your app's name. Each person
   meets this page once; tell them before they connect, because UniHub's
   screens do not.
6. Google lists what UniHub asks for. Leave everything ticked: without mail
   nothing connects, without the calendar the mailbox connects without its
   calendars. Confirm.
7. Google sends you back to Mail, which says "Google mailbox connected".
   Mail appears as the first sync finishes.

When this works, the redirect address, the client and IMAP are right. Send a
message to check sending. Calendars others share with you appear once you
tick them at
[calendar.google.com/calendar/syncselect](https://calendar.google.com/calendar/syncselect).

In the Android app, Google's page opens in the phone's browser. Unless that
browser is signed in to UniHub as the same person, it first shows a UniHub
page "Connect a Google mailbox" that names the UniHub account the mailbox is
connected to; choose **Continue to Google**. At the end the browser says
"Google mailbox connected. Go back to UniHub."; the app shows the mailbox.

## Messages and what they mean

**On the Google page in UniHub**

| Message | Meaning and what to do |
| --- | --- |
| Google only sends people back to an HTTPS address under a domain name… | This page was opened at an IP address, a name without a dot, plain HTTP or an address not in `ALLOWED_ORIGINS`. Open UniHub at its HTTPS name. |
| Enter the Client ID from Google (it ends in .apps.googleusercontent.com). | The field holds something else, often the secret or the project's number. |
| The saved address, … is no longer one of this server's. … | See [Moving UniHub to another address](#moving-unihub-to-another-address). |
| Google refuses the client ID or secret. Enter them again; connected mailboxes wait and resume by themselves. | Google refused the client at a sign-in or a renewal. "Refused since" gives the date. Check the client at Google, or [replace the secret](#replacing-the-secret). |
| … connected mailboxes will have to sign in again. Confirm to continue. | You changed the client ID or are removing the client. See [Another client](#another-client) and [Removing the client](#removing-the-client). |

The Server settings row **Google** repeats a refusal, and every administrator
gets the notification "Google sign-in" at most once a day while Google
refuses the client.

**When someone signs in**

| Message | Meaning and what to do |
| --- | --- |
| Google sign-in is not set up on this server. … | No client is saved. Administrators get a link to this page. |
| Google did not give UniHub access to mail. Sign in again and leave the mail permission ticked. | The person unticked the mail permission on Google's page. Nothing was saved. |
| Mail connected, calendar not connected | The person unticked the calendar permission. Turning the calendar on in the account's settings is refused and offers **Sign in with Google again**. |
| Your organisation's Google administrator has to allow UniHub first. | The organisation restricts the app ([Workspace](#a-google-workspace-organisation)). |
| Sign-in was cancelled. | The person declined on Google's page. The page that says so has the link **Back to UniHub**, as every "mailbox not connected" page in the browser or installed app the sign-in started in. |
| You signed in at Google as …, not as the owner of this mailbox. | On **Sign in again** or **Sign in with Google instead**, the person chose another Google account. Sign in with the mailbox's own. |
| The sign-in expired. Start it again. / This link has expired / This sign-in has expired | More than ten minutes passed, the link was used already, or the server restarted meanwhile. Start again from UniHub. |
| The UniHub session that started the sign-in has ended. | The person signed out of UniHub, or the session expired, during the sign-in. |
| The sign-in did not come back to the browser it was started in. | Google's answer reached another browser than the one that went to Google. Start again and finish in the same browser. |
| Another UniHub account is signed in here | The phone's or computer's browser is signed in to UniHub as someone else. Sign out there, or start from that account. |
| Google refused IMAP for this mailbox. In an organisation, IMAP has to be allowed for it. | Allow IMAP for the person ([Workspace](#a-google-workspace-organisation)), or try the Gmail API ([step 5](#5-enable-the-caldav-api-and-the-google-calendar-api)). Nothing was saved. |
| Google refused the client ID or secret of the registration. … | See [Replacing the secret](#replacing-the-secret). |
| Google has not verified this address yet. Verify it in your Google account, then sign in again. | The Google account's address is not verified at Google. Nothing was saved. |
| Google refused the sign-in. | Another refusal at Google. Try again; if it stays, check the client at Google. |

Some errors show on Google's own page before the person gets back:

| Google says | Meaning |
| --- | --- |
| Google hasn't verified this app | Expected for **External, in production** ([the first sign-in](#the-first-sign-in), step 5). |
| `redirect_uri_mismatch` | The redirect address at Google differs from the one UniHub shows. Copy it again (step 1), paste it at Google (step 3), after a move too, and allow Google a few minutes. |
| `org_internal` | The app is **Internal** and the person's account is not in the organisation. |
| `client_user_mismatch` | The app is **Personal** and someone other than its creator signed in. |
| `access_denied` while the app is in Testing | The app is still in **Testing** and the person is not a listed tester. Publish it (step 6). |

**Later, for a connected mailbox**

| Message | Meaning and what to do |
| --- | --- |
| Sign in to *address* again (notification), "This mailbox waits for you to sign in at Google again." (account settings) | Google ended the sign-in: the person changed their Google password or removed UniHub's access, it was unused for six months, or the app is still in Testing (7 days); [all causes](GOOGLE.md#sign-in-again). The person chooses **Sign in again**. Mail and changes made meanwhile are kept. |
| Google refused sending from this mailbox. In an organisation, IMAP and SMTP have to be allowed for it. | As IMAP above. |
| Google did not let UniHub reach your calendars. … | The calendar permission was not given (the section offers **Sign in with Google again**), or the CalDAV API is not enabled (step 5). |
| Google refused: the Google Calendar API is not switched on for this server's Google registration. … | Creating a calendar or changing a colour needs the Google Calendar API ([step 5](#5-enable-the-caldav-api-and-the-google-calendar-api)). Nothing was saved; calendars go on syncing. |

## Replacing the secret

1. At Google, open **Google Auth Platform** › **Clients**, choose the client
   and **Add secret**. A client can hold two secrets at once.
2. In UniHub, on **Server settings** › **Google**, paste the new secret into
   **Client secret**, choose **Save changes…** and enter your password.
3. At Google, disable the old secret, then delete it.

Connected mailboxes are not affected: their sign-ins belong to the client ID,
not to the secret. After Google refused the secret, the same steps apply, and
the waiting mailboxes resume by themselves.

Google deletes a client that nobody used for six months, with a mail to the
project's contacts 30 days before. A server with one connected mailbox uses
it every hour.

## Moving UniHub to another address

1. Add the new address to `ALLOWED_ORIGINS` and restart UniHub.
2. Open UniHub at the new address and go to **Server settings** › **Google**.
   While the old address is no longer allowed, the page says "The saved
   address … is no longer one of this server's". Choose the new address under
   **UniHub's address** if there are several.
3. Copy the redirect address it now shows.
4. At Google, add it to the client's **Authorized redirect URIs** (step 3),
   next to the old one.
5. In UniHub, choose **Save changes…**. Sign-ins now run on the new address.
6. Once nobody uses the old address, remove it at Google.

Connected mailboxes are not affected. A sign-in under way while you save in
step 5 has to be started again.

## Another client

Entering another **Client ID** (a new client, or one in another project)
means every connected mailbox has to sign in again: their sign-ins belong to
the old one. UniHub names their number and asks you to confirm before it
saves. Their mail is kept. This is also the way from one kind of app to
another where Google does not let you change it, as for **Personal**.

## Removing the client

**In UniHub**, **Remove…** under **Status**, with your password (and the
number of connected mailboxes to confirm), removes the client from the
server. Nobody can sign in with Google afterwards, and connected mailboxes
stop syncing and sending and wait, with their mail kept. Entering a client
with the same client ID again lets them go on.

**At Google**, deleting the client (or the project) ends every mailbox's
access at once; they would have to sign in again through a new client.

UniHub does not withdraw its access at Google when a person removes a
mailbox from UniHub. Their access ends with the client, or when the person
removes UniHub in their Google account.
