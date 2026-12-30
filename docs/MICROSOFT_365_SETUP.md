# Setting up Microsoft 365 sign-in

**EXPERIMENTAL: the Microsoft 365 connection has not been tested against a real Microsoft organisation yet.** It was built to Microsoft's documentation and is proven only against a stand-in in the automated tests. Parts of it may not work as described here. Try it first with a mailbox and a calendar you can afford to disconnect, and please report what you find. An installation without an app registration is not affected. The steps below follow Microsoft's documentation; a screen or a name may differ from what you see.

This guide is for the administrator who sets UniHub up so that people can
connect their Microsoft 365 mailboxes by signing in at Microsoft. You create
an *app registration* for UniHub in your organisation's Microsoft Entra admin
center, enter it in UniHub once, and allow IMAP and sending for the mailboxes.
What people get from it, and what is not supported, is in
[Microsoft 365](MICROSOFT_365.md).

It takes about 15 minutes. Keep two browser tabs open: one with UniHub, one
with Microsoft. Microsoft renames its screens from time to time; where an
older name is still common, it is given in brackets.

## Before you start

- **UniHub over HTTPS.** Open UniHub at the address people use, over HTTPS.
  That address must be one of the server's `ALLOWED_ORIGINS`
  ([installation](INSTALLATION.md)). Microsoft sends people back only to an
  HTTPS address, so plain `http://` works only for `http://localhost`.
- **In UniHub**, an administrator account (the owner or an administrator).
- **At Microsoft**, an account that may register apps and grant consent for
  the organisation: Cloud Application Administrator, Application
  Administrator or Global Administrator. The first account of a new
  Microsoft 365 organisation is a Global Administrator.
- **For the mailboxes**, an account that may manage users in the
  Microsoft 365 admin center (step 6).

## 1. Copy the redirect address from UniHub

In UniHub, open **Settings**, then under **Server** choose **Server
settings**. Under **Mail providers**, the row **Microsoft 365** reads "Not
set up". Choose **Set up**.

The section **Redirect address** shows the address Microsoft must send
people back to, for example:

    https://hub.example.com/api/oauth/microsoft/callback

Choose **Copy**. If the server has several allowed addresses, pick the one
people open UniHub at under **UniHub's address** first; the redirect address
follows it.

If the section says "Microsoft only sends people back to an HTTPS
address…", UniHub is not open over HTTPS at one of its allowed addresses.
Open it at such an address and start again; until then nothing can be saved.

## 2. Register UniHub at Microsoft

1. Sign in to the Microsoft Entra admin center at
   <https://entra.microsoft.com>.
2. If you can reach several organisations (tenants), switch to the right one
   with the **Settings** icon in the top menu.
3. Go to **Entra ID** › **App registrations** and choose **New
   registration**.
4. **Name**: `UniHub`, or what your people know the server as. They see this
   name on Microsoft's sign-in and consent pages.
