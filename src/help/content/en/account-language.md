---
id: account-language
section: account
title-user: Change the language of UniHub
title-admin: Languages and the default language
search: locale, translation, translate, localisation, localization, i18n, wrong language, switch to German, switch to English, French, Spanish, Italian, more languages, date format, 24-hour, am pm, regional settings
---

## user

1. Open **Settings** and choose **Profile**.
2. Under **Language**, choose **Same as this device**, **English** or **Deutsch**.

![The Language row in Profile with its list open: Same as this device, English, Deutsch.](img:account-language-list)

The page loads again in that language. Notifications and the emails UniHub itself sends you follow it too. With **Same as this device**, they take the language of the device you used last.

**Same as this device** takes the first language of your phone or browser that is English or German. If it lists neither, UniHub uses the one your administrator chose, or English if they chose none. UniHub has no other languages.

On your other devices, the change shows the next time UniHub starts there. The Android and iPhone apps' own screens follow the phone's language.

**What stays as it was written**

- Names, subjects and messages that people typed, and the names of calendars, lists and address books.
- Folders and error messages that come from your email service.
- "Re:" and "Fwd:" in a subject.
- A notification that was sent before you changed the language.

### If it does not work

- Dates look unfamiliar: they follow the language you chose, and UniHub has no separate setting for them. In English, the date line of an open email still shows the month first and a 12-hour clock.

Related: [Change your name, time zone and pages](help:account-pages) · [Change how UniHub looks](help:start-look)

## admin

Admin › Server settings › **Language** › **Default language**: English or Deutsch. It is saved at once ("Default language changed").

### How it works

- A page takes the person's choice under Settings › Profile › **Language**. With **Same as this device**: the device's first language that is English or German, else the default language, else English.
- A notification or a mail from UniHub takes the person's choice. With **Same as this device**: the language a device of theirs last used; before any device was seen, the default language.
- The Android and iPhone apps' own screens follow the phone's language.
- A page reads its language once, before it renders. A change made on another device shows at the next start.
- The device keeps the language, so a German page also starts offline.
- When a person signs in whose language differs from the page's, the page reloads.
- Dates and times follow the page's language. In English, the reader's date line still uses US order and a 12-hour clock.

### Limits

- English and German only.
- No rule locks the language: each person can choose their own.
- A notification already sent keeps its language.
- Never translated: what people typed or providers sent (names, subjects, messages, the names of calendars, lists and books, a provider's folders and error texts), "Re:" and "Fwd:", the names "English" and "Deutsch", log lines, and the app name in the manifest.

### When it fails

- "Could not change the default language": the choice was not saved. Choose it again.
