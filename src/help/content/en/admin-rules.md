---
id: admin-rules
section: admin
title-admin: Rules for everyone and for groups
search: policy, policies, restrictions, enforce, lock a setting, compliance, require two-factor, password length, retention, group policy, forbid, allow, block, disabled, greyed out, locked setting, set by your administrator
---

## user

An administrator sets the rules. The ones that apply to you are under **Settings** › **Profile** › **Rules on this server**.

## admin

Admin › Policies. Under **Rules for**, choose **Everyone** or a group, change the values, then **Save changes…** and confirm with your password. A group's rules are also on the group's page under **Rules**.

![The Rules for list is open with Everyone selected and the groups listed below.](img:admin-rules-for)

### How it works

- Every rule has a default. Everyone's value replaces the default.
- A group can only tighten a rule; its list offers no looser value. Choosing Everyone's value removes the group's own rule.
- A person in several groups: for values with an order, the strictest group wins. Otherwise a value that refuses the action wins, then the value all their groups agree on. If the groups disagree and none refuses, Everyone's value holds.
- Rules bind administrators on their own data too.
- The server enforces a rule: a forbidden action is refused with 403 `POLICY_FORBIDS` and the reason before anything changes. The screens grey the control and show the reason, by default "Your administrator does not allow this."
- Some rules set a minimum for a person's own setting: how long the bin keeps things, the app lock, how much a notification shows. The person can choose stricter, not looser.
- A person sees "Rules on this server" at their first start, and "Your administrator changed the data rules" at the next start after a save changed their rules. The rules stay readable under Settings › Profile › **Rules on this server**.
- The security log records every save with your name, also while the Activity log is off.

Areas: Sign-in, Modules and pages, Notifications, Chat, Calendar and ToDo, Contacts, Phone and offline, Mail accounts, Accounts, Bin and data, App lock and, only for everyone, AI access.

### Limits

- A change deletes nothing. The exception is a shorter **Delete chat messages after**, which warns first.
- **Deleted items are kept at least** applies only while **Users may empty the bin or delete for good** is **Not allowed**.
- The page has no lock for a single rule.

### When it fails

- 400 `POLICY_CONFLICT`: rules that cannot hold together block the save, or block adding a person to a group. Compare the groups concerned under **Rules for**.
- "Stricter in <group> (<value>)." on Everyone's page is not an error: it names a group that tightens the value for its members.