5. **Supported account types**: who may sign in. Choose one, and remember
   it: UniHub's **Who may sign in** must be the same (step 7).

   | At Microsoft | In UniHub |
   | --- | --- |
   | **Single tenant only** (Accounts in this organizational directory only) | **This organisation only** |
   | **Multiple Entra ID tenants** (Accounts in any organizational directory) | **Any organisation** |
   | **Any Entra ID Tenant + Personal Microsoft accounts** | **Any organisation and private Microsoft accounts** |

   Choose **Single tenant only** unless people from other Microsoft 365
   organisations use this server. **Personal accounts only** does not work
   with UniHub. Private outlook.com accounts are not supported
   ([Microsoft 365](MICROSOFT_365.md#not-supported)), so the third choice
   gains nothing today.
6. If the form has a **Redirect URI** field, choose the platform **Web** and
   paste the address from step 1. If it has none, you add it in step 3.
7. Choose **Register**.
8. The registration's **Overview** opens. Copy the **Application (client)
   ID** and the **Directory (tenant) ID** into a note. Both look like
   `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.

## 3. Add the redirect address (platform Web)

Skip this step if you entered the redirect address in step 2.

1. In the registration, under **Manage**, choose **Authentication**.
2. On the tab **Redirect URI configuration**, choose **Add Redirect URI**
   (or **Add a platform**).
3. Choose the tile **Web**. Not "Single-page application": UniHub's server
   finishes the sign-in, with the client secret.
4. **Redirect URI**: paste the address from step 1 exactly, with `https://`
   and without a slash at the end. Microsoft compares it letter by letter,
   upper and lower case too.
5. Leave **Front-channel logout URL** empty. The boxes for access tokens
   and ID tokens (implicit grant) are on the tab **Settings**; leave them
   unticked.
6. Choose **Configure**.

## 4. Create the client secret

1. In the registration, choose **Certificates & secrets**, then the tab
   **Client secrets**, then **New client secret**.
2. **Description**: `UniHub`.
3. **Expires**: choose a period. Microsoft allows at most 24 months and
   recommends less than 12. UniHub reminds administrators 30 and 7 days
   before the date and on the day.
4. Choose **Add**.
5. Copy the **Value** of the new secret now, and note the date in its
   **Expires** column. Copy the **Value**, not the **Secret ID**. Microsoft
   shows the value only until you leave the page; if you missed it, delete
   the secret and create a new one.

Microsoft recommends certificates over client secrets for production apps.
UniHub signs in with a client secret only. It stores the secret encrypted,
and only administrators can replace it.

## 5. Add the permissions and grant consent

When someone signs in, UniHub asks for the permissions to sign them in and
stay signed in, read and send their mail, and read and change their calendars
and the calendars others share with them. None of them needs an administrator's consent by itself, but
granting it for the organisation means nobody is asked, and some
organisations do not let people consent themselves.

1. In the registration, choose **API permissions**.
2. Choose **Add a permission**, then **Microsoft Graph**, then **Delegated
   permissions**. Tick:
   - under **OpenId permissions**: `offline_access`, `openid`, `profile`;
   - under **Calendars**: `Calendars.ReadWrite` and
     `Calendars.ReadWrite.Shared`.

   Choose **Add permissions**.
3. Choose **Add a permission** again, then the tab **APIs my organization
   uses**. Search for `Office 365 Exchange Online` and choose it. Choose
   **Delegated permissions** and tick:
   - under **IMAP**: `IMAP.AccessAsUser.All`;
   - under **SMTP**: `SMTP.Send`.

   Choose **Add permissions**.

   Microsoft Graph lists an `IMAP.AccessAsUser.All` and an `SMTP.Send` of
   its own. UniHub asks for the Exchange Online ones, so take them from
   **Office 365 Exchange Online**. If **Office 365 Exchange Online** does not
   list them under **Delegated permissions**, tick the same-named ones under
   **Microsoft Graph** instead; the first sign-in of a mailbox shows whether
   Microsoft accepts them.
4. The list **Configured permissions** now holds Microsoft Graph's
   `Calendars.ReadWrite`, `Calendars.ReadWrite.Shared`, `offline_access`,
   `openid`, `profile` and the `User.Read` Microsoft added by itself, and
   Office 365 Exchange Online's `IMAP.AccessAsUser.All` and `SMTP.Send`.
   UniHub does not use `User.Read`; leaving it does no harm.
5. Choose **Grant admin consent for** *your organisation*, then **Yes**.
   Choose **Refresh**: each permission's **Status** reads "Granted for"
   *your organisation*.

The button is greyed out for an account that may not grant consent; sign in
with one of the roles listed under [Before you start](#before-you-start).

**Other organisations.** With **Multiple Entra ID tenants**, an
administrator of each other organisation can grant consent for theirs at
`https://login.microsoftonline.com/organizations/adminconsent?client_id=`
followed by the Application (client) ID. Without it, their people are asked
themselves, or see Microsoft's "Need admin approval" where their organisation
does not allow that. After the administrator grants consent, Microsoft sends
them to UniHub's redirect address, which says "This sign-in has expired":
the consent was granted all the same. Step 6 applies to their mailboxes too.

## 6. Allow IMAP and sending for the mailboxes

UniHub reads mail over IMAP and sends over SMTP, signed in with the person's
Microsoft sign-in instead of a password. Microsoft switches IMAP on for new
mailboxes; sending this way ("Authenticated SMTP", also called SMTP AUTH) is
off in new organisations and has to be allowed.

**For each mailbox** (Microsoft recommends this over the whole organisation):

1. Open the Microsoft 365 admin center at <https://admin.microsoft.com>.
2. Go to **Users** › **Active users** and choose the person.
3. In the panel that opens, choose the tab **Mail**, then under **Email
   apps** choose **Manage email apps**.
4. Tick **IMAP** (normally already ticked) and **Authenticated SMTP**.
5. Choose **Save changes**.

**For the whole organisation** instead: in the Exchange admin center at
<https://admin.exchange.microsoft.com>, go to **Settings** › **Mail flow**
and untick **Turn off SMTP AUTH protocol for your organization**. A
mailbox's own setting takes precedence over this one.

**Security defaults.** New organisations have Microsoft's *security
defaults* switched on. Microsoft's page on SMTP AUTH says that SMTP AUTH is
off under security defaults and that they have to be switched off to use it
(Microsoft Entra admin center, **Entra ID** › **Overview** › **Properties** ›
**Manage security defaults**). Whether ticking **Authenticated SMTP** for a
mailbox is enough while they stay on, Microsoft's documentation does not
say. Try sending first. If UniHub says "Microsoft refused sending from this
mailbox…" although the box is ticked, the organisation has to choose: switch
security defaults off and protect sign-ins with Conditional Access policies
instead, as Microsoft recommends, or not send from UniHub. Reading mail and
calendars works either way.

You can do this step later: UniHub says when IMAP or sending is switched off
for a mailbox.

## 7. Enter the registration in UniHub

Back on **Server settings** › **Microsoft 365** in UniHub, under **App
registration**:

| Field | What to enter |
| --- | --- |
| **Application (client) ID** | From the registration's Overview (step 2) |
| **Directory (tenant) ID** | From the registration's Overview (step 2) |
| **Client secret** | The secret's **Value** (step 4) |
| **Secret expires on** | The date in the secret's **Expires** column (step 4) |
| **Who may sign in** | The choice that matches **Supported account types** (step 2) |

Choose **Save…**, enter your UniHub password and choose **Save
registration**. The secret is stored encrypted and never shown again; the
field reads "Saved", and leaving it empty later keeps it.

Then choose **Test** under **Status**. UniHub asks Microsoft for a token of
its own with the client ID, the secret and the tenant ID, so a mistake in
those three shows now. It does not check the redirect address, the
permissions or the mailboxes: the first sign-in does.

| Test answer | Meaning |
| --- | --- |
| Microsoft accepted the client ID, secret and tenant ID. | Go on to the first sign-in. |
| Microsoft refused the client secret. Copy its Value (not its ID) again. | The secret is wrong, often the Secret ID instead of the Value. |
| The client secret has expired. Create a new one at Microsoft and enter it here. | See [Replacing the secret](#replacing-the-secret). |
| Microsoft does not know this application in this directory. Check the client ID and tenant ID. | The client ID or the tenant ID is wrong, or they are swapped. |
| Microsoft could not be reached. Try again later. | The server cannot reach `login.microsoftonline.com`. |

## 8. The first sign-in

Sign in with a mailbox of the organisation, from UniHub in a browser:

1. Open **Mail** and choose **Add mail account** (the **+** beside the
   accounts).
2. **Email Provider**: **Microsoft 365 (sign in with Microsoft)**. The
   address, password and server fields go away.
3. Choose the mail mode and the rest as for any account, and tick **Sync the
   calendar too** for the mailbox's calendars.
4. Choose **Sign in with Microsoft**. Microsoft's sign-in page opens in the
   same tab. Sign in with the mailbox's account.
5. Microsoft sends you back to Mail, which says "Microsoft mailbox
   connected". Mail appears as the first sync finishes.

When this works, the redirect address, the permissions and IMAP are right.
Send a message to check sending (step 6).

In the Android app, Microsoft's page opens in the phone's browser. Unless
that browser is signed in to UniHub as the same person, it first shows a
UniHub page "Connect a Microsoft mailbox" that names the UniHub account the
mailbox is connected to; choose **Continue to Microsoft**. At the end the browser says "Microsoft mailbox connected. Go
back to UniHub."; the app shows the mailbox.

## Messages and what they mean

**On the Microsoft 365 page in UniHub**

| Message | Meaning and what to do |
| --- | --- |
| Microsoft only sends people back to an HTTPS address. Open UniHub over HTTPS at one of its allowed addresses (ALLOWED_ORIGINS)… | This page was opened at an address that is not HTTPS or not allowed. Open UniHub at its HTTPS address. |
| The saved address, … is no longer one of this server's. … | See [Moving UniHub to another address](#moving-unihub-to-another-address). |
| No expiry date entered: UniHub cannot warn before it expires. | Enter the date from the secret's **Expires** column. |
| The client secret expires in … days. / expires today. Create a new one at Microsoft and enter it here. | See [Replacing the secret](#replacing-the-secret). |
| Microsoft refuses the client secret. Enter a new one; connected mailboxes wait and resume by themselves. | Microsoft refused the secret in a sign-in, a sync or a Test. "Refused since" gives the date. See [Replacing the secret](#replacing-the-secret). |
| … connected mailboxes will have to sign in again. Confirm to continue. | You changed the client ID or are removing the registration. See [Another registration](#another-registration) and [Removing the registration](#removing-the-registration). |

The Server settings row **Microsoft 365** repeats a warning about the secret,
and every administrator gets the notification "Microsoft 365 sign-in" 30 and
7 days before the date, on the day, and at most once a day while Microsoft
refuses the secret.

**When someone signs in**

| Message | Meaning and what to do |
| --- | --- |
| Microsoft sign-in is not set up on this server. … | No registration is saved. Administrators get a link to this page. |
| Your organisation's Microsoft administrator has to approve UniHub first. | Consent was not granted and the person may not consent themselves. Grant it (step 5); for another organisation, its administrator does. |
| Sign-in was cancelled. | The person declined on Microsoft's page. The page that says so has the link **Back to UniHub**, as every "mailbox not connected" page in the browser or installed app the sign-in started in. |
| You signed in at Microsoft as …, not as the owner of this mailbox. | On **Sign in again**, the person signed in with another Microsoft account. Sign in with the mailbox's own. |
| The sign-in expired. Start it again. / This link has expired / This sign-in has expired | More than ten minutes passed, the link was used already, or the server restarted meanwhile. Start again from UniHub. |
| The UniHub session that started the sign-in has ended. | The person signed out of UniHub, or the session expired, during the sign-in. |
| The sign-in did not come back to the browser it was started in. | Microsoft's answer reached another browser than the one that went to Microsoft. Start again and finish in the same browser. |
| Another UniHub account is signed in here | The phone's or computer's browser is signed in to UniHub as someone else. Sign out there, or start from that account. |
| Microsoft refused IMAP for this mailbox. IMAP has to be switched on for it at Microsoft… | Tick **IMAP** for the mailbox (step 6). Nothing was saved. |
| Microsoft refused the client secret of the app registration. … / The client secret of the app registration has expired. / Microsoft does not know this application or directory. | The registration needs an administrator: see the Test answers in step 7 and [Replacing the secret](#replacing-the-secret). |
| Microsoft refused the sign-in. | Another refusal at Microsoft. Try again; if it stays, check the registration's permissions (step 5). |

Some errors show on Microsoft's own page before the person gets back:

| Microsoft says | Meaning |
| --- | --- |
| `AADSTS50011` (the redirect URI does not match) | The redirect address at Microsoft differs from the one UniHub shows. Copy it again (step 3), after a move too. |
| `AADSTS50194` (the application is not configured as a multitenant application) | **Who may sign in** in UniHub is wider than **Supported account types** at Microsoft. Make them match (step 2 and step 7). |
| `AADSTS50020` (the account does not exist in the tenant) | The registration takes only your organisation, and the person signed in with an account of another one. |
| `AADSTS700016` (application not found in the directory) | The client ID or tenant ID in UniHub is wrong. **Test** says so too. |
| Need admin approval | As "Your organisation's Microsoft administrator has to approve UniHub first" above, or "Sign-in was cancelled." when the person goes back without asking for approval. |

**Later, for a connected mailbox**

| Message | Meaning and what to do |
| --- | --- |
| Sign in to *address* again (notification), "This mailbox waits for you to sign in at Microsoft again." (account settings) | Microsoft ended the sign-in: the person's password was reset by an administrator, their sessions were revoked, UniHub's access was removed, or the mailbox was not used for 90 days. The person chooses **Sign in again**. Mail and changes made meanwhile are kept. |
| Microsoft refused sending from this mailbox. "Authenticated SMTP" has to be switched on for it at Microsoft… | Tick **Authenticated SMTP** (step 6, and its note on security defaults). |

## Replacing the secret

Do this before the date, so nobody notices.

1. At Microsoft, in the registration's **Certificates & secrets**, create a
   new client secret (step 4). The old one keeps working until its own date.
2. In UniHub, on **Server settings** › **Microsoft 365**, paste the new
   **Value** into **Client secret**, set **Secret expires on** to the new
   date, choose **Save changes…** and enter your password.
3. Choose **Test**.
4. At Microsoft, delete the old secret.

Connected mailboxes are not affected: their sign-ins belong to the client ID,
not to the secret. After a secret expired or was refused, the same steps
apply, and the waiting mailboxes resume by themselves.

## Moving UniHub to another address

1. Add the new address to `ALLOWED_ORIGINS` and restart UniHub.
2. Open UniHub at the new address and go to **Server settings** ›
   **Microsoft 365**. While the old address is no longer allowed, the page
   says "The saved address … is no longer one of this server's". Choose the
   new address under **UniHub's address** if there are several.
3. Copy the redirect address it now shows.
4. At Microsoft, add it under **Authentication** (step 3), next to the old
   one.
5. In UniHub, choose **Save changes…**. Sign-ins now run on the new address.
6. Once nobody uses the old address, remove its redirect URI at Microsoft.

Connected mailboxes are not affected. A sign-in under way while you save in
step 5 has to be started again.

## Changing who may sign in

Change both sides. At Microsoft, the registration's account types are
changed in its **Manifest**: download it, set `signInAudience` to
`AzureADMyOrg` (this organisation), `AzureADMultipleOrgs` (any organisation)
or `AzureADandPersonalMicrosoftAccount` (any organisation and private
accounts), and upload it again. Then choose the matching **Who may sign in**
in UniHub and save. Connected mailboxes are not affected.

## Another registration

Entering another **Application (client) ID** (a new registration, or one in
another organisation) means every connected mailbox has to sign in again:
their sign-ins belong to the old one. UniHub names their number and asks you
to confirm before it saves. Their mail is kept.

## Removing the registration

**In UniHub**, **Remove…** under **Status**, with your password (and the
number of connected mailboxes to confirm), removes the registration from the
server. Nobody can sign in with Microsoft afterwards, and connected mailboxes
stop syncing and sending and wait, with their mail kept. Entering a
registration with the same client ID again lets them go on.

**At Microsoft**, deleting the app registration (**App registrations** ›
the registration › **Delete**) ends every mailbox's access at once; they
would have to sign in again through a new registration.

UniHub does not withdraw its access at Microsoft when a person removes a
mailbox from UniHub. Their access ends with the registration, or when the
person or an administrator removes UniHub's permissions at Microsoft.
