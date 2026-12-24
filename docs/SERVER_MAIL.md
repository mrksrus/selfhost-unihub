# Server mail

Server mail is the mail server UniHub itself sends from. With it, an
administrator can mail a new person their setup link, and people can reset a
forgotten password by email. Without it, UniHub sends no mail of its own:
setup links are copied and sent by hand, and only an administrator resets a
password. It has nothing to do with the mail accounts people read in Mail.

This page holds the contract. People, setup links and policies are in
[Auth, admin and settings](AUTH_ADMIN_SETTINGS.md).

## Setting it up

Server settings › **Server mail** (`/admin/server-mail`), in the section
"Mail from UniHub". **Only the owner saves or removes it**: whoever controls
the mail server reads every reset link, the owner's and the administrators'
included. Other administrators see the settings greyed out with "Only the
owner can set up or remove server mail." and can send the test mail.

| Field | What it is |
| --- | --- |
| Host, port | The SMTP server of your mail provider or your own. The same network rules as for mail accounts apply: a server on a private address needs its name in `TRUSTED_MAIL_HOSTS` |
| Security | TLS from the first byte, or STARTTLS, which UniHub requires before it sends anything. Unencrypted SMTP is not offered |
| User name, password | Empty for a relay that takes mail from this server without a sign-in. The password is stored encrypted and never shown again; leave it empty to keep it |
| Sender address | An address this mail server may send from |
| Organisation's name | The sender's name, and how the mails name the installation ("Your UniHub account at …"); one line, at most 80 characters |
| UniHub's address in the links | Every mailed link starts with it, whatever address a request came from. It is chosen from the server's `ALLOWED_ORIGINS` that are HTTPS (or `http://localhost`); with none set, the address the page was opened at, as HTTPS. Set `ALLOWED_ORIGINS` so the right address is offered |

Saving and removing ask for the owner's password. **Send a test mail** sends
a fixed text with the saved settings to your own sign-in address, never to a
typed one, and answers in words: the server could not be reached, refused the
user name or password, refused the mail (with its code), is not allowed by
the network rules, or showed a certificate that cannot be verified. Such a
certificate is shown with whom it was issued to and by, when it ends and its
SHA-256 fingerprint; **Trust this certificate…** saves it with the password.
UniHub then sends through that certificate and stops when the server shows
another one that cannot be verified. Another host or port verifies strictly
again.

The row on the Server settings page says "Not set up", "Set up. UniHub sends
as …" or "The last mail was not sent." with the reason; a mail that goes out
clears it.

## What UniHub sends

Plain text only, with fixed subjects and wording, to a person's stored
sign-in address only, never to an address typed into a request, and
without attachments. A failure is reported as its kind and the SMTP code,
never with the mail server's own text.

| Mail | Subject | Says |
| --- | --- | --- |
| Invitation | Your UniHub account at *organisation* | A greeting with the person's name; "*administrator* has set up a UniHub account for you at *organisation*."; the administrator's note, if any; the link `<UniHub's address>/invite#<token>`; "It works once, until *date*."; "If you did not expect this, ignore this mail." |
| Reset link | Reset your UniHub password | "Someone asked to reset the password of your UniHub account at *organisation*."; the link `<UniHub's address>/reset-password#<token>`; "It works once, for 60 minutes."; "If this was not you, ignore this mail: your password stays as it is." |
| Password changed | Your UniHub password was changed | That the password was changed through a reset link, and "If this was not you, tell your administrator." |
| Test | UniHub test mail from *organisation* | "This is a test mail from UniHub. Server mail works." |

## Invitations by mail

**Add person** and **New setup link** (Admin › People) have "Also send the
link by email", with an optional note of up to 1,000 characters that stands
in the mail above the link. Both already ask for the administrator's
password. The mail goes to the person's sign-in address once the person and
the link are saved; the dialog still shows the link to copy and says "Sent
to … by email." or why the mail could not be sent. A failed mail changes
nothing: the person and the link stay, and the administrator sends the link
another way. Sending again is "New setup link" with the tick, which replaces
the earlier link. Without server mail the tick is greyed out with "Server
mail is not set up (Server settings › Server mail)."

