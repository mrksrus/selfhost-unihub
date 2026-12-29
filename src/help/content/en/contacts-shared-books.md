---
id: contacts-shared-books
section: contacts
title-user: Share contacts in an address book
title-admin: Shared address books
search: team contacts, customer list, supplier list, client list, common contacts, joint, family contacts, give access, read-only, stop sharing, unshare, restore deleted book, move contact
---

## user

1. Open **Contacts**.
2. Under **Shared**, press **New book**. On a phone, first tap **All contacts** or the list's name under the page title.
3. Enter a **Name** and press **Create book**.
4. Press **New contact** to add a contact to the book.
5. Press **Share**.
6. Under **Add people or groups**, type a name and choose **Can read** or **Can edit**.

![The open list beside Blair offers Can read and Can edit, with Can edit selected.](img:contacts-shared-books-levels)

7. Press **Add** beside the person, then **Done**.

The others find the book under **Contacts**, in **Shared**.

**Put your own contacts in**

Open one of your contacts, press **⋯** and choose **Copy to …** with the book's name. Your own contact stays. The copy is separate: a change to one does not change the other.

![The ⋯ menu of one of your contacts, with Copy to Suppliers for the address book Suppliers.](img:contacts-add-menu)

**Delete**

A contact you delete in the book goes to the book's own bin. Anyone who can edit the book can restore it under **Deleted**. **Search contacts** finds it there by name. **Empty bin** always empties the whole bin, not only what a search found.

**Delete book** in the book's **⋯** menu takes the book and its contacts away from everyone. Only an administrator can bring it back, for at least 30 days.

### If it does not work

- No **Share**, **Rename** or **Delete book**: only the person who made the book has them, and administrators.
- A name is missing under **Add people or groups**: you can share with your groups and the people in them. An administrator can share with anyone.
- You look for favourites or an export: a shared book has neither.

Related: [Import contacts from a file, or export them](help:contacts-import-export) · [See your UniHub contacts on your Android phone](help:contacts-phone) · [Look up people in your organisation, and fill in your own entry](help:contacts-directory)

## admin

Anyone signed in: Contacts › Shared › **New book**. Every book, deleted ones too: Admin › Shared books.

### How it works

- A book belongs to the organisation (table `address_books`) and stays when its creator leaves.
- Three levels, each including the one before: read, edit, manage. The highest from the person, their groups and Everyone applies.
- Readers see the book. Editors add, change, delete, copy in and import, and see the book's bin. Managers rename, describe, share and delete.
- The creator manages the book: "The person who created the book manages it; that stays as it is." The Share dialog gives **Can read** or **Can edit**. Administrators manage every book.
- Reach: a member shares only with their groups and the active people in them, never with Everyone (403 `SHARE_OUT_OF_REACH`). Group managers have no extra rights on books.
- A copy from a person's own contacts gets a new id and UID and is not linked to the original. At most 1,000 contacts per copy.
- Import into a book never merges: "Add as new" or "Skip".
- The book's bin (**View** › **Deleted**, editors only) keeps contacts 30 days. When a bin rule forbids deleting for good, it keeps them for the strictest minimum among those rules.
- A deleted book disappears for everyone it is shared with, and from their phones at the next sync. You can restore it under Admin › Shared books for at least 30 days. After that it is purged with its contacts and shares.

### Limits

- Name up to 100 characters, description up to 500.
- Not offered: moving a contact between a person and a book, exporting a book, favourites, duplicates and merges in a book.
- Your own Contacts page lists only the books shared with you or made by you. The rest are under Admin › Shared books.

### When it fails

- "No such book" / "It was deleted, or it is no longer shared with you.": check Admin › Shared books for a deleted book.
- "You can read this book. Whoever manages it, or an administrator, decides who may change it.": the person has **Can read**. Whoever manages the book raises it to **Can edit** under **Share**.
