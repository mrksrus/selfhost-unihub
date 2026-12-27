---
id: contacts-import-export
section: contacts
title-user: Import contacts from a file, or export them
title-admin: Contact import and export
search: move contacts, transfer, migrate, bring over, iPhone contacts, iCloud, Gmail contacts, Thunderbird, upload, download contacts, save contacts, backup, garbled, umlauts, wrong characters, spreadsheet, Excel, carddav, sync with phone contacts
---

## user

**Import**

1. In the app that has your contacts now, save them as a vCard file. A CSV file from Google Contacts or Outlook works too.
2. Open **Contacts** and choose **Import contacts** under **Files**. On a phone, first tap **All contacts** or the list's name under the page title.
3. Press **Choose file** and pick the file. Nothing is written yet.
4. Check the numbers beside **New**, **Already present** and **Likely duplicates**.
5. If **What to do with matches** shows, UniHub has chosen for each match. To change that, choose **Merge**, **Add** or **Skip** beside **For all:**.

![Under What to do with matches, the For all buttons sit above the individual skip and merge choices.](img:contacts-import-export-matches)

6. Press **Import … contacts**.

UniHub says **Finished.** and how many contacts it added, merged and skipped.

A merge keeps UniHub's value where the two differ and adds every other number and address. You can undo it under **Recently merged**.

**Export**

1. Open **Contacts** and choose **Export all contacts** under **Files**.
2. Choose **vCard 4.0**, or another format if the app that will read the file needs it.

![The window Export all contacts with vCard 4.0 chosen and three other formats.](img:contacts-import-export-formats)

3. Press **Export**.

Your device saves the file contacts.vcf or contacts.csv.

### If it does not work

- **This CSV file has other columns.**: save the contacts as a vCard file in the other app and import that.
- You want to export only some contacts: on a computer, select them and press **Export selected**. A phone does not show that button.

Related: [Merge contacts you have twice](help:contacts-merge) · [Share contacts in an address book](help:contacts-shared-books) · [Download a copy of your data](help:account-export)

## admin

Contacts › Files › **Import contacts** and **Export all contacts**. A shared book: the book's **⋯** › **Import from a file…**.

### How it works

- Import reads vCard 4.0, 3.0 and 2.1 (`.vcf`, `.vcard`) and CSV exports of Google Contacts and Outlook, with English or German column names.
- Limits: file 64 MiB (the message says "64 MB"), 20,000 contacts, 500 properties per card, 1 MiB per line, 20 MiB per photo.
- The preview writes nothing and is kept for 24 hours. The import is a durable job in chunks of 200 cards; started again after a stop, it adds nothing twice.
- Defaults per match: an identical card ("Already present") is skipped. The same UID, or a high-confidence duplicate in a group of at most 10, is merged. Everything else is added: new cards, medium and low duplicates, larger groups.
- A merge keeps UniHub's single values (counted as "Kept UniHub's value") and adds every list value. It is listed under Recently merged, with Undo.
- Character set: a byte-order mark, then UTF-8, else windows-1252. Google labels become categories; "* starred" becomes the favourite.
- Import into a shared book never merges: "Add as new" or "Skip". A card the book already holds by UID is skipped.
- Export: vCard 4.0, vCard 3.0, Google CSV, Outlook CSV. Outlook CSV has three emails, fixed phone types and three addresses; the rest goes into Notes under "More from UniHub". Re-importing a vCard export adds nothing: every card is found by its UID.

### Limits

- A shared book cannot be exported. Settings › Export my data holds only the person's own contacts, as one vCard 4.0 file.
- **Export selected** takes at most 20,000 contacts and is hidden below 768 px.

### When it fails

- "The file could not be read" with "… This CSV file has other columns.": not a Google or Outlook export. Use vCard.
- "The import stopped" with "The Contacts module was turned off. Turn it on and import again to continue." or "You can no longer change this address book.": contacts already written stay.
- A warning names a card and a property, never a value; the dialog shows at most 50.