The setup link itself works as before ([Add person and setup
links](AUTH_ADMIN_SETTINGS.md#add-person-and-setup-links)): once, for 7 days.

## Password reset by mail

**Off until an administrator allows it.** The policy
`auth.password_reset_email` ("Resetting a forgotten password by email",
Admin › Policies › Sign-in) is forbidden by default. Everyone's rule allows
it; a group's rule can only forbid it again. While server mail is missing the
row says "Needs server mail" with a link. Allowing it shows nobody the rules
notice: it takes nothing away. It applies to administrators and the owner
too; their second factor still guards their sign-in.

**The flow.**

1. The sign-in page shows **Forgot password?** only while Everyone's rule
   allows the reset and server mail is set up. It asks for the address and
   always answers "If this address has an account here, a mail with a link
   is on its way. It works for 60 minutes."
2. The mail is sent only to an active person with a password whose own rules
   allow the reset (a group's rule can forbid it for some), at most 3 times an
   hour per person. Anyone else gets the same answer and no mail. A newer
   request replaces the earlier link.
3. The link opens a page of its own, like a setup link's. It removes the
   token from the address bar at once and sends no referrer, names the
   account, and asks for the new password twice with the person's shortest
   length.
4. **Change password** sets it, ends every session of the person and sends
   the "password changed" mail. It signs nobody in: the person signs in with
   the new password, and the second factor is asked as always. A used,
   replaced or expired link reads "This reset link does not work".

**What a reset leaves alone.** Two-factor authentication (a lost
authenticator is still the administrator's "Reset 2FA"), the person's
devices and chat keys, the app-lock PIN, the passwords of their mail and
calendar accounts, and a running grace for a required second factor.

**Links end** after 60 minutes, once used, when a newer one is asked for,
when the person changes their password or an administrator resets it, and
when the policy forbids the reset again (the link then no longer works).
Removing server mail sends nothing new; links already mailed work until they
expire.

**The token** is 32 random bytes in the link's fragment, so it never reaches
a server or proxy log; it travels to the server only in request bodies. Only
a hash is stored, apart from setup links' hashes, so neither kind of link
works as the other.

**Known limit.** Someone whose only mailbox is read inside UniHub cannot
read the reset mail while they are locked out. They need another mail
program, or an administrator resets the password.

## Limits

| Budget | Limit |
| --- | --- |
| Reset requests per client address | 10 an hour, and the 60 a minute of every public sign-in request; over it the page gets `429` with `Retry-After` |
| Reset mails per person | 3 an hour; silent, the answer stays the same |
| Mails of any kind (invitation, reset, password changed, test) per recipient address | 6 an hour; an administrator sees "Too many mails went to this address in the last hour." |
| Checking or using a reset link | The 60 a minute per client address |

The budgets are those of the sign-in limiter ([Rate
limiting](AUTH_ADMIN_SETTINGS.md#rate-limiting)): stored in the database,
not reset by a restart. Every connection to the mail server times out after
15 seconds.

## Stored data and backups

| What | Where |
| --- | --- |
| The settings, the trusted certificate's fingerprint, who saved them and when, and the last failure (when and its kind) | `system_settings` key `server_mail`, the password encrypted with `ENCRYPTION_KEY`; the API answers only whether one is saved |
| Reset links | The person's row in `invites`, as a setup link's: a hash, 60 minutes, used or not |

No table, migration or backup format changed. The instance backup carries
the settings; the password reads again with the same `ENCRYPTION_KEY`, which
an instance restore needs anyway, and otherwise the page says "Enter the
password again". Reset links, like setup links, are never in a backup and
an instance restore deletes them ([after an instance
restore](DATA_RECOVERY.md#after-an-instance-restore)). An export carries
nothing of server mail.

## Routes

| Route | Does |
| --- | --- |
| `GET /api/admin/server-mail` | The settings without the password (`has_password`, `password_unreadable`), the addresses that may be chosen for the links, the last failure (`server.settings`) |
| `PUT /api/admin/server-mail` | Saves, with the password; an empty password keeps the stored one. The owner only (`admins.manage`, else `403 ADMINS_MANAGE_REQUIRED`); an address for the links that is not offered is `400 SERVER_MAIL_ORIGIN_REFUSED` |
| `DELETE /api/admin/server-mail` | Removes it, with the password; the owner only |
| `POST /api/admin/server-mail/test` | The test mail to the caller's own address (`server.settings`) |
| `POST /api/admin/users`, `POST /api/admin/users/:id/setup-link` | Take `send_mail` and `note`; answer `mail`: `null` (not asked, or server mail not set up), `{ sent: true }` or `{ sent: false, kind, message }` |
| `POST /api/auth/password-reset/request` | Public, `{ email }`: always `{ ok: true }`; the work starts after the answer has gone out |
| `POST /api/auth/password-reset/check` | Public, `{ token }`: the link's address and shortest password, or `404 RESET_INVALID` for any link that cannot be used |
| `POST /api/auth/password-reset/complete` | Public, `{ token, password }`: sets the password; `{ ok: true }`, no cookie |

`GET /api/auth/signup-mode` answers `password_reset: true` when the sign-in
page should offer "Forgot password?". The public routes carry no session and
no CSRF token.

The security log records `admin.server_mail_changed` (host, port, security,
sender, whether the password changed; never the password),
`admin.server_mail_removed`, `admin.invitation_mailed` (the person, whether
it was sent), `auth.password_reset_requested` (with the caller's network address)
and `auth.password_reset_completed`. The test mail is not logged.

## Not supported

- HTML mails, languages other than English and German ([Languages](LOCALISATION.md)), and changing the wording.
- Unencrypted SMTP, and signing in to the mail server with OAuth.
- Notifications by mail; server mail sends only the mails above.
- SPF, DKIM and DMARC are the mail server's and the domain's job: without
  them, mails may land in spam.

## Verification

The automated tests send to a stand-in mail server over TLS. A real mail
server, STARTTLS and the "Trust this certificate…" flow were not tested
before this release; report a difference as a bug.
