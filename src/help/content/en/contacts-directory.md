---
id: contacts-directory
section: contacts
title-user: Look up people in your organisation, and fill in your own entry
title-admin: The company directory
search: colleagues, coworkers, staff list, team list, phone list, employee list, who works here, extension, my number, hide me, opt out, visible to others, global address list, GAL, org chart, autocomplete
---

## user

1. Open **Contacts**.
2. Under **Shared**, choose **Company**. On a phone, first tap **All contacts** or the list's name under the page title.
3. Choose a person.

You see their name, email address, phone number, job title, department and groups. You cannot change or delete an entry here. Each person fills in their own.

**Your own entry**

1. Open **Settings** and choose **Profile**.
2. Under **Company directory**, fill in **Phone**, **Job title** and **Department**.
3. Press **Save directory entry**.

The notice **Directory entry saved** appears. Your name and email address come from your account. You change the name further up on the same page, under **Name**.

The list holds everyone with an active account. You cannot take yourself out of it.

### If it does not work

- **The people of your groups, as your administrator set.**: you see only people who share a group with you.
- Someone's phone number is wrong or missing: tell them, or ask your administrator to correct it.
- No **Message** or **Call** on a person: both need Chat to be on.

Related: [Find a contact, call them or write to them](help:contacts-find-call) · [See your UniHub contacts on your Android phone](help:contacts-phone) · [Change your name, time zone and pages](help:account-pages)

## admin

Contacts › Shared › **Company**. Each person keeps their entry under Settings › Profile › Company directory. You correct one under Admin › People › the person › Company directory; the notice is "Directory entry of <name> corrected".

### How it works

- The directory is computed on each read from the active accounts. It is not stored as contacts. Someone who has not used their setup link yet is listed; a deactivated person leaves at once.
- An entry shows the account's name and email, the person's groups, and three stored fields (table `directory_entries`): phone (64 characters), job title (255), department (255).
- Nobody changes an entry through the book: "The company directory is read-only; each person keeps their own entry under Settings › Profile."
- Your correction of someone's entry is recorded in the security log.
- The directory also feeds the recipient suggestions in Mail, the search, "Also in" on a person's own contact, the offline copy and the phone's contacts.

### What you can set

Admin › Policies › Contacts › **Company directory shows**: **Whole organisation** (default) or **Own groups**.

- With **Own groups** a person sees only those they share an organisation group with, and themselves. A person in no group sees only themselves. Administrators see everyone.
- The rule covers Contacts › Company, the search, suggested recipients and the phone's contacts.
- On a change UniHub says: "People see only those they share a group with; administrators see everyone. Phones drop the others at their next sync. Nothing is deleted."

### What people ask

- "Who can read my entry?" Settings › Profile says "Everyone with an account on this server can read it." With **Own groups**, only administrators and the people who share a group with the person read it.
- "Can I be left out?" No. Every active account is listed.
- "A colleague's number is wrong." They change it under Settings › Profile, or you correct it.
