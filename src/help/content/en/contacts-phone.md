---
id: contacts-phone
section: contacts
title-user: See your UniHub contacts on your Android phone
title-admin: Contacts on the phone (Android app)
search: caller ID, who is calling, unknown number, WhatsApp names, phone book, dialler, sync contacts, synchronise, contacts missing on phone, remove from phone, Samsung, Pixel, Google Contacts app, two-way
---

## user

On an iPhone, see [Find out what the iPhone app can and cannot do](help:apps-iphone-use).

1. Open the UniHub app on your Android phone and sign in.
2. When the app asks **Show UniHub contacts on this phone?**, press **Show contacts**.
3. Allow access to contacts when Android asks.

Your UniHub contacts are now in the phone's own contacts, so other apps can show their names.

What you add, change or delete in the phone's UniHub account changes in UniHub too, and the other way round. The phone updates about every six hours, and whenever you leave the UniHub app.

**Company** and shared address books come to the phone to read only. A change you make to them on the phone is written over. To keep one off your phones, open it in UniHub and turn off **On my phones**.

![In the shared address book Suppliers, On my phones is switched off.](img:contacts-phone-switch)

**Pressed Not now, or the app did not ask?**

Open the phone's settings and choose **Accounts**, then **Add account** and **UniHub**.

**Stop**

The app says: "To stop, remove the UniHub account in the phone's settings under Accounts." That takes every UniHub contact off the phone, with what only the phone kept, such as ringtones. Your contacts stay in UniHub.

### If it does not work

- **Without access to contacts, UniHub cannot show them on this phone**: allow contacts for UniHub in the phone's settings.
- Android asks before many deletions: it waits when you delete ten or more contacts at once and that is at least a quarter of your contacts. Open its notice and choose to delete them or bring them back.

Related: [Put UniHub on your phone or computer](help:start-install) · [Share contacts in an address book](help:contacts-shared-books) · [Add, change or delete a contact](help:contacts-add)

## admin

After sign-in the Android app asks once per server, when the person has at least one contact or one book for the phone. Later: Android's Settings › Accounts › Add account › UniHub. The iPhone app syncs contacts too (Settings › Offline reading › **Contacts on this iPhone**), with other rules: nothing done on the iPhone deletes a contact in UniHub. See [The iPhone app: lock, contacts, notifications and limits](help:apps-iphone-use).

### How it works

- Personal contacts sync both ways, in an Android account "UniHub" named after the server.
- Synced: every field with its label, the favourite star and the photo, except notes, categories and the details kept from imports.
- Phone only: phonetic names, extra events, groups, ringtones, a number over 64 characters. A contact with no name, organisation, email or number is left off the phone.
- Conflicts: a field changed on both sides takes UniHub's value; lists merge value by value. A contact added on the phone with the same email or number as one in UniHub is joined to it.
- Deleted on the phone: to UniHub's bin, unless UniHub changed the contact since the last sync; then it comes back. Deleted in UniHub: it leaves the phone, unless changed there since. Ten or more deletions at once that are at least a quarter of the contacts wait in Android's "Too many deletions" notice: delete in UniHub, or restore on the phone.
- Timing: about every six hours, shortly after a contacts app changes something, and whenever the app is left.
- Shared books and Company go from server to phone only, as read-only groups named after the book; an edit on the phone is written over. **On my phones** is per book, on by default, for all the person's phones.
- Signing out, an ended session or Contacts turned off removes UniHub's contacts at the next sync; signing in brings them back.

### What you can set

Admin › Policies › Phone and offline › **Contacts on the phone**. Forbidden: the phone's requests get 403 `MODULE_DISABLED`, and **On my phones** is greyed. On a change UniHub says: "Phones remove UniHub contacts at their next sync; they stay in UniHub. Changes made on a phone since its last sync are lost."

### Limits

The app says "To stop, remove the UniHub account in the phone's settings under Accounts." Removing the account, uninstalling or connecting the app to another server also deletes what only the phone kept. Turning off sync for the account in Android's settings keeps the phone's copy. Neither touches the contacts in UniHub.
