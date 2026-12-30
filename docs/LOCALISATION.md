# Languages

UniHub speaks English and German. English is the default and the language of
the code, the documents, the logs and the API's machine fields. This page is
the contract of the text layer: where a text's language comes from, what is
translated and what never is, and how a new text gets its German.

## Where the language comes from

Each person has the setting `language`: `auto` ("Same as this device", the
default), `en` or `de`, under Settings › Profile. The installation has a
default language, set by an administrator under Admin › Server settings
([Admin endpoints](AUTH_ADMIN_SETTINGS.md#admin-endpoints)).

| What | Its language |
| --- | --- |
| A page | The person's own choice; else the device's (the first of the browser's languages that is English or German); else the installation's default; else English. |
| A server answer to a page (refusals, policy reasons, labels) | The person's own choice; with `auto`, the language the page sends in `Accept-Language`, else the language a device of theirs last used. Signed out: the page's, else the installation's default. |
| A push notification or a mail UniHub sends | The person's own choice; with `auto`, the language a device of theirs last used; before any device was seen, the installation's default. |
| The Android app's own screens and channel names, the iOS app's own screens | The phone's language (or Android's per-app language). |

- A page reads its language once, before anything renders, and keeps it for
  its whole life. A change in Settings reloads the page, and so does a
  sign-in of a person whose language differs from the page's; a change made
  on another device shows at the next start. The device keeps the person's own
  choice and the installation's default in `localStorage`
  (`unihub-language`, `unihub-language-default`), so the language needs no
  server and a German page starts offline.
- The server reads only an `Accept-Language` whose first tag is exactly `en`
  or `de`; anything else is ignored and nothing of the header is echoed.
  With `auto` it keeps the page's language as the person's last seen one
  (`language_seen`, a hidden setting) for pushes and mails.
- Dates, times and numbers follow the page's language through
  `src/i18n/format.ts`: German uses the browser's German variant or `de-DE`,
  English the browser's English variant or `en-GB`. The week start stays its
  own setting.
- A notification or a mail already sent keeps its language. An offline copy
  keeps the server's sentences in the language they were fetched in.

## What is translated and what never is

Translated: every text UniHub itself writes on a page, in a refusal, a
policy reason, a notification, a server mail, and the role names of system
folders (Inbox, Sent, Trash), which the page names by role.

Three names UniHub gives are stored in English and shown in the reader's
language for as long as they are unchanged: the company directory's book
"Company" (Firma), a person's built-in calendar account "Local Calendar"
(Lokaler Kalender) and the calendar made with it, "Default" (Standard). The
server puts them into the reader's language where it answers a page, a
notification or an AI app (`api/src/services/built-in-names.ts`); Export my
data keeps the stored name. The calendar is known by its mark
`local-default`, so a second calendar somebody calls "Default" is their own
word and stays as typed. It keeps the mark, with its own id behind it, when it
comes back from the bin or is handed over (the account it joins has a
`local-default` of its own), so it reads in each reader's language until
somebody renames it. One that came back or changed hands before 0.50.4 lost
the mark and reads "Default".

Never translated:

- Data a person typed or a provider sent: names, subjects, messages, the
  names of calendars, lists, books and a provider's folders, a provider's
  own error text.
- "Re:" and "Fwd:" in a subject; the names "English" and "Deutsch".
- Keys, `code` fields, setting values, stored audit and activity fields,
  CSV column names, time zone names, and any label that is hashed, signed or
  sealed (a key derivation's label changes the key).
- Log lines: a `Msg` logs and serialises as its English text.
- The manifest and `index.html` (app name, shortcuts, tab title): static
  files of the installation, the same for everyone.

Stored English sentences (a worker's error, a policy's reason) stay English
in the database and are put into the reader's language when a route reads
them (`trMaybe`), also when they carry values.

## Adding a text

The English text is the key. There are no key names and no English
catalogue.

On a page (`@/i18n`, `@/i18n/rich`):

```ts
t('Send later')
t('Delete {name}?', { name })                      // the type demands { name }
tn('{count} message', '{count} messages', count)   // German: [one, other]
tc('reminder', 'None')                             // same English, own German: 'None [reminder]'
rich('Read the <a>upgrade notes</a> first.', { a: text => <Link to="/x">{text}</Link> })
```

- The text is always a literal, never a variable, so the check can find it.
  A table holds `t('…')` results.
- A sentence is one text with its values: `t('Delete {name}?', { name })`,
  never `t('Delete') + name`. German word order needs the whole sentence.
- A number and its noun go through `tn`, with both forms having the same
  values. Where the two forms would need different values, write two `t`
  texts.
- `tc` when the same English needs another German in another place.
- `rich` for a sentence with marked words: plain tag names, no attributes,
  no nesting; the German keeps the same tags.
- A text that the code compares, uses as a key or sends to the server is no
  text: mark it `// i18n-skip: <reason>` on its line or the line above.
- Dates and numbers through `src/i18n/format.ts`, never `toLocale*` or
  date-fns' `format` directly.

On the server (`api/src/i18n`):

```ts
throw notFound('TEMPLATE_NOT_FOUND', 'Template not found')  // rendered at the request boundary
msg`Password must be at least ${minimum} characters`         // German keyed 'Password must be at least {0} characters'
tr(lang, 'Template not found')                               // in a given language
s('Google refused the sign-in.')                             // marks a sentence that is rendered later
```

A refusal (the helpers in `api/src/http/errors.ts`, an `error:` field,
`details.reason`) is rendered in the reader's language at
the request boundary. A sentence with values is a `msg`. Text in an ordinary
answer is rendered by the route with `tr(await requestLanguage(req), …)`; a
push or a mail with `userLanguage(userId)`.

## Where the German goes and what the check demands

- Page texts: `src/i18n/de/<area>.ts`, one file per area (the areas and the
  paths that belong to them are at the top of `scripts/i18n.mts`), joined in
  `src/i18n/de/index.ts`; a new area file must be added there or the page
  stays English. The recording service worker has its own small catalogue
  (`src/i18n/worker.ts`).
- Server sentences: `api/src/i18n/de.ts`.
- Android: `android/app/src/main/res/values-de/strings.xml`, every string of
  `values/strings.xml` with the same format values; no text in Kotlin.
- iOS: `ios/Strings/Localizable.xcstrings` (the app and its widgets) and
  `ios/Strings/InfoPlist.xcstrings` (the permission questions), with German
  beside each English text, and `ios/App/Settings.bundle/de.lproj/Root.strings`
  for UniHub in the iPhone's Settings, with the keys of `en.lproj/Root.strings`.
  The check does not read these files.

`node scripts/i18n.mts check` runs in `npm run lint` and fails on: a page
text outside `t`, `tn`, `tc` or `rich`; a call whose text is not a literal;
a text without German or German that no text uses; values or tags that
differ between the English and the German; a `tn` entry without two forms; a
date or number formatted beside the helper; a server sentence without German
or a refusal with values that is not a `msg`; an Android string without its
German twin. It prints how many places are skipped.

The other commands of the same script:

- `extract <paths>` wraps what the check finds and adds the import. It lists
  what needs a hand: sentences with elements inside, plurals, joined text, a
  text that is compared or sent. It does not know technical files: it wraps
  key-derivation labels and sanitiser lists and can turn escapes such as
  `\0` into real bytes. Run it on screens only, and look for files that
  `git diff --numstat` shows as binary.
- `sync` rewrites the catalogues in a fixed order: keeps every German, adds
  the missing texts (empty) under the area of their first place, drops
  unused ones. It settles a merge conflict in a catalogue by keeping both
  sides; a text the two sides give different German stops it until you choose.
- `compare <base> <paths>` lists the English that was added, removed or
  changed in wording between a base commit and now; `report` counts texts per area, with `--shared` the
  short texts used in several places.

The check cannot see a lone lower-case word, a single CamelCase or capitals
word ("ToDo"), some texts that start with an abbreviation or a digit, or a text
under an object key it takes for technical (`value`, `status`, `role`). Look
at the screen in German ([Interface acceptance](UI_ACCEPTANCE.md#german)):
English stands out there.

## How the German reads

- "du", lower case, everywhere; no "bitte", no exclamation marks; UniHub is
  "UniHub" or "es", never "wir".
- One German term per thing, the same in every area (Papierkorb for UniHub's
  bin, Gelöscht for a mailbox's Trash, Person, never Benutzer). Look a word
  up in the existing catalogues before choosing one.
- Buttons are an infinitive with the object first ("Entwurf speichern");
  German has no title case.
- A button or tab is at most about 1.3 times the English. Shorten the
  construction, never the term, the font or by abbreviation.
- Quotes „…“, one character for "…", a non-breaking space between a number
  and its unit ("10 MB", "50 %").
