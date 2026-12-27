# Spec sheets

One entry per Help article: the facts the article is written from. A sheet
says what a person can do, where, within which limits, how it works and which
rules change it. The reasoning stays in the feature pages of `docs/`; an entry
links to them.

| Sheet | Covers |
| --- | --- |
| [start](start.md) | Sign-in, the pages, search, offline, updates |
| [mail](mail.md) | Accounts, reading, writing, sending, rules, security |
| [contacts](contacts.md) | Contacts, address books, import, the phone |
| [calendar](calendar.md) | Calendars, events, invitations, sharing |
| [todo](todo.md) | Tasks, lists, the board |
| [groups](groups.md) | Groups and what they share |
| [chat](chat.md) | Chat and calls |
| [media](media.md) | Recordings and music |
| [account](account.md) | Settings, security, devices, export, AI access |
| [apps](apps.md) | The Android and iPhone apps, the installed web app |
| [admin](admin.md) | People, policies, server settings, backups, logs |

## An entry

The heading is the article's id (`src/help/content/<language>/<id>.md`), in the
reading order of `src/help/order.ts`.

- **Can do:** what a person can do here, and who.
- **Where:** the path, each control as on the screen, English and then German.
- **Limits and messages:** numbers, and the notices and refusals a person meets.
- **How it works:** what is stored where, which route or job does it.
- **Rules:** the policies, permissions, modules and server settings, by key.
- **More:** the feature pages with the reasoning.

## Keeping it true

The code decides. Whoever changes what an entry states corrects the entry and
the Help article in the same pull request
([documentation follows the change](../agents/PROJECT-PREFERENCES.md#p-95-documentation-follows-the-change)).
A new Help article gets an entry; a removed one loses it
(`src/test/help-content.test.ts` checks that the two lists match).
