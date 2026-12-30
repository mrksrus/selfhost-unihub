# Help

UniHub's Help is part of the app: the page `/help` lists the articles and
`/help/<id>` shows one. It is opened from "Help" under Settings in the
sidebar, from the phone's More page, from Search (Ctrl K) and from the sign-in
page. Both addresses can be read without signing in.

What a person types into Help stays on the device: the articles ship with the
app and the search runs in the page. The pictures are files of the server, so
its access log, like for any page of the app, shows which picture a browser
asked for. Search (Ctrl K) lists articles from the same index on the device;
for a signed-in person it also asks the server's search, as before.

## A screen change carries its article

Whoever changes a screen changes the articles that describe it in the same
pull request: the steps, the names of the controls, and the pictures. The
control-name test below fails when a button is renamed and its article is not.

The facts an article is written from are in the [spec sheets](spec/README.md),
one entry per article: the path with the control names in both languages, the
limits and messages, how it works and the rules that change it. Correct the
entry first, then the article.

## The articles

One file per topic and language: `src/help/content/en/<id>.md` and
`src/help/content/de/<id>.md`. The German article is written in German, not
translated sentence by sentence, with the same id, section and versions.

    ---
    id: mail-send-later
    section: mail
    title-user: Send an email later
    title-admin: Send later and Send delay
    search: schedule, timer, stop sending, unsend, recall
    ---

    ## user

    1. Write your email.
    2. Press the arrow beside **Send** and choose **Send later**.

    ### If it does not work

    ## admin

    …

- `id` is the file's name and the article's address.
- `section` is one of `start`, `mail`, `contacts`, `calendar`, `todo`,
  `groups`, `chat`, `media`, `account`, `apps`, `admin`. A section without
  articles is not shown.
- An article's place inside its section is its place in `src/help/order.ts`:
  what a person needs first comes first. A new article is added there.
- `search` holds words people look for that the text does not contain: what
  other products call the thing, the wrong word, the symptom.
- `start-what-can-i-do`, once written, is the tour and stands above the
  sections.

What the text may contain. Everything else is shown as the plain text it is;
no HTML from a file reaches the page.

| Written | Shown as |
| --- | --- |
| a line of text | a paragraph |
| `1. Text` | a numbered step. The written number is kept, so a list goes on after a line that stands between two steps. |
| `- Text` | a bullet |
| `### Title` | a heading inside a version |
| a line that is only `**bold**` | a sub-heading |
| `**Send later**` | the name of a control, exactly as on the screen |
| `` `LOG_LEVEL` `` | something to type or find, in fixed-width letters |
| `[Title](help:id)` | a link to another article |
| `[Settings › Mail and rules](app:/settings?section=mail)` | a link to a place in the app |
| `![What it shows](img:name)` | a picture, on a line of its own after the step it belongs to |
| `Related: [Title](help:id) · [Title](help:id)` | the links at the end of a version |

## Two readers

Every article has a User version, an Admin version, or both. A switch at the
top right of the page chooses the reader: "User" and "Admin", in German
"Anwenden" and "Verwalten". Everyone can switch. The device remembers the
choice, and the first time it is User, for administrators too. The address
holds it (`?for=admin`), so a link keeps it.

- A reader's list shows the articles written for that reader: those with a
  title and a version for them.
- An administrator's task has `title-admin` only. Its `## user` version is one
  line that says who does this and whom to ask. Opened as User, the page shows
  that line and offers the Admin version.
- An article without an Admin version shows its User version to Admin, with a
  line that says so.
- The search covers every article. Those not written for the reader come
  after the others.

Help's language is the app's language. An English/Deutsch switch on the page
changes the articles only, not the app, and the device remembers it.

## Pictures

A picture answers "where on the screen is this?". The steps must work without
it. Pictures are recorded from the app's test screens with made-up people.

Each picture exists once per language and look of the app:

    public/help-pictures/<lang>/<name>.<mode>-<look>.webp

with `<mode>-<look>` one of `light-default`, `light-paper`, `light-contrast`,
`light-colour-safe`, `dark-default`, `dark-oled`, `dark-dim`, `dark-contrast`,
`dark-colour-safe`, `dark-neon`. `<name>` starts with the id of the article
that shows it. The ten files of a picture have the same size and content.

The page shows the file for the mode and look the app has, and changes it when
the look changes. A look without a file falls back to the mode's `default`, a
language without the picture to English. A picture that does not exist at all
is left out.

Pictures are recorded at double density and shown at half their size, at most
680 px wide. The build reads every file's size (`scripts/help-pictures.mts`),
so the page keeps a picture's place before it has loaded and the text does not
jump. They load only when they scroll into view and are never stored by the
service worker for offline use; the articles are.

## Search

The search looks through the chosen language's articles for the chosen reader.

- Where a word is found decides its weight: the title 10, the search words 8,
  a heading 3, the text 1.
- Capital letters and accents do not matter; ä, ae and a are the same letter,
  as are ö and ü, and ß is ss. "E-Mail" and "email" are the same word.
- A word matches a word of the article, its beginning (from two letters on),
  a part inside a longer word from four letters on (German compounds), or,
  from five letters on, the word with one letter wrong, missing, extra or
  swapped.
- Every word of the query has to match. When no article has them all, the
  nearest are listed under "Close matches".
- A result shows the title and the line that matches best.

Search (Ctrl K) lists matching articles as the group "Help", for the reader
and language Help last had on the device. It shows whole matches only, and
of those only articles that have every word in the title, the search words or
a heading: an article that merely holds the words in its text would stand
among the events, people and mail that were looked for.

## Links from screens

A small "?" stands where people get stuck and opens the matching article
(`HelpLink` in `src/help/HelpLink.tsx`): the Download or Sync choice of a mail
account, the chat passphrase, the share dialogs, the ToDo board, Admin ›
Policies, Admin › Backups, the Google and Microsoft set-up, and Settings › AI
access. Keep them few: eight places at most. `LINKED_ARTICLES` in `src/help/use-help.ts` lists
their articles, and the content test fails when one does not exist. In a
dialog the article opens in a new tab, and in the Android and iPhone apps in
the phone's browser, so what was typed stays. On an
administrator's page it opens the Admin version.

## Tests

| What | Where |
| --- | --- |
| Every English article has its German twin; front matter complete; every `help:` link leads to an article and every `app:` link to a route; every article has its place in the reading order; every article a screen links to exists; every article has one entry in the spec sheet of its section; every picture has all ten looks, and no picture is left without an article | `src/test/help-content.test.ts` |
| Every `**bold**` name is a text of the app in that language (the page's catalogue, the server's, the Android app's), and the German article uses the German app's name; every bold name in a spec sheet is a text of the app in one of the two languages | `src/test/help-control-names.test.ts` |
| The search: other products' words, both languages, umlauts, a typo, close matches | `src/test/help-search.test.ts` |
| The flow: open Help, search, read, follow a link, switch reader and language; signed out by address, in the device's look | `tools/e2e/tests/help/help.e2e.ts` |

The control test knows the page's, the server's and the two phone apps' texts.
A name may be the fixed part of a longer text ("Scheduled for"), and "…" or
`<name>` in it stands for what the app fills in. A bold name that is no text
of the app goes into `src/help/content/names-elsewhere.json` with the reason:
a control on another vendor's page (the Google console, Microsoft Entra, a
reverse proxy, the iPhone's own questions), or a name the server gives and
does not translate (the address book Company, the calendar Default). Every
picture exists in English and German; `PICTURE_LANGUAGES` in the content test
names the languages that must have every picture.
