---
id: mail-search
section: mail
title-user: Find an email
title-admin: Mail search: what it matches
search: search bar, filter, look for, lost email, cannot find an email, missing message, old email, search by sender, search by subject, from:, keyword, full text, search attachments, search recipients, search all folders, search operators, advanced search, quotes, wildcard
---

## user

1. Open **Mail** and the folder you want to look in. **All mail** looks in every folder.
2. Type into **Search mail** above the list.
3. Open an email from the list.

The list changes while you type and shows the newest email first. Press the cross in the field to see the whole folder again.

UniHub looks at the subject, the sender's name and address, and the text of each email. Part of a word is enough, and capital letters do not matter. It looks for your words exactly as typed, so one word finds more than two.

UniHub does not look at who an email was sent to, or inside attachments. In **Sent**, search for a word from the subject or the text.

**Unread only**, beside the field, leaves only unread emails in the list.

**You do not know the folder or the account?**

Choose **All accounts** and **All mail**, then search. Or use **Search**, the search for everything. It looks through every folder and account at once and shows up to six emails.

### If it does not work

- **No search results**: type less, or look in **All mail**. Check that **Unread only** is off.
- No **Search mail**: emails are ticked. Untick them.
- Without a connection, UniHub searches only the emails saved on this device.

Related: [Find anything in UniHub](help:start-search) · [Create, rename and delete email folders](help:mail-folders) · [Read without a connection](help:start-offline)

## admin

The field **Search mail** in Mail's header filters the open list. Nothing to set.

### How it works

- Matches a substring, without regard to case, in four fields: subject, sender name, sender address and the plain text of the body.
- The whole input is one string. There are no operators, and two words match only where they stand together.
- Scope is the open view: the folder (or **All mail**), the account (or **All accounts**) and **Unread only**.
- A search also lists snoozed messages, which the folders otherwise hide until they return.
- In the conversation view, a conversation is listed when one of its messages matches.
- Results are newest first, 50 to a page, without a count. The request goes out 0.25 s after typing stops.
- Offline, the same four fields are matched in the device's offline copy.

### Limits

- Not matched: recipients (To, Cc, Bcc), attachment names and attachment contents.
- The search for everything covers the same four fields in all folders and accounts, but shows at most 6 emails: [Search: what it covers](help:start-search).
