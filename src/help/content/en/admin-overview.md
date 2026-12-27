---
id: admin-overview
section: admin
title-admin: The Admin area, administrators and the owner
search: admin panel, control panel, admin console, back end, backend, privileges, access rights, roles, superuser, co-admin, second admin, promote, transfer ownership, change owner, Admin missing, no Admin entry, access denied
---

## user

Only administrators see **Admin**. Ask yours when something has to change there.

## admin

**Admin** in the sidebar, or More › **Admin** on a phone. It opens People.

The pages: People ([add a person](help:admin-add-person); [sign out, deactivate or delete](help:admin-person)), [Groups](help:admin-groups), [Policies](help:admin-rules), [Shared books](help:contacts-shared-books), [Calendars](help:admin-calendars), [Server settings](help:admin-server-settings), [Backups](help:admin-backups), [Security](help:admin-security) and [Logs](help:admin-logs).

In a narrow window or on a phone, the list of pages is a sheet: press the grey pill under the page's name. The yellow strip at the top of the list names what waits for you, each with a button: **Open**, or **Review** for security findings. The bell shows the same items except the calls warning.

![On a phone, the grey People button below Admin opens the page list.](img:admin-overview-phone)

**Make someone an administrator (owner only)**

Admin › People › the person's name › Sign-in and devices › **Make administrator**, confirmed with your password. **Remove administrator rights** undoes it.

**Hand over ownership (owner only)**

Afterwards you are an administrator and cannot take ownership back yourself.

1. Open your own page under Admin › People and choose **Sign-in and devices**.
2. Press **Hand over ownership…**.
3. Choose an active administrator under **New owner**.
4. Enter **Your password** and press **Hand over ownership**.

### How it works

- Rights follow the role alone; there are no single admin permissions to hand out. The owner and every administrator see the same nine pages. A member has no **Admin** entry.
- Only the owner makes or removes administrators and hands over ownership.
- Only the owner changes the owner's or another administrator's account: deactivating, activating, deleting, password, two-factor authentication, setup link, data. Every administrator can sign an administrator's devices out.
- Only the owner saves or removes server mail and uses **Apply now…** for a shorter chat retention.
- An administrator sees the owner's controls greyed, with the reason.
- There is one owner. The owner cannot be deactivated or deleted, and the last active administrator cannot be demoted, deactivated or deleted.
- Managing a group is no role: a member who manages one gets **Your groups** in Settings, not **Admin**.

### When it fails

- "Only administrators can see this page.": a member opened an Admin address. The server answers 403 and writes the security entry `request.admin_refused`.
- "No other active administrator" under **New owner**: make someone an administrator first.
